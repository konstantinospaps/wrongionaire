import { PER_DAY } from '../game/daily'
import { storage } from './storage'

export interface DailyProgress {
  day: number
  /** The slots chosen so far. */
  picks: number[]
  /** Days finished in a row, up to the last finished day. */
  streak: number
  lastDone: number | null
}

const fresh = { picks: [], streak: 0, lastDone: null }

/** Where this browser stands today. A missed day ends the streak. */
export function dailyProgress(day: number): DailyProgress {
  const saved = storage.read<Partial<DailyProgress> | null>('daily', null)
  const s = saved && typeof saved === 'object' ? { ...fresh, ...saved } : fresh
  const alive = s.lastDone === day || s.lastDone === day - 1
  const picks = saved?.day === day && Array.isArray(s.picks) ? s.picks.filter((p) => [0, 1, 2, 3].includes(p)).slice(0, PER_DAY) : []
  return { day, picks, streak: alive ? s.streak : 0, lastDone: s.lastDone }
}

/** Saves an answer, and the streak along with the last one. */
export function saveDailyPick(before: DailyProgress, pick: number): DailyProgress {
  const picks = [...before.picks, pick]
  const done = picks.length === PER_DAY && before.lastDone !== before.day
  const next = { ...before, picks, ...(done && { streak: before.streak + 1, lastDone: before.day }) }
  storage.write('daily', next)
  return next
}
