const COLORS = ['#f0c257', '#fff0c0', '#5d6fe0', '#f8f3e6', '#b9802a']
const PIECES = Array.from({ length: 54 }, (_, i) => ({
  left: (i * 61.8) % 100,
  size: 7 + ((i * 7) % 8),
  color: COLORS[i % COLORS.length]!,
  time: 3.6 + ((i * 13) % 30) / 10,
  delay: -((i * 17) % 60) / 10,
  drift: `${((i * 43) % 24) - 12}vw`,
  spin: `${360 + ((i * 97) % 900)}deg`,
}))

export const Confetti = () => (
  <div className="confetti pointer-events-none fixed inset-0 overflow-hidden" aria-hidden>
    {PIECES.map((p, i) => (
      <i key={i} style={{ left: `${p.left}%`, width: p.size, height: p.size * (i % 3 ? 1.6 : 1), background: p.color, borderRadius: i % 3 ? 1 : 99, animationDuration: `${p.time}s`, animationDelay: `${p.delay}s`, ['--drift' as string]: p.drift, ['--spin' as string]: p.spin }} />
    ))}
  </div>
)
