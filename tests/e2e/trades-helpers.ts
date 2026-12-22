/**
 * Shared by the desktop tests of the Trades tab (tests/e2e/trades-*.spec.ts).
 *
 * Entries are seeded through the library in the main process (__tnTest.library), the same
 * calls the window's IPC ends in, so what a test starts from went through the real sanitising
 * and the real database. Seed BEFORE the Trades tab is first opened: the journal is fetched once,
 * on first use. Everything built here is made up for the test: no figure stands for a real trade.
 *
 * Since 0.3.0 the tab opens on the calendar, and a new journal starts on the computer's clock.
 * `openTrades` keeps what the specs were written against: it lands on the list of trades, and a
 * journal that is new starts on New York time whatever clock the test machine is on. Use
 * `openCalendar` for the tab as he first sees it.
 */
import { randomUUID } from 'node:crypto'
import { expect, type ElectronApplication, type Locator, type Page } from '@playwright/test'
import { momentOf } from '@shared/trades/time'
import type { Account, Entry, EntryData, ImportMark, JournalConfig, JournalSnapshot, Leg } from '@shared/trades/types'
import type { TrashEntry } from '@shared/types'
import { money } from '../../src/renderer/src/trades/format'

/** What these tests reach in the main process. */
export interface JournalHandle {
  library: {
    loadJournal: () => JournalSnapshot
    getJournalConfig: () => JournalConfig
    saveJournalConfig: (config: unknown) => { config: JournalConfig; keptAccountIds: string[] }
    createEntry: (input: { id: string; data: EntryData }) => { entry: Entry }
    trashEntry: (id: string) => { trashCount: number }
    listTrash: () => TrashEntry[]
  }
  now: () => number
}

/**
 * A line of text the app writes, as its drawn figures read: in a line, a minus is joined to its dollars by a character
 * nothing can break at (shared/trades/minus.ts); a drawn figure is one box, which needs none.
 */
export const drawn = (text: string): string => text.replaceAll('\u2060', '')
export const drawnMoney = (cents: number): string => drawn(money(cents)!)

export const trades = (page: Page): Locator => page.getByTestId('trades')
export const tabNotes = (page: Page): Locator => page.getByTestId('tab-notes')
export const tabTrades = (page: Page): Locator => page.getByTestId('tab-trades')
/** The text box of the capture box: 'inline' at the top of the Log, 'overlay' in the hotkey's panel. */
export const boxInput = (page: Page, variant: 'inline' | 'overlay' = 'inline'): Locator => page.locator(`[data-capture-input="${variant}"]`)
export const logRows = (page: Page): Locator => page.getByTestId('log-row')
/** A tab of the strip: 'calendar', 'log' (shown as "Trades"), 'stats', 'study'. */
export const viewTab = (page: Page, view: 'calendar' | 'log' | 'stats' | 'study'): Locator => page.getByTestId(`trades-tab-${view}`)

/** Friday 27 November 2026, 10:30 in New York: a moment in the middle of a trading day. */
export const FRIDAY_MORNING = Date.UTC(2026, 10, 27, 15, 30)
export const FRIDAY = '2026-11-27'

/** An entry with nothing in it. */
export function blankEntry(patch: Partial<EntryData> = {}): EntryData {
  return {
    draft: false,
    kind: 'trade',
    missed: false,
    day: FRIDAY,
    loggedAt: FRIDAY_MORNING,
    entryMin: null,
    exitMin: null,
    windowStartMin: null,
    windowEndMin: null,
    instrument: null,
    direction: null,
    bias: null,
    session: null,
    setup: null,
    timeframes: [],
    confluences: [],
    entryPrice: null,
    stopPrice: null,
    targetPrice: null,
    exitPrice: null,
    stopDistance: null,
    resultPoints: null,
    outcome: null,
    r: null,
    riskCents: null,
    contracts: null,
    legs: [],
    tradeCountMin: null,
    tradeCountMax: null,
    winners: null,
    losers: null,
    breakevens: null,
    rules: [],
    mistakes: [],
    states: [],
    rawText: '',
    writeUp: null,
    shots: [],
    noteIds: [],
    review: { lookedAt: null, takeAgain: null, model: false, lesson: '' },
    reader: { applied: [], dismissed: [], spans: {} },
    origins: {},
    ...patch
  }
}

/** A leg: on a named account, or (without one) on a single account not named yet. `netCents` is the whole leg's result. */
export function legOf(accountId: string | null, netCents: number | null = null, patch: Partial<Leg> = {}): Leg {
  return {
    id: randomUUID(),
    accountId,
    unnamed: accountId === null ? { count: 1, kind: null, firm: null } : null,
    contracts: null,
    instrument: null,
    status: 'taken',
    netCents,
    netFrom: netCents === null ? null : 'typed',
    feesCents: null,
    ...patch
  }
}

/** An entry that holds only words. */
export function wordsEntry(rawText: string, patch: Partial<EntryData> = {}): EntryData {
  return blankEntry({ rawText, ...patch })
}

/** The contract a made-up file names for each market, in December 2026. */
const CONTRACT: Record<string, string> = { MES: 'MESZ6', ES: 'ESZ6', MNQ: 'MNQZ6', NQ: 'NQZ6' }

/**
 * The mark his copier's file leaves on a trade it brought (types.ts ImportMark), at the entry's
 * own minutes on the journal's clock (New York unless given; a run at its window), else the moment
 * it was logged; with no Out time, a minute after it opened. Only a broker or copier import makes
 * a trade (math.ts `isSaidOnly`): a trade he only typed is said only and in no figure, so a test
 * about counting seeds its trades with this mark.
 */
export function fileMarkOf(data: EntryData, key: string = randomUUID(), zone = 'America/New_York'): ImportMark {
  const start = data.kind === 'run' ? (data.windowStartMin ?? data.entryMin) : data.entryMin
  const end = data.kind === 'run' ? (data.windowEndMin ?? data.exitMin) : data.exitMin
  const tIn = start === null ? data.loggedAt : momentOf(data.day, start, zone)
  const tOut = end === null ? tIn + 60_000 : Math.max(tIn, momentOf(data.day, end, zone))
  return { source: 'tradesyncer', at: tOut, contract: CONTRACT[data.instrument ?? 'MES']!, trades: [{ account: 'Sample-1', key }], tIn, tOut }
}

/** The entry as his copier's file brought it: the same numbers and words, with the file's mark (`fileMarkOf`). */
export function fromFile(data: EntryData, key?: string, zone?: string): EntryData {
  return { ...data, imported: fileMarkOf(data, key, zone) }
}

/**
 * One scored trade his file brought: an R, and money on one unnamed account when given. `minute`
 * orders the entries of a day. A patch that names `imported` (null: one he only typed) is taken as it is.
 */
export function scoredTrade(rawText: string, r: number | null, netCents: number | null = null, patch: Partial<EntryData> = {}): EntryData {
  const data = blankEntry({ rawText, r, outcome: r === null ? null : r > 0 ? 'win' : r < 0 ? 'loss' : 'breakeven', legs: netCents === null ? [] : [legOf(null, netCents)], ...patch })
  return 'imported' in patch || data.missed ? data : fromFile(data)
}

export function accountOf(id: string, patch: Partial<Account> = {}): Account {
  return { id, name: id, firm: '', kind: 'evaluation', sizeCents: null, color: 'blue', archived: false, ...patch }
}

/** A trading day's own record (DAY.md 3) for `seedJournal`: his words about the day, its pictures, its notes. */
export function dayRecord(day: string, patch: Partial<Pick<EntryData, 'rawText' | 'shots' | 'dayNotes' | 'loggedAt'>> = {}): EntryData {
  return blankEntry({ kind: 'day', day, dayNotes: { morning: '', writeUps: [] }, ...patch })
}

/**
 * Store entries (and, with `config`, a changed journal config) before the Trades tab is opened.
 * Returns the stored ids in the order given. Day records (`dayRecord`) are stored the same way.
 */
export async function seedJournal(app: ElectronApplication, entries: EntryData[], config?: Partial<JournalConfig>): Promise<string[]> {
  const inputs = entries.map((data) => ({ id: randomUUID(), data }))
  return app.evaluate(
    (_electron, seed) => {
      const { library } = (globalThis as unknown as { __tnTest: JournalHandle }).__tnTest
      if (seed.config) library.saveJournalConfig({ ...library.getJournalConfig(), ...seed.config })
      return seed.inputs.map((input) => library.createEntry(input).entry.id)
    },
    { inputs, config: config ?? null }
  )
}

const opened = new WeakSet<Page>()

export interface OpenOptions {
  /**
   * Where the tab should be once open. 'log' (the default): the list of trades, when the tab came
   * up on the calendar the first time this window opened it (a view chosen in an earlier run, or
   * later in this one, is left alone). 'calendar': the calendar. 'stay': whatever shows.
   */
  view?: 'log' | 'calendar' | 'stay'
  /**
   * The clock a NEW journal starts on (default New York, so times and sessions in these tests do
   * not depend on the test machine's clock). 'computer': leave it to the app, as he gets it.
   * A journal that already exists is never changed by this.
   */
  newJournalClock?: string
}

/**
 * Bring the Trades tab to the front and wait until the journal is there. Lands on the list of
 * trades (see `OpenOptions.view`); `openCalendar` lands on the calendar.
 */
export async function openTrades(page: Page, options: OpenOptions = {}): Promise<void> {
  const first = !opened.has(page)
  opened.add(page)
  const zone = options.newJournalClock ?? 'America/New_York'
  // The same call the window makes when the tab is first shown: a journal that is new starts on this clock.
  if (first && zone !== 'computer') await page.evaluate((clock) => (window as unknown as { tn: { loadJournal: (zone?: string) => Promise<unknown> } }).tn.loadJournal(clock), zone)
  await tabTrades(page).click()
  await expect(trades(page)).toBeVisible()
  await expect(trades(page)).toHaveAttribute('data-loaded', 'true')
  const view = options.view ?? 'log'
  if (view === 'stay') return
  if (view === 'log' && !(first && (await viewTab(page, 'calendar').getAttribute('aria-selected')) === 'true')) return
  if ((await viewTab(page, view).getAttribute('aria-selected')) !== 'true') await viewTab(page, view).click()
  await expect(viewTab(page, view)).toHaveAttribute('aria-selected', 'true')
}

/** Bring the Trades tab to the front on the calendar (where it opens since 0.3.0). */
export async function openCalendar(page: Page, options: Omit<OpenOptions, 'view'> = {}): Promise<void> {
  await openTrades(page, { ...options, view: 'calendar' })
}

/** Every live entry as stored (drafts included), oldest first. */
export async function storedEntries(app: ElectronApplication): Promise<Entry[]> {
  return app.evaluate(() => {
    const { library } = (globalThis as unknown as { __tnTest: JournalHandle }).__tnTest
    return library.loadJournal().entries.sort((a, b) => a.createdAt - b.createdAt)
  })
}

/** Stored entries that show in the journal: trades and runs (no drafts, no day records). */
export async function storedLog(app: ElectronApplication): Promise<Entry[]> {
  return (await storedEntries(app)).filter((entry) => !entry.data.draft && entry.data.kind !== 'day')
}

/** The box's unsent draft as stored, or null. */
export async function storedDraft(app: ElectronApplication): Promise<Entry | null> {
  return (await storedEntries(app)).find((entry) => entry.data.draft) ?? null
}

/** Every live day record as stored, oldest first (a day may have more than one after a backup was merged in). */
export async function storedDays(app: ElectronApplication): Promise<Entry[]> {
  return (await storedEntries(app)).filter((entry) => entry.data.kind === 'day')
}

export async function storedConfig(app: ElectronApplication): Promise<JournalConfig> {
  return app.evaluate(() => (globalThis as unknown as { __tnTest: JournalHandle }).__tnTest.library.getJournalConfig())
}

/** What Trash holds, notes and entries together. */
export async function storedTrash(app: ElectronApplication): Promise<TrashEntry[]> {
  return app.evaluate(() => (globalThis as unknown as { __tnTest: JournalHandle }).__tnTest.library.listTrash())
}

/** True when nothing in the Trades tab is wider than the window (no sideways scroll anywhere). */
export async function noSidewaysScroll(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const wide: string[] = []
    const limit = document.documentElement.clientWidth
    if (document.documentElement.scrollWidth > limit) wide.push(`document ${document.documentElement.scrollWidth} > ${limit}`)
    for (const element of Array.from(document.querySelectorAll<HTMLElement>('.titlebar, .titlebar *, [data-testid="trades"], [data-testid="trades"] *'))) {
      if (element.offsetParent === null) continue
      const box = element.getBoundingClientRect()
      const scrolls = element.scrollWidth > element.clientWidth + 1 && getComputedStyle(element).overflowX !== 'hidden' && getComputedStyle(element).overflowX !== 'visible' && getComputedStyle(element).overflowX !== 'clip'
      if (box.right > limit + 1 || box.left < -1 || scrolls) wide.push(`${element.tagName.toLowerCase()}.${String(element.className)} ${Math.round(box.left)}..${Math.round(box.right)} of ${limit}`)
    }
    return wide
  })
}

// ---------------------------------------------------------------- the journal's actions, from a test

/**
 * The journal's own actions and selectors as the window holds them while the shared pieces' test
 * page shows (src/renderer/src/trades/ui/Pieces.tsx): the same functions the views call. For
 * what has no view of its own to drive it through. Open the page with `openPieces`.
 */
export interface JournalActions {
  getTrades: () => {
    entries: Record<string, Entry>
    days: Record<string, Entry>
    dayExtras: Record<string, Entry[]>
    draft: Entry | null
    config: JournalConfig
    undo: Array<{ kind: string; label: string }>
    saving: Record<string, true>
    failed: Record<string, true>
  }
  updateDay: (day: string, recipe: (data: EntryData) => EntryData, options?: { undoLabel?: string; joinUndo?: boolean }) => Promise<boolean>
  updateEntry: (id: string, recipe: (data: EntryData) => EntryData, options?: { undoLabel?: string; joinUndo?: boolean }) => Promise<boolean>
  addDayShots: (day: string, metas: Array<{ attachmentId: string; width: number | null; height: number | null }>, role: 'morning' | 'chart') => number
  addDayPictures: (day: string, files: File[], role: 'morning' | 'chart') => Promise<number>
  applyBatch: (
    batch: { create?: EntryData[]; update?: Array<{ id: string; recipe: (data: EntryData) => EntryData }>; days?: Array<{ day: string; recipe: (data: EntryData) => EntryData }> },
    undoLabel: string
  ) => Promise<{ ok: boolean; made: string[] }>
  toggleStar: (id: string) => Promise<boolean>
  setLabel: (id: string, text: string) => Promise<boolean>
  switchClock: (zone: string) => Promise<boolean>
  dismissClockQuestion: () => Promise<boolean>
  trashEntry: (id: string) => Promise<boolean>
  restoreEntry: (id: string) => Promise<boolean>
  undoJournal: () => Promise<void>
  whenSaved: (id: string) => Promise<boolean>
  flushJournalNow: () => Promise<boolean>
  clockQuestion: () => { journal: string; computer: string } | null
  dayRecordOf: (day: string) => Entry | null
  dayTradesOf: (day: string) => Entry[]
  tradeNumberOf: (id: string) => number | null
}

/** In `page.evaluate`: `(window as unknown as JournalWindow).__tnJournal`. */
export interface JournalWindow {
  __tnJournal: JournalActions
}

/** Show the shared pieces' test page over the Trades tab (open the tab first) and wait for the journal's actions. */
export async function openPieces(page: Page): Promise<void> {
  await page.evaluate(() => {
    window.location.hash = '#pieces'
  })
  await expect(page.getByTestId('pieces')).toBeVisible()
  await page.waitForFunction(() => '__tnJournal' in window)
}

export async function closePieces(page: Page): Promise<void> {
  await page.evaluate(() => {
    window.location.hash = ''
  })
  await expect(page.getByTestId('pieces')).toHaveCount(0)
}

/** What Q can do with the trade in front: its "Q" button, and the line of its menu. */
export async function askQ(page: Page, line: 'Add context with Q' | 'Similar setups' | 'Review with Q'): Promise<void> {
  await page.getByTestId('trade-q').click()
  await page.getByRole('menuitem', { name: line, exact: true }).click()
}
