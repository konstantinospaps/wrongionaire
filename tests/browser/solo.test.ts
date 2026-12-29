import type { Page } from 'playwright-core'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { db } from '../party/helpers'
import { bank, DESKTOP, openTheatre, overflows, PHONE } from './helpers'

let theatre: Awaited<ReturnType<typeof openTheatre>>
beforeAll(async () => {
  await db.query('delete from solo_names') // an empty board, so that the new name is on it
  await db.query(`insert into private.blocked_names (part) values ('badword') on conflict do nothing`)
  theatre = await openTheatre()
}, 30_000)
afterAll(async () => {
  await theatre.close()
  // The referee turns down a wound-forward clock and a rude name, as it should.
  expect(theatre.problems.filter((p) => !p.includes('status of 400'))).toEqual([])
})

/** Opens the solo game with a clock the test can wind forward. */
async function start(viewport = DESKTOP) {
  const page = await theatre.page(viewport)
  await page.clock.install()
  await page.reload()
  await page.getByRole('button', { name: 'Play now' }).click()
  return page
}
const asked = async (page: Page) => {
  const text = await page.locator('[data-question]').textContent()
  const q = bank.find((b) => b.question === text)!
  return { ...q, intended: q.answers[q.correctAnswerIndex]! }
}
const option = (page: Page, text: string) => page.locator('[data-answer]').filter({ has: page.getByText(text, { exact: true }) })
async function answer(page: Page, right = true) {
  const q = await asked(page)
  const text = right ? q.intended : q.answers.find((a) => a !== q.intended)!
  await option(page, text).click()
  await page.getByRole('button', { name: 'Lock it in' }).click()
  await page.clock.runFor(3000)
  await page.locator(`[data-look="${right ? 'right' : 'wrong'}"]`).waitFor()
  await page.clock.runFor(4600)
  return { ...q, chosen: text }
}

it('plays past the million, scores it, shares it and restarts', async () => {
  const page = await start()
  const seen = new Set<string>()
  for (let n = 1; n <= 15; n++) {
    expect(await page.locator('[data-progress]').textContent()).toBe(`Question ${n} of 15`)
    expect(await page.locator('aside [aria-current=step]').textContent()).toMatch(new RegExp(`^${n}`))
    seen.add((await answer(page)).id)
  }
  expect(seen.size).toBe(15)
  await page.getByText('Past the million').waitFor()
  expect(await page.locator('[data-progress]').textContent()).toBe('Question 16')
  await answer(page, false)
  await page.locator('[data-screen=victory]').waitFor()
  expect(await page.locator('[data-prize]').textContent()).toBe('1,000,000 Wrongs, after 15 right answers')
  const points = (await page.locator('[data-points]').textContent())!
  expect(Number(points.replace(/\D/g, ''))).toBeGreaterThan(3000 + 1500 + 3000) // and something for speed

  await page.getByRole('button', { name: 'Share result' }).click()
  const card = page.locator('dialog img')
  await card.waitFor()
  expect(await card.evaluate((img: HTMLImageElement) => [img.naturalWidth, img.naturalHeight])).toEqual([1200, 630])
  await page.getByRole('button', { name: 'Copy text' }).click()
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain('15 right answers in a row')
  const download = page.waitForEvent('download')
  await page.getByRole('link', { name: 'Save image' }).click()
  expect((await download).suggestedFilename()).toBe('wrongionaire.png')
  await page.getByRole('button', { name: 'Close', exact: true }).click()

  await page.getByRole('button', { name: 'Play again' }).click()
  expect(await page.locator('[data-progress]').textContent()).toBe('Question 1 of 15')
  expect(await page.locator('[data-lifeline]:disabled').count()).toBe(0)
  await page.reload()
  await page.getByText(`Your best: ${points}`).waitFor()
}, 60_000)

it('ends on a wrong answer, showing the question, both answers and the prize', async () => {
  const page = await start()
  await answer(page)
  await answer(page)
  const q = await answer(page, false)
  await page.locator('[data-screen=over]').waitFor()
  expect(await page.locator('[data-you-said]').textContent()).toBe(q.chosen)
  expect(await page.locator('[data-we-wanted]').textContent()).toBe(q.intended)
  expect(await page.locator('[data-prize]').textContent()).toBe('50 Wrongs, after 2 right answers')
  await page.getByRole('heading', { name: q.question }).waitFor()
  await page.getByText(q.explanation).waitFor()
}, 30_000)

it('runs all three lifelines, once each', async () => {
  const page = await start()
  const before = await asked(page)
  await page.locator('[data-lifeline=audience]').click()
  const votes = await page.locator('[data-answer] > span').filter({ hasText: /^\d+%$/ }).allTextContents()
  expect(votes.map((v) => Number(/(\d+)%$/.exec(v)![1])).reduce((a, b) => a + b)).toBe(100)
  await page.locator('[data-lifeline=fifty]').click()
  expect(await page.locator('[data-look=removed]').count()).toBe(2)
  expect(await option(page, before.intended).getAttribute('data-look')).toBe('idle')
  await page.locator('[data-lifeline=swap]').click()
  await page.waitForFunction((old) => document.querySelector('[data-question]')?.textContent !== old, before.question)
  expect((await asked(page)).difficulty).toBe(before.difficulty)
  expect(await page.locator('[data-look=removed]').count()).toBe(0)
  await answer(page)
  expect(await page.locator('[data-lifeline]:disabled').count()).toBe(3)
}, 30_000)

it('plays with the keyboard, and cannot change a locked answer', async () => {
  const page = await start()
  await page.keyboard.press('b')
  await page.keyboard.press('3')
  expect(await page.locator('[data-look=selected]').getAttribute('data-answer')).toBe('2')
  await page.keyboard.press('Enter')
  await page.keyboard.press('1')
  expect(await page.locator('[data-look=locked]').getAttribute('data-answer')).toBe('2')
}, 30_000)

it('ends when the clock runs out, but takes an answer that was already chosen', async () => {
  const page = await start()
  const q = await asked(page)
  await option(page, q.intended).click()
  await page.clock.runFor(30_100)
  await page.clock.runFor(3500)
  await page.getByText('Question 2 of 15').waitFor()
  await page.clock.runFor(31_000)
  await page.getByText('Time’s up').waitFor()
  await page.clock.runFor(3000)
  expect(await page.locator('[data-you-said]').textContent()).toBe('Nothing. The clock ran out.')
}, 30_000)

it('puts a run on the global leaderboard under a name', async () => {
  const page = await theatre.page(PHONE)
  await page.getByRole('button', { name: 'Play now' }).click()
  const real = async (right: boolean) => {
    const q = await asked(page)
    await option(page, right ? q.intended : q.answers.find((a) => a !== q.intended)!).click()
    await page.getByRole('button', { name: 'Lock it in' }).click()
  }
  await real(true)
  await page.getByText('Question 2 of 15').waitFor()
  await theatre.shot(page, 'solo-question')
  await real(false)
  await page.locator('[data-would-rank]').waitFor()
  const score = Number(await page.locator('[data-points]').getAttribute('data-points'))
  expect(score).toBeGreaterThan(100)
  const name = `Test ${Date.now() % 1e6}`
  await page.getByLabel('Name for the leaderboard').fill('Mr B4dw0rd')
  await page.getByRole('button', { name: 'Put me on it' }).click()
  await page.getByText('Not that one').waitFor()
  await page.getByLabel('Name for the leaderboard').fill(name)
  await page.getByRole('button', { name: 'Put me on it' }).click()
  await page.getByText(`You’re on it as ${name}`).waitFor()
  expect(await page.locator('[data-board=week]').textContent()).toContain(score.toLocaleString('en-US'))
  await theatre.shot(page, 'solo-board')
  expect(await overflows(page)).toBe(0)
  const other = await theatre.page(PHONE) // somebody who has never played
  await other.getByRole('button', { name: 'The global leaderboard' }).click()
  await other.locator(`[data-board-row="${name}"]`).waitFor()
  await theatre.shot(other, 'board-landing')
}, 40_000)

it('remembers that the sound is off, and asks before quitting', async () => {
  const page = await start()
  await page.getByRole('button', { name: 'Turn sound off' }).click()
  await page.getByRole('button', { name: 'Quit' }).click()
  await page.getByRole('button', { name: 'Quit the game' }).click()
  await page.reload()
  await page.getByRole('button', { name: 'Turn sound on' }).waitFor()
}, 30_000)

it('survives nonsense in saved scores', async () => {
  const page = await theatre.page(DESKTOP)
  for (const junk of ['{"a":1}', '[null,{"prize":"x"}]', 'not json']) {
    await page.evaluate((j) => localStorage.setItem('wrongionaire.scores', j), junk)
    await page.reload()
    await page.getByText('Your dignity is intact').waitFor()
  }
}, 30_000)

it.each([['small phone', 320, 568], ['phone', PHONE.width, PHONE.height], ['tablet', 768, 1024], ['landscape phone', 844, 390], ['desktop', 1440, 900]])(
  'fits a %s without sideways scrolling', async (_name, width, height) => {
    const page = await start({ width, height })
    await page.locator('[data-lifeline=audience]').click()
    await page.locator('[data-answer="0"]').click()
    expect(await overflows(page)).toBe(0)
    // On anything taller than a small phone, the whole question fits on one screen.
    if (height >= 800) expect(await page.evaluate(() => document.documentElement.scrollHeight - innerHeight)).toBeLessThanOrEqual(1)
    if (width < 1024) {
      await page.getByRole('button', { name: 'Show prize ladder' }).click()
      expect(await page.locator('dialog li').count()).toBe(15)
      await page.getByRole('button', { name: 'Close', exact: true }).click()
    }
    await theatre.shot(page, `solo-${width}`)
    await answer(page, false)
    await page.locator('[data-screen=over]').waitFor()
    expect(await overflows(page)).toBe(0)
    await page.reload()
    expect(await overflows(page)).toBe(0)
  }, 30_000)
