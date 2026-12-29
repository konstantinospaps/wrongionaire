import { useEffect, useState } from 'react'
import { AnswerButton, type AnswerLook } from '../../components/AnswerButton'
import { Avatar } from '../../components/Avatar'
import { Button } from '../../components/Button'
import { Icon } from '../../components/Icon'
import { Bulbs, QuestionCard } from '../../components/QuestionCard'
import { Timer, useRemaining } from '../../components/Timer'
import { t } from '../../copy'
import { sound } from '../../lib/sound'
import type { RoomView } from '../../party/RoomConnection'
import { MAX_LINE, type RoomPlayer } from '../../party/types'
import type { Party } from '../../party/useParty'

const WRITE_SECONDS = 60
/** The server gives the same time for every line it has to uncover. */
const EACH_MS = 1600

/** "The Hot Seat": everyone writes, everyone looks for the truth, everyone is found out. */
export function SeatRound({ view, party }: { view: RoomView; party: Party }) {
  const { room, myId } = view
  const question = room.question!
  const seated = room.players.find((p) => p.id === question.seat)!
  const me = room.players.find((p) => p.id === myId)!
  const isMe = seated.id === myId
  const progress = t.party.question(room.position, room.rounds)
  const total = room.phase === 'writing' ? WRITE_SECONDS : 15 + 4 * question.options.length

  useEffect(() => {
    if (room.phase === 'writing') sound.play('accused')
  }, [room.phase])

  return (
    <div className="flex flex-1 flex-col gap-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:gap-5" data-phase={room.phase} data-position={room.position} data-seat={seated.name}>
      <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3">
        <p className="font-semibold text-haze">{progress}</p>
        <Timer key={room.phase} hidden={room.phase === 'unmasking'} endsAt={room.endsAt!} total={total} now={party.now} quiet={room.phase === 'unmasking' || me.answered} />
        <p className="text-right font-display text-2xl font-bold text-gold tabular-nums">{t.number(room.phase === 'unmasking' ? me.score - (me.points ?? 0) : me.score)}</p>
      </div>
      <Bulbs total={room.rounds} current={room.position - 1} label={progress} />
      <div className="flex items-center justify-center gap-3">
        <Avatar name={seated.name} avatar={seated.avatar} className="size-12 text-lg" />
        <p className="min-w-0 font-display text-2xl leading-tight font-extrabold break-words text-miss">{isMe ? t.party.seatMe : t.party.seatTitle(seated.name)}</p>
      </div>
      <QuestionCard category={t.categories['The Hot Seat']} text={question.text} />
      {room.phase === 'writing' && <Writing view={view} party={party} name={seated.name} isMe={isMe} done={me.answered} />}
      {room.phase === 'guessing' && <Guessing view={view} party={party} name={seated.name} isMe={isMe} />}
      {room.phase === 'unmasking' && <Unmasking view={view} party={party} name={seated.name} me={me} />}
    </div>
  )
}

interface PartProps { view: RoomView; party: Party; name: string; isMe: boolean }

function Writing({ view, party, name, isMe, done }: PartProps & { done: boolean }) {
  const [text, setText] = useState('')
  const send = async () => {
    const line = text.trim()
    if (line && (await party.act((link) => link.write(view.room.position, line)))) sound.play('lock')
  }
  return (
    <div className="mx-auto w-full max-w-xl space-y-4 text-center">
      {done ? (
        <div className="animate-pop space-y-2" role="status">
          {view.myLine && <p className="font-display text-2xl font-bold break-words">{view.myLine.text}</p>}
          <p className="font-bold text-gold">{t.party.seatSent(name, isMe)}</p>
        </div>
      ) : (
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); void send() }}>
          <label htmlFor="my-line" className="block text-lg">{isMe ? t.party.seatTruth : t.party.seatLie(name)}</label>
          <textarea id="my-line" rows={2} value={text} maxLength={MAX_LINE} autoComplete="off" enterKeyHint="send" placeholder={isMe ? t.party.seatTruthPlaceholder : t.party.seatLiePlaceholder(name)}
            onChange={(e) => setText(e.target.value.replace(/\n/g, ' '))} onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); void send() } }}
            className="w-full resize-none rounded-xl border border-line bg-night px-4 py-3 text-lg text-ivory placeholder:text-haze/60 focus:border-gold focus:outline-none" />
          {party.error && <p role="alert" className="font-semibold text-miss">{t.party.errors[party.error]}</p>}
          <Button type="submit" size="lg" className="w-full" disabled={party.busy || !text.trim()}>{t.party.seatSend}</Button>
        </form>
      )}
      <Waiting players={view.room.players} />
    </div>
  )
}

function Guessing({ view, party, name, isMe }: PartProps) {
  const { room, myChoice, myLine } = view
  // The tap shows at once. It only becomes final when the server accepts it.
  const [pending, setPending] = useState<number | null>(null)
  const mine = myChoice ?? pending
  const free = !isMe && !!myLine?.free
  const guess = async (choice: number) => {
    setPending(choice)
    sound.play('lock')
    if (!(await party.act((link) => link.guess(room.position, choice)))) setPending(null)
  }
  const lookOf = (i: number): AnswerLook => (mine === null ? 'idle' : i === mine ? 'locked' : 'faded')
  return (
    <>
      <p className="text-center text-lg font-semibold">{isMe ? t.party.seatFace : free ? t.party.seatFree : t.party.seatFind(name)}</p>
      <div className="grid gap-2.5 sm:grid-cols-2 sm:gap-4">
        {room.question!.options.map((option, i) => (
          <AnswerButton key={i} index={i} text={option} look={lookOf(i)} disabled={isMe || free || mine !== null || myLine?.slot === i} onClick={() => void guess(i)}>
            {myLine?.slot === i && <span className="block text-sm font-bold text-gold">{t.party.seatMine}</span>}
          </AnswerButton>
        ))}
      </div>
      <div className="space-y-2 text-center" aria-live="polite">
        {!isMe && !free && <p className={mine === null ? 'text-haze' : 'font-bold text-gold'}>{party.error ? t.party.errors[party.error] : mine === null ? t.party.seatTap : t.party.seatGuessed}</p>}
        <Waiting players={room.players.filter((p) => p.id !== room.question!.seat)} />
      </div>
    </>
  )
}

/** The lies are uncovered one by one, the least believed first, and then the truth. */
function Unmasking({ view, party, name, me }: { view: RoomView; party: Party; name: string; me: RoomPlayer }) {
  const { room, myChoice } = view
  const { options, authors, correct } = room.question!
  const left = useRemaining(room.endsAt, party.now)
  const fansOf = (i: number) => room.players.filter((p) => p.choice === i)
  const order = options.map((_, i) => i).sort((a, b) => Number(a === correct) - Number(b === correct) || fansOf(a).length - fansOf(b).length || a - b)
  const elapsed = room.endsAt! - room.startsAt! - left
  const uncovered = order.slice(0, Math.floor(elapsed / EACH_MS))
  const allOut = uncovered.length === options.length
  const nameOf = (id: string) => room.players.find((p) => p.id === id)?.name ?? '?'

  const count = uncovered.length
  useEffect(() => {
    if (count > 0) sound.play(count < options.length ? 'lock' : me.points ? 'correct' : 'wrong')
  }, [count, options.length, me.points])

  if (correct == null) {
    return (
      <div className="animate-pop space-y-2 text-center" data-silent>
        <p className="font-display text-3xl font-extrabold text-miss">{t.party.seatSilent(name)}</p>
        <p className="text-lg text-haze">{t.party.seatSilentText}</p>
      </div>
    )
  }
  return (
    <>
      <div className="grid gap-2.5 sm:grid-cols-2 sm:gap-4">
        {options.map((option, i) => {
          const out = uncovered.includes(i)
          const isTrue = i === correct
          const fans = fansOf(i)
          const writers = authors?.[i] ?? []
          return (
            <AnswerButton key={i} index={i} text={option} disabled look={!out ? (i === myChoice ? 'selected' : 'idle') : isTrue ? 'right' : i === myChoice ? 'wrong' : 'faded'}>
              {out && (
                <span className="mt-1 block animate-pop text-sm font-bold" data-uncovered={isTrue ? 'truth' : 'lie'}>
                  <span className={isTrue ? 'text-ivory' : 'text-gold'}>{isTrue ? t.party.seatTrue : writers.length ? t.party.seatBy(writers.map(nameOf)) : t.party.seatByGame}</span>
                  <span className="flex flex-wrap items-center gap-1 font-normal">
                    {isTrue ? t.party.seatFound(fans.length + writers.length - 1) : t.party.seatFooled(fans.length)}
                    {fans.map((p) => <Avatar key={p.id} name={p.name} avatar={p.avatar} className="size-7 text-[.7rem]" />)}
                  </span>
                </span>
              )}
            </AnswerButton>
          )
        })}
      </div>
      <p className={`min-h-9 text-center font-display text-2xl font-extrabold ${me.points ? 'text-hit' : 'text-haze'}`} aria-live="polite" data-points={allOut ? me.points : undefined}>{allOut && t.party.seatPoints(me.points ?? 0)}</p>
    </>
  )
}

function Waiting({ players }: { players: RoomPlayer[] }) {
  const here = players.filter((p) => p.connected || p.answered)
  return (
    <ul className="flex flex-wrap justify-center gap-1.5" aria-label={t.party.answered(here.filter((p) => p.answered).length, here.length)}>
      {here.map((p) => (
        <li key={p.id} className="relative" title={p.name}>
          <Avatar name={p.name} avatar={p.avatar} dim={!p.answered} className="size-9 text-xs" />
          {p.answered && <span className="absolute -right-1 -bottom-1 grid size-4.5 animate-pop place-items-center rounded-full bg-gold text-night"><Icon name="lock" className="size-3" /></span>}
        </li>
      ))}
    </ul>
  )
}
