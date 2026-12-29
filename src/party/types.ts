export const CATEGORIES = [
  'Men vs Women',
  'Relationships',
  'Dating',
  'Everyday Life',
  'Social Stereotypes',
  'Absolutely Ridiculous',
] as const
export type Category = (typeof CATEGORIES)[number]

export type Phase = 'lobby' | 'countdown' | 'question' | 'reveal' | 'leaderboard' | 'finished'

/** quiz: guess the stereotype. room: vote for one of the players. */
export type PartyMode = 'quiz' | 'room'
export const MIN_PLAYERS: Record<PartyMode, number> = { quiz: 2, room: 3 }
export const MAX_OWN_QUESTIONS = 5

export interface OwnQuestion {
  id: string
  text: string
}

export interface RoomSettings {
  mode: PartyMode
  questionCount: 10 | 15
  seconds: 15 | 20 | 30
  categories: Category[]
  speedBonus: boolean
}

export interface RoomPlayer {
  id: string
  name: string
  avatar: number
  ready: boolean
  connected: boolean
  left: boolean
  score: number
  correct: number
  /** Whether they have locked an answer. What they chose stays secret until the reveal. */
  answered: boolean
  /** Always null in a vote: those stay anonymous. */
  choice?: number | null
  points?: number
  isCorrect?: boolean
}

export interface RoomQuestion {
  text: string
  category: Category | 'Who in This Room?'
  options: string[]
  /** Only sent once the question is over. */
  correct?: number
  explanation?: string | null
  /** In a vote: who each option is, and whether a player wrote the question. */
  candidates?: string[]
  own?: boolean
  /** In a vote, once it is over: votes per option, and the most-voted options. */
  votes?: number[]
  winners?: number[]
}

/** The room as the server describes it. Browsers display it and never change it. */
export interface RoomState {
  roomId: string
  code: string
  channel: string
  version: number
  hostId: string
  phase: Phase
  gameNo: number
  position: number
  startsAt: number | null
  endsAt: number | null
  settings: RoomSettings
  /** How many questions the players have written and not been asked yet. */
  ownQuestions: number
  question: RoomQuestion | null
  players: RoomPlayer[]
}

/** A reply to one player's own request also carries what only they may know. */
export interface RoomReply extends RoomState {
  serverNow: number
  myChoice: number | null
  myQuestions: OwnQuestion[]
}

export const PARTY_ERRORS = [
  'NOT_SIGNED_IN',
  'BAD_NAME',
  'TOO_MANY_ROOMS',
  'ROOM_NOT_FOUND',
  'REMOVED',
  'NOT_IN_ROOM',
  'NOT_HOST',
  'GAME_IN_PROGRESS',
  'ROOM_FULL',
  'NEED_TWO_PLAYERS',
  'NEED_THREE_PLAYERS',
  'BAD_QUESTION',
  'TOO_MANY_QUESTIONS',
  'NOT_ALL_READY',
  'NOT_ENOUGH_QUESTIONS',
  'BAD_SETTINGS',
  'BAD_ANSWER',
  'BAD_PLAYER',
  'TOO_EARLY',
  'TOO_LATE',
  'ALREADY_ANSWERED',
  'NETWORK',
  'UNKNOWN',
] as const
export type PartyErrorCode = (typeof PARTY_ERRORS)[number]

export class PartyError extends Error {
  readonly code: PartyErrorCode
  constructor(code: PartyErrorCode, detail?: string) {
    super(detail ?? code)
    this.name = 'PartyError'
    this.code = code
  }
}

export type Notice =
  | { kind: 'joined' | 'left' | 'dropped' | 'returned'; name: string }
  | { kind: 'host'; name: string; isMe: boolean }
