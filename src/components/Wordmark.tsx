import { t } from '../copy'
import { Emblem } from './Emblem'

/** WRONGIONAIRE, with the coin standing in for its first O. Sized by font-size. */
export const Wordmark = ({ className = '' }: { className?: string }) => (
  <span className={`inline-flex items-center font-display font-extrabold leading-none tracking-tight whitespace-nowrap italic ${className}`} role="img" aria-label={t.name}>
    <span className="gold-text py-[.12em] pl-[.06em]" aria-hidden>WR</span>
    <Emblem className="mx-[.03em] size-[.78em] shrink-0" />
    <span className="gold-text py-[.12em] pr-[.1em]" aria-hidden>NGIONAIRE</span>
  </span>
)
