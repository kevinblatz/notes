/**
 * Shared by the desktop tests of the Trades tab (tests/e2e/trades-*.spec.ts).
 *
 * Entries are seeded through the library in the main process (__tnTest.library), the same
 * calls the window's IPC ends in, so what a test starts from went through the real sanitising
 * and the real database. Seed BEFORE the Trades tab is first opened: the journal is fetched once,
 * on first use. Everything built here is made up for the test: no figure stands for a real trade.
 */
import { randomUUID } from 'node:crypto'
import { expect, type ElectronApplication, type Locator, type Page } from '@playwright/test'
import type { Account, Entry, EntryData, JournalConfig, JournalSnapshot, Leg } from '@shared/trades/types'
import type { TrashEntry } from '@shared/types'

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

export const trades = (page: Page): Locator => page.getByTestId('trades')
export const tabNotes = (page: Page): Locator => page.getByTestId('tab-notes')
export const tabTrades = (page: Page): Locator => page.getByTestId('tab-trades')
/** The text box of the capture box: 'inline' at the top of the Log, 'overlay' in the hotkey's panel. */
export const boxInput = (page: Page, variant: 'inline' | 'overlay' = 'inline'): Locator => page.locator(`[data-capture-input="${variant}"]`)
export const logRows = (page: Page): Locator => page.getByTestId('log-row')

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

/** One scored trade: an R, and money on one unnamed account when given. `minute` orders the entries of a day. */
export function scoredTrade(rawText: string, r: number | null, netCents: number | null = null, patch: Partial<EntryData> = {}): EntryData {
  return blankEntry({ rawText, r, outcome: r === null ? null : r > 0 ? 'win' : r < 0 ? 'loss' : 'breakeven', legs: netCents === null ? [] : [legOf(null, netCents)], ...patch })
}

export function accountOf(id: string, patch: Partial<Account> = {}): Account {
  return { id, name: id, firm: '', kind: 'evaluation', sizeCents: null, color: 'blue', archived: false, ...patch }
}

/**
 * Store entries (and, with `config`, a changed journal config) before the Trades tab is opened.
 * Returns the stored ids in the order given.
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

/** Bring the Trades tab to the front and wait until the journal is there. */
export async function openTrades(page: Page): Promise<void> {
  await tabTrades(page).click()
  await expect(trades(page)).toBeVisible()
  await expect(trades(page)).toHaveAttribute('data-loaded', 'true')
}

/** Every live entry as stored (drafts included), oldest first. */
export async function storedEntries(app: ElectronApplication): Promise<Entry[]> {
  return app.evaluate(() => {
    const { library } = (globalThis as unknown as { __tnTest: JournalHandle }).__tnTest
    return library.loadJournal().entries.sort((a, b) => a.createdAt - b.createdAt)
  })
}

/** Stored entries that show in the journal (no drafts). */
export async function storedLog(app: ElectronApplication): Promise<Entry[]> {
  return (await storedEntries(app)).filter((entry) => !entry.data.draft)
}

/** The box's unsent draft as stored, or null. */
export async function storedDraft(app: ElectronApplication): Promise<Entry | null> {
  return (await storedEntries(app)).find((entry) => entry.data.draft) ?? null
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
