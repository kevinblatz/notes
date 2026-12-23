/**
 * The import (IMPORT.md 5.1 as changed by DAY.md 4.1, 5.10 and 5.11) on the made-up Tradesyncer
 * files under tests/fixtures/tradesyncer: he drops the copier's file and the day's trades are
 * there, on every account, exact.
 *
 * A dropped four-account file reviewed (accounts, lines and totals equal to the engine's own plan
 * for the same file) and imported (four accounts with their platform names, every entry's prices,
 * minutes and legs, the toast, the day's page), Undo and Ctrl+Z, the same file again; the page of
 * 100 rows that starts inside a trade, and two pages together; the leader's own file with "Also
 * on" ticked; an entry he typed first; a file that is not an export; fees per side; what is new in
 * Downloads, read through its id, dismissed; the clock switched from the sheet; narrow windows,
 * the three themes, the keyboard alone, and nothing left running.
 *
 * Every check of a change reads what is STORED as well as what is shown. Every account, order and
 * price is made up.
 */
import { mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import type { ElectronApplication, Locator, Page } from '@playwright/test'
import { defaultJournalConfig } from '@shared/trades/defaults'
import { fileNet, leadOf, newAccountsFor, parseFile, planImport, platformName, type ImportPlan, type ParsedFile } from '@shared/trades/import'
import type { Account, Entry, EntryData, JournalConfig } from '@shared/trades/types'
import { clock, price } from '../../src/renderer/src/trades/format'
import { expect, test } from './fixtures'
import { launch, removeDataDir, setWindowSize, type Launched } from './launch'
import { A1, market, text as csvText } from '../unit/trades/made-files'
import { accountOf, blankEntry, boxInput, noSidewaysScroll, openCalendar, seedJournal, storedConfig, storedDays, storedLog, storedTrash, tabNotes, tabTrades, trades, drawnMoney, type JournalHandle } from './trades-helpers'

interface Handle extends JournalHandle {
  setNow: (ms: number) => void
  shortcuts: { trigger: (id: string) => boolean }
}

const CHICAGO = 'America/Chicago'
const NEW_YORK = 'America/New_York'
/** Wednesday 18 November 2026, 16:00 in Chicago: the afternoon after the fixture day's session. */
const WEDNESDAY_AFTERNOON = Date.UTC(2026, 10, 18, 22, 0)
const DAY = '2026-11-18'
const SIZE = { width: 960, height: 900 }

const live: Launched[] = []
const dirs = new Set<string>()

test.afterEach(async () => {
  for (const ctx of live.splice(0)) await ctx.quit()
  for (const dir of dirs) {
    if (dir.includes('tn-e2e-')) removeDataDir(dir)
    else rmSync(dir, { recursive: true, force: true })
  }
  dirs.clear()
})

/** The two channels of the Downloads offer, as the window has them. */
interface ImportBridge {
  tn: {
    listImportFiles: () => Promise<Array<{ id: string; name: string; size: number; modifiedAt: number }>>
    readImportFile: (id: string) => Promise<{ name: string; text: string } | null>
  }
}

const setNow = (app: ElectronApplication, ms: number): Promise<void> => app.evaluate((_electron, at) => (globalThis as unknown as { __tnTest: Handle }).__tnTest.setNow(at), ms)
const fixture = (name: string): string => readFileSync(resolve(__dirname, '../fixtures/tradesyncer', name), 'utf8')

interface Start {
  /** The journal's clock (a new journal starts on it). */
  zone?: string
  /** This computer's clock. */
  computer?: string
  now?: number
  entries?: EntryData[]
  config?: Partial<JournalConfig>
  /** A journal as 0.2.0 left it: on New York time, its clock never compared with the computer's. */
  old?: boolean
  /** A folder that stands for Downloads. */
  downloads?: string
  size?: { width: number; height: number }
}

/** The app on the calendar of a journal on `zone` (Chicago unless said), on a computer in Chicago. */
async function start(options: Start = {}): Promise<Launched> {
  const env: Record<string, string> = { TZ: options.computer ?? CHICAGO }
  if (options.downloads) env.TRADING_NOTES_DOWNLOADS_DIR = options.downloads
  const ctx = await launch({ size: options.size ?? SIZE, env })
  live.push(ctx)
  dirs.add(ctx.dataDir)
  await setNow(ctx.app, options.now ?? WEDNESDAY_AFTERNOON)
  const zone = options.old ? NEW_YORK : options.zone ?? CHICAGO
  // A new journal starts on this clock (the call the window makes when the tab is first shown), before anything is seeded.
  await ctx.page.evaluate((clock) => (window as unknown as { tn: { loadJournal: (zone?: string) => Promise<unknown> } }).tn.loadJournal(clock), zone)
  // Without a zone the defaults are the New York base, with no `clockChecked`: what an existing journal holds.
  const config = options.old ? { profile: defaultJournalConfig().profile, ...options.config } : options.config
  if (options.entries || config) await seedJournal(ctx.app, options.entries ?? [], config)
  await openCalendar(ctx.page, { newJournalClock: zone })
  return ctx
}

const sheet = (page: Page): Locator => page.getByTestId('import-sheet')
const lines = (page: Page): Locator => sheet(page).getByTestId('import-line')
const runButton = (page: Page): Locator => sheet(page).getByTestId('import-run')
const dayPage = (page: Page): Locator => page.getByTestId('day-page')
const toast = (page: Page): Locator => page.locator('.toast')
const announcer = (page: Page): Locator => page.locator('.app > .sr-only[aria-live="polite"]')

/**
 * After Import: the day's page shows what came in. The import's toast ended when that page was
 * shown (its Undo never sits beside the day's own, nor over other pages), its words said aloud.
 */
async function importedTo(page: Page, words: string): Promise<void> {
  await expect(dayPage(page)).toBeVisible()
  await expect(toast(page)).toHaveCount(0)
  await expect(announcer(page)).toHaveText(words)
}

/** The sheet is in and has finished sliding in (a box measured mid-slide pokes past the edge). */
async function settled(page: Page): Promise<void> {
  await expect(sheet(page)).toBeVisible()
  await sheet(page).evaluate((el) => Promise.all(el.getAnimations({ subtree: true }).map((animation) => animation.finished)))
}

interface Dropped {
  name: string
  text: string
  type?: string
  lastModified?: number
}

/** Drop files on the Trades tab, as from the file manager. */
async function drop(page: Page, files: Dropped[], on = '[data-testid="trades"]'): Promise<void> {
  await page.evaluate(
    ({ given, selector }) => {
      const transfer = new DataTransfer()
      for (const file of given) transfer.items.add(new File([file.text], file.name, { type: file.type ?? 'text/csv', lastModified: file.lastModified ?? 0 }))
      const target = document.querySelector(selector)!
      target.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: transfer }))
      target.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: transfer }))
    },
    { given: files, selector: on }
  )
}

async function dropFixture(page: Page, file: string, name = 'orders_history_1.csv'): Promise<void> {
  await drop(page, [{ name, text: fixture(file) }])
  await settled(page)
}

/** The engine's own plan for these files against a journal, with the new accounts the sheet would add (by platform name). */
function enginePlan(files: string[], config: JournalConfig, entries: Entry[] = []): { plan: ImportPlan; accounts: Account[]; config: JournalConfig } {
  const parsed: ParsedFile[] = files.map((file) => {
    const read = parseFile(fixture(file), { name: file, zone: config.profile.timeZone })
    if ('error' in read) throw new Error(read.error)
    return read
  })
  let n = 0
  const newId = (): string => `test-id-${String(++n).padStart(6, '0')}`
  const first = planImport(parsed, { entries, config }, { now: WEDNESDAY_AFTERNOON, newId })
  const names = first.accounts.filter((account) => account.accountId === null).map((account) => account.name).sort()
  const accounts = newAccountsFor(names, config, { newId })
  const plan = planImport(parsed, { entries, config }, { now: WEDNESDAY_AFTERNOON, newId, accounts })
  return { plan, accounts, config: { ...config, accounts: [...config.accounts, ...accounts] } }
}

/** A leg's account as the platform names it, so two journals with different account ids can be compared. */
const platformOf = (accountId: string | null, config: JournalConfig): string => config.accounts.find((account) => account.id === accountId)?.platformIds?.[0] ?? `(${accountId})`

/** The numbers an import writes on an entry, with each leg named by its platform account. */
function numbers(data: EntryData, config: JournalConfig): unknown {
  return {
    day: data.day,
    entryMin: data.entryMin,
    exitMin: data.exitMin,
    instrument: data.instrument,
    direction: data.direction,
    entryPrice: data.entryPrice,
    exitPrice: data.exitPrice,
    stopPrice: data.stopPrice,
    targetPrice: data.targetPrice,
    contracts: data.contracts,
    legs: data.legs.map((leg) => ({ account: platformOf(leg.accountId, config), contracts: leg.contracts, netCents: leg.netCents, netFrom: leg.netFrom, feesCents: leg.feesCents, status: leg.status })).sort((a, b) => (a.account < b.account ? -1 : 1)),
    source: data.imported?.source,
    contract: data.imported?.contract,
    tIn: data.imported?.tIn,
    tOut: data.imported?.tOut,
    keys: data.imported?.trades.map((trade) => `${trade.account}|${trade.key}`).sort()
  }
}

const byTime = (entries: Entry[]): Entry[] => [...entries].sort((a, b) => (a.data.imported?.tIn ?? 0) - (b.data.imported?.tIn ?? 0))

/** Timers, frame requests and running animations in the window over `ms` of doing nothing. */
async function idleActivity(page: Page, ms = 2500): Promise<{ setInterval: number; setTimeout: number; requestAnimationFrame: number; running: number }> {
  await page.evaluate(() => {
    const w = window as unknown as Record<string, unknown> & { __idle?: { counts: Record<string, number>; restore: () => void } }
    const counts: Record<string, number> = { setInterval: 0, setTimeout: 0, requestAnimationFrame: 0 }
    const originals: Record<string, unknown> = {}
    for (const name of Object.keys(counts)) {
      const original = w[name] as (...args: unknown[]) => unknown
      originals[name] = original
      w[name] = (...args: unknown[]) => {
        counts[name]! += 1
        return original.apply(window, args)
      }
    }
    w.__idle = { counts, restore: () => Object.assign(w, originals) }
  })
  await page.waitForTimeout(ms)
  return page.evaluate(() => {
    const idle = (window as unknown as { __idle: { counts: Record<string, number>; restore: () => void } }).__idle
    idle.restore()
    return {
      setInterval: idle.counts.setInterval ?? 0,
      setTimeout: idle.counts.setTimeout ?? 0,
      requestAnimationFrame: idle.counts.requestAnimationFrame ?? 0,
      running: document.getAnimations().filter((animation) => animation.playState === 'running').length
    }
  })
}

// ---------------------------------------------------------------- the four-account day

test('a dropped four-account file: the review equals the engine’s plan; Import stores four accounts and every trade exactly, says so and opens the day; Undo, Ctrl+Z and the same file again', { tag: '@mac' }, async () => {
  const { app, page } = await start()
  const expected = enginePlan(['day-four-accounts.csv'], defaultJournalConfig(CHICAGO, WEDNESDAY_AFTERNOON))
  expect(expected.plan.entries).toHaveLength(8)

  await dropFixture(page, 'day-four-accounts.csv')
  await expect(sheet(page).getByTestId('import-source')).toHaveText('Tradesyncer orders · 4 accounts · Wed Nov 18')
  await expect(sheet(page).getByTestId('import-sum')).toHaveText('+$1,017.50 before fees')
  await expect(sheet(page).getByTestId('import-tally')).toHaveText('8 trades · 4 W 3 L 1 BE')
  await expect(sheet(page).getByTestId('import-warnings')).toHaveCount(0)
  // Enter is Import from the start.
  await expect(runButton(page)).toBeFocused()
  await expect(runButton(page)).toHaveText('Import 8 tradesEnter')

  // The accounts the file names, new to the journal: a short name each, the platform's name beside it.
  await expect(sheet(page).getByRole('heading', { name: '4 accounts in this file are new' })).toBeVisible()
  const accountRows = sheet(page).getByTestId('import-account')
  await expect(accountRows).toHaveCount(4)
  for (const [index, account] of expected.accounts.entries()) {
    await expect(accountRows.nth(index).getByTestId('import-account-name')).toHaveValue(`Eval ${index + 1}`)
    await expect(accountRows.nth(index)).toContainText(account.platformIds![0]!)
    await expect(accountRows.nth(index).getByRole('textbox', { name: `Name for ${account.platformIds![0]!}` })).toBeVisible()
  }
  await expect(sheet(page).getByTestId('import-also')).toHaveCount(0)

  // The trades, in time order: each line is the engine's.
  await expect(lines(page)).toHaveCount(8)
  await expect(sheet(page).getByRole('heading', { name: 'The trades · all new' })).toBeVisible()
  for (const [index, planned] of expected.plan.entries.entries()) {
    const line = lines(page).nth(index)
    const net = planned.trades.reduce((sum, trade) => sum + fileNet(trade, expected.config.profile)!, 0)
    expect(net).toBe(planned.line.grossCents)
    await expect(line).toHaveAttribute('data-action', 'new')
    await expect(line.locator('.import-line-time')).toHaveText(clock(planned.line.minutes))
    await expect(line.locator('.import-line-what')).toHaveText(`${planned.line.direction === 'long' ? 'Long' : 'Short'}${planned.line.qty} ${planned.line.market}`)
    await expect(line.locator('.import-line-prices')).toHaveText(`${price(planned.line.entry)} →  to ${price(planned.line.exit!)}`)
    await expect(line.locator('.import-line-money')).toHaveText(drawnMoney(net))
    await expect(line.getByTestId('import-line-box')).toBeChecked()
  }
  await expect(lines(page).first().locator('.import-line-time')).toHaveText('8:35')

  // Each account's total as the file has it, and the sum.
  const totals = sheet(page).getByTestId('import-total')
  await expect(totals).toHaveCount(4)
  const sortedTotals = [...expected.plan.totals].sort((a, b) => (a.account < b.account ? -1 : 1))
  for (const [index, total] of sortedTotals.entries()) {
    await expect(totals.nth(index)).toHaveText(`Eval ${index + 1}${total.account}${total.trades} trades${drawnMoney(total.grossCents!)}`)
  }
  expect(sortedTotals.map((total) => total.grossCents)).toEqual([25625, 25375, 25375, 25375])
  await expect(sheet(page).getByTestId('import-total-sum')).toHaveText('All 4 accounts+$1,017.50')

  // A name of his own, and a firm for all: the names he did not type follow the firm.
  await accountRows.nth(1).getByTestId('import-account-name').fill('the big one')
  await sheet(page).getByTestId('import-accounts-firm').fill('Apex')
  await expect(accountRows.nth(0).getByTestId('import-account-name')).toHaveValue('Apex Eval 1')
  await expect(accountRows.nth(1).getByTestId('import-account-name')).toHaveValue('the big one')
  await expect(totals.nth(2)).toContainText('Apex Eval 3')
  // Nothing is stored before Import.
  expect(await storedLog(app)).toEqual([])
  expect((await storedConfig(app)).accounts).toEqual([])

  // Enter in a box is Import.
  await page.keyboard.press('Enter')
  await expect(sheet(page)).toHaveCount(0)
  await importedTo(page, '8 trades imported for Wed Nov 18')

  // Stored: the four accounts with their platform names…
  await expect.poll(async () => (await storedLog(app)).length).toBe(8)
  const config = await storedConfig(app)
  expect(config.accounts.map((account) => [account.name, account.firm, account.kind, account.platformIds, account.archived])).toEqual([
    ['Apex Eval 1', 'Apex', 'evaluation', ['APEX-000000-01'], false],
    ['the big one', 'Apex', 'evaluation', ['APEX-000000-02'], false],
    ['Apex Eval 3', 'Apex', 'evaluation', ['APEX-000000-03'], false],
    ['Apex Eval 4', 'Apex', 'evaluation', ['APEX-000000-04'], false]
  ])
  // …and every entry: prices, minutes, a leg per account with the file's money, the import mark.
  const stored = byTime(await storedLog(app))
  for (const [index, planned] of expected.plan.entries.entries()) {
    const data = stored[index]!.data
    expect(numbers(data, config), `trade ${index + 1}`).toEqual(numbers(planned.data, expected.config))
    expect(data.day).toBe(DAY)
    expect(data.kind).toBe('trade')
    expect(data.legs).toHaveLength(4)
    expect(data.legs.every((leg) => leg.netFrom === 'file' && leg.accountId !== null)).toBe(true)
    expect(data.imported?.source).toBe('tradesyncer')
    expect(data.rawText).toBe('')
  }
  // By hand, from the fixture's own table: trade 2, a short from 6915.50 to 6913.00 at 8:44, the copies a tick away.
  expect(stored[1]!.data).toMatchObject({ entryMin: 8 * 60 + 44, exitMin: 8 * 60 + 47, direction: 'short', instrument: 'MES', entryPrice: 691550, exitPrice: 691300, contracts: 5 })
  expect(stored[1]!.data.legs.map((leg) => leg.netCents).sort()).toEqual([5625, 5625, 5625, 6250])
  expect(stored[0]!.data.stopPrice).toBe(689800)

  // A trade opened from the day and back: no toast followed. Ctrl+Z on the day's page: the trades are gone from everywhere he looks; the accounts stay.
  await dayPage(page).getByTestId('day-card-open').first().click()
  await expect(page.locator('.trades-page[data-page="entry"]')).toBeVisible()
  await expect(toast(page)).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(dayPage(page)).toBeVisible()
  await page.locator('.trades-page').last().focus()
  await page.keyboard.press('Control+z')
  await expect.poll(async () => (await storedLog(app)).length).toBe(0)
  expect((await storedConfig(app)).accounts).toHaveLength(4)
  expect((await storedTrash(app)).length).toBe(8)

  // Again: the accounts are known now, so nothing is asked. Ctrl+Z takes this one back.
  await dropFixture(page, 'day-four-accounts.csv')
  await expect(sheet(page).getByTestId('import-accounts')).toHaveCount(0)
  await expect(lines(page)).toHaveCount(8)
  await page.keyboard.press('Enter')
  await expect(sheet(page)).toHaveCount(0)
  await expect.poll(async () => (await storedLog(app)).length).toBe(8)
  await page.locator('.trades-page').last().focus()
  await page.keyboard.press('Control+z')
  await expect.poll(async () => (await storedLog(app)).length).toBe(0)
  expect((await storedConfig(app)).accounts).toHaveLength(4)

  // Once more, to stay; then the same file again: everything is already here and nothing is written.
  await dropFixture(page, 'day-four-accounts.csv')
  await page.keyboard.press('Enter')
  await expect.poll(async () => (await storedLog(app)).length).toBe(8)
  await expect(sheet(page)).toHaveCount(0)
  const before = JSON.stringify(await storedLog(app))
  await dropFixture(page, 'day-four-accounts.csv')
  await expect(lines(page)).toHaveCount(8)
  for (const index of [0, 3, 7]) {
    await expect(lines(page).nth(index)).toHaveAttribute('data-action', 'same')
    await expect(lines(page).nth(index).getByTestId('import-line-note')).toHaveText('Already here')
    await expect(lines(page).nth(index).getByTestId('import-line-box')).toHaveCount(0)
  }
  await expect(sheet(page).getByTestId('import-tally')).toContainText('all already here')
  await expect(runButton(page)).toHaveCount(0)
  await expect(sheet(page).getByTestId('import-done')).toBeFocused()
  // With nothing to import, Done is the one button: no Cancel beside it.
  await expect(sheet(page).getByTestId('import-cancel')).toHaveCount(0)
  await page.keyboard.press('Enter')
  await expect(sheet(page)).toHaveCount(0)
  expect(JSON.stringify(await storedLog(app))).toBe(before)
  // No step was made: Ctrl+Z now takes back the import before it, not an empty one.
  await page.locator('.trades-page').last().focus()
  await page.keyboard.press('Control+z')
  await expect.poll(async () => (await storedLog(app)).length).toBe(0)
})

test('the import taken back after his words were placed on its trades: the placing is taken back first, so his words wait in the box, not in the Trash', async () => {
  const { app, page } = await start()
  await dropFixture(page, 'day-four-accounts.csv')
  await page.keyboard.press('Enter')
  await expect(sheet(page)).toHaveCount(0)
  await expect(dayPage(page)).toBeVisible()
  const box = page.getByTestId('day-box')
  await expect(box).toBeFocused()
  const words = 'slept bad. long 6902 off the fvg took the target at 6912. shorted 6915.50 covered 6913.'
  await page.keyboard.type(words)
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('day-answer')).toBeVisible()
  await expect.poll(async () => (await storedLog(app)).filter((entry) => entry.data.rawText !== '').length).toBe(2)
  // No toast of the import beside the day's own Undo line: Ctrl+Z takes back the placing, then the import.
  await expect(toast(page).filter({ hasText: 'trades imported' })).toHaveCount(0)
  await page.locator('.trades-page').last().focus()
  await page.keyboard.press('Control+z')
  await expect.poll(async () => (await storedLog(app)).filter((entry) => entry.data.rawText !== '').length).toBe(0)
  await page.locator('.trades-page').last().focus()
  await page.keyboard.press('Control+z')
  await expect.poll(async () => (await storedLog(app)).length).toBe(0)
  // Nothing of his went with the trades: the write-up is off the day and back in the box.
  await expect(box).toHaveValue(words)
  await expect.poll(async () => (await storedDays(app)).flatMap((record) => record.data.dayNotes?.writeUps ?? [])).toEqual([])
  expect((await storedTrash(app)).every((item) => !item.label.includes('6902'))).toBe(true)
})

// ---------------------------------------------------------------- pages

test('a page of 100 rows that starts inside a trade: the warning in his words, its whole trades imported and nothing made from the cut-off rows; then both pages together', async () => {
  const { app, page } = await start({ now: Date.UTC(2026, 10, 19, 22, 0) })
  const base = defaultJournalConfig(CHICAGO, WEDNESDAY_AFTERNOON)
  const alone = enginePlan(['page-1-of-2.csv'], base)
  expect(alone.plan.completeFrom).toBe(Date.UTC(2026, 10, 19, 14, 35, 10))

  await dropFixture(page, 'page-1-of-2.csv')
  const warnings = sheet(page).getByTestId('import-warning')
  await expect(warnings.first()).toHaveText('This file starts at 8:35. It has exactly 100 orders, where a Tradesyncer export can stop: export the earlier orders too and drop them here.')
  await expect(sheet(page).getByTestId('import-warnings')).not.toContainText('middle of a trade')
  // The trades it does hold are whole and can be imported: the eight from 8:35 on.
  await expect(lines(page)).toHaveCount(8)
  await expect(lines(page).first().locator('.import-line-time')).toHaveText('8:35')
  await expect(sheet(page).getByTestId('import-sum')).toHaveText('+$1,017.50 before fees')
  await page.keyboard.press('Enter')
  await importedTo(page, '8 trades imported for Thu Nov 19')
  await expect.poll(async () => (await storedLog(app)).length).toBe(8)
  let stored = byTime(await storedLog(app))
  let config = await storedConfig(app)
  expect(stored.map((entry) => numbers(entry.data, config))).toEqual(alone.plan.entries.map((planned) => numbers(planned.data, alone.config)))
  // Nothing was made from the rows before 8:35 (the stops of a trade whose entry the page does not hold).
  expect(stored.every((entry) => entry.data.imported!.tIn >= alone.plan.completeFrom!)).toBe(true)
  expect(stored.every((entry) => entry.data.entryMin! >= 8 * 60 + 35)).toBe(true)

  // The next page, dropped together with the first: one review, the two earlier trades new, nothing cut off.
  await drop(page, [
    { name: 'orders_history_1.csv', text: fixture('page-1-of-2.csv') },
    { name: 'orders_history_2.csv', text: fixture('page-2-of-2.csv') }
  ])
  await settled(page)
  await expect(sheet(page).getByTestId('import-warnings')).toHaveCount(0)
  await expect(lines(page)).toHaveCount(10)
  await expect(lines(page).nth(0)).toHaveAttribute('data-action', 'new')
  await expect(lines(page).nth(0).getByTestId('import-line-note')).toHaveText('New')
  await expect(lines(page).nth(0).locator('.import-line-time')).toHaveText('8:20')
  await expect(lines(page).nth(1)).toHaveAttribute('data-action', 'new')
  await expect(lines(page).nth(2).getByTestId('import-line-note')).toHaveText('Already here')
  await expect(sheet(page).getByTestId('import-total-sum')).toHaveText('All 4 accounts+$1,042.50')
  await expect(runButton(page)).toHaveText('Import 2 tradesEnter')
  await page.keyboard.press('Enter')
  await importedTo(page, '2 trades imported for Thu Nov 19')
  await expect.poll(async () => (await storedLog(app)).length).toBe(10)
  stored = byTime(await storedLog(app))
  config = await storedConfig(app)
  const both = enginePlan(['page-1-of-2.csv', 'page-2-of-2.csv'], base)
  expect(stored.map((entry) => numbers(entry.data, config))).toEqual(both.plan.entries.map((planned) => numbers(planned.data, both.config)))
  // Trade A of the fixture: a short of 5 from 6897.00 at 8:20, stopped at 6900.00, −$75 on each account.
  expect(stored[0]!.data).toMatchObject({ entryMin: 8 * 60 + 20, direction: 'short', entryPrice: 689700, exitPrice: 690000 })
  expect(stored[0]!.data.legs.map((leg) => leg.netCents)).toEqual([-7500, -7500, -7500, -7500])
  expect(config.accounts).toHaveLength(4)
})

test('the second page dropped onto the open sheet joins the same review', async () => {
  const { app, page } = await start({ now: Date.UTC(2026, 10, 19, 22, 0) })
  await dropFixture(page, 'page-1-of-2.csv')
  await expect(sheet(page).getByTestId('import-warning').first()).toContainText('This file starts at 8:35.')
  await expect(lines(page)).toHaveCount(8)
  // Onto the sheet itself, as the warning asks.
  await drop(page, [{ name: 'orders_history_2.csv', text: fixture('page-2-of-2.csv') }], '[data-testid="import-sheet"]')
  await expect(lines(page)).toHaveCount(10)
  await expect(sheet(page).getByTestId('import-warnings')).toHaveCount(0)
  await expect(sheet(page).getByTestId('import-total-sum')).toHaveText('All 4 accounts+$1,042.50')
  // The same page again adds nothing.
  await drop(page, [{ name: 'orders_history_2.csv', text: fixture('page-2-of-2.csv') }], '[data-testid="import-sheet"]')
  await expect(lines(page)).toHaveCount(10)
  await runButton(page).click()
  await expect.poll(async () => (await storedLog(app)).length).toBe(10)
})

// ---------------------------------------------------------------- one account

const LEAD = accountOf('acct-lead0001', { name: 'Eval 1', platformIds: ['APEX-000000-01'] })
const OTHERS = [accountOf('acct-copy0002', { name: 'Eval 2', color: 'violet' }), accountOf('acct-copy0003', { name: 'Eval 3', color: 'pink' }), accountOf('acct-copy0004', { name: 'Eval 4', color: 'amber' })]

test('the leader’s own file: "Also on" as boxes of his other accounts; ticked ones get worked-out legs, and the boxes are remembered', async () => {
  const { app, page } = await start({ config: { accounts: [LEAD, ...OTHERS] } })
  await dropFixture(page, 'leader-alone.csv')
  // Named by his name for the account, the platform's name dim beside it.
  await expect(sheet(page).getByTestId('import-source')).toHaveText('Tradesyncer orders · Eval 1 APEX-000000-01 · Wed Nov 18')
  await expect(sheet(page).getByTestId('import-sum')).toHaveText('+$256.25 before fees')
  await expect(sheet(page).getByTestId('import-accounts')).toHaveCount(0)
  // One account: the figure on top is its total, so there is no table of totals.
  await expect(sheet(page).getByTestId('import-totals')).toHaveCount(0)

  const boxes = sheet(page).getByTestId('import-also-box')
  await expect(sheet(page).getByRole('group', { name: 'Accounts that copy Eval 1' })).toBeVisible()
  await expect(boxes).toHaveCount(3)
  await expect(sheet(page).getByTestId('import-also-line')).toHaveText('Only this account')
  for (const index of [0, 1, 2]) await expect(boxes.nth(index)).not.toBeChecked()
  // By keyboard: Space ticks.
  await boxes.nth(0).focus()
  await page.keyboard.press('Space')
  await sheet(page).getByRole('checkbox', { name: 'Eval 4' }).check()
  await expect(sheet(page).getByTestId('import-also-line')).toHaveText('Eval 2 and Eval 4 get the same trades, worked out by size')
  expect((await storedConfig(app)).groups).toEqual([])
  // The large figure is what will be stored: three accounts' money, and how much of it is worked out.
  await expect(sheet(page).getByTestId('import-sum')).toHaveText('+$768.75 before fees')
  await expect(sheet(page).getByTestId('import-tally')).toHaveText('8 trades · 4 W 3 L 1 BE · on 3 accounts, 2 worked out by size')

  await runButton(page).click()
  await importedTo(page, '8 trades imported for Wed Nov 18')
  await expect(dayPage(page).getByTestId('day-figure')).toContainText('+$768.75')
  await expect.poll(async () => (await storedLog(app)).length).toBe(8)
  const config = await storedConfig(app)
  expect(config.groups).toHaveLength(1)
  expect(config.groups[0]).toMatchObject({ name: 'Copied together', members: [{ accountId: 'acct-lead0001', contracts: null }, { accountId: 'acct-copy0002', contracts: null }, { accountId: 'acct-copy0004', contracts: null }] })
  expect(config.importing?.copyTo).toBe(config.groups[0]!.id)
  const stored = byTime(await storedLog(app))
  // The leader's leg is the file's; the copies have the size and no money of their own (worked out where shown).
  expect(stored[0]!.data.legs.map((leg) => [leg.accountId, leg.contracts, leg.netCents, leg.netFrom])).toEqual([
    ['acct-lead0001', 5, 25000, 'file'],
    ['acct-copy0002', 5, null, null],
    ['acct-copy0004', 5, null, null]
  ])
  expect(stored[5]!.data.legs.map((leg) => [leg.accountId, leg.contracts, leg.netCents, leg.netFrom])).toEqual([
    ['acct-lead0001', 6, 7500, 'file'],
    ['acct-copy0002', 6, null, null],
    ['acct-copy0004', 6, null, null]
  ])
  expect(stored.every((entry) => entry.data.imported?.trades.length === 1)).toBe(true)

  // The next file of that account: the boxes come as he left them; "Only this account" is one click each.
  await drop(page, [{ name: 'orders_history_1.csv', text: fixture('unknown-status.csv') }])
  await settled(page)
  // The toast of the import before would sit over this sheet's button: the new review takes it away.
  await expect(toast(page)).toHaveCount(0)
  await expect(boxes.nth(0)).toBeChecked()
  await expect(boxes.nth(1)).not.toBeChecked()
  await expect(boxes.nth(2)).toBeChecked()
  // The file's own warnings follow, without the file's name before them.
  await expect(sheet(page).getByTestId('import-warnings')).toContainText('Working')
  await expect(sheet(page).getByTestId('import-warnings')).not.toContainText('orders_history_1.csv')
  await boxes.nth(0).uncheck()
  await boxes.nth(2).uncheck()
  await expect(sheet(page).getByTestId('import-also-line')).toHaveText('Only this account')
  await runButton(page).click()
  await expect.poll(async () => (await storedLog(app)).length).toBe(9)
  const after = await storedConfig(app)
  expect(after.importing?.copyTo).toBeNull()
  expect(byTime(await storedLog(app))[8]!.data.legs.map((leg) => leg.accountId)).toEqual(['acct-lead0001'])
})

// ---------------------------------------------------------------- an entry he typed first

test('an entry he typed first gets the file’s numbers and keeps his words', async () => {
  const typed = blankEntry({
    day: DAY,
    loggedAt: Date.UTC(2026, 10, 18, 14, 40),
    rawText: 'long mes 835 off the 5m fvg after the sweep, calm, took it late',
    entryMin: 8 * 60 + 35,
    instrument: 'MES',
    direction: 'long',
    setup: null
  })
  const { app, page } = await start({ entries: [typed] })
  const [mine] = await storedLog(app)
  await dropFixture(page, 'day-four-accounts.csv')
  await expect(lines(page)).toHaveCount(8)
  const first = lines(page).first()
  await expect(first).toHaveAttribute('data-action', 'fills')
  await expect(first.getByTestId('import-line-note')).toHaveText('Adds numbers to your 8:35 MES long')
  await expect(lines(page).nth(1).getByTestId('import-line-note')).toHaveText('New')
  await expect(runButton(page)).toHaveText('Import 8 tradesEnter')
  await page.keyboard.press('Enter')
  await importedTo(page, '8 trades imported for Wed Nov 18')
  // Seven new entries and his own: eight, not nine.
  await expect.poll(async () => (await storedLog(app)).length).toBe(8)
  const stored = (await storedLog(app)).find((entry) => entry.id === mine!.id)!
  expect(stored.data.rawText).toBe('long mes 835 off the 5m fvg after the sweep, calm, took it late')
  expect(stored.data).toMatchObject({ entryMin: 8 * 60 + 35, exitMin: 8 * 60 + 41, entryPrice: 690200, exitPrice: 691200, contracts: 5, direction: 'long', instrument: 'MES' })
  expect(stored.data.legs).toHaveLength(4)
  expect(stored.data.legs.every((leg) => leg.netFrom === 'file' && leg.netCents === 25000)).toBe(true)
  expect(stored.data.imported?.source).toBe('tradesyncer')
  expect(stored.revision).toBeGreaterThan(mine!.revision)

  // Ctrl+Z: the seven go, and his entry is as he typed it.
  await page.locator('.trades-page').last().focus()
  await page.keyboard.press('Control+z')
  await expect.poll(async () => (await storedLog(app)).length).toBe(1)
  const back = (await storedLog(app))[0]!
  expect(back.id).toBe(mine!.id)
  expect(back.data).toEqual(mine!.data)
})

test('a trade typed in the quick box is said only and out of the day’s count; the import of its file fills it, and it counts once', async () => {
  // Wednesday 18 November, 8:45 in Chicago: in the session, a minute after the 8:35 long closed.
  const { app, page } = await start({ now: Date.UTC(2026, 10, 18, 14, 45) })
  expect(await app.evaluate(() => (globalThis as unknown as { __tnTest: Handle }).__tnTest.shortcuts.trigger('logTrade'))).toBe(true)
  const panel = page.getByTestId('trade-capture')
  await expect(boxInput(page, 'overlay')).toBeFocused()
  await page.keyboard.insertText('long mes 6902 at 8:35, out 6912 at 8:41, 5 cons, off the fvg')
  await page.keyboard.press('Enter')
  // His words, not a fill: the line says so, once, plainly.
  await expect(panel.getByTestId('box-status')).toHaveText('Saved: said only until your copier file confirms it')
  await expect.poll(async () => (await storedLog(app))[0]?.data.entryPrice).toBe(690_200)
  const [typed] = await storedLog(app)
  expect(typed!.data).toMatchObject({ day: DAY, instrument: 'MES', direction: 'long', entryMin: 8 * 60 + 35, exitMin: 8 * 60 + 41 })
  expect(typed!.data.imported ?? null).toBeNull()
  expect(typed!.data.said ?? null).toBeNull()

  // On its day: the card says "Said only", the day counts no trade and shows no money, and one line says once what that means.
  await panel.getByTestId('box-open-day').click()
  const day = dayPage(page)
  await expect(day.getByTestId('day-card')).toHaveCount(1)
  await expect(day.getByTestId('day-card-said-only')).toHaveText('Said only')
  await expect(day.getByTestId('day-card-figure')).toHaveCount(0)
  await expect(day.getByTestId('day-counts')).toHaveText('1 said only')
  await expect(day.getByTestId('day-accounts')).toHaveCount(0)
  await expect(day.getByTestId('said-only-help')).toContainText('Said only: a trade you type is your words, not a fill.')
  await day.getByTestId('said-only-help-close').click()
  await expect(day.getByTestId('said-only-help')).toHaveCount(0)

  // The day's file comes in: his entry is that trade, filled with the file's numbers, and the day counts it, once.
  await dropFixture(page, 'day-four-accounts.csv')
  await expect(lines(page)).toHaveCount(8)
  await expect(lines(page).first()).toHaveAttribute('data-action', 'fills')
  await expect(lines(page).first().getByTestId('import-line-note')).toHaveText('Adds numbers to your 8:35 MES long')
  await page.keyboard.press('Enter')
  await importedTo(page, '8 trades imported for Wed Nov 18')
  await expect.poll(async () => (await storedLog(app)).length).toBe(8)
  const filled = (await storedLog(app)).find((entry) => entry.id === typed!.id)!
  expect(filled.data.imported?.source).toBe('tradesyncer')
  expect(filled.data.rawText).toBe(typed!.data.rawText)
  await expect(day.getByTestId('day-card-said-only')).toHaveCount(0)
  await expect(day.getByTestId('day-counts')).toHaveText('8 trades · 4 W 3 L 1 BE')
  await expect(day.getByTestId('day-figure')).toHaveText('+$1,017.50 before fees')
  // The help was said once: it does not come back.
  await expect(day.getByTestId('said-only-help')).toHaveCount(0)

  // Typed again once the day's file is in: no import fills it now (its trade is on file already), so the line says to link it.
  expect(await app.evaluate(() => (globalThis as unknown as { __tnTest: Handle }).__tnTest.shortcuts.trigger('logTrade'))).toBe(true)
  await expect(boxInput(page, 'overlay')).toBeFocused()
  await page.keyboard.insertText('long mes 6902 at 8:35, textbook')
  await page.keyboard.press('Enter')
  await expect(panel.getByTestId('box-status')).toHaveText('Saved: said only. Your file for that day is in: open it and choose Link')
  await expect.poll(async () => (await storedLog(app)).length).toBe(9)
})

// ---------------------------------------------------------------- not an export

test('a file that is not an export says so in the sheet and changes nothing; the menu’s picker and the sheet’s own bring a real one', async () => {
  const { app, page } = await start()
  await drop(page, [{ name: 'notes.csv', text: fixture('not-a-csv.csv') }])
  await settled(page)
  // The quote ends with a full stop: two sentences, not one run together.
  await expect(sheet(page).getByTestId('import-problem')).toHaveText('notes.csvThis is not an export I know. Its first line is: “<!doctype html>”. Nothing was changed.')
  await expect(sheet(page).getByTestId('import-ask')).toBeVisible()
  await expect(runButton(page)).toHaveCount(0)
  await expect(sheet(page).getByTestId('import-choose')).toBeFocused()
  // Enter is not Import here: there is nothing to import.
  expect(await storedLog(app)).toEqual([])
  expect((await storedConfig(app)).accounts).toEqual([])
  await page.keyboard.press('Escape')
  await expect(sheet(page)).toHaveCount(0)

  // An export cut down: which columns are missing. A text file that is not CSV at all: the same door.
  await drop(page, [
    { name: 'orders_history_1.csv', text: fixture('missing-columns.csv') },
    { name: 'readme.txt', text: 'hello', type: 'text/plain' }
  ])
  await settled(page)
  await expect(sheet(page).getByTestId('import-problem').nth(0)).toContainText('This looks like Tradesyncer’s orders history without the columns accountName and fillPrice. Export it again with every column.')
  await expect(sheet(page).getByTestId('import-problem').nth(1)).toContainText('This is not an export I know. Its first line is: “hello”. Nothing was changed.')

  // "Choose a file…" on the sheet: the real file joins, the problems stay said, and the review is there.
  await sheet(page).getByTestId('import-choose-input').setInputFiles({ name: 'orders_history_1.csv', mimeType: 'text/csv', buffer: Buffer.from(fixture('leader-alone.csv')) })
  await expect(lines(page)).toHaveCount(8)
  await expect(sheet(page).getByTestId('import-problem')).toHaveCount(2)
  await expect(sheet(page).getByTestId('import-problems')).not.toContainText('Nothing was changed.')
  await expect(runButton(page)).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(sheet(page)).toHaveCount(0)
  expect(await storedLog(app)).toEqual([])
  expect((await storedConfig(app)).accounts).toEqual([])

  // "⋯" then "Import trades…": the file picker (.csv, several allowed), then the review.
  await page.getByTestId('trades-more').click()
  await expect(page.getByRole('menuitem', { name: 'Import trades…' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('import-picker')).toHaveAttribute('accept', '.csv,text/csv')
  await expect(page.getByTestId('import-picker')).toHaveAttribute('multiple', '')
  await page.getByTestId('import-picker').setInputFiles([
    { name: 'orders_history_1.csv', mimeType: 'text/csv', buffer: Buffer.from(fixture('page-1-of-2.csv')) },
    { name: 'orders_history_2.csv', mimeType: 'text/csv', buffer: Buffer.from(fixture('page-2-of-2.csv')) }
  ])
  await settled(page)
  await expect(lines(page)).toHaveCount(10)
  // A picture dropped still goes where pictures go, not into the import.
  await page.keyboard.press('Escape')
  await drop(page, [{ name: 'chart.png', text: 'not really a picture', type: 'image/png' }])
  await expect(sheet(page)).toHaveCount(0)
})

// ---------------------------------------------------------------- fees

test('with a fee per side the imported money is after fees, on the sheet and as stored', async () => {
  const base = defaultJournalConfig(CHICAGO, WEDNESDAY_AFTERNOON)
  const profile = { ...base.profile, feePerSide: { MES: 62 } }
  const { app, page } = await start({ config: { profile } })
  const expected = enginePlan(['day-four-accounts.csv'], { ...base, profile })
  await dropFixture(page, 'day-four-accounts.csv')
  // 43 contracts a day on each account, two sides each, 62 cents a side: $53.32 an account.
  const fees = 43 * 2 * 62
  await expect(sheet(page).getByTestId('import-sum')).toHaveText(drawnMoney(101750 - 4 * fees))
  await expect(sheet(page).getByTestId('import-tally')).toContainText('after fees')
  await expect(sheet(page).getByTestId('import-total').first()).toContainText(drawnMoney(25625 - fees))
  await expect(lines(page).first().locator('.import-line-money')).toHaveText(drawnMoney(4 * (25000 - 5 * 2 * 62)))
  await page.keyboard.press('Enter')
  await expect.poll(async () => (await storedLog(app)).length).toBe(8)
  const stored = byTime(await storedLog(app))
  const config = await storedConfig(app)
  expect(stored.map((entry) => numbers(entry.data, config))).toEqual(expected.plan.entries.map((planned) => numbers(planned.data, expected.config)))
  for (const leg of stored[0]!.data.legs) expect(leg).toMatchObject({ netCents: 25000 - 620, feesCents: 620, netFrom: 'file', feesFrom: 'setting' })
  expect(stored.flatMap((entry) => entry.data.legs).reduce((sum, leg) => sum + leg.netCents!, 0)).toBe(101750 - 4 * fees)
})

// ---------------------------------------------------------------- Downloads

test('what is new in Downloads is offered on one line, read through its id, imported or dismissed, and not offered again', async () => {
  const downloads = mkdtempSync(join(tmpdir(), 'tn-downloads-'))
  dirs.add(downloads)
  const put = (name: string, text: string, agoMs: number): void => {
    writeFileSync(join(downloads, name), text)
    utimesSync(join(downloads, name), (WEDNESDAY_AFTERNOON - agoMs) / 1000, (WEDNESDAY_AFTERNOON - agoMs) / 1000)
  }
  put('orders_history_1.csv', fixture('leader-alone.csv'), 2 * 60_000)
  put('bank-statement.csv', 'date,amount\n2026-11-18,12.00\n', 60_000)
  put('orders_history_old.csv', fixture('leader-alone.csv'), 3 * 24 * 3_600_000)
  const { app, page } = await start({ downloads, config: { accounts: [LEAD] } })

  // One quiet line on the calendar: the export, not the bank statement, not the old one.
  const line = page.getByTestId('downloads-line')
  await expect(line).toHaveText('New in Downloads: orders_history_1.csv, 2 min agoImportNot now')
  await expect(page.getByRole('group', { name: 'New in Downloads' })).toBeVisible()
  // No path ever crosses to the window: only an id, the name, the size and the time.
  const listed = await page.evaluate(() => (window as unknown as ImportBridge).tn.listImportFiles())
  expect(listed).toEqual([{ id: expect.stringMatching(/^[0-9a-f-]{36}$/), name: 'orders_history_1.csv', size: Buffer.byteLength(fixture('leader-alone.csv')), modifiedAt: WEDNESDAY_AFTERNOON - 2 * 60_000 }])
  expect(JSON.stringify(listed)).not.toContain(downloads)
  expect(await page.content()).not.toContain(downloads)
  // Nothing else can be read through these channels.
  expect(await page.evaluate(() => (window as unknown as ImportBridge).tn.readImportFile('00000000-0000-4000-8000-000000000000'))).toBeNull()
  for (const attempt of [join(downloads, 'bank-statement.csv'), '../bank-statement.csv', 'bank-statement.csv']) {
    const answer = await page.evaluate((id) => (window as unknown as ImportBridge).tn.readImportFile(id).then((file) => (file === null ? 'null' : 'read'), () => 'refused'), attempt)
    expect(answer, attempt).not.toBe('read')
  }
  expect((await page.evaluate((id) => (window as unknown as ImportBridge).tn.readImportFile(id), listed[0]!.id))?.text).toBe(fixture('leader-alone.csv'))

  // Import on the line: the file is read into the review. Cancelled, it is still offered.
  await line.getByRole('button', { name: 'Import' }).click()
  await settled(page)
  await expect(lines(page)).toHaveCount(8)
  await page.keyboard.press('Escape')
  await expect(line).toBeVisible()
  expect((await storedConfig(app)).importing?.dismissed ?? []).toEqual([])
  // Imported: remembered, and the line goes. The day's page is open, with nothing offered on it.
  await line.getByRole('button', { name: 'Import' }).click()
  await settled(page)
  await page.keyboard.press('Enter')
  await expect(dayPage(page)).toBeVisible()
  await expect.poll(async () => (await storedLog(app)).length).toBe(8)
  const key = `orders_history_1.csv|${Buffer.byteLength(fixture('leader-alone.csv'))}|${WEDNESDAY_AFTERNOON - 2 * 60_000}`
  await expect.poll(async () => (await storedConfig(app)).importing?.dismissed).toEqual([key])
  await expect(line).toHaveCount(0)

  // A new export arrives while he is on the day's page. Nothing looks for it until the window gets the focus again.
  put('orders_history_2.csv', fixture('unknown-status.csv'), 0)
  await page.waitForTimeout(400)
  await expect(line).toHaveCount(0)
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(line).toContainText('New in Downloads: orders_history_2.csv, just now')
  // On the day's page, above its bar.
  await expect(dayPage(page)).toBeVisible()
  expect(await line.evaluate((el) => el.closest('.trades-page') !== null)).toBe(true)
  expect(await noSidewaysScroll(page)).toEqual([])

  // "Not now", by keyboard: gone, remembered, and not offered when the tab comes to the front again.
  await line.getByRole('button', { name: 'Not now' }).focus()
  await page.keyboard.press('Enter')
  await expect(line).toHaveCount(0)
  await expect.poll(async () => (await storedConfig(app)).importing?.dismissed.length).toBe(2)
  expect((await storedConfig(app)).importing!.dismissed[1]).toMatch(/^orders_history_2\.csv\|\d+\|\d+$/)
  await tabNotes(page).click()
  await tabTrades(page).click()
  await expect(trades(page)).toBeVisible()
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await page.waitForTimeout(400)
  await expect(line).toHaveCount(0)
  expect((await storedLog(app)).length).toBe(8)

  // A file dropped by hand that is the one in Downloads is remembered the same way once imported.
  put('orders_history_3.csv', fixture('day-four-accounts.csv'), 5 * 60_000)
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(line).toContainText('orders_history_3.csv, 5 min ago')
  await drop(page, [{ name: 'orders_history_3.csv', text: fixture('day-four-accounts.csv'), lastModified: WEDNESDAY_AFTERNOON - 5 * 60_000 }])
  await settled(page)
  await page.keyboard.press('Enter')
  await expect(sheet(page)).toHaveCount(0)
  await expect(line).toHaveCount(0)
  await expect.poll(async () => (await storedConfig(app)).importing?.dismissed.length).toBe(3)
})

// ---------------------------------------------------------------- the clock

test('the clock asked on the sheet: "Use Chicago time" moves the times shown, and the sessions keep their real hours', async () => {
  // A journal on New York time (as 0.2.0 made it) on a computer in Chicago.
  const { app, page } = await start({ old: true, computer: CHICAGO })
  expect((await storedConfig(app)).profile).toMatchObject({ timeZone: NEW_YORK })
  await dropFixture(page, 'day-four-accounts.csv')
  const question = sheet(page).getByTestId('import-clock')
  await expect(question).toContainText('This journal runs on New York time. Your computer is on Chicago time.')
  await expect(sheet(page).getByRole('group', { name: 'The journal’s clock' })).toBeVisible()
  // On New York's clock the first trade is at 9:35.
  await expect(lines(page).first().locator('.import-line-time')).toHaveText('9:35')
  await expect(lines(page).last().locator('.import-line-time')).toHaveText('10:50')

  await question.getByRole('button', { name: 'Use Chicago time' }).click()
  await expect(question).toHaveCount(0)
  await expect(lines(page).first().locator('.import-line-time')).toHaveText('8:35')
  await expect(lines(page).last().locator('.import-line-time')).toHaveText('9:50')
  await expect.poll(async () => (await storedConfig(app)).profile.timeZone).toBe(CHICAGO)
  const config = await storedConfig(app)
  expect(config.profile.clockChecked).toBe(true)
  // The NY AM killzone is 8:30 to 11:00 in New York: 7:30 to 10:00 on Chicago's clock, the same moments.
  expect(config.windows.find((window) => window.id === 'kz-ny-am')).toMatchObject({ startMin: 7 * 60 + 30, endMin: 10 * 60 })
  expect(await storedLog(app)).toEqual([])

  await runButton(page).click()
  await expect.poll(async () => (await storedLog(app)).length).toBe(8)
  const stored = byTime(await storedLog(app))
  expect(stored[0]!.data).toMatchObject({ day: DAY, entryMin: 8 * 60 + 35, exitMin: 8 * 60 + 41 })
  expect(stored[7]!.data).toMatchObject({ entryMin: 9 * 60 + 50 })
})

test('"Keep New York time" answers the question once; the times stay on the journal’s clock', async () => {
  const { app, page } = await start({ old: true, computer: CHICAGO })
  await dropFixture(page, 'leader-alone.csv')
  await sheet(page).getByTestId('import-clock').getByRole('button', { name: 'Keep New York time' }).click()
  await expect(sheet(page).getByTestId('import-clock')).toHaveCount(0)
  await expect(lines(page).first().locator('.import-line-time')).toHaveText('9:35')
  await expect.poll(async () => (await storedConfig(app)).profile.clockChecked).toBe(true)
  expect((await storedConfig(app)).profile.timeZone).toBe(NEW_YORK)
  // Not asked again on the next file.
  await page.keyboard.press('Escape')
  await dropFixture(page, 'leader-alone.csv')
  await expect(sheet(page).getByTestId('import-clock')).toHaveCount(0)
})

// ---------------------------------------------------------------- widths, themes, keyboard, idle

test('680 and 420 px with no sideways scroll, the three themes, the keyboard alone, and nothing left running', async () => {
  const { app, page } = await start({ old: true, computer: CHICAGO })

  // The keyboard alone: "⋯", "Import trades…" (the picker), then the sheet.
  await page.getByTestId('trades-more').focus()
  await page.keyboard.press('Enter')
  const item = page.getByRole('menuitem', { name: 'Import trades…' })
  await expect(item).toBeVisible()
  const chooser = page.waitForEvent('filechooser')
  await item.focus()
  await page.keyboard.press('Enter')
  await (await chooser).setFiles({ name: 'orders_history_1.csv', mimeType: 'text/csv', buffer: Buffer.from(fixture('day-four-accounts.csv')) })
  await settled(page)
  await expect(runButton(page)).toBeFocused()

  // Every width, with everything the sheet can show at once (the clock question, new accounts, the trades, the totals).
  for (const width of [960, 680, 420]) {
    await setWindowSize(app, page, width, 800)
    expect(await noSidewaysScroll(page), `sheet at ${width}`).toEqual([])
  }
  // A long name cannot push anything sideways.
  await sheet(page).getByTestId('import-account-name').first().fill('A very long account name that goes on and on past the edge of any box')
  await sheet(page).getByTestId('import-accounts-firm').fill('A firm with a long name too, longer than the box')
  expect(await noSidewaysScroll(page), 'long names at 420').toEqual([])
  await sheet(page).getByTestId('import-account-name').first().fill('')
  await sheet(page).getByTestId('import-accounts-firm').fill('')
  await expect(sheet(page).getByTestId('import-account-name').first()).toHaveAttribute('placeholder', 'Eval 1')
  await setWindowSize(app, page, 960, 900)

  // Nothing runs while the sheet waits for him.
  const waiting = await idleActivity(page)
  expect(waiting.setInterval, 'sheet: setInterval').toBe(0)
  expect(waiting.requestAnimationFrame, 'sheet: frame requests').toBeLessThanOrEqual(2)
  expect(waiting.setTimeout, 'sheet: one-off timers').toBeLessThanOrEqual(2)
  expect(waiting.running, 'sheet: running animations').toBe(0)

  // Esc cancels and gives the keyboard back to where it was.
  await page.keyboard.press('Escape')
  await expect(sheet(page)).toHaveCount(0)
  await expect(page.getByTestId('trades-more')).toBeFocused()
  expect(await storedLog(app)).toEqual([])

  // The three themes: the sheet is drawn on the theme's own sheet and ink, gain and loss in its hues.
  for (const theme of ['Paper', 'Midnight', 'Charcoal'] as const) {
    await page.keyboard.press('Control+,')
    await page.getByRole('radiogroup', { name: 'Theme' }).getByRole('radio', { name: theme }).click()
    await page.keyboard.press('Escape')
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme.toLowerCase())
    await dropFixture(page, 'day-four-accounts.csv')
    const look = await sheet(page).evaluate((el) => {
      const colour = (selector: string): string => getComputedStyle(el.querySelector(selector)!).color
      return { sheet: getComputedStyle(el).backgroundColor, ink: colour('.import-line-time'), gain: colour('.import-hero .money-figure'), loss: colour('.import-line .money.is-loss .money-figure') }
    })
    expect(look.sheet, theme).not.toBe('rgba(0, 0, 0, 0)')
    expect(look.ink, theme).not.toBe(look.sheet)
    expect(look.gain, theme).not.toBe(look.ink)
    expect(look.loss, theme).not.toBe(look.gain)
    expect(await noSidewaysScroll(page), theme).toEqual([])
    await page.keyboard.press('Escape')
    await expect(sheet(page)).toHaveCount(0)
  }

  // The keyboard alone through the sheet: the clock, a name, the kind, a trade left out, Import.
  await dropFixture(page, 'day-four-accounts.csv')
  await expect(runButton(page)).toBeFocused()
  await sheet(page).getByRole('button', { name: 'Use Chicago time' }).focus()
  await page.keyboard.press('Enter')
  await expect(sheet(page).getByTestId('import-clock')).toHaveCount(0)
  await sheet(page).getByRole('textbox', { name: 'Name for APEX-000000-01' }).focus()
  await page.keyboard.press('Control+a')
  await page.keyboard.type('Lead')
  // Each account's kind is in its own line, after its name.
  const kinds = sheet(page).getByTestId('import-account-kind')
  await page.keyboard.press('Tab')
  await expect(kinds.nth(0)).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(sheet(page).getByRole('textbox', { name: 'Name for APEX-000000-02' })).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(kinds.nth(1)).toBeFocused()
  await page.keyboard.press('Enter')
  await page.getByRole('menuitemcheckbox', { name: 'Funded' }).focus()
  await page.keyboard.press('Enter')
  await expect(kinds).toHaveText(['Evaluation', 'Funded', 'Evaluation', 'Evaluation'])
  await expect(sheet(page).getByRole('textbox', { name: 'Name for APEX-000000-02' })).toHaveValue('Funded 1')
  await expect(sheet(page).getByRole('textbox', { name: 'Name for APEX-000000-01' })).toHaveValue('Lead')
  await expect(sheet(page).getByTestId('import-book')).toHaveText('8 trades to Eval, 8 to Funded')
  // Space takes the third trade out; the button says what Import will do.
  await sheet(page).getByRole('checkbox', { name: 'Import the 8:50 MES long' }).focus()
  await page.keyboard.press('Space')
  await expect(lines(page).nth(2)).toHaveClass(/is-out/)
  await expect(runButton(page)).toHaveText('Import 7 tradesEnter')
  // Enter on a tick box is Import, as in any form.
  await page.keyboard.press('Enter')
  await expect(sheet(page)).toHaveCount(0)
  await importedTo(page, '7 trades imported for Wed Nov 18')
  await expect.poll(async () => (await storedLog(app)).length).toBe(7)
  const config = await storedConfig(app)
  expect(config.accounts.map((account) => [account.name, account.kind])).toEqual([['Lead', 'evaluation'], ['Funded 1', 'funded'], ['Eval 2', 'evaluation'], ['Eval 3', 'evaluation']])
  expect(byTime(await storedLog(app)).map((entry) => entry.data.entryMin)).toEqual([515, 524, 535, 545, 560, 579, 590])
  // The keyboard is on the day's page, not lost with the sheet.
  expect(await page.evaluate(() => document.activeElement !== document.body && document.activeElement !== null && document.querySelector('.trades-page')?.contains(document.activeElement) === true)).toBe(true)

  // Settled on the day's page after the import: nothing left running (no message is up, so no timer of one either).
  await expect(toast(page)).toHaveCount(0)
  await page.waitForTimeout(1500)
  const after = await idleActivity(page)
  expect(after.setInterval, 'after: setInterval').toBe(0)
  expect(after.requestAnimationFrame, 'after: frame requests').toBeLessThanOrEqual(2)
  expect(after.setTimeout, 'after: one-off timers').toBeLessThanOrEqual(2)
  expect(after.running, 'after: running animations').toBe(0)
})

test('with results in R no dollar figure is drawn on the sheet', async () => {
  const { page } = await start()
  await page.getByRole('radiogroup', { name: 'Results in dollars or R' }).getByRole('radio', { name: 'R' }).click()
  await dropFixture(page, 'day-four-accounts.csv')
  await expect(sheet(page).locator('.import-figure')).toHaveText('8 trades')
  await expect(sheet(page).locator('.money')).toHaveCount(0)
  expect(await sheet(page).innerText()).not.toContain('$')
  await expect(lines(page)).toHaveCount(8)
})

// ---------------------------------------------------------------- his own accounts, pictures, a file already in

/** His four accounts as Journal setup leaves them: names, no platform names yet. */
const MINE = [1, 2, 3, 4].map((n) => accountOf(`acct-mine000${n}`, { name: `Eval ${n}` }))

/** Choose "This is my …" (or "A new account") for one of the file's accounts. */
async function tie(page: Page, row: number, label: string): Promise<void> {
  await sheet(page).getByTestId('import-account').nth(row).getByTestId('import-account-tie').click()
  await page.getByRole('menuitemcheckbox', { name: label }).click()
}

test('his four accounts named in setup: each of the file’s is "This is my Eval N", the legs go on his accounts and no account is made; Ctrl+Z takes the trades back, the ties stay', async () => {
  const { app, page } = await start({ config: { accounts: MINE } })
  await dropFixture(page, 'day-four-accounts.csv')
  await expect(sheet(page).getByRole('heading', { name: 'Which accounts are these?' })).toBeVisible()
  const rows = sheet(page).getByTestId('import-account')
  await expect(rows).toHaveCount(4)
  // None is chosen for him: four accounts and four of his could pair any way.
  for (const index of [0, 1, 2, 3]) {
    await expect(rows.nth(index).getByTestId('import-account-tie')).toHaveText('A new account')
    await expect(rows.nth(index).getByTestId('import-account-name')).toHaveValue(`Eval ${index + 5}`)
  }

  await tie(page, 0, 'This is my Eval 1')
  await expect(rows.nth(0).getByTestId('import-account-tie')).toHaveText('This is my Eval 1')
  await expect(rows.nth(0).getByTestId('import-account-name')).toHaveCount(0)
  // His accounts and new ones side by side, at every width: nothing sideways.
  for (const width of [680, 420]) {
    await setWindowSize(app, page, width, 800)
    expect(await noSidewaysScroll(page), `ties at ${width}`).toEqual([])
    if (process.env.ZZ_SHOTS) await page.screenshot({ path: `${process.env.ZZ_SHOTS}/ties-${width}.png` })
  }
  await setWindowSize(app, page, 960, 900)
  // Eval 1 is taken: the next account is not offered it.
  await rows.nth(1).getByTestId('import-account-tie').click()
  await expect(page.getByRole('menuitemcheckbox', { name: 'This is my Eval 1' })).toHaveCount(0)
  await expect(page.getByRole('menuitemcheckbox')).toHaveCount(4)
  await page.keyboard.press('Escape')
  await expect(sheet(page)).toBeVisible()
  await tie(page, 1, 'This is my Eval 2')
  await tie(page, 2, 'This is my Eval 3')
  await expect(sheet(page).getByTestId('import-accounts')).toContainText('The new one is')
  await tie(page, 3, 'This is my Eval 4')
  await expect(sheet(page).getByTestId('import-account-name')).toHaveCount(0)
  await expect(sheet(page).getByTestId('import-account-kind')).toHaveCount(0)
  const totals = sheet(page).getByTestId('import-total')
  for (const index of [0, 1, 2, 3]) await expect(totals.nth(index)).toContainText(`Eval ${index + 1}APEX-000000-0${index + 1}`)
  expect((await storedConfig(app)).accounts.every((account) => account.platformIds === undefined || account.platformIds.length === 0)).toBe(true)

  await runButton(page).click()
  await importedTo(page, '8 trades imported for Wed Nov 18')
  await expect(dayPage(page).getByTestId('day-accounts')).toHaveText('on 4 accounts')
  await expect.poll(async () => (await storedLog(app)).length).toBe(8)
  const config = await storedConfig(app)
  expect(config.accounts.map((account) => [account.id, account.name, account.platformIds])).toEqual([1, 2, 3, 4].map((n) => [`acct-mine000${n}`, `Eval ${n}`, [`APEX-000000-0${n}`]]))
  for (const entry of await storedLog(app)) expect(entry.data.legs.map((leg) => leg.accountId).sort()).toEqual(MINE.map((account) => account.id))

  // One Undo takes the trades back; the ties stay, as new accounts do.
  await page.locator('.trades-page').last().focus()
  await page.keyboard.press('Control+z')
  await expect.poll(async () => (await storedLog(app)).length).toBe(0)
  expect((await storedConfig(app)).accounts.map((account) => account.platformIds)).toEqual([1, 2, 3, 4].map((n) => [`APEX-000000-0${n}`]))
  // The same file again: nothing to ask.
  await dropFixture(page, 'day-four-accounts.csv')
  await expect(sheet(page).getByTestId('import-accounts')).toHaveCount(0)
})

test('a one-account file and his one account with no platform name: chosen already and named by his name, the platform’s dim beside; every trade here already: no "Also on"', async () => {
  const { app, page } = await start({ config: { accounts: [MINE[0]!] } })
  await dropFixture(page, 'leader-alone.csv')
  await expect(sheet(page).getByTestId('import-source')).toHaveText('Tradesyncer orders · Eval 1 APEX-000000-01 · Wed Nov 18')
  await expect(sheet(page).getByTestId('import-source').locator('.import-source-platform')).toHaveText(' APEX-000000-01')
  await expect(sheet(page).getByRole('heading', { name: 'Which account is this?' })).toBeVisible()
  await expect(sheet(page).getByTestId('import-account-tie')).toHaveText('This is my Eval 1')
  await expect(sheet(page).getByTestId('import-account-name')).toHaveCount(0)
  await page.keyboard.press('Enter')
  await importedTo(page, '8 trades imported for Wed Nov 18')
  await expect.poll(async () => (await storedLog(app)).length).toBe(8)
  expect((await storedConfig(app)).accounts.map((account) => [account.id, account.platformIds])).toEqual([['acct-mine0001', ['APEX-000000-01']]])
})

test('the leader’s file again with every trade already here: "Also on" is not shown beside lines that are on all four', async () => {
  const { app, page } = await start({ config: { accounts: [LEAD, ...OTHERS] } })
  await dropFixture(page, 'leader-alone.csv')
  await sheet(page).getByRole('checkbox', { name: 'Eval 2' }).check()
  await sheet(page).getByRole('checkbox', { name: 'Eval 3' }).check()
  await sheet(page).getByRole('checkbox', { name: 'Eval 4' }).check()
  await runButton(page).click()
  await expect.poll(async () => (await storedLog(app)).length).toBe(8)
  await dropFixture(page, 'leader-alone.csv')
  await expect(sheet(page).getByTestId('import-tally')).toContainText('all already here')
  await expect(sheet(page).getByTestId('import-also')).toHaveCount(0)
  await expect(sheet(page).getByTestId('import-source')).toHaveText('Tradesyncer orders · Eval 1 APEX-000000-01 · Wed Nov 18')
})

test('a picture dropped on the open sheet, the calendar or the list is answered in one calm line, one with no type as well', async () => {
  const { app, page } = await start()
  const picture = { name: 'chart.png', text: 'not really a picture', type: 'image/png' }
  // On the sheet: the sheet says what it takes, and nothing else is said.
  await dropFixture(page, 'leader-alone.csv')
  await drop(page, [picture], '[data-testid="import-sheet"]')
  await expect(sheet(page).getByTestId('import-picture')).toHaveText('This is a picture: the import takes the copier’s .csv file.')
  await expect(toast(page)).toHaveCount(0)
  await expect(lines(page)).toHaveCount(8)
  // A picture the system gave no type: the same line, and it is not read as an export.
  await page.getByTestId('import-add-input').setInputFiles({ name: 'orders_history_1.csv', mimeType: 'text/csv', buffer: Buffer.from(fixture('unknown-status.csv')) })
  await expect(sheet(page).getByTestId('import-picture')).toHaveCount(0)
  await drop(page, [{ name: 'Screenshot 1.PNG', text: 'not really a picture', type: '' }], '[data-testid="import-sheet"]')
  await expect(sheet(page).getByTestId('import-picture')).toBeVisible()
  await expect(sheet(page).getByTestId('import-problem')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(sheet(page)).toHaveCount(0)
  // On the calendar, with no day or trade open: where pictures go.
  await drop(page, [{ name: 'Screenshot 2.png', text: 'not really a picture', type: '' }], '[data-testid="calendar"]')
  await expect(toast(page)).toHaveText('Pictures go on a day or a trade: open one, then paste or drop the picture there.')
  await expect(sheet(page)).toHaveCount(0)
  // On the list: the same.
  await page.getByTestId('trades-tab-log').click()
  await drop(page, [picture], '#trades-view')
  await expect(toast(page)).toHaveCount(2)
  await expect(toast(page).nth(1)).toHaveText('Pictures go on a day or a trade: open one, then paste or drop the picture there.')
  expect(await storedLog(app)).toEqual([])
})

// ---------------------------------------------------------------- the same day, more than once

/** One round trip of one contract on Eval 1: ten points of MES are $50. */
const trip = (inAt: string, outAt: string, account: string = A1): string[] => [market('long', 1, inAt, 6900, { account }), market('short', 1, outAt, 6910, { account })]
const dayText = (page: Page): Locator => dayPage(page).getByTestId('day-counts')

test('dropped while a trade is still open: that one waits in one plain line, and the fuller file brings it, with nothing of the first drop lost or doubled', async () => {
  const { app, page } = await start({ config: { accounts: [LEAD] } })
  const closed = trip('14:35:00', '14:40:00')
  const entry = market('short', 2, '14:50:00', 6920)
  const exit = market('long', 2, '15:05:00', 6912)
  await drop(page, [{ name: 'orders_history_1.csv', text: csvText([...closed, entry]) }])
  await settled(page)
  await expect(sheet(page).getByTestId('import-warning')).toHaveText(['1 trade is still open: import again after it closes.'])
  await expect(lines(page)).toHaveCount(1)
  await expect(sheet(page).getByTestId('import-sum')).toHaveText('+$50 before fees')
  await runButton(page).click()
  await importedTo(page, '1 trade imported for Wed Nov 18')
  await expect(dayPage(page).getByTestId('day-figure')).toContainText('+$50')
  // He writes on it, then drops the file of the whole day.
  const [first] = await storedLog(app)
  await page.evaluate(({ id, revision, data }) => (window as unknown as { tn: { saveEntry: (input: unknown) => Promise<unknown> } }).tn.saveEntry({ id, expectedRevision: revision, data: { ...data, rawText: 'took the sweep' } }), first!)
  await page.reload()
  await openCalendar(page, { newJournalClock: CHICAGO })
  await drop(page, [{ name: 'orders_history_1.csv', text: csvText([...closed, entry, exit]) }])
  await settled(page)
  await expect(sheet(page).getByTestId('import-warnings')).toHaveCount(0)
  await expect(lines(page).getByTestId('import-line-note')).toHaveText(['Already here', 'New'])
  await expect(sheet(page).getByTestId('import-sum')).toHaveText('+$130 before fees')
  await runButton(page).click()
  await importedTo(page, '1 trade imported for Wed Nov 18')
  await expect(dayPage(page).getByTestId('day-figure')).toContainText('+$130')
  await expect(dayText(page)).toHaveText('2 trades · 2 W')
  expect(byTime(await storedLog(app)).map((item) => [item.data.rawText, item.data.legs.map((leg) => leg.netCents)])).toEqual([['took the sweep', [5000]], ['', [8000]]])
})

test('his count of the day, written in its box before the file: with its trades in one by one the count goes, its words stay on the day, and one Undo brings it back', async () => {
  const { app, page } = await start({ config: { accounts: [LEAD] } })
  await page.locator(`[data-testid="calendar-day"][data-day="${DAY}"]`).click()
  const words = '2 trades so far 1w 1l'
  await page.getByTestId('day-box').fill(words)
  await page.getByTestId('day-box').press('Enter')
  await expect(page.getByTestId('day-answer')).toBeVisible()
  /** What is stored: the kinds of the day's entries, and the day's own words. */
  const stored = async (): Promise<unknown> => [(await storedLog(app)).map((entry) => entry.data.kind).sort(), (await storedDays(app)).map((record) => record.data.rawText)]
  await expect.poll(stored).toEqual([['run'], ['']])
  await drop(page, [{ name: 'orders_history_1.csv', text: csvText([...trip('14:35:00', '14:40:00'), ...trip('14:50:00', '14:55:00')]) }])
  await settled(page)
  await runButton(page).click()
  await importedTo(page, '2 trades imported for Wed Nov 18')
  await expect.poll(stored).toEqual([['trade', 'trade'], [words]])
  await expect(dayText(page)).toHaveText('2 trades · 2 W')
  await page.locator('.trades-page').last().focus()
  await page.keyboard.press('Control+z')
  await expect.poll(stored).toEqual([['run'], ['']])
})

test('a trade he threw away is shown as in Trash, unticked; ticked it comes back with his words', async () => {
  const { app, page } = await start({ config: { accounts: [LEAD] } })
  const text = csvText([...trip('14:35:00', '14:40:00'), ...trip('14:50:00', '14:55:00')])
  const file = [{ name: 'orders_history_1.csv', text }]
  await drop(page, file)
  await settled(page)
  await runButton(page).click()
  await importedTo(page, '2 trades imported for Wed Nov 18')
  const [first] = byTime(await storedLog(app))
  await page.evaluate(
    async ({ id, revision, data }) => {
      const tn = (window as unknown as { tn: { saveEntry: (input: unknown) => Promise<unknown>; trashEntry: (id: string) => Promise<unknown> } }).tn
      await tn.saveEntry({ id, expectedRevision: revision, data: { ...data, rawText: 'revenge trade' } })
      await tn.trashEntry(id)
    },
    first!
  )
  await page.reload()
  await openCalendar(page, { newJournalClock: CHICAGO })

  await drop(page, file)
  await settled(page)
  await expect(lines(page).getByTestId('import-line-note')).toHaveText(['In Trash', 'Already here'])
  await expect(lines(page).first().getByTestId('import-line-box')).not.toBeChecked()
  await expect(sheet(page).getByTestId('import-sum')).toHaveText('+$50 before fees')
  // Nothing to import as it stands: one button closes the sheet. Ticked, the trade comes back.
  await expect(runButton(page)).toHaveCount(0)
  await lines(page).first().getByTestId('import-line-box').check()
  await expect(lines(page).first().getByTestId('import-line-note')).toHaveText('Back from Trash')
  await expect(sheet(page).getByTestId('import-sum')).toHaveText('+$100 before fees')
  await runButton(page).click()
  await importedTo(page, '1 trade imported for Wed Nov 18')
  expect(byTime(await storedLog(app)).map((item) => [item.id, item.data.rawText])).toEqual([[first!.id, 'revenge trade'], [expect.any(String), '']])
  expect(await storedTrash(app)).toEqual([])
  await expect(dayPage(page).getByTestId('day-figure')).toContainText('+$100')
})

test('Restore in the Trash panel when the file brought the trade again since: his words go back on it, it is one trade, and Undo gives both back', async () => {
  const { app, page } = await start({ config: { accounts: [LEAD] } })
  await drop(page, [{ name: 'orders_history_1.csv', text: csvText(trip('14:35:00', '14:40:00')) }])
  await settled(page)
  await runButton(page).click()
  await importedTo(page, '1 trade imported for Wed Nov 18')
  const [first] = await storedLog(app)
  // Thrown away with words on it, then in again as an older version brought it: new, without them.
  await page.evaluate(
    async ({ id, revision, data }) => {
      const tn = (window as unknown as { tn: { saveEntry: (input: unknown) => Promise<unknown>; trashEntry: (id: string) => Promise<unknown>; createEntry: (input: unknown) => Promise<unknown> } }).tn
      await tn.saveEntry({ id, expectedRevision: revision, data: { ...data, rawText: 'revenge trade' } })
      await tn.trashEntry(id)
      await tn.createEntry({ id: 'entry-again-0001', data })
    },
    first!
  )
  await page.reload()
  await openCalendar(page, { newJournalClock: CHICAGO })
  await page.getByTestId('gear').click()
  await page.getByRole('menuitem', { name: 'Trash (1)' }).click()
  const panel = page.getByTestId('trash')
  await expect(panel.locator('.trash-row')).toHaveCount(1)
  await expect(panel).toContainText('revenge trade')
  await panel.getByTestId('restore-entry').click()
  await expect(toast(page)).toContainText('This trade was in your journal already, without notes. Yours are on it again.')
  // The copy without words is what Trash holds now.
  await expect(panel).not.toContainText('revenge trade')
  await expect(panel.locator('.trash-row')).toHaveCount(1)
  expect((await storedLog(app)).map((entry) => [entry.id, entry.data.rawText])).toEqual([[first!.id, 'revenge trade']])
  await toast(page).getByRole('button', { name: 'Undo' }).click()
  await expect.poll(async () => (await storedLog(app)).map((entry) => [entry.id, entry.data.rawText])).toEqual([['entry-again-0001', '']])
  expect((await storedTrash(app)).map((entry) => entry.id)).toEqual([first!.id])
})

test('a trade from a file: its menu offers nothing that would turn it into something else', async () => {
  const { app, page } = await start({ config: { accounts: [LEAD] } })
  await drop(page, [{ name: 'orders_history_1.csv', text: csvText([...trip('14:35:00', '14:40:00'), ...trip('14:50:00', '14:55:00')]) }])
  await settled(page)
  await runButton(page).click()
  await importedTo(page, '2 trades imported for Wed Nov 18')
  await dayPage(page).getByTestId('day-card-open').first().click()
  await page.getByTestId('entry-menu').click()
  const menu = page.getByRole('menu', { name: 'Trade' })
  await expect(menu).toBeVisible()
  expect(await menu.getByRole('menuitem').allTextContents()).toEqual(['Go through the 2 trades without notes', 'Move to Funded', 'Move to Trash'])
  await expect(menu.getByRole('menuitemcheckbox')).toHaveCount(0)
  await expect(menu.getByRole('separator')).toHaveCount(1)
  expect((await storedLog(app)).every((entry) => entry.data.kind === 'trade' && !entry.data.missed)).toBe(true)
})
