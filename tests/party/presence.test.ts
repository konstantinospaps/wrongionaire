import { afterEach, describe, expect, it } from 'vitest'
import { RoomConnection } from '../../src/party/RoomConnection'
import { allIn, attach, closeAll, db, newPlayer, newRoom, openNow, room, skip, until, type Player } from './helpers'

afterEach(closeAll)
const code = (promise: Promise<unknown>) => promise.then(() => 'OK', (error) => error.code)
const silence = (player: Player, seconds: number) =>
  db.query(`update room_players set last_seen_at = clock_timestamp() - make_interval(secs => $2) where user_id = $1`, [player.id, seconds])

describe('coming and going', () => {
  it('announces joins and departures', async () => {
    const [ana, bo] = (await newRoom('Ana', 'Bo')) as [Player, Player]
    expect(ana.notices).toContainEqual({ kind: 'joined', name: 'Bo' })
    await bo.link.leave()
    await until(() => room(ana).players.length === 1)
    expect(ana.notices).toContainEqual({ kind: 'left', name: 'Bo' })
  })

  it('stops waiting for a player who dropped, and restores their seat, score and locked answer', async () => {
    const players = await newRoom('Ana', 'Bo', 'Cy')
    const [ana, bo, cy] = players as [Player, Player, Player]
    await ana.link.start()
    await skip(ana)
    await allIn(players, 'question', 1)
    await openNow(ana)
    await bo.link.answer(1, 3)

    bo.link.close() // Bo's phone dies after answering, Cy's before
    cy.link.close()
    await silence(cy, 20)
    await ana.link.sync()
    expect(room(ana).players.map((p) => p.connected)).toEqual([true, true, false])
    expect(ana.notices).toContainEqual({ kind: 'dropped', name: 'Cy' })

    // Bo reopens the page mid-question and still sees the locked answer.
    bo.link = new RoomConnection(bo.supabase, bo.id)
    attach(bo)
    await bo.link.join(room(ana).code, 'Bo', 0)
    expect(bo.link.view!.myChoice).toBe(3)
    expect(room(bo).position).toBe(1)

    await ana.link.answer(1, 0) // everyone still connected has answered
    await allIn([ana, bo], 'reveal')

    cy.link = new RoomConnection(cy.supabase, cy.id)
    attach(cy)
    await cy.link.join(room(ana).code, 'Cy', 0)
    await until(() => room(ana).players[2]!.connected)
    expect(ana.notices).toContainEqual({ kind: 'returned', name: 'Cy' })
    expect(room(cy).phase).toBe('reveal')
  })

  it('catches up after missing every broadcast', async () => {
    const [ana, bo] = (await newRoom('Ana', 'Bo')) as [Player, Player]
    await bo.supabase.removeAllChannels()
    await ana.link.start()
    await skip(ana)
    await until(() => room(bo).phase === 'question', 9000) // by the heartbeat alone
  }, 15_000)

  it('refuses newcomers once the game has begun', async () => {
    const [ana] = (await newRoom('Ana', 'Bo')) as [Player]
    await ana.link.start()
    const late = await newPlayer('Late')
    expect(await code(late.link.join(room(ana).code, 'Late', 0))).toBe('GAME_IN_PROGRESS')
  })
})

describe('the host', () => {
  it('passes the room on when leaving', async () => {
    const [ana, bo, cy] = (await newRoom('Ana', 'Bo', 'Cy')) as [Player, Player, Player]
    await ana.link.leave()
    await until(() => room(cy).hostId === bo.id && room(bo).hostId === bo.id)
    expect(bo.notices).toContainEqual({ kind: 'host', name: 'Bo', isMe: true })
  })

  it('loses the room after 30 silent seconds', async () => {
    const [ana, bo] = (await newRoom('Ana', 'Bo')) as [Player, Player]
    ana.link.close()
    await silence(ana, 20)
    await bo.link.sync()
    expect(room(bo).hostId).toBe(ana.id)
    await silence(ana, 31)
    await bo.link.sync()
    expect(room(bo).hostId).toBe(bo.id)
  })

  it('removes a player for good, and moves the room to a channel they cannot join', async () => {
    const [ana, bo, cy] = (await newRoom('Ana', 'Bo', 'Cy')) as [Player, Player, Player]
    const oldChannel = room(ana).channel
    await ana.link.removePlayer(cy.id)
    await until(() => cy.ended === 'REMOVED')
    await until(() => room(bo).channel !== oldChannel && room(bo).players.length === 2)
    expect(room(bo).channel).toBe(room(ana).channel)
    expect(await code(new RoomConnection(cy.supabase, cy.id).join(room(ana).code, 'Cy', 0))).toBe('REMOVED')

    // The others keep receiving live updates on the new channel.
    const heard = bo.seen.length
    await ana.link.updateSettings({ ...room(ana).settings, seconds: 30 })
    await until(() => room(bo).settings.seconds === 30, 2500)
    expect(bo.seen.length).toBeGreaterThan(heard)
  })
})

describe('housekeeping', () => {
  it('moves a room on by itself when every browser has gone', async () => {
    const [ana, bo] = (await newRoom('Ana', 'Bo')) as [Player, Player]
    await ana.link.start()
    const id = room(ana).roomId
    ana.link.close()
    bo.link.close()
    await until(async () => {
      const { rows } = await db.query(`select phase from rooms where id = $1`, [id])
      return rows[0].phase === 'question'
    }, 15_000)
  }, 20_000)

  it('deletes expired rooms with everything in them, and empty rooms at once', async () => {
    const [ana, bo] = (await newRoom('Ana', 'Bo')) as [Player, Player]
    await ana.link.start()
    const id = room(ana).roomId
    await db.query(`update rooms set expires_at = now() - interval '1 second' where id = $1`, [id])
    expect(await code(bo.link.setReady(true))).toBe('ROOM_NOT_FOUND')
    await db.query('select private.delete_expired_rooms()')
    const left = await db.query(
      `select (select count(*) from rooms where id = $1) + (select count(*) from room_players where room_id = $1)
        + (select count(*) from room_questions where room_id = $1) as n`, [id])
    expect(Number(left.rows[0].n)).toBe(0)

    const solo = await newPlayer('Solo')
    await solo.link.create('Solo', 0)
    const emptyId = room(solo).roomId
    await solo.link.leave()
    expect((await db.query(`select 1 from rooms where id = $1`, [emptyId])).rowCount).toBe(0)
  })
})
