/**
 * His first funded days (DAY.md 5.1): a copier file with his three evals and a funded account in it.
 * Each trade is ONE trade that stands in both calendars, and each calendar counts its own accounts:
 * with Eval showing, with Funded showing, from a file of the funded account alone, on the next days,
 * and with the account's kind put right afterwards. Undo at each step, in the spreadsheet, on the
 * day pages (nothing is asked for twice), and in Q, which counts each decision once however many
 * accounts and calendars it was on. A backup of it and back: backup.spec.ts.
 *
 * Every check of a change reads what is stored as well as what is shown. The file, its accounts and
 * every price in it are made up.
 */
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import type { ElectronApplication, Locator, Page } from '@playwright/test'
import { entriesIn } from '@shared/trades/book'
import { defaultJournalConfig } from '@shared/trades/defaults'
import type { Account, Book, EntryData } from '@shared/trades/types'
import { expect, test } from './fixtures'
import { copyImageToClipboard, makePng, setAutocorrect } from './helpers'
import { launch, removeDataDir, type Launched } from './launch'
import { accountOf, blankEntry, dayRecord, fromFile, legOf, openCalendar, seedJournal, storedConfig, storedLog, trades, viewTab, type JournalHandle } from './trades-helpers'

const CHICAGO = 'America/Chicago'
const WEDNESDAY = '2026-11-18'
const THURSDAY = '2026-11-19'
/** 16:00 in Chicago that Wednesday: the afternoon after the file's session. */
const AFTERNOON = Date.UTC(2026, 10, 18, 22, 0)
const ONE_DAY = 24 * 60 * 60_000

/** One copied day of 8 trades on four accounts: before fees, +$256.25 on the leader and +$253.75 on each of the three others. */
const FOUR_ACCOUNTS = readFileSync(resolve(__dirname, '../fixtures/tradesyncer/day-four-accounts.csv'), 'utf8')
/** The same day with a funded account as its fourth, by the platform's own name for one. */
const FIRST_FUNDED = FOUR_ACCOUNTS.replaceAll('APEX-000000-04', 'PA-APEX-000000-04')
const [HEADER, ...ROWS] = FIRST_FUNDED.split('\r\n').filter((line) => line !== '')
/** The rows of the funded account alone. */
const FUNDED_ONLY = [HEADER!, ...ROWS.filter((line) => line.endsWith(',PA-APEX-000000-04'))].join('\r\n')
/** The next day's export: that day's orders on top of the ones before it, as the copier writes it. */
const TWO_DAYS = [HEADER!, ...ROWS.map((line) => line.replaceAll(WEDNESDAY, THURSDAY).replaceAll('1000000000', '1000000010')), ...ROWS].join('\r\n')

const EVALS: Account[] = ['01', '02', '03'].map((n, index) => accountOf(`acct-${n}`, { name: `Eval ${index + 1}`, platformIds: [`APEX-000000-${n}`] }))
const FUNDED = accountOf('acct-04', { name: 'Funded 1', kind: 'funded', color: 'violet', platformIds: ['PA-APEX-000000-04'] })

const live: Launched[] = []

test.afterEach(async () => {
  for (const ctx of live.splice(0)) {
    await ctx.quit()
    removeDataDir(ctx.dataDir)
  }
})

const setNow = (app: ElectronApplication, ms: number): Promise<void> => app.evaluate((_electron, at) => (globalThis as unknown as { __tnTest: JournalHandle & { setNow: (ms: number) => void } }).__tnTest.setNow(at), ms)

interface Start {
  accounts?: Account[]
  showing?: Book
  entries?: EntryData[]
}

/** The app that afternoon, his three evals named in setup, Trades open on the calendar. */
async function start({ accounts = EVALS, showing = 'eval', entries = [] }: Start = {}): Promise<Launched> {
  const base = defaultJournalConfig(CHICAGO, AFTERNOON)
  const ctx = await launch({ size: { width: 1040, height: 900 }, env: { TZ: CHICAGO } })
  live.push(ctx)
  await setAutocorrect(ctx.page, false)
  await setNow(ctx.app, AFTERNOON)
  await seedJournal(ctx.app, entries, { profile: base.profile, windows: base.windows, ui: showing === 'funded' ? { ...base.ui, book: 'funded' } : base.ui, accounts })
  await openCalendar(ctx.page)
  await inCalendar(ctx.page, showing)
  return ctx
}

const sheet = (page: Page): Locator => page.getByTestId('import-sheet')
const goes = (page: Page): Locator => sheet(page).getByTestId('import-book')
const dayPage = (page: Page): Locator => page.getByTestId('day-page')
const cards = (page: Page): Locator => dayPage(page).getByTestId('day-card')
const month = (page: Page): Locator => page.getByTestId('calendar-month-figure')

const inCalendar = (page: Page, book: Book): Promise<void> => expect(trades(page)).toHaveAttribute('data-book', book)

/** Flip by the switch's key, the keyboard off any field first (the page itself takes it). */
async function flip(page: Page, to: Book): Promise<void> {
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
  await page.keyboard.press('Control+Shift+E')
  await inCalendar(page, to)
}

/** Ctrl+Z as he presses it, the keyboard on the page and not in a field. */
async function undo(page: Page): Promise<void> {
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
  await page.keyboard.press('Control+z')
}

async function drop(page: Page, text: string): Promise<void> {
  await page.evaluate((csv) => {
    const transfer = new DataTransfer()
    transfer.items.add(new File([csv], 'orders_history_1.csv', { type: 'text/csv', lastModified: 0 }))
    const target = document.querySelector('[data-testid="trades"]')!
    target.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: transfer }))
    target.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: transfer }))
  }, text)
  await expect(sheet(page)).toBeVisible()
}

/** Enter in the sheet is Import; the day's page opens. */
async function importIt(page: Page): Promise<void> {
  await expect(sheet(page).getByTestId('import-run')).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(sheet(page)).toHaveCount(0)
  await expect(dayPage(page)).toBeVisible()
}

interface Kept {
  trades: number
  accounts: number
  cents: number
}

/** What is stored: how many trades there are, and what each calendar counts of them. */
async function stored(app: ElectronApplication): Promise<{ all: number } & Record<Book, Kept>> {
  const log = await storedLog(app)
  const of = (book: Book): Kept => {
    const own = entriesIn(log, book)
    const legs = own.flatMap((entry) => entry.data.legs)
    return { trades: own.length, accounts: new Set(legs.map((leg) => leg.accountId)).size, cents: legs.reduce((sum, leg) => sum + (leg.netCents ?? 0), 0) }
  }
  return { all: log.length, eval: of('eval'), funded: of('funded') }
}

const NOTHING = { all: 0, eval: { trades: 0, accounts: 0, cents: 0 }, funded: { trades: 0, accounts: 0, cents: 0 } }
/** The file's day where it belongs: three evals' money in Eval, the funded account's in Funded, 8 trades. */
const FIRST_DAY = { all: 8, eval: { trades: 8, accounts: 3, cents: 76_375 }, funded: { trades: 8, accounts: 1, cents: 25_375 } }

/** The day's page in each calendar, from the one showing: 8 trades, its own accounts and its own money. */
async function dayInBoth(page: Page, first: Book): Promise<void> {
  const says = { eval: ['+$763.75 before fees', 'on 3 accounts', '+$750'], funded: ['+$253.75 before fees', 'on 1 account', '+$250'] } as const
  for (const [at, book] of ([first, first === 'eval' ? 'funded' : 'eval'] as const).entries()) {
    if (at > 0) await flip(page, book)
    await expect(dayPage(page).getByTestId('day-book')).toHaveText(book === 'eval' ? 'Eval' : 'Funded')
    await expect(cards(page)).toHaveCount(8)
    await expect(dayPage(page).getByTestId('day-figure')).toHaveText(says[book][0])
    await expect(dayPage(page).getByTestId('day-accounts')).toHaveText(says[book][1])
    await expect(cards(page).first().getByTestId('day-card-figure')).toHaveText(says[book][2])
  }
}

// ---------------------------------------------------------------- the file

test('three evals and a new funded account in one file, Eval showing: the sheet says where the trades go, each calendar counts its own accounts, and Ctrl+Z takes them out of both', async () => {
  const { app, page } = await start()
  await drop(page, FIRST_FUNDED)
  // The one new account is called what its platform's name says it is, beforehand.
  await expect(sheet(page).getByTestId('import-account')).toHaveCount(1)
  await expect(sheet(page).getByTestId('import-account-name')).toHaveValue('Funded 1')
  await expect(sheet(page).getByTestId('import-account-kind')).toHaveText('Funded')
  // Where the trades go, in one line; each calendar's money by itself, never the two added.
  await expect(goes(page)).toHaveText('8 trades to Eval, 8 to Funded')
  await expect(sheet(page).getByTestId('import-sum')).toHaveText(['+$763.75 before fees', '+$253.75 before fees'])
  await expect(sheet(page).getByTestId('import-tally')).toHaveText('8 trades · 4 W 3 L 1 BE')
  await expect(sheet(page).getByTestId('import-total-sum')).toHaveText(['Eval, 3 accounts+$763.75', 'Funded, 1 account+$253.75'])
  await expect(sheet(page)).not.toContainText('1,017')
  expect(await stored(app)).toEqual(NOTHING)

  await importIt(page)
  await expect.poll(() => stored(app)).toEqual(FIRST_DAY)
  // One trade each, the funded account's part marked and nothing else: a version before this one still reads it.
  for (const { data } of await storedLog(app)) {
    expect('book' in data).toBe(false)
    expect(data.legs.map((leg) => leg.book ?? null).sort()).toEqual([null, null, null, 'funded'].sort())
  }
  expect((await storedConfig(app)).accounts.map((account) => [account.name, account.kind])).toEqual([['Eval 1', 'evaluation'], ['Eval 2', 'evaluation'], ['Eval 3', 'evaluation'], ['Funded 1', 'funded']])
  await dayInBoth(page, 'eval')
  await page.getByTestId('page-back').click()
  await expect(month(page)).toHaveText('+$253.75 before fees')
  await flip(page, 'eval')
  await expect(month(page)).toHaveText('+$763.75 before fees')

  // One Ctrl+Z: out of both calendars. The account stays named, so the same file again asks nothing.
  await undo(page)
  await expect.poll(() => stored(app)).toEqual(NOTHING)
  await flip(page, 'funded')
  await expect(page.getByTestId('calendar-empty')).toContainText('Nothing logged in November.')
  await flip(page, 'eval')
  await drop(page, FIRST_FUNDED)
  await expect(sheet(page).getByTestId('import-accounts')).toHaveCount(0)
  await expect(goes(page)).toHaveText('8 trades to Eval, 8 to Funded')
  await importIt(page)
  await expect.poll(() => stored(app)).toEqual(FIRST_DAY)
})

test('the same file with Funded showing: the same trades, the same money in each calendar, and the day opens in Funded', async () => {
  const { app, page } = await start({ showing: 'funded' })
  await drop(page, FIRST_FUNDED)
  await expect(sheet(page).getByTestId('import-account-kind')).toHaveText('Funded')
  await expect(goes(page)).toHaveText('8 trades to Eval, 8 to Funded')
  // The calendar showing first.
  await expect(sheet(page).getByTestId('import-sum')).toHaveText(['+$253.75 before fees', '+$763.75 before fees'])
  await importIt(page)
  await expect.poll(() => stored(app)).toEqual(FIRST_DAY)
  await dayInBoth(page, 'funded')
})

test('nothing set up yet, Eval showing: the three evals and the funded one are called what they are, and each calendar gets its own', async () => {
  const { app, page } = await start({ accounts: [] })
  await drop(page, FIRST_FUNDED)
  await expect(sheet(page).getByTestId('import-account')).toHaveCount(4)
  await expect(sheet(page).getByTestId('import-account-kind')).toHaveText(['Evaluation', 'Evaluation', 'Evaluation', 'Funded'])
  await expect(goes(page)).toHaveText('8 trades to Eval, 8 to Funded')
  await importIt(page)
  await expect.poll(() => stored(app)).toEqual(FIRST_DAY)
})

test('a file of the funded account alone, dropped on Eval: it says so, the trades go to Funded and the day opens there; the evals’ file joins the same trades', async () => {
  const { app, page } = await start({ accounts: [...EVALS, FUNDED] })
  await drop(page, FUNDED_ONLY)
  await expect(goes(page)).toHaveText('8 trades to Funded')
  await importIt(page)
  await inCalendar(page, 'funded')
  await expect(cards(page)).toHaveCount(8)
  await expect(dayPage(page).getByTestId('day-figure')).toHaveText('+$253.75 before fees')
  await expect.poll(() => stored(app)).toEqual({ ...FIRST_DAY, eval: NOTHING.eval })
  // A Funded trade as it always was: the trade itself says so.
  expect((await storedLog(app)).every(({ data }) => data.book === 'funded' && data.legs.every((leg) => !('book' in leg)))).toBe(true)

  // The whole day's file after it: the evals' parts join the same 8 trades, in Eval.
  await drop(page, FIRST_FUNDED)
  await expect(sheet(page).getByTestId('import-line')).toHaveCount(8)
  await expect(goes(page)).toHaveText('8 trades to Eval')
  await importIt(page)
  await expect.poll(() => stored(app)).toEqual(FIRST_DAY)
  // And taken back, one step: Funded as it was.
  await undo(page)
  await expect.poll(() => stored(app)).toEqual({ ...FIRST_DAY, eval: NOTHING.eval })
})

test('the next day: the export with both days in it asks nothing, brings only the new day, to both calendars, and its Undo leaves the first day', async () => {
  const { app, page } = await start({ accounts: [...EVALS, FUNDED] })
  await drop(page, FIRST_FUNDED)
  await importIt(page)
  await page.getByTestId('page-back').click()

  await setNow(app, AFTERNOON + ONE_DAY)
  await drop(page, TWO_DAYS)
  await expect(sheet(page).getByTestId('import-accounts')).toHaveCount(0)
  await expect(sheet(page).getByTestId('import-line')).toHaveCount(16)
  await expect(sheet(page).locator('[data-testid="import-line"][data-action="same"]')).toHaveCount(8)
  await expect(goes(page)).toHaveText('8 trades to Eval, 8 to Funded')
  await importIt(page)
  await expect(dayPage(page)).toContainText('Thursday, November 19')
  await expect.poll(() => stored(app)).toEqual({ all: 16, eval: { trades: 16, accounts: 3, cents: 152_750 }, funded: { trades: 16, accounts: 1, cents: 50_750 } })
  await dayInBoth(page, 'eval')
  await undo(page)
  await expect.poll(() => stored(app)).toEqual(FIRST_DAY)
})

// ---------------------------------------------------------------- one set of words

test('words put on a trade in one calendar are on it in the other, and Ctrl+Z takes them off in both; moving is not offered for a trade in both', async () => {
  const { app, page } = await start({ accounts: [...EVALS, FUNDED] })
  await drop(page, FIRST_FUNDED)
  await importIt(page)
  await flip(page, 'funded')
  const box = dayPage(page).getByTestId('day-box')
  await box.click()
  await page.keyboard.type('long 6902 off the fvg took the target at 6912.')
  await page.keyboard.press('Enter')
  await expect(cards(page).first().getByTestId('day-card-words')).toContainText('off the fvg')
  await flip(page, 'eval')
  await expect(cards(page).first().getByTestId('day-card-words')).toContainText('off the fvg')
  // Nothing of the accounts or the money moved.
  expect(await stored(app)).toEqual(FIRST_DAY)

  // Its page: the accounts of the calendar showing, and no "Move to Funded".
  await cards(page).first().getByTestId('day-card-open').click()
  const entry = page.getByTestId('entry-page')
  await expect(entry.getByTestId('entry-book')).toHaveText('Eval')
  await expect(entry.getByTestId('entry-net')).toHaveText('+$750')
  await expect(entry.getByTestId('trade-accounts')).toContainText(/^Eval 1, Eval 2, Eval 3 × 5 MES/)
  await entry.getByTestId('entry-menu').click()
  await expect(page.getByRole('menuitem', { name: 'Move to Trash' })).toBeVisible()
  await expect(page.getByRole('menuitem', { name: /^Move to (Eval|Funded)/ })).toHaveCount(0)
  await page.keyboard.press('Escape')
  // The switch works as it always has: a trade's page closes onto its day in the other calendar. There, the same trade as that one has it.
  await flip(page, 'funded')
  await expect(entry).toHaveCount(0)
  await cards(page).first().getByTestId('day-card-open').click()
  await expect(entry.getByTestId('entry-book')).toHaveText('Funded')
  await expect(entry.getByTestId('entry-net')).toHaveText('+$250')
  await expect(entry.getByTestId('trade-accounts')).toContainText(/^Funded 1 × 5 MES/)
  await page.getByTestId('page-back').click()
  await flip(page, 'eval')

  await undo(page)
  await expect(cards(page).first().getByTestId('day-card-words')).toHaveCount(0)
  await flip(page, 'funded')
  await expect(cards(page).first().getByTestId('day-card-words')).toHaveCount(0)
  expect(await stored(app)).toEqual(FIRST_DAY)
})

// ---------------------------------------------------------------- the kind put right afterwards

/** Journal setup on the accounts, from the Accounts lens, and one account's row in it. */
async function setupRow(page: Page, id: string): Promise<Locator> {
  await page.getByTestId('lens-accounts').click()
  await page.getByRole('menuitem', { name: 'Journal setup…' }).click()
  await expect(page.getByTestId('journal-setup')).toBeVisible()
  return page.locator(`[data-testid="setup-account"][data-id="${id}"]`)
}
async function setKind(page: Page, row: Locator, kind: string): Promise<void> {
  await row.getByTestId('setup-account-kind').click()
  await page.getByRole('menuitemcheckbox', { name: kind, exact: true }).click()
  await expect(row.getByTestId('setup-account-kind')).toHaveText(kind)
}

test('the kind put right afterwards: nothing moves by itself, one action takes the days along, and Undo brings each step back', async () => {
  // Its name says nothing, so it came in as an eval, with Eval showing.
  const { app, page } = await start()
  await drop(page, FOUR_ACCOUNTS)
  await expect(sheet(page).getByTestId('import-account-kind')).toHaveText('Evaluation')
  // All of it goes to the calendar showing: nothing to say.
  await expect(goes(page)).toHaveCount(0)
  await importIt(page)
  const allEval = { all: 8, eval: { trades: 8, accounts: 4, cents: 101_750 }, funded: NOTHING.funded }
  await expect.poll(() => stored(app)).toEqual(allEval)
  await page.getByTestId('page-back').click()
  const id = (await storedConfig(app)).accounts.find((account) => account.name === 'Eval 4')!.id

  const row = await setupRow(page, id)
  const note = row.getByTestId('setup-kind-note')
  await setKind(page, row, 'Funded')
  await expect(note).toHaveText('From now on its trades go to Funded. The day it has in Eval stays there. Move it to Funded Undo')
  await expect.poll(async () => (await storedConfig(app)).accounts.find((account) => account.id === id)?.kind).toBe('funded')
  expect(await stored(app)).toEqual(allEval)

  // The one action: the account's days go along, the evals' stay.
  await note.getByTestId('setup-kind-move').click()
  await expect(note).toHaveText('That day is in Funded now. Undo')
  await expect.poll(() => stored(app)).toEqual(FIRST_DAY)
  await expect(month(page)).toHaveText('+$763.75 before fees')
  // Undo takes back the move, then the kind.
  await expect(note.getByTestId('setup-kind-undo')).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(note).toContainText('The day it has in Eval stays there.')
  await expect.poll(() => stored(app)).toEqual(allEval)
  await note.getByTestId('setup-kind-undo').click()
  await expect(note).toHaveCount(0)
  await expect(row.getByTestId('setup-account-kind')).toHaveText('Evaluation')
  await expect.poll(async () => (await storedConfig(app)).accounts.find((account) => account.id === id)?.kind).toBe('evaluation')
  expect(await stored(app)).toEqual(allEval)

  // For good this time. The next day goes where the kind says, and the day already in stays where it is.
  await setKind(page, row, 'Funded')
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('journal-setup')).toHaveCount(0)
  await setNow(app, AFTERNOON + ONE_DAY)
  await drop(page, TWO_DAYS.replaceAll('PA-APEX-000000-04', 'APEX-000000-04'))
  await expect(sheet(page).locator('[data-testid="import-line"][data-action="same"]')).toHaveCount(8)
  await expect(goes(page)).toHaveText('8 trades to Eval, 8 to Funded')
  await importIt(page)
  await expect.poll(() => stored(app)).toEqual({ all: 16, eval: { trades: 16, accounts: 4, cents: 101_750 + 76_375 }, funded: { trades: 8, accounts: 1, cents: 25_375 } })

  // Stats says each account's days in the calendar showing, and no total by a kind it did not have then.
  await page.getByTestId('page-back').click()
  await viewTab(page, 'stats').click()
  await page.getByTestId('stats-tab-accounts').click()
  const account = page.locator(`[data-testid="account-card"][data-key="${id}"]`)
  await expect(account).toContainText('+$253.75')
  await expect(account).toContainText('8 trades')
  await expect(account).not.toContainText('funded')
  await expect(page.getByRole('heading', { name: 'By kind' })).toHaveCount(0)
})

// ---------------------------------------------------------------- the spreadsheet

test('More › Export CSV of a day in both calendars: one row for each account, each saying its own calendar', async () => {
  const { app, page } = await start({ accounts: [...EVALS, FUNDED] })
  await drop(page, FIRST_FUNDED)
  await importIt(page)
  await page.getByTestId('page-back').click()
  const dir = mkdtempSync(join(tmpdir(), 'tn-funded-csv-'))
  const file = join(dir, 'both.csv')
  try {
    await app.evaluate(({ dialog }, path) => {
      dialog.showSaveDialog = (async () => ({ canceled: false, filePath: path })) as unknown as typeof dialog.showSaveDialog
    }, file)
    await page.getByTestId('trades-more').click()
    await page.getByRole('menuitem', { name: 'Export CSV' }).click()
    await expect(page.locator('.toast').filter({ hasText: 'Exported' })).toHaveText(/^Exported 8 entries from both calendars/)
    const lines = readFileSync(file, 'utf8').slice(1).split('\r\n').filter(Boolean).map((line) => line.split(','))
    const at = (name: string): number => lines[0]!.indexOf(name)
    const rows = lines.slice(1).map((cells) => ({ id: cells[at('entry id')]!, calendar: cells[at('calendar')]!, account: cells[at('account')]!, net: Number(cells[at('net')]) }))
    expect(rows).toHaveLength(32)
    expect(new Set(rows.map((row) => row.id)).size).toBe(8)
    expect([...new Set(rows.map((row) => `${row.calendar} ${row.account}`))].sort()).toEqual(['Eval Eval 1', 'Eval Eval 2', 'Eval Eval 3', 'Funded Funded 1'])
    const sum = (calendar: string): number => rows.filter((row) => row.calendar === calendar).reduce((total, row) => total + row.net, 0)
    expect([sum('Eval'), sum('Funded')]).toEqual([763.75, 253.75])
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

// ---------------------------------------------------------------- the day pages: nothing asked twice

test('what one page of a date holds is not asked for on the other: one dim line opens it, and Back returns', async () => {
  const words = 'Slept badly, took only what I had marked.'
  const { app, page } = await start({
    accounts: [...EVALS, FUNDED],
    entries: [dayRecord(WEDNESDAY, { loggedAt: AFTERNOON - 1000, rawText: words, dayNotes: { morning: 'Long above the overnight high, or nothing.', writeUps: [] } })]
  })
  await drop(page, FIRST_FUNDED)
  await importIt(page)
  await expect(dayPage(page).getByTestId('day-plan')).toHaveValue('Long above the overnight high, or nothing.')
  await expect(dayPage(page).locator('.dp-elsewhere')).toHaveCount(0)
  await copyImageToClipboard(app, makePng(640, 360, [120, 90, 40]))
  await dayPage(page).getByTestId('day-chart-choose').focus()
  await page.keyboard.press('Control+V')
  await expect(dayPage(page).getByTestId('day-chart-picture')).toHaveCount(1)

  // Funded's page of the date: no plan to type again, no story to tell again, and the keyboard is not put in the box.
  await flip(page, 'funded')
  await expect(dayPage(page).getByTestId('day-book')).toHaveText('Funded')
  await expect(dayPage(page).getByTestId('day-plan')).toHaveCount(0)
  await expect(dayPage(page).getByTestId('day-box')).toHaveAttribute('placeholder', 'More about the day, or about a trade')
  await expect(dayPage(page).getByTestId('day-box')).not.toBeFocused()
  await expect(dayPage(page).getByTestId('day-about-elsewhere')).toHaveText('Your words about the day are in Eval')
  const plan = dayPage(page).getByTestId('day-plan-elsewhere')
  await expect(plan).toHaveText('Your plan is in Eval')
  await plan.click()
  await inCalendar(page, 'eval')
  await expect(dayPage(page).getByTestId('day-plan')).toHaveValue('Long above the overnight high, or nothing.')
  await expect(dayPage(page).getByTestId('day-about')).toContainText('About the day')
  await page.getByTestId('page-back').click()
  await inCalendar(page, 'funded')
  await expect(dayPage(page).getByTestId('day-book')).toHaveText('Funded')

  // Nor the day's chart, which has every trade of the date drawn on it there.
  await expect(dayPage(page).getByTestId('day-chart-invite')).toHaveCount(0)
  await expect(dayPage(page).getByTestId('day-chart-elsewhere')).toHaveText('The day’s chart is in Eval')
  await dayPage(page).getByTestId('day-chart-elsewhere').click()
  await inCalendar(page, 'eval')
  await expect(dayPage(page).getByTestId('day-chart-picture')).toHaveCount(1)
  await page.getByTestId('page-back').click()
  await inCalendar(page, 'funded')

  // He can still say more there: it is this page's, and its line about it goes.
  await dayPage(page).getByTestId('day-box').click()
  await page.keyboard.type('Traded the funded one half as big on purpose.')
  await page.keyboard.press('Enter')
  await expect(dayPage(page).getByTestId('day-about')).toBeVisible()
  await expect(dayPage(page).getByTestId('day-about-elsewhere')).toHaveCount(0)
  await expect(plan).toBeVisible()
})

// ---------------------------------------------------------------- Q

/** 16 decisions over 12 days, 12 won and 4 lost, on an eval; and on a funded account as well when asked, as parts of the same trades or as trades of their own (how a journal from before holds them). */
function sixteen(also: 'nothing' | 'parts' | 'copies'): EntryData[] {
  const days = ['02', '03', '04', '05', '06', '09', '10', '11', '12', '13', '16', '17']
  return Array.from({ length: 16 }, (_, i): EntryData[] => {
    const won = i % 4 !== 0
    const entryMin = 520 + (i >= 12 ? 40 : 0)
    const trade = blankEntry({ day: `2026-11-${days[i % 12]!}`, loggedAt: AFTERNOON - ONE_DAY, entryMin, exitMin: entryMin + 6, direction: 'long', instrument: 'MES', entryPrice: 690_000, outcome: won ? 'win' : 'loss' })
    const [evals, funded] = [legOf('acct-01', won ? 10_000 : -9_000), legOf('acct-04', won ? 5_000 : -4_500)]
    const filed = (data: EntryData, account: string): EntryData => {
      const { imported } = fromFile(data, undefined, CHICAGO)
      return { ...data, imported: { ...imported!, trades: [{ ...imported!.trades[0]!, account }] } }
    }
    if (also === 'nothing') return [filed({ ...trade, legs: [evals] }, 'APEX-000000-01')]
    if (also === 'parts') return [filed({ ...trade, legs: [evals, { ...funded, book: 'funded' }] }, 'APEX-000000-01')]
    return [filed({ ...trade, legs: [evals] }, 'APEX-000000-01'), filed({ ...trade, legs: [funded], book: 'funded' }, 'PA-APEX-000000-04')]
  }).flat()
}

for (const also of ['nothing', 'parts', 'copies'] as const) {
  test(`Q counts 16 decisions as 16 ${also === 'nothing' ? 'on an eval alone' : also === 'parts' ? 'when a funded account took them too' : 'in a journal that holds each of them once in each calendar'}`, async () => {
    const { page } = await start({ accounts: [...EVALS, FUNDED], entries: sixteen(also) })
    await page.getByTestId('tab-q').click()
    const input = page.getByTestId('q-root').getByRole('textbox', { name: 'Message Q' })
    const ask = async (question: string): Promise<Locator> => {
      const had = await page.locator('.q-bubble').count()
      await input.fill(question)
      await input.press('Enter')
      await expect(page.locator('.q-bubble')).toHaveCount(had + 2)
      return page.locator('.q-bubble').last()
    }
    // 16, not 32: under the minimum of 30, so no rate.
    const rate = await ask('What is my win rate?')
    await expect(rate).toContainText(also === 'nothing' ? '12 of 16 won, +$840.' : '12 of 16 won, +$840 in Eval.')
    await expect(rate).not.toContainText('32')
    await expect(rate).not.toContainText('%')
    // The dollars are the calendar showing's, named only when there is another.
    await expect(await ask('How much did I make this month?')).toContainText(also === 'nothing' ? /^This month: \+\$840, 12 of 16 won\./ : /^This month: \+\$840 in Eval, 12 of 16 won\./)

    // Its pages with dollars follow the calendar showing and say which. (What if learns from the first 70% of the days.)
    const lab = page.getByTestId('q-lab')
    const home = page.locator('.q-header').getByRole('button', { name: 'Lab', exact: true })
    for (const [name, tag, says] of [['Behavior', 'behavior-book', '16 trades'], ['What if', 'scenarios-book', '12 trades · 8 days']] as const) {
      await home.click()
      await lab.locator('button').filter({ has: page.getByText(name, { exact: true }) }).first().click()
      await expect(lab.getByTestId(tag)).toHaveText('Eval')
      // Beside the title, in Q's own ink: Q is light whatever theme the app has.
      await expect(lab.getByRole('heading', { level: 1 })).toHaveText(name === 'What if' ? 'What if?' : name)
      await expect(lab.getByTestId(tag)).toHaveCSS('color', 'rgb(83, 102, 103)')
      await expect(lab).toContainText(says)
    }
    await expect(lab).toContainText('Recorded+$630')
  })
}
