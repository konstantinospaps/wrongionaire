import bank from '../data/daily.json'
import { seeded, shuffled } from './random'

/** One theme for each day of the week, from Monday. */
export const THEMES = ['geography', 'tv', 'food', 'films', 'music', 'history', 'animals'] as const
export type Theme = (typeof THEMES)[number]
export const PER_DAY = 5

export interface DailyQuestion {
  text: string
  options: string[]
  /** The slot of the true answer, which is the one that counts here. */
  correct: number
  /** The slot of the joke. */
  funny: number
  note: string
}
export interface Daily {
  day: number
  theme: Theme
  questions: DailyQuestion[]
}

const DAY_MS = 86_400_000
/** Monday 28 December 2026. Day 0. */
const START = Date.UTC(2026, 11, 28)

/** The number of the day on the player's own calendar, whatever their time zone. */
export const dayOf = (now: Date) => Math.round((Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) - START) / DAY_MS)
export const themeOf = (day: number): Theme => THEMES[((day % 7) + 7) % 7]!
export const nextDay = (now: Date) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime()

/** The same five questions, in the same order, for everybody on that day. */
export function dailyOf(day: number): Daily {
  const theme = themeOf(day)
  const all = bank[theme]
  const weeks = Math.floor(all.length / PER_DAY)
  const week = ((Math.floor(day / 7) % weeks) + weeks) % weeks
  const random = seeded(day * 7919 + 17)
  return {
    day,
    theme,
    questions: all.slice(week * PER_DAY, (week + 1) * PER_DAY).map(({ question, answers, note }) => {
      const options = shuffled(answers, random)
      return { text: question, options, correct: options.indexOf(answers[0]!), funny: options.indexOf(answers[1]!), note }
    }),
  }
}
