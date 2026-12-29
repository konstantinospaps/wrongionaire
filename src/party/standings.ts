import type { RoomPlayer } from './types'

export interface Standing extends RoomPlayer {
  rank: number
}

/** Highest score first. Equal scores share a rank: 1, 2, 2, 4. */
export function standings(players: RoomPlayer[], score = (p: RoomPlayer) => p.score): Standing[] {
  const sorted = [...players].sort((a, b) => score(b) - score(a) || a.name.localeCompare(b.name))
  return sorted.map((p) => ({ ...p, rank: sorted.findIndex((q) => score(q) === score(p)) + 1 }))
}
