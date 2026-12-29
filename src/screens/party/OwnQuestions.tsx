import { useState } from 'react'
import { Button, IconButton } from '../../components/Button'
import { t } from '../../copy'
import type { RoomView } from '../../party/RoomConnection'
import { MAX_OWN_QUESTIONS } from '../../party/types'
import type { Party } from '../../party/useParty'

/** Each player's private list of questions for the next vote. */
export function OwnQuestions({ view, party }: { view: RoomView; party: Party }) {
  const { room, myQuestions } = view
  const [text, setText] = useState('')
  const others = Math.max(0, room.ownQuestions - myQuestions.length)
  const question = t.party.ownQuestion(text)
  const full = myQuestions.length >= MAX_OWN_QUESTIONS

  const add = async () => {
    if (question && (await party.act((link) => link.addQuestion(question)))) setText('')
  }

  return (
    <section className="space-y-3 panel p-5" data-own-questions={room.ownQuestions}>
      <h2 className="font-display text-2xl font-bold">{t.party.ownTitle}</h2>
      <p className="text-haze">{t.party.ownText}</p>
      {full ? <p className="font-semibold text-gold">{t.party.ownFull}</p> : (
        <form onSubmit={(e) => { e.preventDefault(); void add() }}>
          <label htmlFor="own-question" className="mb-1.5 block font-semibold">{t.party.ownLabel}</label>
          <div className="flex gap-2">
            <input id="own-question" value={text} maxLength={100} autoComplete="off" placeholder={t.party.ownPlaceholder} onChange={(e) => setText(e.target.value)}
              className="min-h-13 w-full min-w-0 rounded-xl border border-line bg-night px-4 text-lg text-ivory placeholder:text-haze/60 focus:border-gold focus:outline-none" />
            <Button type="submit" look="outline" className="min-h-13" disabled={party.busy || !question}>{t.party.ownAdd}</Button>
          </div>
        </form>
      )}
      {myQuestions.length > 0 && (
        <ul className="divide-y divide-line/70 border-y border-line/70">
          {myQuestions.map((q) => (
            <li key={q.id} className="flex items-center gap-2 py-1.5" data-own-question>
              <span className="min-w-0 flex-1 break-words">{q.text}</span>
              <IconButton icon="close" label={t.party.ownRemove(q.text)} onClick={() => void party.act((link) => link.removeQuestion(q.id))} />
            </li>
          ))}
        </ul>
      )}
      {others > 0 && <p className="text-haze" role="status">{t.party.ownOthers(others)}</p>}
    </section>
  )
}
