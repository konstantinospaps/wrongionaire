import { afterEach, describe, expect, it } from 'vitest'
import { titlesOf } from '../../src/party/titles'
import { allIn, closeAll, newRoom, openNow, room, skip, until, type Player } from './helpers'

afterEach(closeAll)
const code = (promise: Promise<unknown>) => promise.then(() => 'OK', (error) => error.code)
const sitting = (players: Player[]) => players.find((p) => p.id === room(p).question!.seat)!
const slotOf = (p: Player, text: string) => room(p).question!.options.indexOf(text)
const seen = (viewer: Player, p: Player) => room(viewer).players.find((x) => x.id === p.id)!

async function table(...names: string[]) {
  const players = await newRoom(...names)
  await players[0]!.link.updateSettings({ ...room(players[0]!).settings, mode: 'seat' })
  await players[0]!.link.start()
  await skip(players[0]!)
  await allIn(players, 'writing', 1)
  await openNow(players[0]!)
  return players
}
const next = async (players: Player[], n: number) => {
  await skip(players[0]!) // the unmasking
  await allIn(players, 'leaderboard', n)
  await skip(players[0]!)
  await allIn(players, 'writing', n + 1)
  await openNow(players[0]!)
}

describe('the hot seat', () => {
  it('keeps the truth hidden until the unmasking, and pays for truth and lies', async () => {
    const players = await table('Ana', 'Bo', 'Cy', 'Di')
    const ana = players[0]!
    expect(room(ana).rounds).toBe(8) // a small room sits twice
    const seat = sitting(players)
    const [x, y, z] = players.filter((p) => p !== seat) as [Player, Player, Player]
    expect(room(ana).question!.text).toContain(seat.name)
    expect(room(ana).question!.options).toEqual([])

    expect(await code(x.link.write(1, '   '))).toBe('BAD_LINE')
    expect(await code(x.link.write(1, 'a'.repeat(81)))).toBe('BAD_LINE')
    expect(await code(x.link.guess(1, 0))).toBe('TOO_LATE')
    await seat.link.write(1, 'My real secret')
    await x.link.write(1, 'Lie of X')
    expect(await code(x.link.write(1, 'Another'))).toBe('ALREADY_ANSWERED')
    await y.link.write(1, 'Lie of Y')
    await until(() => seen(z, seat).answered && seen(z, x).answered && !seen(z, z).answered)
    expect(JSON.stringify(z.seen)).not.toContain('secret')
    await z.link.write(1, 'my REAL secret!') // the truth, by accident

    await allIn(players, 'guessing', 1)
    await until(() => players.every((p) => p.link.view!.myLine?.slot != null))
    const { options } = room(ana).question!
    expect(options).toHaveLength(4) // three lines and one of the game's own
    expect(options).toContain('My real secret')
    for (const p of players) {
      const question = room(p).question!
      expect(question).not.toHaveProperty('correct')
      expect(question).not.toHaveProperty('authors')
    }
    expect(z.link.view!.myLine).toMatchObject({ free: true, slot: slotOf(z, 'My real secret') })
    expect(x.link.view!.myLine).toMatchObject({ free: false, slot: slotOf(x, 'Lie of X') })
    const truth = slotOf(ana, 'My real secret')
    expect(await code(x.link.guess(1, slotOf(x, 'Lie of X')))).toBe('OWN_ANSWER')
    expect(await code(seat.link.guess(1, truth))).not.toBe('OK')
    expect(await code(z.link.guess(1, truth))).not.toBe('OK')
    expect(await code(x.link.guess(1, 9))).not.toBe('OK')
    await x.link.guess(1, truth)
    expect(await code(x.link.guess(1, slotOf(x, 'Lie of Y')))).toBe('ALREADY_ANSWERED')
    expect(room(y).players.every((p) => p.choice == null)).toBe(true)
    await y.link.guess(1, slotOf(y, 'Lie of X'))

    await allIn(players, 'unmasking', 1)
    const { question } = room(z)
    expect(question!.correct).toBe(truth)
    expect(question!.authors![truth]).toEqual([seat.id, z.id])
    expect(question!.authors![slotOf(z, 'Lie of X')]).toEqual([x.id])
    expect(question!.authors!.filter((a) => a.length === 0)).toHaveLength(1)
    expect([seat, x, y, z].map((p) => seen(ana, p).score)).toEqual([50, 150, 0, 100])
    expect([seat, x, y, z].map((p) => seen(ana, p).points)).toEqual([50, 150, 0, 100])
    expect(seen(ana, x)).toMatchObject({ correct: 1, fooled: 1 })
    expect(seen(ana, z).correct).toBe(1)

    // Everyone sits before anyone sits again.
    const seats = [seat.id]
    for (let n = 1; n < 4; n++) {
      await next(players, n)
      seats.push(room(ana).question!.seat!)
      await skip(ana)
      await allIn(players, 'unmasking', n + 1)
    }
    expect(new Set(seats).size).toBe(4)
  }, 40_000)

  it('survives a silent seat and one who walks out, and ends with the best lies and a title each', async () => {
    const players = await table('Ana', 'Bo', 'Cy')
    const [ana] = players as [Player]
    const silent = sitting(players)
    for (const p of players) if (p !== silent) await p.link.write(1, `Lie by ${p.name}`)
    await skip(ana)
    await allIn(players, 'unmasking', 1)
    expect(room(ana).question!.correct ?? null).toBeNull()
    expect(room(ana).players.every((p) => p.score === 0)).toBe(true)

    for (let n = 2; n <= 6; n++) {
      await next(players, n - 1)
      const seat = sitting(players)
      const others = players.filter((p) => p !== seat)
      await seat.link.write(n, 'Truth')
      for (const p of others) await p.link.write(n, `Lie by ${p.name}`)
      await allIn(players, 'guessing', n)
      await until(() => others.every((p) => p.link.view!.myLine?.slot != null))
      // Whoever is not Ana always falls for the other one.
      for (const p of others) {
        const other = others.find((o) => o !== p)!
        await p.link.guess(n, slotOf(p, p === ana ? 'Truth' : `Lie by ${other.name}`))
      }
      await allIn(players, 'unmasking', n)
    }
    await skip(ana)
    await allIn(players, 'finished')
    expect(room(ana).bestLies).toHaveLength(3)
    expect(room(ana).bestLies[0]).toMatchObject({ fooled: 1 })
    expect(room(ana).bestLies[0]!.question).not.toContain('{name}')
    expect(seen(ana, ana).stats).toMatchObject({ fellFor: 0 })
    const titles = titlesOf(room(ana))
    expect(titles).toHaveLength(3)
    expect(new Set(titles.map((x) => x.name)).size).toBe(3)
  }, 40_000)

  it('calls the round off when the seat gets up', async () => {
    const players = await table('Ana', 'Bo', 'Cy', 'Di')
    const seat = sitting(players)
    const rest = players.filter((p) => p !== seat)
    await seat.link.write(1, 'Truth')
    await rest[0]!.link.write(1, 'Lie')
    await seat.link.leave()
    await allIn(rest, 'leaderboard', 1)
    expect(room(rest[0]!).players.every((p) => p.score === 0)).toBe(true)
    await skip(rest[0]!)
    await allIn(rest, 'writing', 2)
    expect(rest.map((p) => p.id)).toContain(room(rest[0]!).question!.seat)
  }, 40_000)

  it('needs three players, and leaves the other modes alone', async () => {
    const players = await newRoom('Ana', 'Bo')
    const [ana] = players as [Player]
    await ana.link.updateSettings({ ...room(ana).settings, mode: 'seat' })
    expect(await code(ana.link.start())).toBe('NEED_THREE_PLAYERS')
    await ana.link.updateSettings({ ...room(ana).settings, mode: 'quiz' })
    await ana.link.start()
    await skip(ana)
    await allIn(players, 'question', 1)
    expect(await code(ana.link.write(1, 'Hello'))).toBe('TOO_LATE')
    expect(await code(ana.link.guess(1, 0))).toBe('TOO_LATE')
  }, 20_000)
})
