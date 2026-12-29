import { useCallback, useEffect, useRef, useState } from 'react'
import { t } from '../copy'
import { sound } from '../lib/sound'
import { storage } from '../lib/storage'
import { RoomConnection, type RoomView } from './RoomConnection'
import { ensureGuest, getClient, partyConfigured } from './supabase'
import { PartyError, type PartyErrorCode } from './types'

interface Seat {
  code: string
  name: string
  avatar: number
}

export interface Toast {
  id: number
  text: string
}

const isSeat = (s: Seat | null): s is Seat => typeof s?.code === 'string' && typeof s.name === 'string'

/** The seat this browser held last, so a reload or a dead battery can recover it. */
export const lastSeat = (): Seat | null => {
  const seat = storage.read<Seat | null>('seat', null)
  return isSeat(seat) ? seat : null
}

export const inviteCode = () => /^#join-([0-9a-z]{6})$/i.exec(location.hash)?.[1]?.toUpperCase() ?? null
export const inviteLink = (code: string) => `${location.origin}${location.pathname}#join-${code}`

export function useParty() {
  const connection = useRef<RoomConnection | null>(null)
  const [view, setView] = useState<RoomView | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<PartyErrorCode | null>(null)
  const [toasts, setToasts] = useState<Toast[]>([])
  const nextToast = useRef(0)

  const toast = useCallback((text: string) => {
    const id = nextToast.current++
    setToasts((all) => [...all.slice(-1), { id, text }])
    setTimeout(() => setToasts((all) => all.filter((x) => x.id !== id)), 3500)
  }, [])

  /** Runs one request, and shows what went wrong if it fails. */
  const run = useCallback(async (work: () => Promise<unknown>) => {
    setBusy(true)
    setError(null)
    try {
      await work()
      return true
    } catch (problem) {
      const code = problem instanceof PartyError ? problem.code : 'UNKNOWN'
      if (code === 'UNKNOWN') console.error(problem)
      setError(code)
      return false
    } finally {
      setBusy(false)
    }
  }, [])

  const forget = useCallback(() => {
    connection.current?.close()
    connection.current = null
    storage.write('seat', null)
    setView(null)
    if (location.hash) history.replaceState(null, '', location.pathname + location.search)
  }, [])

  const enter = useCallback(
    (name: string, avatar: number, code?: string) =>
      run(async () => {
        const supabase = getClient()
        const link = new RoomConnection(supabase, await ensureGuest(supabase))
        link.onChange = setView
        link.onNotice = (notice) => {
          toast(t.party.notice(notice))
          if (notice.kind === 'joined' || notice.kind === 'returned') sound.play('join')
          if (notice.kind === 'left' || notice.kind === 'dropped') sound.play('leave')
        }
        link.onEnded = (reason) => {
          forget()
          setError(reason)
        }
        connection.current?.close()
        connection.current = link
        try {
          await (code ? link.join(code, name, avatar) : link.create(name, avatar))
        } catch (problem) {
          link.close()
          if (connection.current === link) connection.current = null
          // A closed room is not worth offering again.
          if (problem instanceof PartyError && problem.code !== 'NETWORK' && lastSeat()?.code === code) storage.write('seat', null)
          throw problem
        }
        const seat: Seat = { code: link.view!.room.code, name, avatar }
        storage.write('seat', seat)
        storage.write('me', { name, avatar })
        history.replaceState(null, '', `#join-${seat.code}`)
      }),
    [run, toast, forget],
  )

  // Reloading the page inside a room walks straight back in.
  const resumed = useRef(false)
  useEffect(() => {
    if (resumed.current || !partyConfigured) return
    resumed.current = true
    const seat = lastSeat()
    if (seat && inviteCode() === seat.code) void enter(seat.name, seat.avatar, seat.code)
  }, [enter])

  // Phones freeze background tabs, so check in the moment we are back.
  useEffect(() => {
    const wake = () => document.visibilityState === 'visible' && void connection.current?.sync()
    document.addEventListener('visibilitychange', wake)
    window.addEventListener('online', wake)
    return () => {
      document.removeEventListener('visibilitychange', wake)
      window.removeEventListener('online', wake)
    }
  }, [])

  // Going back to the landing page keeps the seat but stops listening.
  useEffect(() => () => connection.current?.close(), [])

  const act = useCallback(
    (work: (link: RoomConnection) => Promise<unknown>) => run(async () => connection.current && (await work(connection.current))),
    [run],
  )

  const leave = useCallback(() => {
    const link = connection.current
    connection.current = null
    void link?.leave()
    forget()
  }, [forget])

  const now = useCallback(() => connection.current?.clock.now() ?? Date.now(), [])

  return { view, busy, error, toasts, enter, act, leave, now, clearError: useCallback(() => setError(null), []) }
}

export type Party = ReturnType<typeof useParty>
