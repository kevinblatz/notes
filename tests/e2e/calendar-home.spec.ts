/**
 * The calendar is home and Q works in the background (docs/Q.md "The calendar is home").
 *
 * A trade his file brought, 9:42 to 9:58 Chicago time, and a note he wrote that morning with q on:
 * on the trade's page "Your notes around this trade" lists what he wrote from 30 minutes before the
 * entry to 30 minutes after the exit, each with its time and its place (before entry, in the trade,
 * after exit), and Open goes to it in the note. Words he changed long after say "written later".
 * The trade's page asks no check-in. Review with Q's draft holds his notes with their times, and
 * the answer counts them; Add context with Q's draft starts with them, and sent, they are the
 * trade's words, on the same trade. Switched off, the note leaves the trade's page at once;
 * switched on, it is back. The day's page is as it was.
 *
 * Behavior asks no daily check-in: it reads the day's page (hours slept in the plan before the
 * open), and a day check-in saved before is listed as it was, read only.
 *
 * Every word and number here is made up.
 */
import type { ElectronApplication, Locator, Page } from '@playwright/test'
import { expect, test } from './fixtures'
import { clickEmptySpace, collectConsoleErrors, editorBody, focusView } from './helpers'
import { launch, removeDataDir } from './launch'
import { dayRecord, FRIDAY, openTrades, scoredTrade, seedJournal, storedConfig, storedLog } from './trades-helpers'

/** Friday 27 November 2026 at a Chicago wall-clock time (CST, UTC-6). */
const ct = (hours: number, minutes: number): number => Date.UTC(2026, 10, 27, hours + 6, minutes)

/** Move the app's clock, and let the window hear of it before the next key is pressed. */
async function setNow(app: ElectronApplication, page: Page, ms: number): Promise<void> {
  await app.evaluate((_electron, at) => (globalThis as unknown as { __tnTest: { setNow: (ms: number) => void } }).__tnTest.setNow(at), ms)
  await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 60)))
}

const qSwitch = (page: Page): Locator => focusView(page).getByRole('switch', { name: 'q', exact: true })
/** The words of the line the caret is in. */
const caretLine = (page: Page): Promise<string | null> => page.evaluate(() => window.getSelection()?.anchorNode?.parentElement?.closest('p')?.textContent ?? null)
/** Until the editor has the caret the page shows (Ctrl+End moves the page's caret first). */
const caretTaken = (page: Page): Promise<void> =>
  expect
    .poll(() =>
      editorBody(page).evaluate((element) => {
        const { state, view } = (element as unknown as { editor: { state: { selection: { head: number } }; view: { posAtDOM: (node: Node, offset: number) => number } } }).editor
        const caret = window.getSelection()
        return !!caret?.focusNode && view.posAtDOM(caret.focusNode, caret.focusOffset) === state.selection.head
      })
    )
    .toBe(true)

/** Type one entry on its own new line at the end of the open note. */
async function writeLine(page: Page, words: string): Promise<void> {
  await editorBody(page).locator('p').last().click()
  await page.keyboard.press('Control+End')
  await caretTaken(page)
  await page.keyboard.press('Enter')
  await page.keyboard.type(words)
}

const BEFORE = 'Drew the range from the overnight high to the London low.'
const IN_TRADE = 'Long from the FVG, stop under the low.'
const AFTER = 'Out at the target, clean.'
const LATER = ' Should have held for the high.'
const LUNCH = 'Lunch soon, done for the day.'

test('a trade’s page lists his notes around the trade with their times, asks no check-in, and a note switched off leaves it at once', async () => {
  const { app, page, quit, dataDir } = await launch({ size: { width: 1100, height: 1000 } })
  const errors = await collectConsoleErrors(page)
  try {
    // The trade his file brought: in at 10:42 New York (9:42 CT), out at 10:58 (9:58 CT).
    await setNow(app, page, ct(9, 0))
    const [tradeId] = await seedJournal(app, [scoredTrade('Long MES off the FVG.', 150, 3_750, { instrument: 'MES', direction: 'long', entryMin: 10 * 60 + 42, exitMin: 10 * 60 + 58 })])

    // His note that morning, switched on, one line at a time by the app's clock.
    await setNow(app, page, ct(9, 20))
    await clickEmptySpace(page)
    await expect(focusView(page)).toBeVisible()
    await qSwitch(page).click()
    await expect(qSwitch(page)).toHaveAttribute('aria-checked', 'true')
    await editorBody(page).click()
    await page.keyboard.type(BEFORE)
    await setNow(app, page, ct(9, 44))
    await writeLine(page, IN_TRADE)
    await setNow(app, page, ct(10, 5))
    await writeLine(page, AFTER)
    await setNow(app, page, ct(11, 0))
    await writeLine(page, LUNCH)
    await expect(editorBody(page).locator('p')).toHaveText([BEFORE, IN_TRADE, AFTER, LUNCH])

    // The trade's page.
    await setNow(app, page, ct(12, 0))
    await openTrades(page)
    await page.locator(`[data-testid="log-row"][data-id="${tradeId}"]`).click()
    const trade = page.getByTestId('entry-page')
    await expect(trade.locator('.trade[data-entry]')).toHaveAttribute('data-entry', tradeId!)
    const around = trade.getByTestId('notes-around')
    await expect(around.getByRole('heading', { name: 'Your notes around this trade' })).toBeVisible()
    await expect(around.locator('.notes-around-span')).toHaveText('From 30 min before entry to 30 min after exit · Chicago time')
    const rows = around.getByTestId('notes-around-row')
    await expect(rows).toHaveCount(3)
    await expect(rows.locator('time')).toHaveText(['9:20 AM CT', '9:44 AM CT', '10:05 AM CT'])
    await expect(rows.locator('.notes-around-place')).toHaveText(['before entry', 'in the trade', 'after exit'])
    await expect(rows.locator('.notes-around-words')).toHaveText([BEFORE, IN_TRADE, AFTER])
    await expect(rows.getByRole('button', { name: 'Open', exact: true })).toHaveCount(3)
    await expect(around).not.toContainText(LUNCH)
    // Q asks nothing on the trade's page: no check-in, and none saved before to show.
    await expect(trade.getByText('Trade check-in', { exact: true })).toHaveCount(0)
    await expect(trade.getByRole('button', { name: 'Save check-in' })).toHaveCount(0)
    await expect(trade.getByRole('button', { name: /^Confidence \d of 5$/ })).toHaveCount(0)
    await expect(trade.getByTestId('earlier-checkin')).toHaveCount(0)

    // Review with Q: his notes are in the draft with their times; the answer, built here, counts them.
    await trade.getByRole('button', { name: 'Review with Q', exact: true }).click()
    const input = page.getByTestId('q-root').getByRole('textbox', { name: 'Message Q' })
    await expect(input).toHaveValue(/^Review my MES long on 2026-11-27 at 09:42 CT\./)
    await expect(input).toHaveValue(
      new RegExp(
        'Notes I wrote around this trade, Chicago time:\\n9:20 AM CT, before entry: ' + BEFORE.replace('.', '\\.') + '\\n9:44 AM CT, in the trade: ' + IN_TRADE.replace(/\./g, '\\.') + '\\n10:05 AM CT, after exit: ' + AFTER.replace('.', '\\.') + '$'
      )
    )
    await input.press('Enter')
    const answer = page.locator('.q-line:not(.you)').last()
    await expect(answer).toContainText('Your notes around this trade · 1 before entry, 1 in the trade, 1 after exit')
    expect(await storedLog(app)).toHaveLength(1)

    // Add context with Q: the draft for this trade starts with his notes; sent, they are its words, on the same trade.
    await page.getByTestId('tab-trades').click()
    await trade.getByRole('button', { name: 'Add context with Q', exact: true }).click()
    await expect(input).toHaveValue(/^Notes I wrote around this trade, Chicago time:\n9:20 AM CT, before entry: /)
    await expect(page.locator('.qc-label').first()).toContainText('MES')
    await input.press('Enter')
    await expect.poll(async () => (await storedLog(app)).map((entry) => [entry.id, entry.data.rawText.includes('9:44 AM CT, in the trade: ' + IN_TRADE), entry.data.entryMin])).toEqual([[tradeId, true, 10 * 60 + 42]])

    // Open, from the trade's page: the note, at that entry. Words added two hours later are marked so.
    await page.getByTestId('tab-trades').click()
    await expect(trade).toBeVisible()
    await rows.nth(2).getByRole('button', { name: 'Open', exact: true }).click()
    await expect(focusView(page)).toBeVisible()
    await expect.poll(() => caretLine(page)).toBe(AFTER)
    await setNow(app, page, ct(12, 14))
    await page.keyboard.type(LATER)
    await page.getByTestId('tab-trades').click()
    await expect(rows.nth(2).locator('.notes-around-words')).toHaveText(AFTER + LATER)
    await expect(rows.nth(2).locator('.notes-around-later')).toHaveText('written later, 12:14 PM CT')

    // Switched off, the note leaves the trade's page at once; switched on again, it is back.
    await page.getByTestId('tab-notes').click()
    await page.locator('.board > .note').filter({ hasText: BEFORE }).first().click()
    await expect(focusView(page)).toBeVisible()
    await qSwitch(page).click()
    await expect(qSwitch(page)).toHaveAttribute('aria-checked', 'false')
    await page.getByTestId('tab-trades').click()
    await expect(trade).toBeVisible()
    await expect(trade.getByTestId('notes-around')).toHaveCount(0)
    await page.getByTestId('tab-notes').click()
    await page.locator('.board > .note').filter({ hasText: BEFORE }).first().click()
    await qSwitch(page).click()
    await expect(qSwitch(page)).toHaveAttribute('aria-checked', 'true')
    await page.getByTestId('tab-trades').click()
    await expect(trade.getByTestId('notes-around-row')).toHaveCount(3)

    // His setting, in Journal setup → Times: no minutes after the exit. The line after the exit leaves the trade's page.
    await trade.getByTestId('page-back').click()
    await expect(trade).toHaveCount(0)
    await page.getByTestId('gear').click()
    await page.getByRole('menuitem', { name: 'Journal setup' }).click()
    await expect(page.getByTestId('journal-setup')).toBeVisible()
    await page.getByTestId('setup-tab-times').click()
    await expect(page.getByTestId('setup-notes-before')).toHaveAccessibleName('Notes before the entry: 30 min')
    await expect(page.getByTestId('setup-notes-after')).toHaveAccessibleName('Notes after the exit: 30 min')
    // What the setting decides, and what it does not: Similar setups reads his reads whatever it is.
    await expect(page.getByTestId('setup-notes-around').locator('.setup-help')).toHaveText(
      'What you write in your notes from this long before a trade’s entry to this long after its exit shows on the trade’s page and goes into Q’s review drafts. Similar setups has a stretch of its own, whatever you set here: your market reads from the last session’s close (4 PM CT) up to the entry. Only notes with the q switch on.'
    )
    await page.getByTestId('setup-notes-after').click()
    await page.getByRole('menuitemcheckbox', { name: 'None' }).click()
    await expect(page.getByTestId('setup-notes-after')).toHaveAccessibleName('Notes after the exit: None')
    await expect.poll(async () => (await storedConfig(app)).profile.notesAround).toEqual({ beforeMin: 30, afterMin: 0 })
    await page.keyboard.press('Escape')
    await expect(page.getByTestId('journal-setup')).toHaveCount(0)
    await page.locator(`[data-testid="log-row"][data-id="${tradeId}"]`).click()
    await expect(around.locator('.notes-around-span')).toHaveText('From 30 min before entry to the exit · Chicago time')
    await expect(rows.locator('.notes-around-place')).toHaveText(['before entry', 'in the trade'])

    // The day's page is as it was: its trade card, and no notes or check-in of Q's on it.
    await trade.getByTestId('page-back').click()
    await expect(trade).toHaveCount(0)
    await page.locator('[data-testid="log-day-page"]').first().click()
    const day = page.getByTestId('day-page')
    await expect(day.locator('[data-testid="day-card"]')).toHaveCount(1)
    await expect(day.locator('.dp').first()).toHaveAttribute('data-day', FRIDAY)
    await expect(day.getByTestId('notes-around')).toHaveCount(0)
    await expect(day.getByText(/check-in/i)).toHaveCount(0)
    expect(errors).toEqual([])
  } finally {
    await quit()
    removeDataDir(dataDir)
  }
})

test('Behavior asks no daily check-in: it reads the day’s page, and a day check-in saved before stays, read only', async () => {
  const { app, page, quit, dataDir } = await launch({ size: { width: 1100, height: 1000 } })
  const errors = await collectConsoleErrors(page)
  try {
    await setNow(app, page, ct(12, 0))
    await seedJournal(app, [
      dayRecord(FRIDAY, { dayNotes: { morning: 'Slept 5 hours, feeling tired. Plan: wait for the London low sweep.', writeUps: [] } }),
      scoredTrade('Long MES off the sweep.', 120, 3_000, { instrument: 'MES', direction: 'long', entryMin: 10 * 60 + 42, exitMin: 10 * 60 + 50 })
    ])
    // A day check-in he saved in Q before it stopped asking.
    await page.evaluate(() => localStorage.setItem('tn.q.behavior.1', JSON.stringify({ version: 1, days: { 'America/Chicago|2026-11-20': { sleep: 8, feeling: 'Calm', at: Date.now() } }, trades: {} })))
    await openTrades(page)
    await page.getByTestId('tab-q').click()
    await page.locator('.q-header').getByRole('button', { name: 'Lab', exact: true }).click()
    const lab = page.getByTestId('q-lab')
    await lab.locator('button').filter({ has: page.getByText('Behavior', { exact: true }) }).first().click()
    const behavior = page.getByRole('region', { name: 'Trading behavior' })
    await expect(behavior.getByRole('heading', { name: 'Behavior', exact: true })).toBeVisible()
    await expect(behavior).toContainText('It asks you for nothing.')
    await expect(behavior.getByRole('button', { name: /Daily check-in|Day saved/ })).toHaveCount(0)
    await behavior.getByRole('button', { name: 'Earlier check-ins' }).click()
    const earlier = behavior.getByTestId('earlier-checkins')
    await expect(earlier.locator('li')).toHaveText(['2026-11-20 8h sleep · Calm'])
    await expect(earlier.getByRole('button', { name: 'Export' })).toBeVisible()
    await expect(earlier.locator('input:not([type="file"]), select, textarea')).toHaveCount(0)
    // Hours slept, from the plan before the open on the day's page.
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
