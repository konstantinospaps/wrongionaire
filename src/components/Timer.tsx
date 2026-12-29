import { useEffect, useState } from 'react'
import { t } from '../copy'
import { sound } from '../lib/sound'

/** Milliseconds left until a server time, by the server's clock. */
export function useRemaining(endsAt: number | null, now: () => number): number {
  const [left, setLeft] = useState(() => (endsAt === null ? 0 : Math.max(0, endsAt - now())))
  useEffect(() => {
    if (endsAt === null) return
    const update = () => setLeft(Math.max(0, endsAt - now()))
    update()
    const timer = setInterval(update, 100)
    return () => clearInterval(timer)
  }, [endsAt, now])
  return left
}

const R = 44
const ROUND = 2 * Math.PI * R

export function Timer({ endsAt, total, now, quiet, hidden, small }: { small?: boolean; endsAt: number; total: number; now: () => number; quiet: boolean; hidden: boolean }) {
  const left = useRemaining(endsAt, now)
  const seconds = Math.min(Math.ceil(left / 1000), total)
  const urgent = seconds <= 5
  useEffect(() => {
    if (urgent && !quiet && seconds > 0) sound.play('tick')
  }, [seconds, urgent, quiet])
  return (
    <div className={`relative ${small ? 'size-14' : 'size-20'} shrink-0 sm:size-24 ${hidden ? 'invisible' : ''} ${urgent ? 'text-miss' : 'text-gold'}`} role="timer" aria-label={t.party.secondsLeft(seconds)} data-timer={seconds}>
      <svg viewBox="0 0 100 100" className="size-full -rotate-90">
        <circle cx="50" cy="50" r={R} fill="#0c1130" stroke="#35407c" strokeWidth="7" />
        <circle cx="50" cy="50" r={R} fill="none" stroke="currentColor" strokeWidth="7" strokeLinecap="round"
          strokeDasharray={ROUND} strokeDashoffset={ROUND * (1 - Math.min(1, left / (total * 1000)))} className="transition-[stroke-dashoffset,stroke] duration-100 ease-linear" />
      </svg>
      <span key={urgent ? seconds : 'calm'} className={`absolute inset-0 grid place-items-center font-display ${small ? 'text-2xl' : 'text-3xl'} font-extrabold tabular-nums sm:text-4xl ${urgent ? 'animate-pop' : ''}`}>{seconds}</span>
    </div>
  )
}
