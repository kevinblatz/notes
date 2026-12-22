/**
 * When Q speaks up by itself. With "Enable reminders" off it never does, whatever happens in his
 * day; with it on each thing is said once, a file in Downloads never is (Trades has its own quiet
 * line for that), and on a day the market is closed nothing comes. All of it is made up.
 */
import { mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { ElectronApplication, Page } from '@playwright/test'
import { expect, test } from './fixtures'
import { DECISION_AT, standIns, type StandIn } from './bias-data'
import { launch, removeDataDir } from './launch'
import { scoredTrade, seedJournal } from './trades-helpers'

interface Handles {
  __tnTest: { setNow: (ms: number) => void; testHooks: { biasResponses: Record<string, StandIn> | null } }
}
const MINUTE = 60_000
/** Wednesday Dec 9 2026, ten minutes before the made-up rate decision. */
const BEFORE = DECISION_AT - 10 * MINUTE
const TODAY = '2026-12-09'

async function setNow(app: ElectronApplication, now: number): Promise<void> {
  await app.evaluate(
    (_electron, input) => {
      const { testHooks, setNow } = (globalThis as unknown as Handles).__tnTest
      testHooks.biasResponses = input.responses
      setNow(input.now)
    },
    { responses: standIns(), now }
  )
}
/** Every pop-up from here on, by its words. */
async function popUps(page: Page): Promise<() => Promise<string[]>> {
  await page.evaluate(() => {
    const seen: string[] = ((window as unknown as { __said: string[] }).__said = [])
    new MutationObserver((changes) => {
      for (const { addedNodes } of changes)
        for (const node of addedNodes) {
          const toast = node instanceof Element ? (node.matches('.toast') ? node : node.querySelector('.toast')) : null
          if (toast) seen.push(toast.textContent ?? '')
        }
    }).observe(document.body, { childList: true, subtree: true })
  })
  return () => page.evaluate(() => (window as unknown as { __said: string[] }).__said.splice(0))
}

test('with reminders off nothing of Q speaks; on, each thing is said once, and never a file in Downloads or anything on Christmas', async () => {
  const downloads = mkdtempSync(join(tmpdir(), 'tn-e2e-dl-'))
  const file = join(downloads, 'orders_history_made_up.csv')
  writeFileSync(file, 'Account,Symbol,Side,Quantity\r\nSample-1,MESZ6,Buy,1\r\n')
  utimesSync(file, BEFORE / 1000 - 60, BEFORE / 1000 - 60)
  const { app, page, quit, dataDir } = await launch({ size: { width: 860, height: 940 }, env: { TRADING_NOTES_DOWNLOADS_DIR: downloads } })
  await seedJournal(
    app,
    [580, 615].map((entryMin) => scoredTrade('made up', -1, -5000, { day: TODAY, entryMin, exitMin: entryMin + 10, loggedAt: BEFORE - 60 * MINUTE }))
  )
  // The day before, when nothing is due: he asks Q something, and switches its reminders off.
  await setNow(app, BEFORE - 24 * 60 * MINUTE)
  const said = await popUps(page)
  await page.getByTestId('tab-q').click()
  const box = page.getByRole('textbox', { name: 'Message Q' })
  await box.fill('what are my rules?')
  await box.press('Enter')
  await expect(page.locator('.q-line')).toHaveCount(2)
  const toReminders = async (): Promise<void> => {
    await page.getByRole('button', { name: 'Q settings' }).click()
    await page.getByRole('navigation', { name: 'Settings sections' }).getByRole('button', { name: 'Reminders' }).click()
  }
  await toReminders()
  const all = page.getByRole('switch', { name: 'Enable reminders' })
  await expect(all).toBeChecked()
  await all.click()
  await expect(all).not.toBeChecked()

  // Off. A file in Downloads, two losses in a row, a release ten minutes away, and his review time.
  const look = async (now: number): Promise<void> => {
    await setNow(app, now)
    // (News fetches the releases; Q takes them from there.)
    await page.getByTestId('tab-news').click()
    await expect(page.getByText('Federal Funds Rate').first()).toBeVisible()
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
    await page.waitForTimeout(2_500)
    await page.getByTestId('tab-q').click()
  }
  const REVIEW = Date.parse(TODAY + 'T16:05:20-06:00')
  await look(BEFORE)
  await look(REVIEW)
  expect(await said()).toEqual([])

  // On, in the same day: the test would have heard them.
  await setNow(app, BEFORE)
  await toReminders()
  await all.click()
  await expect.poll(async () => (await page.evaluate(() => (window as unknown as { __said: string[] }).__said)).length).toBe(2)
  expect((await said()).sort()).toEqual([expect.stringContaining('Federal Funds Rate in 10 min.'), expect.stringContaining('The last 2 recorded trades today were losses.')])

  // On Q's clean page the next release stands above the box, and does not come over it as well.
  await page.getByRole('button', { name: 'Back to Q' }).click()
  await expect(page.locator('.q-line')).toHaveCount(0)
  await setNow(app, DECISION_AT + 20 * MINUTE)
  await expect(page.locator('.q-note')).toContainText('FOMC Press Conference in 10 min.', { timeout: 40_000 })
  expect(await said()).toEqual([])
  await toReminders()

  /** Any change to a reminder makes Q look at once instead of at its next turn. */
  const again = async (now: number): Promise<string[]> => {
    await setNow(app, now)
    const spoken = page.getByRole('switch', { name: 'Read reminders aloud' })
    await spoken.click()
    await spoken.click()
    await page.waitForTimeout(1_500)
    return said()
  }
  expect(await again(REVIEW)).toEqual([expect.stringContaining('go through the day in Trades.')])
  expect(await again(REVIEW + 20_000)).toEqual([])

  // Christmas Eve is a trading day, and the week's last; on Christmas nothing comes.
  expect(await again(Date.parse('2026-12-25T16:05:20-06:00'))).toEqual([])
  expect(await again(Date.parse('2026-12-24T16:05:20-06:00'))).toEqual([expect.stringContaining('Weekly review.')])
  await quit()
  removeDataDir(dataDir)
  rmSync(downloads, { recursive: true, force: true })
})
