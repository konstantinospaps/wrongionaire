import { useId } from 'react'

/** The Wrong: a coin struck with the X that means "correct" on this show. */
export function Emblem({ className = 'size-10', bulbs = false }: { className?: string; bulbs?: boolean }) {
  const id = useId()
  return (
    <svg viewBox="0 0 200 200" className={className} aria-hidden>
      <defs>
        <linearGradient id={`${id}rim`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#fff3c9" /><stop offset=".45" stopColor="#e9b84f" /><stop offset=".6" stopColor="#8f6018" /><stop offset="1" stopColor="#f4cf7c" />
        </linearGradient>
        <radialGradient id={`${id}face`} cx=".4" cy=".3" r=".85">
          <stop offset="0" stopColor="#2b3687" /><stop offset="1" stopColor="#090d29" />
        </radialGradient>
      </defs>
      <circle cx="100" cy="100" r="98" fill={`url(#${id}rim)`} />
      <circle cx="100" cy="100" r="78" fill="#7a4f12" />
      <circle cx="100" cy="102" r="76" fill={`url(#${id}face)`} />
      {bulbs && Array.from({ length: 24 }, (_, i) => {
        const a = (i / 24) * Math.PI * 2
        return <circle key={i} cx={100 + Math.cos(a) * 88} cy={100 + Math.sin(a) * 88} r="4.200" fill="#fffbe8" stroke="#a8741f" className="animate-pulse-gold" style={{ animationDelay: `${(i % 3) * 0.5}s` }} />
      })}
      {/* Each arm is a bevelled bar: a lit facet and a shaded one. */}
      {[45, 135, 225, 315].map((angle) => (
        <g key={angle} transform={`rotate(${angle} 100 100)`}>
          <path d="M100 100L86 86V38L100 26z" fill={angle > 90 && angle < 270 ? '#c08a2f' : '#fff0c0'} />
          <path d="M100 100L114 86V38L100 26z" fill={angle > 180 ? '#f0c257' : '#a87322'} />
        </g>
      ))}
      <path d="M52 40A78 78 0 0 1 118 26" stroke="#fff" strokeOpacity=".5" strokeWidth="5" strokeLinecap="round" fill="none" />
    </svg>
  )
}
