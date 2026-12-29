import { IconButton } from '../../components/Button'
import { Icon } from '../../components/Icon'
import { Stage, type Mood } from '../../components/Stage'
import { TopBar } from '../../components/TopBar'
import { t } from '../../copy'
import type { RoomView } from '../../party/RoomConnection'
import { useParty, type Party } from '../../party/useParty'
import { Lobby } from './Lobby'
import { PartyEntry } from './PartyEntry'
import { PartyResults } from './PartyResults'
import { SeatRound } from './SeatRound'
import { TrialScene } from './TrialScene'
import { Countdown, PartyRound, Standings } from './PartyRound'

function moodOf(view: RoomView | null): Mood {
  if (!view) return 'idle'
  const me = view.room.players.find((p) => p.id === view.myId)
  switch (view.room.phase) {
    case 'question': return me?.answered ? 'tense' : 'idle'
    case 'reveal': return me?.isCorrect ? 'right' : 'wrong'
    case 'writing':
    case 'guessing': return me?.answered ? 'tense' : 'idle'
    case 'unmasking': return me?.points ? 'right' : 'idle'
    case 'trial':
    case 'jury': return 'wrong'
    case 'verdict': return view.room.trials.at(-1)?.outcome === 'forgiven' ? 'right' : 'wrong'
    case 'finished': return 'right'
    default: return 'idle'
  }
}

function Scene({ view, party }: { view: RoomView; party: Party }) {
  const { room } = view
  switch (room.phase) {
    case 'lobby': return <Lobby view={view} party={party} />
    case 'countdown': return <Countdown endsAt={room.endsAt!} now={party.now} />
    case 'question':
    case 'reveal': return <PartyRound key={`${room.gameNo}-${room.position}`} view={view} party={party} />
    case 'trial':
    case 'jury':
    case 'verdict': return <TrialScene key={`${room.gameNo}-${room.position}`} view={view} party={party} />
    case 'writing':
    case 'guessing':
    case 'unmasking': return <SeatRound key={`${room.gameNo}-${room.position}`} view={view} party={party} />
    case 'leaderboard': return <Standings key={room.position} view={view} />
    case 'finished': return <PartyResults view={view} party={party} />
  }
}

export function PartyApp({ onHome, onSolo }: { onHome: () => void; onSolo: () => void }) {
  const party = useParty()
  const { view, toasts, error } = party
  // Lobby and results show errors here. The entry form and the question have their own place.
  const floating = view && error && !['question', 'writing', 'guessing'].includes(view.room.phase) ? t.party.errors[error] : null
  return (
    <Stage mood={moodOf(view)} audience={view?.room.phase === 'countdown'}>
      <div className="flex min-h-dvh flex-col">
        <TopBar onHome={view ? undefined : onHome}>
          {view && <IconButton icon="exit" label={t.party.leave} onClick={party.leave} />}
        </TopBar>
        {view && !view.online && (
          <p role="alert" className="flex items-center justify-center gap-2 bg-miss px-4 py-2 text-center font-bold text-night"><Icon name="wifi" />{t.party.offlineBanner}</p>
        )}
        <main className="gutter mx-auto flex w-full max-w-5xl flex-1 flex-col">
          {view ? <Scene view={view} party={party} /> : <PartyEntry party={party} onSolo={onSolo} />}
        </main>
      </div>
      <div className="pointer-events-none fixed inset-x-0 top-2 z-20 flex flex-col items-center gap-2 px-4" aria-live="polite">
        {toasts.map((toast) => <p key={toast.id} data-toast className="animate-rise rounded-full border border-gold/60 bg-stage px-4 py-2 font-semibold shadow-xl">{toast.text}</p>)}
        {floating && <button type="button" onClick={party.clearError} className="pointer-events-auto animate-rise rounded-full border border-miss bg-[#6b1531] px-4 py-2 font-semibold shadow-xl">{floating}</button>}
      </div>
    </Stage>
  )
}
