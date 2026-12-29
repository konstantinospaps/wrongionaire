import { useCallback, useEffect, useReducer } from 'react'
import { newSeed } from '../game/random'
import { currentQuestion, newGame, soloReducer } from '../game/solo'
import type { Lifeline, Question } from '../game/types'
import { markSeen, seenQuestions } from '../lib/seen'
import { sound } from '../lib/sound'

/** The rules live in the reducer. This adds the timing and the noise. */
export function useSoloGame(bank: Question[]) {
  const [game, dispatch] = useReducer(soloReducer, null, () => newGame(bank, newSeed(), seenQuestions()))
  const { status, index } = game
  const question = currentQuestion(game)
  const right = game.selected === question.correct

  useEffect(() => markSeen(question.id), [question.id])

  useEffect(() => {
    if (status === 'locked') {
      // The deeper into the game, the longer the wait.
      const wait = 1500 + index * 90
      sound.play('lock')
      sound.startSuspense(wait / 1000)
      const timer = setTimeout(() => dispatch({ type: 'reveal' }), wait)
      return () => {
        clearTimeout(timer)
        sound.stopSuspense()
      }
    }
    if (status === 'revealed') {
      sound.play(right ? 'correct' : 'wrong')
      const timer = setTimeout(() => dispatch({ type: 'next' }), right ? 1900 : 2600)
      return () => clearTimeout(timer)
    }
    if (status === 'choosing' && index > 0) sound.play('levelUp')
    if (status === 'won') sound.play('victory')
  }, [status, index, right])

  return {
    game,
    select: useCallback((option: number) => {
      sound.play('select')
      dispatch({ type: 'select', option })
    }, []),
    lock: useCallback(() => dispatch({ type: 'lock' }), []),
    lifeline: useCallback((lifeline: Lifeline) => {
      sound.play('lifeline')
      dispatch({ type: 'lifeline', lifeline, seed: newSeed() })
    }, []),
    restart: useCallback(() => dispatch({ type: 'new', seed: newSeed(), bank, seen: seenQuestions() }), [bank]),
  }
}
