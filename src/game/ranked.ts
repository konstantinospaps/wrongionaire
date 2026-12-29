import type { SupabaseClient } from '@supabase/supabase-js'
import { ensureGuest, getClient } from '../party/supabase'
import type { DealtQuestion } from './types'

export interface Standing { position: number; cleared: number; score: number; over: boolean }
export interface BoardRow { rank: number; name: string; score: number; cleared: number; isMe: boolean }
export interface BoardList { top: BoardRow[]; mine: { score: number; cleared: number; rank: number } | null }
export interface Board { week: BoardList; all: BoardList; name: string | null }

const RETRY_MS = [600, 1500]
class Refused extends Error {}

async function call<T>(supabase: SupabaseClient, fn: string, args: Record<string, unknown> = {}): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    let refusal: string | undefined
    try {
      const { data, error, status } = await supabase.rpc(fn, args).abortSignal(AbortSignal.timeout(6000))
      if (!error) return data as T
      if (status > 0 && status < 500) refusal = error.message
    } catch { /* no connection */ }
    if (refusal !== undefined) throw new Refused(refusal)
    const wait = RETRY_MS[attempt]
    if (wait === undefined) throw new Error('No connection')
    await new Promise((resolve) => setTimeout(resolve, wait))
  }
}

/**
 * A run as the database sees it. Every move is sent in order, in the background,
 * so the game never waits for it. When that fails, the game goes on but the rest
 * of the run no longer counts.
 */
export class RankedRun {
  onStanding: (standing: Standing) => void = () => {}
  onLost: () => void = () => {}
  private id = ''
  private lost = false
  private queue: Promise<void>

  constructor(private readonly supabase: SupabaseClient = getClient()) {
    this.queue = this.guard(async () => {
      await ensureGuest(supabase)
      this.id = (await call<{ run: string }>(supabase, 'start_solo')).run
    })
  }

  open(position: number, { id, order }: DealtQuestion) { this.move(position, 'open', { p_question: id, p_order: order }) }
  swap(position: number, { id, order }: DealtQuestion) { this.move(position, 'swap', { p_question: id, p_order: order }) }
  help(position: number, lifeline: 'fifty' | 'audience') { this.move(position, lifeline) }
  /** Null when the time ran out. */
  answer(position: number, choice: number | null) { this.move(position, 'answer', { p_choice: choice }) }

  /** Resolves when everything sent so far has arrived, or never will. */
  settled = () => this.queue

  private move(position: number, move: string, more: Record<string, unknown> = {}) {
    this.queue = this.queue.then(() => this.guard(async () => {
      this.onStanding(await call<Standing>(this.supabase, 'solo_move', { p_run: this.id, p_position: position, p_move: move, ...more }))
    }))
  }

  private async guard(work: () => Promise<void>) {
    if (this.lost) return
    try {
      await work()
    } catch (error) {
      console.warn('This run no longer counts:', error)
      this.lost = true
      this.onLost()
    }
  }
}

export const fetchBoard = (supabase = getClient()) => call<Board>(supabase, 'solo_board')

export type SignError = 'BAD_NAME' | 'NAME_TAKEN' | 'NETWORK'
/** Signs the board, or leaves it with an empty name. */
export async function signBoard(name: string, supabase = getClient()): Promise<Board | SignError> {
  try {
    return await call<Board>(supabase, 'sign_solo', { p_name: name })
  } catch (error) {
    const { message } = error as Error
    return message === 'BAD_NAME' || message === 'NAME_TAKEN' ? message : 'NETWORK'
  }
}
