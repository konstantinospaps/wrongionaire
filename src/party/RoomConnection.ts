import type { RealtimeChannel, SupabaseClient } from '@supabase/supabase-js'
import { ServerClock } from './clock'
import {
  PARTY_ERRORS,
  PartyError,
  type MyLine,
  type Notice,
  type OwnQuestion,
  type PartyErrorCode,
  type RoomReply,
  type RoomSettings,
  type RoomState,
} from './types'

const HEARTBEAT_MS = 4000
/** The server accepts answers for 300 ms past the deadline, so ask after that. */
const QUESTION_GRACE_MS = 320

export interface RoomView {
  room: RoomState
  myId: string
  myChoice: number | null
  myQuestions: OwnQuestion[]
  myLine: MyLine | null
  /** False while this device is out of touch with the server. */
  online: boolean
}

/**
 * One player's live link to one room. It listens for broadcasts, checks in
 * every few seconds to repair anything it missed, and asks the server to move
 * on when a deadline passes. It never decides anything itself.
 */
export class RoomConnection {
  readonly clock = new ServerClock()
  onChange: (view: RoomView) => void = () => {}
  onNotice: (notice: Notice) => void = () => {}
  onEnded: (reason: PartyErrorCode) => void = () => {}

  private room: RoomState | null = null
  private myChoice: number | null = null
  private myQuestions: OwnQuestion[] = []
  private myLine: MyLine | null = null
  private online = true
  private closed = false
  private channel: RealtimeChannel | null = null
  private channelName = ''
  private heartbeat: ReturnType<typeof setInterval> | undefined
  private deadline: ReturnType<typeof setTimeout> | undefined
  private readonly supabase: SupabaseClient
  private readonly myId: string

  constructor(supabase: SupabaseClient, myId: string) {
    this.supabase = supabase
    this.myId = myId
  }

  get view(): RoomView | null {
    if (!this.room) return null
    return { room: this.room, myId: this.myId, myChoice: this.myChoice, myQuestions: this.myQuestions, myLine: this.myLine, online: this.online }
  }

  create(name: string, avatar: number) {
    return this.enter('create_room', { p_name: name, p_avatar: avatar })
  }

  join(code: string, name: string, avatar: number) {
    return this.enter('join_room', { p_code: code, p_name: name, p_avatar: avatar })
  }

  setReady(ready: boolean) {
    return this.act('set_ready', { p_ready: ready })
  }

  updateSettings(s: RoomSettings) {
    return this.act('update_settings', {
      p_question_count: s.questionCount,
      p_seconds: s.seconds,
      p_categories: s.categories,
      p_speed_bonus: s.speedBonus,
      p_mode: s.mode,
      p_trials: s.trials,
    })
  }

  addQuestion(text: string) {
    return this.act('add_question', { p_question: text })
  }

  removeQuestion(id: string) {
    return this.act('remove_question', { p_question: id })
  }

  start() {
    return this.act('start_game')
  }

  answer(position: number, choice: number) {
    return this.act('submit_answer', { p_position: position, p_choice: choice })
  }

  /** In the hot seat: my truth, or my lie about somebody else. */
  write(position: number, text: string) {
    return this.act('write_line', { p_position: position, p_text: text })
  }

  guess(position: number, choice: number) {
    return this.act('guess_truth', { p_position: position, p_choice: choice })
  }

  /** Ends my speech, by pleading guilty or by leaving it to the others. */
  plead(guilty: boolean) {
    return this.act('plead', { p_guilty: guilty })
  }

  objection() {
    return this.act('object')
  }

  judge(guilty: boolean) {
    return this.act('judge', { p_guilty: guilty })
  }

  removePlayer(playerId: string) {
    return this.act('remove_player', { p_player: playerId })
  }

  rematch() {
    return this.act('rematch')
  }

  /** Checks in with the server. Also called when a tab wakes up. */
  sync = async (): Promise<void> => {
    if (this.closed || !this.room) return
    try {
      await this.act('sync_room')
    } catch (error) {
      const code = error instanceof PartyError ? error.code : 'UNKNOWN'
      if (code === 'REMOVED' || code === 'NOT_IN_ROOM' || code === 'ROOM_NOT_FOUND') this.end(code)
    }
  }

  async leave(): Promise<void> {
    const roomId = this.room?.roomId
    this.close()
    if (roomId) await this.supabase.rpc('leave_room', { p_room: roomId })
  }

  /** Stops listening without giving up the seat. */
  close() {
    this.closed = true
    clearInterval(this.heartbeat)
    clearTimeout(this.deadline)
    if (this.channel) void this.supabase.removeChannel(this.channel)
    this.channel = null
  }

  private async enter(fn: string, args: Record<string, unknown>) {
    this.closed = false
    this.accept(await this.call(fn, args))
    clearInterval(this.heartbeat)
    this.heartbeat = setInterval(this.sync, HEARTBEAT_MS)
  }

  private async act(fn: string, args: Record<string, unknown> = {}) {
    if (!this.room) throw new PartyError('NOT_IN_ROOM')
    const reply = await this.call(fn, { p_room: this.room.roomId, ...args })
    if (!this.closed) this.accept(reply)
  }

  private async call(fn: string, args: Record<string, unknown>): Promise<RoomReply> {
    const sentAt = Date.now()
    let result: { data: unknown; error: { message: string } | null; status: number }
    try {
      result = await this.supabase.rpc(fn, args).abortSignal(AbortSignal.timeout(8000))
    } catch (error) {
      this.setOnline(false)
      throw new PartyError('NETWORK', String(error))
    }
    if (result.error) {
      const known = PARTY_ERRORS.find((code) => code === result.error?.message)
      const lost = result.status === 0 || result.status >= 500
      this.setOnline(!lost)
      throw new PartyError(known ?? (lost ? 'NETWORK' : 'UNKNOWN'), result.error.message)
    }
    const reply = result.data as RoomReply
    this.clock.record(sentAt, Date.now(), reply.serverNow)
    this.setOnline(true)
    return reply
  }

  private setOnline(online: boolean) {
    if (this.online === online) return
    this.online = online
    this.emit()
  }

  private accept(reply: RoomReply) {
    const { serverNow: _now, myChoice, myQuestions, myLine, ...state } = reply
    if (!this.room || state.version >= this.room.version) this.myQuestions = myQuestions
    const here = this.room
    const samePlace = here?.gameNo === state.gameNo && here.position === state.position
    if (!here || state.version >= here.version || (samePlace && !this.myLine)) this.myLine = myLine
    this.apply(state, myChoice)
  }

  /** Takes a state unless something newer is already showing. */
  private apply(next: RoomState, myChoice?: number | null) {
    if (this.closed) return
    const previous = this.room
    const sameQuestion =
      previous?.gameNo === next.gameNo && previous.position === next.position
    if (previous && next.version < previous.version) {
      if (sameQuestion && myChoice != null) this.myChoice = myChoice
      return
    }
    if (!next.players.some((p) => p.id === this.myId)) return this.end('REMOVED')

    // A broadcast says nothing about my own choice, so keep what I know.
    if (myChoice !== undefined) this.myChoice = myChoice
    else if (!sameQuestion) {
      this.myChoice = null
      this.myLine = null
    }
    // Which option my own line became is for me only, so ask.
    if (myChoice === undefined && next.phase === 'guessing' && previous?.phase !== 'guessing') setTimeout(this.sync)

    this.room = next
    if (previous && previous.version !== next.version) this.announce(previous, next)
    if (this.channelName !== next.channel) void this.listen(next.channel)
    this.watchDeadline(next)
    this.emit()
  }

  private async listen(name: string) {
    this.channelName = name
    const old = this.channel
    const channel = this.supabase.channel(name, { config: { private: true } })
    this.channel = channel
    if (old) void this.supabase.removeChannel(old)
    channel
      .on('broadcast', { event: 'state' }, ({ payload }) => this.apply(payload as RoomState))
      .on('broadcast', { event: 'moved' }, () => void this.sync())
    await this.supabase.realtime.setAuth()
    if (this.closed || this.channel !== channel) return
    channel.subscribe((status) => {
      // Whatever was said before we were listening arrives with this check-in.
      if (status === 'SUBSCRIBED') void this.sync()
    })
  }

  private watchDeadline(room: RoomState) {
    clearTimeout(this.deadline)
    if (room.endsAt === null) return
    const grace = ['question', 'writing', 'guessing'].includes(room.phase) ? QUESTION_GRACE_MS : 20
    // The random part keeps ten browsers from asking in the same instant.
    const wait = Math.max(room.endsAt - this.clock.now(), 0) + grace + Math.random() * 200
    this.deadline = setTimeout(async () => {
      const { version } = room
      await this.sync()
      if (!this.closed && this.room?.version === version) {
        this.deadline = setTimeout(() => this.room && this.watchDeadline(this.room), 500)
      }
    }, wait)
  }

  private announce(before: RoomState, after: RoomState) {
    const known = new Map(before.players.map((p) => [p.id, p]))
    for (const player of after.players) {
      const was = known.get(player.id)
      known.delete(player.id)
      if (player.id === this.myId) continue
      const { name } = player
      if (!was || (was.left && !player.left)) this.onNotice({ kind: 'joined', name })
      else if (!was.left && player.left) this.onNotice({ kind: 'left', name })
      else if (was.connected && !player.connected && !player.left) this.onNotice({ kind: 'dropped', name })
      else if (!was.connected && player.connected) this.onNotice({ kind: 'returned', name })
    }
    for (const gone of known.values()) {
      if (!gone.left) this.onNotice({ kind: 'left', name: gone.name })
    }
    if (before.hostId !== after.hostId) {
      const host = after.players.find((p) => p.id === after.hostId)
      if (host) this.onNotice({ kind: 'host', name: host.name, isMe: host.id === this.myId })
    }
  }

  private emit() {
    const view = this.view
    if (view && !this.closed) this.onChange(view)
  }

  private end(reason: PartyErrorCode) {
    if (this.closed) return
    this.close()
    this.onEnded(reason)
  }
}
