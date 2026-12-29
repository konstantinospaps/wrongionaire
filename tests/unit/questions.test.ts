import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import { problemWith, SOLO_QUESTIONS, usable } from '../../src/game/questions'
import type { Question } from '../../src/game/types'
import { CATEGORIES } from '../../src/party/types'

const load = (dir: string): Question[] =>
  readdirSync(dir).flatMap((file) => JSON.parse(readFileSync(`${dir}/${file}`, 'utf8')))
const solo = load('src/data/questions')
// The party questions are private, so a public copy of the code has only the solo set.
const party = existsSync('supabase/questions') ? load('supabase/questions') : []
const banks = [['solo', solo, 10], ['party', party, 10]] as const

describe.each(banks.filter(([, bank]) => bank.length))('%s questions', (_name, bank, perLevel) => {
  it('are all complete', () => expect(bank.map(problemWith).filter(Boolean)).toEqual([]))

  it(`include ${perLevel} of every difficulty in every category`, () => {
    for (const c of CATEGORIES)
      for (const d of [1, 2, 3])
        expect(bank.filter((q) => q.category === c && q.difficulty === d).length, `${c} ${d}`).toBeGreaterThanOrEqual(perLevel)
  })

  it('do not give the answer away by position or length', () => {
    for (const i of [0, 1, 2, 3]) expect(bank.filter((q) => q.correctAnswerIndex === i).length / bank.length).toBeLessThan(0.35)
    const longest = bank.filter((q) => q.answers[q.correctAnswerIndex]!.length === Math.max(...q.answers.map((a) => a.length)))
    expect(longest.length / bank.length).toBeLessThan(0.4)
  })
})

it('has no repeated id or question across both sets', () => {
  const all = [...solo, ...party]
  expect(new Set(all.map((q) => q.id)).size).toBe(all.length)
  expect(new Set(all.map((q) => q.question.toLowerCase())).size).toBe(all.length)
})

it('ships 180 solo questions, and no party question', () => {
  expect(SOLO_QUESTIONS).toHaveLength(180)
  expect(SOLO_QUESTIONS.some((q) => party.some((p) => p.id === q.id))).toBe(false)
})

it('skips broken and duplicate entries instead of crashing', () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  expect(usable([solo[0], solo[0], null, { id: 'x' }, solo[1]])).toHaveLength(2)
  expect(warn).toHaveBeenCalledTimes(3)
})

it.runIf(party.length)('has an up-to-date seed file', () => {
  const seed = readFileSync('supabase/seed.sql', 'utf8')
  for (const q of party) expect(seed).toContain(q.question.replaceAll("'", "''"))
})
