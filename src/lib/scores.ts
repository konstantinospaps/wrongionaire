import { storage } from './storage'

export interface HighScore {
  cleared: number
  prize: number
  /** Milliseconds since 1970. */
  at: number
}

const KEEP = 5

const valid = (s: unknown): s is HighScore => {
  const score = s as HighScore | null
  return [score?.cleared, score?.prize, score?.at].every((n) => typeof n === 'number' && Number.isFinite(n))
}

export function highScores(): HighScore[] {
  const saved = storage.read<unknown>('scores', [])
  return Array.isArray(saved) ? saved.filter(valid).slice(0, KEEP) : []
}

/** Saves a result. Returns true when it beats everything before it. */
export function saveScore(score: HighScore): boolean {
  if (score.cleared === 0) return false
  const before = highScores()
  const isBest = score.prize > (before[0]?.prize ?? 0)
  storage.write('scores', [...before, score].sort((a, b) => b.prize - a.prize || a.at - b.at).slice(0, KEEP))
  return isBest
}
