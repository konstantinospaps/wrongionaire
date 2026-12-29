import { animate, motion, useReducedMotion } from 'motion/react'
import { useEffect, useRef, useState } from 'react'
import { t } from '../copy'
import { standings } from '../party/standings'
import type { RoomPlayer } from '../party/types'
import { Avatar } from './Avatar'
import { GuiltyBadge } from './GuiltyBadge'

/** Counts from the old score to the new one. */
function Score({ value }: { value: number }) {
  const ref = useRef<HTMLSpanElement>(null)
  const shown = useRef(value)
  const still = useReducedMotion()
  useEffect(() => {
    if (still || shown.current === value) {
      shown.current = value
      if (ref.current) ref.current.textContent = t.number(value)
      return
    }
    const run = animate(shown.current, value, {
      duration: 0.9,
      onUpdate: (n) => {
        shown.current = n
        if (ref.current) ref.current.textContent = t.number(Math.round(n))
      },
    })
    return () => run.stop()
  }, [value, still])
  return <span ref={ref}>{t.number(value)}</span>
}

/**
 * With `fromPrevious`, opens on the standings before this question, then the
 * points land and the rows slide to their new places.
 */
export function Leaderboard({ players, myId, asked, crimes = {}, fromPrevious = false, tally }: { tally?: (p: RoomPlayer) => string;  players: RoomPlayer[]; crimes?: Record<string, string>; myId: string; asked: number; fromPrevious?: boolean }) {
  const [settled, setSettled] = useState(!fromPrevious)
  useEffect(() => {
    if (settled) return
    const timer = setTimeout(() => setSettled(true), 700)
    return () => clearTimeout(timer)
  }, [settled])
  const scoreOf = (p: RoomPlayer) => (settled ? p.score : p.score - (p.points ?? 0))
  return (
    <ol className="flex w-full flex-col gap-2" aria-label={t.party.leaderboard}>
      {standings(players, scoreOf).map((p) => (
        <motion.li layout key={p.id} transition={{ type: 'spring', stiffness: 260, damping: 28 }} data-player={p.name} data-score={p.score} data-rank={p.rank}
          className={`grid min-h-14 grid-cols-[1.75rem_auto_minmax(0,1fr)_auto] items-center gap-3 rounded-2xl border px-3 py-1.5 ${p.rank === 1 && scoreOf(p) > 0 ? 'border-gold bg-[#3a2c10]' : 'border-line bg-stage'} ${p.id === myId ? 'ring-2 ring-gold-light/70' : ''}`}>
          <span className="text-center font-display text-xl font-extrabold text-gold tabular-nums">{p.rank}</span>
          <Avatar name={p.name} avatar={p.avatar} dim={!p.connected} className="size-10 text-sm" />
          <span className="min-w-0">
            <b className="block truncate">{p.name}{p.id === myId && <span className="font-normal text-haze"> ({t.party.you})</span>}</b>
            <span className="text-sm text-haze">{p.left ? t.party.left : (tally ? tally(p) : t.party.correctCount(p.correct, asked))}</span>
          </span>
          <span className="flex items-baseline gap-2 text-right">
            {fromPrevious && p.points! > 0 && <span className="animate-pop text-sm font-bold text-hit">{t.party.gotIt(p.points!)}</span>}
            <b className="font-display text-2xl tabular-nums"><Score value={scoreOf(p)} /></b>
          </span>
          {crimes[p.id] && <span className="col-span-3 col-start-2 -mt-2 pb-1"><GuiltyBadge crime={crimes[p.id]!} /></span>}
        </motion.li>
      ))}
    </ol>
  )
}
