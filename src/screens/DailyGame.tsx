import { useEffect, useRef, useState } from 'react'
import { AnswerButton, type AnswerLook } from '../components/AnswerButton'
import { Button } from '../components/Button'
import { Confetti } from '../components/Confetti'
import { Bulbs, QuestionCard } from '../components/QuestionCard'
import { ShareDialog } from '../components/ShareDialog'
import { Stage } from '../components/Stage'
import { TopBar } from '../components/TopBar'
import { useRemaining } from '../components/Timer'
import { t } from '../copy'
import { dailyOf, dayOf, nextDay, PER_DAY, type Daily } from '../game/daily'
import { dailyProgress, saveDailyPick, type DailyProgress } from '../lib/daily'
import { useAnswerKeys } from '../lib/hooks'
import { sound } from '../lib/sound'

/** Five questions a day, the same for everybody. Here the truth wins. */
export function DailyGame({ onHome, onSolo }: { onHome: () => void; onSolo: () => void }) {
  const [daily, setDaily] = useState(() => dailyOf(dayOf(new Date())))
  const [progress, setProgress] = useState(() => dailyProgress(daily.day))
  /** The answer on show, until the player moves on. */
  const [revealed, setRevealed] = useState(false)
  const { picks } = progress
  const index = revealed ? picks.length - 1 : picks.length
  const question = daily.questions[index]
  const mine = revealed ? picks[index]! : null
  const right = mine === question?.correct

  const pick = (option: number) => {
    if (revealed || !question) return
    setProgress(saveDailyPick(progress, option))
    setRevealed(true)
    sound.play(option === question.correct ? 'correct' : 'wrong')
  }
  const next = () => setRevealed(false)
  useAnswerKeys((key) => {
    if (key === 'enter') { if (revealed) next() } else pick(key)
  })

  if (!question) {
    const refresh = () => {
      const today = dailyOf(dayOf(new Date()))
      setDaily(today)
      setProgress(dailyProgress(today.day))
    }
    return <DailyResult daily={daily} progress={progress} onNewDay={refresh} onHome={onHome} onSolo={onSolo} />
  }

  const lookOf = (i: number): AnswerLook => (!revealed ? 'idle' : i === question.correct ? 'right' : i === mine ? 'wrong' : 'faded')
  const label = t.solo.question(index + 1, PER_DAY)
  return (
    <Stage mood={revealed ? (right ? 'right' : 'wrong') : 'idle'}>
      <div className="flex min-h-dvh flex-col">
        <TopBar onHome={onHome} />
        <main className="gutter mx-auto flex w-full max-w-4xl flex-1 flex-col gap-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:gap-6 sm:pb-8" data-screen="daily">
          <div className="space-y-2.5 text-center">
            <Bulbs total={PER_DAY} current={index} label={label} />
            <p className="text-haze" data-progress>{label}</p>
          </div>
          <div className="flex flex-1 items-center justify-center py-2"><QuestionCard key={index} category={t.daily.title(t.daily.themes[daily.theme])} text={question.text} /></div>
          <div key={index} className="grid gap-2.5 sm:grid-cols-2 sm:gap-4">
            {question.options.map((option, i) => <AnswerButton key={i} index={i} text={option} look={lookOf(i)} disabled={revealed} onClick={() => pick(i)} />)}
          </div>
          <div className="min-h-36 text-center" aria-live="polite">
            {!revealed ? <p className="text-haze">{t.daily.pick}</p> : (
              <div className="animate-pop space-y-3">
                <p className={`font-display text-2xl font-extrabold ${right ? 'text-hit' : 'text-miss'}`} data-verdict>{right ? t.daily.right : mine === question.funny ? t.daily.funny : t.daily.wrong}</p>
                <p className="mx-auto max-w-2xl text-haze sm:text-lg">{question.note}</p>
                <Button size="lg" className="w-full sm:w-72" onClick={next}>{index + 1 < PER_DAY ? t.daily.next : t.daily.finish}</Button>
              </div>
            )}
          </div>
        </main>
      </div>
    </Stage>
  )
}

function DailyResult({ daily, progress, onNewDay, onHome, onSolo }: { daily: Daily; progress: DailyProgress; onNewDay: () => void; onHome: () => void; onSolo: () => void }) {
  const [sharing, setSharing] = useState(false)
  const [until] = useState(() => nextDay(new Date()))
  const left = useRemaining(until, Date.now)
  const marks = daily.questions.map((q, i) => progress.picks[i] === q.correct)
  const score = marks.filter(Boolean).length
  const theme = t.daily.themes[daily.theme]

  useEffect(() => { window.scrollTo(0, 0) }, [])
  const turned = useRef(false)
  useEffect(() => {
    if (left > 0 || turned.current) return
    turned.current = true
    onNewDay()
  }, [left, onNewDay])

  return (
    <Stage mood={score === PER_DAY ? 'right' : 'idle'}>
      {score === PER_DAY && <Confetti />}
      <TopBar onHome={onHome} />
      <main className="gutter mx-auto flex max-w-3xl flex-col items-center gap-6 pt-[4vh] pb-16 text-center" data-screen="daily-result">
        <p className="text-lg text-gold">{t.daily.title(theme)}</p>
        <div>
          <h1 className="gold-text animate-pop py-1 font-display text-[clamp(3.500rem,16vw,6.500rem)] leading-tight font-extrabold tabular-nums" data-score={score}>{score}/{PER_DAY}</h1>
          <p className="text-lg">{t.daily.verdicts[score]}</p>
        </div>
        <div className="flex gap-2" role="img" aria-label={t.daily.score(score)}>
          {marks.map((ok, i) => <span key={i} className={`size-9 rounded-lg ${ok ? 'gold-fill' : 'border border-line bg-stage'}`} />)}
        </div>
        <p className="font-bold text-gold" data-streak={progress.streak}>{t.daily.streak(progress.streak)}</p>
        <div className="flex w-full max-w-lg flex-col gap-3 sm:flex-row">
          <Button size="lg" icon="share" className="flex-1" onClick={() => setSharing(true)}>{t.over.share}</Button>
          <Button size="lg" look="outline" className="flex-1" onClick={onSolo}>{t.daily.toSolo}</Button>
        </div>
        <p className="text-haze">{t.daily.tomorrow(t.daily.themes[dailyOf(daily.day + 1).theme], Math.floor(left / 3_600_000), Math.floor(left / 60_000) % 60)}</p>
        <ol className="w-full divide-y divide-line/70 border-y border-line/70 text-left">
          {daily.questions.map((q, i) => (
            <li key={q.text} className="py-4">
              <p className="font-display text-lg leading-snug font-bold">{q.text}</p>
              <p className="mt-1 font-semibold text-hit">{q.options[q.correct]}</p>
              {!marks[i] && <p className="text-miss">{t.over.youSaid}: {q.options[progress.picks[i]!]}</p>}
            </li>
          ))}
        </ol>
      </main>
      {sharing && (
        <ShareDialog
          card={{ heading: t.daily.title(theme), big: `${score}/${PER_DAY}`, line: t.daily.streak(progress.streak) }}
          text={t.daily.shareText(theme, score, marks.map((ok) => (ok ? '🟨' : '⬛')).join(''), progress.streak)}
          onClose={() => setSharing(false)}
        />
      )}
    </Stage>
  )
}
