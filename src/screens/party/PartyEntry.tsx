import { useState } from 'react'
import { Avatar, AVATARS } from '../../components/Avatar'
import { Button } from '../../components/Button'
import { t } from '../../copy'
import { storage } from '../../lib/storage'
import { partyConfigured } from '../../party/supabase'
import { inviteCode, lastSeat, type Party } from '../../party/useParty'

const field = 'min-h-13 w-full rounded-xl border border-line bg-night px-4 text-lg text-ivory placeholder:text-haze/60 focus:border-gold focus:outline-none'

export function PartyEntry({ party, onSolo }: { party: Party; onSolo: () => void }) {
  const [saved] = useState(() => storage.read<{ name?: unknown; avatar?: unknown }>('me', {}))
  const [name, setName] = useState(typeof saved?.name === 'string' ? saved.name : '')
  const [avatar, setAvatar] = useState(typeof saved?.avatar === 'number' ? saved.avatar : Math.floor(Math.random() * AVATARS.length))
  const [invite, setInvite] = useState(inviteCode)
  const [code, setCode] = useState('')
  const seat = lastSeat()

  if (!partyConfigured) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-4 text-center">
        <h1 className="font-display text-4xl font-extrabold">{t.party.unavailableTitle}</h1>
        <p className="max-w-md text-lg text-haze">{t.party.unavailableText}</p>
        <Button size="lg" onClick={onSolo}>{t.party.playSolo}</Button>
      </div>
    )
  }

  const enter = (roomCode?: string) => void party.enter(name, avatar, roomCode)

  return (
    <div className="mx-auto flex w-full max-w-lg flex-1 flex-col justify-center gap-6 py-6">
      <div className="text-center">
        <h1 className="animate-rise font-display text-[clamp(2.1rem,7vw,3.2rem)] leading-[1.05] font-extrabold">{t.party.entryTitle}</h1>
        <p className="mt-3 text-lg text-haze">{invite ? t.party.invited(invite) : t.party.entryText}</p>
      </div>
      <form className="animate-rise panel p-5 sm:p-6" onSubmit={(e) => { e.preventDefault(); enter(invite ?? (code || undefined)) }}>
        <div className="flex items-end gap-4">
          <Avatar name={name || '?'} avatar={avatar} className="size-13 text-xl" />
          <label className="min-w-0 flex-1"><span className="mb-1.5 block font-semibold">{t.party.name}</span>
            <input id="player-name" className={field} value={name} maxLength={16} autoComplete="nickname" placeholder={t.party.namePlaceholder} onChange={(e) => setName(e.target.value)} />
          </label>
        </div>
        <fieldset className="mt-4">
          <legend className="mb-1.5 font-semibold">{t.party.colour}</legend>
          <div className="grid grid-cols-5 gap-1 sm:grid-cols-10">
            {AVATARS.map(([light, deep], i) => (
              <button key={light} type="button" aria-label={t.party.colourOption(i + 1)} aria-pressed={avatar === i} onClick={() => setAvatar(i)} className="grid h-11 place-items-center rounded-full">
                <span className={`size-8 rounded-full transition ${avatar === i ? 'scale-110 outline-3 outline-offset-2 outline-gold-light' : ''}`} style={{ background: `radial-gradient(circle at 32% 24%, ${light}, ${deep} 82%)` }} />
              </button>
            ))}
          </div>
        </fieldset>

        {invite ? (
          <div className="mt-6 grid gap-2">
            <Button type="submit" size="lg" disabled={party.busy}>{party.busy ? t.party.joining : t.party.join}</Button>
            <Button look="quiet" onClick={() => setInvite(null)}>{t.party.create}</Button>
          </div>
        ) : (
          <div className="mt-6 grid gap-4">
            <Button size="lg" disabled={party.busy} onClick={() => enter()}>{party.busy ? t.party.joining : t.party.create}</Button>
            <p className="flex items-center gap-3 text-haze before:h-px before:flex-1 before:bg-line after:h-px after:flex-1 after:bg-line">{t.party.or}</p>
            <div className="flex gap-2">
              <input id="room-code" aria-label={t.party.code} className={`${field} flex-1 text-center font-bold tracking-[.25em] uppercase`} value={code} maxLength={6} autoComplete="off" autoCapitalize="characters" spellCheck={false} placeholder={t.party.codePlaceholder}
                onChange={(e) => setCode(e.target.value.replace(/[^0-9a-z]/gi, '').toUpperCase())} />
              <Button type="submit" look="outline" className="min-h-13" disabled={party.busy || code.length !== 6}>{t.party.join}</Button>
            </div>
          </div>
        )}
        {party.error && <p role="alert" className="mt-4 rounded-xl border border-miss/60 bg-[#6b1531]/60 px-4 py-2.5 font-semibold">{t.party.errors[party.error]}</p>}
      </form>
      {seat && seat.code !== invite && <Button look="outline" disabled={party.busy} onClick={() => void party.enter(seat.name, seat.avatar, seat.code)}>{t.party.rejoin(seat.code)}</Button>}
    </div>
  )
}
