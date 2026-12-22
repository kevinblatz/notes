/**
 * The Trades tab's shell: the two tabs of the title bar and their keys, the journal's draft and
 * entries surviving a restart, Trash for entries, and the budgets every view inherits (idle at
 * rest, the cursor family, no sideways scroll at the narrowest window, the three themes).
 *
 * The views themselves are still the shell's stand-ins here (a plain box, plain rows); what is
 * asserted is the shell's own behaviour and what ends up stored.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { ElectronApplication, Page } from '@playwright/test'
import type { EntryData, JournalConfig } from '@shared/trades/types'
import { expect, test } from './fixtures'
import { board, collectConsoleErrors, copyImageToClipboard, editorBody, focusView, makePng, noteByText, notes, RESTORE_WAIT, setAutocorrect, storedNotes, writeNote } from './helpers'
import { launch, removeDataDir, setWindowSize, type Launched, type LaunchOptions } from './launch'
import {
  boxInput,
  closePieces,
  dayRecord,
  FRIDAY,
  FRIDAY_MORNING,
  legOf,
  logRows,
  noSidewaysScroll,
  openCalendar,
  openPieces,
  openTrades,
  scoredTrade,
  seedJournal,
  storedConfig,
  storedDays,
  storedDraft,
  storedEntries,
  storedLog,
  storedTrash,
  tabNotes,
  tabTrades,
  trades,
  viewTab,
  wordsEntry,
  type JournalHandle,
  type JournalWindow
} from './trades-helpers'

interface Handle extends JournalHandle {
  windows: { hide: () => void; show: (focus: boolean) => void; isShown: () => boolean }
  shortcuts: { trigger: (id: string) => boolean }
  hotkeys: { record: { lastHandBack: string | null } }
  testHooks: { failSaves: boolean; desktopSources: Array<{ id: string; name: string; display_id?: string; png: string }> | null }
  setNow: (ms: number) => void
}

const SIZE = { width: 960, height: 900 }
/** The quick box's one line for a trade typed today: his words, not a fill, so said only until his copier's file confirms it. */
const SAID = 'Saved: said only until your copier file confirms it'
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
const tab = (page: Page): Promise<string | null> => page.locator('.app').getAttribute('data-tab')
const emptyLog = (page: Page) => page.getByTestId('log-empty')
/** The day page's box, where a day is written (DAY.md 5.3.2). The list holds no box any more (5.5). */
const dayBox = (page: Page) => page.getByTestId('day-box')
const setFailSaves = (app: ElectronApplication, on: boolean): Promise<void> =>
  app.evaluate((_electron, value) => {
    ;(globalThis as unknown as { __tnTest: Handle }).__tnTest.testHooks.failSaves = value
  }, on)

test('the app opens on Notes; the tabs switch by click and by Ctrl+1 / Ctrl+2, and Ctrl+N in Trades makes no note', async () => {
  const { app, page } = await start()
  const errors = await collectConsoleErrors(page)

  // Notes in front at start-up; the journal has not been asked for and Trades is not in the page.
  expect(await tab(page)).toBe('notes')
  await expect(tabNotes(page)).toHaveAttribute('aria-selected', 'true')
  await expect(tabTrades(page)).toHaveAttribute('aria-selected', 'false')
  await expect(board(page)).toBeVisible()
  await expect(trades(page)).toHaveCount(0)

  await writeNote(page, ['A note that stays'])
  await expect(notes(page)).toHaveCount(1)

  // By click.
  await openTrades(page)
  expect(await tab(page)).toBe('trades')
  await expect(tabTrades(page)).toHaveAttribute('aria-selected', 'true')
  await expect(board(page)).toBeHidden()
  await expect(page.getByTestId('log')).toBeVisible()
  await expect(page.getByTestId('trades-tab-log')).toHaveAttribute('aria-selected', 'true')

  // The board is still mounted underneath (hidden), with its note.
  await expect(notes(page)).toHaveCount(1)

  // Ctrl+N in Trades: today's day page, the one place a day is written, with the caret in its box;
  // no note is started and none is stored. Esc goes back to the list.
  await page.keyboard.press('Control+n')
  await expect(page.getByTestId('day-page')).toBeVisible()
  await expect(dayBox(page)).toBeFocused()
  await expect(focusView(page)).toHaveCount(0)
  expect(await tab(page)).toBe('trades')
  expect(await storedNotes(app)).toHaveLength(1)
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('day-page')).toHaveCount(0)
  await expect(page.getByTestId('log')).toBeVisible()

  // By key, both ways.
  await page.keyboard.press('Control+1')
  expect(await tab(page)).toBe('notes')
  await expect(board(page)).toBeVisible()
  await expect(trades(page)).toBeHidden()
  await page.keyboard.press('Control+2')
  await expect(trades(page)).toBeVisible()
  await expect(board(page)).toBeHidden()

  // In Notes, Ctrl+N still starts a note.
  await page.keyboard.press('Control+1')
  await page.keyboard.press('Control+n')
  await expect(focusView(page)).toBeVisible()
  await page.keyboard.type('Second note')

  // Going to Trades writes the open note; it stays open under the tab.
  await page.keyboard.press('Control+2')
  await expect(trades(page)).toBeVisible()
  await expect(focusView(page)).toBeHidden()
  await expect.poll(async () => (await storedNotes(app)).map((note) => note.plainText).sort()).toEqual(['A note that stays', 'Second note'])

  // Opening a note brings Notes to the front: Find from the Trades tab.
  await page.keyboard.press('Control+k')
  await page.getByTestId('palette').locator('input').fill('Second')
  await page.keyboard.press('Control+Enter')
  await expect(focusView(page)).toBeVisible()
  expect(await tab(page)).toBe('notes')
  await expect(trades(page)).toBeHidden()
  await expect(editorBody(page)).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(focusView(page)).toHaveCount(0)

  // A note that cannot be saved stays open, with its toast, and the tab does not change.
  await noteByText(page, 'Second note').locator('.prose').click()
  await expect(editorBody(page)).toBeFocused()
  await app.evaluate(() => {
    ;(globalThis as unknown as { __tnTest: Handle }).__tnTest.testHooks.failSaves = true
  })
  await page.keyboard.type(' more')
  await page.keyboard.press('Control+2')
  await expect(page.locator('.toast').filter({ hasText: 'could not be saved yet' })).toBeVisible()
  expect(await tab(page)).toBe('notes')
  await expect(focusView(page)).toBeVisible()
  await expect(editorBody(page)).toContainText('Second note more')
  await app.evaluate(() => {
    ;(globalThis as unknown as { __tnTest: Handle }).__tnTest.testHooks.failSaves = false
  })
  await page.keyboard.press('Control+2')
  await expect(trades(page)).toBeVisible()
  await expect.poll(async () => (await storedNotes(app)).map((note) => note.plainText).sort()).toEqual(['A note that stays', 'Second note more'])

  expect(errors.filter((e) => !e.includes('Content Security Policy') && !e.includes('simulated disk failure'))).toEqual([])
})

test('words typed in the day’s box and in the quick box are kept through a restart; Enter places or saves them, and what it made survives one', async () => {
  const first = await start()
  await setNow(first.app, FRIDAY_MORNING)
  await openTrades(first.page)
  await expect(emptyLog(first.page)).toContainText('No trades yet')

  // The day's box (Ctrl+N: today's page). Shift+Enter is a new line; nothing is placed while he types.
  await first.page.keyboard.press('Control+n')
  await expect(dayBox(first.page)).toBeFocused()
  await first.page.keyboard.type('slept badly, bias short below the overnight high')
  await first.page.keyboard.press('Shift+Enter')
  await first.page.keyboard.type('waiting for the sweep')
  expect(await storedLog(first.app)).toEqual([])
  expect(await storedDays(first.app)).toEqual([])

  // The quick box (the hotkey's panel): written without being asked to, a real stored entry
  // marked as the box's draft, in no list.
  await press(first.app, 'logTrade')
  await expect(boxInput(first.page, 'overlay')).toBeFocused()
  await first.page.keyboard.type('long mes off the 5m fvg after the sweep')
  await expect.poll(async () => (await storedDraft(first.app))?.data.rawText).toBe('long mes off the 5m fvg after the sweep')
  expect(await storedLog(first.app)).toEqual([])
  // More words, then quit at once: nothing typed in either box is lost.
  await first.page.keyboard.type(', tp hit')
  const dataDir = first.dataDir
  await stop(first)

  const second = await start({ dataDir })
  await setNow(second.app, FRIDAY_MORNING)
  expect(await tab(second.page)).toBe('notes')
  expect((await storedDraft(second.app))?.data).toMatchObject({ draft: true, rawText: 'long mes off the 5m fvg after the sweep, tp hit', day: FRIDAY })
  await openTrades(second.page)
  await expect(logRows(second.page)).toHaveCount(0)
  await second.page.keyboard.press('Control+n')
  await expect(dayBox(second.page)).toHaveValue('slept badly, bias short below the overnight high\nwaiting for the sweep')

  // Enter places the day's words: the write-up is kept whole on the day, and one line answers.
  await second.page.keyboard.press('Control+End')
  await second.page.keyboard.press('Enter')
  await expect(second.page.getByTestId('day-answer')).toBeVisible()
  await expect(dayBox(second.page)).toHaveValue('')
  await expect.poll(async () => (await storedDays(second.app)).map((record) => record.data.dayNotes?.writeUps.map((item) => item.text))).toEqual([['slept badly, bias short below the overnight high\nwaiting for the sweep']])
  expect(await storedLog(second.app)).toEqual([])

  // The quick box holds its draft. Shift+Enter is a new line; Enter saves: the draft becomes the entry (same id), holding the words as typed.
  const draftId = (await storedDraft(second.app))!.id
  await press(second.app, 'logTrade')
  await expect(boxInput(second.page, 'overlay')).toHaveValue('long mes off the 5m fvg after the sweep, tp hit')
  await second.page.keyboard.press('Control+End')
  await second.page.keyboard.press('Shift+Enter')
  await second.page.keyboard.type('+2r')
  await second.page.keyboard.press('Enter')
  // A trade he typed is his words, not a fill: said only until his copier's file confirms it.
  await expect(second.page.getByTestId('trade-capture').getByTestId('box-status')).toHaveText(SAID)
  await expect(boxInput(second.page, 'overlay')).toHaveValue('')
  await expect.poll(async () => (await storedLog(second.app)).length).toBe(1)
  const [entry] = await storedLog(second.app)
  expect(entry!.id).toBe(draftId)
  expect(entry!.data).toMatchObject({ draft: false, rawText: 'long mes off the 5m fvg after the sweep, tp hit\n+2r', day: FRIDAY, entryMin: null })
  // Logged when Enter was pressed (the app's clock, moved to that Friday morning a moment ago). The In time is never filled silently.
  expect(entry!.data.loggedAt).toBeGreaterThanOrEqual(FRIDAY_MORNING)
  expect(entry!.data.loggedAt).toBeLessThan(FRIDAY_MORNING + 60_000)
  expect(await storedDraft(second.app)).toBeNull()
  // What the words plainly say was read in.
  await expect.poll(async () => (await storedLog(second.app))[0]!.data.reader.applied.length).toBeGreaterThan(0)
  expect((await storedLog(second.app))[0]!.data.instrument).toBe('MES')

  // A box emptied again leaves no draft behind.
  await second.page.keyboard.type('never mind')
  await expect.poll(async () => (await storedDraft(second.app))?.data.rawText).toBe('never mind')
  await second.page.keyboard.press('Control+a')
  await second.page.keyboard.press('Delete')
  await expect.poll(() => storedDraft(second.app)).toBeNull()
  await second.page.keyboard.press('Escape')
  await expect(second.page.getByTestId('trade-capture')).toHaveCount(0)
  await stop(second)

  const third = await start({ dataDir })
  await openTrades(third.page)
  await expect(logRows(third.page)).toHaveCount(1)
  // The row shows what was read from his words: the market. The R was read and stored too (+2R), and with
  // no file behind the trade it is in no figure: the row says Said only where the result would be.
  await expect(logRows(third.page).first()).toContainText('MES')
  expect((await storedLog(third.app))[0]!.data.r).toBe(200)
  await expect(logRows(third.page).first().locator('.is-net')).toHaveText('Said only')
  await expect(logRows(third.page).first()).not.toContainText('+2R')
  // The row opens the trade's page; Esc goes back to the list.
  await logRows(third.page).first().click()
  await expect(third.page.getByTestId('entry-page')).toBeVisible()
  await expect(third.page.getByTestId('entry-words')).toHaveText('long mes off the 5m fvg after the sweep, tp hit\n+2r')
  await third.page.keyboard.press('Escape')
  await expect(third.page.getByTestId('entry-page')).toHaveCount(0)
  await expect(third.page.getByTestId('log')).toBeVisible()
  // The day's box is empty: its words were placed, and placed words are not offered again.
  await third.page.keyboard.press('Control+n')
  await expect(dayBox(third.page)).toHaveValue('')
  expect((await storedDays(third.app)).length).toBe(1)
})

test('an entry goes to Trash and comes back: by Undo, by Ctrl+Z, and through the Trash panel', async () => {
  const { app, page } = await start()
  await setNow(app, FRIDAY_MORNING)
  const [keepId, goneId] = await seedJournal(app, [wordsEntry('the one that stays'), wordsEntry('the one that goes', { loggedAt: FRIDAY_MORNING + 60_000 })])
  await openTrades(page)
  await expect(logRows(page)).toHaveCount(2)

  const trashOpenEntry = async (text: string): Promise<void> => {
    await logRows(page).filter({ hasText: text }).click()
    await expect(page.getByTestId('entry-page')).toBeVisible()
    await page.getByTestId('entry-trash').click()
    // Its page closes with it.
    await expect(page.getByTestId('entry-page')).toHaveCount(0)
    await expect(logRows(page)).toHaveCount(1)
  }

  // Trash, then the toast's Undo.
  await trashOpenEntry('the one that goes')
  expect((await storedLog(app)).map((entry) => entry.id)).toEqual([keepId])
  expect(await storedTrash(app)).toMatchObject([{ id: goneId, kind: 'entry' }])
  await page.locator('.toast').filter({ hasText: 'Entry moved to Trash' }).getByRole('button', { name: 'Undo' }).click()
  await expect(logRows(page)).toHaveCount(2)
  expect(await storedTrash(app)).toEqual([])

  // Trash again, then Ctrl+Z in Trades.
  await trashOpenEntry('the one that goes')
  await page.keyboard.press('Control+z')
  await expect(logRows(page)).toHaveCount(2)
  expect((await storedLog(app)).map((entry) => entry.id).sort()).toEqual([keepId, goneId].sort())

  // Trash once more, then the Trash panel: it lists the entry as one, beside a trashed note.
  await page.keyboard.press('Control+1')
  await writeNote(page, ['A note for the trash'])
  await noteByText(page, 'A note for the trash').hover()
  await noteByText(page, 'A note for the trash').focus()
  await page.keyboard.press('Delete')
  await expect(notes(page)).toHaveCount(0)
  await page.keyboard.press('Control+2')
  await trashOpenEntry('the one that goes')
  await page.getByTestId('gear').click()
  await page.getByRole('menuitem', { name: 'Trash (2)' }).click()
  const sheet = page.getByTestId('trash')
  await expect(sheet.locator('.trash-row')).toHaveCount(2)
  await expect(sheet).toContainText('Deleted notes and journal entries stay here')
  const entryRow = sheet.locator('.trash-row[data-kind="entry"]')
  await expect(entryRow).toContainText('the one that goes')
  await expect(entryRow).toContainText('Journal entry, deleted')
  await expect(sheet.locator('.trash-row[data-kind="note"]')).toContainText('A note for the trash')
  await sheet.getByRole('button', { name: 'Empty Trash…', exact: true }).click()
  await expect(sheet.locator('.setting-warning')).toContainText('Delete 1 note and 1 journal entry for good?')
  await sheet.getByRole('button', { name: 'Cancel', exact: true }).click()
  await entryRow.getByTestId('restore-entry').click()
  await expect(sheet.locator('.trash-row')).toHaveCount(1)
  await page.keyboard.press('Escape')
  await expect(sheet).toHaveCount(0)
  await expect(logRows(page)).toHaveCount(2)
  expect((await storedLog(app)).map((entry) => entry.id).sort()).toEqual([keepId, goneId].sort())
  expect(await storedTrash(app)).toMatchObject([{ kind: 'note' }])

  // Deleted for good from the panel: gone from the store, and Ctrl+Z has nothing to bring back.
  await trashOpenEntry('the one that goes')
  await page.getByTestId('gear').click()
  await page.getByRole('menuitem', { name: 'Trash (2)' }).click()
  await entryRow.getByRole('button', { name: 'Delete forever' }).click()
  await entryRow.getByRole('button', { name: 'Delete forever' }).click()
  await expect(sheet.locator('.trash-row')).toHaveCount(1)
  await page.keyboard.press('Escape')
  await page.keyboard.press('Control+z')
  await page.waitForTimeout(300)
  await expect(logRows(page)).toHaveCount(1)
  expect((await storedLog(app)).map((entry) => entry.id)).toEqual([keepId])
  expect((await storedTrash(app)).map((item) => item.kind)).toEqual(['note'])
})

test('the lens and the view are remembered: $ | R hides dollars, a period narrows the list, and both survive a restart', async () => {
  const first = await start()
  await setNow(first.app, FRIDAY_MORNING)
  await seedJournal(first.app, [
    scoredTrade('friday winner', 200, 48_000),
    scoredTrade('friday loser', -100, -15_000, { loggedAt: FRIDAY_MORNING + 60_000 }),
    scoredTrade('last month', 150, 30_000, { day: '2026-10-14', loggedAt: Date.UTC(2026, 9, 14, 15, 0) })
  ])
  const { page } = first
  await openTrades(page)
  await expect(logRows(page)).toHaveCount(3)
  // What the list holds: the money set large, then the count and the tally.
  await expect(page.getByTestId('log-summary-money')).toHaveText('+$630')
  await expect(page.getByTestId('log-summary-text')).toHaveText('3 trades · 2 W 1 L')
  await expect(logRows(page).filter({ hasText: 'friday loser' })).toContainText('−$150')

  // R: no dollar figure anywhere in the tab.
  await page.getByRole('radiogroup', { name: 'Results in dollars or R' }).getByRole('radio', { name: 'R' }).click()
  await expect(page.getByTestId('log-summary-r')).toHaveText('+2.5R')
  await expect(page.getByTestId('log-summary-money')).toHaveCount(0)
  await expect(page.getByTestId('log-summary-text')).toHaveText('3 trades · 2 W 1 L')
  await expect(logRows(page).filter({ hasText: 'friday loser' })).toContainText('−1R')
  expect(await page.locator('#trades-view').innerText()).not.toContain('$')

  // A period: this week holds the two Friday entries.
  await page.getByTestId('lens-period').click()
  await page.getByRole('menuitemcheckbox', { name: 'This week' }).click()
  await expect(page.getByTestId('lens-period')).toHaveText('This week')
  await expect(logRows(page)).toHaveCount(2)

  // Another view, by its tab; ← → move along the strip.
  await page.getByTestId('trades-tab-stats').click()
  await expect(page.getByTestId('stats')).toBeVisible()
  await expect(page.getByTestId('log')).toHaveCount(0)
  await page.keyboard.press('ArrowRight')
  await expect(page.getByTestId('study')).toBeVisible()
  await expect(page.getByTestId('trades-tab-study')).toBeFocused()
  await expect(page.getByTestId('stats')).toHaveCount(0)

  // Written after a pause, without being asked to.
  await expect.poll(async () => (await storedConfig(first.app)).ui).toMatchObject({ view: 'study', lens: { unit: 'r', period: { type: 'week' } } })
  const dataDir = first.dataDir
  await stop(first)

  const second = await start({ dataDir })
  await setNow(second.app, FRIDAY_MORNING)
  await openTrades(second.page)
  await expect(second.page.getByTestId('study')).toBeVisible()
  await expect(second.page.getByTestId('lens-period')).toHaveText('This week')
  await second.page.getByTestId('trades-tab-log').click()
  await expect(logRows(second.page)).toHaveCount(2)
  await expect(second.page.getByTestId('log-summary-r')).toHaveText('+1R')
  await expect(second.page.getByTestId('log-summary-text')).toHaveText('2 trades · 1 W 1 L')

  // The ⋯ menu opens Journal setup; Esc closes it.
  await second.page.getByTestId('trades-more').click()
  await second.page.getByRole('menuitem', { name: 'Journal setup' }).click()
  await expect(second.page.getByTestId('journal-setup')).toBeVisible()
  await second.page.keyboard.press('Escape')
  await expect(second.page.getByTestId('journal-setup')).toHaveCount(0)
})

test('filters in force show as chips (in the Log under its view bar, elsewhere under the strip): one can be removed, or all cleared', async () => {
  const { app, page } = await start()
  await setNow(app, FRIDAY_MORNING)
  const config = await storedConfig(app)
  await seedJournal(
    app,
    [scoredTrade('a winner', 200), scoredTrade('a loser', -100, null, { loggedAt: FRIDAY_MORNING + 60_000 }), wordsEntry('no result yet', { loggedAt: FRIDAY_MORNING + 120_000 })],
    {
      ui: {
        ...config.ui,
        lens: {
          ...config.ui.lens,
          filters: [
            { dim: 'outcome', values: ['win', 'loss'], not: false },
            { dim: 'outcome', values: ['loss'], not: true }
          ]
        }
      }
    }
  )
  await openTrades(page)
  const chips = page.getByTestId('filter-chip')
  await expect(chips).toHaveCount(2)
  await expect(chips.nth(0)).toContainText('Result: Win or Loss')
  await expect(chips.nth(1)).toContainText('Result: not Loss')
  await expect(logRows(page)).toHaveCount(1)
  await expect(logRows(page)).toContainText('a winner')
  // In the Log the chips stand under its view bar; the other views show them under the strip.
  await expect(page.getByTestId('log').getByTestId('filter-row')).toHaveCount(1)
  await page.getByRole('tab', { name: 'Calendar' }).click()
  await expect(chips).toHaveCount(2)
  await expect(page.getByTestId('log').getByTestId('filter-row')).toHaveCount(0)
  await page.getByTestId('trades-tab-log').click()
  await expect(chips).toHaveCount(2)

  await chips.nth(1).getByRole('button', { name: /^Remove filter/ }).click()
  await expect(chips).toHaveCount(1)
  await expect(logRows(page)).toHaveCount(2)
  await page.getByTestId('filter-clear').click()
  await expect(page.getByTestId('filter-row')).toHaveCount(0)
  await expect(logRows(page)).toHaveCount(3)
  await expect.poll(async () => (await storedConfig(app)).ui.lens.filters).toEqual([])
})

test('pictures: a pasted picture goes onto the trade page showing, or into the quick box’s draft; the app’s own snapshot follows the same rule', async () => {
  const { app, page } = await start()
  await setNow(app, FRIDAY_MORNING)
  // The third he only typed: said only, in no figure, with its win in his words all the same.
  const [openId, scoredId, typedId] = await seedJournal(app, [
    wordsEntry('still open, no result'),
    scoredTrade('closed for a win', 200, 20_000, { loggedAt: FRIDAY_MORNING + 60_000 }),
    scoredTrade('typed a win myself', 200, null, { loggedAt: FRIDAY_MORNING + 120_000, imported: null })
  ])
  await openTrades(page)
  const shotsOf = async (id: string) => (await storedLog(app)).find((entry) => entry.id === id)!.data.shots
  const images = (): Promise<number> => app.evaluate(() => (globalThis as unknown as { __tnTest: { library: { db: { listAttachments: () => unknown[] } } } }).__tnTest.library.db.listAttachments().length)

  // On an entry's page: onto that entry. Role on arrival: 'entry' while it has no result, 'after' once it has.
  await logRows(page).filter({ hasText: 'still open' }).click()
  await expect(page.getByTestId('entry-page')).toBeVisible()
  await copyImageToClipboard(app, makePng(640, 360, [40, 160, 150]))
  await page.keyboard.press('Control+v')
  await expect.poll(async () => (await shotsOf(openId!)).map((shot) => [shot.role, shot.width, shot.height])).toEqual([['entry', 640, 360]])
  await page.keyboard.press('Escape')
  await logRows(page).filter({ hasText: 'closed for a win' }).click()
  await expect(page.getByTestId('entry-page')).toBeVisible()
  await copyImageToClipboard(app, makePng(320, 200, [200, 60, 60]))
  await page.keyboard.press('Control+v')
  await expect.poll(async () => (await shotsOf(scoredId!)).map((shot) => shot.role)).toEqual(['after'])
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('entry-page')).toHaveCount(0)
  // A trade he only typed: its result is in his words, so its picture comes after it too.
  await logRows(page).filter({ hasText: 'typed a win myself' }).click()
  await expect(page.getByTestId('entry-said-only')).toBeVisible()
  await copyImageToClipboard(app, makePng(320, 200, [60, 200, 60]))
  await page.keyboard.press('Control+v')
  await expect.poll(async () => (await shotsOf(typedId!)).map((shot) => shot.role)).toEqual(['after'])
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('entry-page')).toHaveCount(0)

  // In the quick box (the hotkey's panel, over the list): into its draft, which a picture alone is enough to make.
  expect(await storedDraft(app)).toBeNull()
  await press(app, 'logTrade')
  await expect(boxInput(page, 'overlay')).toBeFocused()
  await copyImageToClipboard(app, makePng(300, 200, [90, 90, 200]))
  await page.keyboard.press('Control+v')
  await expect.poll(async () => (await storedDraft(app))?.data.shots.length).toBe(1)
  expect((await storedDraft(app))!.data).toMatchObject({ draft: true, rawText: '', shots: [{ role: 'entry', caption: '', width: 300, height: 200 }] })
  // Each picture is one managed image file; the entries only refer to them.
  expect(await images()).toBe(4)

  // The app's own chart snapshot goes to today's session log, and onto the draft too while the panel is open.
  const chart = makePng(800, 450, [40, 160, 150]).toString('base64')
  await app.evaluate((_electron, png) => {
    ;(globalThis as unknown as { __tnTest: Handle }).__tnTest.testHooks.desktopSources = [{ id: 'window:42:0', name: 'ES1! 6,123.25 ▲ +0.35% Unnamed - Google Chrome', png }]
  }, chart)
  await press(app, 'snapshot')
  await expect.poll(async () => (await storedDraft(app))?.data.shots.length).toBe(2)
  const snapshot = (await storedDraft(app))!.data.shots[1]!
  expect(snapshot).toMatchObject({ role: 'entry', width: 800, height: 450 })
  expect(snapshot.caption).toContain('ES1! 6,123.25')
  await expect(page.locator('.toast').filter({ hasText: 'Chart snapshot added to today’s log and to this entry' })).toBeVisible()
  await expect.poll(async () => (await storedNotes(app)).length).toBe(1)
  // Esc closes the panel; its pictures wait on the draft.
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('trade-capture')).toHaveCount(0)

  // Back on Notes the snapshot goes to the log only.
  await page.keyboard.press('Control+1')
  await press(app, 'snapshot')
  await expect.poll(images).toBe(6)
  await page.waitForTimeout(400)
  expect((await storedDraft(app))!.data.shots).toHaveLength(2)

  // Enter in the panel makes an entry holding the pictures that waited.
  await press(app, 'logTrade')
  await expect(boxInput(page, 'overlay')).toBeFocused()
  await expect(page.getByTestId('trade-capture').getByTestId('box-shots').getByRole('listitem')).toHaveCount(2)
  await page.keyboard.type('two charts')
  await page.keyboard.press('Enter')
  await expect.poll(async () => (await storedLog(app)).find((entry) => entry.data.rawText === 'two charts')?.data.shots.length).toBe(2)
  expect(await storedDraft(app)).toBeNull()
  await page.keyboard.press('Escape')
  await page.keyboard.press('Control+2')
  // The three seeded entries and the new one.
  await expect(logRows(page)).toHaveCount(4)
})

test('a snapshot with no chart in sight: he is told it is the whole screen, once he can see it, and Undo takes it out of the log and off the trade', async () => {
  const { app, page } = await start()
  await setNow(app, FRIDAY_MORNING)
  const [id] = await seedJournal(app, [wordsEntry('still open, no result')])
  await openTrades(page)
  await app.evaluate(({ screen }, png) => {
    const { testHooks } = (globalThis as unknown as { __tnTest: Handle }).__tnTest
    testHooks.desktopSources = [
      { id: 'window:7:0', name: 'Inbox - Mail', png },
      { id: 'screen:1:0', name: 'Entire screen', display_id: String(screen.getPrimaryDisplay().id), png }
    ]
  }, makePng(1920, 1080, [90, 90, 160]).toString('base64'))
  const shots = async (): Promise<number> => (await storedLog(app)).find((entry) => entry.id === id)!.data.shots.length
  const inLog = async (): Promise<number> => JSON.stringify((await storedNotes(app)).find((note) => note.title?.startsWith('Session log'))?.content ?? '').split('"type":"noteImage"').length - 1
  const told = page.locator('.toast').filter({ hasText: 'No TradingView window in sight, so the whole screen went into today’s log' })

  // On a trade's page: in the log and on the trade, and off both again.
  await logRows(page).filter({ hasText: 'still open' }).click()
  await press(app, 'snapshot')
  await expect(told).toContainText('today’s log and this entry')
  await expect.poll(shots).toBe(1)
  await expect.poll(inLog).toBe(1)
  await told.getByRole('button', { name: 'Undo' }).click()
  await expect.poll(shots).toBe(0)
  await expect.poll(inLog).toBe(0)

  // The log open in front of him, words in it: only the picture goes.
  await page.keyboard.press('Control+1')
  await page.locator('[data-note-id]', { hasText: 'Session log' }).click()
  await editorBody(page).click()
  await page.keyboard.type('waiting for the sweep')
  await press(app, 'snapshot')
  await expect(editorBody(page).locator('.image-node')).toHaveCount(1)
  await told.getByRole('button', { name: 'Undo' }).click()
  await expect(editorBody(page).locator('.image-node')).toHaveCount(0)
  await expect(editorBody(page)).toContainText('waiting for the sweep')
  await expect.poll(inLog).toBe(0)

  // Taken while the notes are hidden: he hears of it when he shows them, not to an empty room.
  await app.evaluate(() => (globalThis as unknown as { __tnTest: { windows: { hide: () => void } } }).__tnTest.windows.hide())
  await press(app, 'snapshot')
  await expect.poll(inLog).toBe(1)
  await expect(told).toHaveCount(0)
  await app.evaluate(() => (globalThis as unknown as { __tnTest: { windows: { show: (focus: boolean) => void } } }).__tnTest.windows.show(true))
  await expect(told).toBeVisible()
  await told.getByRole('button', { name: 'Undo' }).click()
  await expect.poll(inLog).toBe(0)
})

test('a picture pasted on the day page lands on that day (before the open while it has no trades, else the day’s chart); with no day or trade showing it is not hidden anywhere', async () => {
  const { app, page } = await start()
  await setNow(app, FRIDAY_MORNING)
  await seedJournal(app, [scoredTrade('a winner the day before', 200, 20_000, { day: '2026-11-26', loggedAt: FRIDAY_MORNING - 86_400_000 })])
  await openTrades(page)
  // Today, nothing yet: the keyboard is in the box; a pasted chart is a morning chart.
  await page.keyboard.press('Control+n')
  await expect(dayBox(page)).toBeFocused()
  await copyImageToClipboard(app, makePng(320, 200, [40, 160, 150]))
  await page.keyboard.press('Control+v')
  await expect.poll(async () => (await storedDays(app)).flatMap((record) => record.data.shots.map((shot) => shot.role))).toEqual(['morning'])
  await expect(page.getByTestId('day-morning-shot')).toHaveCount(1)
  expect(await storedDraft(app)).toBeNull()

  // The day before, which has a trade: the day's chart.
  await page.getByTestId('day-previous').click()
  await expect(page.getByTestId('day-card')).toHaveCount(1)
  await dayBox(page).focus()
  await page.keyboard.press('Control+v')
  await expect.poll(async () => (await storedDays(app)).flatMap((record) => record.data.shots.map((shot) => shot.role))).toEqual(['morning', 'chart'])
  expect(await storedDraft(app)).toBeNull()
  await page.keyboard.press('Escape')

  // The list: no day and no trade in view. Nothing is put out of sight; one line says where pictures go.
  await expect(logRows(page)).toHaveCount(1)
  await viewTab(page, 'log').focus()
  await page.keyboard.press('Control+v')
  await expect(page.locator('.toast').filter({ hasText: 'Pictures go on a day or a trade' })).toBeVisible()
  await page.waitForTimeout(300)
  expect(await storedDraft(app)).toBeNull()
  expect((await storedLog(app))[0]!.data.shots).toEqual([])
})

// ---------------------------------------------------------------- budgets

const round = (n: number, digits = 1): number => Number(n.toFixed(digits))

/** Timer and frame requests made by the page, and the work the renderer did, over `ms` at rest (as tests/e2e/performance.spec.ts measures it). */
async function idleActivity(page: Page, ms = 5000) {
  await page.evaluate(() => {
    const w = window as unknown as Record<string, unknown> & { __idle?: { counts: Record<string, number>; stacks: string[]; restore: () => void } }
    const counts: Record<string, number> = { setInterval: 0, setTimeout: 0, requestAnimationFrame: 0 }
    const stacks: string[] = []
    const originals: Record<string, unknown> = {}
    for (const name of Object.keys(counts)) {
      const original = w[name] as (...args: unknown[]) => unknown
      originals[name] = original
      w[name] = (...args: unknown[]) => {
        counts[name]!++
        if (stacks.length < 8) stacks.push(`${name}: ${(new Error().stack ?? '').split('\n').slice(2, 5).join(' | ')}`)
        return original.apply(window, args)
      }
    }
    w.__idle = { counts, stacks, restore: () => Object.assign(w, originals) }
  })
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Performance.enable')
  const read = async (): Promise<Record<string, number>> => Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]))
  const before = await read()
  await page.waitForTimeout(ms)
  const after = await read()
  await cdp.detach()
  const result = await page.evaluate(() => {
    const idle = (window as unknown as { __idle: { counts: Record<string, number>; stacks: string[]; restore: () => void } }).__idle
    idle.restore()
    const running = document.getAnimations().filter((a) => a.playState === 'running')
    return {
      setInterval: idle.counts.setInterval ?? 0,
      setTimeout: idle.counts.setTimeout ?? 0,
      requestAnimationFrame: idle.counts.requestAnimationFrame ?? 0,
      stacks: idle.stacks,
      runningAnimations: running.length,
      animationTargets: running.slice(0, 5).map((a) => ((a.effect as KeyframeEffect | null)?.target as Element | null)?.className ?? '?')
    }
  })
  const delta = (name: string): number => (after[name] ?? 0) - (before[name] ?? 0)
  return { ...result, scriptMs: round(delta('ScriptDuration') * 1000) }
}

async function idleCpu(app: ElectronApplication, seconds = 6): Promise<number> {
  const metrics = (): Promise<number> => app.evaluate(({ app: electronApp }) => electronApp.getAppMetrics().reduce((sum, m) => sum + m.cpu.percentCPUUsage, 0))
  await metrics()
  let total = 0
  const samples = 3
  for (let i = 0; i < samples; i++) {
    await new Promise((resolve) => setTimeout(resolve, (seconds * 1000) / samples))
    total += (await metrics()) / samples
  }
  return round(total, 2)
}

async function mainTimers(app: ElectronApplication, ms = 5000): Promise<Record<string, number>> {
  return app.evaluate(async (_electron, wait) => {
    const g = globalThis as unknown as Record<string, (...args: unknown[]) => unknown>
    const counts: Record<string, number> = { setInterval: 0, setTimeout: 0 }
    const originals: Record<string, (...args: unknown[]) => unknown> = {}
    for (const name of Object.keys(counts)) {
      originals[name] = g[name]!
      g[name] = (...args: unknown[]) => {
        counts[name]!++
        return originals[name]!(...args)
      }
    }
    await new Promise((resolve) => originals.setTimeout!(resolve, wait))
    Object.assign(g, originals)
    return counts
  }, ms)
}

test('idle with the Trades tab open: no polling, no endless animation, negligible CPU (the day page, the list, a trade page, and back on Notes)', async () => {
  test.setTimeout(180_000)
  const { app, page } = await start()
  await setNow(app, FRIDAY_MORNING)
  await seedJournal(
    app,
    Array.from({ length: 40 }, (_, index) => scoredTrade(`seeded trade ${index + 1}`, index % 3 === 0 ? -100 : 150, index % 3 === 0 ? -10_000 : 15_000, { loggedAt: FRIDAY_MORNING + index * 60_000 }))
  )
  await openTrades(page)
  await expect(logRows(page)).toHaveCount(40)

  // The same thresholds as the notes' idle test: no setInterval at all, at most 2 one-off timers
  // and 2 frame requests in 5 s, no running animation, under 100 ms of script; all processes
  // together under 5 % of one core.
  const check = async (label: string): Promise<void> => {
    const cpu = await idleCpu(app)
    const activity = await idleActivity(page)
    const main = await mainTimers(app)
    console.log(`[perf] trades.idle.${label}: ${JSON.stringify({ cpu, activity, main })}`)
    expect(cpu, `${label}: total CPU %`).toBeLessThan(5)
    expect(activity.setInterval, `${label}: setInterval calls`).toBe(0)
    expect(activity.setTimeout, `${label}: setTimeout calls ${activity.stacks.join(' ;; ')}`).toBeLessThanOrEqual(2)
    expect(activity.requestAnimationFrame, `${label}: requestAnimationFrame calls ${activity.stacks.join(' ;; ')}`).toBeLessThanOrEqual(2)
    expect(activity.runningAnimations, `${label}: running animations on ${activity.animationTargets.join(', ')}`).toBe(0)
    expect(activity.scriptMs, `${label}: renderer script time in 5 s`).toBeLessThan(100)
    expect(main.setInterval, `${label}: main-process setInterval`).toBe(0)
    expect(main.setTimeout, `${label}: main-process setTimeout`).toBeLessThanOrEqual(3)
  }

  // Words half typed in the day's box, kept; then nothing more happens on the day page.
  await page.keyboard.press('Control+n')
  await expect(dayBox(page)).toBeFocused()
  await page.keyboard.type('still thinking about this one')
  await expect(page.getByTestId('day-card')).toHaveCount(40)
  await page.waitForTimeout(4000) // start-up work, the idle-time fetch of the word list and the page's opening have finished
  await check('dayPage')

  // The list, with the words left in the day's box.
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('day-page')).toHaveCount(0)
  await expect(logRows(page)).toHaveCount(40)
  await page.waitForTimeout(1500)
  await check('log')

  await logRows(page).first().click()
  await expect(page.getByTestId('entry-page')).toBeVisible()
  await page.waitForTimeout(1500) // the page's opening transition has finished
  await check('entryPage')
  await page.keyboard.press('Escape')

  // Back on Notes with Trades mounted underneath: it does nothing there.
  await page.keyboard.press('Control+1')
  await expect(board(page)).toBeVisible()
  await page.waitForTimeout(1500)
  await check('notesOverTrades')
})

test('one cursor family in Trades: no system cursor anywhere, in the list, on the day page, on a trade page and with a menu open', async () => {
  const { app, page } = await start()
  await setNow(app, FRIDAY_MORNING)
  await seedJournal(app, [scoredTrade('a winner', 200, 20_000), wordsEntry('words only', { loggedAt: FRIDAY_MORNING + 60_000 })], {
    accounts: [
      { id: 'acct-eval-1', name: 'Eval 1', firm: 'Apex', kind: 'evaluation', sizeCents: 5_000_000, color: 'blue', archived: false },
      { id: 'acct-pa-1', name: 'PA 1', firm: 'Apex', kind: 'funded', sizeCents: null, color: 'violet', archived: false }
    ]
  })
  await openTrades(page)
  await expect(logRows(page)).toHaveCount(2)

  const family = async (name: string): Promise<string> =>
    page.evaluate((n) => {
      const probe = document.createElement('div')
      probe.style.cursor = `var(--cursor-${n})`
      document.body.append(probe)
      const value = getComputedStyle(probe).cursor
      probe.remove()
      return value
    }, name)
  const cursorOf = (testId: string): Promise<string> => page.getByTestId(testId).first().evaluate((element) => getComputedStyle(element).cursor)
  /** Elements showing the system's version of a cursor the family draws. */
  const strays = (): Promise<string[]> =>
    page.evaluate(() =>
      Array.from(document.querySelectorAll<HTMLElement>('body *'))
        .filter((element) => ['auto', 'default', 'pointer', 'text', 'grab', 'grabbing'].includes(getComputedStyle(element).cursor))
        .map((element) => `${element.tagName.toLowerCase()}.${String(element.className)}`)
    )

  expect(await strays()).toEqual([])
  // The hand on tabs, lens buttons and rows; the I-beam in the box; the arrow on the strip itself.
  const [pointer, text, arrow] = [await family('pointer'), await family('text'), await family('arrow')]
  expect(await cursorOf('tab-trades')).toBe(pointer)
  expect(await cursorOf('trades-tab-calendar')).toBe(pointer)
  expect(await cursorOf('lens-accounts')).toBe(pointer)
  expect(await cursorOf('log-row')).toBe(pointer)
  expect(await cursorOf('trades-strip')).toBe(arrow)
  // The day page: the I-beam in its box, the hand on its cards.
  await page.keyboard.press('Control+n')
  await expect(page.getByTestId('day-page')).toBeVisible()
  expect(await strays()).toEqual([])
  expect(await cursorOf('day-box')).toBe(text)
  expect(await cursorOf('day-card-open')).toBe(pointer)
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('day-page')).toHaveCount(0)

  // With the Accounts menu, the account picker and the custom range open.
  await page.getByTestId('lens-accounts').click()
  await expect(page.getByRole('menu', { name: 'Accounts' }).first()).toBeVisible()
  expect(await strays()).toEqual([])
  await page.getByRole('menuitemcheckbox', { name: 'Choose accounts…' }).click()
  await expect(page.getByRole('listbox', { name: 'Accounts' })).toBeVisible()
  expect(await strays()).toEqual([])
  await page.keyboard.press('Escape')
  await page.getByTestId('lens-period').click()
  await page.getByRole('menuitemcheckbox', { name: 'Custom range…' }).click()
  await expect(page.getByTestId('range-from')).toBeVisible()
  expect(await strays()).toEqual([])
  await page.keyboard.press('Escape')

  // On a page, in the other views, and with Journal setup open.
  await logRows(page).first().click()
  await expect(page.getByTestId('entry-page')).toBeVisible()
  expect(await strays()).toEqual([])
  expect(await cursorOf('entry-words')).toBe(text)
  await page.keyboard.press('Escape')
  for (const view of ['calendar', 'stats', 'study'] as const) {
    await page.getByTestId(`trades-tab-${view}`).click()
    await expect(page.getByTestId(view)).toBeVisible()
    expect(await strays(), view).toEqual([])
  }
  await page.getByTestId('trades-more').click()
  await page.getByRole('menuitem', { name: 'Journal setup' }).click()
  await expect(page.getByTestId('journal-setup')).toBeVisible()
  expect(await strays()).toEqual([])
})

test('at the narrowest window (420 px) nothing in Trades scrolls sideways and the title bar keeps an empty centre', async () => {
  const { app, page } = await start()
  await setNow(app, FRIDAY_MORNING)
  const config = await storedConfig(app)
  await seedJournal(
    app,
    [
      scoredTrade('a very long line of words that goes on and on well past the width of a narrow window without a single break in it at all', 200, null, { legs: [legOf('acct-long', 1_234_567)] }),
      wordsEntry('unbrokenwordunbrokenwordunbrokenwordunbrokenwordunbrokenwordunbrokenwordunbrokenwordunbrokenwordunbrokenword', { loggedAt: FRIDAY_MORNING + 60_000 })
    ],
    {
      accounts: [{ id: 'acct-long', name: 'An account with quite a long name indeed', firm: 'A firm with a long name too', kind: 'evaluation', sizeCents: null, color: 'blue', archived: false }],
      ui: {
        ...config.ui,
        lens: {
          scope: { type: 'accounts', accountIds: ['acct-long'] },
          period: { type: 'range', from: '2026-01-05', to: '2026-12-18' },
          unit: 'money',
          filters: [
            { dim: 'outcome', values: ['win', 'loss', 'breakeven', 'none'], not: false },
            { dim: 'kind', values: ['trade', 'run'], not: false },
            { dim: 'pictures', values: ['no'], not: false }
          ]
        }
      }
    }
  )
  await setWindowSize(app, page, 420, 760)
  await openTrades(page)
  await expect(page.getByTestId('filter-chip')).toHaveCount(3)
  await expect(logRows(page)).toHaveCount(1)
  expect(await noSidewaysScroll(page)).toEqual([])

  // The title bar: tabs, then an empty strip the window is dragged by, then the controls. Nothing overlaps.
  const bar = await page.evaluate(() => {
    const box = (selector: string): { left: number; right: number } => {
      const rect = document.querySelector(selector)!.getBoundingClientRect()
      return { left: Math.round(rect.left), right: Math.round(rect.right) }
    }
    const drag = document.querySelector<HTMLElement>('.titlebar-drag')!
    return {
      tabs: box('.titlebar-tabs'),
      drag: box('.titlebar-drag'),
      controls: box('.titlebar-controls'),
      dragRegion: getComputedStyle(drag).getPropertyValue('-webkit-app-region') || (getComputedStyle(drag) as unknown as Record<string, string>).webkitAppRegion,
      tabsRegion: (getComputedStyle(document.querySelector('.titlebar-tabs')!) as unknown as Record<string, string>).webkitAppRegion,
      dragChildren: drag.childElementCount,
      lastTabRight: Math.round(document.querySelector('.titlebar-tabs button:last-child')!.getBoundingClientRect().right),
      width: window.innerWidth
    }
  })
  expect(bar.tabs.left).toBeGreaterThanOrEqual(0)
  // Four tabs (Notes, Trades, News, Q), each wholly inside the strip: none lies under the drag region.
  expect(bar.tabs.right - bar.tabs.left).toBeGreaterThanOrEqual(150)
  expect(bar.tabs.right - bar.tabs.left).toBeLessThanOrEqual(200)
  expect(bar.lastTabRight).toBeLessThanOrEqual(bar.tabs.right)
  expect(bar.drag.left).toBeGreaterThanOrEqual(bar.tabs.right)
  expect(bar.controls.left).toBeGreaterThanOrEqual(bar.drag.right)
  expect(bar.controls.right).toBeLessThanOrEqual(bar.width)
  // The centre of the bar is inside the drag strip, which holds nothing, with room to grab it.
  expect(bar.drag.right - bar.drag.left).toBeGreaterThanOrEqual(60)
  expect(bar.drag.left).toBeLessThan(bar.width / 2)
  expect(bar.drag.right).toBeGreaterThan(bar.width / 2)
  expect(bar.dragChildren).toBe(0)
  expect(bar.dragRegion).toBe('drag')
  expect(bar.tabsRegion).toBe('no-drag')

  // A page, every view, a menu and Journal setup at this width.
  await logRows(page).first().click()
  await expect(page.getByTestId('entry-page')).toBeVisible()
  expect(await noSidewaysScroll(page)).toEqual([])
  await page.keyboard.press('Escape')
  for (const view of ['calendar', 'stats', 'study', 'log'] as const) {
    await page.getByTestId(`trades-tab-${view}`).click()
    await expect(page.getByTestId(view)).toBeVisible()
    expect(await noSidewaysScroll(page), view).toEqual([])
  }
  await page.getByTestId('lens-accounts').click()
  const menu = page.getByRole('menu', { name: 'Accounts' }).first()
  await expect(menu).toBeVisible()
  const menuBox = (await menu.boundingBox())!
  expect(menuBox.x).toBeGreaterThanOrEqual(0)
  expect(menuBox.x + menuBox.width).toBeLessThanOrEqual(420)
  await page.keyboard.press('Escape')
  await page.getByTestId('trades-more').click()
  await page.getByRole('menuitem', { name: 'Journal setup' }).click()
  const sheet = page.getByTestId('journal-setup')
  await expect(sheet).toBeVisible()
  // Under 600 px the sheet takes the full width.
  expect(Math.round((await sheet.boundingBox())!.width)).toBe(420)
  // (Once the sheet has slid in.)
  await expect.poll(() => noSidewaysScroll(page)).toEqual([])
})

test('the three themes: gain and loss colour the money and the W / L mark, and Trades sits on the ground colour', async () => {
  const { app, page } = await start()
  await setNow(app, FRIDAY_MORNING)
  const [winId, lossId, noneId] = await seedJournal(app, [scoredTrade('a winner', 200, 20_000), scoredTrade('a loser', -100, -10_000, { loggedAt: FRIDAY_MORNING + 60_000 }), wordsEntry('no result', { loggedAt: FRIDAY_MORNING + 120_000 })])
  await openTrades(page)
  await expect(logRows(page)).toHaveCount(3)
  const rowOf = (id: string) => page.locator(`[data-testid="log-row"][data-id="${id}"]`)

  const setTheme = async (label: 'Charcoal' | 'Midnight' | 'Paper'): Promise<void> => {
    await page.keyboard.press('Control+,')
    await page.getByRole('radiogroup', { name: 'Theme' }).getByRole('radio', { name: label }).click()
    await page.keyboard.press('Escape')
    await expect(page.locator('.sheet')).toHaveCount(0)
    await expect(page.locator('html')).toHaveAttribute('data-theme', label.toLowerCase())
  }
  const rgb = (hex: string): string => `rgb(${parseInt(hex.slice(1, 3), 16)}, ${parseInt(hex.slice(3, 5), 16)}, ${parseInt(hex.slice(5, 7), 16)})`
  // DAY.md 2.4: money and the mark are coloured (the text colours that pass AA on the ground); the rest stays in ink.
  const expected = {
    Charcoal: { gain: '#8fd9d0', loss: '#f9b3a7', ground: '#1b1c1e', ink: '#ebe5d9', flat: '#969188' },
    Midnight: { gain: '#8fd9d0', loss: '#f9b3a7', ground: '#111213', ink: '#ebe5d9', flat: '#969188' },
    Paper: { gain: '#125850', loss: '#8a2416', ground: '#e6e3db', ink: '#25272b', flat: '#77746c' }
  } as const

  for (const theme of ['Charcoal', 'Midnight', 'Paper'] as const) {
    await setTheme(theme)
    const seen = await page.evaluate(([win, loss]) => {
      const style = (selector: string): CSSStyleDeclaration => getComputedStyle(document.querySelector(selector)!)
      const probe = document.createElement('div')
      document.body.append(probe)
      const wash = (name: string): string => {
        probe.style.background = `var(${name})`
        return getComputedStyle(probe).backgroundColor
      }
      const inRow = (id: string, selector: string): CSSStyleDeclaration => getComputedStyle(document.querySelector(`[data-testid="log-row"][data-id="${id}"] ${selector}`)!)
      const out = {
        winMark: inRow(win!, '.result-mark').color,
        lossMark: inRow(loss!, '.result-mark').color,
        winMoney: inRow(win!, '.money-figure').color,
        lossMoney: inRow(loss!, '.money-figure').color,
        moneyNumeric: inRow(win!, '.money').fontVariantNumeric,
        ground: style('[data-testid="trades"]').backgroundColor,
        selectedTab: style('[data-testid="tab-trades"]').color,
        washes: ['--gain-wash-1', '--gain-wash-2', '--gain-wash-3', '--loss-wash-1', '--loss-wash-2', '--loss-wash-3', '--flat-wash-1', '--flat-wash-2', '--flat-wash-3'].map(wash),
        flat: (() => {
          probe.style.color = 'var(--flat)'
          return getComputedStyle(probe).color
        })()
      }
      probe.remove()
      return out
    }, [winId, lossId])
    const want = expected[theme]
    expect(seen.winMark, `${theme} win mark`).toBe(rgb(want.gain))
    expect(seen.lossMark, `${theme} loss mark`).toBe(rgb(want.loss))
    expect(seen.winMoney, `${theme} win money`).toBe(rgb(want.gain))
    expect(seen.lossMoney, `${theme} loss money`).toBe(rgb(want.loss))
    expect(seen.flat, `${theme} flat`).toBe(rgb(want.flat))
    expect(seen.moneyNumeric).toContain('tabular-nums')
    expect(seen.ground, `${theme} ground`).toBe(rgb(want.ground))
    expect(seen.selectedTab, `${theme} selected tab`).toBe(rgb(want.ink))
    // Nine washes, each a see-through tint, each different from the next step.
    expect(new Set(seen.washes).size, `${theme} washes ${seen.washes.join(' ')}`).toBe(9)
    for (const value of seen.washes) expect(value).toMatch(/^(rgba\(|color\(srgb )/)
    // The mark says the same without colour: W and L, and nothing on a trade with no result.
    await expect(rowOf(winId!).locator('.result-mark')).toHaveText('W')
    await expect(rowOf(lossId!).locator('.result-mark')).toHaveText('L')
    await expect(rowOf(noneId!).locator('.result-mark')).toHaveCount(0)
  }
})

test('the log-trade hotkey opens the quick box over whatever is showing, the list and a trade page included, and gives the keyboard back', async () => {
  const { app, page } = await start()
  await setNow(app, FRIDAY_MORNING)
  const record = (): Promise<string | null> => app.evaluate(() => (globalThis as unknown as { __tnTest: Handle }).__tnTest.hotkeys.record.lastHandBack)

  // From hidden notes, before the journal was ever opened: the window shows with the box, ready to type.
  await app.evaluate(() => (globalThis as unknown as { __tnTest: Handle }).__tnTest.windows.hide())
  await expect.poll(() => shown(app)).toBe(false)
  expect(await press(app, 'logTrade')).toBe(true)
  await expect(page.getByTestId('trade-capture')).toBeVisible()
  await expect(boxInput(page, 'overlay')).toBeFocused()
  expect(await shown(app)).toBe(true)
  // Notes stays the tab in front: the box is a panel over it.
  expect(await tab(page)).toBe('notes')
  await page.keyboard.type('short nq from the 15m ob, stopped')
  // The first Enter saves, empties the box and answers in one line; Enter again, on the empty box, is Done.
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('trade-capture').getByTestId('box-status')).toHaveText(SAID)
  await expect(boxInput(page, 'overlay')).toBeFocused()
  await expect(boxInput(page, 'overlay')).toHaveValue('')
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('trade-capture')).toHaveCount(0)
  await expect.poll(() => shown(app)).toBe(false)
  expect(await record()).toBe('hide')
  await expect.poll(async () => (await storedLog(app)).map((entry) => entry.data.rawText)).toEqual(['short nq from the 15m ob, stopped'])
  expect((await storedLog(app))[0]!.data).toMatchObject({ draft: false, day: FRIDAY })

  // Esc keeps the words: they are the draft, and the box holds them the next time.
  await press(app, 'logTrade')
  await expect(boxInput(page, 'overlay')).toBeFocused()
  await page.keyboard.type('half a thought')
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('trade-capture')).toHaveCount(0)
  await expect.poll(() => shown(app)).toBe(false)
  await expect.poll(async () => (await storedDraft(app))?.data.rawText).toBe('half a thought')
  await press(app, 'logTrade')
  await expect(boxInput(page, 'overlay')).toBeFocused()
  await expect(boxInput(page, 'overlay')).toHaveValue('half a thought')
  await page.keyboard.press('Escape')
  await expect.poll(() => shown(app)).toBe(false)

  // With Trades in front and nothing on top: the same panel over the list (the list holds no box), with the same draft.
  await app.evaluate(() => (globalThis as unknown as { __tnTest: Handle }).__tnTest.windows.show(true))
  await openTrades(page)
  await expect(logRows(page)).toHaveCount(1)
  await viewTab(page, 'log').focus()
  await press(app, 'logTrade')
  await expect(page.getByTestId('trade-capture')).toBeVisible()
  await expect(boxInput(page, 'overlay')).toBeFocused()
  await expect(boxInput(page, 'overlay')).toHaveValue('half a thought')
  expect(await tab(page)).toBe('trades')
  await page.keyboard.press('Control+End')
  await page.keyboard.type(', finished')
  await page.keyboard.press('Enter')
  await expect(logRows(page)).toHaveCount(2)
  await expect.poll(async () => (await storedLog(app)).map((entry) => entry.data.rawText).sort()).toEqual(['half a thought, finished', 'short nq from the 15m ob, stopped'])
  // Enter on the empty box is "done": the window had the keyboard before the press, so it keeps it, on the list as it was.
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('trade-capture')).toHaveCount(0)
  expect(await record()).toBe('none')
  expect(await shown(app)).toBe(true)
  await expect(viewTab(page, 'log')).toBeFocused()

  // With a page on top the panel opens over it, and the page is still there afterwards.
  await logRows(page).first().click()
  await expect(page.getByTestId('entry-page')).toBeVisible()
  await press(app, 'logTrade')
  await expect(boxInput(page, 'overlay')).toBeFocused()
  // The panel keeps the keyboard to itself: the tab keys do nothing while it is open.
  await page.keyboard.press('Control+1')
  expect(await tab(page)).toBe('trades')
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('trade-capture')).toHaveCount(0)
  await expect(page.getByTestId('entry-page')).toBeVisible()
})

test('a Trades page, Journal setup or the box left open behind Notes holds nothing back on the board: Ctrl+N and Esc are the board’s', async () => {
  const { app, page } = await start()
  await setNow(app, FRIDAY_MORNING)
  await seedJournal(app, [wordsEntry('long mes 6104, out 6120')])
  await openTrades(page)
  const newNoteAndBack = async (): Promise<void> => {
    await page.keyboard.press('Control+1')
    await expect(board(page)).toBeVisible()
    await page.keyboard.press('Control+n')
    await expect(focusView(page)).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(board(page)).toBeVisible()
    // Esc on the board touches nothing in the hidden tab.
    await page.keyboard.press('Escape')
    await page.keyboard.press('Control+2')
  }
  // The caret in the day page's box.
  await page.keyboard.press('Control+n')
  await expect(dayBox(page)).toBeFocused()
  await page.keyboard.insertText('half a thought')
  await newNoteAndBack()
  await expect(page.getByTestId('day-page')).toBeVisible()
  await expect(dayBox(page)).toHaveValue('half a thought')
  expect(await storedDays(app)).toEqual([])
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('day-page')).toHaveCount(0)
  // A trade page.
  await logRows(page).first().click()
  await expect(page.getByTestId('entry-page')).toBeVisible()
  await newNoteAndBack()
  await expect(page.getByTestId('entry-page')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('entry-page')).toHaveCount(0)
  // Journal setup.
  await page.getByTestId('trades-more').click()
  await page.getByRole('menuitem', { name: /Journal setup/ }).click()
  await expect(page.getByTestId('journal-setup')).toBeVisible()
  await newNoteAndBack()
  await expect(page.getByTestId('journal-setup')).toBeVisible()
})

test('a draft write that fails keeps the newest words: the next flush (quitting) writes them', async () => {
  const first = await start()
  await setNow(first.app, FRIDAY_MORNING)
  await openTrades(first.page)
  // The quick box's draft is a stored entry: its writes can fail.
  await press(first.app, 'logTrade')
  await expect(boxInput(first.page, 'overlay')).toBeFocused()
  await first.page.keyboard.type('long mes at 6104')
  await expect.poll(async () => (await storedDraft(first.app))?.data.rawText).toBe('long mes at 6104')
  await setFailSaves(first.app, true)
  await first.page.keyboard.type(' stop 96')
  await expect(first.page.locator('.toast').filter({ hasText: 'What you typed could not be saved yet' })).toBeVisible()
  // He closes the panel and opens it again: it shows what he typed, not the older stored words.
  await first.page.keyboard.press('Escape')
  await expect(first.page.getByTestId('trade-capture')).toHaveCount(0)
  await press(first.app, 'logTrade')
  await expect(boxInput(first.page, 'overlay')).toHaveValue('long mes at 6104 stop 96')
  // The disk is back; he quits at once.
  await setFailSaves(first.app, false)
  const dataDir = first.dataDir
  await stop(first)
  const second = await start({ dataDir })
  expect((await storedDraft(second.app))?.data.rawText).toBe('long mes at 6104 stop 96')
})

test('the hotkey over a half-typed day box: the quick box is its own, the day’s words stay where they were; the panel over a page saves its words once', async () => {
  const { app, page } = await start()
  await setNow(app, FRIDAY_MORNING)
  await seedJournal(app, [wordsEntry('short nq, stopped')])
  await openTrades(page)
  // The caret is in the day's box (he was writing the day, then went to the chart): the panel opens
  // over the page with its own words, and never takes the day's.
  await page.keyboard.press('Control+n')
  await expect(dayBox(page)).toBeFocused()
  await page.keyboard.type('bias long, waiting')
  await press(app, 'logTrade')
  await expect(boxInput(page, 'overlay')).toBeFocused()
  await expect(boxInput(page, 'overlay')).toHaveValue('')
  await page.keyboard.type('long mes at 6104')
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('trade-capture')).toHaveCount(0)
  // The keyboard is back where it was, in the day's box, with the day's words untouched.
  await expect(dayBox(page)).toBeFocused()
  await expect(dayBox(page)).toHaveValue('bias long, waiting')
  await expect.poll(async () => (await storedDraft(app))?.data.rawText).toBe('long mes at 6104')
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('day-page')).toHaveCount(0)

  // With a trade page on top the panel opens, holding the same words; saved there at once, they are one entry.
  await logRows(page).first().click()
  await expect(page.getByTestId('entry-page')).toBeVisible()
  await press(app, 'logTrade')
  await expect(boxInput(page, 'overlay')).toHaveValue('long mes at 6104')
  await page.keyboard.type(' stop 96')
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('trade-capture').getByTestId('box-status')).toHaveText(SAID)
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('trade-capture')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('entry-page')).toHaveCount(0)
  // The panel no longer holds words that are an entry now: typing there starts a new one.
  await press(app, 'logTrade')
  await expect(boxInput(page, 'overlay')).toHaveValue('')
  await page.keyboard.press('Escape')
  await expect.poll(async () => (await storedEntries(app)).map((entry) => [entry.data.draft, entry.data.rawText])).toEqual([
    [false, 'short nq, stopped'],
    [false, 'long mes at 6104 stop 96']
  ])
  // The day's words are still the day's, unplaced.
  await page.keyboard.press('Control+n')
  await expect(dayBox(page)).toHaveValue('bias long, waiting')
  expect(await storedDays(app)).toEqual([])
})

test('Ctrl+Z and Ctrl+N work on every page: one step per press, and Ctrl+N goes to today’s box', async () => {
  const { app, page } = await start()
  await setNow(app, FRIDAY_MORNING)
  await seedJournal(app, [wordsEntry('first trade'), wordsEntry('second trade'), wordsEntry('third trade')])
  await openTrades(page)
  await expect(logRows(page)).toHaveCount(3)
  await logRows(page).first().click()
  await page.getByTestId('entry-trash').click()
  await expect.poll(async () => (await storedLog(app)).length).toBe(2)
  await logRows(page).first().click()
  await page.getByTestId('entry-trash').click()
  await expect.poll(async () => (await storedLog(app)).length).toBe(1)
  // On an entry page, with the keyboard on nothing in particular: one press, one step back.
  await logRows(page).first().click()
  await expect(page.getByTestId('entry-page')).toBeVisible()
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
  await page.keyboard.press('Control+z')
  await expect.poll(async () => (await storedLog(app)).length).toBe(2)
  await page.waitForTimeout(300)
  expect((await storedLog(app)).length).toBe(2)
  // Ctrl+N: the trade page goes and today's day page opens with the caret in its box, even on a day whose trades have words.
  await page.keyboard.press('Control+n')
  await expect(page.getByTestId('entry-page')).toHaveCount(0)
  await expect(page.getByTestId('day-page')).toBeVisible()
  await expect(dayBox(page)).toBeFocused()
  // On the day page, with the keyboard elsewhere: one press, one step back; the page stays.
  await dayBox(page).blur()
  await page.keyboard.press('Control+z')
  await expect.poll(async () => (await storedLog(app)).length).toBe(3)
  await expect(page.getByTestId('day-page')).toBeVisible()
  // Ctrl+N on today's page, with the keyboard elsewhere: the caret goes back into its box.
  await page.getByTestId('day-card-open').first().focus()
  await page.keyboard.press('Control+n')
  await expect(dayBox(page)).toBeFocused()
  // From the list's day heading to the day page, and Ctrl+Z there.
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('day-page')).toHaveCount(0)
  await logRows(page).first().click()
  await page.getByTestId('entry-trash').click()
  await expect.poll(async () => (await storedLog(app)).length).toBe(2)
  await page.getByTestId('log-day-page').first().click()
  await expect(page.getByTestId('day-page')).toBeVisible()
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
  await page.keyboard.press('Control+z')
  await expect.poll(async () => (await storedLog(app)).length).toBe(3)
  await page.waitForTimeout(300)
  expect((await storedLog(app)).length).toBe(3)
  await expect(page.getByTestId('day-page')).toBeVisible()
})

test('a chart snapshot taken while the quick box answers for what it saved goes onto that entry, not into a new draft', async () => {
  const { app, page } = await start()
  await setNow(app, FRIDAY_MORNING)
  await openTrades(page)
  await app.evaluate((_electron, png) => {
    ;(globalThis as unknown as { __tnTest: Handle }).__tnTest.testHooks.desktopSources = [{ id: 'window:42:0', name: 'ES1! 6,123.25 ▲ +0.35% Unnamed - Google Chrome', png }]
  }, makePng(800, 450, [40, 160, 150]).toString('base64'))
  const saved = page.getByTestId('trade-capture').getByTestId('box-open-day')
  // The panel over the list, after Enter: its line answers for the entry just saved.
  await press(app, 'logTrade')
  await expect(boxInput(page, 'overlay')).toBeFocused()
  await page.keyboard.type('long mes at 6104 stop 96')
  await page.keyboard.press('Enter')
  await expect(saved).toBeVisible()
  await press(app, 'snapshot')
  await expect.poll(async () => (await storedLog(app))[0]?.data.shots.length).toBe(1)
  expect(await storedDraft(app)).toBeNull()
  // Enter on the empty box closes the panel.
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('trade-capture')).toHaveCount(0)
  // The panel over Notes, after Enter.
  await page.keyboard.press('Control+1')
  await press(app, 'logTrade')
  await expect(boxInput(page, 'overlay')).toBeFocused()
  await page.keyboard.type('short nq from the 15m ob')
  await page.keyboard.press('Enter')
  await expect(saved).toBeVisible()
  await press(app, 'snapshot')
  await expect.poll(async () => (await storedLog(app)).find((entry) => entry.data.rawText.startsWith('short nq'))?.data.shots.length).toBe(1)
  await page.waitForTimeout(300)
  expect(await storedDraft(app)).toBeNull()
})

/** Hold the journal's next new entry in the main process until `release` is called: Enter stays "being saved". */
async function holdNextEntry(app: ElectronApplication): Promise<() => Promise<void>> {
  await app.evaluate(() => {
    const test = globalThis as unknown as { __tnTest: { library: { createEntry: (input: unknown) => unknown } }; __tnRelease?: () => void }
    const library = test.__tnTest.library
    const original = library.createEntry.bind(library)
    library.createEntry = (input: unknown) =>
      new Promise((resolve) => {
        test.__tnRelease = () => {
          library.createEntry = original
          resolve(original(input))
        }
      })
  })
  await expect.poll(() => app.evaluate(() => typeof (globalThis as unknown as { __tnRelease?: unknown }).__tnRelease)).toBe('undefined')
  return async () => {
    await expect.poll(() => app.evaluate(() => typeof (globalThis as unknown as { __tnRelease?: unknown }).__tnRelease)).toBe('function')
    await app.evaluate(() => {
      const test = globalThis as unknown as { __tnRelease?: () => void }
      test.__tnRelease!()
      delete test.__tnRelease
    })
  }
}

test('a snapshot or the log-trade hotkey while an Enter in the quick box is still being saved: the picture goes onto that entry, and the line folds for a new one', async () => {
  const { app, page } = await start()
  await setNow(app, FRIDAY_MORNING)
  await openTrades(page)
  await app.evaluate((_electron, png) => {
    ;(globalThis as unknown as { __tnTest: Handle }).__tnTest.testHooks.desktopSources = [{ id: 'window:42:0', name: 'ES1! 6,123.25 ▲ +0.35% Unnamed - Google Chrome', png }]
  }, makePng(800, 450, [40, 160, 150]).toString('base64'))

  const panel = page.getByTestId('trade-capture')
  // The snapshot comes while the words are still being saved: it waits, and goes onto the entry they became.
  let release = await holdNextEntry(app)
  await press(app, 'logTrade')
  await expect(boxInput(page, 'overlay')).toBeFocused()
  await page.keyboard.type('long mes at 6104 stop 96')
  await page.keyboard.press('Enter')
  await expect(panel.getByTestId('box-status')).toHaveText('Saving…')
  await press(app, 'snapshot')
  await page.waitForTimeout(300)
  await release()
  await expect(panel.getByTestId('box-open-day')).toBeVisible()
  await expect.poll(async () => (await storedLog(app)).find((entry) => entry.data.rawText.startsWith('long mes'))?.data.shots.length).toBe(1)
  await page.waitForTimeout(300)
  expect(await storedDraft(app)).toBeNull()

  // The hotkey comes while the next words are still being saved: once they are, the line folds
  // and the next words are a new entry, never more words for the one before.
  release = await holdNextEntry(app)
  await page.keyboard.type('short nq from the 15m ob')
  await page.keyboard.press('Enter')
  await expect(panel.getByTestId('box-status')).toHaveText('Saving…')
  await press(app, 'logTrade')
  await page.waitForTimeout(200)
  await release()
  await expect.poll(async () => (await storedLog(app)).some((entry) => entry.data.rawText === 'short nq from the 15m ob')).toBe(true)
  await expect(panel.getByTestId('box-open-day')).toHaveCount(0)
  await expect(boxInput(page, 'overlay')).toBeFocused()
  await expect(boxInput(page, 'overlay')).toHaveValue('')
  await page.keyboard.type('a second trade')
  await page.keyboard.press('Enter')
  await expect.poll(async () => (await storedLog(app)).map((entry) => entry.data.rawText).sort()).toEqual(['a second trade', 'long mes at 6104 stop 96', 'short nq from the 15m ob'])
  expect(await storedDraft(app)).toBeNull()
})

// ================================================================ the day rebuild (0.3.0): the shell's part

/** How far a zone's clock is ahead of UTC at a moment, in minutes: worked out here, apart from the app's own arithmetic. */
function offsetMinutes(ms: number, zone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(new Date(ms))
  const get = (type: string): number => Number(parts.find((part) => part.type === type)!.value)
  return (Date.UTC(get('year'), get('month') - 1, get('day'), get('hour') % 24, get('minute')) - Math.floor(ms / 60_000) * 60_000) / 60_000
}
/** The minutes of the day and the calendar date a moment has on a zone's clock. */
function wallClock(ms: number, zone: string): { minutes: number; date: string } {
  const at = new Date(ms + offsetMinutes(ms, zone) * 60_000)
  return { minutes: at.getUTCHours() * 60 + at.getUTCMinutes(), date: at.toISOString().slice(0, 10) }
}
const appNow = (app: ElectronApplication): Promise<number> => app.evaluate(() => (globalThis as unknown as { __tnTest: Handle }).__tnTest.now())
const computerClock = (page: Page): Promise<string> => page.evaluate(() => new Intl.DateTimeFormat().resolvedOptions().timeZone)
const windowOf = (config: JournalConfig, id: string): [number, number] => {
  const found = config.windows.find((item) => item.id === id)!
  return [found.startMin, found.endMin]
}
const wrap = (minutes: number): number => ((minutes % 1440) + 1440) % 1440

test('the Trades tab opens on the calendar: Calendar | Trades | Stats | Study, and a new journal runs on this computer’s clock with its sessions at their New York hours', async () => {
  const first = await start()
  await setNow(first.app, FRIDAY_MORNING)
  const { page } = first
  // As he gets it: nothing seeded, nothing chosen, the app left to start the journal itself.
  await tabTrades(page).click()
  await expect(trades(page)).toHaveAttribute('data-loaded', 'true')
  await expect(page.getByTestId('trades-strip').getByRole('tab')).toHaveText(['Calendar', 'Trades', 'Stats', 'Study'])
  await expect(viewTab(page, 'calendar')).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByTestId('calendar')).toBeVisible()
  await expect(page.getByTestId('log')).toHaveCount(0)

  const computer = await computerClock(page)
  const config = await storedConfig(first.app)
  expect(config.profile.timeZone).toBe(computer)
  expect(config.profile.clockChecked).toBe(true)
  expect(config.ui.view).toBe('calendar')
  // NY AM is 7:00 to 12:00 in New York, the NY AM killzone 8:30 to 11:00: the same stretches on this clock.
  const now = await appNow(first.app)
  const delta = offsetMinutes(now, computer) - offsetMinutes(now, 'America/New_York')
  expect(windowOf(config, 'ny-am')).toEqual([wrap(420 + delta), wrap(720 + delta)])
  expect(windowOf(config, 'kz-ny-am')).toEqual([wrap(510 + delta), wrap(660 + delta)])
  expect(windowOf(config, 'asia')).toEqual([wrap(1080 + delta), wrap(120 + delta)])

  // → along the strip: the list of trades, called Trades. The choice is remembered.
  await viewTab(page, 'calendar').focus()
  await page.keyboard.press('ArrowRight')
  await expect(page.getByTestId('log')).toBeVisible()
  await expect(viewTab(page, 'log')).toBeFocused()
  await expect(viewTab(page, 'log')).toHaveText('Trades')
  await expect.poll(async () => (await storedConfig(first.app)).ui.view).toBe('log')
  const dataDir = first.dataDir
  await stop(first)

  const second = await start({ dataDir })
  await tabTrades(second.page).click()
  await expect(trades(second.page)).toHaveAttribute('data-loaded', 'true')
  await expect(viewTab(second.page, 'log')).toHaveAttribute('aria-selected', 'true')
  expect((await storedConfig(second.app)).profile.timeZone).toBe(computer)
})

test('a journal of before 0.3.0, last left on the list, opens on the calendar once and keeps its clock; the helpers land where they say', async () => {
  const first = await start()
  await setNow(first.app, FRIDAY_MORNING)
  const base = await storedConfig(first.app)
  await seedJournal(first.app, [scoredTrade('a trade of before', 200, 20_000)], { ui: { ...base.ui, view: 'log' } })
  await tabTrades(first.page).click()
  await expect(trades(first.page)).toHaveAttribute('data-loaded', 'true')
  await expect(viewTab(first.page, 'calendar')).toHaveAttribute('aria-selected', 'true')
  const stored = await storedConfig(first.app)
  expect(stored.profile.timeZone).toBe('America/New_York')
  expect('clockChecked' in stored.profile).toBe(false)
  expect(stored.windows).toEqual(base.windows)
  // The list, by its tab: from now on that is where it opens.
  await viewTab(first.page, 'log').click()
  await expect(logRows(first.page)).toHaveCount(1)
  await expect.poll(async () => (await storedConfig(first.app)).ui.view).toBe('log')
  const dataDir = first.dataDir
  await stop(first)

  const second = await start({ dataDir })
  await openCalendar(second.page)
  await expect(second.page.getByTestId('calendar')).toBeVisible()
  await openTrades(second.page)
  // Not the first time this window opened the tab: what shows is left alone.
  await expect(second.page.getByTestId('calendar')).toBeVisible()
  await stop(second)

  const third = await start({ dataDir })
  await openTrades(third.page)
  await expect(logRows(third.page)).toHaveCount(1)
})

/** Answer the native Save or Open dialog with a path (as backup.spec.ts does). */
async function answerDialogs(app: ElectronApplication, filePath: string): Promise<void> {
  await app.evaluate(({ dialog }, target) => {
    dialog.showSaveDialog = (async () => ({ canceled: false, filePath: target })) as unknown as typeof dialog.showSaveDialog
    dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [target] })) as unknown as typeof dialog.showOpenDialog
  }, filePath)
}

test('a day’s own record goes through every door an entry does (made on first use, undo, pictures, a batch, Trash, a failed write), survives a restart and a backup, and is never in the Trades count', async () => {
  test.setTimeout(180_000)
  const first = await start()
  await setNow(first.app, FRIDAY_MORNING)
  const [winner] = await seedJournal(first.app, [scoredTrade('friday winner', 200, 48_000), scoredTrade('friday loser', -100, -15_000, { loggedAt: FRIDAY_MORNING + 60_000 })])
  const { app, page } = first
  /** What the list says it holds: the record is never counted as a trade. */
  const summary = async (p: Page): Promise<void> => {
    await expect(p.getByTestId('log-summary-money')).toHaveText('+$330')
    await expect(p.getByTestId('log-summary-text')).toHaveText('2 trades · 1 W 1 L')
  }
  await openTrades(page)
  await summary(page)
  await openPieces(page)

  // Nothing is made for nothing: a change that leaves the day empty stores no record.
  expect(await page.evaluate((day) => (window as unknown as JournalWindow).__tnJournal.updateDay(day, (data) => ({ ...data, rawText: '   ' })), FRIDAY)).toBe(true)
  expect(await storedDays(app)).toEqual([])

  // First use makes the record, saved like any entry.
  expect(await page.evaluate((day) => (window as unknown as JournalWindow).__tnJournal.updateDay(day, (data) => ({ ...data, rawText: 'slept badly, traded anyway' }), { undoLabel: 'Write about the day' }), FRIDAY)).toBe(true)
  let days = await storedDays(app)
  expect(days.map((record) => [record.data.kind, record.data.day, record.data.rawText, record.data.draft])).toEqual([['day', FRIDAY, 'slept badly, traded anyway', false]])
  const recordId = days[0]!.id
  expect(await page.evaluate((day) => (window as unknown as JournalWindow).__tnJournal.dayRecordOf(day)?.id, FRIDAY)).toBe(recordId)
  // A recipe cannot turn it into a trade or move it to another day.
  await page.evaluate((id) => (window as unknown as JournalWindow).__tnJournal.updateEntry(id, (data) => ({ ...data, kind: 'trade', day: '2026-11-26', dayNotes: { morning: 'bias short', writeUps: [] } })), recordId)
  days = await storedDays(app)
  expect(days.map((record) => [record.data.kind, record.data.day, record.data.dayNotes?.morning])).toEqual([['day', FRIDAY, 'bias short']])

  // Ctrl+Z's step: the words go, the record stays (empty, it shows nowhere).
  await page.evaluate(() => (window as unknown as JournalWindow).__tnJournal.updateDay('2026-11-27', (data) => ({ ...data, rawText: `${data.rawText}\n\nshould have stopped after the first` }), { undoLabel: 'Write about the day' }))
  expect((await storedDays(app))[0]!.data.rawText).toBe('slept badly, traded anyway\n\nshould have stopped after the first')
  await page.evaluate(() => (window as unknown as JournalWindow).__tnJournal.undoJournal())
  await expect.poll(async () => (await storedDays(app))[0]!.data.rawText).toBe('slept badly, traded anyway')

  // Pictures onto the day: before the open, and the day's chart. One undo step each.
  const png = makePng(40, 30, [40, 120, 200]).toString('base64')
  const added = await page.evaluate(
    async ([day, base64]) => {
      const journal = (window as unknown as JournalWindow).__tnJournal
      const file = (name: string): File => new File([Uint8Array.from(atob(base64!), (char) => char.charCodeAt(0))], name, { type: 'image/png' })
      return [await journal.addDayPictures(day!, [file('plan.png')], 'morning'), await journal.addDayPictures(day!, [file('chart.png')], 'chart')]
    },
    [FRIDAY, png]
  )
  expect(added).toEqual([1, 1])
  await expect.poll(async () => (await storedDays(app))[0]!.data.shots.map((shot) => shot.role)).toEqual(['morning', 'chart'])
  await page.evaluate(() => (window as unknown as JournalWindow).__tnJournal.undoJournal())
  await expect.poll(async () => (await storedDays(app))[0]!.data.shots.map((shot) => shot.role)).toEqual(['morning'])

  // One batch: words onto a trade, a write-up onto the day, a trade made from words. One Undo takes all of it back.
  const batch = await page.evaluate(
    async ([day, tradeId]) => {
      const journal = (window as unknown as JournalWindow).__tnJournal
      const made = { ...journal.getTrades().entries[tradeId!]!.data, rawText: 'a trade from his words', imported: null, legs: [], r: null, outcome: null, loggedAt: journal.getTrades().entries[tradeId!]!.data.loggedAt + 120_000 }
      return journal.applyBatch(
        {
          create: [made],
          update: [{ id: tradeId!, recipe: (data) => ({ ...data, rawText: `${data.rawText}\n\nfirst trade, sold the highs` }) }],
          days: [{ day: day!, recipe: (data) => ({ ...data, dayNotes: { morning: data.dayNotes?.morning ?? '', writeUps: [...(data.dayNotes?.writeUps ?? []), { id: 'write-up-1', at: 1, text: 'first trade, sold the highs. then nothing.' }] } }) }]
        },
        'Place the write-up'
      )
    },
    [FRIDAY, winner!]
  )
  expect(batch.ok).toBe(true)
  expect(batch.made).toHaveLength(1)
  expect((await storedDays(app))[0]!.data.dayNotes?.writeUps.map((item) => item.text)).toEqual(['first trade, sold the highs. then nothing.'])
  expect((await storedLog(app)).map((entry) => entry.data.rawText).sort()).toEqual(['a trade from his words', 'friday loser', 'friday winner\n\nfirst trade, sold the highs'])
  expect(await page.evaluate(() => (window as unknown as JournalWindow).__tnJournal.getTrades().undo.at(-1))).toMatchObject({ kind: 'batch', label: 'Place the write-up' })
  await page.evaluate(() => (window as unknown as JournalWindow).__tnJournal.undoJournal())
  await expect.poll(async () => (await storedDays(app))[0]!.data.dayNotes?.writeUps).toEqual([])
  await expect.poll(async () => (await storedLog(app)).map((entry) => entry.data.rawText).sort()).toEqual(['friday loser', 'friday winner'])

  // A write that fails: the record goes back to what is stored, and the entry is marked as failed until one works.
  await setFailSaves(app, true)
  expect(await page.evaluate(() => (window as unknown as JournalWindow).__tnJournal.updateDay('2026-11-27', (data) => ({ ...data, rawText: 'this will not be written' })))).toBe(false)
  expect(await page.evaluate((id) => [id in (window as unknown as JournalWindow).__tnJournal.getTrades().failed, (window as unknown as JournalWindow).__tnJournal.dayRecordOf('2026-11-27')?.data.rawText], recordId)).toEqual([true, 'slept badly, traded anyway'])
  await setFailSaves(app, false)
  expect(await page.evaluate(() => (window as unknown as JournalWindow).__tnJournal.updateDay('2026-11-27', (data) => ({ ...data, rawText: 'slept badly, traded anyway.' })))).toBe(true)
  expect(await page.evaluate((id) => id in (window as unknown as JournalWindow).__tnJournal.getTrades().failed, recordId)).toBe(false)

  // Trash and back, by the journal's undo.
  expect(await page.evaluate((id) => (window as unknown as JournalWindow).__tnJournal.trashEntry(id), recordId)).toBe(true)
  expect(await storedDays(app)).toEqual([])
  // (Trash also holds the trade the batch made and its Undo took back.)
  expect((await storedTrash(app)).map((item) => item.label)).toEqual(['Fri Nov 27 · slept badly, traded anyway.', 'Fri Nov 27 · a trade from his words'])
  expect(await page.evaluate(() => (window as unknown as JournalWindow).__tnJournal.dayRecordOf('2026-11-27'))).toBeNull()
  await page.evaluate(() => (window as unknown as JournalWindow).__tnJournal.undoJournal())
  await expect.poll(async () => (await storedDays(app)).map((record) => record.id)).toEqual([recordId])
  expect(await page.evaluate(() => (window as unknown as JournalWindow).__tnJournal.dayRecordOf('2026-11-27')?.data.rawText)).toBe('slept badly, traded anyway.')

  // Through all of it the list of trades held two entries, and the day's trades are those two in time order.
  expect(await page.evaluate(() => (window as unknown as JournalWindow).__tnJournal.dayTradesOf('2026-11-27').map((entry) => entry.data.rawText))).toEqual(['friday winner', 'friday loser'])
  expect(await page.evaluate((id) => (window as unknown as JournalWindow).__tnJournal.tradeNumberOf(id), winner!)).toBe(1)
  expect(await page.evaluate((id) => (window as unknown as JournalWindow).__tnJournal.tradeNumberOf(id), recordId)).toBeNull()
  await closePieces(page)
  await expect(logRows(page)).toHaveCount(2)
  await summary(page)

  // A restart: the record comes back, apart from the entries.
  const dataDir = first.dataDir
  const before = (await storedDays(app))[0]!.data
  await stop(first)
  const second = await start({ dataDir })
  await setNow(second.app, FRIDAY_MORNING)
  await openTrades(second.page)
  await summary(second.page)
  await openPieces(second.page)
  expect(await second.page.evaluate(() => (window as unknown as JournalWindow).__tnJournal.dayRecordOf('2026-11-27')?.data)).toEqual(before)
  expect(await second.page.evaluate(() => Object.values((window as unknown as JournalWindow).__tnJournal.getTrades().entries).some((entry) => entry.data.kind === 'day'))).toBe(false)
  await closePieces(second.page)

  // A backup: exported here, restored into an empty journal.
  const file = join(second.dataDir, 'days.tnbackup')
  await answerDialogs(second.app, file)
  await tabNotes(second.page).click()
  await second.page.getByTestId('gear').click()
  await second.page.getByRole('menuitem', { name: /Backup and import/ }).click()
  await second.page.getByTestId('export-backup').click()
  await expect(second.page.getByTestId('backup').locator('.setting-success')).toBeVisible()
  const bytes = readFileSync(file)
  await stop(second)

  const third = await start()
  await setNow(third.app, FRIDAY_MORNING)
  const copy = join(third.dataDir, 'days.tnbackup')
  writeFileSync(copy, bytes)
  await answerDialogs(third.app, copy)
  await third.page.getByTestId('gear').click()
  await third.page.getByRole('menuitem', { name: /Backup and import/ }).click()
  await third.page.getByTestId('choose-backup').click()
  await expect(third.page.getByTestId('import-preview')).toBeVisible()
  await third.page.getByTestId('run-import').click()
  await expect(third.page.getByTestId('import-result')).toBeVisible({ timeout: RESTORE_WAIT })
  expect((await storedDays(third.app)).map((record) => record.data)).toEqual([before])
  await third.page.keyboard.press('Escape')
  await openTrades(third.page)
  await summary(third.page)
})

test('two records for one day (a backup brought a second): the oldest is the day’s, and its next change takes in the other’s words, which then goes to Trash', async () => {
  const { app, page } = await start()
  await setNow(app, FRIDAY_MORNING)
  await seedJournal(app, [dayRecord(FRIDAY, { rawText: 'written here first' }), scoredTrade('the one trade', 100, 10_000)])
  await setNow(app, FRIDAY_MORNING + 60_000)
  await seedJournal(app, [dayRecord(FRIDAY, { rawText: 'from the other computer', dayNotes: { morning: 'bias short', writeUps: [] } })])
  const [older, newer] = await storedDays(app)
  await openTrades(page)
  await expect(logRows(page)).toHaveCount(1)
  await openPieces(page)
  expect(await page.evaluate(() => {
    const state = (window as unknown as JournalWindow).__tnJournal.getTrades()
    return [state.days['2026-11-27']?.id, (state.dayExtras['2026-11-27'] ?? []).map((record) => record.id)]
  })).toEqual([older!.id, [newer!.id]])

  expect(await page.evaluate(() => (window as unknown as JournalWindow).__tnJournal.updateDay('2026-11-27', (data) => ({ ...data, rawText: `${data.rawText}\n\nand one more thought` }), { undoLabel: 'Write about the day' }))).toBe(true)
  await expect.poll(async () => (await storedDays(app)).map((record) => record.id)).toEqual([older!.id])
  const merged = (await storedDays(app))[0]!.data
  expect(merged.rawText).toBe('written here first\n\nfrom the other computer\n\nand one more thought')
  expect(merged.dayNotes?.morning).toBe('bias short')
  expect((await storedTrash(app)).map((item) => item.id)).toEqual([newer!.id])
  // Undo takes back his change, not the joining: nothing of the other record is lost from the day.
  await page.evaluate(() => (window as unknown as JournalWindow).__tnJournal.undoJournal())
  await expect.poll(async () => (await storedDays(app))[0]!.data.rawText).toBe('written here first\n\nfrom the other computer')
  expect(await page.evaluate(() => Object.keys((window as unknown as JournalWindow).__tnJournal.getTrades().dayExtras))).toEqual([])
})

test('a star and a name on a trade: stored, one undo step each, and never on a day’s record', async () => {
  const { app, page } = await start()
  await setNow(app, FRIDAY_MORNING)
  const [tradeId, dayId] = await seedJournal(app, [scoredTrade('the short off the highs', 200, 20_000), dayRecord(FRIDAY, { rawText: 'a day' })])
  await openTrades(page)
  await openPieces(page)
  const actions = {
    toggleStar: (id: string): Promise<boolean> => page.evaluate((target) => (window as unknown as JournalWindow).__tnJournal.toggleStar(target), id),
    setLabel: (id: string, text: string): Promise<boolean> => page.evaluate(([target, label]) => (window as unknown as JournalWindow).__tnJournal.setLabel(target!, label!), [id, text]),
    undo: (): Promise<void> => page.evaluate(() => (window as unknown as JournalWindow).__tnJournal.undoJournal()),
    steps: (): Promise<string[]> => page.evaluate(() => (window as unknown as JournalWindow).__tnJournal.getTrades().undo.map((step) => step.label))
  }
  const storedTrade = async (): Promise<EntryData> => (await storedLog(app))[0]!.data

  expect(await actions.toggleStar(tradeId!)).toBe(true)
  const starredAt = (await storedTrade()).starredAt
  expect(starredAt).toBe(await appNowRounded(app, starredAt))
  expect((await actions.steps()).at(-1)).toBe('Star')
  expect(await actions.toggleStar(tradeId!)).toBe(true)
  expect((await storedTrade()).starredAt ?? null).toBeNull()
  expect((await actions.steps()).at(-1)).toBe('Remove the star')
  await actions.undo()
  await expect.poll(async () => (await storedTrade()).starredAt).toBe(starredAt)

  expect(await actions.setLabel(tradeId!, '  the 9:38\n short  ')).toBe(true)
  expect((await storedTrade()).label).toBe('the 9:38 short')
  expect(await actions.setLabel(tradeId!, 'x'.repeat(120))).toBe(true)
  expect((await storedTrade()).label).toHaveLength(80)
  // Typed on: still one step, back to no name.
  expect((await actions.steps()).filter((label) => label === 'Name the trade')).toHaveLength(1)
  await actions.undo()
  await expect.poll(async () => 'label' in (await storedTrade())).toBe(false)
  expect((await storedTrade()).starredAt).toBe(starredAt)

  // A day's record is not a trade: no star, no name.
  expect(await actions.toggleStar(dayId!)).toBe(false)
  expect(await actions.setLabel(dayId!, 'a name')).toBe(false)
  const day = (await storedDays(app))[0]!.data
  expect(['starredAt' in day, 'label' in day]).toEqual([false, false])
})

/** A star's moment is the app's clock when it was pressed: within a few seconds of now. */
async function appNowRounded(app: ElectronApplication, starredAt: number | null | undefined): Promise<number | null> {
  const now = await appNow(app)
  return typeof starredAt === 'number' && Math.abs(now - starredAt) < 30_000 ? starredAt : null
}

test('the journal’s clock: asked once when it is not the computer’s; switching moves the windows and reads imported times again, in one step with one Undo; typed times stay', async () => {
  const { app, page } = await start()
  await setNow(app, FRIDAY_MORNING)
  const computer = await computerClock(page)
  // A clock that is surely not this computer's, 13 or 14 hours ahead of UTC.
  const journalZone = computer === 'Pacific/Kiritimati' ? 'Pacific/Tongatapu' : 'Pacific/Kiritimati'
  const tIn = Date.UTC(2026, 10, 27, 14, 38, 20)
  const tOut = Date.UTC(2026, 10, 27, 14, 39, 12)
  const onJournal = { in: wallClock(tIn, journalZone), out: wallClock(tOut, journalZone) }
  const base = await storedConfig(app)
  const [importedId, typedId] = await seedJournal(
    app,
    [
      blankImported({ day: onJournal.in.date, entryMin: onJournal.in.minutes, exitMin: onJournal.out.minutes, imported: { source: 'tradesyncer', at: FRIDAY_MORNING, contract: 'MESZ6', trades: [{ account: 'Eval 1', key: 'Eval 1|MES|short|1' }], tIn, tOut } }),
      // One he typed: no file behind it, so its times are his and stay as typed.
      scoredTrade('typed at 9:38', 100, 10_000, { entryMin: 578, exitMin: 590, imported: null })
    ],
    { profile: { ...base.profile, timeZone: journalZone, tradingWindow: { startMin: 570, endMin: 660 } } }
  )
  await openTrades(page)
  await openPieces(page)
  const J = (): Promise<{ question: { journal: string; computer: string } | null }> => page.evaluate(() => ({ question: (window as unknown as JournalWindow).__tnJournal.clockQuestion() }))
  expect((await J()).question).toEqual({ journal: journalZone, computer })

  expect(await page.evaluate((zone) => (window as unknown as JournalWindow).__tnJournal.switchClock(zone), computer)).toBe(true)
  const now = await appNow(app)
  const delta = offsetMinutes(now, computer) - offsetMinutes(now, journalZone)
  const after = await storedConfig(app)
  expect(after.profile.timeZone).toBe(computer)
  expect(after.profile.clockChecked).toBe(true)
  expect(after.windows.map((item) => [item.id, item.startMin, item.endMin])).toEqual(base.windows.map((item) => [item.id, wrap(item.startMin + delta), wrap(item.endMin + delta)]))
  // His own time window was typed: it stays as typed.
  expect(after.profile.tradingWindow).toEqual({ startMin: 570, endMin: 660 })
  const byId = async (id: string): Promise<EntryData> => (await storedLog(app)).find((entry) => entry.id === id)!.data
  const onComputer = { in: wallClock(tIn, computer), out: wallClock(tOut, computer) }
  expect([(await byId(importedId!)).entryMin, (await byId(importedId!)).exitMin]).toEqual([onComputer.in.minutes, onComputer.out.minutes])
  expect([(await byId(typedId!)).entryMin, (await byId(typedId!)).exitMin]).toEqual([578, 590])
  expect((await J()).question).toBeNull()
  expect(await page.evaluate(() => (window as unknown as JournalWindow).__tnJournal.getTrades().undo.at(-1))).toMatchObject({ kind: 'batch', label: 'Change the clock' })

  // One Undo: the clock, the windows and the imported times, all as they were; the question is back.
  await page.evaluate(() => (window as unknown as JournalWindow).__tnJournal.undoJournal())
  await expect.poll(async () => (await storedConfig(app)).profile.timeZone).toBe(journalZone)
  const back = await storedConfig(app)
  expect('clockChecked' in back.profile).toBe(false)
  expect(back.windows).toEqual(base.windows)
  await expect.poll(async () => [(await byId(importedId!)).entryMin, (await byId(importedId!)).exitMin, (await byId(importedId!)).day]).toEqual([onJournal.in.minutes, onJournal.out.minutes, onJournal.in.date])
  expect((await J()).question).toEqual({ journal: journalZone, computer })

  // "Keep it": nothing moves, and it is not asked again, after a restart either.
  expect(await page.evaluate(() => (window as unknown as JournalWindow).__tnJournal.dismissClockQuestion())).toBe(true)
  expect((await J()).question).toBeNull()
  const kept = await storedConfig(app)
  expect([kept.profile.timeZone, kept.profile.clockChecked, kept.windows]).toEqual([journalZone, true, base.windows])
})

/** An entry a platform's file supplied (made up): its times are the file's moments on the journal's clock. */
function blankImported(patch: Partial<EntryData>): EntryData {
  return { ...scoredTrade('', null, null), instrument: 'MES', direction: 'short', loggedAt: FRIDAY_MORNING, ...patch }
}

test('the shared pieces in the three themes: money coloured by its sign from the tokens, the W / L mark, the side, the star, his words with marks; nothing sideways at 420 px', async () => {
  const { app, page } = await start()
  await setNow(app, FRIDAY_MORNING)
  const errors = await collectConsoleErrors(page)
  await openTrades(page)
  await openPieces(page)
  const pieces = page.getByTestId('pieces')

  // What each piece says.
  await expect(page.getByTestId('money-xl-gain')).toHaveText('+$4,210')
  await expect(page.getByTestId('money-xl-loss')).toHaveText('−$1,250.50')
  await expect(page.getByTestId('money-xl-zero')).toHaveText('$0')
  await expect(page.getByTestId('money-lg-fees')).toHaveText('−$125.50 before fees')
  await expect(pieces.getByRole('img', { name: 'Win' }).first()).toHaveText('W')
  await expect(pieces.getByRole('img', { name: 'Loss' }).first()).toHaveText('L')
  await expect(page.getByTestId('mark-flat')).toHaveText('BE')
  await expect(page.getByTestId('mark-missed')).toHaveText('missed')
  await expect(page.getByTestId('mark-unknown')).toHaveCount(0)
  // An unknown result is never a zero: nothing is drawn. A figure that is not a result is in ink.
  await expect(page.getByTestId('money-unknown')).toHaveCount(0)
  await expect(page.getByTestId('money-plain')).toHaveAttribute('data-tone', 'flat')
  await expect(page.getByTestId('money-xl-gain')).toHaveAttribute('data-tone', 'gain')
  await expect(page.getByTestId('money-xl-loss')).toHaveAttribute('data-tone', 'loss')
  await expect(page.getByTestId('money-xl-zero')).toHaveAttribute('data-tone', 'flat')
  // A star that is only shown, and words that are only shown: nothing to press.
  await expect(pieces.getByRole('img', { name: 'Starred' })).toHaveCount(1)
  await expect(page.getByTestId('card-gain').locator('.marked')).toHaveText(/silver bullet window/)
  await expect(page.getByTestId('card-gain').locator('.marked button')).toHaveCount(0)
  await expect(pieces.getByRole('img', { name: 'Short' }).first()).toBeVisible()

  // The star is a toggle, by the mouse and by the keyboard.
  const star = page.getByTestId('star')
  await expect(star).toHaveAttribute('aria-pressed', 'false')
  await expect(star).toHaveAccessibleName('Star this trade')
  await star.click()
  await expect(star).toHaveAttribute('aria-pressed', 'true')
  await expect(star).toHaveAccessibleName('Starred')
  await star.focus()
  await page.keyboard.press('Space')
  await expect(star).toHaveAttribute('aria-pressed', 'false')

  // His words are exactly his words; a mark that names something is a button.
  const words = 'second trade i sold 3 at 6214.25 off the 5m fvg after the sweep of the overnight high, silver bullet window. felt nervous and moved my stop too early because the first one ran without me.'
  await expect(page.getByTestId('marked')).toHaveText(words)
  await page.getByTestId('marked').getByRole('button', { name: '5m fvg' }).click()
  await expect(page.getByTestId('marked-pressed')).toHaveText('confluence:fvg')
  await page.getByTestId('marked').getByRole('button', { name: 'silver bullet' }).focus()
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('marked-pressed')).toHaveText('setup:silver-bullet')
  // The clause that says why names nothing: it is marked, and stays words.
  await expect(page.getByTestId('marked').locator('[data-mark="why"]')).toHaveText('because the first one ran without me')
  await expect(page.getByTestId('marked').getByRole('button', { name: /because/ })).toHaveCount(0)

  const setTheme = async (label: 'Charcoal' | 'Midnight' | 'Paper'): Promise<void> => {
    await page.keyboard.press('Control+,')
    await page.getByRole('radiogroup', { name: 'Theme' }).getByRole('radio', { name: label }).click()
    await page.keyboard.press('Escape')
    await expect(page.locator('.sheet')).toHaveCount(0)
    await expect(page.locator('html')).toHaveAttribute('data-theme', label.toLowerCase())
  }
  const rgb = (hex: string): string => `rgb(${parseInt(hex.slice(1, 3), 16)}, ${parseInt(hex.slice(3, 5), 16)}, ${parseInt(hex.slice(5, 7), 16)})`
  const expected = {
    Charcoal: { gain: '#8fd9d0', loss: '#f9b3a7', ink: '#ebe5d9', edgeGain: '#6ec4bc', edgeLoss: '#f0897a' },
    Midnight: { gain: '#8fd9d0', loss: '#f9b3a7', ink: '#ebe5d9', edgeGain: '#6ec4bc', edgeLoss: '#f0897a' },
    Paper: { gain: '#125850', loss: '#8a2416', ink: '#25272b', edgeGain: '#1f7a73', edgeLoss: '#b93a2a' }
  } as const
  const shots = process.env.TN_SHOTS
  for (const theme of ['Charcoal', 'Midnight', 'Paper'] as const) {
    await setTheme(theme)
    const seen = await page.evaluate(() => {
      const color = (selector: string, property: 'color' | 'boxShadow' | 'backgroundColor' = 'color'): string => getComputedStyle(document.querySelector(selector)!)[property]
      return {
        gain: color('[data-testid="money-xl-gain"] .money-figure'),
        loss: color('[data-testid="money-xl-loss"] .money-figure'),
        zero: color('[data-testid="money-xl-zero"] .money-figure'),
        onGainWash: color('[data-testid="money-on-gain-wash"] .money-figure'),
        win: color('[data-testid="mark-win"]'),
        lost: color('[data-testid="mark-loss"]'),
        winGround: color('[data-testid="mark-win"]', 'backgroundColor'),
        edgeGain: color('[data-testid="card-gain"]', 'boxShadow'),
        edgeLoss: color('[data-testid="card-loss"]', 'boxShadow'),
        arrow: color('.side-arrow'),
        tabular: getComputedStyle(document.querySelector('[data-testid="money-xl-gain"]')!).fontVariantNumeric
      }
    })
    const want = expected[theme]
    expect(seen.gain, theme).toBe(rgb(want.gain))
    expect(seen.loss, theme).toBe(rgb(want.loss))
    expect(seen.zero, theme).toBe(rgb(want.ink))
    expect(seen.onGainWash, theme).toBe(rgb(want.gain))
    expect(seen.win, theme).toBe(rgb(want.gain))
    expect(seen.lost, theme).toBe(rgb(want.loss))
    expect(seen.winGround, theme).not.toBe('rgba(0, 0, 0, 0)')
    expect(seen.edgeGain, theme).toContain(rgb(want.edgeGain))
    expect(seen.edgeLoss, theme).toContain(rgb(want.edgeLoss))
    // The side is not the result: its arrow is neither gain nor loss.
    expect([rgb(want.gain), rgb(want.loss), rgb(want.edgeGain), rgb(want.edgeLoss)]).not.toContain(seen.arrow)
    expect(seen.tabular, theme).toContain('tabular-nums')
    if (shots) await page.screenshot({ path: join(shots, `pieces-${theme.toLowerCase()}-960.png`) })
  }

  // The narrowest window: everything wraps, nothing scrolls sideways.
  await setWindowSize(app, page, 420, 900)
  expect(await noSidewaysScroll(page)).toEqual([])
  for (const theme of shots ? (['Paper', 'Charcoal'] as const) : []) {
    await setTheme(theme)
    await page.screenshot({ path: join(shots!, `pieces-${theme.toLowerCase()}-420.png`) })
  }
  expect(errors).toEqual([])
})
