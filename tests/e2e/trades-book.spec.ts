/**
 * Eval | Funded (DAY.md 5.1, 5.12): two calendars and one switch. One click (or Ctrl+Shift+E)
 * flips the whole Trades tab: the calendar, its money and counts, the list, Stats, Study, the day
 * pages and the trade pages. It is remembered across a restart. What he types goes to the calendar
 * showing; each account's part of a trade from a file goes to the calendar of that account's kind
 * (his first funded days: trades-funded.spec.ts); a trade moves by one quiet item on its page. Q
 * reads both. Backups and More › Export CSV carry both. Everything here is made up: no figure
 * stands for a real trade, and no account is a real one.
 */
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import type { ElectronApplication, Locator, Page } from '@playwright/test'
import { entriesIn } from '@shared/trades/book'
import { defaultJournalConfig } from '@shared/trades/defaults'
import type { Account, EntryData, JournalConfig } from '@shared/trades/types'
import { expect, test } from './fixtures'
import { setAutocorrect } from './helpers'
import { launch, removeDataDir, setWindowSize, type Launched, type LaunchOptions } from './launch'
import { FRIDAY, FRIDAY_MORNING, accountOf, blankEntry, dayRecord, legOf, logRows, noSidewaysScroll, openCalendar, scoredTrade, seedJournal, storedConfig, storedDays, storedLog, trades, viewTab, type JournalHandle } from './trades-helpers'

interface Handle extends JournalHandle {
  setNow: (ms: number) => void
  shortcuts: { trigger: (id: string) => boolean }
}

const live: Launched[] = []
const dirs = new Set<string>()

test.afterEach(async () => {
  for (const ctx of live.splice(0)) await ctx.quit()
  for (const dir of dirs) removeDataDir(dir)
  dirs.clear()
})

const setNow = (app: ElectronApplication, ms: number): Promise<void> => app.evaluate((_electron, at) => (globalThis as unknown as { __tnTest: Handle }).__tnTest.setNow(at), ms)
const press = (app: ElectronApplication, id: string): Promise<boolean> => app.evaluate((_electron, hotkey) => (globalThis as unknown as { __tnTest: Handle }).__tnTest.shortcuts.trigger(hotkey), id)

const toggle = (page: Page): Locator => page.getByTestId('book-switch')
const monthFigure = (page: Page): Locator => page.getByTestId('calendar-month-figure')
const monthFacts = (page: Page): Locator => page.getByTestId('calendar-month-facts')
const dayCell = (page: Page, day: string): Locator => page.locator(`[data-testid="calendar-day"][data-day="${day}"]`)
const dayPage = (page: Page): Locator => page.getByTestId('day-page')
const entryPage = (page: Page): Locator => page.getByTestId('entry-page')

/** The calendar showing, as the tab and the switch say it. */
async function showing(page: Page, book: 'eval' | 'funded'): Promise<void> {
  await expect(trades(page)).toHaveAttribute('data-book', book)
  await expect(toggle(page)).toHaveAttribute('data-book', book)
  await expect(toggle(page)).toHaveAttribute('aria-checked', book === 'funded' ? 'true' : 'false')
}

const THURSDAY = '2026-11-26'

/** Two Eval trades (+$200, −$100), one Funded trade (+$500), and an Eval and a Funded page of the same Friday with different plans. */
function bothCalendars(): EntryData[] {
  return [
    scoredTrade('eval long off the sweep', 200, 20_000, { entryMin: 9 * 60 + 40, instrument: 'MES', direction: 'long', loggedAt: FRIDAY_MORNING - 3 * 60_000 }),
    scoredTrade('eval short, chased it', -100, -10_000, { entryMin: 10 * 60 + 5, instrument: 'MES', direction: 'short', loggedAt: FRIDAY_MORNING - 2 * 60_000 }),
    { ...scoredTrade('funded long at the open', 250, 50_000, { entryMin: 9 * 60 + 50, instrument: 'MES', direction: 'long', loggedAt: FRIDAY_MORNING - 60_000 }), book: 'funded' },
    dayRecord(FRIDAY, { dayNotes: { morning: 'Eval plan: wait for the sweep.', writeUps: [] } }),
    { ...dayRecord(FRIDAY, { dayNotes: { morning: 'Funded plan: one clean trade.', writeUps: [] } }), book: 'funded' }
  ]
}

/** The app that Friday morning, the journal seeded, Trades open on the calendar. */
async function start(entries: EntryData[] = bothCalendars(), config: Partial<JournalConfig> = {}, options: LaunchOptions = {}): Promise<Launched> {
  const ctx = await launch({ size: { width: 1040, height: 900 }, ...options })
  live.push(ctx)
  dirs.add(ctx.dataDir)
  await setAutocorrect(ctx.page, false)
  await setNow(ctx.app, FRIDAY_MORNING)
  await seedJournal(ctx.app, entries, config)
  await openCalendar(ctx.page)
  return ctx
}

/** Timers, frames and animations the page asks for while nothing happens (as trades-day.spec.ts). */
async function idleFor(page: Page, ms = 1500): Promise<{ setInterval: number; setTimeout: number; requestAnimationFrame: number; animations: number }> {
  await page.evaluate(() => {
    const w = window as unknown as Record<string, unknown> & { __bookIdle?: { counts: Record<string, number>; restore: () => void } }
    const counts: Record<string, number> = { setInterval: 0, setTimeout: 0, requestAnimationFrame: 0 }
    const originals: Record<string, unknown> = {}
    for (const name of Object.keys(counts)) {
      const original = w[name] as (...args: unknown[]) => unknown
      originals[name] = original
      w[name] = (...args: unknown[]) => {
        counts[name]!++
        return original.apply(window, args)
      }
    }
    w.__bookIdle = { counts, restore: () => Object.assign(w, originals) }
  })
  await page.waitForTimeout(ms)
  return page.evaluate(() => {
    const idle = (window as unknown as { __bookIdle: { counts: Record<string, number>; restore: () => void } }).__bookIdle
    idle.restore()
    return {
      setInterval: idle.counts.setInterval ?? 0,
      setTimeout: idle.counts.setTimeout ?? 0,
      requestAnimationFrame: idle.counts.requestAnimationFrame ?? 0,
      animations: document.getAnimations().filter((a) => a.playState === 'running').length
    }
  })
}

async function setMotion(page: Page, label: 'Reduced' | 'Normal'): Promise<void> {
  await page.keyboard.press('Control+,')
  await page.getByRole('radiogroup', { name: 'Motion' }).getByRole('radio', { name: label }).click()
  await page.keyboard.press('Escape')
  await expect(page.locator('.sheet')).toHaveCount(0)
  await expect(page.locator('html')).toHaveAttribute('data-motion', label === 'Reduced' ? 'reduce' : 'normal')
}

async function setTheme(page: Page, label: 'Charcoal' | 'Midnight' | 'Paper'): Promise<void> {
  await page.keyboard.press('Control+,')
  await page.getByRole('radiogroup', { name: 'Theme' }).getByRole('radio', { name: label }).click()
  await page.keyboard.press('Escape')
  await expect(page.locator('.sheet')).toHaveCount(0)
  await expect(page.locator('html')).toHaveAttribute('data-theme', label.toLowerCase())
}

/** Drop a file on the Trades tab, as from the file manager. */
async function dropFile(page: Page, name: string, text: string): Promise<void> {
  await page.evaluate(
    ({ name, text }) => {
      const transfer = new DataTransfer()
      transfer.items.add(new File([text], name, { type: 'text/csv', lastModified: 0 }))
      const target = document.querySelector('[data-testid="trades"]')!
      target.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: transfer }))
      target.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: transfer }))
    },
    { name, text }
  )
}

// ---------------------------------------------------------------- 1. the switch

test('opens on Eval; one click flips the whole tab, the calendar, the list, Stats and Study with it, and back', async () => {
  const { page } = await start()
  await showing(page, 'eval')
  await expect(toggle(page)).toHaveAccessibleName('Funded calendar')
  await expect(toggle(page)).toHaveText('EvalFunded')
  await expect(monthFigure(page)).toHaveText('+$100')
  await expect(monthFacts(page)).toHaveText('2 trades · 1 W 1 L')
  await expect(dayCell(page, FRIDAY).getByTestId('calendar-day-counts')).toHaveText('1 W 1 L')
  const knob = toggle(page).locator('.book-knob')
  const left = (await knob.boundingBox())!

  await toggle(page).click()
  await showing(page, 'funded')
  await expect(monthFigure(page)).toHaveText('+$500')
  await expect(monthFacts(page)).toHaveText('1 trade · 1 W')
  await expect(dayCell(page, FRIDAY).getByTestId('calendar-day-counts')).toHaveText('1 trade')
  // The knob has slid across to Funded's side.
  await expect.poll(async () => (await knob.boundingBox())!.x).toBeGreaterThan(left.x + left.width / 2)

  // The list, Stats and Study are Funded's too.
  await viewTab(page, 'log').click()
  await expect(logRows(page)).toHaveCount(1)
  await viewTab(page, 'stats').click()
  await expect(page.getByTestId('stats-rests-on')).toHaveText(/^1 trade\b/)
  await viewTab(page, 'study').click()
  await expect(page.getByTestId('study-door-replay')).toHaveAttribute('data-count', '1')
  await toggle(page).click()
  await showing(page, 'eval')
  await expect(page.getByTestId('study-door-replay')).toHaveAttribute('data-count', '2')
  await viewTab(page, 'stats').click()
  await expect(page.getByTestId('stats-rests-on')).toHaveText(/^2 trades\b/)
  await viewTab(page, 'log').click()
  await expect(logRows(page)).toHaveCount(2)
  await viewTab(page, 'calendar').click()
  // Eval's figures exactly as before.
  await expect(monthFigure(page)).toHaveText('+$100')
  await expect(monthFacts(page)).toHaveText('2 trades · 1 W 1 L')
})

// ---------------------------------------------------------------- 2. the keyboard

test('Ctrl+Shift+E flips and flips back; never while he types in a field or with a menu open; on the switch Space flips and ← → choose', async () => {
  const { page } = await start()
  await page.keyboard.press('Control+Shift+E')
  await showing(page, 'funded')
  await page.keyboard.press('Control+Shift+E')
  await showing(page, 'eval')

  // With the caret in the day's box: nothing flips and nothing is typed.
  await dayCell(page, FRIDAY).click()
  await expect(dayPage(page)).toBeVisible()
  const box = dayPage(page).getByTestId('day-box')
  await box.click()
  await page.keyboard.press('Control+Shift+E')
  await page.waitForTimeout(200)
  await showing(page, 'eval')
  await expect(box).toHaveValue('')
  await page.getByTestId('page-back').click()
  await expect(dayPage(page)).toHaveCount(0)

  // With the Accounts menu open: nothing flips.
  await page.getByTestId('lens-accounts').click()
  await expect(page.getByRole('menu', { name: 'Accounts' })).toBeVisible()
  await page.keyboard.press('Control+Shift+E')
  await page.waitForTimeout(200)
  await showing(page, 'eval')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('menu', { name: 'Accounts' })).toHaveCount(0)

  // On the switch itself.
  await toggle(page).focus()
  await page.keyboard.press('Space')
  await showing(page, 'funded')
  await page.keyboard.press('ArrowLeft')
  await showing(page, 'eval')
  await page.keyboard.press('ArrowLeft')
  await showing(page, 'eval')
  await page.keyboard.press('ArrowRight')
  await showing(page, 'funded')
  await page.keyboard.press('Enter')
  await showing(page, 'eval')
  await expect(toggle(page)).toBeFocused()

  // Held down, each key flips once: never the whole tab back and forth for as long as it is down.
  await page.evaluate(() => {
    const w = window as unknown as { __bookFlips: string[] }
    w.__bookFlips = []
    const button = document.querySelector('[data-testid="book-switch"]')!
    new MutationObserver(() => w.__bookFlips.push(button.getAttribute('data-book')!)).observe(button, { attributes: true, attributeFilter: ['data-book'] })
  })
  const flips = (): Promise<string[]> => page.evaluate(() => (window as unknown as { __bookFlips: string[] }).__bookFlips.splice(0))
  for (const [key, to] of [['Enter', 'funded'], ['Space', 'eval']] as const) {
    for (let down = 0; down < 12; down++) await page.keyboard.down(key)
    await page.keyboard.up(key)
    await showing(page, to)
    expect(await flips(), `${key} held`).toEqual([to])
  }
})

// ---------------------------------------------------------------- 3. remembered

test('remembered across a restart; Eval is stored as no key at all', async () => {
  const first = await start()
  await toggle(first.page).click()
  await showing(first.page, 'funded')
  await expect.poll(async () => (await storedConfig(first.app)).ui.book).toBe('funded')
  const dataDir = first.dataDir
  live.splice(live.indexOf(first), 1)
  await first.quit()

  const again = await launch({ dataDir, size: { width: 1040, height: 900 } })
  live.push(again)
  await setNow(again.app, FRIDAY_MORNING)
  await openCalendar(again.page)
  await showing(again.page, 'funded')
  // It opens on Funded as he left it, with no flourish: that is for the flip.
  expect(await toggle(again.page).evaluate((element) => element.querySelectorAll('.book-shine, .book-glint').length)).toBe(0)
  await expect(monthFigure(again.page)).toHaveText('+$500')
  await toggle(again.page).click()
  await showing(again.page, 'eval')
  await expect.poll(async () => 'book' in (await storedConfig(again.app)).ui).toBe(false)
})

// ---------------------------------------------------------------- 4. day pages

test('each calendar has its own page of a date: its plan, its tag, its words, its box', async () => {
  // Thursday's Funded page holds the beginning of a plan (an empty one has no line of its own once the day is over).
  const { app, page } = await start([...bothCalendars(), { ...dayRecord(THURSDAY, { dayNotes: { morning: 'Funded only', writeUps: [] } }), book: 'funded' }])
  await toggle(page).click()
  await showing(page, 'funded')
  await dayCell(page, FRIDAY).click()
  await expect(dayPage(page)).toBeVisible()
  await expect(dayPage(page).getByTestId('day-book')).toHaveText('Funded')
  await expect(dayPage(page).getByTestId('day-plan')).toHaveValue('Funded plan: one clean trade.')
  await expect(dayPage(page).getByTestId('day-card')).toHaveCount(1)

  // The keyboard off the box, then Ctrl+Shift+E: the same date's Eval page.
  await dayPage(page).locator('.dp-date').click()
  await page.keyboard.press('Control+Shift+E')
  await showing(page, 'eval')
  await expect(dayPage(page)).toBeVisible()
  await expect(dayPage(page).getByTestId('day-book')).toHaveText('Eval')
  await expect(dayPage(page).getByTestId('day-plan')).toHaveValue('Eval plan: wait for the sweep.')
  await expect(dayPage(page).getByTestId('day-card')).toHaveCount(2)
  const pages = (await storedDays(app)).filter((record) => record.data.day === FRIDAY)
  expect(pages).toHaveLength(2)
  expect(pages.map((record) => record.data.book ?? 'eval').sort()).toEqual(['eval', 'funded'])
  await page.getByTestId('page-back').click()

  // What he adds to the plan on Thursday's Funded page is stored on that page and is not on Thursday's Eval page.
  await toggle(page).click()
  await showing(page, 'funded')
  await dayCell(page, THURSDAY).click()
  await expect(dayPage(page).getByTestId('day-book')).toHaveText('Funded')
  await dayPage(page).getByTestId('day-plan').click()
  await page.keyboard.press('Control+End')
  await page.keyboard.type(': size down.')
  // Words typed in the box and not placed stay with this page.
  await dayPage(page).getByTestId('day-box').click()
  await page.keyboard.type('half a thought')
  await dayPage(page).locator('.dp-date').click()
  await expect.poll(async () => (await storedDays(app)).filter((record) => record.data.day === THURSDAY).map((record) => [record.data.book ?? 'eval', record.data.dayNotes?.morning])).toEqual([['funded', 'Funded only: size down.']])
  await page.keyboard.press('Control+Shift+E')
  await showing(page, 'eval')
  await expect(dayPage(page).getByTestId('day-book')).toHaveText('Eval')
  // Thursday's Eval page has no plan of its own, and does not ask for one: it says where the plan is.
  await expect(dayPage(page).getByTestId('day-plan')).toHaveCount(0)
  await expect(dayPage(page).getByTestId('day-plan-elsewhere')).toHaveText('Your plan is in Funded')
  await expect(dayPage(page).getByTestId('day-box')).toHaveValue('')
  await dayPage(page).locator('.dp-date').click()
  await page.keyboard.press('Control+Shift+E')
  await showing(page, 'funded')
  await expect(dayPage(page).getByTestId('day-plan')).toHaveValue('Funded only: size down.')
  await expect(dayPage(page).getByTestId('day-box')).toHaveValue('half a thought')
  expect((await storedDays(app)).filter((record) => record.data.day === THURSDAY)).toHaveLength(1)
})

// ---------------------------------------------------------------- 5. new trades

test('new trades go where he is looking: the hotkey’s box says which calendar and saves there', async () => {
  const { app, page } = await start()
  await toggle(page).click()
  await showing(page, 'funded')
  expect(await press(app, 'logTrade')).toBe(true)
  const panel = page.getByTestId('trade-capture')
  await expect(panel).toBeVisible()
  await expect(panel.getByTestId('box-book')).toHaveText('Funded')
  const box = page.locator('[data-capture-input="overlay"]')
  await expect(box).toBeFocused()
  await page.keyboard.type('long MES 6100 out 6110')
  await page.keyboard.press('Enter')
  await expect(panel.getByTestId('box-status')).toContainText('Saved')
  await expect.poll(async () => (await storedLog(app)).find((entry) => entry.data.rawText === 'long MES 6100 out 6110')?.data.book).toBe('funded')
  await page.keyboard.press('Escape')
  await expect(panel).toHaveCount(0)

  await toggle(page).click()
  await showing(page, 'eval')
  // Eval's month is as it was.
  await expect(monthFigure(page)).toHaveText('+$100')
  await expect(monthFacts(page)).toHaveText('2 trades · 1 W 1 L')
  expect(await press(app, 'logTrade')).toBe(true)
  await expect(page.getByTestId('trade-capture').getByTestId('box-book')).toHaveText('Eval')
  await page.keyboard.press('Escape')
})

// ---------------------------------------------------------------- 6. move

test('Move to Funded from the trade’s page: its page closes, Undo on the toast, Eval’s figures drop it, and Ctrl+Z brings it back', async () => {
  const { app, page } = await start()
  await viewTab(page, 'log').click()
  await expect(logRows(page)).toHaveCount(2)
  const loss = (await storedLog(app)).find((entry) => entry.data.rawText === 'eval short, chased it')!
  await page.locator(`[data-testid="log-row"][data-id="${loss.id}"]`).click()
  await expect(entryPage(page)).toBeVisible()
  await expect(entryPage(page).getByTestId('entry-book')).toHaveText('Eval')
  await entryPage(page).getByTestId('entry-menu').click()
  await page.getByRole('menuitem', { name: 'Move to Funded' }).click()
  await expect(entryPage(page)).toHaveCount(0)
  await expect(page.locator('.toast').filter({ hasText: 'Moved to Funded' })).toBeVisible()
  await expect(page.locator('.toast').filter({ hasText: 'Moved to Funded' }).getByRole('button', { name: 'Undo' })).toBeVisible()
  await expect.poll(async () => (await storedLog(app)).find((entry) => entry.id === loss.id)!.data.book).toBe('funded')
  await expect(logRows(page)).toHaveCount(1)
  await viewTab(page, 'calendar').click()
  await expect(monthFigure(page)).toHaveText('+$200')
  await expect(monthFacts(page)).toHaveText('1 trade · 1 W')

  await page.keyboard.press('Control+z')
  await expect.poll(async () => 'book' in (await storedLog(app)).find((entry) => entry.id === loss.id)!.data).toBe(false)
  await expect(monthFigure(page)).toHaveText('+$100')
  await showing(page, 'eval')
})

// ---------------------------------------------------------------- 7. opening a trade of the other calendar

test('opening a trade of the other calendar from Find flips to it; its bar counts its own day', async () => {
  const { app, page } = await start()
  const funded = (await storedLog(app)).find((entry) => entry.data.book === 'funded')!
  await page.keyboard.press('Control+k')
  const palette = page.getByTestId('palette')
  await palette.getByTestId('find-tab-trades').click()
  // Find looks in both calendars.
  await expect(page.getByTestId('find-trade')).toHaveCount(3)
  await page.locator(`[data-testid="find-trade"][data-id="${funded.id}"]`).click()
  await expect(palette).toHaveCount(0)
  await expect(entryPage(page)).toBeVisible()
  await showing(page, 'funded')
  await expect(entryPage(page).getByTestId('entry-book')).toHaveText('Funded')
  await expect(entryPage(page).getByTestId('trade-position')).toHaveText('Trade 1 of 1')
  // The strip is under the page: nothing plays where he cannot see it.
  expect(await toggle(page).evaluate((element) => element.querySelectorAll('.book-shine, .book-glint').length)).toBe(0)
  await page.getByTestId('page-back').click()
  await expect(monthFigure(page)).toHaveText('+$500')
})

// ---------------------------------------------------------------- 7b. both calendars at once: undo, and the look-alike

test('Ctrl+Z on what is in the other calendar says where; a move taken back never leaves its page open over the wrong calendar', async () => {
  const { app, page } = await start()
  const loss = (await storedLog(app)).find((entry) => entry.data.rawText === 'eval short, chased it')!
  await viewTab(page, 'log').click()
  const row = page.locator(`[data-testid="log-row"][data-id="${loss.id}"]`)
  await row.click()
  await entryPage(page).getByTestId('entry-menu').click()
  await page.getByRole('menuitem', { name: 'Move to Funded' }).click()
  await expect(entryPage(page)).toHaveCount(0)
  // Its page open in Funded, then the move taken back: it is in Eval again, so the page closes over Funded and a line says where it went.
  await toggle(page).click()
  await showing(page, 'funded')
  await row.click()
  await expect(entryPage(page).getByTestId('entry-book')).toHaveText('Funded')
  await page.getByTestId('trades').locator('.trades-page').focus()
  await page.keyboard.press('Control+z')
  await expect(entryPage(page)).toHaveCount(0)
  await showing(page, 'funded')
  await expect(page.locator('.toast').filter({ hasText: 'Move to Funded undone, in Eval' })).toBeVisible()
  await expect(logRows(page)).toHaveCount(1)
  await expect.poll(async () => 'book' in (await storedLog(app)).find((entry) => entry.id === loss.id)!.data).toBe(false)
})

/** Two trades that look alike, one in each calendar: Friday's in Eval, Wednesday's in Funded. */
function lookAlikes(): EntryData[] {
  const base = defaultJournalConfig()
  const same: Partial<EntryData> = { instrument: 'MES', direction: 'long', setup: base.setups[0]!.id, confluences: base.confluences.slice(0, 3).map(({ id }) => ({ id, tf: null })) }
  return [
    scoredTrade('eval one', 200, 20_000, { ...same, entryMin: 9 * 60 + 36, exitMin: 9 * 60 + 42 }),
    { ...scoredTrade('funded one', 250, 50_000, { ...same, day: '2026-11-25', entryMin: 9 * 60 + 35, exitMin: 9 * 60 + 41 }), book: 'funded' }
  ]
}

test('a look-alike from the other calendar: Side by side says which is which, and Back from it returns there with the switch as he left it', async () => {
  const { app, page } = await start(lookAlikes())
  await dayCell(page, FRIDAY).click()
  await dayPage(page).getByTestId('day-card-open').first().click()
  await entryPage(page).getByTestId('look-alike-compare').click()
  const compare = page.getByTestId('compare')
  await expect(compare).toBeVisible()
  await expect(compare.getByTestId('compare-left-book')).toHaveText('Eval')
  await expect(compare.getByTestId('compare-right-book')).toHaveText('Funded')

  // Its title opens it in its own calendar; Back is Side by side again, then the trade, the day and the month he came from.
  await compare.getByTestId('compare-right').locator('.compare-open').click()
  await expect(entryPage(page).getByTestId('entry-book')).toHaveText('Funded')
  await showing(page, 'funded')
  await page.getByTestId('page-back').click()
  await expect(compare).toBeVisible()
  await showing(page, 'eval')
  await page.getByTestId('page-back').click()
  await expect(entryPage(page).getByTestId('entry-book')).toHaveText('Eval')
  await page.getByTestId('page-back').click()
  await expect(dayPage(page).getByTestId('day-book')).toHaveText('Eval')
  await expect(dayPage(page).getByTestId('day-card')).toHaveCount(1)
  await page.getByTestId('page-back').click()
  await expect(monthFigure(page)).toHaveText('+$200')
  await showing(page, 'eval')
  await expect.poll(async () => 'book' in (await storedConfig(app)).ui).toBe(false)
})

test('two of one calendar side by side: no tags, the page as plain as it is', async () => {
  const { page } = await start(lookAlikes().map((data) => ({ ...data, book: 'funded' as const })))
  await toggle(page).click()
  await showing(page, 'funded')
  await dayCell(page, FRIDAY).click()
  await dayPage(page).getByTestId('day-card-open').first().click()
  await entryPage(page).getByTestId('look-alike-compare').click()
  await expect(page.getByTestId('compare')).toBeVisible()
  await expect(page.getByTestId('compare').locator('.book-tag')).toHaveCount(0)
})

// ---------------------------------------------------------------- 7c. a month his lens hides

const SAMPLE_ACCOUNTS = [accountOf('sample-eval', { name: 'Eval 1' }), accountOf('sample-funded', { name: 'Funded 1', kind: 'funded' })]

/** The lens on his evals alone. */
async function evalsOnly(page: Page): Promise<void> {
  await page.getByTestId('lens-accounts').click()
  await page.getByRole('menuitemcheckbox', { name: 'Evals' }).click()
  await expect(page.getByTestId('lens-accounts')).toHaveText('Evals')
}

test('a month with trades that his accounts or his filters hide says so, with the way out; one with nothing says "Nothing logged"', async () => {
  const on = (account: string): Pick<EntryData, 'legs'> => ({ legs: [legOf(account, 20_000)] })
  const { page } = await start(
    [
      scoredTrade('on an eval', 200, null, { ...on('sample-eval'), entryMin: 9 * 60 + 40, instrument: 'MES', direction: 'short' }),
      { ...scoredTrade('on a funded account', 200, null, { ...on('sample-funded'), entryMin: 9 * 60 + 50, instrument: 'MES', direction: 'long' }), book: 'funded' }
    ],
    { accounts: SAMPLE_ACCOUNTS }
  )
  const empty = page.getByTestId('calendar-empty')
  await evalsOnly(page)
  await expect(monthFacts(page)).toHaveText('1 trade · 1 W')
  await toggle(page).click()
  await showing(page, 'funded')
  await expect(empty).toHaveText('Nothing here for Evals in November.Show all accounts')
  await empty.getByRole('button', { name: 'Show all accounts' }).click()
  await expect(page.getByTestId('lens-accounts')).toHaveText('All accounts')
  await expect(empty).toHaveCount(0)
  await expect(monthFigure(page)).toHaveText('+$200')
  // A month with nothing in it at all keeps the plain line, whatever the lens.
  await evalsOnly(page)
  await page.getByTestId('calendar-previous').click()
  await expect(empty).toHaveText('Nothing logged in October.')
})

test('a month his filters hide says that; filters and accounts together are undone by the one link', async () => {
  const base = defaultJournalConfig()
  const long = { ...scoredTrade('on a funded account', 200, null, { legs: [legOf('sample-funded', 20_000)], entryMin: 9 * 60 + 50, instrument: 'MES', direction: 'long' }), book: 'funded' as const }
  const { page } = await start([long, scoredTrade('on an eval', 200, null, { legs: [legOf('sample-eval', 20_000)], entryMin: 9 * 60 + 40, instrument: 'MES', direction: 'short' })], {
    accounts: SAMPLE_ACCOUNTS,
    ui: { ...base.ui, book: 'funded', lens: { ...base.ui.lens, filters: [{ dim: 'direction', values: ['short'], not: false }] } }
  })
  const empty = page.getByTestId('calendar-empty')
  await showing(page, 'funded')
  await expect(empty).toHaveText('Nothing matches your filters in November.Clear filters')
  await evalsOnly(page)
  await expect(empty).toHaveText('Nothing here for Evals in November.Show everything')
  await empty.getByRole('button').click()
  await expect(page.getByTestId('lens-accounts')).toHaveText('All accounts')
  await expect(monthFigure(page)).toHaveText('+$200')

  // On the filters alone, their own link.
  await toggle(page).click()
  await showing(page, 'eval')
  await expect(monthFacts(page)).toHaveText('1 trade · 1 W')
})

// ---------------------------------------------------------------- 8. Q and the import

const CHICAGO = 'America/Chicago'
/** Wednesday 18 November 2026, 16:00 in Chicago: the afternoon after the fixture day's session. */
const WEDNESDAY_AFTERNOON = Date.UTC(2026, 10, 18, 22, 0)

test('Q keeps a trade in the calendar showing and says so; the copier’s file finds it there, and it comes to the calendar of the accounts that took it', async () => {
  const ctx = await launch({ size: { width: 1040, height: 900 }, env: { TZ: CHICAGO } })
  live.push(ctx)
  dirs.add(ctx.dataDir)
  const { app, page } = ctx
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await setNow(app, WEDNESDAY_AFTERNOON)
  const base = defaultJournalConfig(CHICAGO, WEDNESDAY_AFTERNOON)
  // A journal on Chicago's clock with the Funded calendar showing. Seeded before Q opens: Q fetches the journal, once, as it does.
  await seedJournal(app, [], { profile: base.profile, windows: base.windows, ui: { ...base.ui, book: 'funded' } })
  await page.getByTestId('tab-q').click()
  const input = page.getByTestId('q-root').getByRole('textbox', { name: 'Message Q' })
  await expect(input).toBeVisible()
  await input.fill('Log this trade. Long MES at 8:35 after the London sweep.')
  await input.press('Enter')
  const reply = page.locator('.q-bubble').last()
  await expect(reply).toContainText('Saved in Trades as said only')
  await expect(reply).toContainText('In your Funded calendar.')
  await expect.poll(async () => (await storedLog(app)).length).toBe(1)
  const said = (await storedLog(app))[0]!
  expect(said.data).toMatchObject({ instrument: 'MES', direction: 'long', book: 'funded', said: { via: 'typed' } })

  // In Trades, on Eval: the copier's file.
  await page.getByTestId('tab-trades').click()
  await expect(trades(page)).toHaveAttribute('data-loaded', 'true')
  await showing(page, 'funded')
  await toggle(page).click()
  await showing(page, 'eval')
  const fixture = readFileSync(resolve(__dirname, '../fixtures/tradesyncer/day-four-accounts.csv'), 'utf8')
  await dropFile(page, 'orders_history_1.csv', fixture)
  const sheet = page.getByTestId('import-sheet')
  await expect(sheet).toBeVisible()
  const lines = sheet.getByTestId('import-line')
  await expect(lines).toHaveCount(8)
  // The 8:35 long is the trade he told Q about, although it is in the other calendar: the evals took it, so it comes to Eval, and its line says so.
  await expect(lines.first()).toHaveAttribute('data-action', 'fills')
  await expect(lines.first()).toContainText(/Confirms what you told Q: .*, now in Eval/)
  // All of it goes to the calendar showing: nothing to say about that.
  await expect(sheet.getByTestId('import-book')).toHaveCount(0)
  await sheet.getByTestId('import-run').click()
  await expect(page.getByTestId('day-page')).toBeVisible()
  // Seven new trades and the one he told Q about: eight, not nine.
  await expect.poll(async () => (await storedLog(app)).length).toBe(8)
  const stored = await storedLog(app)
  const confirmed = stored.find((entry) => entry.id === said.id)!
  expect(confirmed.data.imported?.source).toBe('tradesyncer')
  expect(stored.every((entry) => !('book' in entry.data) && entry.data.legs.every((leg) => !('book' in leg)))).toBe(true)
  await expect(page.getByTestId('day-page').getByTestId('day-book')).toHaveText('Eval')
  await expect(page.getByTestId('day-page').getByTestId('day-card')).toHaveCount(8)

  // On Funded, the same file again: every line is already here, nothing new, and it says where they are.
  await page.getByTestId('page-back').click()
  await toggle(page).click()
  await showing(page, 'funded')
  await dropFile(page, 'orders_history_1.csv', fixture)
  await expect(sheet).toBeVisible()
  await expect(lines).toHaveCount(8)
  for (const line of await lines.all()) await expect(line).toHaveAttribute('data-action', 'same')
  await expect(sheet.getByTestId('import-book')).toHaveCount(0)
  await expect(sheet.getByTestId('import-elsewhere')).toHaveText('All 8 are in your Eval calendar.')
  await sheet.getByTestId('import-done').click()
  expect((await storedLog(app)).length).toBe(8)
  expect(errors).toEqual([])
})

test('Q answers for the calendar he names, never adds the dollars of the two, and a trade he tells it goes to the one his words name', async () => {
  const { app, page } = await start()
  await showing(page, 'eval')
  await page.getByTestId('tab-q').click()
  const input = page.getByTestId('q-root').getByRole('textbox', { name: 'Message Q' })
  const answer = async (question: string): Promise<Locator> => {
    const had = await page.locator('.q-bubble').count()
    await input.fill(question)
    await input.press('Enter')
    await expect(page.locator('.q-bubble')).toHaveCount(had + 2)
    return page.locator('.q-bubble').last()
  }
  await expect(await answer('How much did I make on my Funded calendar this month?')).toContainText(/^Trades on Funded this month: once, .*\+\$500\./)
  await expect(await answer('How much did I make on eval this month?')).toContainText(/^Trades on Eval this month: \+\$100, 1 of 2 won\./)
  // Naming none: every trade counts, the dollars are those of the calendar showing, by name.
  await expect(await answer('How much did I make this month?')).toContainText(/^This month: \+\$100 in Eval on 2, 2 of 3 won\./)
  await page.getByTestId('tab-trades').click()
  await toggle(page).click()
  await showing(page, 'funded')
  await page.getByTestId('tab-q').click()
  await expect(await answer('How much did I make this month?')).toContainText(/^This month: \+\$500 in Funded on 1, 2 of 3 won\./)
  await page.getByTestId('tab-trades').click()
  await toggle(page).click()
  await showing(page, 'eval')
  await page.getByTestId('tab-q').click()

  // Eval is showing; his words say Funded.
  const reply = await answer('Log this trade. Short MES at 10:20 on my funded, faded the high.')
  await expect(reply).toContainText('Saved in Trades as said only')
  await expect(reply).toContainText('In your Funded calendar.')
  await expect.poll(async () => (await storedLog(app)).find((entry) => entry.data.said)?.data.book).toBe('funded')
})

/** The app on Chicago's clock the afternoon after the fixture day, Trades open on the calendar. */
async function afternoon(entries: EntryData[] = [], accounts: Account[] = []): Promise<Launched> {
  const base = defaultJournalConfig(CHICAGO, WEDNESDAY_AFTERNOON)
  const ctx = await launch({ size: { width: 1040, height: 900 }, env: { TZ: CHICAGO } })
  live.push(ctx)
  dirs.add(ctx.dataDir)
  await setNow(ctx.app, WEDNESDAY_AFTERNOON)
  await seedJournal(ctx.app, entries, { profile: base.profile, windows: base.windows, ui: base.ui, accounts })
  await openCalendar(ctx.page)
  await showing(ctx.page, 'eval')
  return ctx
}

/** The file's four accounts, all funded. */
const FOUR_FUNDED = ['01', '02', '03', '04'].map((n, index) => accountOf(`acct-${n}`, { name: `Funded ${index + 1}`, kind: 'funded', platformIds: [`APEX-000000-${n}`] }))

/** The copier's file of the fixture day: every account, or the rows of these only (their last digits). */
function dayFile(accounts: string[] = ['01', '02', '03', '04']): string {
  const rows = readFileSync(resolve(__dirname, '../fixtures/tradesyncer/day-four-accounts.csv'), 'utf8').split('\r\n')
  return [rows[0]!, ...rows.slice(1).filter((line) => accounts.some((account) => line.endsWith(`-${account}`)))].join('\r\n')
}

/** What is stored in each calendar: how many trades stand in it, the money of its own accounts, and their kinds. */
async function kept(app: ElectronApplication): Promise<Record<'eval' | 'funded', { trades: number; cents: number; kinds: string[] }>> {
  const [log, config] = [await storedLog(app), await storedConfig(app)]
  const of = (book: 'eval' | 'funded'): { trades: number; cents: number; kinds: string[] } => {
    const legs = entriesIn(log, book).map((entry) => entry.data.legs)
    const kindOf = (id: string | null): string => config.accounts.find((account) => account.id === id)?.kind ?? '?'
    return { trades: legs.length, cents: legs.flat().reduce((sum, leg) => sum + (leg.netCents ?? 0), 0), kinds: [...new Set(legs.flat().map((leg) => kindOf(leg.accountId)))].sort() }
  }
  return { eval: of('eval'), funded: of('funded') }
}

test('two files of the same copied day, one imported on each calendar: the same trades stand in both, each with its own accounts and money', async () => {
  const { app, page } = await afternoon()
  const sheet = page.getByTestId('import-sheet')
  await dropFile(page, 'orders_history_evals.csv', dayFile(['01', '02']))
  await expect(sheet.getByTestId('import-line')).toHaveCount(8)
  await expect(sheet.getByTestId('import-book')).toHaveCount(0)
  await sheet.getByTestId('import-run').click()
  await expect(dayPage(page).getByTestId('day-card')).toHaveCount(8)
  await expect.poll(() => kept(app)).toEqual({ eval: { trades: 8, cents: 51_000, kinds: ['evaluation'] }, funded: { trades: 0, cents: 0, kinds: [] } })
  await page.getByTestId('page-back').click()

  await toggle(page).click()
  await showing(page, 'funded')
  await dropFile(page, 'orders_history_funded.csv', dayFile(['03', '04']))
  await expect(sheet.getByTestId('import-line')).toHaveCount(8)
  // The very trades his evals took, taken on two more accounts: they join them, and go to the calendar showing.
  for (const line of await sheet.getByTestId('import-line').all()) await expect(line).toHaveAttribute('data-action', 'joins')
  await expect(sheet.getByTestId('import-book')).toHaveCount(0)
  await expect(sheet.getByTestId('import-elsewhere')).toHaveCount(0)
  // The new accounts start as the calendar they go to.
  await expect(sheet).toContainText('Funded 1')
  await expect(sheet).not.toContainText('Eval 3')
  await sheet.getByTestId('import-run').click()
  await expect(dayPage(page).getByTestId('day-book')).toHaveText('Funded')
  await expect(dayPage(page).getByTestId('day-card')).toHaveCount(8)
  await expect.poll(() => kept(app)).toEqual({ eval: { trades: 8, cents: 51_000, kinds: ['evaluation'] }, funded: { trades: 8, cents: 50_750, kinds: ['funded'] } })
  // Eight decisions, not sixteen.
  expect(await storedLog(app)).toHaveLength(8)
  await page.getByTestId('page-back').click()
  await expect(monthFigure(page)).toHaveText('+$507.50 before fees')
  await toggle(page).click()
  await expect(monthFigure(page)).toHaveText('+$510 before fees')
})

test('one file with every account: untick an account and its part of every trade is left out; the same file then brings it to the other calendar', async () => {
  const { app, page } = await afternoon()
  const sheet = page.getByTestId('import-sheet')
  await dropFile(page, 'orders_history_1.csv', dayFile())
  const accounts = sheet.getByTestId('import-total')
  await expect(accounts).toHaveCount(4)
  const sum = sheet.getByTestId('import-total-sum')
  await expect(sum).toContainText('All 4 accounts')
  for (const at of [2, 3]) await accounts.nth(at).getByTestId('import-total-box').uncheck()
  await expect(accounts).toHaveCount(4)
  await expect(sum).toContainText('2 of 4 accounts')
  await expect(sum).toContainText('+$510')
  await sheet.getByTestId('import-run').click()
  await expect(dayPage(page).getByTestId('day-card')).toHaveCount(8)
  await expect.poll(() => kept(app)).toEqual({ eval: { trades: 8, cents: 51_000, kinds: ['evaluation'] }, funded: { trades: 0, cents: 0, kinds: [] } })
  expect((await storedConfig(app)).accounts).toHaveLength(2)
  await page.getByTestId('page-back').click()

  await toggle(page).click()
  await showing(page, 'funded')
  await dropFile(page, 'orders_history_1.csv', dayFile())
  for (const line of await sheet.getByTestId('import-line').all()) await expect(line).toHaveAttribute('data-action', 'joins')
  await expect(sheet.getByTestId('import-run')).toContainText('Import 8 trades')
  await sheet.getByTestId('import-run').click()
  await expect(dayPage(page).getByTestId('day-book')).toHaveText('Funded')
  await expect.poll(() => kept(app)).toEqual({ eval: { trades: 8, cents: 51_000, kinds: ['evaluation'] }, funded: { trades: 8, cents: 50_750, kinds: ['funded'] } })
  expect(await storedLog(app)).toHaveLength(8)
})

test('trades he told in Funded, filled by the file of his funded accounts dropped on Eval: the sheet says where they go, and the day opens there', async () => {
  const at: Array<[number, 'long' | 'short']> = [[515, 'long'], [524, 'short'], [530, 'long'], [535, 'short'], [545, 'long'], [560, 'long'], [579, 'short'], [590, 'short']]
  const { app, page } = await afternoon(at.map(([entryMin, direction]) => blankEntry({ rawText: `${direction} MES`, day: '2026-11-18', loggedAt: WEDNESDAY_AFTERNOON - 3_600_000, instrument: 'MES', direction, entryMin, book: 'funded' })), FOUR_FUNDED)
  const sheet = page.getByTestId('import-sheet')
  await dropFile(page, 'orders_history_1.csv', dayFile())
  await expect(sheet.getByTestId('import-line')).toHaveCount(8)
  for (const line of await sheet.getByTestId('import-line').all()) await expect(line).toHaveAttribute('data-action', 'fills')
  await expect(sheet.getByTestId('import-book')).toHaveText('8 trades to Funded')
  await expect(sheet.getByTestId('import-elsewhere')).toHaveCount(0)
  await sheet.getByTestId('import-run').click()
  await expect(dayPage(page).getByTestId('day-book')).toHaveText('Funded')
  await showing(page, 'funded')
  await expect(dayPage(page).getByTestId('day-card')).toHaveCount(8)
  const stored = await storedLog(app)
  expect(stored).toHaveLength(8)
  expect(stored.every((entry) => entry.data.book === 'funded' && entry.data.imported?.source === 'tradesyncer')).toBe(true)
})

// ---------------------------------------------------------------- 9. export

test('More › Export CSV carries both calendars, each row saying which', async () => {
  const { app, page } = await start()
  await toggle(page).click()
  await showing(page, 'funded')
  const dir = mkdtempSync(join(tmpdir(), 'tn-book-csv-'))
  const file = join(dir, 'both.csv')
  try {
    await app.evaluate(({ dialog }, path) => {
      dialog.showSaveDialog = (async () => ({ canceled: false, filePath: path })) as unknown as typeof dialog.showSaveDialog
    }, file)
    await page.getByTestId('trades-more').click()
    await page.getByRole('menuitem', { name: 'Export CSV' }).click()
    await expect(page.locator('.toast').filter({ hasText: 'Exported 3 entries from both calendars' })).toBeVisible()
    const lines = readFileSync(file, 'utf8').slice(1).split('\r\n').filter(Boolean)
    const header = lines[0]!.split(',')
    expect(header.slice(0, 5)).toEqual(['entry id', 'day', 'weekday', 'kind', 'calendar'])
    const calendars = lines.slice(1).map((line) => line.split(',')[4])
    expect(calendars.sort()).toEqual(['Eval', 'Eval', 'Funded'])
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

// ---------------------------------------------------------------- 10. the switch itself, and motion

/** What the knob wears: how far its gold-to-green is faded in, and what that is. */
const metal = (page: Page): Promise<{ opacity: number; image: string }> =>
  toggle(page)
    .locator('.book-knob')
    .evaluate((element) => {
      const style = getComputedStyle(element, '::before')
      return { opacity: Number(style.opacity), image: style.backgroundImage }
    })

/** The flourish of a flip to Funded, as it is in the page right now. */
const flourish = (page: Page): Promise<{ shine: number; glints: number }> =>
  toggle(page).evaluate((element) => ({ shine: element.querySelectorAll('.book-shine').length, glints: element.querySelectorAll('.book-glint').length }))

/** Click the switch and, in the same breath, say what it set going: every animation by name, and when the last of them ends (ms). */
const flipAndLook = (page: Page): Promise<{ names: string[]; ends: number }> =>
  page.evaluate(async () => {
    const button = document.querySelector<HTMLElement>('[data-testid="book-switch"]')!
    button.click()
    // The click is a React event: what it draws is in the page a moment later, before the next frame.
    await new Promise((resolve) => queueMicrotask(() => resolve(null)))
    await new Promise((resolve) => requestAnimationFrame(() => resolve(null)))
    const running = button.getAnimations({ subtree: true })
    return {
      names: running.filter((animation) => animation instanceof CSSAnimation).map((animation) => (animation as CSSAnimation).animationName),
      ends: Math.max(0, ...running.map((animation) => Number(animation.effect!.getComputedTiming().endTime)))
    }
  })

test('the switch is minuscule, first in the strip; Eval is plain, Funded is gold to green', async () => {
  const { page } = await start()
  const box = (await toggle(page).boundingBox())!
  expect(box.height).toBeLessThanOrEqual(28)
  expect(box.height).toBeGreaterThanOrEqual(22)
  expect(box.width).toBeLessThanOrEqual(100)
  // No taller than the tabs it sits beside, and before them.
  const tab = (await viewTab(page, 'calendar').boundingBox())!
  expect(box.height).toBeLessThanOrEqual(tab.height)
  expect(box.x + box.width).toBeLessThanOrEqual(tab.x)
  expect(await page.getByTestId('trades-strip').evaluate((strip) => (strip.firstElementChild as HTMLElement).dataset.testid)).toBe('book-switch')
  // Both words fit their side whole.
  for (const side of await toggle(page).locator('.book-side').all()) {
    const [words, room] = await side.evaluate((element) => {
      const range = document.createRange()
      range.selectNodeContents(element)
      return [range.getBoundingClientRect().width, element.getBoundingClientRect().width]
    })
    expect(words).toBeLessThan(room)
  }

  const glow = (): Promise<string> => toggle(page).evaluate((element) => getComputedStyle(element).boxShadow)
  const accent = (): Promise<string> => trades(page).evaluate((element) => getComputedStyle(element).getPropertyValue('--book'))
  expect((await metal(page)).opacity).toBe(0)
  const plain = { glow: await glow(), accent: await accent() }
  await toggle(page).click()
  await showing(page, 'funded')
  await expect.poll(async () => (await metal(page)).opacity).toBe(1)
  expect((await metal(page)).image).toContain('linear-gradient')
  expect(await accent()).not.toBe(plain.accent)
  await expect.poll(glow).not.toBe(plain.glow)
  // And the same size as before.
  expect((await toggle(page).boundingBox())!).toEqual(box)
  await toggle(page).click()
  await showing(page, 'eval')
  await expect.poll(async () => (await metal(page)).opacity).toBe(0)
  expect(await accent()).toBe(plain.accent)
})

test('flipping back to Eval, the metal fades out as it is: gold to green on its first frame in every theme, never the app’s accent', async () => {
  const { page } = await start()
  /** The gradients and rings of the pill's two metal layers. */
  const wears = (): Promise<string[]> =>
    toggle(page).evaluate((element) =>
      ['.book-knob', '.book-track'].flatMap((part) => {
        const style = getComputedStyle(element.querySelector(part)!, '::before')
        return [style.backgroundImage, style.boxShadow]
      })
    )
  for (const theme of ['Charcoal', 'Midnight', 'Paper'] as const) {
    await setTheme(page, theme)
    await toggle(page).click()
    await showing(page, 'funded')
    await expect.poll(async () => (await metal(page)).opacity).toBe(1)
    const rest = await wears()
    await flipAndLook(page)
    // Still fading, or already gone: what it wears while it goes is what it wore at rest.
    expect(await wears(), theme).toEqual(rest)
    await showing(page, 'eval')
    await expect.poll(async () => (await metal(page)).opacity).toBe(0)
  }
})

test('the knob springs and the view fades up once; a flip to Funded lights the pill for a moment, a flip to Eval does not; then nothing runs, also on coming back to the tab', async () => {
  const { page } = await start()
  const knob = toggle(page).locator('.book-knob')
  expect(await knob.evaluate((element) => getComputedStyle(element).transitionTimingFunction)).toContain('cubic-bezier(0.34, 1.56, 0.5, 1)')
  const slide = await knob.evaluate((element) => getComputedStyle(element).transitionDuration.split(', ').map((time) => parseFloat(time) * 1000)[0]!)
  expect(slide).toBeGreaterThanOrEqual(300)
  expect(slide).toBeLessThanOrEqual(420)
  // Opening on Eval, or a restart, lights nothing.
  expect(await flourish(page)).toEqual({ shine: 0, glints: 0 })

  const fades = await page.evaluate(() => {
    document.querySelector<HTMLElement>('[data-testid="book-switch"]')!.click()
    return document
      .getElementById('trades-view')!
      .getAnimations()
      .map((animation) => animation.id)
  })
  expect(fades).toEqual(['book-fade'])
  await showing(page, 'funded')
  await page.waitForTimeout(700)
  expect(await flourish(page)).toEqual({ shine: 0, glints: 0 })
  expect(await idleFor(page)).toEqual({ setInterval: 0, setTimeout: 0, requestAnimationFrame: 0, animations: 0 })

  // Back to Eval: the knob slides, and that is all.
  const calm = await flipAndLook(page)
  await showing(page, 'eval')
  expect(calm.names).toEqual([])
  expect(await flourish(page)).toEqual({ shine: 0, glints: 0 })
  await page.waitForTimeout(500)

  // To Funded: one shimmer and a few glints, over inside 600 ms, and gone from the page.
  const lit = await flipAndLook(page)
  await showing(page, 'funded')
  expect(lit.names.filter((name) => name === 'book-shine')).toHaveLength(1)
  const glints = lit.names.filter((name) => name === 'book-glint').length
  expect(glints).toBeGreaterThanOrEqual(3)
  expect(glints).toBeLessThanOrEqual(8)
  expect(lit.ends).toBeLessThanOrEqual(600)
  await page.waitForTimeout(700)
  expect(await flourish(page)).toEqual({ shine: 0, glints: 0 })

  // Away to Notes and back, still on Funded: nothing plays again.
  await page.getByTestId('tab-notes').click()
  await expect(trades(page)).toBeHidden()
  await page.getByTestId('tab-trades').click()
  await showing(page, 'funded')
  expect(await flourish(page)).toEqual({ shine: 0, glints: 0 })
  expect(await toggle(page).evaluate((element) => element.getAnimations({ subtree: true }).length)).toBe(0)

  // Two quick clicks: back on Eval, and the light goes out with it.
  await toggle(page).click()
  await showing(page, 'eval')
  await page.evaluate(() => {
    const button = document.querySelector<HTMLElement>('[data-testid="book-switch"]')!
    button.click()
    setTimeout(() => button.click(), 80)
  })
  await page.waitForTimeout(150)
  await showing(page, 'eval')
  expect(await flourish(page)).toEqual({ shine: 0, glints: 0 })
})

test('with Reduced motion the flip is instant both ways: the colours change, nothing slides, shimmers or pops', async () => {
  const { page } = await start()
  await setMotion(page, 'Reduced')
  await page.evaluate(() => {
    const w = window as unknown as { __bookFades: string[] }
    w.__bookFades = []
    const original = Element.prototype.animate
    Element.prototype.animate = function (this: Element, ...args: Parameters<Element['animate']>) {
      const made = original.apply(this, args)
      queueMicrotask(() => w.__bookFades.push(made.id || '(no id)'))
      return made
    }
  })
  const eased = await toggle(page).evaluate((element) =>
    [element, ...element.querySelectorAll('*')].flatMap((part) =>
      ['', '::before'].map((pseudo) => {
        const style = getComputedStyle(part, pseudo || undefined)
        const longest = Math.max(...`${style.transitionDuration}, ${style.animationDuration}`.split(', ').map(parseFloat))
        return { animation: style.animationName, seconds: longest }
      })
    )
  )
  for (const part of eased) {
    expect(part.animation).toBe('none')
    expect(part.seconds).toBeLessThan(0.0001)
  }
  const knob = toggle(page).locator('.book-knob')
  const home = (await knob.boundingBox())!.x

  // To Funded: there at once, in its colours, with no flourish drawn at all.
  const there = await flipAndLook(page)
  expect(there).toEqual({ names: [], ends: 0 })
  expect(await flourish(page)).toEqual({ shine: 0, glints: 0 })
  expect((await metal(page)).opacity).toBe(1)
  expect((await knob.boundingBox())!.x).toBeGreaterThan(home + 30)
  await showing(page, 'funded')
  await expect(monthFigure(page)).toHaveText('+$500')
  // And back.
  const back = await flipAndLook(page)
  expect(back).toEqual({ names: [], ends: 0 })
  expect((await metal(page)).opacity).toBe(0)
  expect((await knob.boundingBox())!.x).toBe(home)
  await showing(page, 'eval')
  await expect(monthFigure(page)).toHaveText('+$100')
  expect(await page.evaluate(() => document.getElementById('trades-view')!.getAnimations().length)).toBe(0)
  await page.waitForTimeout(300)
  expect(await page.evaluate(() => (window as unknown as { __bookFades: string[] }).__bookFades.filter((id) => id === 'book-fade'))).toEqual([])
  expect(await idleFor(page, 700)).toMatchObject({ animations: 0 })
})

// ---------------------------------------------------------------- 11. widths, themes, cursors

/** Everything in the trade page's bar lies wholly inside the window, up to its last button, and that one can be clicked. */
async function barFits(page: Page, what: string): Promise<void> {
  const out = await page.locator('.trade-bar').evaluate((bar) => {
    const wide = document.documentElement.clientWidth
    const past = [...bar.querySelectorAll('button, .book-tag')]
      .map((each) => ({ name: each.textContent || each.getAttribute('aria-label'), box: each.getBoundingClientRect() }))
      .filter(({ box }) => box.right > wide || box.left < 0)
      .map(({ name, box }) => `${name} ends at ${Math.round(box.right)} of ${wide}`)
    const more = bar.querySelector('[data-testid="entry-menu"]')!.getBoundingClientRect()
    const top = document.elementFromPoint(more.right - 2, more.top + more.height / 2)
    return { past, more: top?.closest('[data-testid="entry-menu"]') != null }
  })
  expect(out, what).toEqual({ past: [], more: true })
}

test('a narrow window: the trade’s bar keeps its star, its bin and its ⋯ inside, on a day of eleven trades and going through it', async () => {
  const WEDNESDAY = '2026-11-18'
  const day = Array.from({ length: 11 }, (_, index) => scoredTrade('', index % 2 ? -50 : 100, index % 2 ? -5_000 : 10_000, { day: WEDNESDAY, entryMin: 9 * 60 + 31 + index * 5, instrument: 'MES', direction: 'long', book: 'funded' as const }))
  const said = blankEntry({ rawText: 'one more, by hand', day: WEDNESDAY, instrument: 'MES', direction: 'short', entryMin: 11 * 60, book: 'funded' })
  const { app, page } = await start([...day, said])
  await toggle(page).click()
  await showing(page, 'funded')
  await setWindowSize(app, page, 420, 860)
  await dayCell(page, WEDNESDAY).click()
  await dayPage(page).getByTestId('day-card-open').nth(10).click()
  const position = page.locator('.trade-bar').getByTestId('trade-position')
  await expect(position).toHaveText('Trade 11 of 11')
  await expect(entryPage(page).getByTestId('page-back')).toHaveText('Wed Nov 18')
  for (const width of [420, 480, 520, 521, 600]) {
    await setWindowSize(app, page, width, 860)
    await barFits(page, `trade at ${width}`)
  }
  await setWindowSize(app, page, 420, 860)
  // One that is no trade of the count says what it is in the same place.
  await page.keyboard.press('Alt+ArrowRight')
  await expect(position).toHaveText('Said only')
  await expect(position).toBeVisible()
  await barFits(page, 'said only at 420')
  await page.keyboard.press('Alt+ArrowLeft')
  await expect(position).toHaveText('Trade 11 of 11')

  // A write that failed: "Try again" is in the window too.
  const failSaves = (value: boolean): Promise<void> => app.evaluate((_electron, on) => void ((globalThis as unknown as { __tnTest: { testHooks: { failSaves: boolean } } }).__tnTest.testHooks.failSaves = on), value)
  await failSaves(true)
  await entryPage(page).getByTestId('entry-star').click()
  await expect(page.getByTestId('entry-saved')).toHaveAttribute('data-state', 'failed')
  for (const width of [420, 521, 560, 600]) {
    await setWindowSize(app, page, width, 860)
    await barFits(page, `not saved at ${width}`)
    await expect(page.getByTestId('entry-retry')).toBeVisible()
  }
  await failSaves(false)
  await setWindowSize(app, page, 420, 860)
  // The app tries again by itself as well, and may have been quicker: then there is nothing left to press.
  await page.getByTestId('entry-retry').click({ timeout: 2000 }).catch(() => undefined)
  await expect(page.getByTestId('entry-saved')).toHaveAttribute('data-state', 'saved')
  await expect(entryPage(page).getByTestId('entry-book')).toBeVisible()

  // The bin's neighbour is the only way to "Move to Eval" and to going through the day.
  await entryPage(page).getByTestId('entry-menu').click()
  await expect(page.getByRole('menuitem', { name: 'Move to Eval' })).toBeVisible()
  await page.getByRole('menuitem', { name: 'Go through the 11 trades without notes' }).click()
  await expect(position).toHaveText('Going through the day · 1 of 11')
  for (const width of [420, 500, 521, 530, 560, 583, 600, 640, 700]) {
    await setWindowSize(app, page, width, 860)
    await barFits(page, `walk at ${width}`)
  }
})

test('420 px: nothing scrolls sideways with the switch and the four tabs; each theme gives each calendar its own accent, never gain or loss; one cursor family', async () => {
  const { app, page } = await start()
  await setWindowSize(app, page, 420, 860)
  for (const book of ['eval', 'funded'] as const) {
    if ((await toggle(page).getAttribute('data-book')) !== book) await toggle(page).click()
    await showing(page, book)
    // The flourish of the flip never widens the window. Its shimmer starts left of the pill, clipped by
    // it, so where every element sits is measured once the flourish is out of the page (600 ms).
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), book).toBe(0)
    await expect(toggle(page).locator('.book-shine, .book-glint')).toHaveCount(0)
    for (const view of ['calendar', 'log', 'stats', 'study'] as const) {
      await viewTab(page, view).click()
      await expect(viewTab(page, view)).toHaveAttribute('aria-selected', 'true')
      await expect(toggle(page)).toBeInViewport()
      for (const other of ['calendar', 'log', 'stats', 'study'] as const) await expect(viewTab(page, other)).toBeInViewport()
      expect(await noSidewaysScroll(page), `${book} ${view}`).toEqual([])
    }
    await viewTab(page, 'calendar').click()
    await dayCell(page, FRIDAY).click()
    await expect(dayPage(page)).toBeVisible()
    await expect(dayPage(page).getByTestId('day-book')).toBeVisible()
    expect(await noSidewaysScroll(page), `${book} day page`).toEqual([])
    await dayPage(page).getByTestId('day-card-open').first().click()
    await expect(entryPage(page)).toBeVisible()
    await expect(entryPage(page).getByTestId('entry-book')).toBeVisible()
    expect(await noSidewaysScroll(page), `${book} trade page`).toEqual([])
    await page.getByTestId('page-back').click()
    await page.getByTestId('page-back').click()
    await expect(dayPage(page)).toHaveCount(0)
  }
  await setWindowSize(app, page, 1040, 900)

  /** A colour as the page paints it, as [r, g, b]. */
  const painted = (colour: string): Promise<number[]> =>
    page.evaluate((value) => {
      const canvas = document.createElement('canvas')
      canvas.width = canvas.height = 1
      const context = canvas.getContext('2d')!
      context.fillStyle = value
      context.fillRect(0, 0, 1, 1)
      return Array.from(context.getImageData(0, 0, 1, 1).data.slice(0, 3))
    }, colour)
  const token = (name: string): Promise<string> =>
    page.evaluate((variable) => {
      const probe = document.createElement('div')
      probe.style.color = `var(${variable})`
      document.querySelector('[data-testid="trades"]')!.append(probe)
      const value = getComputedStyle(probe).color
      probe.remove()
      return value
    }, name)
  const knobColour = async (): Promise<number[]> => painted(await toggle(page).locator('.book-knob').evaluate((element) => getComputedStyle(element).backgroundColor))
  for (const theme of ['Charcoal', 'Midnight', 'Paper'] as const) {
    await setTheme(page, theme)
    const gain = await painted(await token('--gain'))
    const loss = await painted(await token('--loss'))
    if ((await toggle(page).getAttribute('data-book')) !== 'eval') await toggle(page).click()
    await showing(page, 'eval')
    await page.waitForTimeout(450)
    const evalKnob = await knobColour()
    await toggle(page).click()
    await showing(page, 'funded')
    await page.waitForTimeout(450)
    const fundedKnob = await knobColour()
    expect(evalKnob, theme).not.toEqual(fundedKnob)
    for (const knob of [evalKnob, fundedKnob]) {
      expect(knob, theme).not.toEqual(gain)
      expect(knob, theme).not.toEqual(loss)
    }
  }

  // No system cursor over the switch: it is the app's own hand, like every button.
  const strays = (): Promise<string[]> =>
    page.evaluate(() =>
      Array.from(document.querySelectorAll<HTMLElement>('[data-testid="book-switch"], [data-testid="book-switch"] *'))
        .filter((element) => ['auto', 'default', 'pointer', 'text', 'grab', 'grabbing'].includes(getComputedStyle(element).cursor))
        .map((element) => `${element.tagName.toLowerCase()}.${String(element.className)}`)
    )
  await toggle(page).hover()
  expect(await strays()).toEqual([])
  const hand = await page.evaluate(() => {
    const probe = document.createElement('div')
    probe.style.cursor = 'var(--cursor-pointer)'
    document.body.append(probe)
    const value = getComputedStyle(probe).cursor
    probe.remove()
    return value
  })
  expect(await toggle(page).evaluate((element) => getComputedStyle(element).cursor)).toBe(hand)
})
