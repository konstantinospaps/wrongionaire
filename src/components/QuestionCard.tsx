/** Bulbs for progress, a gold rule each side, and the question itself. */
export const Bulbs = ({ total, current, label }: { total: number; current: number; label: string }) => (
  <div className="flex items-center justify-center gap-1.5 sm:gap-2" role="img" aria-label={label}>
    {Array.from({ length: total }, (_, i) => (
      <span key={i} className={`rounded-full transition-all duration-500 ${i < current ? 'size-2.5 bg-gold shadow-[0_0_10px_1px_#f0c257]' : i === current ? 'size-3.5 animate-pulse-gold bg-gold-light shadow-[0_0_16px_3px_#ffe7a3]' : 'size-2.5 bg-line'}`} />
    ))}
  </div>
)

export const QuestionCard = ({ category, text }: { category: string; text: string }) => (
  <div className="flex animate-rise flex-col items-center gap-3 text-center" key={text}>
    <p className="flex w-full items-center gap-3 text-sm font-semibold text-gold before:h-px before:flex-1 before:bg-linear-to-r before:from-transparent before:to-gold/70 after:h-px after:flex-1 after:bg-linear-to-l after:from-transparent after:to-gold/70">{category}</p>
    <h1 className="max-w-3xl font-display text-[clamp(1.5rem,4.200vw,2.6rem)] leading-[1.15] font-bold" data-question>{text}</h1>
  </div>
)
