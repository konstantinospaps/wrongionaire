import { expect, it } from 'vitest'
import { titlesOf } from '../../src/party/titles'
import type { PartyMode, PlayerStats, RoomPlayer, RoomState, Trial } from '../../src/party/types'

const none: PlayerStats = { answered: 10, averageMs: 4000, votesAgainst: 0, objections: 0, kept: 0, fellFor: 0 }
const player = (id: number, stats: Partial<PlayerStats> = {}, more: Partial<RoomPlayer> = {}) =>
  ({ id: `p${id}`, name: `P${id}`, avatar: 0, score: 0, correct: 5, fooled: 0, connected: true, ready: false, answered: false, left: false, ...more, stats: { ...none, ...stats } }) as RoomPlayer
const party = (mode: PartyMode, players: RoomPlayer[], trials: Trial[] = []) =>
  ({ settings: { mode }, players, trials, rounds: 10, gameNo: 1, position: 10 }) as unknown as RoomState

it('gives everybody exactly one title, even when nobody did anything', () => {
  for (const mode of ['quiz', 'room', 'adult', 'seat'] as const) {
    for (let n = 2; n <= 10; n++) {
      for (const stats of [{}, { answered: 0, averageMs: null }]) {
        const titles = titlesOf(party(mode, Array.from({ length: n }, (_, i) => player(i, stats, { correct: 0 }))))
        expect(new Set(titles.map((x) => x.player.id)).size).toBe(n)
        expect(new Set(titles.map((x) => x.name)).size).toBe(n)
      }
    }
  }
})

it('saves the most accused for last, and skips those who left', () => {
  const titles = titlesOf(party('room', [
    player(1, { votesAgainst: 2 }), player(2, { votesAgainst: 9 }), player(3), player(4, { votesAgainst: 20 }, { left: true }),
  ]))
  expect(titles).toHaveLength(3)
  expect(titles.at(-1)).toMatchObject({ name: 'Most Wanted', line: 'Accused 9 times, and nobody was surprised.', player: { id: 'p2' } })
  expect(titles.find((x) => x.player.id === 'p3')!.name).toBe('Suspiciously Quiet')
})

it('names the liar and the believer in the hot seat', () => {
  const titles = titlesOf(party('seat', [player(1, {}, { fooled: 4 }), player(2, { fellFor: 3 }), player(3, { kept: 2 })]))
  expect(titles.map((x) => `${x.player.id} ${x.name}`)).toEqual(['p3 Poker Face', 'p2 Believes Anything', 'p1 Best Liar'])
})
