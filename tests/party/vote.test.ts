import { afterEach, describe, expect, it } from 'vitest'
import { allIn, closeAll, db, newRoom, openNow, room, skip, until, type Player } from './helpers'

afterEach(closeAll)
const code = (promise: Promise<unknown>) => promise.then(() => 'OK', (error) => error.code)
type Trio = [Player, Player, Player]

async function voteRoom(...names: string[]) {
  const players = await newRoom(...names)
  await players[0]!.link.updateSettings({ ...room(players[0]!).settings, mode: 'room', speedBonus: false, trials: false })
  return players
}
async function open(players: Player[]) {
  await players[0]!.link.start()
  await skip(players[0]!)
  await allIn(players, 'question', 1)
  await openNow(players[0]!)
}

describe('who in this room?', () => {
  it('plays ten votes, names everyone equally often, and scores the majority', async () => {
    const players = await voteRoom('Ana', 'Bo', 'Cy', 'Di', 'Ed')
    const [ana] = players as [Player]
    await ana.link.start()
    await skip(ana)
    const named = new Map<string, number>()
    const asked = new Set<string>()
    for (let n = 1; n <= 10; n++) {
      await allIn(players, 'question', n)
      await openNow(ana)
      const { question } = room(ana)
      asked.add(question!.text)
      expect(new Set(question!.candidates).size).toBe(4)
      expect(question!.options).toEqual(question!.candidates!.map((id) => room(ana).players.find((p) => p.id === id)!.name))
      question!.options.forEach((name) => named.set(name, (named.get(name) ?? 0) + 1))
      // Three for the first name, one each for the next two.
      await Promise.all(players.map((p, i) => p.link.answer(n, Math.max(0, i - 2))))
      await allIn(players, 'reveal', n)
      expect(room(ana).question).toMatchObject({ votes: [3, 1, 1, 0], winners: [0] })
      expect(room(ana).question!.explanation).toContain(question!.options[0])
      expect(room(ana).players.map((p) => p.points)).toEqual([100, 100, 100, 0, 0])
      await skip(ana)
      if (n < 10) await skip(ana)
    }
    await allIn(players, 'finished')
    expect(asked.size).toBe(10)
    expect([...named.values()]).toEqual([8, 8, 8, 8, 8])
    expect(room(ana).players.map((p) => p.score)).toEqual([1000, 1000, 1000, 0, 0])
  }, 40_000)

  it('never says who voted for whom, before or after the reveal', async () => {
    const players = await voteRoom('Ana', 'Bo', 'Cy')
    const [ana, bo, cy] = players as Trio
    await open(players)
    expect(room(ana).question!.options).toHaveLength(3)
    expect(await code(ana.link.answer(1, 3))).toBe('BAD_ANSWER') // only three names
    await bo.link.answer(1, 0)
    await until(() => room(ana).players[1]!.answered)
    expect(Object.keys(room(ana).question!).sort()).toEqual(['candidates', 'category', 'options', 'own', 'text'])
    expect(Object.keys(room(ana).players[1]!)).not.toContain('isCorrect')
    await ana.link.answer(1, 0)
    await cy.link.answer(1, 2)
    await allIn(players, 'reveal')
    for (const p of players) for (const state of p.seen) {
      expect(state.players.every((x) => x.choice == null)).toBe(true)
    }
    expect(ana.link.view!.myChoice).toBe(0) // but you remember your own
  })

  it('lets every name in a tie win, and nobody when no two votes agree', async () => {
    const players = await voteRoom('Ana', 'Bo', 'Cy', 'Di')
    const [ana, bo, cy, di] = players as [Player, Player, Player, Player]
    await open(players)
    await Promise.all([ana.link.answer(1, 0), bo.link.answer(1, 0), cy.link.answer(1, 2), di.link.answer(1, 2)])
    await allIn(players, 'reveal')
    expect(room(bo).question).toMatchObject({ votes: [2, 0, 2, 0], winners: [0, 2], explanation: null })
    expect(room(bo).players.map((p) => p.points)).toEqual([100, 100, 100, 100])
    await skip(ana)
    await skip(ana)
    await allIn(players, 'question', 2)
    await openNow(ana)
    await Promise.all(players.map((p, i) => p.link.answer(2, i)))
    await allIn(players, 'reveal', 2)
    expect(room(bo).question).toMatchObject({ votes: [1, 1, 1, 1], winners: [], explanation: null })
    expect(room(bo).players.map((p) => p.score)).toEqual([100, 100, 100, 100])
  })

  it('pays the speed bonus only to the majority', async () => {
    const players = await voteRoom('Ana', 'Bo', 'Cy')
    const [ana, bo, cy] = players as Trio
    await ana.link.updateSettings({ ...room(ana).settings, speedBonus: true })
    await open(players)
    await cy.link.answer(1, 1)
    await ana.link.answer(1, 0)
    await db.query(`update rooms set phase_started_at = clock_timestamp() - interval '10 seconds' where id = $1`, [room(ana).roomId])
    await bo.link.answer(1, 0)
    await allIn(players, 'reveal')
    const [a, b, c] = room(ana).players.map((p) => p.points!)
    expect(a).toBeGreaterThan(145)
    expect(b).toBeGreaterThanOrEqual(120)
    expect(b).toBeLessThanOrEqual(125)
    expect(c).toBe(0)
  })

  it('needs three players', async () => {
    const [ana] = (await voteRoom('Ana', 'Bo')) as [Player]
    await until(() => room(ana).players.every((p) => p.ready))
    expect(await code(ana.link.start())).toBe('NEED_THREE_PLAYERS')
  })

  it('deals unseen questions first when the group opens another room', async () => {
    const players = await voteRoom('Ana', 'Bo', 'Cy')
    const [ana] = players as Trio
    await db.query(
      `insert into player_seen (user_id, question_id) select $1, id from questions
       where category = 'Who in This Room?' and active and id not in (
         select id from questions where category = 'Who in This Room?' and active order by id limit 10)`, [ana.id])
    const fresh = await db.query(`select id from questions where category = 'Who in This Room?' and active order by id limit 10`)
    await ana.link.start()
    const { rows } = await db.query(`select question_id as id from room_questions where room_id = $1 order by 1`, [room(ana).roomId])
    expect(rows.map((r) => r.id)).toEqual(fresh.rows.map((r) => r.id))
  })
})

describe('the 18+ version', () => {
  it('says so to everyone, and keeps the two sets of questions apart', async () => {
    const players = await newRoom('Ana', 'Bo', 'Cy')
    const [ana, bo] = players as Trio
    const used = async () => (await db.query(
      `select distinct q.category from room_questions r join questions q on q.id = r.question_id
       where r.room_id = $1 and r.game_no = $2`, [room(ana).roomId, room(ana).gameNo])).rows.map((r) => r.category)
    await ana.link.updateSettings({ ...room(ana).settings, mode: 'adult' })
    await until(() => room(bo).settings.mode === 'adult')
    await open(players)
    expect(room(bo).question!.category).toBe('Who in This Room? 18+')
    expect(await used()).toEqual(['Who in This Room? 18+'])
  })

  it('never deals 18+ questions to the normal version, also after switching back', async () => {
    const players = await voteRoom('Ana', 'Bo', 'Cy')
    const [ana] = players as Trio
    await ana.link.updateSettings({ ...room(ana).settings, mode: 'adult' })
    await ana.link.updateSettings({ ...room(ana).settings, mode: 'room' })
    await open(players)
    expect(room(ana).settings.mode).toBe('room')
    const { rows } = await db.query(`select distinct q.category from room_questions r join questions q on q.id = r.question_id where r.room_id = $1`, [room(ana).roomId])
    expect(rows).toEqual([{ category: 'Who in This Room?' }])
  })
})

describe('own questions', () => {
  it('asks them first, once, and keeps the author secret', async () => {
    const players = await voteRoom('Ana', 'Bo', 'Cy')
    const [ana, bo, cy] = players as Trio
    await bo.link.addQuestion('  Who is most\u200B likely to   snore? ')
    await cy.link.addQuestion('Who is most likely to sing?')
    await cy.link.addQuestion('Who is most likely to vanish?')
    await until(() => room(ana).ownQuestions === 3)
    expect(ana.link.view!.myQuestions).toEqual([])
    expect(JSON.stringify(ana.seen)).not.toContain('snore')
    expect(bo.link.view!.myQuestions.map((q) => q.text)).toEqual(['Who is most likely to snore?'])
    // Bo cannot delete Cy's, and Cy can.
    const [, second] = cy.link.view!.myQuestions
    await bo.link.removeQuestion(second!.id)
    expect(room(bo).ownQuestions).toBe(3)
    await cy.link.removeQuestion(second!.id)
    expect(room(cy).ownQuestions).toBe(2)

    await ana.link.start()
    const { rows } = await db.query(`select prompt from room_questions where room_id = $1 and prompt is not null order by 1`, [room(ana).roomId])
    expect(rows.map((r) => r.prompt)).toEqual(['Who is most likely to sing?', 'Who is most likely to snore?'])
    expect(room(ana).ownQuestions).toBe(0)
    expect(await code(bo.link.addQuestion('Who is too late?'))).toBe('GAME_IN_PROGRESS')
    // Play up to and through one of them.
    const { rows: [{ position }] } = await db.query(`select position from room_questions where room_id = $1 and prompt like '%snore?'`, [room(ana).roomId])
    await db.query(`update rooms set position = $2 - 1, phase = 'leaderboard' where id = $1`, [room(ana).roomId, position])
    await skip(ana)
    await allIn(players, 'question', position)
    await openNow(ana)
    expect(room(ana).question).toMatchObject({ own: true, text: 'Who is most likely to snore?' })
    await Promise.all(players.map((p) => p.link.answer(position, 1)))
    await allIn(players, 'reveal', position)
    expect(room(ana).question).toMatchObject({ winners: [1], explanation: null })
  })

  it('limits their number and length, and drops them with their author', async () => {
    const [ana, bo] = (await voteRoom('Ana', 'Bo', 'Cy')) as Trio
    expect(await code(bo.link.addQuestion(' \u200B '))).toBe('BAD_QUESTION')
    expect(await code(bo.link.addQuestion('x'.repeat(141)))).toBe('BAD_QUESTION')
    const results = await Promise.all(Array.from({ length: 8 }, (_, i) => code(bo.link.addQuestion(`Who ${i}?`))))
    expect(results.filter((r) => r === 'TOO_MANY_QUESTIONS')).toHaveLength(3)
    await until(() => room(ana).ownQuestions === 5)
    await ana.link.removePlayer(bo.id)
    expect(room(ana).ownQuestions).toBe(0)
  })
})

it('still accepts settings from a browser with the previous version', async () => {
  const [ana] = (await voteRoom('Ana', 'Bo', 'Cy')) as Trio
  const { data, error } = await ana.supabase.rpc('update_settings', {
    p_room: room(ana).roomId, p_question_count: 15, p_seconds: 30, p_categories: ['Dating'], p_speed_bonus: true })
  expect(error).toBeNull()
  expect(data.settings).toMatchObject({ mode: 'room', questionCount: 15 })
})
