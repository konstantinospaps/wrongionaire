import { t } from '../copy'
import type { Lifeline } from '../game/types'
import { Icon } from './Icon'

const ORDER: Lifeline[] = ['fifty', 'audience', 'swap']

export const LifelineMark = ({ lifeline }: { lifeline: Lifeline }) =>
  lifeline === 'fifty' ? <span className="font-display text-lg font-extrabold">50/50</span> : <Icon name={lifeline} className="size-7" />

export const Lifelines = ({ used, disabled, onUse }: { used: Record<Lifeline, boolean>; disabled: boolean; onUse: (l: Lifeline) => void }) => (
  <div className="flex justify-center gap-2 sm:gap-3">
    {ORDER.map((lifeline) => {
      const { name } = t.lifelines[lifeline]
      return (
        <button key={lifeline} type="button" disabled={disabled || used[lifeline]} onClick={() => onUse(lifeline)}
          aria-label={used[lifeline] ? `${name}, ${t.lifelineUsed}` : name} title={name} data-lifeline={lifeline}
          className={`relative grid h-12 w-20 place-items-center overflow-hidden rounded-full border-2 transition active:scale-95 sm:w-24 ${used[lifeline] ? 'border-line/60 text-line' : 'border-gold/70 bg-stage text-gold-light enabled:hover:bg-velvet enabled:hover:shadow-[0_0_26px_-4px_#f0c257] disabled:opacity-60'}`}>
          <LifelineMark lifeline={lifeline} />
          {used[lifeline] && <span className="absolute h-0.5 w-[85%] -rotate-[24deg] bg-miss" />}
        </button>
      )
    })}
  </div>
)
