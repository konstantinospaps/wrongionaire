import { t } from '../copy'
import type { Standing } from '../party/standings'
import { Avatar } from './Avatar'
import { Icon } from './Icon'

const HEIGHTS = ['h-36 sm:h-44', 'h-24 sm:h-28', 'h-16 sm:h-20']

/** Second, first, third, as on a real podium. Ties stand equally tall. */
export function Podium({ top }: { top: Standing[] }) {
  const order = [top[1], top[0], top[2]].filter((p): p is Standing => p !== undefined)
  return (
    <ol className="flex w-full max-w-xl items-end justify-center gap-2 sm:gap-3">
      {order.map((p) => (
        <li key={p.id} className="flex min-w-0 flex-1 animate-rise flex-col items-center" style={{ animationDelay: `${(3 - p.rank) * 450}ms` }} data-podium={p.rank}>
          {p.rank === 1 && <Icon name="crown" className="size-9 text-gold" />}
          <Avatar name={p.name} avatar={p.avatar} className={p.rank === 1 ? 'size-20 text-2xl' : 'size-14 text-lg'} />
          <b className="mt-2 w-full truncate text-center">{p.name}</b>
          <span className="mb-2 text-sm text-haze tabular-nums">{t.share.points(p.score)}</span>
          <div className={`grid w-full place-items-start justify-center rounded-t-xl pt-2 font-display text-4xl font-extrabold ${HEIGHTS[p.rank - 1]} ${p.rank === 1 ? 'gold-fill text-night' : 'border border-b-0 border-line bg-linear-to-b from-velvet to-stage text-gold'}`}>{p.rank}</div>
        </li>
      ))}
    </ol>
  )
}
