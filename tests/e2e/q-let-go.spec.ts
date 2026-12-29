/**
 * What he keeps letting go, said by Q itself: one line under the week in the calendar, "What you let go" on Trade
 * insights with each setup and the way to it, and once a day at most a reminder in the morning, with a switch of its
 * own. The journal is made up: its trades, words, times and points stand for nobody's.
 */
import type { ElectronApplication, Locator, Page } from '@playwright/test'
import type { EntryData } from '@shared/trades/types'
import { expect, test } from './fixtures'
import { clickEmptySpace, editorBody, focusView } from './helpers'
import { launch, removeDataDir } from './launch'
import { openCalendar, scoredTrade, seedJournal, trades, wordsEntry } from './trades-helpers'

const setNow = (app: ElectronApplication, clock: string): Promise<void> =>
  app.evaluate((_electron, ms) => (globalThis as unknown as { __tnTest: { setNow: (ms: number) => void } }).__tnTest.setNow(ms), Date.parse(`${clock}:00-06:00`))

/** His computer's clock. The journal is on New York's, as one that was never moved: what he types is Chicago's all the same (q/clock.ts). */
const HIS = { TZ: 'America/Chicago' }
const tag = (id: string, tf: EntryData['confluences'][number]['tf'] = null): EntryData['confluences'][number] => ({ id, tf })
const missed = (day: string, rawText: string, confluences: EntryData['confluences'], entryMin: number | null, patch: Partial<EntryData> = {}): EntryData =>
  wordsEntry(rawText, { missed: true, day, confluences, entryMin, direction: 'long', instrument: 'MES', loggedAt: Date.parse(`${day}T12:00:00-06:00`), ...patch })
const SWEEP = [tag('sweep'), tag('session-hl')]
/** Five sweeps of the London low and three 5m gaps in 30 days, three of the sweeps and one gap in the week of Wednesday Dec 16; and one sweep in October. */
const MADE = [
  missed('2026-10-08', 'Sweep of the London low in the fall, let it go.', SWEEP, 545),
  missed('2026-12-02', 'Swept the London low and I was scared to click. Ran 50 points.', SWEEP, 540),
  missed('2026-12-08', 'London low sweep again, hesitated.', SWEEP, 552),
  missed('2026-12-09', 'Left the 5m gap alone.', [tag('fvg', '5m')], null),
  missed('2026-12-10', 'Another 5m gap, short, not sure of it.', [tag('fvg', '5m')], 610, { direction: 'short' }),
  missed('2026-12-14', 'London low sweep, was away from the desk. Ran 25 points.', SWEEP, 535),
  missed('2026-12-15', 'London low got swept, froze. Ran 40 points.', SWEEP, 548),
  missed('2026-12-15', 'The 5m gap held without me.', [tag('fvg', '5m')], 620),
  missed('2026-12-16', 'Sweep of the London low before the open.', SWEEP, 420)
]

const qSwitch = (page: Page): Locator => focusView(page).getByRole('switch', { name: 'q', exact: true })
const letGo = (page: Page): Locator => page.getByTestId('q-let-go')
const toast = (page: Page): Locator => page.locator('.toast').filter({ hasText: 'You let go' })

test('the line under his week opens what he let go; the reminder says it once, on a trading morning, and has a switch', async () => {
  const { app, page, quit, dataDir } = await launch({ size: { width: 860, height: 940 }, env: HIS })
  await setNow(app, '2026-12-16T05:30')
  await seedJournal(app, [...MADE, scoredTrade('made up', 1, 5000, { day: '2026-12-15', entryMin: 580, exitMin: 590 })])
  await openCalendar(page, { newJournalClock: 'America/Chicago' })

  const line = page.getByTestId('calendar-week-said')
  await expect(line).toHaveText('You let go 4 setups this week, 3 of them London low sweeps.')
  // It stands under this week and no other; another month has none.
  expect(await line.evaluate((element) => element.closest('.month-said')!.previousElementSibling!.querySelector('[data-day="2026-12-16"]') !== null)).toBe(true)
  await page.getByTestId('calendar-previous').click()
  await expect(line).toHaveCount(0)
  await page.getByTestId('calendar-next').click()
  // With the keyboard it is a button of its own: the day under the grid's caret stays shut.
  await line.focus()
  await page.keyboard.press('Enter')

  // Trade insights, at the section itself.
  await expect(letGo(page)).toBeInViewport()
  await expect(letGo(page).locator('.qi-metrics strong')).toHaveText(['8', '7 and 1', '3 of 8'])
  const setups = letGo(page).getByRole('group', { name: 'Setup', exact: true }).locator('button.qi-letgo-row')
  await expect(setups).toHaveText([/^London low sweepran 50, 40 and 25 pts5$/, /^5m FVG3$/])
  await expect(letGo(page).getByRole('group', { name: 'Why', exact: true }).locator('button.qi-letgo-row').first()).toContainText('Hesitated')
  await expect(letGo(page).getByRole('group', { name: 'Time', exact: true })).toContainText('9 to 10')
  // Never dollars and never a rate.
  expect(await letGo(page).innerText()).not.toMatch(/[$%]/)
  await letGo(page).getByRole('button', { name: 'All', exact: true }).click()
  await expect(letGo(page).locator('.qi-metrics strong').first()).toHaveText('9')
  await letGo(page).getByRole('button', { name: 'Last 30 days' }).click()
  // The list: newest first, and a click opens it in his journal.
  const each = letGo(page).locator(':scope > .qi-trades .qi-trade')
  await expect(each.first()).toContainText('Wed Dec 16 · Long · 7:00 AM')
  await each.nth(1).click()
  await expect(trades(page)).toBeVisible()
  await expect(trades(page).locator('textarea, [contenteditable]').filter({ hasText: '5m gap held' }).or(trades(page).getByText('The 5m gap held without me.')).first()).toBeVisible()

  // The reminder. Before six nothing; any change to a reminder makes Q look at once instead of at its next turn.
  await page.getByTestId('tab-q').click()
  const toReminders = async (): Promise<void> => {
    await page.getByRole('button', { name: 'Q settings' }).click()
    await page.getByRole('navigation', { name: 'Settings sections' }).getByRole('button', { name: 'Reminders' }).click()
  }
  await toReminders()
  const spoken = page.getByRole('switch', { name: 'Read reminders aloud' })
  const again = async (clock: string): Promise<void> => {
    await setNow(app, clock)
    await spoken.click()
    await spoken.click()
  }
  await again('2026-12-16T05:50')
  await page.waitForTimeout(1500)
  await expect(toast(page)).toHaveCount(0)
  await again('2026-12-16T07:30')
  await expect(toast(page)).toHaveCount(1)
  await expect(toast(page)).toContainText('You let go 5 London low sweeps in the last 30 days. By your own words 3 of them ran 50, 40 and 25 points. Keep your eye open.')
  await toast(page).getByRole('button', { name: 'Show them' }).click()
  await expect(letGo(page)).toBeInViewport()
  await expect(toast(page)).toHaveCount(0, { timeout: 20_000 })

  // Once a day. Switched off it says nothing the next morning either; on again, the other one he repeats.
  await toReminders()
  await again('2026-12-16T08:30')
  await page.waitForTimeout(1500)
  await expect(toast(page)).toHaveCount(0)
  const own = page.getByRole('switch', { name: 'Tell me what I keep missing' })
  await expect(own).toBeChecked()
  await own.click()
  await expect(own).not.toBeChecked()
  await again('2026-12-17T07:30')
  await page.waitForTimeout(1500)
  await expect(toast(page)).toHaveCount(0)
  await own.click()
  await again('2026-12-17T07:31')
  await expect(toast(page)).toContainText('You let go 3 5m FVGs in the last 30 days. Keep your eye open.')
  await quit()
  removeDataDir(dataDir)
})

test('the line under a new note is there within seconds, in a window that hands out no idle moment and with weeks of notes to read first', async () => {
  const { app, page, quit, dataDir } = await launch({ size: { width: 860, height: 940 }, env: HIS })
  await setNow(app, '2026-12-16T10:30')
  await app.evaluate((_electron, last) => {
    const { library } = (globalThis as unknown as { __tnTest: { library: { db: unknown } } }).__tnTest
    const said = ['missed the long at 9:41 off the london low sweep, hesitated. it went 18 points', 'took the short at 10:05 off the 5m fvg, out for 12 points', 'waited for the open. chop until ten, nothing for me']
    for (let i = 0; i < 40; i++) {
      const at = last - i * 86_400_000
      ;(library.db as { createNote: (input: unknown, extra: Record<string, unknown>) => unknown }).createNote(
        { id: `note-weeks-${String(i).padStart(6, '0')}`, title: `Session log ${i + 1}`, content: { type: 'doc', content: [0, 1].map((k) => ({ type: 'paragraph', attrs: { writtenAt: at + k * 600_000 }, content: [{ type: 'text', text: said[(i + k) % 3] }] })) }, tags: [], placement: { kind: 'row', index: 0 } },
        { q: { on: true, at } }
      )
    }
  }, Date.parse('2026-12-15T09:40:00-06:00'))
  await page.reload()
  await page.waitForSelector('.app[data-ready="true"]')
  // In one start of ten Chromium hands out none while nothing is drawn: only what has a time limit gets on.
  await page.evaluate(() => {
    window.requestIdleCallback = (callback, options) => (options?.timeout ? window.setTimeout(() => callback({ didTimeout: true, timeRemaining: () => 0 }), options.timeout) : 0)
    window.cancelIdleCallback = (id) => window.clearTimeout(id)
  })
  await clickEmptySpace(page)
  await expect(focusView(page)).toBeVisible()
  if ((await qSwitch(page).getAttribute('aria-checked')) !== 'true') await qSwitch(page).click()
  await editorBody(page).click()
  await page.keyboard.type('Missed a long at 9:12, sweep of the London low, ran 30 points.')
  await expect(focusView(page).getByTestId('q-told-here')).toContainText('q counted 1 missed long here, 9:12 AM', { timeout: 15_000 })
  await quit()
  removeDataDir(dataDir)
})

test('the open note says what q counted in it, and takes one back that is none', async () => {
  const { app, page, quit, dataDir } = await launch({ size: { width: 860, height: 940 }, env: HIS })
  await setNow(app, '2026-12-16T10:30')
  await seedJournal(app, MADE)
  await clickEmptySpace(page)
  await expect(focusView(page)).toBeVisible()
  if ((await qSwitch(page).getAttribute('aria-checked')) !== 'true') await qSwitch(page).click()
  await editorBody(page).click()
  await page.keyboard.type('Missed a long at 9:12, sweep of the London low, ran 30 points.')

  const line = focusView(page).getByTestId('q-told-here')
  await expect(line).toContainText('q counted 1 missed long here, 9:12 AM · 6th London low sweep you let go in 30 days')
  await line.getByRole('button', { name: 'Show what q counted' }).click()
  await expect(line.locator('li')).toHaveCount(1)
  await expect(line.locator('li')).toContainText('Missed long, 9:12 AM')
  await expect(line.locator('li')).toContainText('London low sweep')
  await line.getByRole('button', { name: /^Not a missed trade/ }).click()
  await expect(line).toContainText('q counts no missed trade here')
  // Out of every count at once, and back.
  await page.getByTestId('tab-trades').click()
  await expect(page.getByTestId('calendar-week-said')).toHaveText('You let go 4 setups this week, 3 of them London low sweeps.')
  await page.getByTestId('tab-notes').click()
  if ((await line.getByRole('button', { name: /^Count it again/ }).count()) === 0) await line.getByRole('button', { name: 'Show what q counted' }).click()
  await line.getByRole('button', { name: /^Count it again/ }).click()
  await expect(line).toContainText('q counted 1 missed long here')
  await page.getByTestId('tab-trades').click()
  await expect(page.getByTestId('calendar-week-said')).toHaveText('You let go 5 setups this week, 4 of them London low sweeps.')
  // Its q off: the line is gone, and so is the count.
  await page.getByTestId('tab-notes').click()
  await qSwitch(page).click()
  await expect(line).toHaveCount(0)
  await quit()
  removeDataDir(dataDir)
})

test('as many as he says: one row in the note, one line under "What you let go", and one button for them all', async () => {
  const { app, page, quit, dataDir } = await launch({ size: { width: 860, height: 940 }, env: HIS })
  await setNow(app, '2026-12-16T10:30')
  await openCalendar(page, { newJournalClock: 'America/Chicago' })
  await page.getByTestId('tab-notes').click()
  await clickEmptySpace(page)
  await expect(focusView(page)).toBeVisible()
  if ((await qSwitch(page).getAttribute('aria-checked')) !== 'true') await qSwitch(page).click()
  await editorBody(page).click()
  await page.keyboard.type('missed two longs today. froze on both')
  await page.keyboard.press('Enter')
  await page.keyboard.type('nice short at 9:55, too scared')

  // Each with its own words: what he says of both longs is nothing the short is told by.
  const line = focusView(page).getByTestId('q-told-here')
  await expect(line).toContainText('q counted 3 setups you let go here')
  await line.getByRole('button', { name: 'Show what q counted' }).click()
  await expect(line.locator('li')).toHaveText([/^2 missed longs.*missed two longs today\. froze on both/, /^Missed short, 9:55 AM.*nice short at 9:55, too scared/])
  await expect(line.locator('li').last()).not.toContainText('froze')

  const week = page.getByTestId('calendar-week-said')
  await page.getByTestId('tab-trades').click()
  await expect(week).toHaveText('You let go 3 setups this week.')
  await week.click()
  await expect(letGo(page).locator('.qi-metrics strong')).toHaveText(['3', '2 and 1', '0 of 3'])
  const each = letGo(page).locator(':scope > .qi-trades .qi-trade')
  await expect(each).toHaveText([/^Wed Dec 16 · 2 longs\s*missed two longs today\. froze on both$/, /^Wed Dec 16 · Short · 9:55 AM\s*nice short at 9:55, too scared$/])
  await each.first().click()

  // Back in the note: the one button takes both longs out of the count, and puts both back.
  await expect(focusView(page)).toBeVisible()
  if ((await line.getByRole('button', { name: /^Not missed trades/ }).count()) === 0) await line.getByRole('button', { name: 'Show what q counted' }).click()
  await line.getByRole('button', { name: /^Not missed trades/ }).click()
  await expect(line).toContainText('q counted 1 missed short here, 9:55 AM')
  await page.getByTestId('tab-trades').click()
  // (One alone is no line.)
  await expect(week).toHaveCount(0)
  await page.getByTestId('tab-notes').click()
  if ((await line.getByRole('button', { name: /^Count them again/ }).count()) === 0) await line.getByRole('button', { name: 'Show what q counted' }).click()
  await line.getByRole('button', { name: /^Count them again/ }).click()
  await expect(line).toContainText('q counted 3 setups you let go here')
  await quit()
  removeDataDir(dataDir)
})

test('one he says is none is still none after a restart, with the way back beside it', async () => {
  const first = await launch({ size: { width: 860, height: 940 }, env: HIS })
  const { dataDir } = first
  await setNow(first.app, '2026-12-16T10:30')
  await seedJournal(first.app, MADE)
  await clickEmptySpace(first.page)
  await expect(focusView(first.page)).toBeVisible()
  if ((await qSwitch(first.page).getAttribute('aria-checked')) !== 'true') await qSwitch(first.page).click()
  await editorBody(first.page).click()
  await first.page.keyboard.type('Missed a long at 9:12, sweep of the London low, ran 30 points.')
  const here = focusView(first.page).getByTestId('q-told-here')
  await expect(here).toContainText('q counted 1 missed long here')
  await here.getByRole('button', { name: 'Show what q counted' }).click()
  await here.getByRole('button', { name: /^Not a missed trade/ }).click()
  await expect(here).toContainText('q counts no missed trade here')
  // Kept with the note before the app is closed.
  await expect.poll(() => first.app.evaluate(() => JSON.stringify((globalThis as unknown as { __tnTest: { library: { listLive: () => Array<{ extra: object }> } } }).__tnTest.library.listLive().map(({ extra }) => Object.keys(extra))))).toContain('notMissed:')
  await first.quit()

  const { app, page, quit } = await launch({ dataDir, size: { width: 860, height: 940 }, env: HIS })
  await setNow(app, '2026-12-16T11:30')
  await openCalendar(page, { newJournalClock: 'America/Chicago' })
  await expect(page.getByTestId('calendar-week-said')).toHaveText('You let go 4 setups this week, 3 of them London low sweeps.')
  await page.getByTestId('tab-notes').click()
  // The note he had open is open again.
  await expect(focusView(page)).toBeVisible()
  const line = focusView(page).getByTestId('q-told-here')
  await expect(line).toContainText('q counts no missed trade here')
  await line.getByRole('button', { name: 'Show what q counted' }).click()
  await line.getByRole('button', { name: /^Count it again/ }).click()
  await expect(line).toContainText('q counted 1 missed long here, 9:12 AM')
  await page.getByTestId('tab-trades').click()
  await expect(page.getByTestId('calendar-week-said')).toHaveText('You let go 5 setups this week, 4 of them London low sweeps.')
  await quit()
  removeDataDir(dataDir)
})

test('a line q sees none in is counted by a right-click on it, and taken back', async () => {
  const { app, page, quit, dataDir } = await launch({ size: { width: 860, height: 940 }, env: HIS })
  await setNow(app, '2026-12-17T10:30')
  await seedJournal(app, MADE)
  await clickEmptySpace(page)
  await expect(focusView(page)).toBeVisible()
  await editorBody(page).click()
  await page.keyboard.type('Quiet start. The London low sweep at 9:12.')
  await page.keyboard.press('Enter')
  await page.keyboard.type('Lunch.')
  const line = focusView(page).getByTestId('q-told-here')
  const on = editorBody(page).getByText('The London low sweep')
  const menu = page.getByRole('menu', { name: 'Edit' })
  const count = menu.getByRole('menuitem', { name: 'Count as a missed trade' })
  // Its q off, there is nobody to count it.
  if ((await qSwitch(page).getAttribute('aria-checked')) === 'true') await qSwitch(page).click()
  await on.click({ button: 'right' })
  await expect(menu.getByRole('menuitem', { name: 'Log as a trade' })).toBeVisible()
  await expect(count).toHaveCount(0)
  await page.keyboard.press('Escape')
  await qSwitch(page).click()

  await on.click({ button: 'right' })
  await count.click()
  const said = page.locator('.toast').filter({ hasText: 'Counted as a missed trade.' })
  await expect(said).toBeVisible()
  await expect(line).toContainText('q counted 1 missed long here, 9:12 AM · 6th London low sweep you let go in 30 days')
  // Writing on in that very line is saved as ever, and it still counts.
  await on.click()
  await page.keyboard.press('End')
  await page.keyboard.type(' Ran 30 points.')
  await expect(line).toContainText('q counted 1 missed long here, 9:12 AM')
  await expect.poll(() => app.evaluate(() => (globalThis as unknown as { __tnTest: { library: { listLive: () => Array<{ plainText: string }> } } }).__tnTest.library.listLive().map(({ plainText }) => plainText))).toEqual(['Quiet start. The London low sweep at 9:12. Ran 30 points.\nLunch.'])
  await page.getByTestId('tab-trades').click()
  await openCalendar(page, { newJournalClock: 'America/Chicago' })
  await expect(page.getByTestId('calendar-week-said')).toHaveText('You let go 5 setups this week, 4 of them London low sweeps.')
  await page.getByTestId('tab-notes').click()
  // Once more is not two; and taken back it is in no count, with his words as he wrote them.
  await on.click({ button: 'right' })
  await count.click()
  const again = page.locator('.toast').filter({ hasText: 'q has that one already: missed long, 9:12 AM.' })
  await again.getByRole('button', { name: 'Not a missed trade' }).click()
  await expect(line).toHaveCount(0)
  await expect(editorBody(page)).toContainText('Quiet start. The London low sweep at 9:12. Ran 30 points.')
  await page.getByTestId('tab-trades').click()
  await expect(page.getByTestId('calendar-week-said')).toHaveText('You let go 4 setups this week, 3 of them London low sweeps.')
  await quit()
  removeDataDir(dataDir)
})
