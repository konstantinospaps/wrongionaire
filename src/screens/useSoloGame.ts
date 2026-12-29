import { useCallback, useEffect, useReducer, useRef, useState } from 'react'
import { QUESTIONS_PER_GAME } from '../game/ladder'
import { newSeed } from '../game/random'
import { RankedRun } from '../game/ranked'
import { secondsFor } from '../game/score'
import { currentQuestion, newGame, soloReducer } from '../game/solo'
import type { Lifeline, Question } from '../game/types'
import { markSeen, seenQuestions } from '../lib/seen'
import { sound } from '../lib/sound'
import { partyConfigured } from '../party/supabase'

/** The rules live in the reducer. This adds the timing, the noise, and the referee. */
export function useSoloGame(bank: Question[]) {
  const [game, dispatch] = useReducer(soloReducer, null, () => newGame(bank, newSeed(), seenQuestions()))
  const { status, index, seed, selected } = game
  const question = currentQuestion(game)
  const right = selected === question.correct
  const position = index + 1
  const seconds = secondsFor(position)

  // The clock starts when a question appears, also after a swap.
  const key = `${seed}/${question.id}`
  const [clock, setClock] = useState(() => ({ key, at: Date.now() }))
  if (clock.key !== key) setClock({ key, at: Date.now() })
  const endsAt = clock.at + seconds * 1000

  const run = useRef<RankedRun | null>(null)
  const told = useRef({ seed: -1, index: -1, id: '', answered: -1 })
  const [offBoard, setOffBoard] = useState(false)

  useEffect(() => markSeen(question.id), [question.id])

  // Everything the referee must know, once each and in order.
  useEffect(() => {
    if (!partyConfigured) return
    const last = told.current
    if (last.seed !== seed) {
      const next = new RankedRun()
      next.onStanding = ({ cleared, score }) => run.current === next && dispatch({ type: 'official', cleared, score })
      next.onLost = () => run.current === next && setOffBoard(true)
      run.current = next
      setOffBoard(false)
      next.open(1, question)
      last.answered = -1
    } else if (last.index !== index) run.current!.open(position, question)
    else if (last.id !== question.id) run.current!.swap(position, question)
    Object.assign(last, { seed, index, id: question.id })
    const timedOut = status === 'revealed' && selected === null
    if ((status === 'locked' || timedOut) && last.answered !== index) {
      last.answered = index
      run.current!.answer(position, selected)
    }
  }, [seed, index, position, question, status, selected])

  useEffect(() => {
    if (status !== 'choosing') return
    const timer = setTimeout(() => {
      // A chosen answer counts when the time runs out.
      if (selected !== null) dispatch({ type: 'lock', elapsed: seconds * 1000 })
      else dispatch({ type: 'timeout' })
    }, Math.max(0, endsAt - Date.now()))
    return () => clearTimeout(timer)
  }, [status, endsAt, selected, seconds])

  useEffect(() => {
    if (status === 'locked') {
      // The deeper into the game, the longer the wait.
      const wait = 1500 + Math.min(index, QUESTIONS_PER_GAME - 1) * 90
      sound.play('lock')
      sound.startSuspense(wait / 1000)
      const timer = setTimeout(() => dispatch({ type: 'reveal' }), wait)
      return () => {
        clearTimeout(timer)
        sound.stopSuspense()
      }
    }
    if (status === 'revealed') {
      const million = right && index === QUESTIONS_PER_GAME - 1
      sound.play(million ? 'victory' : right ? 'correct' : 'wrong')
      const timer = setTimeout(() => dispatch({ type: 'next' }), million ? 4500 : right ? 1900 : 2600)
      return () => clearTimeout(timer)
    }
    if (status === 'choosing' && index > 0) sound.play('levelUp')
    if (status === 'won') sound.play('victory')
  }, [status, index, right])

  return {
    game,
    endsAt,
    seconds,
    offBoard,
    /** Resolves when the referee has heard everything. */
    settled: useCallback(() => run.current?.settled() ?? Promise.resolve(), []),
    select: useCallback((option: number) => {
      sound.play('select')
      dispatch({ type: 'select', option })
    }, []),
    lock: useCallback(() => dispatch({ type: 'lock', elapsed: Date.now() - clock.at }), [clock]),
    lifeline: useCallback((lifeline: Lifeline) => {
      sound.play('lifeline')
      if (lifeline !== 'swap') run.current?.help(position, lifeline)
      dispatch({ type: 'lifeline', lifeline, seed: newSeed() })
    }, [position]),
    restart: useCallback(() => dispatch({ type: 'new', seed: newSeed(), bank, seen: seenQuestions() }), [bank]),
  }
}
