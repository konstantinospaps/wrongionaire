import { afterAll, beforeAll, expect, it } from 'vitest'
import bank from '../../src/data/daily.json'
import { DESKTOP, openTheatre, overflows } from './helpers'

let theatre: Awaited<ReturnType<typeof openTheatre>>
beforeAll(async () => { theatre = await openTheatre() }, 30_000)
afterAll(async () => {
  await theatre.close()
  expect(theatre.problems).toEqual([])
})

it.each([['small phone', { width: 320, height: 568 }], ['desktop', DESKTOP]])('plays today’s five on a %s, once a day', async (name, viewport) => {
  const page = await theatre.page(viewport)
  await page.clock.install({ time: new Date(2026, 11, 29, 20, 30) })
  await page.reload()
  await page.getByText('Today’s five: Famous TV shows').click()
  for (let n = 1; n <= 5; n++) {
    expect(await page.locator('[data-progress]').textContent()).toBe(`Question ${n} of 5`)
    const text = await page.locator('[data-question]').textContent()
    const source = bank.tv.find((b) => b.question === text)!
    const answer = source.answers[n === 2 ? 1 : 0]!
    await page.locator('[data-answer]').filter({ has: page.getByText(answer, { exact: true }) }).click()
    expect(await page.locator('[data-verdict]').textContent()).toBe(n === 2 ? 'Funny, but no' : 'True, and correct')
    expect(await overflows(page)).toBe(0)
    if (n === 2) await theatre.shot(page, `daily-question-${name}`)
    if (n === 3) { // a reload keeps the place
      await page.reload()
      await page.locator('[data-daily]').click()
      continue
    }
    await page.getByRole('button', { name: n < 5 ? 'Next question' : 'See my result' }).click()
  }
  expect(await page.locator('[data-score]').textContent()).toBe('4/5')
  await page.getByText('Tomorrow: Food and drink. The next five are out in 3 h').waitFor()
  await page.clock.runFor(1000)
  await theatre.shot(page, `daily-result-${name}`)
  expect(await overflows(page)).toBe(0)
  await page.getByRole('button', { name: 'Share result' }).click()
  await page.getByRole('button', { name: 'Copy text' }).click()
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain('🟨⬛🟨🟨🟨 4/5')
  await page.getByRole('button', { name: 'Close', exact: true }).click()
  await page.reload()
  await page.getByText('Done for today. See your result.').waitFor()
  await theatre.shot(page, `daily-landing-${name}`)
  expect(await overflows(page)).toBe(0)
  await page.locator('[data-daily]').click()
  expect(await page.locator('[data-score]').textContent()).toBe('4/5')
  await page.clock.setSystemTime(new Date(2026, 11, 30, 0, 0, 5))
  await page.clock.runFor(1000)
  await page.getByText('Today’s five: Food and drink').waitFor()
  await page.locator('[data-question]').waitFor()
}, 60_000)
