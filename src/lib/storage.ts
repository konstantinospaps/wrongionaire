/** localStorage that never throws: private windows and full disks just forget. */
export const storage = {
  read<T>(key: string, fallback: T): T {
    try {
      const raw = localStorage.getItem(`wrongionaire.${key}`)
      return raw === null ? fallback : (JSON.parse(raw) as T)
    } catch {
      return fallback
    }
  },
  write(key: string, value: unknown) {
    try {
      localStorage.setItem(`wrongionaire.${key}`, JSON.stringify(value))
    } catch {
      /* Nothing to be done, and nothing worth interrupting a game for. */
    }
  },
}
