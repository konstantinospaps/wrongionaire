import { afterAll, beforeAll, expect, it } from 'vitest'
import type { Page } from 'playwright-core'
import { openTheatre, overflows } from './helpers'
import { openRoomIn, reach, skip } from './room'

let theatre: Awaited<ReturnType<typeof openTheatre>>
beforeAll(async () => { theatre = await openTheatre() }, 30_000)
afterAll(() => theatre.close())

it('puts a guest on trial, convicts them, and shares the criminal records', async () => {
  const { host, guests, pages, code } = await openRoomIn(theatre, ['Ana', 'Bo', 'Wolfeschlegelst'])
  const [bo, cy] = guests as [Page, Page]
  await host.getByRole('button', { name: '18+' }).click()
  await cy.getByText('Adults only, 18+').waitFor()
  await host.locator('[data-mode=adult]').waitFor()
  await cy.setViewportSize({ width: 320, height: 640 })
  await theatre.shot(host, 'trial-lobby')
  for (const page of guests) await page.getByRole('button', { name: 'I’m ready' }).click()
  await host.locator('[data-ready=true]').nth(2).waitFor()
  await host.getByRole('button', { name: 'Start the show' }).click()

  const voteFor = async (n: number, name: string) => {
    await reach(pages, code, 'question', n)
    await Promise.all(pages.map((p) => p.locator('[data-answer]').filter({ has: p.getByText(name, { exact: true }) }).click()))
    await Promise.all(pages.map((p) => p.locator(`[data-phase=reveal][data-position="${n}"]`).waitFor({ timeout: 5000 })))
  }
  const fits = async () => { for (const page of pages) expect(await overflows(page)).toBe(0) }

  await voteFor(1, 'Bo')
  await reach(pages, code, 'leaderboard', 1)
  await voteFor(2, 'Wolfeschlegelst')
  await reach(pages, code, 'trial', 2)
  await host.getByText('Wolfeschlegelst, defend yourself.').waitFor()
  await theatre.shot(cy, 'trial-accusation')
  await fits()
  await bo.getByRole('button', { name: 'Objection!' }).click({ timeout: 5000 })
  await cy.getByText('Bo objects! 1 objection so far.').waitFor()
  expect(Number(await cy.locator('[data-timer]').getAttribute('data-timer'))).toBeGreaterThan(24)
  expect(await cy.getByRole('button', { name: 'Objection!' }).count()).toBe(0)
  await theatre.shot(cy, 'trial-speech')
  await theatre.shot(bo, 'trial-buzzer')
  await theatre.shot(host, 'trial-buzzer-host')
  await fits()
  await cy.getByRole('button', { name: 'I rest my case' }).click()
  await Promise.all(pages.map((p) => p.locator('[data-phase=jury]').waitFor()))
  await bo.getByRole('button', { name: 'Guilty' }).click()
  await bo.getByText('Now look neutral').waitFor()
  await theatre.shot(host, 'trial-jury-host')
  await theatre.shot(bo, 'trial-jury')
  await fits()
  await host.getByRole('button', { name: 'Guilty' }).click()
  await Promise.all(pages.map((p) => p.locator('[data-outcome=guilty]').waitFor()))
  await host.getByText('2 guilty, 0 forgiven').waitFor()
  await theatre.shot(cy, 'trial-verdict')
  await fits()
  await reach(pages, code, 'leaderboard', 2)
  await bo.locator('[data-player=Wolfeschlegelst] [data-badge]').waitFor()
  await theatre.shot(cy, 'trial-badge')
  await fits()

  await voteFor(3, 'Ana')
  await reach(pages, code, 'leaderboard', 3)
  await reach(pages, code, 'question', 4)
  await bo.getByText('Already convicted tonight').waitFor()
  await theatre.shot(bo, 'trial-convicted')
  await bo.reload() // straight back into the game, with its trials
  await voteFor(4, 'Ana')
  await reach(pages, code, 'leaderboard', 4)
  await voteFor(5, 'Bo')
  await reach(pages, code, 'trial', 5)
  await bo.getByRole('button', { name: 'I plead guilty' }).click({ timeout: 5000 })
  await Promise.all(pages.map((p) => p.locator('[data-outcome=pleaded]').waitFor()))
  await theatre.shot(bo, 'trial-pleaded')
  for (let n = 6; n <= 10; n++) {
    await reach(pages, code, 'leaderboard', n - 1)
    await reach(pages, code, 'question', n)
    await Promise.all(pages.map((p, i) => p.locator('[data-answer]').nth(i).click()))
    await Promise.all(pages.map((p) => p.locator(`[data-phase=reveal][data-position="${n}"]`).waitFor({ timeout: 5000 })))
  }
  await skip(code)
  await Promise.all(pages.map((p) => p.locator('[data-phase=finished]').waitFor()))
  expect(await host.locator('[data-record=Wolfeschlegelst]').getAttribute('data-charges')).toBe('1')
  expect(await host.locator('[data-record=Bo]').getAttribute('data-charges')).toBe('2')
  await fits()
  await theatre.shot(cy, 'trial-records')
  await theatre.shot(host, 'trial-records-host')
  await host.getByRole('button', { name: 'Share the records' }).click()
  await host.locator('dialog img').waitFor()
  await host.getByRole('button', { name: 'Copy text' }).click()
  expect(await host.evaluate(() => navigator.clipboard.readText())).toMatch(/criminal records[^]*Bo: 2 charges\. Would /)
  await theatre.shot(host, 'trial-share')
  expect(theatre.problems).toEqual([])
}, 110_000)
