import { QUESTIONS_PER_GAME } from './ladder'

// The database counts by these same rules, in private.solo_seconds and
// private.solo_points. A change here needs one there.

/** Questions in a full run. Nobody is expected to see the last one. */
export const RUN_LENGTH = 100
export const STREAK = 5
export const STREAK_BONUS = 500
export const LIFELINE_BONUS = 1000

/** Seconds for question n, counted from 1. It never gets longer. */
export const secondsFor = (n: number) => (n <= 5 ? 30 : n <= 10 ? 25 : n <= 15 ? 20 : n <= 25 ? 15 : 12)

export interface Points {
  base: number
  speed: number
  streak: number
  lifelines: number
  total: number
}

/** What a right answer to question n is worth. */
export function pointsFor(n: number, elapsedMs: number, unusedLifelines: number): Points {
  const base = n <= 5 ? 100 : n <= 10 ? 200 : n <= QUESTIONS_PER_GAME ? 300 : 400
  const limit = secondsFor(n)
  // As much again for speed, all of it within the first three seconds.
  const speed = Math.round((base * Math.max(0, Math.min(1, (limit - elapsedMs / 1000) / (limit - 3)))) / 10) * 10
  const streak = n % STREAK === 0 ? STREAK_BONUS : 0
  const lifelines = n === QUESTIONS_PER_GAME ? LIFELINE_BONUS * unusedLifelines : 0
  return { base, speed, streak, lifelines, total: base + speed + streak + lifelines }
}
