/**
 * Estimates how far this device's clock is from the server's. The fastest
 * recent round trip gives the most trustworthy estimate.
 */
export class ServerClock {
  private samples: { offset: number; roundTrip: number }[] = []
  private readonly localNow: () => number

  constructor(localNow: () => number = Date.now) {
    this.localNow = localNow
  }

  record(sentAt: number, receivedAt: number, serverNow: number) {
    this.samples.push({
      offset: serverNow - (sentAt + receivedAt) / 2,
      roundTrip: receivedAt - sentAt,
    })
    if (this.samples.length > 8) this.samples.shift()
  }

  get offset(): number {
    if (this.samples.length === 0) return 0
    return this.samples.reduce((best, s) => (s.roundTrip < best.roundTrip ? s : best)).offset
  }

  now(): number {
    return this.localNow() + this.offset
  }
}
