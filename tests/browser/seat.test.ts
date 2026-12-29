import type { Page } from 'playwright-core'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { openTheatre, overflows } from './helpers'
import { openRoomIn, reach, skip } from './room'

let theatre: Awaited<ReturnType<typeof openTheatre>>
beforeAll(async () => { theatre = await openTheatre() }, 30_000)
afterAll(() => theatre.close())

it('plays The Hot Seat to the titles and the best lies', async () => {
  const names = ['Ana', 'Bo', 'Wolfeschlegelst']
  const { host, guests, pages, code } = await openRoomIn(theatre, names)
  const cy = guests[1]!
  const fits = async () => { for (const page of pages) expect(await overflows(page)).toBe(0) }
  await cy.setViewportSize({ width: 320, height: 640 })
  await host.getByRole('button', { name: 'The Hot Seat' }).click()
  await cy.getByText('One player takes the hot seat').waitFor()
  await fits()
  await theatre.shot(host, 'seat-lobby-host')
  await theatre.shot(cy, 'seat-lobby')
  for (const page of guests) await page.getByRole('button', { name: 'I’m ready' }).click()
  await host.locator('[data-ready=true]').nth(2).waitFor()
  await host.getByRole('button', { name: 'Start the show' }).click()

  for (let n = 1; n <= 6; n++) {
    await reach(pages, code, 'writing', n)
    const seat = names.indexOf((await host.locator('[data-seat]').getAttribute('data-seat'))!)
    const others = pages.filter((_, i) => i !== seat)
    if (n === 1) {
      await pages[seat]!.getByText('You’re in the hot seat').waitFor()
      await theatre.shot(pages[seat]!, 'seat-writing-truth')
      await theatre.shot(others[1]!, 'seat-writing-lie')
      await fits()
    }
    const write = async (page: Page, text: string) => {
      await page.locator('#my-line').fill(text)
      await page.waitForTimeout(700) // the short lead before the round opens
      await page.getByRole('button', { name: 'Send it' }).click()
      await page.locator('#my-line').waitFor({ state: 'detached' })
    }
    await write(pages[seat]!, 'I still have my ex’s hoodie and I wear it every single Sunday, no regrets')
    for (const page of others) await write(page, `A lie by ${names[pages.indexOf(page)]}`)
    await Promise.all(pages.map((p) => p.locator('[data-phase=guessing]').waitFor()))
    expect(await pages[seat]!.locator('[data-answer]:enabled').count()).toBe(0)
    for (const page of others) {
      await page.getByText('Yours', { exact: true }).waitFor()
      expect(await page.locator('[data-answer]:enabled').count()).toBe(3)
    }
    if (n === 1) {
      await theatre.shot(pages[seat]!, 'seat-face')
      await theatre.shot(others[1]!, 'seat-guessing')
      await fits()
    }
    await others[0]!.locator('[data-answer]', { hasText: 'hoodie' }).click()
    await others[1]!.locator('[data-answer]', { hasText: 'A lie by' }).filter({ hasNotText: 'Yours' }).click()
    await Promise.all(pages.map((p) => p.locator('[data-phase=unmasking]').waitFor()))
    if (n === 1) {
      expect(await host.locator('[data-uncovered=truth]').count()).toBe(0)
      await host.locator('[data-uncovered=lie]').nth(1).waitFor()
      await theatre.shot(host, 'seat-unmasking')
      await Promise.all(pages.map((p) => p.locator('[data-uncovered=truth]').waitFor()))
      expect(await others[0]!.locator('[data-points]').getAttribute('data-points')).toBe('150')
      await theatre.shot(cy, 'seat-truth')
      await theatre.shot(host, 'seat-truth-host')
      await fits()
    }
    if (n < 6) {
      await reach(pages, code, 'leaderboard', n)
      if (n === 1) await theatre.shot(cy, 'seat-board')
    }
  }
  await skip(code)
  await Promise.all(pages.map((p) => p.locator('[data-ceremony="0"]').waitFor()))
  await host.locator('[data-ceremony="2"]').waitFor()
  await fits()
  await cy.waitForTimeout(500)
  await theatre.shot(cy, 'titles-ceremony')
  await theatre.shot(host, 'titles-ceremony-host')
  await Promise.all(pages.map((p) => p.locator('[data-phase=finished]').waitFor())) // it ends by itself
  expect(await host.locator('[data-title]').count()).toBe(3)
  await host.locator('[data-best-lies] li').nth(2).waitFor()
  await fits()
  await theatre.shot(cy, 'seat-results')
  await host.getByRole('button', { name: 'Share the titles' }).click()
  await host.locator('dialog img').waitFor()
  await host.getByRole('button', { name: 'Copy text' }).click()
  expect(await host.evaluate(() => navigator.clipboard.readText())).toMatch(/Tonight’s titles on Wrongionaire:[^]*Ana, [^]*Wolfeschlegelst, /)
  await theatre.shot(host, 'titles-share')
  expect(theatre.problems).toEqual([])
}, 120_000)
