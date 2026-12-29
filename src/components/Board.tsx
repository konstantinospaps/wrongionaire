import { useCallback, useEffect, useState } from 'react'
import { t } from '../copy'
import { fetchBoard, signBoard, type Board, type SignError } from '../game/ranked'
import { Button } from './Button'

export type BoardState = { board: Board | null; failed: boolean; set: (board: Board) => void; load: () => void }

/** Loads the leaderboard, after the given work has arrived. */
export function useBoard(after?: () => Promise<void>): BoardState {
  const [board, set] = useState<Board | null>(null)
  const [failed, setFailed] = useState(false)
  const [tries, setTries] = useState(0)
  useEffect(() => {
    let live = true
    void (async () => {
      try {
        await after?.()
        const next = await fetchBoard()
        if (live) set(next)
      } catch {
        if (live) setFailed(true)
      }
    })()
    return () => { live = false }
  }, [after, tries])
  return { board, failed, set, load: useCallback(() => { setFailed(false); setTries((n) => n + 1) }, []) }
}

export function BoardView({ board, failed, load }: BoardState) {
  const [week, setWeek] = useState(true)
  if (!board) {
    return failed
      ? <div className="space-y-3 py-4 text-center"><p className="text-haze">{t.board.failed}</p><Button look="outline" onClick={load}>{t.board.retry}</Button></div>
      : <p className="py-6 text-center text-haze" role="status">{t.board.loading}</p>
  }
  const list = week ? board.week : board.all
  return (
    <div data-board={week ? 'week' : 'all'}>
      <div role="group" aria-label={t.board.title} className="flex rounded-xl border border-line bg-night p-1">
        {[true, false].map((w) => (
          <button key={String(w)} type="button" aria-pressed={week === w} onClick={() => setWeek(w)} className={`min-h-11 flex-1 rounded-lg px-3 font-bold transition ${week === w ? 'bg-gold text-night' : 'text-haze hover:text-ivory'}`}>{w ? t.board.week : t.board.all}</button>
        ))}
      </div>
      {list.top.length === 0 ? <p className="py-6 text-center text-haze">{t.board.empty}</p> : (
        <ol className="mt-2 divide-y divide-line/70">
          {list.top.map((row) => (
            <li key={row.name} data-board-row={row.name} className={`grid grid-cols-[2rem_minmax(0,1fr)_auto] items-center gap-3 px-2 py-2.5 ${row.isMe ? 'rounded-lg bg-gold/15' : ''}`}>
              <span className="text-center font-display text-xl font-bold text-gold tabular-nums">{row.rank}</span>
              <span className="min-w-0 text-left"><b className="block truncate">{row.name}{row.isMe && <span className="font-normal text-haze"> {t.board.you}</span>}</b><span className="text-sm text-haze">{t.board.row(row.cleared)}</span></span>
              <b className="font-display text-xl tabular-nums">{t.number(row.score)}</b>
            </li>
          ))}
        </ol>
      )}
      {board.name && list.mine && !list.top.some((row) => row.isMe) && <p className="mt-3 text-center font-semibold text-gold">{t.board.rank(list.mine.rank, week)}</p>}
    </div>
  )
}

/** Optional: a run counts for the player's own best with or without a name. */
export function SignBoard({ board, set }: { board: Board; set: (board: Board) => void }) {
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<SignError | null>(null)
  const sign = async (as: string) => {
    setBusy(true)
    const result = await signBoard(as)
    setBusy(false)
    if (typeof result === 'string') setError(result)
    else {
      setError(null)
      set(result)
    }
  }
  if (board.name) {
    return (
      <p className="flex flex-wrap items-center justify-center gap-x-3 text-haze"><span>{t.board.signed(board.name)}</span>
        <button type="button" disabled={busy} onClick={() => void sign('')} className="min-h-11 underline underline-offset-4 hover:text-ivory">{t.board.remove}</button></p>
    )
  }
  if (!board.all.mine) return null
  return (
    <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); void sign(name) }}>
      {board.week.mine && <p className="font-display text-xl font-bold text-gold" data-would-rank={board.week.mine.rank}>{t.board.wouldRank(board.week.mine.rank)}</p>}
      <div className="flex flex-col gap-2 sm:flex-row">
        <input aria-label={t.board.name} placeholder={t.board.namePlaceholder} value={name} maxLength={16} autoComplete="nickname" onChange={(e) => setName(e.target.value)}
          className="min-h-12 min-w-0 flex-1 rounded-xl border border-line bg-night px-4 text-ivory placeholder:text-haze/60 focus:border-gold focus:outline-none" />
        <Button type="submit" disabled={busy || name.trim().length < 2}>{t.board.sign}</Button>
      </div>
      {error && <p role="alert" className="font-semibold text-miss">{t.board.errors[error]}</p>}
    </form>
  )
}
