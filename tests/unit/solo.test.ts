import { describe, expect, it } from 'vitest'
import { difficultyAt, LADDER } from '../../src/game/ladder'
import { SOLO_QUESTIONS as bank } from '../../src/game/questions'
import { pointsFor, RUN_LENGTH, secondsFor } from '../../src/game/score'
import { seeded } from '../../src/game/random'
import { clearedCount, currentQuestion, newGame, NO_ANSWER, pollAudience, prizeOf, soloReducer, type SoloAction, type SoloGame } from '../../src/game/solo'

const run = (game: SoloGame, ...actions: SoloAction[]) => actions.reduce(soloReducer, game)
const answer = (game: SoloGame, right = true) => {
  const { correct } = currentQuestion(game)
  return run(game, { type: 'select', option: right ? correct : (correct + 1) % 4 }, { type: 'lock' }, { type: 'reveal' }, { type: 'next' })
}
const SEEDS = Array.from({ length: 200 }, (_, i) => i)

describe('dealing', () => {
  it('gives a full run of different questions that get harder, in every game', () => {
    for (const seed of SEEDS) {
      const { questions, reserve } = newGame(bank, seed)
      expect(new Set([...questions, ...reserve].map((q) => q.id)).size).toBe(bank.length)
      expect(questions).toHaveLength(RUN_LENGTH)
      expect(questions.slice(0, 15).map((q) => q.difficulty)).toEqual(Array.from({ length: 15 }, (_, i) => difficultyAt(i)))
      expect(questions.slice(15, 60).every((q) => q.difficulty === 3)).toBe(true)
    }
  })

  it('shuffles answers without losing track of the intended one', () => {
    const slots = new Set<number>()
    for (const seed of SEEDS) {
      for (const q of newGame(bank, seed).questions) {
        const source = bank.find((b) => b.id === q.id)!
        expect(q.options[q.correct]).toBe(source.answers[source.correctAnswerIndex])
        expect([...q.options].sort()).toEqual([...source.answers].sort())
        if (q.id === bank[0]!.id) slots.add(q.correct)
      }
    }
    expect(slots.size).toBe(4)
  })

  it('repeats nothing for fifteen games in a row, then brings back the oldest first', () => {
    const seen: string[] = []
    for (let n = 0; n < 15; n++) seen.push(...newGame(bank, n, seen).questions.slice(0, 15).map((q) => q.id))
    expect(new Set(seen).size).toBe(225)
    const next = newGame(bank, 99, seen).questions.slice(0, 15).map((q) => q.id)
    const repeats = next.filter((id) => seen.includes(id))
    expect(next.length - repeats.length).toBeGreaterThan(0) // the last unseen ones go first
    for (const id of repeats) expect(seen.indexOf(id)).toBeLessThan(15)
  })

  it('swaps in an unseen question too', () => {
    const seen = bank.slice(0, 100).map((q) => q.id)
    const game = run(newGame(bank, 1, seen), { type: 'lifeline', lifeline: 'swap', seed: 1 })
    expect(seen).not.toContain(currentQuestion(game).id)
  })

  it('refuses a bank that is too small', () => expect(() => newGame(bank.slice(0, 14), 1)).toThrow(/15/))
})

describe('playing', () => {
  it('reaches the top prize after 15 right answers, and goes on to the end of the run', () => {
    let game = newGame(bank, 1)
    for (let i = 0; i < 15; i++) {
      expect(game.index).toBe(i)
      expect(prizeOf(game)).toBe(i ? LADDER[i - 1] : 0)
      game = answer(game)
    }
    expect([game.status, game.index]).toEqual(['choosing', 15])
    expect(prizeOf(game)).toBe(1_000_000)
    while (game.status !== 'won') game = answer(game)
    expect(clearedCount(game)).toBe(RUN_LENGTH)
    expect(prizeOf(game)).toBe(1_000_000)
  })

  it('ends on a wrong answer and keeps the last cleared prize', () => {
    let game = newGame(bank, 2)
    for (let i = 0; i < 7; i++) game = answer(game)
    game = answer(game, false)
    expect([game.status, clearedCount(game), prizeOf(game)]).toEqual(['lost', 7, LADDER[6]])
    expect(answer(game)).toEqual(game) // nothing more can happen
  })

  it('ignores anything out of order', () => {
    const game = newGame(bank, 3)
    expect(run(game, { type: 'lock' })).toBe(game)
    expect(run(game, { type: 'reveal' }, { type: 'next' })).toBe(game)
    const locked = run(game, { type: 'select', option: 0 }, { type: 'lock' })
    expect(run(locked, { type: 'select', option: 1 }, { type: 'lock' }, { type: 'next' }, { type: 'lifeline', lifeline: 'fifty', seed: 1 })).toBe(locked)
  })

  it('starts clean after a restart', () => {
    const over = answer(run(newGame(bank, 4), { type: 'lifeline', lifeline: 'fifty', seed: 1 }), false)
    const fresh = run(over, { type: 'new', seed: 5, bank })
    expect(fresh).toEqual(newGame(bank, 5))
  })
})

describe('lifelines', () => {
  it('50/50 removes two answers, never the intended one, and clears a removed choice', () => {
    for (const seed of SEEDS) {
      const game = run(newGame(bank, seed), { type: 'select', option: 0 }, { type: 'lifeline', lifeline: 'fifty', seed })
      expect(game.removed).toHaveLength(2)
      expect(game.removed).not.toContain(currentQuestion(game).correct)
      expect(game.selected).toBe(game.removed.includes(0) ? null : 0)
      expect(run(game, { type: 'select', option: game.removed[0]! })).toBe(game)
    }
  })

  it('the audience adds up to 100, skips removed answers and is usually but not always right', () => {
    for (const difficulty of [1, 3] as const) {
      const q = { ...currentQuestion(newGame(bank, 1)), difficulty }
      let right = 0
      for (const seed of SEEDS) {
        const removed = seed % 2 ? [0, 1, 2, 3].filter((i) => i !== q.correct).slice(0, 2) : []
        const votes = pollAudience(q, removed, seeded(seed))
        expect(votes.reduce((a, b) => a + b)).toBe(100)
        expect(removed.every((i) => votes[i] === 0)).toBe(true)
        if (votes.indexOf(Math.max(...votes)) === q.correct) right++
      }
      expect(right / SEEDS.length).toBeGreaterThan(0.6)
      if (difficulty === 3) expect(right).toBeLessThan(SEEDS.length)
    }
  })

  it('Change the Question deals an unseen question of the same difficulty and resets the rest', () => {
    for (const seed of SEEDS) {
      const before = run(newGame(bank, seed), { type: 'lifeline', lifeline: 'fifty', seed }, { type: 'lifeline', lifeline: 'audience', seed })
      const after = run(before, { type: 'lifeline', lifeline: 'swap', seed })
      expect(before.questions.map((q) => q.id)).not.toContain(currentQuestion(after).id)
      expect(currentQuestion(after).difficulty).toBe(currentQuestion(before).difficulty)
      expect([after.removed, after.audience, after.selected, after.index]).toEqual([[], null, null, 0])
    }
  })

  it('each works once per game', () => {
    for (const lifeline of ['fifty', 'audience', 'swap'] as const) {
      const once = run(newGame(bank, 6), { type: 'lifeline', lifeline, seed: 1 })
      expect(run(once, { type: 'lifeline', lifeline, seed: 2 })).toBe(once)
      const later = answer(once)
      expect(run(later, { type: 'lifeline', lifeline, seed: 3 })).toBe(later)
    }
  })
})

describe('points and the clock', () => {
  const timed = (game: SoloGame, elapsed: number) =>
    run(game, { type: 'select', option: currentQuestion(game).correct }, { type: 'lock', elapsed }, { type: 'reveal' })

  it('never gives more time, and pays for speed, streaks and saved lifelines', () => {
    for (let n = 2; n <= RUN_LENGTH; n++) expect(secondsFor(n)).toBeLessThanOrEqual(secondsFor(n - 1))
    expect(pointsFor(1, 1000, 3).total).toBe(200)
    expect(pointsFor(1, 30_000, 3).total).toBe(100)
    expect(pointsFor(5, Infinity, 3)).toMatchObject({ speed: 0, streak: 500, total: 600 })
    expect(pointsFor(15, 20_000, 2)).toMatchObject({ lifelines: 2000, total: 2800 })
    expect(pointsFor(16, 0, 3).total).toBe(800)
  })

  it('adds up, and counts a lifeline as used', () => {
    let game = run(newGame(bank, 1), { type: 'lifeline', lifeline: 'fifty', seed: 1 })
    for (let i = 0; i < 15; i++) game = run(timed(game, Infinity), { type: 'next' })
    expect(game.score).toBe(5 * 100 + 5 * 200 + 5 * 300 + 3 * 500 + 2000)
  })

  it('ends when the time runs out without an answer', () => {
    const late = run(answer(newGame(bank, 1)), { type: 'timeout' })
    expect([late.status, late.answers[1]]).toEqual(['revealed', NO_ANSWER])
    expect(run(late, { type: 'timeout' })).toBe(late)
    const over = run(late, { type: 'next' })
    expect([over.status, clearedCount(over)]).toEqual(['lost', 1])
  })

  it('takes the referee’s score, whether it comes before or after the reveal', () => {
    const game = newGame(bank, 1)
    const { correct } = currentQuestion(game)
    const official = { type: 'official', cleared: 1, score: 190 } as const
    expect(run(game, { type: 'select', option: correct }, { type: 'lock', elapsed: 0 }, official, { type: 'reveal' }).score).toBe(190)
    expect(run(timed(game, 0), official).score).toBe(190)
    expect(run(timed(game, 0), { ...official, cleared: 0, score: 0 }).score).toBe(200)
  })
})
