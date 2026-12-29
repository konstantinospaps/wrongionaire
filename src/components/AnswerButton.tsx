import type { ReactNode } from 'react'
import { t } from '../copy'
import { Icon } from './Icon'

/**
 * idle: can be chosen. selected: chosen, not locked. locked: final, waiting.
 * right: the intended answer. wrong: the player's miss. faded: the rest.
 * removed: taken away by 50/50.
 */
export type AnswerLook = 'idle' | 'selected' | 'locked' | 'right' | 'wrong' | 'faded' | 'removed'

const looks: Record<AnswerLook, string> = {
  idle: 'border-line bg-stage/90 shadow-[0_0_22px_-10px_#6f82ff] hover:border-gold/80 hover:bg-velvet hover:shadow-[0_0_30px_-6px_rgb(240_194_87/.55)]',
  selected: 'border-gold bg-velvet shadow-[0_0_34px_-4px_rgb(240_194_87/.7)]',
  locked: 'gold-fill border-gold-light text-night shadow-[0_0_46px_-2px_rgb(240_194_87/.8)]',
  right: 'border-hit bg-[#0d5a45] shadow-[0_0_52px_-4px_rgb(53_213_155/.85)]',
  wrong: 'border-miss bg-[#6b1531] shadow-[0_0_40px_-6px_rgb(255_90_110/.8)] animate-shake',
  faded: 'border-line/60 bg-stage/85 opacity-60',
  removed: 'border-line/40 bg-transparent opacity-0',
}
const letters: Record<AnswerLook, string> = {
  idle: 'text-gold', selected: 'gold-fill text-night', locked: 'bg-night text-gold', right: 'bg-hit text-night', wrong: 'bg-miss text-night', faded: 'text-haze', removed: '',
}

interface Props {
  index: number
  text: string
  look: AnswerLook
  disabled?: boolean
  votes?: number | null
  /** Shown in place of the letter. */
  badge?: ReactNode
  onClick?: () => void
  children?: ReactNode
}

export const AnswerButton = ({ index, text, look, disabled, votes, badge, onClick, children }: Props) => (
  <button
    type="button"
    onClick={onClick}
    disabled={disabled || look === 'removed'}
    aria-pressed={look === 'selected' || look === 'locked'}
    data-answer={index}
    data-look={look}
    style={{ animationDelay: look === 'wrong' ? undefined : `${120 + index * 80}ms` }}
    className={`relative flex min-h-16 w-full animate-rise items-center gap-3 overflow-hidden rounded-2xl border-2 px-3 py-2.5 text-left text-base leading-snug font-semibold transition-[background-color,border-color,box-shadow,opacity,color] duration-300 disabled:cursor-default sm:min-h-20 sm:gap-4 sm:px-4 sm:text-lg ${looks[look]}`}
  >
    {votes != null && look !== 'removed' && (
      <span className="absolute inset-y-0 left-0 bg-[#4256d8]/45 transition-[width] duration-1000" style={{ width: `${votes}%` }} aria-hidden />
    )}
    {look === 'locked' && <span className="absolute inset-y-0 left-0 w-1/4 animate-sheen bg-white/50" aria-hidden />}
    {badge ? <span className="relative">{badge}</span> : <span className={`relative grid size-10 shrink-0 place-items-center rounded-lg border border-current/40 font-display text-xl font-extrabold ${letters[look]}`}>
      {look === 'right' ? <Icon name="check" className="size-6" /> : look === 'wrong' ? <Icon name="close" className="size-6" /> : t.letters[index]}
    </span>}
    <span className="relative min-w-0 flex-1">{text}{children}</span>
    {votes != null && look !== 'removed' && <span className="relative font-display text-xl font-bold tabular-nums">{votes}%</span>}
  </button>
)
