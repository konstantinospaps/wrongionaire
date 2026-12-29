import { useSyncExternalStore } from 'react'
import { storage } from './storage'

/**
 * Every sound is synthesised here from oscillators and noise, so the game
 * ships no recordings and needs no licences.
 */
let context: AudioContext | null = null
let output: GainNode | null = null
let enabled = storage.read('sound', true)
let stopSuspense: (() => void) | null = null
const listeners = new Set<() => void>()

function audio(): { ctx: AudioContext; out: GainNode } | null {
  if (!enabled || typeof AudioContext === 'undefined') return null
  try {
    if (!context) {
      context = new AudioContext()
      output = context.createGain()
      output.gain.value = 0.5
      const limiter = context.createDynamicsCompressor()
      output.connect(limiter).connect(context.destination)
    }
    if (context.state === 'suspended') void context.resume().catch(() => {})
    return { ctx: context, out: output! }
  } catch {
    return null
  }
}

interface Tone {
  freq: number
  to?: number
  at?: number
  length?: number
  type?: OscillatorType
  volume?: number
  cutoff?: number
}

function tone({ freq, to, at = 0, length = 0.3, type = 'triangle', volume = 0.2, cutoff = 6000 }: Tone) {
  const a = audio()
  if (!a) return
  const start = a.ctx.currentTime + at
  const osc = a.ctx.createOscillator()
  const filter = a.ctx.createBiquadFilter()
  const gain = a.ctx.createGain()
  osc.type = type
  osc.frequency.setValueAtTime(freq, start)
  if (to) osc.frequency.exponentialRampToValueAtTime(to, start + length)
  filter.type = 'lowpass'
  filter.frequency.value = cutoff
  gain.gain.setValueAtTime(0.0001, start)
  gain.gain.exponentialRampToValueAtTime(volume, start + 0.012)
  gain.gain.exponentialRampToValueAtTime(0.0001, start + length)
  osc.connect(filter).connect(gain).connect(a.out)
  osc.start(start)
  osc.stop(start + length + 0.05)
}

function noise({ at = 0, length = 0.3, volume = 0.1, from = 800, to = 5000 }) {
  const a = audio()
  if (!a) return
  const start = a.ctx.currentTime + at
  const buffer = a.ctx.createBuffer(1, Math.ceil(a.ctx.sampleRate * length), a.ctx.sampleRate)
  const data = buffer.getChannelData(0)
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1
  const source = a.ctx.createBufferSource()
  source.buffer = buffer
  const filter = a.ctx.createBiquadFilter()
  filter.type = 'bandpass'
  filter.frequency.setValueAtTime(from, start)
  filter.frequency.exponentialRampToValueAtTime(to, start + length)
  const gain = a.ctx.createGain()
  gain.gain.setValueAtTime(volume, start)
  gain.gain.exponentialRampToValueAtTime(0.0001, start + length)
  source.connect(filter).connect(gain).connect(a.out)
  source.start(start)
}

/** A bright stab: two detuned saws under a closing filter. */
const brass = (freq: number, at: number, length = 0.35, volume = 0.1) => {
  tone({ freq, at, length, volume, type: 'sawtooth', cutoff: 2600 })
  tone({ freq: freq * 1.006, at, length, volume, type: 'sawtooth', cutoff: 2000 })
}

const sounds = {
  select: () => tone({ freq: 620, to: 880, length: 0.09, volume: 0.12 }),
  lock() {
    tone({ freq: 150, to: 48, length: 0.5, type: 'sine', volume: 0.5 })
    noise({ length: 0.12, volume: 0.12, from: 2500, to: 500 })
  },
  correct() {
    ;[392, 523.25, 659.25].forEach((f, i) => brass(f, i * 0.09))
    ;[783.99, 1046.5].forEach((f) => brass(f, 0.3, 0.75, 0.08))
    noise({ at: 0.3, length: 0.8, volume: 0.05, from: 4000, to: 9000 })
  },
  wrong() {
    ;[311, 294, 277].forEach((f, i) => brass(f, i * 0.26, 0.24))
    tone({ freq: 262, to: 116, at: 0.78, length: 1.1, type: 'sawtooth', volume: 0.16, cutoff: 1100 })
    tone({ freq: 60, to: 32, at: 0.78, length: 1.1, type: 'sine', volume: 0.4 })
  },
  accused() {
    ;[116.5, 110, 82.4].forEach((f, i) => brass(f, i * 0.42, 0.55, 0.14))
    tone({ freq: 55, to: 30, at: 0.84, length: 1.6, type: 'sine', volume: 0.5 })
  },
  objection() {
    tone({ freq: 185, length: 0.4, type: 'square', volume: 0.16, cutoff: 1800 })
    tone({ freq: 139, length: 0.4, type: 'sawtooth', volume: 0.16, cutoff: 1800 })
  },
  gavel() {
    for (const at of [0, 0.24, 0.62]) {
      tone({ freq: 210, to: 70, at, length: 0.16, type: 'sine', volume: 0.55 })
      noise({ at, length: 0.07, volume: 0.2, from: 1800, to: 600 })
    }
  },
  levelUp: () => [659.25, 987.77, 1318.5].forEach((f, i) => tone({ freq: f, at: i * 0.07, length: 0.4, volume: 0.1, type: 'sine' })),
  lifeline() {
    noise({ length: 0.5, volume: 0.09, from: 400, to: 7000 })
    tone({ freq: 440, to: 1320, length: 0.45, volume: 0.1, type: 'sine' })
  },
  tick: () => tone({ freq: 1150, length: 0.05, volume: 0.1, type: 'square', cutoff: 3000 }),
  countdown: () => tone({ freq: 440, length: 0.22, volume: 0.2 }),
  go: () => [440, 660, 880].forEach((f) => brass(f, 0, 0.5, 0.07)),
  join: () => [523.25, 783.99].forEach((f, i) => tone({ freq: f, at: i * 0.08, length: 0.22, volume: 0.12 })),
  leave: () => [523.25, 349.23].forEach((f, i) => tone({ freq: f, at: i * 0.08, length: 0.22, volume: 0.1 })),
  victory() {
    const tune: [number, number, number][] = [
      [523.25, 0, 0.16], [523.25, 0.17, 0.16], [523.25, 0.34, 0.16], [698.46, 0.51, 0.5],
      [659.25, 1.02, 0.16], [698.46, 1.19, 0.16], [880, 1.36, 0.22], [1046.5, 1.6, 1.3],
    ]
    for (const [f, at, length] of tune) {
      brass(f, at, length, 0.09)
      brass(f / 2, at, length, 0.06)
    }
    ;[1318.5, 1568].forEach((f) => brass(f, 1.6, 1.3, 0.04))
    noise({ at: 1.6, length: 1.6, volume: 0.07, from: 3000, to: 9000 })
  },
}

export type SoundName = keyof typeof sounds

export const sound = {
  play(name: SoundName) {
    sounds[name]()
  },
  /** A quickening heartbeat while an answer is locked. */
  startSuspense(seconds: number) {
    sound.stopSuspense()
    const a = audio()
    if (!a) return
    const timers: ReturnType<typeof setTimeout>[] = []
    for (let t = 0, gap = 0.46; t < seconds; t += gap, gap = Math.max(gap * 0.9, 0.2)) {
      timers.push(setTimeout(() => {
        tone({ freq: 74, to: 44, length: 0.2, type: 'sine', volume: 0.45 })
        tone({ freq: 196, at: 0.02, length: 0.1, type: 'triangle', volume: 0.05 })
      }, t * 1000))
    }
    stopSuspense = () => timers.forEach(clearTimeout)
  },
  stopSuspense() {
    stopSuspense?.()
    stopSuspense = null
  },
  get enabled() {
    return enabled
  },
  toggle() {
    enabled = !enabled
    storage.write('sound', enabled)
    if (enabled) sounds.select()
    else {
      sound.stopSuspense()
      void context?.suspend().catch(() => {})
    }
    listeners.forEach((notify) => notify())
  },
}

export const useSoundEnabled = () =>
  useSyncExternalStore(
    (notify) => {
      listeners.add(notify)
      return () => listeners.delete(notify)
    },
    () => enabled,
  )
