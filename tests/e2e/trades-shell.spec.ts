/**
 * The Trades tab's shell: the two tabs of the title bar and their keys, the journal's draft and
 * entries surviving a restart, Trash for entries, and the budgets every view inherits (idle at
 * rest, the cursor family, no sideways scroll at the narrowest window, the three themes).
 *
 * The views themselves are still the shell's stand-ins here (a plain box, plain rows); what is
 * asserted is the shell's own behaviour and what ends up stored.
 */
import type { ElectronApplication, Page } from '@playwright/test'
import { expect, test } from './fixtures'
import { board, collectConsoleErrors, copyImageToClipboard, editorBody, focusView, makePng, noteByText, notes, storedNotes, writeNote } from './helpers'
import { launch, removeDataDir, setWindowSize, type Launched, type LaunchOptions } from './launch'
import {
  boxInput,
  FRIDAY,
  FRIDAY_MORNING,
  legOf,
  logRows,
  noSidewaysScroll,
  openTrades,
  scoredTrade,
  seedJournal,
  storedConfig,
  storedDraft,
  storedEntries,
  storedLog,
  storedTrash,
  tabNotes,
  tabTrades,
  trades,
  wordsEntry,
  type JournalHandle
} from './trades-helpers'

interface Handle extends JournalHandle {
  windows: { hide: () => void; show: (focus: boolean) => void; isShown: () => boolean }
  shortcuts: { trigger: (id: string) => boolean }
  hotkeys: { record: { lastHandBack: string | null } }
  testHooks: { failSaves: boolean; desktopSources: Array<{ id: string; name: string; display_id?: string; png: string }> | null }
  setNow: (ms: number) => void
}

const SIZE = { width: 960, height: 900 }
const live: Launched[] = []
const dirs = new Set<string>()

async function start(options: LaunchOptions = {}): Promise<Launched> {
  const ctx = await launch({ size: SIZE, ...options })
  live.push(ctx)
  dirs.add(ctx.dataDir)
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

  // Ctrl+N in Trades: the caret goes into the box; no note is started and none is stored.
  await page.keyboard.press('Control+n')
  await expect(boxInput(page)).toBeFocused()
  await expect(focusView(page)).toHaveCount(0)
  expect(await tab(page)).toBe('trades')
  expect(await storedNotes(app)).toHaveLength(1)
  await page.keyboard.press('Escape')
  await expect(boxInput(page)).not.toBeFocused()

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

  // Going to Trades writes the open note and returns to the board first.
  await page.keyboard.press('Control+2')
  await expect(trades(page)).toBeVisible()
  await expect(focusView(page)).toHaveCount(0)
  await expect.poll(async () => (await storedNotes(app)).map((note) => note.plainText).sort()).toEqual(['A note that stays', 'Second note'])

  // Opening a note brings Notes to the front: Find from the Trades tab.
  await page.keyboard.press('Control+k')
  await page.getByTestId('palette').locator('input').fill('Second')
  await page.keyboard.press('Control+Enter')
  await expect(focusView(page)).toBeVisible()
  expect(await tab(page)).toBe('notes')
  await expect(trades(page)).toBeHidden()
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

test('words typed in the box are kept as a draft through a restart, and Enter stores an entry that survives one', async () => {
  const first = await start()
  await setNow(first.app, FRIDAY_MORNING)
  await openTrades(first.page)
  await expect(emptyLog(first.page)).toContainText('Nothing logged yet')

  await boxInput(first.page).click()
  await first.page.keyboard.type('long mes off the 5m fvg after the sweep')
  // Written without being asked to: a real stored entry, marked as the box's draft, in no list.
  await expect.poll(async () => (await storedDraft(first.app))?.data.rawText).toBe('long mes off the 5m fvg after the sweep')
  expect(await storedLog(first.app)).toEqual([])
  await expect(logRows(first.page)).toHaveCount(0)
  // More words, then quit at once: nothing typed is lost.
  await first.page.keyboard.type(', tp hit')
  const dataDir = first.dataDir
  await stop(first)

  const second = await start({ dataDir })
  await setNow(second.app, FRIDAY_MORNING)
  expect(await tab(second.page)).toBe('notes')
  expect((await storedDraft(second.app))?.data).toMatchObject({ draft: true, rawText: 'long mes off the 5m fvg after the sweep, tp hit', day: FRIDAY })
  await openTrades(second.page)
  await expect(boxInput(second.page)).toHaveValue('long mes off the 5m fvg after the sweep, tp hit')
  await expect(logRows(second.page)).toHaveCount(0)

  // Shift+Enter is a new line; Enter saves: the draft becomes the entry (same id), holding the words as typed.
  const draftId = (await storedDraft(second.app))!.id
  await boxInput(second.page).click()
  await second.page.keyboard.press('Control+End')
  await second.page.keyboard.press('Shift+Enter')
  await second.page.keyboard.type('+2r')
  await second.page.keyboard.press('Enter')
  await expect(logRows(second.page)).toHaveCount(1)
  // The box becomes the receipt, still holding his paragraph; Enter on the same words is Done and empties it.
  await expect(second.page.getByTestId('receipt')).toBeVisible()
  await expect(boxInput(second.page)).toHaveValue('long mes off the 5m fvg after the sweep, tp hit\n+2r')
  await second.page.keyboard.press('Enter')
  await expect(second.page.getByTestId('receipt')).toHaveCount(0)
  await expect(boxInput(second.page)).toHaveValue('')
  await expect.poll(async () => (await storedLog(second.app)).length).toBe(1)
  const [entry] = await storedLog(second.app)
  expect(entry!.id).toBe(draftId)
  expect(entry!.data).toMatchObject({ draft: false, rawText: 'long mes off the 5m fvg after the sweep, tp hit\n+2r', day: FRIDAY, entryMin: null })
  // Logged when Enter was pressed (the app's clock, moved to that Friday morning a moment ago). The In time is never filled silently.
  expect(entry!.data.loggedAt).toBeGreaterThanOrEqual(FRIDAY_MORNING)
  expect(entry!.data.loggedAt).toBeLessThan(FRIDAY_MORNING + 60_000)
  expect(await storedDraft(second.app)).toBeNull()
  // The defaults of a new entry: the active rules. What the words plainly say was read in.
  expect(entry!.data.rules.length).toBeGreaterThan(0)
  expect(entry!.data.rules.map((rule) => rule.text)).toContain('Liquidity swept first')
  expect(entry!.data.reader.applied.length).toBeGreaterThan(0)
  expect(entry!.data.instrument).toBe('MES')

  // A box emptied again leaves no draft behind.
  await boxInput(second.page).click()
  await second.page.keyboard.type('never mind')
  await expect.poll(async () => (await storedDraft(second.app))?.data.rawText).toBe('never mind')
  await second.page.keyboard.press('Control+a')
  await second.page.keyboard.press('Delete')
  await expect.poll(() => storedDraft(second.app)).toBeNull()
  await stop(second)

  const third = await start({ dataDir })
  await openTrades(third.page)
  await expect(logRows(third.page)).toHaveCount(1)
  // The row shows what was read from his words: the market and the R.
  await expect(logRows(third.page).first()).toContainText('MES')
  await expect(logRows(third.page).first()).toContainText('+2R')
  await expect(boxInput(third.page)).toHaveValue('')
  // The row opens the entry's page; Esc goes back to the Log.
  await logRows(third.page).first().click()
  await expect(third.page.getByTestId('entry-page')).toBeVisible()
  await expect(third.page.getByTestId('entry-words')).toHaveText('long mes off the 5m fvg after the sweep, tp hit\n+2r')
  await third.page.keyboard.press('Escape')
  await expect(third.page.getByTestId('entry-page')).toHaveCount(0)
  await expect(third.page.getByTestId('log')).toBeVisible()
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

test('the lens and the view are remembered: $ | R hides dollars, a period narrows the Log, and both survive a restart', async () => {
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
  await expect(page.getByTestId('log-summary')).toHaveText('3 entries · 3 account results · 2W 1L · +2.5R · +$630')
  await expect(logRows(page).filter({ hasText: 'friday loser' })).toContainText('−$150')

  // R: no dollar figure anywhere in the tab.
  await page.getByRole('radiogroup', { name: 'Results in dollars or R' }).getByRole('radio', { name: 'R' }).click()
  await expect(page.getByTestId('log-summary')).toHaveText('3 entries · 3 account results · 2W 1L · +2.5R')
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
  await expect(second.page.getByTestId('log-summary')).toHaveText('2 entries · 2 account results · 1W 1L · +1R')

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
  await page.getByRole('tab', { name: 'Log' }).click()
  await expect(chips).toHaveCount(2)

  await chips.nth(1).getByRole('button', { name: /^Remove filter/ }).click()
  await expect(chips).toHaveCount(1)
  await expect(logRows(page)).toHaveCount(2)
  await page.getByTestId('filter-clear').click()
  await expect(page.getByTestId('filter-row')).toHaveCount(0)
  await expect(logRows(page)).toHaveCount(3)
  await expect.poll(async () => (await storedConfig(app)).ui.lens.filters).toEqual([])
})

test('pictures: a pasted picture goes onto the entry page showing, else into the box’s draft; the app’s own snapshot follows the same rule', async () => {
  const { app, page } = await start()
  await setNow(app, FRIDAY_MORNING)
  const [openId, scoredId] = await seedJournal(app, [wordsEntry('still open, no result'), scoredTrade('closed for a win', 200, 20_000, { loggedAt: FRIDAY_MORNING + 60_000 })])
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

  // With no page showing: into the box's draft, which a picture alone is enough to make.
  expect(await storedDraft(app)).toBeNull()
  await boxInput(page).click()
  await copyImageToClipboard(app, makePng(300, 200, [90, 90, 200]))
  await page.keyboard.press('Control+v')
  await expect.poll(async () => (await storedDraft(app))?.data.shots.length).toBe(1)
  expect((await storedDraft(app))!.data).toMatchObject({ draft: true, rawText: '', shots: [{ role: 'entry', caption: '', width: 300, height: 200 }] })
  // Each picture is one managed image file; the entries only refer to them.
  expect(await images()).toBe(3)

  // The app's own chart snapshot goes to today's session log, and onto the draft too while the box is in use.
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

  // Back on Notes the snapshot goes to the log only.
  await page.keyboard.press('Control+1')
  await press(app, 'snapshot')
  await expect.poll(images).toBe(5)
  await page.waitForTimeout(400)
  expect((await storedDraft(app))!.data.shots).toHaveLength(2)

  // Enter with only pictures in the box still makes an entry: a picture alone is complete.
  await page.keyboard.press('Control+2')
  await boxInput(page).click()
  await page.keyboard.type('two charts')
  await page.keyboard.press('Enter')
  await expect(logRows(page)).toHaveCount(3)
  await expect.poll(async () => (await storedLog(app)).find((entry) => entry.data.rawText === 'two charts')?.data.shots.length).toBe(2)
  expect(await storedDraft(app)).toBeNull()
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

test('idle with the Trades tab open: no polling, no endless animation, negligible CPU (the Log, a page, and back on Notes)', async () => {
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

  // Words in the box, written; then nothing more happens.
  await boxInput(page).click()
  await page.keyboard.type('still thinking about this one')
  await expect.poll(async () => (await storedDraft(app))?.data.rawText).toBe('still thinking about this one')
  await page.waitForTimeout(4000) // start-up work, the idle-time fetch of the box's code and the draft's write have finished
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

test('one cursor family in Trades: no system cursor anywhere, in the Log, on a page and with a menu open', async () => {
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
  expect(await boxInput(page).evaluate((element) => getComputedStyle(element).cursor)).toBe(text)
  expect(await cursorOf('trades-strip')).toBe(arrow)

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
      width: window.innerWidth
    }
  })
  expect(bar.tabs.left).toBeGreaterThanOrEqual(0)
  expect(bar.tabs.right - bar.tabs.left).toBeGreaterThanOrEqual(120)
  expect(bar.tabs.right - bar.tabs.left).toBeLessThanOrEqual(140)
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

test('the three themes: gain and loss colour the mark, figures stay in ink, and Trades sits on the ground colour', async () => {
  const { app, page } = await start()
  await setNow(app, FRIDAY_MORNING)
  await seedJournal(app, [scoredTrade('a winner', 200, 20_000), scoredTrade('a loser', -100, -10_000, { loggedAt: FRIDAY_MORNING + 60_000 }), wordsEntry('no result', { loggedAt: FRIDAY_MORNING + 120_000 })])
  await openTrades(page)
  await expect(logRows(page)).toHaveCount(3)

  const setTheme = async (label: 'Charcoal' | 'Midnight' | 'Paper'): Promise<void> => {
    await page.keyboard.press('Control+,')
    await page.getByRole('radiogroup', { name: 'Theme' }).getByRole('radio', { name: label }).click()
    await page.keyboard.press('Escape')
    await expect(page.locator('.sheet')).toHaveCount(0)
    await expect(page.locator('html')).toHaveAttribute('data-theme', label.toLowerCase())
  }
  const rgb = (hex: string): string => `rgb(${parseInt(hex.slice(1, 3), 16)}, ${parseInt(hex.slice(3, 5), 16)}, ${parseInt(hex.slice(5, 7), 16)})`
  const expected = {
    Charcoal: { gain: '#6ec4bc', loss: '#f0897a', ground: '#1b1c1e', ink: '#ebe5d9', flat: '#969188' },
    Midnight: { gain: '#6ec4bc', loss: '#f0897a', ground: '#111213', ink: '#ebe5d9', flat: '#969188' },
    Paper: { gain: '#1f7a73', loss: '#b93a2a', ground: '#e6e3db', ink: '#25272b', flat: '#77746c' }
  } as const

  for (const theme of ['Charcoal', 'Midnight', 'Paper'] as const) {
    await setTheme(theme)
    const seen = await page.evaluate(() => {
      const style = (selector: string): CSSStyleDeclaration => getComputedStyle(document.querySelector(selector)!)
      const probe = document.createElement('div')
      document.body.append(probe)
      const wash = (name: string): string => {
        probe.style.background = `var(${name})`
        return getComputedStyle(probe).backgroundColor
      }
      const out = {
        up: style('.mark.is-up').color,
        down: style('.mark.is-down').color,
        none: style('.mark.is-none').color,
        figure: style('[data-testid="log-row"] .num').color,
        figureWeight: style('[data-testid="log-row"] .num').fontWeight,
        figureNumeric: style('[data-testid="log-row"] .num').fontVariantNumeric,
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
    })
    const want = expected[theme]
    expect(seen.up, `${theme} gain`).toBe(rgb(want.gain))
    expect(seen.down, `${theme} loss`).toBe(rgb(want.loss))
    expect(seen.flat, `${theme} flat`).toBe(rgb(want.flat))
    // Figures are never coloured: the same ink for the winner's and the loser's result, at weight 600, in tabular numerals.
    expect(seen.figure, `${theme} figure`).toBe(rgb(want.ink))
    expect(seen.figureWeight).toBe('600')
    expect(seen.figureNumeric).toContain('tabular-nums')
    expect(seen.ground, `${theme} ground`).toBe(rgb(want.ground))
    expect(seen.selectedTab, `${theme} selected tab`).toBe(rgb(want.ink))
    // Nine washes, each a see-through tint, each different from the next step.
    expect(new Set(seen.washes).size, `${theme} washes ${seen.washes.join(' ')}`).toBe(9)
    for (const value of seen.washes) expect(value).toMatch(/^(rgba\(|color\(srgb )/)
    // The mark says the same without colour: a different drawing for a win, a loss and no result.
    const shapes = await page.evaluate(() => Array.from(document.querySelectorAll('[data-testid="log-row"] .mark')).map((mark) => mark.innerHTML))
    expect(new Set(shapes).size).toBe(3)
  }
})

test('the log-trade hotkey opens the box over whatever is showing; with Trades in front it puts the caret in the Log’s box', async () => {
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
  // The first Enter saves and shows the receipt in the panel; Enter again, on the same words, is Done.
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('trade-capture').getByTestId('receipt')).toBeVisible()
  await expect(boxInput(page, 'overlay')).toBeFocused()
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

  // With Trades in front and nothing on top: no panel; the caret goes into the Log's own box, which holds the same draft.
  await app.evaluate(() => (globalThis as unknown as { __tnTest: Handle }).__tnTest.windows.show(true))
  await openTrades(page)
  await expect(boxInput(page)).toHaveValue('half a thought')
  await expect(logRows(page)).toHaveCount(1)
  await press(app, 'logTrade')
  await expect(boxInput(page)).toBeFocused()
  await expect(page.getByTestId('trade-capture')).toHaveCount(0)
  await page.keyboard.press('Control+End')
  await page.keyboard.type(', finished')
  await page.keyboard.press('Enter')
  await expect(logRows(page)).toHaveCount(2)
  await expect.poll(async () => (await storedLog(app)).map((entry) => entry.data.rawText).sort()).toEqual(['half a thought, finished', 'short nq from the 15m ob, stopped'])
  // Enter on the empty box is "done": the notes had the keyboard before the press, so they keep it.
  await page.keyboard.press('Enter')
  await expect(boxInput(page)).not.toBeFocused()
  expect(await record()).toBe('none')
  expect(await shown(app)).toBe(true)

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
  // The caret in the box.
  await boxInput(page).click()
  await page.keyboard.insertText('half a thought')
  await newNoteAndBack()
  await expect(boxInput(page)).toHaveValue('half a thought')
  // An entry page.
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
  await boxInput(first.page).click()
  await first.page.keyboard.type('long mes at 6104')
  await expect.poll(async () => (await storedDraft(first.app))?.data.rawText).toBe('long mes at 6104')
  await setFailSaves(first.app, true)
  await first.page.keyboard.type(' stop 96')
  await expect(first.page.locator('.toast').filter({ hasText: 'What you typed could not be saved yet' })).toBeVisible()
  // He clicks away: the box still shows what he typed, not the older stored words.
  await first.page.getByTestId('trades-tab-log').focus()
  await expect(boxInput(first.page)).toHaveValue('long mes at 6104 stop 96')
  // The disk is back; he quits at once.
  await setFailSaves(first.app, false)
  const dataDir = first.dataDir
  await stop(first)
  const second = await start({ dataDir })
  expect((await storedDraft(second.app))?.data.rawText).toBe('long mes at 6104 stop 96')
})

test('the hotkey and a half-typed Log box: the caret stays in it; the panel over a page saves the same words once and the Log’s box lets them go', async () => {
  const { app, page } = await start()
  await setNow(app, FRIDAY_MORNING)
  await seedJournal(app, [wordsEntry('short nq, stopped')])
  await openTrades(page)
  // The caret is in the Log's box (he clicked it, then went to the chart): the hotkey keeps it there, no panel over it.
  await boxInput(page).click()
  await page.keyboard.type('long mes at 6104')
  await press(app, 'logTrade')
  await expect(boxInput(page)).toBeFocused()
  await expect(page.getByTestId('trade-capture')).toHaveCount(0)
  // With a page on top the panel opens, holding the same words; saved there at once, they are one entry.
  await logRows(page).first().click()
  await expect(page.getByTestId('entry-page')).toBeVisible()
  await press(app, 'logTrade')
  await expect(boxInput(page, 'overlay')).toHaveValue('long mes at 6104')
  await page.keyboard.type(' stop 96')
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('trade-capture').getByTestId('receipt')).toBeVisible()
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('trade-capture')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('entry-page')).toHaveCount(0)
  // The Log's box no longer holds words that are an entry now: typing there starts a new one.
  await expect(boxInput(page)).toHaveValue('')
  await expect.poll(async () => (await storedEntries(app)).map((entry) => [entry.data.draft, entry.data.rawText])).toEqual([
    [false, 'short nq, stopped'],
    [false, 'long mes at 6104 stop 96']
  ])
})

test('Ctrl+Z and Ctrl+N work on every page: one step per press, and Ctrl+N goes back to the Log’s box', async () => {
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
  // Ctrl+N: the page goes and the caret is in the Log's box.
  await page.keyboard.press('Control+n')
  await expect(page.getByTestId('entry-page')).toHaveCount(0)
  await expect(boxInput(page)).toBeFocused()
  await boxInput(page).blur()
  // On the day page too.
  await page.getByTestId('log-day-page').first().click()
  await expect(page.getByTestId('day-page')).toBeVisible()
  await page.keyboard.press('Control+z')
  await expect.poll(async () => (await storedLog(app)).length).toBe(3)
  await expect(page.getByTestId('day-page')).toBeVisible()
})

test('a chart snapshot taken while a box shows its receipt goes onto that entry, not into a new draft', async () => {
  const { app, page } = await start()
  await setNow(app, FRIDAY_MORNING)
  await openTrades(page)
  await app.evaluate((_electron, png) => {
    ;(globalThis as unknown as { __tnTest: Handle }).__tnTest.testHooks.desktopSources = [{ id: 'window:42:0', name: 'ES1! 6,123.25 ▲ +0.35% Unnamed - Google Chrome', png }]
  }, makePng(800, 450, [40, 160, 150]).toString('base64'))
  // The Log's box, after Enter.
  await boxInput(page).click()
  await page.keyboard.type('long mes at 6104 stop 96')
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('receipt')).toBeVisible()
  await press(app, 'snapshot')
  await expect.poll(async () => (await storedLog(app))[0]?.data.shots.length).toBe(1)
  expect(await storedDraft(app)).toBeNull()
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('receipt')).toHaveCount(0)
  // The hotkey's panel, after Enter.
  await page.keyboard.press('Control+1')
  await press(app, 'logTrade')
  await expect(boxInput(page, 'overlay')).toBeFocused()
  await page.keyboard.type('short nq from the 15m ob')
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('trade-capture').getByTestId('receipt')).toBeVisible()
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

test('a snapshot or the log-trade hotkey while the first Enter is still being saved: the picture goes onto that entry, and the receipt folds for a new one once it is read', async () => {
  const { app, page } = await start()
  await setNow(app, FRIDAY_MORNING)
  await openTrades(page)
  await app.evaluate((_electron, png) => {
    ;(globalThis as unknown as { __tnTest: Handle }).__tnTest.testHooks.desktopSources = [{ id: 'window:42:0', name: 'ES1! 6,123.25 ▲ +0.35% Unnamed - Google Chrome', png }]
  }, makePng(800, 450, [40, 160, 150]).toString('base64'))

  // The snapshot comes while the words are still being saved: it waits, and goes onto the entry they became.
  let release = await holdNextEntry(app)
  await boxInput(page).click()
  await page.keyboard.type('long mes at 6104 stop 96')
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('box-status')).toHaveText('Saving…')
  await press(app, 'snapshot')
  await page.waitForTimeout(300)
  await release()
  await expect(page.getByTestId('receipt')).toBeVisible()
  await expect.poll(async () => (await storedLog(app)).find((entry) => entry.data.rawText.startsWith('long mes'))?.data.shots.length).toBe(1)
  await page.waitForTimeout(300)
  expect(await storedDraft(app)).toBeNull()
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('receipt')).toHaveCount(0)

  // The hotkey comes while the words are still being saved: once they are read, the receipt folds
  // and the next words are a new entry, never more words for the first one.
  release = await holdNextEntry(app)
  await boxInput(page).click()
  await page.keyboard.type('short nq from the 15m ob')
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('box-status')).toHaveText('Saving…')
  await press(app, 'logTrade')
  await page.waitForTimeout(200)
  await release()
  await expect.poll(async () => (await storedLog(app)).some((entry) => entry.data.rawText === 'short nq from the 15m ob')).toBe(true)
  await expect(page.getByTestId('receipt')).toHaveCount(0)
  await expect(boxInput(page)).toBeFocused()
  await expect(boxInput(page)).toHaveValue('')
  await page.keyboard.type('a second trade')
  await page.keyboard.press('Enter')
  await expect.poll(async () => (await storedLog(app)).map((entry) => entry.data.rawText).sort()).toEqual(['a second trade', 'long mes at 6104 stop 96', 'short nq from the 15m ob'])
})
