import { useEffect, useRef, useState } from 'react'
import { BoardView, SignBoard, useBoard } from '../components/Board'
import { Button } from '../components/Button'
import { Confetti } from '../components/Confetti'
import { Emblem } from '../components/Emblem'
import { Recap } from '../components/Recap'
import { ShareDialog } from '../components/ShareDialog'
import { Stage } from '../components/Stage'
import { TopBar } from '../components/TopBar'
import { t } from '../copy'
import { QUESTIONS_PER_GAME } from '../game/ladder'
import { clearedCount, currentQuestion, prizeOf, type SoloGame } from '../game/solo'
import { saveScore } from '../lib/scores'

function Ranking({ settled }: { settled: () => Promise<void> }) {
  const state = useBoard(settled)
  return (
    <section className="w-full space-y-4 panel p-5" data-ranking>
      <h2 className="font-display text-2xl font-bold">{t.board.title}</h2>
      {state.board && <SignBoard board={state.board} set={state.set} />}
      <BoardView {...state} />
    </section>
  )
}

export function SoloResult({ game, counted, settled, onAgain, onHome }: { game: SoloGame; counted: boolean; settled: () => Promise<void>; onAgain: () => void; onHome: () => void }) {
  const cleared = clearedCount(game)
  const won = cleared >= QUESTIONS_PER_GAME
  const missed = game.status === 'lost'
  const points = t.share.points(game.score)
  const prize = prizeOf(game)
  const question = currentQuestion(game)
  const [isBest, setIsBest] = useState(false)
  const [sharing, setSharing] = useState(false)
  const saved = useRef(false)

  useEffect(() => {
    window.scrollTo(0, 0)
    if (saved.current) return
    saved.current = true
    setIsBest(saveScore({ cleared, prize, points: game.score, at: Date.now() }))
  }, [cleared, prize, game.score])

  const title = won ? t.victory.title : t.over.title
  const message = won ? t.victory.text : t.over.messages.find((m) => cleared <= m.upTo)!.text

  return (
    <Stage mood={won ? 'right' : 'idle'}>
      {won && <Confetti />}
      <TopBar onHome={onHome} />
      <main className="gutter mx-auto flex max-w-3xl flex-col items-center gap-6 pt-[4vh] pb-16 text-center" data-screen={won ? 'victory' : 'over'}>
        {won && <Emblem bulbs className="size-36 animate-pop sm:size-48" />}
        <h1 className="animate-rise font-display text-[clamp(2.1rem,6vw,3.6rem)] leading-[1.05] font-extrabold">{title}</h1>
        <div className="animate-pop">
          <p className="text-haze">{t.over.youLeave}</p>
          <p className="gold-text py-1 font-display text-[clamp(2.4rem,9vw,5rem)] leading-tight font-extrabold tabular-nums" data-points={game.score}>{points}</p>
          <p className="font-semibold text-gold" data-prize>{t.over.prizeLine(t.prize(prize), cleared)}</p>
          {isBest && <p className="font-bold text-hit">{t.over.newBest}</p>}
        </div>
        <p className="max-w-xl animate-rise text-lg">{message}</p>
        {missed && (
          <section className="w-full animate-rise panel p-5 text-left sm:p-7">
            <h2 className="font-display text-2xl leading-snug font-bold">{question.text}</h2>
            <dl className="mt-4 grid gap-3 sm:grid-cols-2">
              <div className="rounded-xl border border-miss/70 bg-[#6b1531]/60 p-3"><dt className="text-sm text-ivory/80">{t.over.youSaid}</dt><dd className="font-bold" data-you-said>{game.selected === null ? t.over.saidNothing : question.options[game.selected]}</dd></div>
              <div className="rounded-xl border border-hit/70 bg-[#0d5a45]/60 p-3"><dt className="text-sm text-ivory/80">{t.over.weWanted}</dt><dd className="font-bold" data-we-wanted>{question.options[question.correct]}</dd></div>
            </dl>
          </section>
        )}
        <div className="flex w-full max-w-md flex-col gap-3 sm:flex-row">
          <Button size="lg" className="flex-1" onClick={onAgain}>{t.over.again}</Button>
          <Button size="lg" look="outline" className="flex-1" icon="share" onClick={() => setSharing(true)}>{t.over.share}</Button>
        </div>
        {counted && <Ranking settled={settled} />}
        <Recap questions={game.questions} answers={game.answers} />
      </main>
      {sharing && (
        <ShareDialog
          card={{ heading: won ? t.share.cardWinner : t.over.title, big: points, line: t.share.cardSolo(cleared) }}
          text={won ? t.share.winText(points, cleared) : t.share.soloText(points, cleared)}
          onClose={() => setSharing(false)}
        />
      )}
    </Stage>
  )
}
