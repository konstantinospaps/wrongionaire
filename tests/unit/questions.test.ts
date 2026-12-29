import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import { en } from '../../src/copy/en'
import { problemWith, SOLO_QUESTIONS, usable } from '../../src/game/questions'
import type { Question } from '../../src/game/types'
import { CATEGORIES } from '../../src/party/types'

const load = (dir: string): Question[] =>
  readdirSync(dir).flatMap((file) => JSON.parse(readFileSync(`${dir}/${file}`, 'utf8')))
const solo = load('src/data/questions')
// The live party questions are private, so a public copy of the code has only the solo set.
const party = existsSync('supabase/questions') ? load('supabase/questions') : []
const banks = [['solo', solo, 10], ['party', party, 10]] as const
const voteFiles = ['who-in-this-room', 'who-in-this-room-18']
const ownVotes = voteFiles.every((file) => existsSync(`supabase/${file}.json`))
const votes: { id: string; question: string; explanation: string }[] = (ownVotes ? voteFiles : ['who-in-this-room.example']).flatMap((file) => JSON.parse(readFileSync(`supabase/${file}.json`, 'utf8')))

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

it('ships 240 solo questions, and no party question', () => {
  expect(SOLO_QUESTIONS).toHaveLength(240)
  expect(SOLO_QUESTIONS.some((q) => party.some((p) => p.id === q.id))).toBe(false)
})

it('skips broken and duplicate entries instead of crashing', () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  expect(usable([solo[0], solo[0], null, { id: 'x' }, solo[1]])).toHaveLength(2)
  expect(warn).toHaveBeenCalledTimes(3)
})

it('has a punchline with a name for every "Who in this room?" question', () => {
  expect(votes.length).toBeGreaterThanOrEqual(ownVotes ? 90 + 60 : 15)
  expect(new Set(votes.map((q) => q.id)).size).toBe(votes.length)
  expect(new Set(votes.map((q) => q.question)).size).toBe(votes.length)
  for (const q of votes) {
    expect(q.question).toMatch(/^Who .{5,130}\?$/)
    expect(q.explanation).toContain('{name}')
  }
})

it('turns what a player types into a question', () => {
  const ask = en.party.ownQuestion
  expect(ask(' snore ')).toBe('Who is most likely to snore?')
  expect(ask('snore??')).toBe('Who is most likely to snore?')
  expect(ask('Who snores?')).toBe('Who snores?')
  expect(ask(' ? ')).toBe('')
})

it.runIf(party.length && ownVotes)('has an up-to-date seed file', () => {
  const seed = readFileSync('supabase/seed.sql', 'utf8')
  for (const q of [...party, ...votes]) expect(seed).toContain(q.question.replaceAll("'", "''"))
})
