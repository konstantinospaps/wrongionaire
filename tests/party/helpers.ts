import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import pg from 'pg'
import { RoomConnection } from '../../src/party/RoomConnection'
import { ensureGuest } from '../../src/party/supabase'
import type { Notice, RoomState } from '../../src/party/types'

// The fixed keys of every local Supabase stack. They open nothing hosted.
export const API_URL = process.env.SUPABASE_URL ?? 'http://127.0.0.1:54321'
export const API_KEY =
  process.env.SUPABASE_PUBLISHABLE_KEY ?? 'sb_publishable_ACJWlzQHlZjBrEguHvfOxg_3BJgxAaH'
const DB_URL = process.env.SUPABASE_DB_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres'

/** The referee's own view, used to check results and to skip waiting. */
export const db = new pg.Pool({ connectionString: DB_URL, max: 4 })

export interface Player {
  id: string
  name: string
  supabase: SupabaseClient
  link: RoomConnection
  /** Every state this player was shown, in order. */
  seen: RoomState[]
  notices: Notice[]
  ended: string | null
}

const open: Player[] = []

export async function newPlayer(name: string): Promise<Player> {
  const supabase = createClient(API_URL, API_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const id = await ensureGuest(supabase)
  const player: Player = {
    id, name, supabase, link: new RoomConnection(supabase, id), seen: [], notices: [], ended: null,
  }
  attach(player)
  open.push(player)
  return player
}

export function attach(player: Player) {
  player.link.onChange = (view) => player.seen.push(view.room)
  player.link.onNotice = (notice) => player.notices.push(notice)
  player.link.onEnded = (reason) => (player.ended = reason)
}

/** A room with the given players in it, everyone ready. The first is the host. */
export async function newRoom(...names: string[]): Promise<Player[]> {
  const players = await Promise.all(names.map(newPlayer))
  const [host, ...guests] = players as [Player, ...Player[]]
  await host.link.create(host.name, 0)
  for (const guest of guests) await guest.link.join(room(host).code, guest.name, 1)
  await Promise.all(guests.map((g) => g.link.setReady(true)))
  await until(() => players.every((p) => room(p).players.filter((x) => x.ready).length === names.length))
  return players
}

export const room = (player: Player): RoomState => player.link.view!.room

export async function until(check: () => boolean | Promise<boolean>, ms = 8000): Promise<void> {
  const deadline = Date.now() + ms
  while (!(await check())) {
    if (Date.now() > deadline) throw new Error(`Timed out waiting for: ${check}`)
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
}

export const allIn = (players: Player[], phase: string, position?: number) =>
  until(() =>
    players.every((p) => room(p).phase === phase && (position === undefined || room(p).position === position)),
  )

/** Ends the current phase now, as if its time had run out. */
export async function skip(player: Player) {
  await db.query(
    `update rooms set phase_ends_at = clock_timestamp() - interval '1 second' where id = $1`,
    [room(player).roomId],
  )
  await player.link.sync()
}

/** Opens the current question for answers without its short lead. */
export const openNow = (player: Player) =>
  db.query(`update rooms set phase_started_at = clock_timestamp() where id = $1 and phase in ('question', 'writing')`, [
    room(player).roomId,
  ])

/** The intended slot, straight from the database. No player can see this. */
export async function intended(player: Player): Promise<number> {
  const { rows } = await db.query(
    `select array_position(rq.option_order, q.correct_answer_index) - 1 as slot
     from rooms r join room_questions rq on rq.room_id = r.id and rq.game_no = r.game_no and rq.position = r.position
     join questions q on q.id = rq.question_id where r.id = $1`,
    [room(player).roomId],
  )
  return rows[0].slot
}

export async function closeAll() {
  for (const player of open.splice(0)) {
    player.link.close()
    void player.supabase.realtime.disconnect()
  }
}
