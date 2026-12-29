import type { Category } from '../party/types'

export type Difficulty = 1 | 2 | 3

/** One entry in src/data/questions. */
export interface Question {
  id: string
  category: Category
  difficulty: Difficulty
  question: string
  answers: [string, string, string, string]
  correctAnswerIndex: number
  explanation: string
}

/** A question as dealt to a player, with its answers shuffled. */
export interface DealtQuestion {
  id: string
  category: Category
  difficulty: Difficulty
  text: string
  options: string[]
  /** Which answer of the original question each option is. */
  order: number[]
  correct: number
  explanation: string
}

export type Lifeline = 'fifty' | 'audience' | 'swap'
