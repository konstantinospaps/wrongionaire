import { t } from '../copy'
import type { DealtQuestion } from '../game/types'
import { Icon } from './Icon'

/** Every question played, with its explanation at last. */
export const Recap = ({ questions, answers }: { questions: DealtQuestion[]; answers: number[] }) => (
  <section className="w-full text-left">
    <h2 className="mb-3 font-display text-2xl font-bold">{t.over.recap}</h2>
    <ol className="divide-y divide-line/70 border-y border-line/70">
      {answers.map((choice, i) => {
        const q = questions[i]!
        const right = choice === q.correct
        return (
          <li key={q.id} className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 py-3.5">
            <Icon name={right ? 'check' : 'close'} className={`mt-0.5 size-5 ${right ? 'text-hit' : 'text-miss'}`} />
            <div>
              <p className="font-semibold">{q.text}</p>
              <p className="text-gold">{q.options[q.correct]}</p>
              <p className="text-haze">{q.explanation}</p>
            </div>
          </li>
        )
      })}
    </ol>
  </section>
)
