/** Prize for clearing each question, in Wrongs, the show's worthless currency. */
export const LADDER = [
  10, 50, 100, 250, 750, 1_500, 3_000, 7_500, 15_000, 30_000, 75_000, 150_000, 300_000, 600_000,
  1_000_000,
] as const

export const QUESTIONS_PER_GAME = LADDER.length

export const prizeAfter = (cleared: number) => (cleared > 0 ? LADDER[Math.min(cleared, LADDER.length) - 1]! : 0)

/** Questions 1-5 are easy, 6-10 medium, 11-15 hard. */
export const difficultyAt = (index: number) => (Math.min(Math.floor(index / 5), 2) + 1) as 1 | 2 | 3
