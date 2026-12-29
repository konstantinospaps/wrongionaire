import type { Page } from 'playwright-core'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { db } from '../party/helpers'
import { DESKTOP, openTheatre, overflows, PHONE } from './helpers'

let theatre: Awaited<ReturnType<typeof openTheatre>>
beforeAll(async () => { theatre = await openTheatre() }, 30_000)
afterAll(() => theatre.close())

const texts = (pages: Page[], selector: string) => Promise.all(pages.map((p) => p.locator(selector).first().textContent()))
const same = (values: unknown[]) => new Set(values.map((v) => JSON.stringify(v))).size === 1

async function openRoom(names: string[]): Promise<{ host: Page; guests: [Page, ...Page[]]; pages: Page[]; code: string }> {
  const host = await theatre.page(DESKTOP)
  await host.getByRole('button', { name: 'Play with friends' }).first().click()
  await host.getByLabel('Your name').fill(names[0]!)
  await host.getByRole('button', { name: 'Open a new room' }).click()
  const code = (await host.locator('[data-room-code]').textContent())!
  await host.getByRole('button', { name: 'Copy invite link' }).click()
  const invite = await host.evaluate(() => navigator.clipboard.readText())
  expect(invite).toBe(`${theatre.url}#join-${code}`)
  const guests: Page[] = []
  for (const name of names.slice(1)) {
    const page = await theatre.page(PHONE, `#join-${code}`)
    await page.getByLabel('Your name').fill(name)
    await page.getByRole('button', { name: 'Join room' }).click()
    await page.locator('[data-room-code]').waitFor()
    guests.push(page)
  }
  return { host, guests: guests as [Page, ...Page[]], pages: [host, ...guests], code }
}
const intendedText = async (code: string) => (await db.query(
  `select q.answers[q.correct_answer_index + 1] as text from rooms r
   join room_questions rq on rq.room_id = r.id and rq.game_no = r.game_no and rq.position = r.position
   join questions q on q.id = rq.question_id where r.code = $1`, [code])).rows[0].text as string
const skip = (code: string) => db.query(`update rooms set phase_ends_at = clock_timestamp() where code = $1`, [code])
/** Waits for a phase, hurrying the server's clock along instead of sitting it out. */
async function reach(pages: Page[], code: string, phase: string, position: number) {
  const at = `[data-phase=${phase}][data-position="${position}"]`
  const pause = setTimeout(() => void skip(code), 300)
  await Promise.all(pages.map((p) => p.locator(at).waitFor()))
  clearTimeout(pause)
}

it('runs a real ten-question game in four browsers, through a reload, a podium and a rematch', async () => {
  const { host, guests, pages, code } = await openRoom(['Ana', 'Bo', 'Cy', 'Di'])
  const [bo, cy, di] = guests as [Page, Page, Page]

  // Lobby: everyone listed everywhere, and the host cannot start too soon.
  for (const page of pages) await page.locator('[data-player]').nth(3).waitFor()
  const start = host.getByRole('button', { name: 'Start the show' })
  expect(await start.isDisabled()).toBe(true)
  await host.getByRole('button', { name: '15', exact: true }).last().click() // seconds
  await cy.locator('button[aria-pressed=true]', { hasText: /^15$/ }).waitFor()
  for (const page of guests) await page.getByRole('button', { name: 'I’m ready' }).click()
  await host.locator('[data-ready=true]').nth(3).waitFor()
  for (const page of pages) expect(await overflows(page)).toBe(0)
  await start.click()

  await Promise.all(pages.map((p) => p.locator('[data-phase=countdown]').waitFor()))
  for (let n = 1; n <= 10; n++) {
    if (n === 1) await Promise.all(pages.map((p) => p.locator('[data-phase=question] [data-question]').waitFor()))
    else await reach(pages, code, 'question', n)
    await Promise.all(pages.map((p) => p.locator('[data-question]').waitFor()))
    expect(same(await texts(pages, '[data-question]'))).toBe(true)
    expect(same(await Promise.all(pages.map((p) => p.locator('[data-answer]').allTextContents())))).toBe(true)
    const timers = (await Promise.all(pages.map((p) => p.locator('[data-timer]').getAttribute('data-timer')))).map(Number)
    expect(Math.max(...timers) - Math.min(...timers)).toBeLessThanOrEqual(1)

    const right = await intendedText(code)
    const press = (page: Page, correct: boolean) => {
      const exact = page.getByText(right, { exact: true }) // "Men" is also part of "Women"
      const options = page.locator('[data-answer]')
      return (correct ? options.filter({ has: exact }) : options.filter({ hasNot: exact })).first().click()
    }
    await press(host, true)
    await bo.locator('ul [title=Ana] svg').waitFor() // Bo sees that Ana locked in, not what
    expect(await bo.locator('[data-look=right], [data-look=wrong]').count()).toBe(0)
    await press(bo, n % 2 === 0)
    await press(cy, n % 3 === 0)
    if (n === 4) {
      // Di reloads in the middle of a question and lands back in the same seat.
      await di.reload()
      await di.locator('[data-phase=question][data-position="4"] [data-question]').waitFor()
    }
    await press(di, false)
    // Everyone has answered, so the reveal comes at once.
    await Promise.all(pages.map((p) => p.locator(`[data-phase=reveal][data-position="${n}"]`).waitFor({ timeout: 5000 })))
    expect(same(await texts(pages, '[data-look=right]'))).toBe(true)
    expect((await texts(pages, '[data-verdict]')).map((v) => v!.startsWith('Shamefully'))).toEqual([true, n % 2 === 0, n % 3 === 0, false])
    if (n === 1) for (const page of pages) expect(await overflows(page)).toBe(0)
    if (n < 10) {
      await reach(pages, code, 'leaderboard', n)
      const boards = await Promise.all(pages.map((p) => p.locator('[data-player]').evaluateAll((rows) => rows.map((r) => `${r.dataset.player}:${r.dataset.score}`).sort())))
      expect(same(boards)).toBe(true)
    }
  }

  await skip(code)
  await Promise.all(pages.map((p) => p.locator('[data-phase=finished]').waitFor()))
  expect(await texts(pages, '[data-winner]')).toEqual(['Ana', 'Ana', 'Ana', 'Ana'])
  const finals = await Promise.all(pages.map((p) => p.locator('li[data-rank][data-player]').evaluateAll((rows) => rows.map((r) => [r.dataset.rank, r.dataset.player, r.dataset.score]))))
  expect(same(finals)).toBe(true)
  expect(finals[0]!.map((r) => r[1])).toEqual(['Ana', 'Bo', 'Cy', 'Di'])
  expect(Number(finals[0]![0]![2])).toBeGreaterThan(1200)
  expect(await host.locator('[data-podium]').count()).toBe(3)
  for (const page of pages) expect(await overflows(page)).toBe(0)
  await bo.getByRole('button', { name: 'Share result' }).click()
  await bo.locator('dialog img').waitFor()
  await bo.getByRole('button', { name: 'Close' }).click()

  await bo.getByRole('button', { name: 'I want a rematch' }).click()
  await host.getByText('1 player wants a rematch.').waitFor()
  await host.getByRole('button', { name: 'Rematch' }).click()
  await Promise.all(pages.map((p) => p.locator('[data-room-code]').waitFor()))
  expect(theatre.problems).toEqual([])
}, 90_000)

it('plays "Who in this room?" with a question written by a guest', async () => {
  const { host, guests, pages, code } = await openRoom(['Ana', 'Bo', 'Wolfeschlegelst'])
  const [bo, cy] = guests as [Page, Page]
  await host.getByRole('button', { name: 'Who in this room?' }).click()
  await bo.getByLabel('Who is most likely to…').fill('marry a llama?')
  await bo.getByRole('button', { name: 'Add', exact: true }).click()
  await bo.locator('[data-own-question]', { hasText: 'Who is most likely to marry a llama?' }).waitFor()
  await host.getByText('The others have written 1. Good luck.').waitFor()
  expect(await host.getByText('llama').count()).toBe(0)
  for (const page of pages) expect(await overflows(page)).toBe(0)
  await cy.setViewportSize({ width: 320, height: 640 }) // the smallest phone, for the whole game
  expect(await overflows(cy)).toBe(0)
  await theatre.shot(bo, 'vote-lobby')
  await theatre.shot(host, 'vote-lobby-host')
  for (const page of guests) await page.getByRole('button', { name: 'I’m ready' }).click()
  await host.locator('[data-ready=true]').nth(2).waitFor()
  await host.getByRole('button', { name: 'Start the show' }).click()

  let llama = false
  for (let n = 1; n <= 10; n++) {
    await reach(pages, code, 'question', n)
    await Promise.all(pages.map((p) => p.locator('[data-question]').waitFor()))
    if ((await texts([host], '[data-question]'))[0]!.includes('llama')) {
      llama = true
      await host.getByText('Written by someone in this room').waitFor()
    }
    const votes = n === 1 ? [0, 0, 1] : n === 2 ? [0, 1, 2] : [1, 1, 1]
    await Promise.all(pages.map((p, i) => p.locator('[data-answer]').nth(votes[i]!).click()))
    await Promise.all(pages.map((p) => p.locator(`[data-phase=reveal][data-position="${n}"]`).waitFor({ timeout: 5000 })))
    if (n === 1) {
      expect(await bo.locator('[data-votes]').evaluateAll((all) => all.map((x) => (x as HTMLElement).dataset.votes))).toEqual(['2', '1', '0'])
      expect((await texts(pages, '[data-verdict]')).map((v) => v!.includes('agrees with you'))).toEqual([true, true, false])
      expect(await cy.locator('[data-look=wrong]').count()).toBe(1)
      await theatre.shot(cy, 'vote-reveal')
      await theatre.shot(host, 'vote-reveal-host')
    }
    if (n === 2) await cy.getByText('No two of you agree').waitFor()
    for (const page of pages) expect(await overflows(page)).toBe(0)
    if (n < 10) await reach(pages, code, 'leaderboard', n)
  }
  expect(llama).toBe(true)
  await skip(code)
  await Promise.all(pages.map((p) => p.locator('[data-phase=finished]').waitFor()))
  await host.getByText('Knows this room far too well').waitFor()
  expect(theatre.problems).toEqual([])
}, 90_000)

it('announces arrivals, removes a player for good, and hands over the host', async () => {
  const { host, guests, code } = await openRoom(['Ana', 'Bo', 'Cy'])
  const [bo, cy] = guests as [Page, Page]
  await host.getByText('Cy walked in').waitFor()
  await host.getByRole('button', { name: 'Remove Cy' }).click()
  await host.getByRole('button', { name: 'Remove', exact: true }).click()
  await cy.getByText('The host removed you from this room.').waitFor()
  await cy.getByLabel('Room code').fill(code)
  await cy.getByRole('button', { name: 'Join room' }).click()
  await cy.getByText('The host removed you from this room.').waitFor()
  await host.getByRole('button', { name: 'Leave room' }).click()
  await bo.getByText('You are the host now').waitFor()
}, 40_000)

it('says so when the connection drops, and recovers', async () => {
  const { host, guests: [bo] } = await openRoom(['Ana', 'Bo'])
  await bo.context().setOffline(true)
  await bo.getByText('Connection lost').waitFor({ timeout: 15_000 })
  await host.getByText('Bo lost connection').waitFor({ timeout: 25_000 })
  await bo.context().setOffline(false)
  await bo.getByText('Connection lost').waitFor({ state: 'detached', timeout: 15_000 })
  await host.getByText('Bo is back').waitFor({ timeout: 15_000 })
}, 60_000)

it('explains a wrong code and an empty name', async () => {
  const page = await theatre.page(PHONE)
  await page.getByRole('button', { name: 'Play with friends' }).first().click()
  await page.getByLabel('Room code').fill('zzzz99')
  await page.getByRole('button', { name: 'Join room' }).click()
  await page.getByText('Enter a name first').waitFor()
  await page.getByLabel('Your name').fill('Bo')
  await page.getByRole('button', { name: 'Join room' }).click()
  await page.getByText('No room has that code').waitFor()
}, 30_000)
