import { difficultyAt, prizeAfter, QUESTIONS_PER_GAME } from './ladder'
import { seeded, shuffled, type Random } from './random'
import type { DealtQuestion, Lifeline, Question } from './types'

/**
 * choosing: picking an answer. locked: waiting for the reveal.
 * revealed: the intended answer is showing. won / lost: the game is over.
 */
export type SoloStatus = 'choosing' | 'locked' | 'revealed' | 'won' | 'lost'

export interface SoloGame {
  status: SoloStatus
  questions: DealtQuestion[]
  /** Unused questions, for Change the Question. */
  reserve: DealtQuestion[]
  index: number
  selected: number | null
  removed: number[]
  audience: number[] | null
  used: Record<Lifeline, boolean>
  /** What the player chose for each finished question. */
  answers: number[]
}

export type SoloAction =
  | { type: 'new'; seed: number; bank: Question[]; seen?: string[] }
  | { type: 'select'; option: number }
  | { type: 'lock' }
  | { type: 'reveal' }
  | { type: 'next' }
  | { type: 'lifeline'; lifeline: Lifeline; seed: number }

export function deal(question: Question, random: Random): DealtQuestion {
  const order = shuffled([0, 1, 2, 3], random)
  return {
    id: question.id,
    category: question.category,
    difficulty: question.difficulty,
    text: question.question,
    options: order.map((i) => question.answers[i]!),
    correct: order.indexOf(question.correctAnswerIndex),
    explanation: question.explanation,
  }
}

/**
 * Prefers questions the player has not seen. When those run out, the ones seen
 * longest ago come back first. `seen` lists question ids, oldest first.
 */
export function newGame(bank: Question[], seed: number, seen: string[] = []): SoloGame {
  if (bank.length < QUESTIONS_PER_GAME)
    throw new Error(`A game needs ${QUESTIONS_PER_GAME} questions, but only ${bank.length} are available.`)
  const random = seeded(seed)
  const lastSeen = new Map(seen.map((id, i) => [id, i]))
  const age = (q: DealtQuestion) => lastSeen.get(q.id) ?? -1
  const pool = shuffled(bank, random).map((q) => deal(q, random)).sort((a, b) => age(a) - age(b))
  const questions = Array.from({ length: QUESTIONS_PER_GAME }, (_, i) => takeNear(pool, difficultyAt(i)))
  return {
    status: 'choosing',
    questions,
    reserve: pool,
    index: 0,
    selected: null,
    removed: [],
    audience: null,
    used: { fifty: false, audience: false, swap: false },
    answers: [],
  }
}

/** Removes and returns the first question of this difficulty, or the closest there is. */
function takeNear(pool: DealtQuestion[], difficulty: number): DealtQuestion {
  let best = 0
  pool.forEach((q, i) => {
    if (Math.abs(q.difficulty - difficulty) < Math.abs(pool[best]!.difficulty - difficulty)) best = i
  })
  return pool.splice(best, 1)[0]!
}

export const currentQuestion = (game: SoloGame) => game.questions[game.index]!
export const clearedCount = (game: SoloGame) =>
  game.answers.filter((choice, i) => choice === game.questions[i]!.correct).length
export const prizeOf = (game: SoloGame) => prizeAfter(clearedCount(game))

/** Every rule of Solo Mode. An action that is not allowed right now does nothing. */
export function soloReducer(game: SoloGame, action: SoloAction): SoloGame {
  switch (action.type) {
    case 'new':
      return newGame(action.bank, action.seed, action.seen)

    case 'select':
      if (game.status !== 'choosing' || game.removed.includes(action.option)) return game
      return { ...game, selected: action.option }

    case 'lock':
      if (game.status !== 'choosing' || game.selected === null) return game
      return { ...game, status: 'locked' }

    case 'reveal':
      if (game.status !== 'locked') return game
      return { ...game, status: 'revealed', answers: [...game.answers, game.selected!] }

    case 'next':
      if (game.status !== 'revealed') return game
      if (game.selected !== currentQuestion(game).correct) return { ...game, status: 'lost' }
      if (game.index === game.questions.length - 1) return { ...game, status: 'won' }
      return { ...game, ...freshQuestion, index: game.index + 1 }

    case 'lifeline':
      if (game.status !== 'choosing' || game.used[action.lifeline]) return game
      return useLifeline(game, action.lifeline, seeded(action.seed))
  }
}

const freshQuestion = { status: 'choosing', selected: null, removed: [], audience: null } as const satisfies Partial<SoloGame>

function useLifeline(game: SoloGame, lifeline: Lifeline, random: Random): SoloGame {
  const used = { ...game.used, [lifeline]: true }
  const question = currentQuestion(game)

  if (lifeline === 'fifty') {
    const wrong = [0, 1, 2, 3].filter((i) => i !== question.correct)
    const removed = shuffled(wrong, random).slice(0, 2)
    const selected = game.selected !== null && removed.includes(game.selected) ? null : game.selected
    return { ...game, used, removed, selected }
  }
  if (lifeline === 'audience') {
    return { ...game, used, audience: pollAudience(question, game.removed, random) }
  }
  if (game.reserve.length === 0) return game
  const reserve = [...game.reserve]
  const questions = [...game.questions]
  questions[game.index] = takeNear(reserve, question.difficulty)
  return { ...game, ...freshQuestion, used, questions, reserve }
}

/** Whole percentages adding up to 100. The harder the question, the less the crowd knows. */
export function pollAudience(question: DealtQuestion, removed: number[], random: Random): number[] {
  const confidence = { 1: 1.6, 2: 0.9, 3: 0.45 }[question.difficulty]
  const weights = question.options.map((_, i) => {
    if (removed.includes(i)) return 0
    return 0.15 + random() * 0.6 + (i === question.correct ? confidence : 0)
  })
  const total = weights.reduce((a, b) => a + b, 0)
  const votes = weights.map((w) => Math.floor((w / total) * 100))
  const top = votes.indexOf(Math.max(...votes))
  votes[top]! += 100 - votes.reduce((a, b) => a + b, 0)
  return votes
}
