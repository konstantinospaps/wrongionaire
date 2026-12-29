import { useState } from 'react'
import { BoardView, useBoard } from '../components/Board'
import { Button } from '../components/Button'
import { Dialog } from '../components/Dialog'
import { Emblem } from '../components/Emblem'
import { LifelineMark } from '../components/Lifelines'
import { Stage } from '../components/Stage'
import { TopBar } from '../components/TopBar'
import { Wordmark } from '../components/Wordmark'
import { t } from '../copy'
import { dayOf, PER_DAY, themeOf } from '../game/daily'
import type { Lifeline } from '../game/types'
import { dailyProgress } from '../lib/daily'
import { highScores } from '../lib/scores'
import { partyConfigured } from '../party/supabase'

const BoardDialog = ({ onClose }: { onClose: () => void }) => <Dialog title={t.board.title} onClose={onClose}><BoardView {...useBoard()} /></Dialog>

export function Landing({ onSolo, onParty, onDaily }: { onSolo: () => void; onParty: () => void; onDaily: () => void }) {
  const [scores] = useState(highScores)
  const best = scores[0]
  const [boardOpen, setBoardOpen] = useState(false)
  const [today] = useState(() => dailyProgress(dayOf(new Date())))
  const todayDone = today.picks.length === PER_DAY
  return (
    <Stage audience>
      {boardOpen && <BoardDialog onClose={() => setBoardOpen(false)} />}
      <TopBar plain />
      <main>
        <section className="gutter mx-auto flex min-h-[calc(100dvh-3.75rem)] max-w-5xl flex-col items-center justify-center pb-[17vh] text-center">
          <Emblem bulbs className="size-[clamp(7.5rem,24vh,15rem)] animate-pop drop-shadow-[0_18px_40px_rgb(0_0_0/.6)]" />
          <Wordmark className="mt-5 animate-rise text-[clamp(1.9rem,10.5vw,6.5rem)]" />
          <h1 className="mt-3 max-w-2xl animate-rise font-display text-[clamp(1.35rem,3.4vw,2.1rem)] leading-tight font-semibold">{t.landing.headline}</h1>
          <p className="mt-3 max-w-xl animate-rise text-haze sm:text-lg">{t.landing.intro}</p>
          <div className="mt-6 flex w-full max-w-md animate-rise flex-col gap-3 sm:flex-row">
            <Button size="lg" className="flex-1" onClick={onSolo}>{t.landing.solo}</Button>
            <Button size="lg" look="outline" className="flex-1" onClick={onParty}>{t.landing.party}</Button>
          </div>
          <button type="button" onClick={onDaily} data-daily className="mt-3 flex min-h-14 w-full max-w-md animate-rise items-center justify-between gap-3 rounded-xl border border-line bg-stage/80 px-4 py-2 text-left transition hover:border-gold hover:bg-velvet">
            <span><b className="block text-gold-light">{t.daily.title(t.daily.themes[themeOf(today.day)])}</b><span className="text-sm text-haze">{todayDone ? t.daily.doneToday : t.daily.teaser}</span></span>
            {today.streak > 0 && <span className="shrink-0 text-sm font-bold text-gold">{t.daily.streakShort(today.streak)}</span>}
          </button>
          <div className="mt-3 flex min-h-11 flex-wrap items-center justify-center gap-x-5 font-semibold text-gold">
            {best && <p>{t.landing.best(best.points ? t.share.points(best.points) : t.prize(best.prize))}</p>}
            {partyConfigured && <button type="button" onClick={() => setBoardOpen(true)} className="min-h-11 underline underline-offset-4 hover:text-gold-light">{t.board.teaser}</button>}
          </div>
        </section>

        <div className="border-t border-gold/40 bg-night/92">
          <section className="gutter mx-auto max-w-5xl py-14 sm:py-20" id="rules">
            <h2 className="font-display text-3xl font-bold sm:text-4xl">{t.landing.rulesTitle}</h2>
            <div className="mt-8 grid gap-8 md:grid-cols-3">
              {t.landing.rules.map((rule) => (
                <div key={rule.title}>
                  <h3 className="font-display text-xl font-bold text-gold">{rule.title}</h3>
                  <p className="mt-2 text-haze">{rule.text}</p>
                </div>
              ))}
            </div>
            <h2 className="mt-14 font-display text-3xl font-bold">{t.landing.lifelinesTitle}</h2>
            <ul className="mt-6 grid gap-5 md:grid-cols-3">
              {(Object.keys(t.lifelines) as Lifeline[]).map((lifeline) => (
                <li key={lifeline} className="flex items-center gap-4">
                  <span className="grid h-14 w-22 shrink-0 place-items-center rounded-full border-2 border-gold/70 bg-stage text-gold-light"><LifelineMark lifeline={lifeline} /></span>
                  <span><b className="block">{t.lifelines[lifeline].name}</b><span className="text-haze">{t.lifelines[lifeline].text}</span></span>
                </li>
              ))}
            </ul>
          </section>

          <section className="border-y border-line bg-velvet">
            <div className="gutter mx-auto grid max-w-5xl items-center gap-8 py-14 md:grid-cols-[1.3fr_1fr]">
              <div>
                <h2 className="font-display text-3xl font-bold sm:text-4xl">{t.landing.partyTitle}</h2>
                <p className="mt-4 max-w-xl text-lg text-haze">{t.landing.partyText}</p>
                <Button size="lg" className="mt-6" onClick={onParty}>{t.landing.party}</Button>
              </div>
              <ol className="space-y-3">
                {t.landing.partySteps.map((step, i) => (
                  <li key={step} className="flex items-center gap-4 font-display text-2xl font-bold" style={{ marginLeft: `${i * 1.25}rem` }}>
                    <span className="gold-fill grid size-12 place-items-center rounded-full text-night">{i + 1}</span>{step}
                  </li>
                ))}
              </ol>
            </div>
          </section>

          <section className="gutter mx-auto max-w-5xl py-14">
            <h2 className="font-display text-3xl font-bold">{t.landing.scoresTitle}</h2>
            {scores.length === 0 ? <p className="mt-3 text-haze">{t.landing.scoresEmpty}</p> : (
              <ol className="mt-5 divide-y divide-line/70 border-y border-line/70">
                {scores.map((s, i) => (
                  <li key={`${s.at}-${i}`} className="flex flex-wrap items-baseline justify-between gap-x-6 py-3">
                    <span className="font-display text-xl font-bold text-gold tabular-nums">{s.points ? t.share.points(s.points) : t.prize(s.prize)}</span>
                    <span className="text-haze">{t.landing.scoreRow(s.cleared)}, {t.date(s.at)}</span>
                  </li>
                ))}
              </ol>
            )}
            <p className="mt-12 max-w-2xl text-sm text-haze">{t.landing.disclaimer}</p>
          </section>
        </div>
      </main>
    </Stage>
  )
}
