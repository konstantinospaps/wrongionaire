import { afterEach, describe, expect, it } from 'vitest'
import { allIn, closeAll, db, newRoom, openNow, room, skip, until, type Player } from './helpers'

afterEach(closeAll)
const code = (promise: Promise<unknown>) => promise.then(() => 'OK', (error) => error.code)
const current = (p: Player) => room(p).trials.at(-1)!

async function court(...names: string[]) {
  const players = await newRoom(...names)
  await players[0]!.link.updateSettings({ ...room(players[0]!).settings, mode: 'room', speedBonus: false, trials: true })
  await players[0]!.link.start()
  await skip(players[0]!)
  return players
}
/** Plays the open vote: everyone names the given player, or splits up if null. */
async function vote(players: Player[], n: number, target: string | null) {
  const host = players[0]!
  await allIn(players, 'question', n)
  await openNow(host)
  const slot = target ? room(host).question!.candidates!.indexOf(target) : -1
  await Promise.all(players.map((p, i) => p.link.answer(n, slot < 0 ? i % 3 : slot)))
  await allIn(players, 'reveal', n)
}
const named = (p: Player) => room(p).question!.candidates!

describe('defend yourself', () => {
  it('puts the winner of a lopsided vote on trial, and convicts them', async () => {
    const players = await court('Ana', 'Bo', 'Cy', 'Di')
    const [ana, bo, cy, di] = players as [Player, Player, Player, Player]
    await vote(players, 1, bo.id)
    await skip(ana)
    await allIn(players, 'leaderboard', 1) // never on the first question
    await skip(ana)
    await vote(players, 2, bo.id)
    await skip(ana)
    await allIn(players, 'trial', 2)
    expect(current(cy)).toMatchObject({ accused: bo.id, outcome: null, objections: 0, judged: [] })
    const { startsAt, endsAt } = room(ana)
    expect(endsAt! - startsAt!).toBe(30_000)

    // The accused cannot object or judge, the others cannot plead, and it is too early to judge.
    expect(await code(bo.link.objection())).toBe('TOO_LATE')
    expect(await code(cy.link.plead(true))).toBe('TOO_LATE')
    expect(await code(cy.link.judge(true))).toBe('TOO_LATE')
    await Promise.all([cy.link.objection(), cy.link.objection(), di.link.objection()])
    await until(() => current(bo).objections === 2) // the double tap counts once
    await cy.link.objection().catch(() => {})
    await cy.link.sync()
    expect(current(cy).objections).toBe(2) // and so does a later one

    await skip(ana)
    await allIn(players, 'jury', 2)
    expect(await code(bo.link.judge(false))).toBe('TOO_LATE')
    await cy.link.judge(true)
    expect(await code(cy.link.judge(false))).toBe('ALREADY_ANSWERED')
    await until(() => current(bo).judged.length === 1)
    expect(Object.keys(current(bo))).not.toContain('guilty')
    await di.link.judge(false)
    await ana.link.judge(true)
    await allIn(players, 'verdict', 2)
    expect(current(bo)).toMatchObject({ outcome: 'guilty', guilty: 2, forgiven: 1, points: 0 })
    await skip(ana)
    await allIn(players, 'leaderboard', 2)

    // Peace for two questions, and never the same player twice.
    for (const n of [3, 4, 5]) {
      await skip(ana)
      await vote(players, n, bo.id)
      await skip(ana)
      await allIn(players, 'leaderboard', n)
    }
    await skip(ana)
    await vote(players, 6, di.id)
    await skip(ana)
    await allIn(players, 'trial', 6)
    const before = room(ana).players.find((p) => p.id === di.id)!.score
    await di.link.plead(false)
    await allIn(players, 'jury', 6)
    await Promise.all([ana.link.judge(false), bo.link.judge(true)])
    await skip(ana) // Cy never decided, so it is a tie, and a tie forgives
    await allIn(players, 'verdict', 6)
    expect(current(ana)).toMatchObject({ outcome: 'forgiven', points: 100 })
    expect(room(ana).players.find((p) => p.id === di.id)!.score).toBe(before + 100)
    expect(room(ana).trials.map((c) => c.outcome)).toEqual(['guilty', 'forgiven'])
  }, 40_000)

  it('rewards an honest plea, survives a walkout, and ends with everyone’s record', async () => {
    const players = await court('Ana', 'Bo', 'Cy')
    const [ana, bo, cy] = players as [Player, Player, Player]
    await vote(players, 1, null)
    await skip(ana); await skip(ana)
    await vote(players, 2, cy.id)
    await skip(ana)
    await allIn(players, 'trial', 2)
    await cy.link.plead(true)
    await allIn(players, 'verdict', 2)
    expect(current(ana)).toMatchObject({ outcome: 'pleaded', points: 50 })
    await skip(ana); await skip(ana)
    for (const n of [3, 4]) { await vote(players, n, null); await skip(ana); await skip(ana) }
    await vote(players, 5, bo.id)
    await skip(ana)
    await allIn(players, 'trial', 5)
    await bo.link.leave()
    const rest = [ana, cy]
    await allIn(rest, 'leaderboard', 5)
    expect(room(ana).trials).toHaveLength(1)
    await skip(ana)
    for (let n = 6; n <= 10; n++) {
      await vote(rest, n, null)
      await skip(ana)
      if (n < 10) await skip(ana)
    }
    await allIn(rest, 'finished')
    const record = (p: Player) => room(ana).players.find((x) => x.id === p.id)!.record!
    expect(record(cy)).toContain(room(ana).trials[0]!.question)
    expect(record(cy)).toHaveLength(1)
    expect(record(bo)).toHaveLength(1)
    expect(record(ana)).toEqual([])
  }, 40_000)

  it('holds a trial on the last question too, and none when switched off or unknown', async () => {
    const players = await court('Ana', 'Bo', 'Cy')
    const [ana] = players as [Player]
    await db.query('update rooms set trials = null where id = $1', [room(ana).roomId])
    for (let n = 1; n <= 9; n++) {
      await allIn(players, 'question', n)
      await openNow(ana)
      const target = named(ana)[0]!
      await vote(players, n, target)
      await skip(ana)
      await allIn(players, 'leaderboard', n)
      await skip(ana)
    }
    await db.query('update rooms set trials = true where id = $1', [room(ana).roomId])
    await allIn(players, 'question', 10)
    await vote(players, 10, named(ana)[0]!)
    await skip(ana)
    await allIn(players, 'trial', 10)
    await skip(ana); await skip(ana)
    await allIn(players, 'verdict', 10)
    expect(current(ana)).toMatchObject({ outcome: 'forgiven', guilty: 0, forgiven: 0 })
    await skip(ana)
    await allIn(players, 'finished')
  }, 40_000)
})
