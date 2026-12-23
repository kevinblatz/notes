/**
 * The patterns Q finds by itself (q/findings): read in the window's idle moments once trades are in, with
 * Q never opened; first among his patterns, with the trades of both sides behind them; kept as which one
 * and since when, in his notes file and in the Memory file he exports. The journal is made up, with one
 * thing planted in it: its shorts go far better than its longs.
 */
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import type { ElectronApplication, Page } from '@playwright/test'
import type { EntryData } from '@shared/trades/types'
import { expect, test } from './fixtures'
import { launch, removeDataDir } from './launch'
import { FRIDAY_MORNING, legOf, openCalendar, scoredTrade, seedJournal } from './trades-helpers'

const DAY = 86_400_000

/** Two trades a day on the 90 weekdays before that Thanksgiving: shorts win about 8 of 10, longs about 3. */
function madeTrades(): EntryData[] {
  let state = 7
  const draw = (): number => (state = (state * 48271) % 2147483647) / 2147483647
  const days: string[] = []
  for (let at = Date.UTC(2026, 10, 25); days.length < 90; at -= DAY) if (new Date(at).getUTCDay() % 6 !== 0) days.unshift(new Date(at).toISOString().slice(0, 10))
  return days.flatMap((day) =>
    [580, 640].map((entryMin): EntryData => {
      const direction = draw() < 0.5 ? 'long' : 'short'
      const won = draw() < (direction === 'short' ? 0.8 : 0.3)
      const cents = won ? 2000 + Math.round(500 * draw()) : -1000 - Math.round(300 * draw())
      return scoredTrade('', null, null, { day, entryMin, exitMin: entryMin + (won ? 14 : 5), instrument: 'MES', direction, contracts: 1, outcome: won ? 'win' : 'loss', legs: [legOf(null, cents)] })
    })
  )
}

const setNow = (app: ElectronApplication, at: number): Promise<void> => app.evaluate((_electron, ms) => (globalThis as unknown as { __tnTest: { setNow: (ms: number) => void } }).__tnTest.setNow(ms), at)
const settings = async (page: Page, section: string): Promise<void> => {
  await page.getByRole('button', { name: 'Q settings' }).click()
  await page.getByRole('navigation', { name: 'Settings sections' }).getByRole('button', { name: section }).click()
}

test('what beats luck is found while he is in Trades, comes first in his patterns, and is kept without a word of his', async () => {
  const { app, page, quit, dataDir } = await launch({ size: { width: 860, height: 940 } })
  await setNow(app, FRIDAY_MORNING)
  const made = madeTrades()
  await seedJournal(app, made)
  await openCalendar(page)

  // Nobody asked Q anything: it reads them in a quiet moment, and keeps which pattern and since when.
  const kept = (): Promise<string | null> => page.evaluate(() => localStorage.getItem('tn.q.found.1'))
  await expect.poll(kept, { timeout: 60_000 }).toContain('"side:long"')
  const ledger = JSON.parse((await kept())!) as { rows: Array<{ id: string; level: string; firstSeen: string }> }
  const row = ledger.rows.find((item) => item.id === 'side:long')!
  expect(row).toMatchObject({ level: 'holds', version: 1, lastTold: {} })
  expect(row.firstSeen < '2026-11-25').toBe(true)

  await page.getByTestId('tab-q').click()
  const root = page.getByTestId('q-root')
  await root.getByRole('button', { name: 'Stats', exact: true }).click()
  const patterns = page.getByRole('region', { name: 'Patterns in your trades' })
  const first = patterns.locator('.qi-finding').first()
  await expect(first.locator('strong')).toHaveText('Shorts work better.')
  const [shorts, longs] = (['short', 'long'] as const).map((side) => made.filter((trade) => trade.direction === side))
  await expect(first).toContainText(`Shorts · ${shorts!.length} trades`)
  await expect(first).toContainText(`Longs · ${longs!.length} trades`)
  await first.getByRole('button', { name: /^Shorts work better/ }).click()
  await expect(first.locator('.qi-finding-body p')).toHaveText(/^Seen since \w{3} \w{3} \d+, and the trades since say the same\.$/)
  // Its trades are one tap away. Nothing else on the page is called better.
  const its = first.getByRole('button', { name: `Shorts · ${shorts!.length} trades`, exact: true })
  await its.click()
  await expect(its).toHaveAttribute('aria-expanded', 'true')
  await patterns.getByRole('button', { name: /^Show \d+ more$/ }).click()
  expect((await patterns.innerText()).match(/\b(?:best|worst|so far|works? better)\b/gi)).toEqual(['work better'])
  await expect(page.getByText('How did each hour go?')).toBeVisible()
  await expect(page.getByText('By entry time in Chicago.', { exact: true })).toBeVisible()

  // The best-hour reminder is gone from Q's settings, and its Memory file takes what was found along.
  await page.locator('.q-logo').click()
  await settings(page, 'Reminders')
  await expect(page.getByRole('switch', { name: 'Enable reminders' })).toBeVisible()
  await expect(page.getByText(/by hour|best hour/i)).toHaveCount(0)
  await page.getByRole('navigation', { name: 'Settings sections' }).getByRole('button', { name: 'Memory' }).click()
  const file = join(dataDir, 'q-memory.json')
  await app.evaluate(({ session }, path) => {
    session.defaultSession.once('will-download', (_event, item) => item.setSavePath(path))
  }, file)
  await page.getByRole('button', { name: 'Export JSON' }).click()
  await expect.poll(() => existsSync(file) && (JSON.parse(readFileSync(file, 'utf8')) as { found?: { rows: unknown[] } }).found?.rows).toEqual(ledger.rows)

  // And it is in his notes file, so in every backup of it.
  await quit()
  const notes = new DatabaseSync(join(dataDir, 'library', 'notes.db'), { readOnly: true })
  const { json } = notes.prepare("SELECT value_json AS json FROM settings WHERE key = 'page.tn.q.found.1'").get() as { json: string }
  notes.close()
  expect(JSON.parse(JSON.parse(json) as string)).toMatchObject({ version: 1, rows: ledger.rows })
  removeDataDir(dataDir)
})
