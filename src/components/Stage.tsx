import type { ReactNode } from 'react'

export type Mood = 'idle' | 'tense' | 'right' | 'wrong'

/** The set behind every screen. Its lights follow what is happening on stage. */
export function Stage({ mood = 'idle', audience = false, children }: { mood?: Mood; audience?: boolean; children: ReactNode }) {
  return (
    <div className="relative isolate min-h-dvh">
      <div className={`stage-${mood} pointer-events-none fixed inset-0 -z-10 overflow-hidden bg-night`} aria-hidden>
        <div className="absolute inset-0 bg-[radial-gradient(90%_70%_at_50%_30%,#1c2560_0%,#0b0f2c_55%,#060817_100%)]" />
        <div className="beam beam-left" />
        <div className="beam beam-right" />
        <div className="absolute -bottom-[14vh] left-1/2 h-[34vh] w-[150vw] -translate-x-1/2 rounded-[50%] border-t-2 border-gold/40 bg-[radial-gradient(60%_90%_at_50%_0%,#26307a_0%,#0c1130_70%)]" />
        <div className={`absolute inset-0 bg-night transition-opacity duration-700 ${mood === 'tense' ? 'opacity-55' : 'opacity-0'}`} />
        <div className={`absolute inset-0 bg-[radial-gradient(70%_60%_at_50%_45%,#7a1230_0%,transparent_100%)] transition-opacity duration-500 ${mood === 'wrong' ? 'opacity-80' : 'opacity-0'}`} />
        {audience && <Audience />}
      </div>
      {children}
    </div>
  )
}

const HEADS = Array.from({ length: 26 }, (_, i) => ({ x: i * 62 + ((i * 37) % 23), y: 58 + ((i * 53) % 26), r: 21 + ((i * 29) % 8), bun: i % 5 === 2 }))

/** The front row, seen from behind and lit from the stage. */
const Audience = () => (
  <svg viewBox="0 0 1600 150" preserveAspectRatio="xMidYMax slice" className="absolute inset-x-0 bottom-0 h-[15vh] w-full">
    {HEADS.map(({ x, y, r, bun }) => (
      <g key={x} fill="#04050f" stroke="#c9963d" strokeOpacity=".55" strokeWidth="1.5">
        {bun && <circle cx={x} cy={y - r - 6} r={9} />}
        <path d={`M${x - 46} 160 Q${x - 44} ${y + r + 8} ${x} ${y + r + 2} Q${x + 44} ${y + r + 8} ${x + 46} 160z`} />
        <circle cx={x} cy={y} r={r} />
      </g>
    ))}
  </svg>
)
