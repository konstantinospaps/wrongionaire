import { expect, it } from 'vitest'
import { en } from '../../src/copy/en'
import { ServerClock } from '../../src/party/clock'
import { standings } from '../../src/party/standings'
import type { RoomPlayer } from '../../src/party/types'

it('reads the server time through a slow, lopsided connection', () => {
  const clock = new ServerClock(() => 1000)
  clock.record(0, 900, 60_800) // slow: suggests 60,350 ahead
  clock.record(1000, 1040, 61_020) // fast: 60,000 ahead
  expect(clock.offset).toBe(60_000)
  expect(clock.now()).toBe(61_000)
})

it('shares ranks between equal scores', () => {
  const p = (name: string, score: number) => ({ name, score }) as RoomPlayer
  expect(standings([p('Cy', 100), p('Ana', 250), p('Bo', 100), p('Di', 0)]).map((s) => [s.name, s.rank]))
    .toEqual([['Ana', 1], ['Bo', 2], ['Cy', 2], ['Di', 4]])
})

it('writes places properly and has a verdict for every result', () => {
  expect([1, 2, 3, 4, 11, 12, 13, 21].map(en.place)).toEqual(['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st'])
  for (const of of [10, 15]) for (let n = 0; n <= of; n++) expect(en.party.verdicts.some((v) => n / of >= v.atLeast)).toBe(true)
  for (let n = 0; n < 15; n++) expect(en.over.messages.some((m) => n <= m.upTo)).toBe(true)
})
