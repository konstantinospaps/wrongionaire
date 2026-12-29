import { storage } from './storage'

/** Ids of the questions this browser has shown, the longest ago first. */
export function seenQuestions(): string[] {
  const saved = storage.read<unknown>('seen', [])
  return Array.isArray(saved) ? saved.filter((id): id is string => typeof id === 'string') : []
}

export function markSeen(id: string) {
  storage.write('seen', [...seenQuestions().filter((other) => other !== id), id].slice(-2000))
}
