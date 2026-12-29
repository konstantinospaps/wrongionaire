import { beforeEach, expect, it, vi } from 'vitest'
import bank from '../../src/data/daily.json'
import { dailyOf, dayOf, PER_DAY, THEMES } from '../../src/game/daily'
import { dailyProgress, saveDailyPick } from '../../src/lib/daily'

beforeEach(() => {
  const kept = new Map<string, string>()
  vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => kept.set(k, v) })
})

it('has full weeks of complete questions in every theme', () => {
  const all = THEMES.flatMap((theme) => bank[theme])
  for (const theme of THEMES) expect(bank[theme].length % PER_DAY).toBe(0)
  expect(new Set(all.map((q) => q.question)).size).toBe(all.length)
  for (const q of all) {
    expect(new Set(q.answers).size, q.question).toBe(4)
    expect(q.note.trim(), q.question).toBeTruthy()
  }
})

it('counts days by the calendar, also when the clocks change', () => {
  expect(dayOf(new Date(2026, 11, 28, 0, 1))).toBe(0)
  expect(dayOf(new Date(2026, 11, 28, 23, 59))).toBe(0)
  expect(dayOf(new Date(2027, 2, 28, 12))).toBe(90)
  expect(dayOf(new Date(2027, 2, 29, 0, 1))).toBe(91)
})

it('gives everyone the same five, a new theme daily, and nothing twice for four weeks', () => {
  expect(dailyOf(3)).toEqual(dailyOf(3))
  expect(dailyOf(0).theme).toBe('geography')
  const days = Array.from({ length: 28 }, (_, day) => dailyOf(day))
  expect(new Set(days.flatMap((d) => d.questions.map((q) => q.text))).size).toBe(140)
  for (const { theme, questions } of [...days, dailyOf(-3), dailyOf(1000)]) {
    expect(questions).toHaveLength(5)
    for (const q of questions) {
      const source = bank[theme].find((b) => b.question === q.text)!
      expect([q.options[q.correct], q.options[q.funny]]).toEqual(source.answers.slice(0, 2))
    }
  }
  const slots = days.flatMap((d) => d.questions.map((q) => q.correct))
  for (const i of [0, 1, 2, 3]) expect(slots.filter((s) => s === i).length).toBeGreaterThan(20)
})

it('keeps a streak over finished days, and loses it after a missed one', () => {
  const play = (day: number, answers = PER_DAY) => {
    let p = dailyProgress(day)
    for (let i = 0; i < answers; i++) p = saveDailyPick(p, 1)
    return p
  }
  expect(play(4).streak).toBe(1)
  expect(dailyProgress(4)).toMatchObject({ picks: [1, 1, 1, 1, 1], streak: 1 })
  expect(play(5).streak).toBe(2)
  play(6, 3) // started, never finished
  expect(dailyProgress(6)).toMatchObject({ picks: [1, 1, 1], streak: 2 })
  expect(dailyProgress(7).streak).toBe(0)
  expect(play(7).streak).toBe(1)
})
