import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { chromium, type Browser, type Page } from 'playwright-core'
import { preview, type PreviewServer } from 'vite'
import type { Question } from '../../src/game/types'

// Set CHROME to a Chrome or Chromium program if it is somewhere unusual.
const CHROME = [process.env.CHROME, '/opt/pw-browsers/chromium', '/usr/bin/google-chrome', '/usr/bin/chromium',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find((path) => path && existsSync(path))

export const bank: Question[] = readdirSync('src/data/questions').flatMap((f) => JSON.parse(readFileSync(`src/data/questions/${f}`, 'utf8')))
export const PHONE = { width: 390, height: 844 }
export const DESKTOP = { width: 1280, height: 800 }

/** Serves the built app and opens a browser on it. "npm run test:browser" builds it. */
export async function openTheatre() {
  const server: PreviewServer = await preview({ mode: 'e2e', build: { outDir: 'dist-test' }, preview: { port: 0 }, logLevel: 'error' })
  const browser: Browser = await chromium.launch({ executablePath: CHROME })
  const url = server.resolvedUrls!.local[0]!
  const problems: string[] = []
  return {
    url,
    problems,
    async page(viewport: { width: number; height: number }, path = ''): Promise<Page> {
      const context = await browser.newContext({ viewport, permissions: ['clipboard-read', 'clipboard-write'] })
      const page = await context.newPage()
      page.on('pageerror', (e) => problems.push(e.message))
      page.on('console', (m) => m.type() === 'error' && problems.push(m.text()))
      await page.goto(url + path)
      return page
    },
    /** Saves a picture when SHOTS names a folder. */
    async shot(page: Page, name: string) {
      if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png`, fullPage: true })
    },
    async close() {
      await browser.close()
      await server.close()
    },
  }
}

export const overflows = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
