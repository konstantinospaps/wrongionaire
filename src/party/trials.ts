import { t } from '../copy'
import type { RoomState } from './types'

/** What each convicted player wears next to their name for the rest of the game. */
export const crimesOf = (room: RoomState): Record<string, string> =>
  Object.fromEntries(
    room.trials
      .filter((c) => c.outcome === 'guilty' || c.outcome === 'pleaded')
      .map((c) => [c.accused, t.party.crime(c.question)]),
  )
