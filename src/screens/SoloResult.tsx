import { useEffect, useRef, useState } from 'react'
import { Button } from '../components/Button'
import { Confetti } from '../components/Confetti'
import { Emblem } from '../components/Emblem'
import { Recap } from '../components/Recap'
import { ShareDialog } from '../components/ShareDialog'
import { Stage } from '../components/Stage'
import { TopBar } from '../components/TopBar'
import { t } from '../copy'
import { clearedCount, currentQuestion, prizeOf, type SoloGame } from '../game/solo'
import { saveScore } from '../lib/scores'

export function SoloResult({ game, onAgain, onHome }: { game: SoloGame; onAgain: () => void; onHome: () => void }) {
  const won = game.status === 'won'
  const cleared = clearedCount(game)
  const prize = prizeOf(game)
  const question = currentQuestion(game)
  const [isBest, setIsBest] = useState(false)
  const [sharing, setSharing] = useState(false)
  const saved = useRef(false)

  useEffect(() => {
    window.scrollTo(0, 0)
    if (saved.current) return
    saved.current = true
    setIsBest(saveScore({ cleared, prize, at: Date.now() }))
  }, [cleared, prize])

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
          <p className="text-haze">{won ? t.victory.prize : t.over.youLeave}</p>
          <p className="gold-text py-1 font-display text-[clamp(2.4rem,9vw,5rem)] leading-tight font-extrabold tabular-nums" data-prize>{t.prize(prize)}</p>
          {isBest && <p className="font-bold text-hit">{t.over.newBest}</p>}
        </div>
        <p className="max-w-xl animate-rise text-lg">{message}</p>
        {!won && (
          <section className="w-full animate-rise panel p-5 text-left sm:p-7">
            <h2 className="font-display text-2xl leading-snug font-bold">{question.text}</h2>
            <dl className="mt-4 grid gap-3 sm:grid-cols-2">
              <div className="rounded-xl border border-miss/70 bg-[#6b1531]/60 p-3"><dt className="text-sm text-ivory/80">{t.over.youSaid}</dt><dd className="font-bold" data-you-said>{question.options[game.selected!]}</dd></div>
              <div className="rounded-xl border border-hit/70 bg-[#0d5a45]/60 p-3"><dt className="text-sm text-ivory/80">{t.over.weWanted}</dt><dd className="font-bold" data-we-wanted>{question.options[question.correct]}</dd></div>
            </dl>
          </section>
        )}
        <div className="flex w-full max-w-md flex-col gap-3 sm:flex-row">
          <Button size="lg" className="flex-1" onClick={onAgain}>{t.over.again}</Button>
          <Button size="lg" look="outline" className="flex-1" icon="share" onClick={() => setSharing(true)}>{t.over.share}</Button>
        </div>
        <Recap questions={game.questions} answers={game.answers} />
      </main>
      {sharing && (
        <ShareDialog
          card={{ heading: won ? t.share.cardWinner : t.over.title, big: t.prize(prize), line: t.share.cardSolo(cleared) }}
          text={won ? t.share.winText : t.share.soloText(t.prize(prize), cleared)}
          onClose={() => setSharing(false)}
        />
      )}
    </Stage>
  )
}
