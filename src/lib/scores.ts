import { storage } from './storage'

export interface HighScore {
  cleared: number
  prize: number
  /** Missing for games from before there were points. */
  points?: number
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
  const better = (a: HighScore, b: HighScore) => (b.points ?? 0) - (a.points ?? 0) || b.prize - a.prize || a.at - b.at
  const isBest = !before[0] || better(score, { ...before[0], at: 0 }) < 0
  storage.write('scores', [...before, score].sort(better).slice(0, KEEP))
  return isBest
}
