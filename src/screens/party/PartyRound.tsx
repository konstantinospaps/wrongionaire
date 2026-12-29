import { useEffect, useRef, useState } from 'react'
import { AnswerButton, type AnswerLook } from '../../components/AnswerButton'
import { Avatar } from '../../components/Avatar'
import { Icon } from '../../components/Icon'
import { Leaderboard } from '../../components/Leaderboard'
import { Bulbs, QuestionCard } from '../../components/QuestionCard'
import { Timer, useRemaining } from '../../components/Timer'
import { t } from '../../copy'
import { useAnswerKeys } from '../../lib/hooks'
import { sound } from '../../lib/sound'
import type { RoomView } from '../../party/RoomConnection'
import { crimesOf } from '../../party/trials'
import { isVoteMode } from '../../party/types'
import type { Party } from '../../party/useParty'

export function Countdown({ endsAt, now }: { endsAt: number; now: () => number }) {
  const n = Math.min(3, Math.ceil(useRemaining(endsAt, now) / 1000))
  useEffect(() => sound.play(n > 0 ? 'countdown' : 'go'), [n])
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-4 text-center" data-phase="countdown">
      <h1 className="font-display text-3xl font-bold sm:text-4xl">{t.party.getReady}</h1>
      <span key={n} className="gold-text animate-count px-8 font-display text-[clamp(9rem,40vw,18rem)] leading-none font-extrabold">{n || ''}</span>
    </div>
  )
}

/** One question, from its opening to its reveal. */
export function PartyRound({ view, party }: { view: RoomView; party: Party }) {
  const { room, myId, myChoice } = view
  const question = room.question!
  const revealed = room.phase === 'reveal'
  // The tap shows at once. It only becomes final when the server accepts it.
  const [pending, setPending] = useState<number | null>(null)
  const mine = myChoice ?? pending
  const opensIn = useRemaining(room.startsAt, party.now)
  const isOpen = revealed || opensIn === 0
  const me = room.players.find((p) => p.id === myId)!

  const answer = async (choice: number) => {
    if (mine !== null || revealed || !isOpen) return
    setPending(choice)
    sound.play('lock')
    if (!(await party.act((link) => link.answer(room.position, choice)))) setPending(null)
  }
  useAnswerKeys((key) => key !== 'enter' && void answer(key))

  const played = useRef(false)
  useEffect(() => {
    if (!revealed || played.current) return
    played.current = true
    sound.play(me.isCorrect ? 'correct' : 'wrong')
  }, [revealed, me.isCorrect])

  const isVote = isVoteMode(room.settings.mode)
  const crimes = crimesOf(room)
  const right = question.winners ?? [question.correct]
  const lookOf = (i: number): AnswerLook => {
    if (revealed) return right.includes(i) ? 'right' : i === mine ? 'wrong' : 'faded'
    if (mine === null) return 'idle'
    return i === mine ? 'locked' : 'faded'
  }
  const voteSummary = () => {
    const names = question.winners!.map((i) => question.options[i]!)
    return names.length === 0 ? t.party.noMajority : names.length === 1 ? t.party.ownPunchline(names[0]!) : t.party.voteTie(names)
  }
  const progress = t.party.question(room.position, room.rounds)
  const waitingFor = room.players.filter((p) => p.connected || p.answered)

  return (
    <div className="flex flex-1 flex-col gap-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:gap-6" data-phase={room.phase} data-position={room.position}>
      <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3">
        <p className="font-semibold text-haze">{progress}</p>
        <Timer key={room.position} hidden={revealed} endsAt={room.endsAt!} total={room.settings.seconds} now={party.now} quiet={revealed || mine !== null} />
        <p className="text-right font-display text-2xl font-bold text-gold tabular-nums">{t.number(me.score)}</p>
      </div>
      <Bulbs total={room.rounds} current={room.position - 1} label={progress} />
      {!isOpen ? <div className="grid flex-1 place-items-center"><p className="gold-text animate-pop py-2 font-display text-5xl font-extrabold">{progress}</p></div> : (
        <>
          <div className="flex flex-1 items-center justify-center py-1"><QuestionCard category={question.own ? t.party.ownCategory : t.categories[question.category]} text={question.text} /></div>
          <div className="grid gap-2.5 sm:grid-cols-2 sm:gap-4">
            {question.options.map((option, i) => {
              const voted = isVote && room.players.find((p) => p.id === question.candidates?.[i])
              const fans = revealed ? room.players.filter((p) => p.choice === i) : []
              return (
                <AnswerButton key={i} index={i} text={option} badge={voted && <Avatar name={option} avatar={voted.avatar} />} look={lookOf(i)} disabled={mine !== null || revealed} onClick={() => void answer(i)}>
                  {!revealed && voted && crimes[voted.id] && <span className="block text-sm font-semibold text-miss">{t.party.convicted}</span>}
                  {revealed && question.votes && <span className="block text-sm font-bold" data-votes={question.votes[i]}>{t.party.votes(question.votes[i]!)}</span>}
                  {fans.length > 0 && (
                    <span className="mt-1.5 flex flex-wrap gap-1" role="img" aria-label={t.party.chose(fans.map((p) => p.name).join(', '))}>
                      {fans.map((p) => <Avatar key={p.id} name={p.name} avatar={p.avatar} className="size-7 animate-pop text-[.7rem]" />)}
                    </span>
                  )}
                </AnswerButton>
              )
            })}
          </div>
          <div className="min-h-20 text-center" aria-live="polite">
            {revealed ? (
              <div className="animate-pop">
                <p className={`font-display text-2xl font-extrabold ${me.isCorrect ? 'text-hit' : 'text-miss'}`} data-verdict>
                  {!me.answered ? t.party.timeUp : me.isCorrect ? <>{isVote ? t.party.voteRight : t.party.right} <span className="tabular-nums">{t.party.gotIt(me.points!)}</span></> : isVote ? t.party.voteWrong : t.party.wrong}
                </p>
                <p className="mx-auto mt-1 max-w-2xl text-haze sm:text-lg">{question.explanation ?? (isVote && voteSummary())}</p>
              </div>
            ) : (
              <>
                <p className={mine === null ? 'text-haze' : 'font-bold text-gold'}>{party.error ? t.party.errors[party.error] : mine === null ? (isVote ? t.party.tapToVote : t.party.tapToLock) : isVote ? t.party.voted : t.party.lockedIn}</p>
                <ul className="mt-2 flex flex-wrap justify-center gap-1.5" aria-label={t.party.answered(waitingFor.filter((p) => p.answered).length, waitingFor.length)}>
                  {waitingFor.map((p) => (
                    <li key={p.id} className="relative" title={p.name}>
                      <Avatar name={p.name} avatar={p.avatar} dim={!p.answered} className="size-9 text-xs" />
                      {p.answered && <span className="absolute -right-1 -bottom-1 grid size-4.5 animate-pop place-items-center rounded-full bg-gold text-night"><Icon name="lock" className="size-3" /></span>}
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>
        </>
      )}
    </div>
  )
}

export function Standings({ view }: { view: RoomView }) {
  const { room, myId } = view
  useEffect(() => {
    const timer = setTimeout(() => sound.play('levelUp'), 700)
    return () => clearTimeout(timer)
  }, [])
  return (
    <div className="mx-auto flex w-full max-w-xl flex-1 flex-col justify-center gap-5 py-4" data-phase="leaderboard" data-position={room.position}>
      <Bulbs total={room.rounds} current={room.position} label={t.party.question(room.position, room.rounds)} />
      <h1 className="text-center font-display text-4xl font-extrabold">{t.party.leaderboard}</h1>
      <Leaderboard players={room.players} myId={myId} asked={room.position} crimes={crimesOf(room)} fromPrevious tally={room.settings.mode === 'seat' ? (p) => t.party.foundCount(p.correct, p.fooled ?? 0) : undefined} />
    </div>
  )
}
