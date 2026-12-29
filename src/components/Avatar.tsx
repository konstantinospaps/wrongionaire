export const AVATARS = [
  ['#f0c257', '#8a4b0f'], ['#ff7a8c', '#8c1747'], ['#5fe0b0', '#0c5f6b'], ['#7fa2ff', '#2a2f9e'], ['#ff9d5c', '#a32a1c'],
  ['#c79bff', '#5a1f9a'], ['#8fe3ff', '#13608f'], ['#e6ef7a', '#4f7414'], ['#ffb3e2', '#a02a83'], ['#d9dcef', '#4a5180'],
] as const

const initials = (name: string) => {
  const words = name.split(' ').filter(Boolean)
  const letters = words.length > 1 ? [words[0]!, words.at(-1)!].map((w) => [...w][0]) : [...(words[0] ?? '?')].slice(0, 2)
  return letters.join('').toUpperCase()
}

export const Avatar = ({ name, avatar, className = 'size-11 text-base', dim }: { name: string; avatar: number; className?: string; dim?: boolean }) => {
  const [light, deep] = AVATARS[avatar] ?? AVATARS[0]
  return (
    <span aria-hidden className={`grid shrink-0 place-items-center rounded-full font-extrabold text-white shadow-[inset_0_0_0_2px_#fff5,0_2px_8px_#0008] transition ${dim ? 'opacity-40 grayscale' : ''} ${className}`}
      style={{ background: `radial-gradient(circle at 32% 24%, ${light}, ${deep} 82%)`, textShadow: '0 1px 3px #0009' }}>
      {initials(name)}
    </span>
  )
}
