/**
 * The calendar is home, with two calendars in it (docs/Q.md "The calendar is home" and "Eval and
 * Funded"), in the desktop app: Q works the same whichever calendar is showing.
 *
 * With Funded showing he tells Q about a trade and leaves the market out. Q asks for it, last, with
 * the calendar above the question; his answer goes onto that Funded trade, never into a question to
 * Q. Its page lists the note he wrote around it. With Eval showing, View trade opens it in Funded.
 *
 * Behavior reads the two pages of a date as one: a Funded trade counts under the hours of sleep he
 * put in the Eval page's plan, with Eval showing.
 *
 * Every word and number here is made up.
 */
import type { ElectronApplication, Page } from '@playwright/test'
import { defaultJournalConfig } from '@shared/trades/defaults'
import { expect, test } from './fixtures'
import { clickEmptySpace, collectConsoleErrors, editorBody, focusView } from './helpers'
import { launch, removeDataDir } from './launch'
import { dayRecord, FRIDAY, openTrades, scoredTrade, seedJournal, storedLog, trades } from './trades-helpers'

const CHICAGO = 'America/Chicago'
/** Wednesday 16 December 2026 at a Chicago wall-clock time (CST, UTC-6). */
const wed = (hours: number, minutes: number): number => Date.UTC(2026, 11, 16, hours + 6, minutes)
/** Friday 27 November 2026 at a Chicago wall-clock time (CST, UTC-6). */
const fri = (hours: number, minutes: number): number => Date.UTC(2026, 10, 27, hours + 6, minutes)

/** Move the app's clock, and let the window hear of it before the next key is pressed. */
async function setNow(app: ElectronApplication, page: Page, ms: number): Promise<void> {
  await app.evaluate((_electron, at) => (globalThis as unknown as { __tnTest: { setNow: (ms: number) => void } }).__tnTest.setNow(at), ms)
  await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 60)))
}

const READ = 'Swept the London low, waiting for the reclaim.'

test('with Funded showing, Q asks only for the market and his answer goes onto that Funded trade, whose page lists his note around it', async () => {
  const { app, page, quit, dataDir } = await launch({ size: { width: 1100, height: 1000 }, env: { TZ: CHICAGO } })
  const errors = await collectConsoleErrors(page)
  try {
    await setNow(app, page, wed(9, 28))
    // A journal on Chicago's clock with the Funded calendar showing.
    const base = defaultJournalConfig(CHICAGO, wed(9, 28))
    await seedJournal(app, [], { profile: base.profile, windows: base.windows, ui: { ...base.ui, book: 'funded' } })
    // His note that morning, q on.
    await clickEmptySpace(page)
    await expect(focusView(page)).toBeVisible()
    const shared = focusView(page).getByRole('switch', { name: 'q', exact: true })
    await shared.click()
    await expect(shared).toHaveAttribute('aria-checked', 'true')
    await setNow(app, page, wed(9, 30))
    await editorBody(page).click()
    await page.keyboard.type(READ)
    await expect(editorBody(page).locator('p')).toHaveText([READ])

    // He tells Q about the trade and leaves the market out: Q's question is the last thing it says.
    await setNow(app, page, wed(9, 50))
    await page.getByTestId('tab-q').click()
    const input = page.getByTestId('q-root').getByRole('textbox', { name: 'Message Q' })
    await expect(input).toBeVisible()
    await input.fill('Log this trade. Long at 9:42 after the London sweep.')
    await input.press('Enter')
    const reply = page.locator('.q-line:not(.you) .q-bubble').last()
    await expect(reply).toHaveText(/In your Funded calendar\.\s*Which market was this\?$/)
    await expect.poll(async () => (await storedLog(app)).length).toBe(1)
    const said = (await storedLog(app))[0]!
    expect(said.data).toMatchObject({ instrument: null, direction: 'long', entryMin: 9 * 60 + 42, book: 'funded' })

    // His answer, as he would type it: onto the same trade.
    await input.fill('MES')
    await input.press('Enter')
    await expect(reply).toContainText('Added to the same trade in Trades.')
    await expect.poll(async () => (await storedLog(app)).map(({ id, data }) => [id, data.instrument, data.direction, data.book])).toEqual([[said.id, 'MES', 'long', 'funded']])

    // Eval showing in Trades; View trade in Q opens it in its own calendar, with his note around it.
    await openTrades(page)
    await page.getByTestId('book-switch').click()
    await expect(trades(page)).toHaveAttribute('data-book', 'eval')
    await page.getByTestId('tab-q').click()
    await page.locator('.q-line').last().getByRole('button', { name: 'View trade', exact: true }).click()
    const trade = page.getByTestId('entry-page')
    await expect(trade).toBeVisible()
    await expect(trades(page)).toHaveAttribute('data-book', 'funded')
    const rows = trade.getByTestId('notes-around').getByTestId('notes-around-row')
    await expect(rows.locator('.notes-around-words')).toHaveText([READ])
    await expect(rows.locator('.notes-around-place')).toHaveText(['before entry'])
    expect(errors).toEqual([])
  } finally {
    await quit()
    removeDataDir(dataDir)
  }
})

test('Behavior reads the Eval and the Funded page of a date as one: a Funded trade counts under the sleep his Eval plan gives', async () => {
  const { app, page, quit, dataDir } = await launch({ size: { width: 1100, height: 1000 } })
  const errors = await collectConsoleErrors(page)
  try {
    await setNow(app, page, fri(12, 0))
    await seedJournal(app, [
      dayRecord(FRIDAY, { dayNotes: { morning: 'Slept 5 hours. Wait for the London low sweep.', writeUps: [] } }),
      { ...dayRecord(FRIDAY, { dayNotes: { morning: 'One clean trade, then done.', writeUps: [] } }), book: 'funded' },
      { ...scoredTrade('Long MES off the sweep.', 120, 3_000, { instrument: 'MES', direction: 'long', entryMin: 10 * 60 + 42, exitMin: 10 * 60 + 50 }), book: 'funded' }
    ])
    await openTrades(page)
    // Behavior is about the trades of the calendar showing; the pages of the date are both read, whichever that is.
    await page.getByTestId('book-switch').click()
    await expect(trades(page)).toHaveAttribute('data-book', 'funded')
    await page.getByTestId('tab-q').click()
    await page.locator('.q-header').getByRole('button', { name: 'Lab', exact: true }).click()
    await page.getByTestId('q-lab').locator('button').filter({ has: page.getByText('Behavior', { exact: true }) }).first().click()
    const behavior = page.getByRole('region', { name: 'Trading behavior' })
    await expect(behavior.getByRole('heading', { name: 'Behavior', exact: true })).toBeVisible()
    await expect(behavior.getByTestId('behavior-book')).toHaveText('Funded')
    await behavior.getByRole('button', { name: 'Mindset', exact: true }).click()
    const sleep = behavior.locator('.qbh-panel').filter({ has: page.getByRole('heading', { name: 'Sleep and results' }) })
    await expect(sleep.locator('.qbh-group').first()).toContainText('Under 7 hours')
    await expect(sleep.locator('.qbh-group').first()).toContainText('1 · 1 day')
    expect(errors).toEqual([])
  } finally {
    await quit()
    removeDataDir(dataDir)
  }
})
