import { useState } from 'react'
import { AnswerButton, type AnswerLook } from '../components/AnswerButton'
import { Button, IconButton } from '../components/Button'
import { Dialog } from '../components/Dialog'
import { Ladder } from '../components/Ladder'
import { Lifelines } from '../components/Lifelines'
import { Bulbs, QuestionCard } from '../components/QuestionCard'
import { Stage, type Mood } from '../components/Stage'
import { TopBar } from '../components/TopBar'
import { t } from '../copy'
import { LADDER, QUESTIONS_PER_GAME } from '../game/ladder'
import { SOLO_QUESTIONS } from '../game/questions'
import { currentQuestion, type SoloGame as Game } from '../game/solo'
import { useAnswerKeys } from '../lib/hooks'
import { SoloResult } from './SoloResult'
import { useSoloGame } from './useSoloGame'

function lookOf(game: Game, option: number): AnswerLook {
  if (game.removed.includes(option)) return 'removed'
  const chosen = game.selected === option
  if (game.status === 'choosing') return chosen ? 'selected' : 'idle'
  if (game.status === 'locked') return chosen ? 'locked' : 'faded'
  if (option === currentQuestion(game).correct) return 'right'
  return chosen ? 'wrong' : 'faded'
}

export function SoloGame({ onHome }: { onHome: () => void }) {
  const { game, select, lock, lifeline, restart } = useSoloGame(SOLO_QUESTIONS)
  const [ladderOpen, setLadderOpen] = useState(false)
  const [quitting, setQuitting] = useState(false)
  const question = currentQuestion(game)
  const choosing = game.status === 'choosing'
  const right = game.selected === question.correct

  useAnswerKeys((key) => {
    if (!choosing) return
    if (key === 'enter') lock()
    else if (!game.removed.includes(key)) select(key)
  })

  if (game.status === 'won' || game.status === 'lost') return <SoloResult game={game} onAgain={restart} onHome={onHome} />

  const mood: Mood = game.status === 'locked' ? 'tense' : game.status === 'revealed' ? (right ? 'right' : 'wrong') : 'idle'
  const say = (lines: string[]) => lines[game.index % lines.length]!
  const progress = t.solo.question(game.index + 1, QUESTIONS_PER_GAME)
  const prize = t.prize(LADDER[game.index]!)

  return (
    <Stage mood={mood}>
      <div className="flex min-h-dvh flex-col">
        <TopBar>
          <IconButton icon="ladder" label={t.solo.showLadder} className="lg:hidden" onClick={() => setLadderOpen(true)} />
          <IconButton icon="exit" label={t.controls.quit} onClick={() => setQuitting(true)} />
        </TopBar>
        <main className="gutter mx-auto grid w-full max-w-6xl flex-1 gap-8 pb-[max(1rem,env(safe-area-inset-bottom))] lg:grid-cols-[minmax(0,1fr)_15rem] lg:pb-8">
          <div className="flex flex-col gap-4 sm:gap-6">
            <div className="space-y-2.5 text-center">
              <Bulbs total={QUESTIONS_PER_GAME} current={game.index} label={progress} />
              <p className="text-haze"><span data-progress>{progress}</span><span className="mx-2 text-line">|</span>{t.solo.playingFor} <b className="text-gold tabular-nums">{prize}</b></p>
            </div>
            <div className="flex flex-1 items-center justify-center py-2">
              <QuestionCard key={question.id} category={t.categories[question.category]} text={question.text} />
            </div>
            <Lifelines used={game.used} disabled={!choosing} onUse={lifeline} />
            {game.audience && (
              <p className="animate-rise text-center text-haze" role="status"><b className="text-ivory">{t.solo.audienceTitle}.</b> {say(t.solo.audienceNotes)}</p>
            )}
            <div key={question.id} className="grid gap-2.5 sm:grid-cols-2 sm:gap-4">
              {question.options.map((option, i) => (
                <AnswerButton key={i} index={i} text={option} look={lookOf(game, i)} disabled={!choosing} votes={game.audience?.[i]} onClick={() => select(i)} />
              ))}
            </div>
            <div className="grid min-h-14 place-items-center" aria-live="polite">
              {choosing && (game.selected === null
                ? <p className="text-haze">{t.solo.pick}</p>
                : <Button size="lg" className="w-full animate-pop sm:w-72" icon="lock" onClick={lock}>{t.solo.lock}</Button>)}
              {game.status === 'locked' && <p className="animate-pulse-gold font-display text-xl font-bold text-gold">{t.solo.locked}</p>}
              {game.status === 'revealed' && <p className={`animate-pop text-center font-display text-2xl font-extrabold ${right ? 'text-hit' : 'text-miss'}`}>{say(right ? t.solo.right : t.solo.wrong)}</p>}
            </div>
          </div>
          <aside className="hidden self-center panel p-3 lg:block"><Ladder index={game.index} /></aside>
        </main>
      </div>
      {ladderOpen && <Dialog title={t.solo.ladder} onClose={() => setLadderOpen(false)}><Ladder index={game.index} /></Dialog>}
      {quitting && (
        <Dialog title={t.solo.quitTitle} onClose={() => setQuitting(false)}>
          <p className="text-haze">{t.solo.quitText}</p>
          <div className="mt-5 flex flex-wrap gap-2">
            <Button onClick={() => setQuitting(false)}>{t.solo.quitNo}</Button>
            <Button look="outline" onClick={onHome}>{t.solo.quitYes}</Button>
          </div>
        </Dialog>
      )}
    </Stage>
  )
}
