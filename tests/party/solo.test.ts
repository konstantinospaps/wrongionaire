import { readdirSync, readFileSync } from 'node:fs'
import { afterEach, describe, expect, it } from 'vitest'
import { fetchBoard, RankedRun, signBoard, type Board, type Standing } from '../../src/game/ranked'
import { pointsFor, secondsFor } from '../../src/game/score'
import type { DealtQuestion, Question } from '../../src/game/types'
import { closeAll, db, newPlayer, type Player } from './helpers'

afterEach(closeAll)
const dir = 'src/data/questions'
const bank: Question[] = readdirSync(dir).flatMap((f) => JSON.parse(readFileSync(`${dir}/${f}`, 'utf8')))
const dealt = (i: number) => ({ id: bank[i]!.id, order: [3, 1, 0, 2], correct: [3, 1, 0, 2].indexOf(bank[i]!.correctAnswerIndex) }) as DealtQuestion

function newRun(player: Player) {
  const run = new RankedRun(player.supabase)
  const seen: Standing[] = []
  let lost = false
  run.onStanding = (s) => seen.push(s)
  run.onLost = () => (lost = true)
  return { run, last: () => seen.at(-1)!, isLost: () => lost }
}
const age = (player: Player, seconds: number) =>
  db.query(`update solo_runs set since = since - make_interval(secs => $2) where user_id = $1`, [player.id, seconds])
const raw = (player: Player, run: string, move: string, more = {}) =>
  player.supabase.rpc('solo_move', { p_run: run, p_position: 1, p_move: move, ...more })

describe('the solo leaderboard', () => {
  it('counts by the same rules as the browser', async () => {
    for (const n of [1, 5, 6, 10, 11, 15, 16, 25, 26, 100]) {
      const { rows } = await db.query('select private.solo_seconds($1) as s', [n])
      expect(rows[0].s).toBe(secondsFor(n))
      for (const secs of [0, 2.9, 3.4, 7.77, 11.2, 19, 33]) {
        const points = await db.query('select private.solo_points($1, $2, 2) as p', [n, secs])
        expect(Math.abs(points.rows[0].p - pointsFor(n, secs * 1000, 2).total)).toBeLessThanOrEqual(10)
      }
    }
  })

  it('knows the answer to every question the website deals', async () => {
    const { rows } = await db.query('select id, correct from private.solo_key order by id')
    expect(rows).toEqual(bank.map((q) => ({ id: q.id, correct: q.correctAnswerIndex })).sort((a, b) => (a.id < b.id ? -1 : 1)))
  })

  it('scores a run by its own clock, and ends it at the first mistake', async () => {
    const ana = await newPlayer('Ana')
    const { run, last, isLost } = newRun(ana)
    run.open(1, dealt(0))
    run.help(1, 'fifty')
    run.swap(1, dealt(1))
    await run.settled()
    await age(ana, 15)
    run.answer(1, dealt(1).correct)
    await run.settled()
    expect(last()).toMatchObject({ cleared: 1, over: false })
    expect(last().score).toBeGreaterThanOrEqual(150)
    expect(last().score).toBeLessThanOrEqual(160)
    await age(ana, 2)
    run.open(2, dealt(2))
    run.answer(2, (dealt(2).correct + 1) % 4)
    await run.settled()
    expect(last()).toMatchObject({ cleared: 1, over: true })
    expect(isLost()).toBe(false)
    run.open(3, dealt(3))
    await run.settled()
    expect(isLost()).toBe(true)
  })

  it('refuses late answers, repeats, skips and other people’s runs', async () => {
    const ana = await newPlayer('Ana')
    const bo = await newPlayer('Bo')
    const late = newRun(ana)
    late.run.open(1, dealt(0))
    await late.run.settled()
    await age(ana, 34)
    late.run.answer(1, dealt(0).correct)
    await late.run.settled()
    expect(late.last()).toMatchObject({ score: 0, over: true })

    const id = (await ana.supabase.rpc('start_solo')).data.run
    const question = { p_question: bank[0]!.id, p_order: [0, 1, 2, 3] }
    const refused = async (promise: PromiseLike<{ error: { message: string } | null }>) => (await promise).error?.message
    expect(await refused(raw(ana, id, 'answer', { p_choice: 0 }))).toBe('BAD_MOVE')
    expect(await refused(raw(ana, id, 'open', { ...question, p_position: 9 }))).toBe('BAD_MOVE')
    expect(await refused(raw(ana, id, 'open', { ...question, p_order: [0, 0, 1, 2] }))).toBe('BAD_MOVE')
    expect(await refused(raw(ana, id, 'open', { ...question, p_question: 'made-up' }))).toBe('BAD_MOVE')
    expect(await refused(raw(bo, id, 'open', question))).toBe('NO_RUN')
    expect(await refused(raw(ana, id, 'open', question))).toBeUndefined()
    const once = await raw(ana, id, 'answer', { p_choice: bank[0]!.correctAnswerIndex })
    const twice = await raw(ana, id, 'answer', { p_choice: bank[0]!.correctAnswerIndex })
    expect(twice.data).toEqual(once.data) // the second one earns nothing
    expect(await refused(raw(ana, id, 'open', { ...question, p_position: 2, p_question: bank[1]!.id }))).toBe('BAD_MOVE') // too fast
    await age(ana, 2)
    expect(await refused(raw(ana, id, 'open', { ...question, p_position: 2 }))).toBe('BAD_MOVE') // the same question again

    for (const table of ['solo_runs', 'solo_names']) {
      expect((await ana.supabase.from(table).select('*')).error).not.toBeNull()
      expect((await ana.supabase.from(table).insert({ user_id: ana.id, score: 1e6, name: 'Ana' })).error).not.toBeNull()
    }
  })

  it('shows only those who sign, under a decent name nobody else has', async () => {
    const ana = await newPlayer('Ana')
    const bo = await newPlayer('Bo')
    const name = `Ana ${Date.now() % 1e7}`
    expect(await signBoard(name, ana.supabase)).toBe('NETWORK') // nothing to show yet
    for (const player of [ana, bo]) {
      const { run } = newRun(player)
      run.open(1, dealt(0))
      run.answer(1, dealt(0).correct)
      await run.settled()
    }
    await db.query('update solo_runs set score = 9000000 where user_id = $1', [ana.id])
    await db.query(`insert into private.blocked_names (part) values ('badword'), ('κακολεξη') on conflict do nothing`)
    const before = await fetchBoard(ana.supabase)
    expect(before.name).toBeNull()
    expect(before.all.mine).toMatchObject({ score: 9000000, rank: 1 })
    expect(before.all.top.some((row) => row.isMe)).toBe(false)
    for (const bad of ['a', 'x'.repeat(17), '12345', 'B.a.d.w.o.r.d', 'b4dw0rd', 'Κακόλεξη']) expect(await signBoard(bad, ana.supabase)).toBe('BAD_NAME')
    const board = (await signBoard(` ${name} `, ana.supabase)) as Board
    expect(board.name).toBe(name)
    expect(board.week.top[0]).toMatchObject({ rank: 1, name, score: 9000000, isMe: true })
    expect(Object.keys(board.week.top[0]!).sort()).toEqual(['cleared', 'isMe', 'name', 'rank', 'score']) // and no user id
    expect(await signBoard(name.toUpperCase(), bo.supabase)).toBe('NAME_TAKEN')
    await db.query(`update solo_runs set created_at = now() - interval '8 days' where user_id = $1`, [ana.id])
    const later = await fetchBoard(bo.supabase)
    expect(later.week.top.some((row) => row.name === name)).toBe(false)
    expect(later.all.top[0]!.name).toBe(name)
    const gone = (await signBoard('', ana.supabase)) as Board
    expect(gone.all.top.some((row) => row.name === name)).toBe(false)
  })
})
