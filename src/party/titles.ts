import { t } from '../copy'
import { crimesOf } from './trials'
import { isVoteMode, type PlayerStats, type RoomPlayer, type RoomState } from './types'

export interface Title {
  player: RoomPlayer
  name: string
  line: string
}

const noStats: PlayerStats = { answered: 0, averageMs: null, votesAgainst: 0, objections: 0, kept: 0, fellFor: 0 }

/**
 * One title each, for what they did in this game. Whoever stands out the most in
 * something gets the title for it, and the rest get a spare. The worst comes last.
 */
export function titlesOf(room: RoomState): Title[] {
  const names = t.party.titleNames
  const left = room.players.filter((p) => !p.left)
  const crimes = crimesOf(room)
  const stats = (p: RoomPlayer) => p.stats ?? noStats
  const outcome = (p: RoomPlayer) => room.trials.find((c) => c.accused === p.id)?.outcome
  const seconds = (p: RoomPlayer) => Math.round((stats(p).averageMs ?? 0) / 100) / 10
  const titles: Title[] = []

  type Kind = Exclude<keyof typeof names, 'spares'>
  /** Gives a title to whoever has the most of something, if that is somebody without one. */
  const most = (kind: Kind, value: (p: RoomPlayer) => number, atLeast = 1, shown = value) => {
    const top = Math.max(...room.players.filter((p) => !p.left).map(value))
    const i = left.findIndex((p) => value(p) === top)
    if (top < atLeast || i < 0) return
    const [player] = left.splice(i, 1)
    titles.push({ player: player!, name: names[kind].name, line: names[kind].line(shown(player!), crimes[player!.id] ?? '') })
  }
  const yes = (kind: Kind, test: (p: RoomPlayer) => boolean) => most(kind, (p) => Number(test(p)))
  const answered = (p: RoomPlayer) => stats(p).answered > 0
  /** The lowest, among those who took part, unless they are all the same. */
  const least = (kind: Kind, value: (p: RoomPlayer) => number) => {
    const all = room.players.filter((p) => !p.left && answered(p)).map(value)
    if (new Set(all).size > 1) most(kind, (p) => (answered(p) ? -value(p) : -Infinity), -1e9, value)
  }

  const { mode } = room.settings
  if (isVoteMode(mode)) {
    most('mostWanted', (p) => stats(p).votesAgainst, 2)
    yes('guilty', (p) => outcome(p) === 'guilty')
    yes('smooth', (p) => outcome(p) === 'forgiven')
    yes('honest', (p) => outcome(p) === 'pleaded')
    yes('clean', (p) => stats(p).votesAgainst === 0)
    most('prosecutor', (p) => stats(p).objections)
    most('mindReader', (p) => p.correct)
  } else if (mode === 'seat') {
    most('liar', (p) => p.fooled ?? 0)
    most('gullible', (p) => stats(p).fellFor)
    most('pokerFace', (p) => stats(p).kept)
    most('detective', (p) => p.correct)
    yes('badLiar', (p) => p.fooled === 0)
  } else {
    most('worst', (p) => p.correct)
  }
  yes('ghost', (p) => !answered(p) && !p.correct)
  if (mode === 'quiz') least('saint', (p) => p.correct)
  if (isVoteMode(mode)) least('loneWolf', (p) => p.correct)
  least('fast', seconds)
  most('slow', seconds)
  left.splice(0).forEach((player, i) => titles.push({ player, ...names.spares[i % names.spares.length]! }))
  return titles.reverse()
}
