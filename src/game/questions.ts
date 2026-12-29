import { CATEGORIES } from '../party/types'
import type { Question } from './types'

// Any JSON file dropped into src/data/questions joins the game.
const files = import.meta.glob<unknown>('../data/questions/*.json', { eager: true, import: 'default' })

/** Explains what is wrong with a question, or returns null when it is fine. */
export function problemWith(value: unknown): string | null {
  const q = value as Partial<Question> | null
  if (typeof q !== 'object' || q === null) return 'not an object'
  if (typeof q.id !== 'string' || !q.id) return 'missing id'
  if (typeof q.question !== 'string' || !q.question.trim()) return `${q.id}: missing question`
  if (typeof q.explanation !== 'string' || !q.explanation.trim()) return `${q.id}: missing explanation`
  if (!CATEGORIES.includes(q.category!)) return `${q.id}: unknown category`
  if (![1, 2, 3].includes(q.difficulty!)) return `${q.id}: difficulty must be 1, 2 or 3`
  const { answers } = q
  if (!Array.isArray(answers) || answers.length !== 4 || new Set(answers).size !== 4)
    return `${q.id}: needs four different answers`
  if (!answers.every((a) => typeof a === 'string' && a.trim())) return `${q.id}: has an empty answer`
  if (![0, 1, 2, 3].includes(q.correctAnswerIndex!)) return `${q.id}: correctAnswerIndex must be 0 to 3`
  return null
}

/** Keeps the usable questions. One broken entry should not stop the show. */
export function usable(entries: unknown[]): Question[] {
  const ids = new Set<string>()
  return entries.filter((entry): entry is Question => {
    const problem = problemWith(entry)
    if (problem) {
      console.warn('Skipped a question:', problem)
      return false
    }
    const { id } = entry as Question
    if (ids.has(id)) {
      console.warn('Skipped a duplicate question:', id)
      return false
    }
    ids.add(id)
    return true
  })
}

export const SOLO_QUESTIONS = usable(Object.values(files).flat())
