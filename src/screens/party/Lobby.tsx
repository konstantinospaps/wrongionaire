import { useState } from 'react'
import { Avatar } from '../../components/Avatar'
import { Button, IconButton } from '../../components/Button'
import { Dialog } from '../../components/Dialog'
import { Icon } from '../../components/Icon'
import { t } from '../../copy'
import { copyText } from '../../lib/clipboard'
import { useFlash } from '../../lib/hooks'
import type { RoomView } from '../../party/RoomConnection'
import { CATEGORIES, isVoteMode, MIN_PLAYERS, type PartyMode, type RoomPlayer, type RoomSettings } from '../../party/types'
import { inviteLink, type Party } from '../../party/useParty'
import { OwnQuestions } from './OwnQuestions'

export function Lobby({ view, party }: { view: RoomView; party: Party }) {
  const { room, myId } = view
  const isHost = room.hostId === myId
  const me = room.players.find((p) => p.id === myId)!
  const host = room.players.find((p) => p.id === room.hostId)
  const present = room.players.filter((p) => p.connected)
  const unready = present.filter((p) => !p.ready && p.id !== room.hostId).length
  const needed = MIN_PLAYERS[room.settings.mode]
  const canStart = present.length >= needed && unready === 0
  const [removing, setRemoving] = useState<RoomPlayer | null>(null)

  return (
    <div className="grid flex-1 content-start gap-5 py-3 lg:grid-cols-[minmax(0,1fr)_22rem] lg:gap-8 lg:py-8">
      <div className="space-y-5">
        <Invite code={room.code} />
        <Mode settings={room.settings} editable={isHost} onChange={(s) => void party.act((link) => link.updateSettings(s))} />
        <section>
          <div className="mb-3 flex items-baseline justify-between"><h1 className="font-display text-3xl font-extrabold">{t.party.lobbyTitle}</h1><span className="text-haze">{t.party.players(room.players.length)}</span></div>
          <ul className="grid gap-2 sm:grid-cols-2">
            {room.players.map((p) => (
              <li key={p.id} data-player={p.name} data-ready={p.ready || p.id === room.hostId} className={`flex min-h-16 animate-pop items-center gap-3 rounded-2xl border bg-stage px-3 transition-colors ${p.connected && (p.ready || p.id === room.hostId) ? 'border-hit/60' : 'border-line'}`}>
                <Avatar name={p.name} avatar={p.avatar} dim={!p.connected} />
                <span className="min-w-0 flex-1">
                  <b className="block truncate">{p.name}{p.id === myId && <span className="font-normal text-haze"> ({t.party.you})</span>}</b>
                  <span className={`flex items-center gap-1 text-sm ${!p.connected ? 'text-miss' : p.id === room.hostId ? 'text-gold' : p.ready ? 'text-hit' : 'text-haze'}`}>
                    <Icon name={!p.connected ? 'wifi' : p.id === room.hostId ? 'crown' : p.ready ? 'check' : 'swap'} className={`size-4 ${p.connected && !p.ready && p.id !== room.hostId ? 'hidden' : ''}`} />
                    {!p.connected ? t.party.offline : p.id === room.hostId ? t.party.host : p.ready ? t.party.ready : t.party.notReady}
                  </span>
                </span>
                {isHost && p.id !== myId && <IconButton icon="close" label={t.party.remove(p.name)} onClick={() => setRemoving(p)} />}
              </li>
            ))}
            {room.players.length < 2 && <li className="grid min-h-16 place-items-center rounded-2xl border border-dashed border-line text-haze">{t.party.emptySeat}</li>}
          </ul>
        </section>
        {isVoteMode(room.settings.mode) && <OwnQuestions view={view} party={party} />}
      </div>

      <div className="space-y-5">
        <Settings settings={room.settings} editable={isHost} onChange={(s) => void party.act((link) => link.updateSettings(s))} />
        <div className="sticky bottom-0 -mx-1 space-y-2 bg-linear-to-t from-night via-night/90 to-transparent px-1 pt-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
          {isHost ? (
            <Button size="lg" className="w-full" disabled={!canStart || party.busy} onClick={() => void party.act((link) => link.start())}>{t.party.start}</Button>
          ) : (
            <Button size="lg" className="w-full" look={me.ready ? 'outline' : 'gold'} disabled={party.busy} onClick={() => void party.act((link) => link.setReady(!me.ready))}>{me.ready ? t.party.imNotReady : t.party.imReady}</Button>
          )}
          <p className="min-h-6 text-center text-haze" role="status">
            {present.length < needed ? t.party.waitingPlayers(needed - present.length) : unready > 0 ? t.party.waitingReady(unready) : !isHost && host ? t.party.waitingHost(host.name) : ''}
          </p>
        </div>
      </div>

      {removing && (
        <Dialog title={t.party.removeTitle(removing.name)} onClose={() => setRemoving(null)}>
          <p className="text-haze">{t.party.removeText}</p>
          <div className="mt-5 flex gap-2">
            <Button onClick={() => { const { id } = removing; setRemoving(null); void party.act((link) => link.removePlayer(id)) }}>{t.party.removeYes}</Button>
            <Button look="outline" onClick={() => setRemoving(null)}>{t.party.removeNo}</Button>
          </div>
        </Dialog>
      )}
    </div>
  )
}

function Invite({ code }: { code: string }) {
  const [codeCopied, flashCode] = useFlash()
  const [linkCopied, flashLink] = useFlash()
  const canShare = typeof navigator.share === 'function'
  return (
    <section className="panel p-5 text-center sm:p-6">
      <p className="text-haze">{t.party.roomCode}</p>
      <p className="gold-text my-1 font-display text-[clamp(2.8rem,13vw,5rem)] leading-tight font-extrabold tracking-[.12em]" data-room-code>{code}</p>
      <div className="mt-3 flex flex-wrap justify-center gap-2">
        <Button look="outline" icon={codeCopied ? 'check' : 'copy'} onClick={async () => (await copyText(code)) && flashCode()}>{codeCopied ? t.party.copied : t.party.copyCode}</Button>
        <Button look="outline" icon={linkCopied ? 'check' : 'link'} onClick={async () => (await copyText(inviteLink(code))) && flashLink()}>{linkCopied ? t.party.copied : t.party.copyLink}</Button>
        {canShare && <Button look="outline" icon="share" onClick={() => void navigator.share({ text: t.party.inviteText, url: inviteLink(code) }).catch(() => {})}>{t.party.shareLink}</Button>}
      </div>
    </section>
  )
}

function Choice<T extends string | number | boolean>({ label, options, value, disabled, onPick, fit = false }: { label: string; fit?: boolean; options: { value: T; label: string }[]; value: T; disabled: boolean; onPick: (value: T) => void }) {
  return (
    <div role="group" aria-label={label} className={`${fit ? 'grid grid-cols-2 sm:flex' : 'flex'} rounded-xl border border-line bg-night p-1`}>
      {options.map((o) => (
        <button key={String(o.value)} type="button" disabled={disabled} aria-pressed={value === o.value} onClick={() => onPick(o.value)}
          className={`min-h-11 ${fit ? 'flex-auto' : 'flex-1'} rounded-lg px-3 font-bold transition ${value === o.value ? 'bg-gold text-night' : 'text-haze enabled:hover:text-ivory'}`}>{o.label}</button>
      ))}
    </div>
  )
}

const PARTY_MODES: PartyMode[] = ['room', 'adult', 'seat', 'quiz']

function Mode({ settings, editable, onChange }: { settings: RoomSettings; editable: boolean; onChange: (s: RoomSettings) => void }) {
  return (
    <section>
      <Choice label={t.party.mode} fit options={PARTY_MODES.map((value) => ({ value, label: t.party.modes[value].name }))} value={settings.mode} disabled={!editable} onPick={(mode) => onChange({ ...settings, mode })} />
      <p className="mt-2 text-center text-haze" data-mode={settings.mode}>{t.party.modes[settings.mode].text}</p>
    </section>
  )
}

function Settings({ settings, editable, onChange }: { settings: RoomSettings; editable: boolean; onChange: (s: RoomSettings) => void }) {
  const set = (change: Partial<RoomSettings>) => onChange({ ...settings, ...change })
  const numbers = <T extends number>(...values: T[]) => values.map((value) => ({ value, label: String(value) }))
  const toggle = (category: RoomSettings['categories'][number]) => {
    const chosen = settings.categories.includes(category)
    // The last category stays on: a show needs something to be about.
    if (chosen && settings.categories.length === 1) return
    set({ categories: chosen ? settings.categories.filter((c) => c !== category) : [...settings.categories, category] })
  }
  return (
    <section className="space-y-4 panel p-5">
      <h2 className="font-display text-2xl font-bold">{t.party.settings}</h2>
      {settings.mode === 'seat' && <ol className="list-decimal space-y-2 pl-5 marker:font-bold marker:text-gold">{t.party.seatRules.map((rule) => <li key={rule}>{rule}</li>)}</ol>}
      {settings.mode !== 'seat' && <div className="grid grid-cols-2 gap-3">
        <div><p className="mb-1.5 text-sm font-semibold">{t.party.questionCount}</p><Choice label={t.party.questionCount} options={numbers(10, 15)} value={settings.questionCount} disabled={!editable} onPick={(questionCount) => set({ questionCount })} /></div>
        <div><p className="mb-1.5 text-sm font-semibold">{t.party.seconds}</p><Choice label={t.party.seconds} options={numbers(15, 20, 30)} value={settings.seconds} disabled={!editable} onPick={(seconds) => set({ seconds })} /></div>
      </div>}
      {settings.mode === 'quiz' && <div>
        <p className="mb-1.5 text-sm font-semibold">{t.party.categories}</p>
        <div className="flex flex-wrap gap-2">
          {CATEGORIES.map((c) => {
            const on = settings.categories.includes(c)
            return (
              <button key={c} type="button" disabled={!editable} aria-pressed={on} onClick={() => toggle(c)}
                className={`flex min-h-11 items-center gap-1.5 rounded-full border px-3.5 text-sm font-bold transition ${on ? 'border-gold bg-gold/15 text-gold-light' : 'border-line text-haze line-through decoration-haze/60'}`}>
                {on && <Icon name="check" className="size-4" />}{t.categories[c]}
              </button>
            )
          })}
        </div>
      </div>}
      {settings.mode !== 'seat' && <div>
        <p className="text-sm font-semibold">{t.party.speedBonus}</p>
        <p className="mb-1.5 text-sm text-haze">{t.party.speedBonusText}</p>
        <Choice label={t.party.speedBonus} options={[{ value: true, label: t.party.on }, { value: false, label: t.party.off }]} value={settings.speedBonus} disabled={!editable} onPick={(speedBonus) => set({ speedBonus })} />
      </div>}
      {isVoteMode(settings.mode) && <div>
        <p className="text-sm font-semibold">{t.party.trials}</p>
        <p className="mb-1.5 text-sm text-haze">{t.party.trialsText}</p>
        <Choice label={t.party.trials} options={[{ value: true, label: t.party.on }, { value: false, label: t.party.off }]} value={settings.trials} disabled={!editable} onPick={(trials) => set({ trials })} />
      </div>}
      {!editable && <p className="text-sm text-haze">{t.party.settingsHostOnly}</p>}
    </section>
  )
}
