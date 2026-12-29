import { useEffect, useState } from 'react'
import { Avatar } from '../../components/Avatar'
import { Button } from '../../components/Button'
import { Confetti } from '../../components/Confetti'
import { GuiltyBadge } from '../../components/GuiltyBadge'
import { Podium } from '../../components/Podium'
import { ShareDialog } from '../../components/ShareDialog'
import { t } from '../../copy'
import { sound } from '../../lib/sound'
import type { RoomView } from '../../party/RoomConnection'
import { standings } from '../../party/standings'
import { crimesOf } from '../../party/trials'
import type { RoomPlayer } from '../../party/types'
import type { Party } from '../../party/useParty'

export function PartyResults({ view, party }: { view: RoomView; party: Party }) {
  const { room, myId } = view
  const [sharing, setSharing] = useState(false)
  const [showing, setShowing] = useState(false)
  const asked = room.settings.questionCount
  const table = standings(room.players)
  const me = table.find((p) => p.id === myId)!
  const winners = table.filter((p) => p.rank === 1)
  const isHost = room.hostId === myId
  const host = room.players.find((p) => p.id === room.hostId)
  const keen = room.players.filter((p) => p.ready && p.connected && p.id !== room.hostId).length
  const isVote = room.settings.mode !== 'quiz'
  const verdict = (correct: number) => (isVote ? t.party.voteVerdicts : t.party.verdicts).find((v) => correct / asked >= v.atLeast)!.text

  const crimes = crimesOf(room)
  /** Everything the room pinned on a player, what they were convicted of first. */
  const chargesOf = (p: RoomPlayer) => {
    const all = (p.record ?? []).map(t.party.crime)
    const worst = crimes[p.id]
    return worst ? [worst, ...all.filter((c) => c !== worst)] : all
  }
  const wanted = [...room.players].sort((a, b) => chargesOf(b).length - chargesOf(a).length)
  const mine = chargesOf(me)

  useEffect(() => {
    window.scrollTo(0, 0)
    sound.play('victory')
  }, [])

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col items-center gap-7 pt-2 pb-16 text-center" data-phase="finished">
      <Confetti />
      <div>
        <p className="text-lg text-haze">{isVote ? t.party.voteWinner : winners.length > 1 ? t.party.winnerTie : t.party.winner}</p>
        <h1 className="gold-text animate-pop px-2 py-1 font-display text-[clamp(2.4rem,10vw,4.8rem)] leading-tight font-extrabold break-words" data-winner>{winners.map((p) => p.name).join(' & ')}</h1>
      </div>
      <Podium top={table.slice(0, 3)} />
      <div className="flex w-full flex-col gap-2">
        <div className="flex flex-col gap-3 sm:flex-row">
          {isHost ? (
            <Button size="lg" className="flex-1" disabled={party.busy} onClick={() => void party.act((link) => link.rematch())}>{t.party.rematch}</Button>
          ) : (
            <Button size="lg" className="flex-1" icon={me.ready ? 'check' : undefined} look={me.ready ? 'outline' : 'gold'} disabled={party.busy} onClick={() => void party.act((link) => link.setReady(!me.ready))}>{me.ready ? t.party.rematchReady : t.party.wantRematch}</Button>
          )}
          <Button size="lg" look="outline" className="flex-1" icon="share" onClick={() => setSharing(true)}>{t.over.share}</Button>
        </div>
        <p className="text-haze" role="status">{isHost ? t.party.rematchCount(keen) : host && t.party.rematchWaiting(host.name)}</p>
      </div>
      <section className="w-full text-left">
        <h2 className="mb-3 font-display text-2xl font-bold">{t.party.finalScores}</h2>
        <ol className="divide-y divide-line/70 border-y border-line/70">
          {table.map((p) => (
            <li key={p.id} data-player={p.name} data-score={p.score} data-rank={p.rank} className="grid grid-cols-[1.5rem_auto_minmax(0,1fr)_auto] items-center gap-3 py-3">
              <span className="text-center font-display text-xl font-extrabold text-gold">{p.rank}</span>
              <Avatar name={p.name} avatar={p.avatar} dim={!p.connected} />
              <span className="min-w-0"><b className="block truncate">{p.name}{p.id === myId && <span className="font-normal text-haze"> ({t.party.you})</span>}</b><span className="text-haze">{verdict(p.correct)}</span></span>
              <span className="text-right"><b className="block font-display text-2xl leading-tight tabular-nums">{t.number(p.score)}</b><span className="text-sm text-haze">{t.party.correctCount(p.correct, asked)}</span></span>
            </li>
          ))}
        </ol>
      </section>
      {isVote && (
        <section className="w-full text-left" data-records>
          <h2 className="mb-3 font-display text-2xl font-bold">{t.party.records}</h2>
          <ul className="grid gap-3 sm:grid-cols-2">
            {wanted.map((p) => {
              const charges = chargesOf(p)
              return (
                <li key={p.id} className="panel p-4" data-record={p.name} data-charges={charges.length}>
                  <div className="flex items-center gap-3">
                    <Avatar name={p.name} avatar={p.avatar} />
                    <span className="min-w-0"><b className="block truncate">{p.name}</b><span className="text-sm text-haze">{t.party.charges(charges.length)}</span></span>
                  </div>
                  {crimes[p.id] && <div className="mt-3"><GuiltyBadge crime={crimes[p.id]!} /></div>}
                  <ul className="mt-2 space-y-1 text-sm text-haze">{charges.filter((c) => c !== crimes[p.id]).map((c) => <li key={c}>{c}</li>)}</ul>
                </li>
              )
            })}
          </ul>
          <Button look="outline" size="lg" icon="share" className="mt-4 w-full" onClick={() => setShowing(true)}>{t.party.shareRecords}</Button>
        </section>
      )}
      {showing && (
        <ShareDialog
          card={{ heading: t.party.recordHeading(me.name), big: t.party.charges(mine.length), line: mine[0] ?? '' }}
          text={t.party.recordsText(wanted.map((p) => t.party.recordLine(p.name, chargesOf(p).length, chargesOf(p)[0])))}
          onClose={() => setShowing(false)}
        />
      )}
      {sharing && (
        <ShareDialog
          card={{ heading: me.rank === 1 ? (isVote ? t.party.voteWinner : t.party.winner) : `${me.name}, ${t.share.cardParty(me.rank, table.length)}`, big: me.rank === 1 ? me.name : t.share.points(me.score), line: `${me.rank === 1 ? `${t.share.points(me.score)}, ` : ''}${t.party.correctCount(me.correct, asked)}. ${verdict(me.correct)}` }}
          text={t.share.partyText(me.rank, table.length, me.score)}
          onClose={() => setSharing(false)}
        />
      )}
    </div>
  )
}
