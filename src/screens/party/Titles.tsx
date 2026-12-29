import { useEffect, useState } from 'react'
import { Avatar } from '../../components/Avatar'
import { Button } from '../../components/Button'
import { t } from '../../copy'
import { sound } from '../../lib/sound'
import type { Title } from '../../party/titles'

const EACH_MS = 3000

/** The titles, one by one, before the scores. */
export function TitleCeremony({ titles, onDone }: { titles: Title[]; onDone: () => void }) {
  const [shown, setShown] = useState(-1)
  const title = titles[shown]
  useEffect(() => {
    const timer = setTimeout(() => (shown + 1 < titles.length ? setShown(shown + 1) : onDone()), shown < 0 ? 1600 : shown === titles.length - 1 ? 4500 : EACH_MS)
    return () => clearTimeout(timer)
  }, [shown, titles.length, onDone])
  useEffect(() => {
    if (shown >= 0) sound.play(shown === titles.length - 1 ? 'gavel' : 'lock')
  }, [shown, titles.length])
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-6 py-6 text-center" data-ceremony={shown}>
      <div className="grid min-h-80 place-items-center" aria-live="polite">
        {title ? (
          <div key={shown} className="flex animate-pop flex-col items-center gap-4">
            <Avatar name={title.player.name} avatar={title.player.avatar} className="size-24 text-3xl" />
            <p className="font-display text-3xl font-extrabold break-words">{title.player.name}</p>
            <h1 className="gold-text px-2 py-1 font-display text-[clamp(2.200rem,10vw,4.500rem)] leading-tight font-extrabold">{title.name}</h1>
            <p className="max-w-md text-lg text-haze">{title.line}</p>
          </div>
        ) : <h1 className="gold-text animate-pop px-2 py-1 font-display text-[clamp(2.200rem,9vw,4rem)] leading-tight font-extrabold">{t.party.titlesHeading}</h1>}
      </div>
      <Button look="quiet" onClick={onDone}>{t.party.titlesSkip}</Button>
    </div>
  )
}

export const TitleList = ({ titles }: { titles: Title[] }) => (
  <ul className="grid gap-3 sm:grid-cols-2" data-titles>
    {[...titles].reverse().map(({ player, name, line }) => (
      <li key={player.id} className="flex items-start gap-3 panel p-4" data-title={name} data-title-of={player.name}>
        <Avatar name={player.name} avatar={player.avatar} />
        <span className="min-w-0"><b className="block truncate">{player.name}</b><b className="block font-display text-xl leading-tight text-gold">{name}</b><span className="text-sm text-haze">{line}</span></span>
      </li>
    ))}
  </ul>
)
