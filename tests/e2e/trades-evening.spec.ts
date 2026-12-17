/**
 * His first evening with the day rebuild (DAY.md 5.3.7, 5.10, 5.11), on made-up data: a journal
 * 0.2.0 left on New York's clock holds ONE "several trades" entry for a day whose words tell that
 * day's trades; the computer is in Chicago. He opens the day, answers the clock question, splits
 * the entry into its trades and drops the copier's file (tests/fixtures/tradesyncer/
 * day-four-accounts.csv, its README has the trades): the day ends with exactly the file's trades
 * plus the ones the file does not hold, on exactly four accounts, every file trade's card with the
 * README's money, his words on each trade, the day's line the file's sum. The two the file does
 * not hold are his words alone: said only, in no figure, until a file confirms them. The same
 * file again changes nothing, and importing first then splitting ends the same.
 *
 * Every account, price and sentence here is made up.
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type { ElectronApplication, Locator, Page } from '@playwright/test'
import { defaultJournalConfig } from '@shared/trades/defaults'
import { entryNet, isSaidOnly } from '@shared/trades/math'
import type { Account, Entry, EntryData, JournalConfig } from '@shared/trades/types'
import { money } from '../../src/renderer/src/trades/format'
import { expect, test } from './fixtures'
import { launch, removeDataDir, type Launched } from './launch'
import { blankEntry, fromFile, legOf, openCalendar, seedJournal, storedConfig, storedLog, storedTrash, type JournalHandle } from './trades-helpers'

interface Handle extends JournalHandle {
  setNow: (ms: number) => void
}

const CHICAGO = 'America/Chicago'
const NEW_YORK = 'America/New_York'
const DAY = '2026-11-18'
/** 16:00 in Chicago on the fixture's day. */
const AFTERNOON = Date.UTC(2026, 10, 18, 22, 0)
const PLATFORM = ['APEX-000000-01', 'APEX-000000-02', 'APEX-000000-03', 'APEX-000000-04']

// The day as he would write it: how he slept and his bias, two trades the file does not hold
// (8:20 and 8:27), then the file's eight; the second of them a scalp told with no time.
const WRITE_UP =
  'slept ok, bias was long above 6900. first one 8:20 shorted 5 at 6890.00 covered at 6893.50 for a loss, chased it. ' +
  'then 8:27 long 5 at 6895.00 sold 6898.25 at 8:30 quick one. ' +
  '8:35 long 5 at 6902.00 off the fvg, sold 6912.00 at 8:41 at the target. ' +
  'after that some scalps once the highs got taken, bought shorts 5 at 6915.50. Bought at 6913.00. ' +
  'long again 6909.75 at 8:50 got stopped out 6906.50 was impatient. ' +
  'short 6904.00 8:55 stopped 6907.00 revenge trade. ' +
  'long 5 at 6908.00 9:05 moved my stop to entry and got stopped out at 6908.00 9:09. ' +
  'bought 6 at 6911.00 9:20 sold 6913.50 9:31. ' +
  'short 6914.25 at 9:39 stopped 6916.75. ' +
  'last one short 7 at 6918.00 9:50 covered 6915.50 9:52. ' +
  'overall ok day, need to stop chasing'

/**
 * The day's trades in time order, as the README has them (all four accounts together), with the
 * two the file does not hold worked out from his words at 5 contracts on each of the four.
 */
const TRUTH: Array<{ time: string; file: boolean; cents: number; words: string }> = [
  { time: '8:20', file: false, cents: -35_000, words: 'first one 8:20 shorted 5' },
  { time: '8:27', file: false, cents: 32_500, words: 'then 8:27 long 5 at 6895.00' },
  { time: '8:35', file: true, cents: 25_000 * 4, words: '8:35 long 5 at 6902.00' },
  { time: '8:44', file: true, cents: 6_250 + 5_625 * 3, words: 'bought shorts 5 at 6915.50' },
  { time: '8:50', file: true, cents: -8_125 * 4, words: 'long again 6909.75' },
  { time: '8:55', file: true, cents: -7_500 * 4, words: 'short 6904.00 8:55' },
  { time: '9:05', file: true, cents: 0, words: 'long 5 at 6908.00 9:05' },
  { time: '9:20', file: true, cents: 7_500 + 7_875 * 3, words: 'bought 6 at 6911.00 9:20' },
  { time: '9:39', file: true, cents: -6_250 * 4, words: 'short 6914.25 at 9:39' },
  { time: '9:50', file: true, cents: 8_750 * 4, words: 'last one short 7' }
]
/** The day's line: the file's trades alone. The two made from his words are said only, in no figure. */
const DAY_CENTS = TRUTH.filter((trade) => trade.file).reduce((sum, trade) => sum + trade.cents, 0)

const live: Launched[] = []
test.afterEach(async () => {
  for (const ctx of live.splice(0)) {
    await ctx.quit()
    removeDataDir(ctx.dataDir)
  }
})

const setNow = (app: ElectronApplication, ms: number): Promise<void> => app.evaluate((_electron, at) => (globalThis as unknown as { __tnTest: Handle }).__tnTest.setNow(at), ms)
const fixture = (): string => readFileSync(resolve(__dirname, '../fixtures/tradesyncer/day-four-accounts.csv'), 'utf8')

const account = (index: number): Account => ({ id: `acct-eval-${index + 1}`, name: `Eval ${index + 1}`, firm: 'Apex', kind: 'evaluation', sizeCents: null, color: 'blue', archived: false, platformIds: [PLATFORM[index]!] })

type Journal = 'unnamed' | 'named'

/**
 * The app on a journal as 0.2.0 left it: New York's clock, never compared with this computer's
 * (Chicago), and one "several trades" entry holding the day's write-up. `named`: his four
 * accounts are in Journal setup with the copier's names, and the old entry is on them; otherwise
 * the journal has no account and the old entry says "on 4 accounts".
 */
async function oldJournal(journal: Journal): Promise<Launched> {
  const ctx = await launch({ size: { width: 960, height: 900 }, env: { TZ: CHICAGO } })
  live.push(ctx)
  await setNow(ctx.app, AFTERNOON)
  await ctx.page.evaluate((clock) => (window as unknown as { tn: { loadJournal: (zone?: string) => Promise<unknown> } }).tn.loadJournal(clock), NEW_YORK)
  const accounts = journal === 'named' ? PLATFORM.map((_, index) => account(index)) : []
  const legs = journal === 'named' ? accounts.map((item) => legOf(item.id, null, { contracts: 5 })) : [legOf(null, 60_000, { unnamed: { count: 4, kind: 'evaluation', firm: null }, contracts: 5 })]
  const run: EntryData = blankEntry({ kind: 'run', day: DAY, loggedAt: AFTERNOON, instrument: 'MES', contracts: 5, tradeCountMin: 10, tradeCountMax: 10, legs, rawText: WRITE_UP })
  await seedJournal(ctx.app, [run], { profile: defaultJournalConfig().profile, accounts })
  await openCalendar(ctx.page, { newJournalClock: NEW_YORK })
  return ctx
}

const dayPage = (page: Page): Locator => page.getByTestId('day-page')
const sheet = (page: Page): Locator => page.getByTestId('import-sheet')

async function openDay(page: Page): Promise<void> {
  await page.locator(`[data-testid="calendar-day"][data-day="${DAY}"]`).click()
  await expect(dayPage(page)).toBeVisible()
}

async function useChicago(app: ElectronApplication, page: Page): Promise<void> {
  const line = dayPage(page).getByTestId('day-clock')
  await expect(line.getByTestId('day-clock-use')).toHaveText('Use Chicago time')
  await line.getByTestId('day-clock-use').click()
  await expect(line).toHaveCount(0)
  await expect.poll(async () => (await storedConfig(app)).profile.timeZone).toBe(CHICAGO)
}

async function split(page: Page): Promise<void> {
  await dayPage(page).getByTestId('day-split').click()
  await expect(dayPage(page).getByTestId('day-split-answer')).toContainText('The old entry is in the Trash.')
  await expect(dayPage(page).getByTestId('day-split')).toHaveCount(0)
}

/** Drop the file on the Trades tab, as from the file manager, and wait for the sheet to be in. */
async function dropFile(page: Page): Promise<void> {
  await page.evaluate((text) => {
    const transfer = new DataTransfer()
    transfer.items.add(new File([text], 'orders_history_1.csv', { type: 'text/csv', lastModified: 0 }))
    const target = document.querySelector('[data-testid="trades"]')!
    target.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: transfer }))
    target.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: transfer }))
  }, fixture())
  await expect(sheet(page)).toBeVisible()
  await sheet(page).evaluate((el) => Promise.all(el.getAnimations({ subtree: true }).map((animation) => animation.finished)))
}

async function importFile(page: Page): Promise<void> {
  await dropFile(page)
  await sheet(page).getByTestId('import-run').click()
  await expect(sheet(page)).toHaveCount(0)
  await expect(dayPage(page)).toBeVisible()
}

/** The day's stored trades in time order. */
async function dayTrades(app: ElectronApplication): Promise<Entry[]> {
  return (await storedLog(app)).filter((entry) => entry.data.day === DAY).sort((a, b) => (a.data.entryMin ?? 1440) - (b.data.entryMin ?? 1440))
}

/** What the evening ends with, stored and shown, checked against the truth; returned to compare one order with the other. */
async function theDay(app: ElectronApplication, page: Page): Promise<unknown> {
  await expect.poll(async () => (await dayTrades(app)).length).toBe(TRUTH.length)
  const config: JournalConfig = await storedConfig(app)
  const trades = await dayTrades(app)
  // Exactly the four accounts of the file, each with the copier's name.
  expect(config.accounts.filter((item) => !item.archived).map((item) => item.platformIds?.[0]).sort()).toEqual(PLATFORM)
  const platformOf = (id: string | null): string => config.accounts.find((item) => item.id === id)?.platformIds?.[0] ?? `(${id})`
  for (const [index, trade] of trades.entries()) {
    const truth = TRUTH[index]!
    const label = `trade ${index + 1} at ${truth.time}`
    expect(trade.data.kind, label).toBe('trade')
    expect(!!trade.data.imported, label).toBe(truth.file)
    expect(trade.data.rawText, label).toContain(truth.words)
    expect(trade.data.legs.filter((leg) => leg.status === 'taken').map((leg) => platformOf(leg.accountId)).sort(), label).toEqual(PLATFORM)
    // Only the file makes a trade: one the file does not hold is said only. What his words work out to is kept
    // on it all the same (the README's money), for the day a file confirms it.
    expect(isSaidOnly(trade.data), label).toBe(!truth.file)
    if (!truth.file) expect(entryNet(fromFile(trade.data), { type: 'all' }, config).cents, label).toBe(truth.cents)
  }
  // His opening words went to the day, not onto the first trade.
  expect(trades[0]!.data.rawText).not.toContain('bias')

  // Shown: one card per trade, his words on each; the file's trades with the README's money, the two made
  // from his words said only and with no figure; the day's line the file's sum.
  const day = dayPage(page)
  const cards = day.getByTestId('day-card')
  await expect(cards).toHaveCount(TRUTH.length)
  for (const [index, truth] of TRUTH.entries()) {
    const card = cards.nth(index)
    await expect(card.getByTestId('day-card-time')).toHaveText(truth.time)
    if (truth.file) await expect(card.getByTestId('day-card-figure')).toHaveText(money(truth.cents)!)
    else await expect(card.getByTestId('day-card-figure')).toHaveCount(0)
    await expect(card.getByTestId('day-card-said-only')).toHaveCount(truth.file ? 0 : 1)
    await expect(card.getByTestId('day-card-words')).toContainText(truth.words.slice(0, 12))
  }
  await expect(day.getByTestId('day-card-from-words')).toHaveCount(2)
  await expect(day.getByTestId('day-counts')).toContainText('2 said only')
  // The file has no fees.
  await expect(day.getByTestId('day-figure')).toHaveText(`${money(DAY_CENTS)!} before fees`)
  await expect(day.getByTestId('day-accounts')).toHaveText('on 4 accounts')
  expect(await storedTrash(app)).toHaveLength(1)

  return trades.map((trade) => ({
    kind: trade.data.kind, day: trade.data.day, entryMin: trade.data.entryMin, exitMin: trade.data.exitMin, direction: trade.data.direction, contracts: trade.data.contracts,
    entryPrice: trade.data.entryPrice, exitPrice: trade.data.exitPrice, rawText: trade.data.rawText, imported: !!trade.data.imported,
    legs: trade.data.legs.map((leg) => [platformOf(leg.accountId), leg.contracts, leg.netCents, leg.netFrom, leg.status]).sort()
  }))
}

/** The same file again: every line already here, and Import writes nothing. */
async function sameFileAgain(app: ElectronApplication, page: Page): Promise<void> {
  const before = await storedLog(app)
  await dropFile(page)
  const lines = sheet(page).getByTestId('import-line')
  await expect(lines).toHaveCount(8)
  for (let index = 0; index < 8; index++) await expect(lines.nth(index)).toHaveAttribute('data-action', 'same')
  await page.keyboard.press('Escape')
  await expect(sheet(page)).toHaveCount(0)
  expect(await storedLog(app)).toEqual(before)
}

/** The evening in one order or the other, ending on the day page; what the day holds. */
async function evening(journal: Journal, order: 'split first' | 'import first'): Promise<{ ctx: Launched; day: unknown }> {
  const ctx = await oldJournal(journal)
  await openDay(ctx.page)
  await useChicago(ctx.app, ctx.page)
  if (order === 'split first') {
    await split(ctx.page)
    await importFile(ctx.page)
  } else {
    await importFile(ctx.page)
    await expect(dayPage(ctx.page).getByTestId('day-split')).toHaveCount(1)
    await split(ctx.page)
  }
  return { ctx, day: await theDay(ctx.app, ctx.page) }
}

test('his first evening, his accounts named in setup: clock, Split, the copier’s file; the same file again; import first then split ends the same', async () => {
  const first = await evening('named', 'split first')
  await sameFileAgain(first.ctx.app, first.ctx.page)
  const other = await evening('named', 'import first')
  expect(other.day).toEqual(first.day)
})

test('his first evening, no account named yet: the copier’s file first, then Split; the same file again', async () => {
  const { ctx } = await evening('unnamed', 'import first')
  await sameFileAgain(ctx.app, ctx.page)
})

// The trades made from his words carry the old entry's "4 accounts" until the file names them:
// Import writes ImportPlan.alongside (the day's accounts for the trades the file does not hold).
test('his first evening, no account named yet: Split, then the copier’s file, ends as importing first', async () => {
  const first = await evening('unnamed', 'split first')
  await sameFileAgain(first.ctx.app, first.ctx.page)
  const other = await evening('unnamed', 'import first')
  expect(other.day).toEqual(first.day)
})
