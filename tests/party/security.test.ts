import { createClient } from '@supabase/supabase-js'
import { afterEach, describe, expect, it } from 'vitest'
import { allIn, API_KEY, API_URL, closeAll, db, intended, newPlayer, newRoom, openNow, room, skip, until, type Player } from './helpers'

afterEach(closeAll)
const code = (promise: Promise<unknown>) => promise.then(() => 'OK', (error) => error.code)
const TABLES = ['questions', 'rooms', 'room_players', 'room_questions', 'room_answers', 'player_seen', 'room_prompts']

describe('secrets', () => {
  it('shows nobody the answer or the others\' choices before the reveal', async () => {
    const players = await newRoom('Ana', 'Bo', 'Cy')
    const [ana, bo] = players as [Player, Player]
    await ana.link.start()
    await skip(ana)
    await allIn(players, 'question', 1)
    await openNow(ana)
    await bo.link.answer(1, 2)
    await until(() => room(ana).players[1]!.answered)
    const { data } = await ana.supabase.rpc('sync_room', { p_room: room(ana).roomId })
    // Every state Ana was sent during the question, by broadcast or by reply.
    const during = [...ana.seen.filter((s) => s.phase === 'question'), data]
    expect(during.length).toBeGreaterThan(2)
    for (const state of during) {
      expect(Object.keys(state.question!).sort()).toEqual(['category', 'options', 'text'])
      for (const p of state.players) {
        expect(Object.keys(p).sort()).toEqual(['answered', 'avatar', 'connected', 'correct', 'fooled', 'id', 'left', 'name', 'ready', 'score'])
        expect([p.score, p.correct, p.fooled]).toEqual([0, 0, 0]) // a changed score would give the answer away
      }
    }
    expect(data.myChoice).toBeNull() // and Ana is not told Bo's
  })

  it('refuses every direct read and write', async () => {
    const [ana] = (await newRoom('Ana', 'Bo')) as [Player]
    const visitor = createClient(API_URL, API_KEY, { auth: { persistSession: false } })
    for (const client of [ana.supabase, visitor]) {
      for (const table of TABLES) {
        expect((await client.from(table).select('*')).error?.code, table).toBe('42501')
        expect((await client.from(table).insert({})).error?.code, table).toBe('42501')
        expect((await client.from(table).delete().neq('ctid', '(0,0)')).error, table).not.toBeNull()
      }
      expect((await client.from('room_players').update({ score: 9999 }).eq('user_id', ana.id)).error?.code).toBe('42501')
    }
    expect((await visitor.rpc('create_room', { p_name: 'X', p_avatar: 0 })).error?.code).toBe('42501')
  })

  it('does not expose the internal functions', async () => {
    const [ana] = (await newRoom('Ana', 'Bo')) as [Player]
    for (const fn of ['advance', 'snapshot', 'publish', 'tick_rooms', 'vote_question', 'count_votes']) {
      expect((await ana.supabase.rpc(fn, { p_room: room(ana).roomId })).error, fn).not.toBeNull()
      expect((await ana.supabase.schema('private').rpc(fn, {})).error, fn).not.toBeNull()
    }
    const { rows } = await db.query(
      `select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'private' and has_function_privilege('authenticated', p.oid, 'execute')`)
    expect(rows.map((r) => r.proname)).toEqual(['can_listen'])
    const open = await db.query(
      `select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname in ('private', 'public') and p.prokind = 'f' and has_function_privilege('anon', p.oid, 'execute')`)
    expect(open.rows).toEqual([{ proname: 'solo_board' }]) // names and scores only
  })
})

describe('the live channel', () => {
  it('turns away a stranger, and lets no member send', async () => {
    const players = await newRoom('Ana', 'Bo')
    const [ana, bo] = players as [Player, Player]
    const spy = await newPlayer('Spy')
    await spy.supabase.realtime.setAuth()
    const status = await new Promise<string>((resolve) => {
      spy.supabase.channel(room(ana).channel, { config: { private: true } }).subscribe((s) => resolve(s))
    })
    expect(status).toBe('CHANNEL_ERROR')

    // Bo forges a game message on the channel Bo is allowed to hear.
    const before = room(ana).version
    const channel = bo.supabase.getChannels().find((c) => c.topic.endsWith(room(bo).channel))!
    await channel.send({ type: 'broadcast', event: 'state', payload: { ...room(bo), version: 9999, phase: 'finished' } })
    await bo.supabase.channel(room(ana).channel, { config: { private: true } })
      .httpSend('state', { ...room(bo), version: 9999, phase: 'finished' }).catch(() => {})
    await new Promise((r) => setTimeout(r, 1000))
    expect(room(ana).version).toBe(before)
    expect(room(ana).phase).toBe('lobby')
  })
})

describe('rules of the room', () => {
  it('lets only the host start, change settings, remove players and call a rematch', async () => {
    const [ana, bo] = (await newRoom('Ana', 'Bo')) as [Player, Player]
    expect(await code(bo.link.start())).toBe('NOT_HOST')
    expect(await code(bo.link.updateSettings(room(bo).settings))).toBe('NOT_HOST')
    expect(await code(bo.link.removePlayer(ana.id))).toBe('NOT_HOST')
    expect(await code(bo.link.rematch())).toBe('NOT_HOST')
  })

  it('keeps outsiders out of every room function', async () => {
    const [ana] = (await newRoom('Ana', 'Bo')) as [Player]
    const spy = await newPlayer('Spy')
    const p_room = room(ana).roomId
    const calls: [string, object][] = [
      ['sync_room', {}], ['set_ready', { p_ready: true }], ['start_game', {}], ['leave_room', {}], ['rematch', {}],
      ['add_question', { p_question: 'Who?' }], ['remove_question', { p_question: crypto.randomUUID() }],
      ['submit_answer', { p_position: 1, p_choice: 0 }], ['remove_player', { p_player: ana.id }],
      ['update_settings', { p_question_count: 10, p_seconds: 15, p_categories: ['Dating'], p_speed_bonus: true }],
    ]
    for (const [fn, args] of calls) {
      expect((await spy.supabase.rpc(fn, { p_room, ...args })).error?.message, fn).toBe('NOT_IN_ROOM')
    }
  })

  it('rejects late, early, wrong-question and nonsense answers', async () => {
    const players = await newRoom('Ana', 'Bo')
    const [ana, bo] = players as [Player, Player]
    expect(await code(ana.link.answer(1, 0))).toBe('TOO_LATE') // no question yet
    await ana.link.start()
    await skip(ana)
    expect(await code(ana.link.answer(2, 0))).toBe('TOO_LATE') // question 2 is not open
    expect(await code(ana.link.answer(1, 4))).toBe('BAD_ANSWER')
    expect(await code(ana.link.answer(1, -1))).toBe('BAD_ANSWER')
    await db.query(`update rooms set phase_started_at = clock_timestamp() + interval '5 seconds' where id = $1`, [room(ana).roomId])
    expect(await code(ana.link.answer(1, 0))).toBe('TOO_EARLY')
    await openNow(ana)
    await skip(bo)
    await allIn(players, 'reveal')
    expect(await code(ana.link.answer(1, await intended(ana)))).toBe('TOO_LATE') // after seeing the answer
    expect(room(ana).players.every((p) => p.score === 0)).toBe(true)
  })

  it('needs two players, all ready', async () => {
    const ana = await newPlayer('Ana')
    await ana.link.create('Ana', 0)
    expect(await code(ana.link.start())).toBe('NEED_TWO_PLAYERS')
    const bo = await newPlayer('Bo')
    await bo.link.join(room(ana).code, 'Bo', 0)
    expect(await code(ana.link.start())).toBe('NOT_ALL_READY')
  })

  it('rejects bad settings, names and codes', async () => {
    const [ana] = (await newRoom('Ana', 'Bo')) as [Player]
    const s = room(ana).settings
    for (const bad of [{ questionCount: 500 }, { seconds: 1 }, { categories: [] }, { categories: ['Nope'] }, { categories: ['Who in This Room?'] }, { categories: ['Who in This Room? 18+'] }, { mode: 'chaos' }]) {
      expect(await code(ana.link.updateSettings({ ...s, ...bad } as typeof s))).toBe('BAD_SETTINGS')
    }
    const bo = await newPlayer('x')
    expect(await code(bo.link.create('  \u200B ', 0))).toBe('BAD_NAME')
    expect(await code(bo.link.join('ZZZZZZ', 'Bo', 0))).toBe('ROOM_NOT_FOUND')
    await bo.link.join(` ${room(ana).code.toLowerCase()} `, 'ana', 0) // forgiving code, clashing name
    expect(room(bo).players.at(-1)!.name).toBe('ana 2')
  })

  it('limits how many rooms one guest can open', async () => {
    const ana = await newPlayer('Ana')
    const results = await Promise.all(
      Array.from({ length: 12 }, () => ana.supabase.rpc('create_room', { p_name: 'Ana', p_avatar: 0 })))
    expect(results.filter((r) => r.error?.message === 'TOO_MANY_ROOMS')).toHaveLength(2)
  })
})
