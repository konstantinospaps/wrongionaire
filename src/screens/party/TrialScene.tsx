import { useEffect, useRef, useState } from 'react'
import { Avatar } from '../../components/Avatar'
import { Button } from '../../components/Button'
import { GuiltyBadge } from '../../components/GuiltyBadge'
import { Icon } from '../../components/Icon'
import { Timer, useRemaining } from '../../components/Timer'
import { t } from '../../copy'
import { sound } from '../../lib/sound'
import type { RoomView } from '../../party/RoomConnection'
import type { Trial } from '../../party/types'
import type { Party } from '../../party/useParty'

const SPEECH_SECONDS = 30
const JURY_SECONDS = 15

/** "Defend yourself": the accusation, the speech, the jury and the verdict. */
export function TrialScene({ view, party }: { view: RoomView; party: Party }) {
  const { room, myId } = view
  const trial = room.trials.at(-1)!
  const accused = room.players.find((p) => p.id === trial.accused)!
  const isMe = accused.id === myId
  const opensIn = useRemaining(room.startsAt, party.now)
  const accusing = room.phase === 'trial' && opensIn > 0

  useEffect(() => {
    if (room.phase === 'trial') sound.play('accused')
    if (room.phase === 'verdict') sound.play('gavel')
  }, [room.phase])

  // Everybody hears every objection.
  const heard = useRef(trial.objections)
  useEffect(() => {
    if (trial.objections > heard.current) sound.play('objection')
    heard.current = trial.objections
  }, [trial.objections])

  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-5 overflow-x-clip py-4 text-center" data-phase={room.phase} data-position={room.position} data-accused={accused.name}>
      {accusing ? (
        <>
          <p className="text-xl font-semibold text-miss">{t.party.accusation}</p>
          <Avatar name={accused.name} avatar={accused.avatar} className="size-24 animate-pop text-3xl" />
          <h1 className="animate-count px-2 font-display text-[clamp(2.4rem,11vw,5.500rem)] leading-tight font-extrabold break-words" style={{ animationDuration: '3s' }}>{isMe ? t.party.defend : t.party.defendOther(accused.name)}</h1>
        </>
      ) : (
        <>
          <div className="flex items-center gap-4">
            <Avatar name={accused.name} avatar={accused.avatar} className="size-16 text-xl" />
            {room.phase !== 'verdict' && <Timer key={room.phase} hidden={false} quiet={false} endsAt={room.endsAt!} total={room.phase === 'trial' ? SPEECH_SECONDS : JURY_SECONDS} now={party.now} />}
          </div>
          <p className="max-w-2xl font-display text-xl font-bold text-haze sm:text-2xl">{trial.question}</p>
          {room.phase === 'trial' && <Speech view={view} party={party} trial={trial} name={accused.name} isMe={isMe} />}
          {room.phase === 'jury' && <Jury view={view} party={party} trial={trial} name={accused.name} isMe={isMe} />}
          {room.phase === 'verdict' && <Verdict trial={trial} name={accused.name} />}
        </>
      )}
    </div>
  )
}

interface PartProps { view: RoomView; party: Party; trial: Trial; name: string; isMe: boolean }

function Speech({ view, party, trial, name, isMe }: PartProps) {
  const [resting, setResting] = useState(false)
  useEffect(() => {
    if (!resting) return
    const timer = setTimeout(() => setResting(false), 1200)
    return () => clearTimeout(timer)
  }, [resting])
  const objector = view.room.players.find((p) => p.id === trial.objector)
  return (
    <>
      <h1 className="px-2 font-display text-[clamp(1.9rem,8vw,3.500rem)] leading-tight font-extrabold break-words">{isMe ? t.party.defend : t.party.defendOther(name)}</h1>
      <p className="text-lg">{isMe ? t.party.speak : t.party.listen(name)}</p>
      <p key={trial.objections} className="min-h-7 animate-pop font-bold text-miss" aria-live="polite" data-objections={trial.objections}>{objector && t.party.objected(objector.name, trial.objections)}</p>
      {isMe ? (
        <div className="w-full max-w-md space-y-2">
          <Button size="lg" className="w-full" disabled={party.busy} onClick={() => void party.act((link) => link.plead(false))}>{t.party.restCase}</Button>
          <Button size="lg" look="outline" className="w-full" disabled={party.busy} onClick={() => void party.act((link) => link.plead(true))}>{t.party.pleadGuilty}</Button>
          <p className="text-sm text-haze">{t.party.pleadText}</p>
        </div>
      ) : (
        <button type="button" disabled={resting} onClick={() => { setResting(true); void party.act((link) => link.objection()) }}
          className="grid size-44 place-items-center rounded-full border-4 border-[#ff9aa8] bg-[radial-gradient(circle_at_35%_25%,#ff5a6e,#8c1230_80%)] font-display text-2xl font-extrabold shadow-[0_10px_0_#4d0a1c] transition active:translate-y-2 active:shadow-none disabled:translate-y-2 disabled:shadow-none disabled:brightness-75">{t.party.objection}</button>
      )}
    </>
  )
}

function Jury({ view, party, trial, name, isMe }: PartProps) {
  // The tap shows at once. It only becomes final when the server accepts it.
  const [chosen, setChosen] = useState<boolean | null>(null)
  const done = chosen !== null || trial.judged.includes(view.myId)
  const judge = async (guilty: boolean) => {
    setChosen(guilty)
    sound.play('lock')
    if (!(await party.act((link) => link.judge(guilty)))) setChosen(null)
  }
  const jurors = view.room.players.filter((p) => p.id !== trial.accused && (p.connected || trial.judged.includes(p.id)))
  return (
    <>
      <h1 className="px-2 font-display text-[clamp(1.9rem,8vw,3.500rem)] leading-tight font-extrabold break-words">{t.party.judgeTitle(name)}</h1>
      <p className="text-lg" role="status">{isMe ? t.party.awaitVerdict : done ? t.party.judgedText : t.party.judgeText}</p>
      {!isMe && (
        <div className="grid w-full max-w-xl grid-cols-2 gap-3">
          {([[true, t.party.judgeGuilty, 'border-miss bg-[#6b1531]'], [false, t.party.judgeForgive, 'border-hit bg-[#0d4a3a]']] as const).map(([guilty, label, colours]) => (
            <button key={label} type="button" disabled={done} aria-pressed={chosen === guilty} onClick={() => void judge(guilty)}
              className={`min-h-24 rounded-2xl border-2 px-2 font-display text-2xl font-extrabold transition enabled:hover:brightness-125 enabled:active:scale-[.97] sm:text-3xl ${colours} ${done && chosen !== guilty ? 'opacity-35' : ''}`}>{label}</button>
          ))}
        </div>
      )}
      <ul className="flex flex-wrap justify-center gap-1.5" aria-label={t.party.answered(trial.judged.length, jurors.length)}>
        {jurors.map((p) => (
          <li key={p.id} className="relative" title={p.name}>
            <Avatar name={p.name} avatar={p.avatar} dim={!trial.judged.includes(p.id)} className="size-9 text-xs" />
            {trial.judged.includes(p.id) && <span className="absolute -right-1 -bottom-1 grid size-4.5 animate-pop place-items-center rounded-full bg-gold text-night"><Icon name="lock" className="size-3" /></span>}
          </li>
        ))}
      </ul>
    </>
  )
}

function Verdict({ trial, name }: { trial: Trial; name: string }) {
  const { outcome } = trial
  const free = outcome === 'forgiven'
  return (
    <div className="flex animate-pop flex-col items-center gap-4" role="status">
      <h1 className={`-rotate-6 rounded-xl border-4 px-6 py-2 font-display text-[clamp(2.200rem,11vw,5rem)] leading-tight font-extrabold uppercase ${free ? 'border-hit text-hit' : 'border-miss text-miss'}`} data-outcome={outcome}>{t.party[outcome!]}</h1>
      {outcome !== 'pleaded' && <p className="text-lg font-semibold">{t.party.verdictCount(trial.guilty!, trial.forgiven!)}</p>}
      <p className="text-lg text-haze">{free ? t.party.forgivenText(name) : outcome === 'pleaded' ? t.party.pleadedText(name) : t.party.guiltyText(name)}</p>
      {!free && <GuiltyBadge crime={t.party.crime(trial.question)} />}
    </div>
  )
}
