const paths = {
  sound: 'M4 9.5v5h3.5L12 18.5v-13L7.500 9.500zM15.500 9a4 4 0 0 1 0 6M18 6.500a8 8 0 0 1 0 11',
  mute: 'M4 9.500v5h3.500L12 18.500v-13L7.500 9.500zM16 9.500l5 5M21 9.500l-5 5',
  expand: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5',
  shrink: 'M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5',
  close: 'M6 6l12 12M18 6L6 18',
  check: 'M5 12.500l4.500 4.500L19 7.500',
  lock: 'M6.500 11h11v8.500h-11zM8.500 11V8a3.500 3.500 0 0 1 7 0v3',
  crown: 'M4 17.500h16M4.500 8l4 3.500L12 5.500l3.500 6 4-3.500-1.500 7H6z',
  copy: 'M9 9h10v11H9zM5 15V4h10',
  link: 'M10 14a4 4 0 0 0 6 .5l3-3a4 4 0 0 0-5.700-5.700L12 7M14 10a4 4 0 0 0-6-.5l-3 3a4 4 0 0 0 5.700 5.700L12 17',
  share: 'M12 15V4M8 7.500L12 3.500l4 4M5 12v8h14v-8',
  audience: 'M8.500 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM16.500 11.500a2.500 2.500 0 1 0 0-5M3 19c0-3.500 2.500-5.500 5.500-5.500S14 15.500 14 19M16.500 14c2.500 0 4.500 1.800 4.500 5',
  gavel: 'M4 20h9M13.500 4.500l6 6M10.500 7.500l6 6M12 6l6-1.500M9 9l6 6M12 12l-7 5.500',
  swap: 'M4 9h14l-3.500-3.500M20 15H6l3.500 3.500',
  ladder: 'M8 3v18M16 3v18M8 7h8M8 12h8M8 17h8',
  wifi: 'M3 9.500a13 13 0 0 1 18 0M6 13a8.500 8.500 0 0 1 12 0M9 16.500a4 4 0 0 1 6 0M12 20h.01',
  exit: 'M14 4H5v16h9M10 12h11M17.500 8.500L21 12l-3.500 3.500',
} as const

export type IconName = keyof typeof paths

export const Icon = ({ name, className = 'size-5' }: { name: IconName; className?: string }) => (
  <svg viewBox="0 0 24 24" className={`shrink-0 ${className}`} fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d={paths[name]} />
  </svg>
)
