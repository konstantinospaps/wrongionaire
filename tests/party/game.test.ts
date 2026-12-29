import { afterEach, describe, expect, it } from 'vitest'
import { allIn, closeAll, db, intended, newPlayer, newRoom, openNow, room, skip, until, type Player } from './helpers'

afterEach(closeAll)

const code = (promise: Promise<unknown>) => promise.then(() => 'OK', (error) => error.code)

describe('a full game', () => {
  it('keeps five players in step for ten questions and scores them on the server', async () => {
    const players = await newRoom('Ana', 'Bo', 'Cy', 'Di', 'Ed')
    const [ana, bo, cy, di, ed] = players as [Player, Player, Player, Player, Player]
    await ana.link.start()
    await allIn(players, 'countdown')
    await skip(ana)
    const asked: string[] = []

    for (let n = 1; n <= 10; n++) {
      await allIn(players, 'question', n)
      // Same question, same order, same deadline on every device.
      const views = players.map((p) => JSON.stringify([room(p).question, room(p).startsAt, room(p).endsAt]))
      expect(new Set(views).size).toBe(1)
      asked.push(room(ana).question!.text)

      const right = await intended(ana)
      await openNow(ana)
      // Ana always right, Bo always wrong, Cy right on even questions, Di never answers.
      await ana.link.answer(n, right)
      await bo.link.answer(n, (right + 1) % 4)
      await cy.link.answer(n, n % 2 ? (right + 2) % 4 : right)
      await ed.link.answer(n, right)
      await until(() => players.every((p) => room(p).players.filter((x) => x.answered).length === 4))
      expect(players.every((p) => room(p).phase === 'question')).toBe(true) // still waiting for Di
      await skip(di)

      await allIn(players, 'reveal', n)
      for (const p of players) {
        expect(room(p).question!.correct).toBe(right)
        expect(room(p).players.map((x) => x.isCorrect)).toEqual([true, false, n % 2 === 0, false, true])
      }
      await skip(bo)
      if (n < 10) {
        await allIn(players, 'leaderboard', n)
        await skip(cy)
      }
    }

    await allIn(players, 'finished')
    expect(new Set(asked).size).toBe(10)
    const finals = players.map((p) => JSON.stringify(room(p).players.map((x) => [x.name, x.score, x.correct])))
    expect(new Set(finals).size).toBe(1)
    const score = Object.fromEntries(room(ana).players.map((p) => [p.name, p]))
    expect(score.Ana!.correct).toBe(10)
    expect(score.Ana!.score).toBeGreaterThan(1400)
    expect(score.Ana!.score).toBeLessThanOrEqual(1500)
    expect(score.Cy!.correct).toBe(5)
    expect([score.Bo!.score, score.Di!.score]).toEqual([0, 0])

    // What the players saw adds up to what the database holds.
    const { rows } = await db.query(
      `select user_id, sum(points)::int total from room_answers where room_id = $1 group by 1`, [room(ana).roomId])
    for (const row of rows) expect(room(ana).players.find((p) => p.id === row.user_id)!.score).toBe(row.total)
  }, 40_000)

  it('reveals as soon as everyone has answered, and runs on real timers', async () => {
    const players = await newRoom('Ana', 'Bo')
    const [ana, bo] = players as [Player, Player]
    await ana.link.start()
    const started = Date.now()
    await allIn(players, 'question', 1) // the real four-second countdown
    expect(Date.now() - started).toBeGreaterThan(3500)
    await until(() => ana.link.clock.now() >= room(ana).startsAt!)
    await Promise.all([ana.link.answer(1, 0), bo.link.answer(1, 0)])
    await allIn(players, 'reveal')
    await allIn(players, 'leaderboard', 1)
    await allIn(players, 'question', 2)
    expect(Date.now() - started).toBeGreaterThan(16_000)
  }, 40_000)

  it('closes a question on time when nobody answers', async () => {
    const players = await newRoom('Ana', 'Bo')
    const [ana] = players as [Player, Player]
    await ana.link.updateSettings({ ...room(ana).settings, seconds: 15 })
    await ana.link.start()
    await skip(ana)
    await allIn(players, 'question', 1)
    const { startsAt, endsAt } = room(ana)
    expect(endsAt! - startsAt!).toBe(15_000)
    await until(() => players.every((p) => room(p).phase === 'reveal'), 20_000)
    expect(ana.link.clock.now() - endsAt!).toBeLessThan(1500)
    expect(room(ana).players.map((p) => p.score)).toEqual([0, 0])
  }, 40_000)

  it('supports a 15-question game in one category, and a rematch with new questions', async () => {
    const players = await newRoom('Ana', 'Bo')
    const [ana, bo] = players as [Player, Player]
    const play = async (count: number) => {
      const asked: string[] = []
      await ana.link.start()
      await skip(ana)
      for (let n = 1; n <= count; n++) {
        await allIn(players, 'question', n)
        asked.push(room(bo).question!.text)
        await skip(ana)
        await allIn(players, 'reveal', n)
        await skip(ana)
        if (n < count) await skip(ana)
      }
      await allIn(players, 'finished')
      return asked
    }
    await ana.link.updateSettings({ mode: 'quiz', questionCount: 15, seconds: 30, categories: ['Dating'], speedBonus: false, trials: true })
    const first = await play(15)
    expect(new Set(first).size).toBe(15)

    await bo.link.setReady(true)
    await ana.link.rematch()
    await allIn(players, 'lobby')
    expect(room(bo).players.map((p) => [p.score, p.ready])).toEqual([[0, true], [0, true]])
    await ana.link.updateSettings({ mode: 'quiz', questionCount: 10, seconds: 30, categories: ['Dating', 'Relationships'], speedBonus: false, trials: true })
    const second = await play(10)
    // Plenty of unseen questions of each difficulty remain, so none need repeat.
    expect(second.filter((q) => first.includes(q))).toEqual([])
  }, 60_000)

  it('remembers what players have seen when they open a new room', async () => {
    const [ana, bo] = (await newRoom('Ana', 'Bo')) as [Player, Player]
    // Both have seen all but four questions of each difficulty.
    await db.query(
      `insert into player_seen (user_id, question_id)
       select u, id from unnest($1::uuid[]) u, (select id from questions q
         where active and answers is not null
           and (select count(*) from questions o where o.active and o.answers is not null and o.difficulty = q.difficulty and o.id < q.id) >= 4) s`, [[ana.id, bo.id]])
    const { rows: fresh } = await db.query(
      `select id from questions where active and answers is not null and id not in (select question_id from player_seen where user_id = $1)`, [ana.id])
    expect(fresh).toHaveLength(12)
    await ana.link.start()
    const dealt = `select question_id as id from room_questions where room_id = $1 and game_no = 1 order by position`
    const { rows } = await db.query(dealt, [room(ana).roomId])
    expect(rows).toHaveLength(10)
    for (const q of rows) expect(fresh).toContainEqual(q)

    // The question on screen is remembered for everyone in the room, the rest are not.
    await skip(ana)
    await allIn([ana, bo], 'question', 1)
    const { rows: noted } = await db.query(
      `select user_id from player_seen where question_id = $1 and user_id = any ($2)`, [rows[0].id, [ana.id, bo.id]])
    expect(noted).toHaveLength(2)
    const { rows: later } = await db.query(
      `select 1 from player_seen where question_id = $1 and user_id = $2`, [rows[1].id, ana.id])
    expect(later).toHaveLength(0)
  })

  it('deals each room its own questions and answer order', async () => {
    const [ana] = (await newRoom('Ana', 'Bo')) as [Player]
    await ana.link.start()
    const { rows } = await db.query(
      `select option_order from room_questions where room_id = $1`, [room(ana).roomId])
    expect(rows.every((r) => [...r.option_order].sort().join() === '0,1,2,3')).toBe(true)
    expect(new Set(rows.map((r) => r.option_order.join())).size).toBeGreaterThan(3)
  })
})

describe('scoring', () => {
  it('gives 100 plus 0 to 50 for speed, by the server clock', async () => {
    const players = await newRoom('Ana', 'Bo', 'Cy')
    const [ana, bo, cy] = players as [Player, Player, Player]
    await ana.link.start()
    await skip(ana)
    await allIn(players, 'question', 1)
    const right = await intended(ana)
    const age = (seconds: number) => db.query(
      `update rooms set phase_started_at = clock_timestamp() - make_interval(secs => $2),
       phase_ends_at = clock_timestamp() + make_interval(secs => 20 - $2) where id = $1`, [room(ana).roomId, seconds])
    await age(0)
    await ana.link.answer(1, right)
    await age(10)
    await bo.link.answer(1, right)
    await age(19.5)
    await cy.link.answer(1, right)
    await allIn(players, 'reveal')
    const [a, b, c] = room(cy).players.map((p) => p.points!)
    expect(a).toBeGreaterThanOrEqual(149)
    expect(b).toBeGreaterThanOrEqual(124)
    expect(b).toBeLessThanOrEqual(125)
    expect(c).toBeGreaterThanOrEqual(100)
    expect(c).toBeLessThanOrEqual(101)
  })

  it('gives a flat 100 when the speed bonus is off', async () => {
    const players = await newRoom('Ana', 'Bo')
    const [ana, bo] = players as [Player, Player]
    await ana.link.updateSettings({ ...room(ana).settings, speedBonus: false, trials: true })
    await ana.link.start()
    await skip(ana)
    await openNow(ana)
    const right = await intended(ana)
    await ana.link.answer(1, right)
    await bo.link.answer(1, right)
    await allIn(players, 'reveal')
    expect(room(bo).players.map((p) => p.points)).toEqual([100, 100])
  })
})

describe('races', () => {
  it('keeps one answer when a player fires twenty at once', async () => {
    const [ana, bo] = (await newRoom('Ana', 'Bo')) as [Player, Player]
    await ana.link.start()
    await skip(ana)
    await openNow(ana)
    const results = await Promise.all(Array.from({ length: 20 }, (_, i) => code(ana.link.answer(1, i % 4))))
    expect(results.filter((r) => r === 'OK')).toHaveLength(1)
    expect(results.filter((r) => r === 'ALREADY_ANSWERED')).toHaveLength(19)
    expect(room(bo).phase).toBe('question')
  })

  it('advances exactly once when every browser asks together', async () => {
    const players = await newRoom('Ana', 'Bo', 'Cy', 'Di')
    const [ana] = players as [Player]
    await ana.link.start()
    await db.query(`update rooms set phase_ends_at = clock_timestamp() where id = $1`, [room(ana).roomId])
    await Promise.all(players.flatMap((p) => Array.from({ length: 5 }, () => p.link.sync())))
    expect([room(ana).phase, room(ana).position]).toEqual(['question', 1])
  })

  it('never seats an eleventh player, even when fifteen arrive together', async () => {
    const [host] = (await newRoom('Host')) as [Player]
    const crowd = await Promise.all(Array.from({ length: 15 }, (_, i) => newPlayer(`P${i}`)))
    const results = await Promise.all(crowd.map((p) => code(p.link.join(room(host).code, p.name, 0))))
    expect(results.filter((r) => r === 'OK')).toHaveLength(9)
    expect(results.filter((r) => r === 'ROOM_FULL')).toHaveLength(6)
    await until(() => room(host).players.length === 10)
  })

  it('all ten players see the same reveal when answers land together', async () => {
    const players = await newRoom(...Array.from({ length: 10 }, (_, i) => `P${i}`))
    const host = players[0]!
    await host.link.start()
    await skip(host)
    await allIn(players, 'question', 1)
    await openNow(host)
    await Promise.all(players.map((p, i) => p.link.answer(1, i % 4)))
    await allIn(players, 'reveal', 1)
    // Broadcasts carry a message id that direct replies do not.
    expect(new Set(players.map((p) => JSON.stringify({ ...room(p), id: undefined }))).size).toBe(1)
    expect(room(host).players.every((p) => p.answered)).toBe(true)
  })
})
