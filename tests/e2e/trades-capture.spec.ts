/**
 * The quick box (DAY.md 5.6): the hotkey's panel, the only box left outside the day page. Words
 * and Enter; it answers with ONE line ("Saved to today · Open the day · Undo") and shows no fact
 * sheet, no offers and no switches.
 *
 * Every test types words as he would, presses Enter, and checks what is STORED (through the
 * library in the main process): his words are never lost, they are read by the one-trade reader
 * exactly as before, and what 0.2.0 showed as chips and offers in a receipt is pinned here on the
 * stored entry instead (what was filled is stored; what was only offered is not). Paragraphs are
 * made up for the tests; the longest is the sample day note (tests/unit/trades/corpus.ts), typed as it stands there.
 */
import type { ElectronApplication, Locator, Page } from '@playwright/test'
import { entryNet } from '@shared/trades/math'
import type { Entry } from '@shared/trades/types'
import { SAMPLE_NOTE } from '../unit/trades/corpus'
import { expect, test } from './fixtures'
import { collectConsoleErrors, copyImageToClipboard, makePng, setAutocorrect } from './helpers'
import { launch, removeDataDir, setWindowSize, type Launched, type LaunchOptions } from './launch'
import { boxInput, FRIDAY, FRIDAY_MORNING, fromFile, logRows, noSidewaysScroll, openTrades, seedJournal, storedConfig, storedDraft, storedLog, storedTrash, type JournalHandle } from './trades-helpers'
import { sampleConfig, sampleEntries } from './trades-seed'

interface Handle extends JournalHandle {
  windows: { isShown: () => boolean; hide: () => void; show: (focus?: boolean) => void }
  shortcuts: { trigger: (id: string) => boolean }
  hotkeys: { record: { lastHandBack: string | null } }
  testHooks: { failSaves: boolean }
  setNow: (ms: number) => void
}

const SIZE = { width: 960, height: 900 }
const live: Launched[] = []
const dirs = new Set<string>()

async function start(options: LaunchOptions = {}): Promise<Launched> {
  const ctx = await launch({ size: SIZE, ...options })
  live.push(ctx)
  dirs.add(ctx.dataDir)
  // His words are typed in lower case (short nq, the fvg) and checked as stored, so fixing
  // spelling as it is typed is off here; autocorrect.spec.ts tests it, in the trade box too.
  await setAutocorrect(ctx.page, false)
  return ctx
}
async function stop(ctx: Launched): Promise<void> {
  const index = live.indexOf(ctx)
  if (index >= 0) live.splice(index, 1)
  await ctx.quit()
}
test.afterEach(async () => {
  for (const ctx of live.splice(0)) await ctx.quit()
  for (const dir of dirs) removeDataDir(dir)
  dirs.clear()
})

const setNow = (app: ElectronApplication, ms: number): Promise<void> => app.evaluate((_electron, at) => (globalThis as unknown as { __tnTest: Handle }).__tnTest.setNow(at), ms)
const press = (app: ElectronApplication, id: string): Promise<boolean> => app.evaluate((_electron, hotkey) => (globalThis as unknown as { __tnTest: Handle }).__tnTest.shortcuts.trigger(hotkey), id)
const shown = (app: ElectronApplication): Promise<boolean> => app.evaluate(() => (globalThis as unknown as { __tnTest: Handle }).__tnTest.windows.isShown())
const failSaves = (app: ElectronApplication, on: boolean): Promise<void> =>
  app.evaluate((_electron, value) => {
    ;(globalThis as unknown as { __tnTest: Handle }).__tnTest.testHooks.failSaves = value
  }, on)

const panel = (page: Page): Locator => page.getByTestId('trade-capture')
const box = (page: Page): Locator => boxInput(page, 'overlay')
const status = (page: Page): Locator => panel(page).getByTestId('box-status')
const openDayLink = (page: Page): Locator => panel(page).getByTestId('box-open-day')
const undoButton = (page: Page): Locator => panel(page).getByTestId('box-undo')

/** A fresh window on Trades (the list), that Friday morning. */
async function openJournal(seed: { entries?: boolean; accounts?: boolean } = {}, options: LaunchOptions = {}): Promise<Launched> {
  const ctx = await start(options)
  await setNow(ctx.app, FRIDAY_MORNING)
  if (seed.entries) await seedJournal(ctx.app, sampleEntries(), sampleConfig())
  else if (seed.accounts) await seedJournal(ctx.app, [], sampleConfig())
  await openTrades(ctx.page)
  return ctx
}

/** The hotkey: the panel opens with the caret in its box. */
async function hotkey(app: ElectronApplication, page: Page): Promise<void> {
  expect(await press(app, 'logTrade')).toBe(true)
  await expect(box(page)).toBeFocused()
}

/**
 * The line for words that made a trade: his words are not a fill, so it is said only until his
 * copier's file confirms it (math.ts `isSaidOnly`). Words with no trade in them say "Saved to today".
 * A run is never confirmed by a file: its trades are counted instead. A trade typed once that day's
 * file holds one like it is never filled by an import: he links it (said/model.ts `saidWait`).
 */
const SAID = 'Saved: said only until your copier file confirms it'
const SAID_RUN = 'Saved: said only. The trades in your copier file are the ones counted'
const SAID_RUN_TUE = 'Saved to Tue Nov 24: said only. The trades in your copier file are the ones counted'
const SAID_LINK = 'Saved: said only. Your file for that day is in: open it and choose Link'

/** Type a paragraph into the box as one paste-like step (the words are what matters, not the keys), press Enter and wait for the one line. */
async function log(page: Page, text: string, saidTo = 'Saved to today'): Promise<void> {
  await box(page).click()
  await page.keyboard.insertText(text)
  await page.keyboard.press('Enter')
  await expect(status(page)).toHaveText(saidTo)
  await expect(box(page)).toHaveValue('')
}

const SINGLE = 'took a long on mes at 6104 got in at 942 after ssl got swept, 5 min fvg + mss, stop 96 tp 20, out 6120. 2 cons on all 3 evals. hit tp +2r. felt calm didnt move my stop, it was a silver bullet'

test('the list holds no box: Ctrl+N in Trades opens today’s page, and the hotkey opens its own panel with Trades in front', async () => {
  const { app, page } = await openJournal({ entries: true })
  await expect(logRows(page).first()).toBeVisible()
  await expect(page.getByTestId('capture-box')).toHaveCount(0)
  await expect(page.locator('[data-capture-input]')).toHaveCount(0)

  // Ctrl+N: today's page, the one place a day is written.
  await page.getByTestId('log-table').focus()
  await page.keyboard.press('Control+n')
  await expect(page.getByTestId('day-page')).toContainText(/Nov(ember)? 27/)
  // Again on today's page: nothing stacks.
  await page.getByTestId('day-page').click({ position: { x: 5, y: 5 } })
  await page.keyboard.press('Control+n')
  await expect(page.getByTestId('day-page')).toHaveCount(1)
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('day-page')).toHaveCount(0)
  await expect(page.getByTestId('log')).toBeVisible()
  // From a trade's page: that page closes and today's opens over the list.
  await logRows(page).nth(2).click()
  await expect(page.getByTestId('entry-page')).toBeVisible()
  await page.keyboard.press('Control+n')
  await expect(page.getByTestId('day-page')).toContainText(/Nov(ember)? 27/)
  await expect(page.getByTestId('entry-page')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('log')).toBeVisible()
  await expect(page.getByTestId('day-page')).toHaveCount(0)

  // The hotkey, with the list in front: the panel over it, as from anywhere else.
  await page.getByTestId('log-table').focus()
  await hotkey(app, page)
  await expect(panel(page)).toBeVisible()
  await expect(page.getByRole('dialog', { name: 'Log a trade' })).toBeVisible()
  await expect(page.getByTestId('capture-box')).toHaveAttribute('data-variant', 'overlay')
  await expect(page.locator('.app')).toHaveAttribute('data-tab', 'trades')
  // Esc closes it and the keyboard is back where it was.
  await page.keyboard.press('Escape')
  await expect(panel(page)).toHaveCount(0)
  await expect(page.getByTestId('log-table')).toBeFocused()
})

test('the sample day note: Enter saves the words and reads them as one step; the box answers with one line; Undo takes the whole step back, and Ctrl+Z in the journal takes the fills back', async () => {
  const { app, page } = await openJournal()
  const errors = await collectConsoleErrors(page)
  await hotkey(app, page)
  // His words name the day (the Tuesday): the line says where they went.
  await log(page, SAMPLE_NOTE, SAID_RUN_TUE)

  // ONE line and nothing else: no fact sheet, no offers, no "Not sure", no kind switch, no plan.
  await expect(panel(page).getByRole('button')).toHaveText(['Open the day', 'Undo'])
  for (const gone of ['receipt', 'not-sure', 'offer', 'fact-sheet', 'box-day', 'box-add-picture', 'box-same-accounts']) await expect(panel(page).getByTestId(gone)).toHaveCount(0)
  await expect(panel(page).locator('[data-testid^="fact-"]')).toHaveCount(0)
  await expect(panel(page).getByRole('radiogroup')).toHaveCount(0)
  await expect(panel(page)).not.toContainText('Filled')
  await expect(panel(page)).not.toContainText('Not sure')

  // Stored: one entry, his words exactly, read as before (what the receipt used to show as chips).
  await expect.poll(async () => (await storedLog(app))[0]?.data.reader.applied.length).toBe(10)
  let [entry] = await storedLog(app)
  expect(await storedDraft(app)).toBeNull()
  expect(entry!.data).toMatchObject({ draft: false, kind: 'run', day: '2026-11-24', rawText: SAMPLE_NOTE, setup: 'continuation', windowStartMin: 575, windowEndMin: 620, tradeCountMin: 6, tradeCountMax: 7, contracts: 5, instrument: null, direction: null, entryPrice: null, entryMin: null })
  expect(entry!.data.timeframes.map((item) => item.id)).toContain('5m')
  expect(entry!.data.confluences).toMatchObject([{ id: 'fvg', tf: '5m' }])
  expect(entry!.data.legs).toMatchObject([{ accountId: null, unnamed: { count: 3, kind: 'evaluation' }, netCents: 127500 }])
  expect(entry!.data.origins.kind).toEqual({ from: 'words', key: 'kind:run' })
  expect(entry!.data.writeUp?.sections.length).toBeGreaterThan(0)
  // What was only offered (MES or MNQ? add this rule?) is not filled and not turned down: nothing is decided for him.
  expect(entry!.data.reader.dismissed).toEqual([])
  expect((await storedConfig(app)).rules.map((rule) => rule.text)).not.toContain('No trading the first 15 min')

  // Undo on the line: the whole step back. The entry leaves the journal and his words are in the box again, as the draft.
  await undoButton(page).click()
  await expect(status(page)).toHaveText('Taken back. Your words are here again.')
  await expect(box(page)).toHaveValue(SAMPLE_NOTE)
  await expect(box(page)).toBeFocused()
  await expect.poll(async () => (await storedLog(app)).length).toBe(0)
  await expect.poll(async () => (await storedDraft(app))?.data.rawText).toBe(SAMPLE_NOTE)
  expect((await storedDraft(app))!.data).toMatchObject({ draft: true, kind: 'trade', setup: null, legs: [], contracts: null, timeframes: [], confluences: [] })
  expect((await storedDraft(app))!.data.reader.applied).toEqual([])
  expect(await storedTrash(app)).toEqual([])

  // Enter again saves them again, read the same way; Ctrl+Z in the still empty box is the same Undo.
  await page.keyboard.press('Enter')
  await expect(status(page)).toHaveText(SAID_RUN_TUE)
  await expect.poll(async () => (await storedLog(app))[0]?.data.reader.applied.length).toBe(10)
  expect(await storedDraft(app)).toBeNull()
  await page.keyboard.press('Control+z')
  await expect(status(page)).toHaveText('Taken back. Your words are here again.')
  await expect(box(page)).toHaveValue(SAMPLE_NOTE)
  await expect.poll(async () => (await storedLog(app)).length).toBe(0)

  // Saved a third time and the panel closed: in the journal Ctrl+Z takes every fill back as one step, and his words stay saved as typed.
  await page.keyboard.press('Enter')
  await expect(status(page)).toHaveText(SAID_RUN_TUE)
  await expect.poll(async () => (await storedLog(app))[0]?.data.reader.applied.length).toBe(10)
  await page.keyboard.press('Escape')
  await expect(panel(page)).toHaveCount(0)
  await expect(logRows(page)).toHaveCount(1)
  await page.getByTestId('log-table').focus()
  await page.keyboard.press('Control+z')
  await expect.poll(async () => (await storedLog(app))[0]?.data.reader.applied.length).toBe(0)
  ;[entry] = await storedLog(app)
  expect(entry!.data).toMatchObject({ kind: 'trade', day: FRIDAY, rawText: SAMPLE_NOTE, setup: null, legs: [], contracts: null, timeframes: [], confluences: [] })
  expect(errors).toEqual([])
})

test('one trade with prices: hundredths, the market, the direction, R and the accounts are stored; "Open the day" leads to its day from Notes', async () => {
  const { app, page } = await openJournal({ accounts: true })
  // From the Notes tab: the panel is over the notes.
  await page.keyboard.press('Control+1')
  await expect(page.locator('.app')).toHaveAttribute('data-tab', 'notes')
  await hotkey(app, page)
  await log(page, SINGLE, SAID)

  await expect.poll(async () => (await storedLog(app))[0]?.data.reader.applied.length).toBe(20)
  const [entry] = await storedLog(app)
  expect(entry!.data).toMatchObject({ kind: 'trade', instrument: 'MES', direction: 'long', entryPrice: 610400, stopPrice: 609600, targetPrice: 612000, exitPrice: 612000, entryMin: 582, r: 200, outcome: 'win', contracts: 2, setup: 'silver-bullet', day: FRIDAY })
  expect(entry!.data.legs.map((leg) => leg.accountId)).toEqual(['acct-apex-e1', 'acct-apex-e2', 'acct-ts-50k'])
  expect(entry!.data.origins.entryPrice).toEqual({ from: 'words', key: 'entryPrice:610400' })
  expect(entry!.data.rules.filter((rule) => rule.answer === 'followed').map((rule) => rule.ruleId)).toEqual(['sweep-first', 'no-move-stop'])
  // "after ssl got swept" is the sweep, and the level it was of.
  expect(entry!.data.confluences.map((one) => one.id).sort()).toEqual(['fvg', 'mss', 'ssl', 'sweep'])
  expect(entry!.data.states.map((state) => state.id)).toContain('calm')
  // The words behind each value are kept with it (what lit the chips): the reader's spans are stored.
  expect(Object.keys(entry!.data.reader.spans).length).toBeGreaterThan(10)
  // What his words come to on the three accounts, +$480 before fees, is kept on it for when his file confirms the fill.
  expect(entryNet(fromFile(entry!.data), { config: await storedConfig(app) })).toMatchObject({ cents: 48_000, known: true, beforeFees: true, accountResults: 3 })

  // "Open the day": the panel closes, Trades comes to the front on that day's page.
  await openDayLink(page).click()
  await expect(panel(page)).toHaveCount(0)
  await expect(page.locator('.app')).toHaveAttribute('data-tab', 'trades')
  await expect(page.getByTestId('day-page')).toContainText(/Nov(ember)? 27/)
  // On its day it is said only: his words, not a fill, until the copier's file confirms it.
  await expect(page.getByTestId('day-page').getByTestId('day-card-said-only')).toHaveText('Said only')
  await expect(page.getByTestId('day-page').getByTestId('day-counts')).toHaveText('1 said only')
  // In the list it is a row with its numbers: 9:42, long, 2 MES, in and out; where its result would
  // be, "Said only": no R, no money and no mark until the file brings them.
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('day-page')).toHaveCount(0)
  await page.getByTestId('trades-tab-log').click()
  const row = logRows(page).first()
  await expect(row.locator('.is-time')).toHaveText('9:42')
  await expect(row.locator('.is-side')).toHaveText('Long')
  await expect(row.locator('.is-size')).toHaveText('2 MES')
  await expect(row.locator('.is-in')).toHaveText('6104.00')
  await expect(row.locator('.is-out')).toHaveText('6120.00')
  await expect(row).toHaveClass(/is-said-only/)
  await expect(row.locator('.is-net')).toHaveText('Said only')
  await expect(row.locator('.is-r')).toHaveCount(0)
  await expect(row.locator('.result-mark')).toHaveCount(0)
  expect(await row.innerText()).not.toMatch(/\$|\dR\b/)
})

test('what the words leave open is not filled: no market guessed, no time taken from the clock, no rule added, no stop from "maybe"; each Enter is its own entry', async () => {
  const { app, page } = await openJournal()
  const byWords = async (start: string) => (await storedLog(app)).find((entry) => entry.data.rawText.startsWith(start))?.data
  await hotkey(app, page)

  // "nq ... 2 micros": MNQ was only offered, and so was the moment it was logged. Neither is stored.
  await log(page, 'long nq 21450 stop 21430 out 21480, 2 micros', SAID)
  await expect.poll(async () => (await byWords('long nq'))?.reader.applied.length).toBe(5)
  expect(await byWords('long nq')).toMatchObject({ instrument: null, entryMin: null, direction: 'long', entryPrice: 2145000, stopPrice: 2143000, exitPrice: 2148000, contracts: 2 })
  expect((await byWords('long nq'))!.reader.dismissed).toEqual([])
  expect((await byWords('long nq'))!.origins.entryMin).toBeUndefined()

  // The next words are the next entry, straight away; "my rule is ..." adds nothing to his list by itself.
  await log(page, SAMPLE_NOTE, SAID_RUN_TUE)
  await expect.poll(async () => (await byWords(SAMPLE_NOTE.slice(0, 20)))?.reader.applied.length).toBe(10)
  expect((await byWords(SAMPLE_NOTE.slice(0, 20)))!.instrument).toBeNull()
  expect((await storedConfig(app)).rules.map((rule) => rule.text)).not.toContain('No trading the first 15 min')

  // "maybe", "probably", "think": offered once, never filled.
  await log(page, 'think i went short around 6100 on the micros, stop maybe 6110, probably a judas swing, my rule is to skip lunch')
  await expect.poll(async () => (await byWords('think i went'))?.rawText.length).toBeGreaterThan(20)
  await expect(status(page)).toHaveText('Saved to today')
  expect((await byWords('think i went'))!.stopPrice).toBeNull()
  expect((await byWords('think i went'))!.reader.dismissed).toEqual([])
  expect((await storedLog(app)).map((entry) => entry.data.rawText).sort()).toEqual([SAMPLE_NOTE, 'long nq 21450 stop 21430 out 21480, 2 micros', 'think i went short around 6100 on the micros, stop maybe 6110, probably a judas swing, my rule is to skip lunch'].sort())
  expect(await storedDraft(app)).toBeNull()
})

test('a setup he saw and did not take is kept as a missed setup, never a trade, and the line says so; "I took it" makes it a trade; "missed my alarm" stays a thought', async () => {
  const { app, page } = await openJournal({ entries: true })
  const byWords = async (text: string) => (await storedLog(app)).find((entry) => entry.data.rawText === text)?.data
  await hotkey(app, page)

  const missed = 'missed the short off the eqh sweep, didnt take it'
  await log(page, missed, 'Kept as a missed setup')
  await expect(panel(page).getByRole('button')).toHaveText(['I took it', 'Open the day', 'Undo'])
  await expect.poll(async () => (await byWords(missed))?.missed).toBe(true)
  // No side, no market, no price, no time and no account: nothing of a trade of his, last time's accounts gone too.
  expect(await byWords(missed)).toMatchObject({ kind: 'trade', missed: true, direction: null, instrument: null, entryPrice: null, entryMin: null, legs: [], contracts: null })
  expect((await byWords(missed))!.origins.missed).toEqual({ from: 'words', key: 'missed:true' })

  // The reader got it wrong: one click, and it is a trade from his words (said only, as any trade he types); the keyboard is back in the box.
  // The sample's file for today holds a short already: no import fills his, so the line says to link it.
  await panel(page).getByTestId('box-took-it').click()
  await expect(status(page)).toHaveText(SAID_LINK)
  await expect(panel(page).getByRole('button')).toHaveText(['Open the day', 'Undo'])
  await expect(box(page)).toBeFocused()
  await expect.poll(async () => (await byWords(missed))?.missed).toBe(false)
  expect((await byWords(missed))!.reader.dismissed).toEqual(['missed:true'])

  // An MNQ line, and a "wanted to": kept as missed setups.
  const mnq = 'missed the mnq long at the ssl sweep, didnt take it'
  await log(page, mnq, 'Kept as a missed setup')
  await expect.poll(async () => (await byWords(mnq))?.missed).toBe(true)
  const wanted = 'wanted to short 6890 but didnt take it'
  await log(page, wanted, 'Kept as a missed setup')
  await expect.poll(async () => (await byWords(wanted))?.missed).toBe(true)
  expect((await byWords(wanted))!.entryPrice).toBeNull()

  // Words that only look like it: an ordinary thought, saved as before (looked at once they have been read: the write-up is there).
  await log(page, 'missed my alarm')
  await expect.poll(async () => (await byWords('missed my alarm'))?.writeUp ?? null).not.toBeNull()
  await expect(status(page)).toHaveText('Saved to today')
  await expect(panel(page).getByRole('button')).toHaveText(['Open the day', 'Undo'])
  expect((await byWords('missed my alarm'))!.missed).toBe(false)

  // On the day it is a missed setup: no money, no result.
  await log(page, 'sat out the london long', 'Kept as a missed setup')
  await openDayLink(page).click()
  const card = page.getByTestId('day-page').getByTestId('day-card').filter({ hasText: 'sat out the london long' })
  await expect(card.getByTestId('day-card-mark')).toHaveText('missed')
  await expect(card.getByTestId('day-card-figure')).toHaveCount(0)
})

test('"froze on it", "chickened out", a limit never filled: missed setups too; the same words in a trade he took leave it his trade', async () => {
  const { app, page } = await openJournal({ entries: true })
  const byWords = async (text: string) => (await storedLog(app)).find((entry) => entry.data.rawText === text)?.data
  await hotkey(app, page)

  for (const passed of ['froze on the mes 6931 short, it ran 20 without me', 'had the long at 6902 lined up and chickened out', 'my limit to short 6943 never got hit']) {
    await log(page, passed, 'Kept as a missed setup')
    await expect(panel(page).getByRole('button')).toHaveText(['I took it', 'Open the day', 'Undo'])
    await expect.poll(async () => (await byWords(passed))?.missed).toBe(true)
    // Nothing of a trade on it: no In, no Out, no result, however well it went without him.
    expect(await byWords(passed)).toMatchObject({ kind: 'trade', direction: null, entryPrice: null, exitPrice: null, resultPoints: null, outcome: null, r: null, legs: [], contracts: null })
  }

  // The words of a pass, said of a trade he took: his trade, with its numbers.
  const took = 'long mes 6902, it dumped and i froze, stopped 6897'
  await log(page, took, SAID)
  await expect.poll(async () => (await byWords(took))?.exitPrice).toBe(689_700)
  expect(await byWords(took)).toMatchObject({ missed: false, direction: 'long', entryPrice: 690_200, outcome: null })
  await expect(panel(page).getByRole('button')).toHaveText(['Open the day', 'Undo'])
})

test('a paragraph that reads as a run is stored as a run; one that may be a run stays one trade', async () => {
  const { app, page } = await openJournal()
  await hotkey(app, page)
  // A run is never confirmed by a file: the file's trades are the ones counted.
  await log(page, 'took 2 longs both stopped', SAID_RUN)
  await expect.poll(async () => (await storedLog(app))[0]?.data.kind).toBe('run')
  expect((await storedLog(app))[0]!.data).toMatchObject({ kind: 'run', tradeCountMin: 2, tradeCountMax: 2, losers: 2 })
  expect((await storedLog(app))[0]!.data.origins.kind).toEqual({ from: 'words', key: 'kind:run' })

  // Medium confidence ("Looks like 2 trades. Log as a run?" was an offer): it stays a trade until he says so on its page.
  // The box keeps none of its unsure readings (two sides, two prices), only the sweep: what he saw, so
  // its line is a plain save; a reading taken on its page, or "One trade", makes it said only.
  const second = 'took a long at 6104 off the asia low sweep, got stopped. then flipped short at 6098 and it paid, +2r. shouldve just waited for the mss the first time'
  await log(page, second)
  await expect.poll(async () => (await storedLog(app)).find((entry) => entry.data.rawText === second)?.data.reader.applied.length ?? 0).toBeGreaterThan(0)
  const stored = (await storedLog(app)).find((entry) => entry.data.rawText === second)!.data
  expect(stored.kind).toBe('trade')
  expect(stored.origins.kind).toBeUndefined()
})

test('pictures: pasted into the box they wait on the draft, go onto the entry with their role, and one pasted while the line shows lands on that entry', async () => {
  const { app, page } = await openJournal()
  await hotkey(app, page)
  await box(page).click()
  await page.keyboard.insertText('long es 6100 stop 6090 out 6110')
  await copyImageToClipboard(app, makePng(320, 200, [60, 120, 160]))
  await page.keyboard.press('Control+v')
  await expect(panel(page).getByTestId('box-shots').getByRole('listitem')).toHaveCount(1)
  await expect.poll(async () => (await storedDraft(app))?.data.shots.length).toBe(1)
  await page.keyboard.press('Enter')
  await expect(status(page)).toHaveText(SAID)
  await expect.poll(async () => (await storedLog(app))[0]?.data.exitPrice).toBe(611000)
  await expect.poll(async () => (await storedLog(app))[0]?.data.shots.map((shot) => shot.role)).toEqual(['entry'])
  expect((await storedLog(app))[0]!.data.shots[0]).toMatchObject({ width: 320, height: 200 })
  expect(await storedDraft(app)).toBeNull()

  // Pasted while the line shows: onto that entry (not a new draft), and it has a result now.
  await copyImageToClipboard(app, makePng(300, 180, [160, 90, 60]))
  await page.keyboard.press('Control+v')
  await expect.poll(async () => (await storedLog(app))[0]?.data.shots.map((shot) => shot.role)).toEqual(['entry', 'after'])
  expect(await storedDraft(app)).toBeNull()
  await expect(panel(page).getByTestId('box-shots').getByRole('listitem')).toHaveCount(2)
  await panel(page).getByRole('button', { name: 'Remove picture 2' }).click()
  await expect.poll(async () => (await storedLog(app))[0]?.data.shots.length).toBe(1)
  await expect(box(page)).toBeFocused()

  // The next thought has its own pictures: once he types, a paste waits on the new draft and the saved entry keeps its one.
  await page.keyboard.insertText('short nq, no plan')
  await expect(status(page)).toHaveText('')
  await copyImageToClipboard(app, makePng(200, 120, [90, 160, 60]))
  await page.keyboard.press('Control+v')
  await expect.poll(async () => (await storedDraft(app))?.data.shots.length).toBe(1)
  expect((await storedDraft(app))!.data.rawText).toBe('short nq, no plan')
  expect((await storedLog(app))[0]!.data.shots.length).toBe(1)
  await expect(panel(page).getByTestId('box-shots').getByRole('listitem')).toHaveCount(1)
  // No row of controls under the box: a picture comes by paste or by the snapshot hotkey.
  await expect(panel(page).getByTestId('box-add-picture')).toHaveCount(0)
  await expect(panel(page).locator('input[type="file"]')).toHaveCount(0)
})

test('a draft survives quitting and starting again, and is read when Enter comes', async () => {
  const first = await openJournal()
  await hotkey(first.app, first.page)
  await first.page.keyboard.type('short nq 21450 stop 21470')
  await expect.poll(async () => (await storedDraft(first.app))?.data.rawText).toBe('short nq 21450 stop 21470')
  await first.page.keyboard.type(', stopped')
  const dataDir = first.dataDir
  await stop(first)

  const second = await start({ dataDir })
  await setNow(second.app, FRIDAY_MORNING)
  expect((await storedDraft(second.app))?.data.rawText).toBe('short nq 21450 stop 21470, stopped')
  // Straight from the hotkey, before the journal was ever opened: the box waits for it and shows his words.
  await hotkey(second.app, second.page)
  await expect(box(second.page)).toHaveValue('short nq 21450 stop 21470, stopped')
  await second.page.keyboard.press('Enter')
  await expect(status(second.page)).toHaveText(SAID)
  await expect.poll(async () => (await storedLog(second.app))[0]?.data.entryPrice).toBe(2145000)
  expect((await storedLog(second.app))[0]!.data).toMatchObject({ draft: false, direction: 'short', stopPrice: 2147000, rawText: 'short nq 21450 stop 21470, stopped' })
  expect(await storedDraft(second.app)).toBeNull()
})

test('the hotkey’s box from hidden notes: saves, answers with its line, and Enter on the empty box closes it and gives the keyboard back; Esc keeps unsent words', async () => {
  const { app, page } = await start()
  await setNow(app, FRIDAY_MORNING)
  const handBack = (): Promise<string | null> => app.evaluate(() => (globalThis as unknown as { __tnTest: Handle }).__tnTest.hotkeys.record.lastHandBack)
  // From hidden notes, before the journal was ever opened.
  await app.evaluate(() => (globalThis as unknown as { __tnTest: Handle }).__tnTest.windows.hide())
  await expect.poll(() => shown(app)).toBe(false)
  expect(await press(app, 'logTrade')).toBe(true)
  await expect(box(page)).toBeFocused()
  await page.keyboard.type('short nq from the 15m ob, stopped')
  await page.keyboard.press('Enter')
  // Saved and read; the line is in the panel and the box is empty for the next thought.
  await expect(status(page)).toHaveText(SAID)
  await expect(box(page)).toHaveValue('')
  await expect.poll(async () => (await storedLog(app)).map((entry) => entry.data.rawText)).toEqual(['short nq from the 15m ob, stopped'])
  await expect.poll(async () => (await storedLog(app))[0]?.data.direction).toBe('short')
  expect((await storedLog(app))[0]!.data).toMatchObject({ draft: false, day: FRIDAY, direction: 'short' })
  expect(await shown(app)).toBe(true)
  // Enter on the empty box: the panel closes and the keyboard goes back where it came from.
  await page.keyboard.press('Enter')
  await expect(panel(page)).toHaveCount(0)
  await expect.poll(() => shown(app)).toBe(false)
  expect(await handBack()).toBe('hide')
  expect(await storedDraft(app)).toBeNull()
  expect((await storedLog(app)).length).toBe(1)

  // Esc with words typed and not sent: they are kept as the draft, never lost, and are there at the next press.
  await press(app, 'logTrade')
  await expect(box(page)).toBeFocused()
  await expect(box(page)).toHaveValue('')
  await expect(status(page)).toHaveText('')
  await page.keyboard.type('long es')
  await page.keyboard.press('Escape')
  await expect(panel(page)).toHaveCount(0)
  await expect.poll(async () => (await storedDraft(app))?.data.rawText).toBe('long es')
  expect((await storedLog(app)).length).toBe(1)
  await press(app, 'logTrade')
  await expect(box(page)).toHaveValue('long es')
  await page.keyboard.type(' felt calm')
  await page.keyboard.press('Enter')
  await expect(status(page)).toHaveText(SAID)
  await expect.poll(async () => (await storedLog(app)).map((entry) => entry.data.rawText).sort()).toEqual(['long es felt calm', 'short nq from the 15m ob, stopped'])
  await expect.poll(async () => (await storedLog(app)).find((entry) => entry.data.rawText === 'long es felt calm')?.data.states.map((state) => state.id)).toEqual(['calm'])
})

test('Enter with an empty box does nothing but leave it; words alone are saved as typed; a new entry starts with last time’s accounts as a default', async () => {
  const { app, page } = await openJournal({ entries: true })
  const before = (await storedLog(app)).length
  await hotkey(app, page)
  await page.keyboard.press('Enter')
  await expect(panel(page)).toHaveCount(0)
  expect((await storedLog(app)).length).toBe(before)
  expect(await storedDraft(app)).toBeNull()
  // Spaces alone are nothing either.
  await hotkey(app, page)
  await page.keyboard.type('   ')
  await page.keyboard.press('Enter')
  await expect(panel(page)).toHaveCount(0)
  expect((await storedLog(app)).length).toBe(before)

  await hotkey(app, page)
  const words = 'not much today, sat on my hands'
  await box(page).click()
  await page.keyboard.insertText(words)
  // Last time's accounts come along as a default only: no result on them, so they are in no figure.
  // Looked at on the unsent words, which nothing reads: once Enter is pressed the reader is on its way.
  await expect.poll(async () => (await storedDraft(app))?.data.legs.length ?? 0).toBeGreaterThan(0)
  const unsent = (await storedDraft(app))!
  expect(unsent.data.rawText).toBe(words)
  expect(unsent.data.legs.every((leg) => leg.origin?.from === 'default' && leg.netCents === null)).toBe(true)
  await page.keyboard.press('Enter')
  await expect(status(page)).toHaveText('Saved to today')
  await expect(box(page)).toHaveValue('')
  await expect(undoButton(page)).toBeVisible()
  await expect.poll(async () => (await storedLog(app)).length).toBe(before + 1)
  const sent = async (): Promise<Entry | undefined> => (await storedLog(app)).find((item) => item.data.rawText === words)
  // Read a moment after it is saved: words with no trade in them are on no account (spec 3.3), so
  // the accounts that came along go again. Waited for, since the save and the reading are two steps.
  await expect.poll(async () => (await sent())?.data.legs.length).toBe(0)
  const entry = (await sent())!
  expect(entry.data.reader.applied).toEqual([])
  expect(entry.data).toMatchObject({ kind: 'trade', day: FRIDAY, instrument: null, direction: null, r: null, outcome: null, contracts: null })
})

test('words with no trade in them, and a trade with no result yet: in the list they carry no mark, no money and never a 0', async () => {
  const { app, page } = await openJournal({ accounts: true })
  await hotkey(app, page)
  const mood = 'honestly idk whats wrong with me today, felt anxous all morning, kept wantign to click buttons. tired, didnt sleep good'
  await log(page, mood)
  await log(page, 'long nq off the 5m fvg, waiting on it', SAID)
  await expect.poll(async () => (await storedLog(app)).find((entry) => entry.data.rawText.startsWith('long nq'))?.data.direction).toBe('long')
  const stored = await storedLog(app)
  // No time is taken from the clock for words that tell no trade.
  expect(stored.find((entry) => entry.data.rawText === mood)!.data).toMatchObject({ entryMin: null, instrument: null, direction: null, outcome: null })
  expect(stored.find((entry) => entry.data.rawText === mood)!.data.states.length).toBeGreaterThan(0)
  expect(stored.find((entry) => entry.data.rawText.startsWith('long nq'))!.data).toMatchObject({ outcome: null, r: null, exitPrice: null })
  await page.keyboard.press('Escape')

  await expect(logRows(page)).toHaveCount(2)
  const moodRow = logRows(page).filter({ hasText: 'honestly idk' })
  const openRow = logRows(page).filter({ hasText: 'NQ' })
  // His first words stand where the facts would; nothing says how it "went".
  await expect(moodRow.locator('.is-lead')).toContainText('honestly idk whats wrong with me today')
  for (const row of [moodRow, openRow]) {
    await expect(row.locator('.result-mark')).toHaveCount(0)
    await expect(row.locator('.is-r')).toHaveCount(0)
    await expect(row).not.toHaveAttribute('data-tone', /.+/)
    expect(await row.innerText()).not.toMatch(/\$0|0R/)
  }
  // The words: nothing where money would be. The trade he typed: "Said only" there, until his file confirms it.
  await expect(moodRow.locator('.is-net')).toHaveCount(0)
  await expect(openRow.locator('.is-net')).toHaveText('Said only')
  await expect(openRow.locator('.is-side')).toHaveText('Long')
  // The list's line counts the trade he typed as said only, and draws no figure: a word is never a trade,
  // and words with no trade in them are counted nowhere.
  await expect(page.getByTestId('log-summary-text')).toHaveText('1 said only')
  await expect(page.getByTestId('log-summary-money')).toHaveCount(0)
})

test('a failed write keeps the words in the box and says so; the next Enter saves them', async () => {
  const { app, page } = await openJournal()
  await hotkey(app, page)
  await page.keyboard.type('long es 6100 stop 6090')
  await expect.poll(async () => (await storedDraft(app))?.data.rawText).toBe('long es 6100 stop 6090')
  await failSaves(app, true)
  await page.keyboard.press('Enter')
  await expect(status(page)).toHaveText('That could not be saved yet. Your words are still here.')
  await expect(box(page)).toHaveValue('long es 6100 stop 6090')
  await expect(openDayLink(page)).toHaveCount(0)
  await expect(undoButton(page)).toHaveCount(0)
  expect(await storedLog(app)).toEqual([])
  expect((await storedDraft(app))?.data.rawText).toBe('long es 6100 stop 6090')
  // Esc now loses nothing either: the words are still the draft.
  await page.keyboard.press('Escape')
  await expect(panel(page)).toHaveCount(0)
  expect((await storedDraft(app))?.data.rawText).toBe('long es 6100 stop 6090')

  await failSaves(app, false)
  await hotkey(app, page)
  await expect(box(page)).toHaveValue('long es 6100 stop 6090')
  await page.keyboard.press('Enter')
  await expect(status(page)).toHaveText(SAID)
  await expect.poll(async () => (await storedLog(app))[0]?.data.stopPrice).toBe(609000)
  expect((await storedLog(app))[0]!.data).toMatchObject({ rawText: 'long es 6100 stop 6090', entryPrice: 610000, direction: 'long' })
  expect(await storedDraft(app)).toBeNull()

  // An Undo whose write fails says so and loses nothing: the entry stays saved.
  await failSaves(app, true)
  await undoButton(page).click()
  await expect(status(page)).toHaveText('That could not be taken back yet. It is still saved.')
  await failSaves(app, false)
  await expect.poll(async () => (await storedLog(app)).map((entry) => entry.data.rawText)).toEqual(['long es 6100 stop 6090'])
  expect(await storedDraft(app)).toBeNull()
})

test('once the line has settled nothing runs: no timer, no frame request, no animation', async () => {
  const { app, page } = await openJournal({ accounts: true })
  await hotkey(app, page)
  await log(page, SINGLE, SAID)
  await expect.poll(async () => (await storedLog(app))[0]?.data.reader.applied.length).toBe(20)
  await page.waitForTimeout(2500) // the panel has come in and the writes are done
  await page.evaluate(() => {
    const w = window as unknown as Record<string, unknown> & { __idle?: { counts: Record<string, number>; restore: () => void } }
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
    w.__idle = { counts, restore: () => Object.assign(w, originals) }
  })
  await page.waitForTimeout(3000)
  const idle = await page.evaluate(() => {
    const state = (window as unknown as { __idle: { counts: Record<string, number>; restore: () => void } }).__idle
    state.restore()
    return { ...state.counts, running: document.getAnimations().filter((animation) => animation.playState === 'running').length, flashing: document.querySelectorAll('.organize-flash').length }
  })
  expect(idle).toEqual({ setInterval: 0, setTimeout: 0, requestAnimationFrame: 0, running: 0, flashing: 0 })
})

test('keyboard only, from the hotkey to the day: Shift+Enter is a new line, Tab stays in the panel, Enter on "Open the day" goes there', async () => {
  const { app, page } = await openJournal({ accounts: true })
  await page.getByTestId('trades').focus()
  await hotkey(app, page)
  await page.keyboard.type('long es 6100 stop 6090, 2 micros')
  await page.keyboard.press('Shift+Enter')
  await page.keyboard.type('felt calm')
  await page.keyboard.press('Enter')
  await expect(status(page)).toHaveText(SAID)
  await expect.poll(async () => (await storedLog(app))[0]?.data.rawText).toBe('long es 6100 stop 6090, 2 micros\nfelt calm')
  // Tab goes round the panel's own controls and never under it: the box, Open the day, Undo, the box again.
  await expect(box(page)).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(openDayLink(page)).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(undoButton(page)).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(box(page)).toBeFocused()
  await page.keyboard.press('Shift+Tab')
  await expect(undoButton(page)).toBeFocused()
  // Enter on Undo takes it back; the keyboard is in the box with the words; Enter saves them again.
  await page.keyboard.press('Enter')
  await expect(box(page)).toBeFocused()
  await expect(box(page)).toHaveValue('long es 6100 stop 6090, 2 micros\nfelt calm')
  await expect.poll(async () => (await storedLog(app)).length).toBe(0)
  await page.keyboard.press('Enter')
  await expect(status(page)).toHaveText(SAID)
  await expect.poll(async () => (await storedLog(app)).length).toBe(1)
  // Enter on "Open the day": its page, with the trade on it.
  await page.keyboard.press('Tab')
  await expect(openDayLink(page)).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(panel(page)).toHaveCount(0)
  await expect(page.getByTestId('day-page')).toContainText(/Nov(ember)? 27/)
  // Esc: back one level, to the list with its one row.
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('day-page')).toHaveCount(0)
  await expect(logRows(page)).toHaveCount(1)
})

test('nothing scrolls sideways at 1400, 680 and 420 px, with a long paragraph: the box grows to a sensible height, then scrolls inside itself', async () => {
  const { app, page } = await openJournal({ entries: true })
  const long = `${SAMPLE_NOTE} ${'and then more words about the same thing '.repeat(120)}`
  const insideWindow = async (width: number, what: string): Promise<void> => {
    expect(await noSidewaysScroll(page), `${width}px ${what}`).toEqual([])
    const card = (await page.getByRole('dialog', { name: 'Log a trade' }).boundingBox())!
    expect(card.x, `${width}px ${what}`).toBeGreaterThanOrEqual(0)
    expect(card.x + card.width, `${width}px ${what}`).toBeLessThanOrEqual(width)
    expect(await panel(page).evaluate((element) => Array.from(element.querySelectorAll<HTMLElement>('*')).filter((each) => each.getBoundingClientRect().right > window.innerWidth + 1).length), `${width}px ${what}`).toBe(0)
  }
  for (const width of [1400, 680, 420]) {
    await setWindowSize(app, page, width, 800)
    await hotkey(app, page)
    await insideWindow(width, 'empty box')
    // The empty box says what it is for in its own placeholder: no hint line under it.
    await expect(box(page)).toHaveAttribute('placeholder', 'A thought about a trade. Enter saves it to today.')
    await expect(status(page)).toHaveText('')
    await box(page).click()
    await page.keyboard.insertText(width === 680 ? long : SINGLE)
    await insideWindow(width, 'typed')
    const size = await box(page).evaluate((element) => ({ height: element.clientHeight, scrolls: element.scrollHeight > element.clientHeight }))
    expect(size.height).toBeLessThanOrEqual(362)
    if (width === 680) expect(size.scrolls).toBe(true)
    await page.keyboard.press('Enter')
    await expect(status(page)).toHaveText(width === 680 ? SAID_RUN_TUE : SAID)
    await insideWindow(width, 'line')
    // The line is one line: its three parts share a row.
    const tops = await panel(page).getByTestId('box-answer').evaluate((line) => Array.from(line.children).map((child) => Math.round(child.getBoundingClientRect().top + child.getBoundingClientRect().height / 2)))
    expect(Math.max(...tops) - Math.min(...tops), `${width}px one line`).toBeLessThanOrEqual(3)
    await page.keyboard.press('Escape')
    await expect(panel(page)).toHaveCount(0)
  }
})

test('the three themes: the box and its line are drawn from the theme’s own tokens', async () => {
  const { app, page } = await openJournal({ accounts: true })
  const setTheme = async (label: 'Charcoal' | 'Midnight' | 'Paper'): Promise<void> => {
    await page.keyboard.press('Control+,')
    await page.getByRole('radiogroup', { name: 'Theme' }).getByRole('radio', { name: label }).click()
    await page.keyboard.press('Escape')
    await expect(page.locator('.sheet')).toHaveCount(0)
    await expect(page.locator('html')).toHaveAttribute('data-theme', label.toLowerCase())
  }
  for (const theme of ['Charcoal', 'Midnight', 'Paper'] as const) {
    await setTheme(theme)
    await hotkey(app, page)
    await page.keyboard.insertText('long mes off the 5m fvg')
    const words = await box(page).evaluate((element) => getComputedStyle(element).color)
    await page.keyboard.press('Enter')
    await expect(status(page)).toHaveText(SAID)
    const seen = await page.evaluate(() => {
      const token = (name: string, property: 'color' | 'backgroundColor' = 'color'): string => {
        const probe = document.createElement('div')
        probe.style[property] = `var(${name})`
        document.body.append(probe)
        const value = getComputedStyle(probe)[property]
        probe.remove()
        return value
      }
      const style = (selector: string): CSSStyleDeclaration => getComputedStyle(document.querySelector(selector)!)
      return {
        ink: token('--ink'),
        soft: token('--ink-soft'),
        accent: token('--accent'),
        gain: token('--gain-ink'),
        raised: token('--raised', 'backgroundColor'),
        card: style('.capture-card').backgroundColor,
        saved: style('[data-testid="box-status"]').color,
        check: style('[data-testid="box-status"] svg').color,
        link: style('[data-testid="box-open-day"]').color,
        undo: style('[data-testid="box-undo"]').color
      }
    })
    expect(words, `${theme} words`).toBe(seen.ink)
    expect(seen.card, `${theme} card`).toBe(seen.raised)
    expect(seen.saved, `${theme} line`).toBe(seen.ink)
    expect(seen.check, `${theme} check`).toBe(seen.gain)
    expect(seen.link, `${theme} link`).toBe(seen.accent)
    expect(seen.undo, `${theme} undo`).toBe(seen.soft)
    await page.keyboard.press('Escape')
    await expect(panel(page)).toHaveCount(0)
  }
})

test('Undo on the line takes back only its own save: another entry’s trip to Trash is still the step Ctrl+Z brings back', async () => {
  const { app, page } = await openJournal({ entries: true })
  const before = (await storedLog(app)).length
  // An entry goes to Trash from the list.
  await page.getByTestId('log-table').focus()
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Delete')
  await expect.poll(async () => (await storedLog(app)).length).toBe(before - 1)

  await hotkey(app, page)
  await log(page, SINGLE, SAID)
  await expect.poll(async () => (await storedLog(app)).length).toBe(before)
  await expect.poll(async () => (await storedLog(app)).find((entry) => entry.data.rawText === SINGLE)?.data.instrument).toBe('MES')
  await undoButton(page).click()
  await expect(status(page)).toHaveText('Taken back. Your words are here again.')
  await expect.poll(async () => (await storedLog(app)).length).toBe(before - 1)
  expect((await storedDraft(app))?.data.rawText).toBe(SINGLE)
  expect((await storedTrash(app)).filter((item) => item.kind === 'entry')).toHaveLength(1)

  // Esc keeps the words as the draft; in the journal Ctrl+Z brings the trashed entry back, once, and touches nothing else.
  await page.keyboard.press('Escape')
  await expect(panel(page)).toHaveCount(0)
  await page.getByTestId('log-table').focus()
  await page.keyboard.press('Control+z')
  await expect.poll(async () => (await storedLog(app)).length).toBe(before)
  expect((await storedTrash(app)).filter((item) => item.kind === 'entry')).toHaveLength(0)
  await page.keyboard.press('Control+z')
  await page.waitForTimeout(400)
  expect((await storedLog(app)).length).toBe(before)
  expect((await storedDraft(app))?.data.rawText).toBe(SINGLE)
})

test('the hotkey pressed again while its panel still shows the line starts a new entry: the new words never go into the old one', async () => {
  const { app, page } = await openJournal({ accounts: true })
  await page.keyboard.press('Control+1')
  await hotkey(app, page)
  await page.keyboard.insertText('long mes 6104 stop 6096')
  await page.keyboard.press('Enter')
  await expect(status(page)).toHaveText(SAID)
  const first = (await storedLog(app))[0]!.id
  // He went back to the chart without closing it; a while later, the next trade.
  await press(app, 'logTrade')
  await expect(box(page)).toBeFocused()
  await expect(status(page)).toHaveText('')
  await expect(undoButton(page)).toHaveCount(0)
  await expect(box(page)).toHaveValue('')
  await page.keyboard.insertText('short nq 21000')
  await page.keyboard.press('Enter')
  await expect(status(page)).toHaveText(SAID)
  await expect.poll(async () => (await storedLog(app)).map((entry) => entry.data.rawText).sort()).toEqual(['long mes 6104 stop 6096', 'short nq 21000'])
  expect((await storedLog(app)).find((entry) => entry.id === first)!.data.rawText).toBe('long mes 6104 stop 6096')
  // Undo now is the second one's: the first stays saved.
  await undoButton(page).click()
  await expect(box(page)).toHaveValue('short nq 21000')
  await expect.poll(async () => (await storedLog(app)).map((entry) => entry.data.rawText)).toEqual(['long mes 6104 stop 6096'])
})
