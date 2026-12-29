import { useCallback, useEffect, useRef, useState } from 'react'

/** Returns `true` for a moment after `flash()` is called. */
export function useFlash(ms = 1800): [boolean, () => void] {
  const [on, setOn] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])
  const flash = useCallback(() => {
    clearTimeout(timer.current)
    setOn(true)
    timer.current = setTimeout(() => setOn(false), ms)
  }, [ms])
  return [on, flash]
}

/** Calls the handler with 0-3 for keys 1-4 and A-D, and 'enter' for Enter. */
export function useAnswerKeys(handler: (key: number | 'enter') => void) {
  const latest = useRef(handler)
  useEffect(() => {
    latest.current = handler
  })
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || document.querySelector('dialog[open]')) return
      const index = '1234'.includes(e.key) ? Number(e.key) - 1 : 'abcd'.indexOf(e.key.toLowerCase())
      if (e.key.length === 1 && index >= 0) latest.current(index)
      // Enter on a focused button already presses that button.
      else if (e.key === 'Enter' && !(e.target instanceof HTMLButtonElement && !e.target.dataset.answer)) {
        e.preventDefault()
        latest.current('enter')
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
}
