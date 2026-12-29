import { t } from '../copy'
import { LADDER } from '../game/ladder'

/** All fifteen prizes, highest first. */
export const Ladder = ({ index }: { index: number }) => (
  <ol className="flex flex-col-reverse gap-0.5" aria-label={t.solo.ladder}>
    {LADDER.map((prize, i) => (
      <li key={prize} aria-current={i === index ? 'step' : undefined}
        className={`flex items-center justify-between gap-4 rounded-lg px-3 py-[.3rem] tabular-nums transition-colors duration-500 ${i === index ? 'gold-fill font-extrabold text-night shadow-[0_0_24px_-4px_#f0c257]' : i < index ? 'text-gold' : (i + 1) % 5 === 0 ? 'font-bold text-ivory' : 'text-haze'}`}>
        <span className="w-6 text-sm">{i + 1}</span>
        <span>{t.number(prize)}</span>
      </li>
    ))}
  </ol>
)
