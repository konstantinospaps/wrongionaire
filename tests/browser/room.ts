import type { Page } from 'playwright-core'
import { expect } from 'vitest'
import { db } from '../party/helpers'
import { DESKTOP, PHONE, type openTheatre } from './helpers'

type Theatre = Awaited<ReturnType<typeof openTheatre>>

/** A room with a host on a desktop and guests on phones, all in the lobby. */
export async function openRoomIn(theatre: Theatre, names: string[]): Promise<{ host: Page; guests: [Page, ...Page[]]; pages: Page[]; code: string }> {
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
export const skip = (code: string) => db.query(`update rooms set phase_ends_at = clock_timestamp() where code = $1`, [code])
/** Waits for a phase, hurrying the server's clock along instead of sitting it out. */
export async function reach(pages: Page[], code: string, phase: string, position: number) {
  const at = `[data-phase=${phase}][data-position="${position}"]`
  const pause = setTimeout(() => void skip(code), 300)
  await Promise.all(pages.map((p) => p.locator(at).waitFor()))
  clearTimeout(pause)
}
/** The game is over: past the titles, to the scores. */
export async function finish(pages: Page[]) {
  await Promise.all(pages.map(async (p) => {
    await p.locator('[data-ceremony]').waitFor()
    await p.getByRole('button', { name: 'Skip to the scores' }).click()
    await p.locator('[data-phase=finished]').waitFor()
  }))
}
