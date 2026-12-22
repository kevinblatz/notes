/**
 * The calendar is home (docs/Q.md "The calendar is home"), after review, in the desktop app.
 *
 * A trade he told Q about is said only. His note that morning, with q on, says he thought about a
 * short and passed on it, and that he got in a minute later than he told Q. Add context with Q
 * puts those lines in its draft; sent, they go onto the trade's words as his notes, quoted: the
 * trade stays a trade, on the same time, with no tag from them, and Q's chat keeps how many
 * entries he sent, never their words, and no bookmark is made of them. Taken to Learn, the trade
 * goes with its own words only.
 *
 * A trade whose only pre-entry context is a market read in his notes is ready in Similar setups:
 * its terms are listed, and the comparison runs and finds the earlier trade with the same read.
 *
 * On a fresh profile Behavior still offers Earlier check-ins, so a check-in file he exported comes
 * back with Merge backup. Where a check-in he saved before and the trade's page differ, the page
 * he changed later counts and the trade's page says so. Where the check-in is the later one, a
 * star moves nothing, and the answer he takes off the page and gives again is the page's.
 *
 * Every word and number here is made up.
 */
import type { ElectronApplication, Locator, Page } from '@playwright/test'
import { expect, test } from './fixtures'
import { clickEmptySpace, collectConsoleErrors, editorBody, focusView } from './helpers'
import { launch, removeDataDir } from './launch'
import { openTrades, scoredTrade, seedJournal, storedLog } from './trades-helpers'

const CHICAGO = 'America/Chicago'
/** Wednesday 16 December 2026 at a Chicago wall-clock time (CST, UTC-6). */
const wed = (hours: number, minutes: number, seconds = 0): number => Date.UTC(2026, 11, 16, hours + 6, minutes, seconds)
/** Friday 27 November 2026 at a Chicago wall-clock time (CST, UTC-6). */
const fri = (hours: number, minutes: number): number => Date.UTC(2026, 10, 27, hours + 6, minutes)

/** Move the app's clock, and let the window hear of it before the next key is pressed. */
async function setNow(app: ElectronApplication, page: Page, ms: number): Promise<void> {
  await app.evaluate((_electron, at) => (globalThis as unknown as { __tnTest: { setNow: (ms: number) => void } }).__tnTest.setNow(at), ms)
  await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 60)))
}

const qSwitch = (page: Page): Locator => focusView(page).getByRole('switch', { name: 'q', exact: true })
/** Until the editor has the caret the page shows (Ctrl+End moves the page's caret first). */
const caretTaken = (page: Page): Promise<void> =>
  expect
    .poll(() =>
      editorBody(page).evaluate((element) => {
        const { state, view } = (element as unknown as { editor: { state: { selection: { head: number } }; view: { posAtDOM: (node: Node, offset: number) => number } } }).editor
        const caret = window.getSelection()
        return !!caret?.focusNode && view.posAtDOM(caret.focusNode, caret.focusOffset) === state.selection.head
      })
    )
    .toBe(true)

/** Type one entry on its own new line at the end of the open note. */
async function writeLine(page: Page, words: string): Promise<void> {
  await editorBody(page).locator('p').last().click()
  await page.keyboard.press('Control+End')
  await caretTaken(page)
  await page.keyboard.press('Enter')
  await page.keyboard.type(words)
}

/** A new note with q on, its lines written one at a time by the app's clock. */
async function writeNote(app: ElectronApplication, page: Page, lines: Array<[number, string]>): Promise<void> {
  await clickEmptySpace(page)
  await expect(focusView(page)).toBeVisible()
  await qSwitch(page).click()
  await expect(qSwitch(page)).toHaveAttribute('aria-checked', 'true')
  for (const [i, [at, words]] of lines.entries()) {
    await setNow(app, page, at)
    if (i === 0) {
      await editorBody(page).click()
      await page.keyboard.type(words)
    } else await writeLine(page, words)
  }
  await expect(editorBody(page).locator('p')).toHaveText(lines.map(([, words]) => words))
}

/** Q's Decisions (IndexedDB, research/db.ts): the words of every bookmark. */
const bookmarks = (page: Page): Promise<string[]> =>
  page.evaluate(
    () =>
      new Promise<string[]>((resolve, reject) => {
        const open = indexedDB.open('trading-notes.research.1', 1)
        open.onerror = () => reject(open.error)
        open.onsuccess = () => {
          const request = open.result.transaction('ideas').objectStore('ideas').getAll()
          request.onsuccess = () => {
            open.result.close()
            resolve((request.result as Array<{ text: string }>).map((item) => item.text))
          }
          request.onerror = () => reject(request.error)
        }
      })
  )
/** What Q keeps on this PC of its chat and memory (q/memory.ts). */
const qMemory = (page: Page): Promise<string> => page.evaluate(() => localStorage.getItem('tn.q.coach.1') ?? '')

const PASSED = 'Thought about a short at the high, passed on it.'
const LATER = 'In long at 9:43 off the FVG.'

test('Add context with Q on a said-only trade: his notes go onto it quoted, the trade stays a trade on its time, and Q keeps none of their words', async () => {
  const { app, page, quit, dataDir } = await launch({ size: { width: 1100, height: 1000 }, env: { TZ: CHICAGO } })
  const errors = await collectConsoleErrors(page)
  try {
    await setNow(app, page, wed(9, 28))
    // A new journal on Chicago time.
    await page.evaluate((clock) => (window as unknown as { tn: { loadJournal: (zone?: string) => Promise<unknown> } }).tn.loadJournal(clock), CHICAGO)
    // His note that morning, q on: a short he passed on, and the minute he got in.
    await writeNote(app, page, [
      [wed(9, 30), PASSED],
      [wed(9, 43, 30), LATER]
    ])

    // He tells Q about the trade: said only, at 9:42.
    await setNow(app, page, wed(9, 50))
    await page.getByTestId('tab-q').click()
    const input = page.getByTestId('q-root').getByRole('textbox', { name: 'Message Q' })
    await expect(input).toBeVisible()
    await input.fill('Log this trade. Long MES at 9:42 after the London sweep.')
    await input.press('Enter')
    await expect(page.locator('.q-bubble').last()).toContainText('Saved in Trades as said only')
    await expect.poll(async () => (await storedLog(app)).length).toBe(1)
    const said = (await storedLog(app))[0]!
    expect(said.data).toMatchObject({ missed: false, instrument: 'MES', direction: 'long', entryMin: 9 * 60 + 42 })
    const marks = await bookmarks(page)

    // Its page lists his note around it.
    await page.getByRole('button', { name: 'View trade', exact: true }).click()
    const trade = page.getByTestId('entry-page')
    const rows = trade.getByTestId('notes-around').getByTestId('notes-around-row')
    await expect(rows.locator('.notes-around-words')).toHaveText([PASSED, LATER])
    await expect(rows.locator('.notes-around-place')).toHaveText(['before entry', 'after entry'])

    // Add context with Q: the draft starts with them; sent as it is.
    await setNow(app, page, wed(16, 0))
    await trade.getByRole('button', { name: 'Add context with Q', exact: true }).click()
    await expect(input).toHaveValue(`Notes I wrote around this trade, Chicago time:\n9:30 AM CT, before entry: ${PASSED}\n9:43 AM CT, after entry: ${LATER}`)
    await expect(page.getByTestId('q-root')).toContainText('What you send goes onto this trade’s words in Trades, your notes too.')
    await input.press('Enter')
    await expect(page.locator('.q-bubble').last()).toContainText('Added to the same trade in Trades. It stays said only')
    await expect(page.locator('.q-bubble').last()).not.toContainText('Didn’t take it')

    // The same trade, still a trade, on the same minute: his notes are on its words, and no tag came from them.
    await expect.poll(async () => (await storedLog(app)).map((entry) => [entry.id, entry.data.missed, entry.data.entryMin, entry.data.rawText.includes(`9:30 AM CT, before entry: ${PASSED}`)])).toEqual([[said.id, false, 9 * 60 + 42, true]])
    const after = (await storedLog(app))[0]!
    expect(after.data.confluences.map((tag) => tag.id)).toEqual(said.data.confluences.map((tag) => tag.id))
    expect(after.data.states).toEqual(said.data.states)

    // Q keeps how many entries he sent, never their words, and makes no bookmark of them.
    await expect(page.locator('.q-line.you .q-bubble').last()).toHaveText('My notes around this trade · 2 entries, kept in my notes')
    const memory = await qMemory(page)
    expect(memory).toContain('My notes around this trade · 2 entries, kept in my notes')
    expect(memory).not.toContain(PASSED)
    expect(memory).not.toContain(LATER)
    expect(await bookmarks(page)).toEqual(marks)

    // He adds words of his own that name a lesson, and takes it to Learn with the trade: the draft
    // it makes has the trade's own words, never his notes quoted onto them.
    await page.locator('.q-line').last().getByRole('button', { name: 'View trade', exact: true }).click()
    await trade.getByRole('button', { name: 'Add context with Q', exact: true }).click()
    await input.fill('It was a liquidity sweep of the London low.')
    await input.press('Enter')
    // (Learn offers that when an AI on this PC can answer: the page is told there is one.)
    await app.evaluate(({ ipcMain }) => {
      ipcMain.removeHandler('q:find')
      ipcMain.handle('q:find', () => ({ ok: true, value: { provider: 'ollama', model: 'made-up:1b', hasKey: false, canTranscribe: false, cloud: false, storedKey: false } }))
    })
    await page.locator('.q-line').last().getByRole('button', { name: 'Sweeps and liquidity pools' }).click()
    await page.getByRole('button', { name: 'Apply to my trade' }).click()
    await expect(input).toHaveValue(/My trade · Long MES at 9:42 after the London sweep\.\nIt was a liquidity sweep of the London low\.$/)
    expect(await input.inputValue()).not.toContain('Notes I wrote around this trade')
    expect(errors).toEqual([])
  } finally {
    await quit()
    removeDataDir(dataDir)
  }
})

/** Back to the list, and that trade's page from it. */
async function openTrade(page: Page, id: string): Promise<void> {
  await page.keyboard.press('Escape')
  await page.locator(`[data-testid="log-row"][data-id="${id}"]`).click()
  await expect(page.getByTestId('entry-page')).toBeVisible()
}

const READ = '15m FVG below, liquidity sweep of the Asia low.'

test('Similar setups: a trade whose only pre-entry context is a read in his notes is ready, and finds the earlier trade with the same read', async () => {
  const { app, page, quit, dataDir } = await launch({ size: { width: 1100, height: 1000 } })
  const errors = await collectConsoleErrors(page)
  try {
    // Two MES longs his file brought, with no words of their own: 9:40 and 10:42 New York (8:40 and 9:42 CT).
    await setNow(app, page, fri(8, 0))
    const [earlier, later] = await seedJournal(app, [
      scoredTrade('', 120, 3_000, { instrument: 'MES', direction: 'long', entryMin: 9 * 60 + 40, exitMin: 9 * 60 + 50 }),
      scoredTrade('', 150, 3_750, { instrument: 'MES', direction: 'long', entryMin: 10 * 60 + 42, exitMin: 10 * 60 + 58 })
    ])
    // His market read, q on, before each.
    await writeNote(app, page, [
      [fri(8, 20), READ],
      [fri(9, 20), READ]
    ])
    await setNow(app, page, fri(12, 0))
    await openTrades(page)
    await page.locator(`[data-testid="log-row"][data-id="${later}"]`).click()
    const trade = page.getByTestId('entry-page')
    await expect(trade.getByTestId('notes-around-row').filter({ hasText: READ }).locator('.notes-around-place')).toHaveText(['before entry'])

    await trade.getByRole('button', { name: 'Similar setups', exact: true }).click()
    const lab = page.getByTestId('q-lab')
    await expect(lab.getByRole('heading', { name: 'Similar setups', exact: true })).toBeVisible()
    await expect(lab.getByRole('combobox', { name: 'Reference trade', exact: true })).toHaveValue(later!)
    await expect(lab.getByText('Q has nothing from before this fill yet')).toHaveCount(0)
    await expect(lab.locator('.qm-soft').filter({ hasText: 'FVG' }).first()).toContainText('15m')
    // It runs by itself and finds the earlier trade with the same read.
    await expect(lab.locator('.qm-total b').first()).toHaveText('1')
    await expect(lab.getByRole('combobox', { name: 'Historical trade' }).locator('option')).toHaveCount(1)
    expect(earlier).toBeTruthy()
    expect(errors).toEqual([])
  } finally {
    await quit()
    removeDataDir(dataDir)
  }
})

test('Behavior on a fresh profile still offers Earlier check-ins: Merge backup brings a check-in file back; where it and a trade’s page differ, the later counts and the page says so', async () => {
  const { app, page, quit, dataDir } = await launch({ size: { width: 1100, height: 1000 } })
  const errors = await collectConsoleErrors(page)
  try {
    await setNow(app, page, fri(12, 0))
    // A trade his file brought, tagged Revenge trade on its page.
    const [tradeId, laterId] = await seedJournal(app, [
      scoredTrade('Long MES off the sweep.', -100, -2_500, { instrument: 'MES', direction: 'long', entryMin: 10 * 60 + 42, exitMin: 10 * 60 + 50, mistakes: [{ id: 'revenge' }] }),
      scoredTrade('Short MES at the high.', -100, -2_500, { instrument: 'MES', direction: 'short', entryMin: 11 * 60 + 10, exitMin: 11 * 60 + 20, mistakes: [{ id: 'revenge' }] })
    ])
    await openTrades(page)
    await page.getByTestId('tab-q').click()
    await page.locator('.q-header').getByRole('button', { name: 'Lab', exact: true }).click()
    const lab = page.getByTestId('q-lab')
    await lab.locator('button').filter({ has: page.getByText('Behavior', { exact: true }) }).first().click()
    const behavior = page.getByRole('region', { name: 'Trading behavior' })
    await expect(behavior.getByRole('heading', { name: 'Behavior', exact: true })).toBeVisible()
    // None on this PC: the control is there all the same.
    await behavior.getByRole('button', { name: 'Earlier check-ins' }).click()
    const earlier = behavior.getByTestId('earlier-checkins')
    await expect(earlier.getByTestId('earlier-checkins-none')).toHaveText('No earlier check-ins on this PC. If you exported them before, choose Merge backup to bring them back.')
    await expect(earlier.getByRole('button', { name: 'Merge backup' })).toBeVisible()

    // The file he exported on his other PC: a day, a check-in on this trade saved before he tagged
    // it, and one on the next trade saved as soon as it was stored, before any other change to it.
    const stored = await storedLog(app)
    const created = stored.find((entry) => entry.id === tradeId)!.createdAt
    const createdLater = stored.find((entry) => entry.id === laterId)!.createdAt
    const backup = {
      version: 1,
      days: { 'America/Chicago|2026-11-20': { sleep: 8, feeling: 'Calm', at: fri(8, 0) - 7 * 86_400_000 } },
      trades: {
        [`${tradeId}|${created}`]: { revenge: 'no', confidence: 3, at: created - 60_000 },
        [`${laterId}|${createdLater}`]: { revenge: 'no', at: createdLater }
      }
    }
    await earlier.locator('input[type="file"]').setInputFiles({ name: 'Q-checkins-2026-11-20.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup)) })
    await expect(earlier.getByRole('status')).toHaveText('Check-ins merged. Existing entries were kept.')
    await expect(earlier.locator('li')).toHaveText(['2026-11-20 8h sleep · Calm'])
    await expect(earlier.getByRole('button', { name: 'Export' })).toBeVisible()
    await expect.poll(() => page.evaluate(() => Object.keys((JSON.parse(localStorage.getItem('tn.q.behavior.1') ?? '{"days":{}}') as { days: object }).days))).toEqual(['America/Chicago|2026-11-20'])

    // The trade's page: its Revenge trade tag was set after the check-in was saved, so it counts, and the page says so.
    await page.getByTestId('tab-trades').click()
    await page.locator(`[data-testid="log-row"][data-id="${tradeId}"]`).click()
    const checkin = page.getByTestId('entry-page').getByTestId('earlier-checkin')
    await expect(checkin.locator('summary')).toContainText('Confidence 3/5 · No revenge')
    await expect(checkin.getByTestId('earlier-checkin-differs').locator('li')).toHaveText([
      'Your check-in said No revenge; this page says Revenge. This page counts: it changed after you saved the check-in.'
    ])

    // The next trade's check-in came after its tag, so it counts; a star on the trade moves nothing.
    await openTrade(page, laterId!)
    const differs = checkin.getByTestId('earlier-checkin-differs').locator('li')
    const checkinCounts = 'Your check-in said No revenge; this page says Revenge. Your check-in counts: you saved it later. Change this answer on the page to settle it.'
    await expect(differs).toHaveText([checkinCounts])
    await page.getByTestId('entry-star').click()
    await expect.poll(async () => typeof (await storedLog(app)).find((entry) => entry.id === laterId)!.data.starredAt).toBe('number')
    await expect(differs).toHaveText([checkinCounts])
    // He settles it on the page: the tag off (his check-in alone speaks), and on again (the page's now).
    const revenge = page.getByTestId('trade-chips-mistakes').locator('[data-testid="tick"][data-id="revenge"]')
    await revenge.click()
    await expect(revenge).toHaveAttribute('aria-pressed', 'false')
    await expect(checkin.locator('summary')).toContainText('No revenge')
    await expect(differs).toHaveCount(0)
    await revenge.click()
    await expect(differs).toHaveText(['Your check-in said No revenge; this page says Revenge. This page counts: it changed after you saved the check-in.'])
    // Kept with the check-in, so it is the same when he comes back to the trade.
    await openTrade(page, tradeId!)
    await openTrade(page, laterId!)
    await expect(differs).toHaveText(['Your check-in said No revenge; this page says Revenge. This page counts: it changed after you saved the check-in.'])
    expect(errors).toEqual([])
  } finally {
    await quit()
    removeDataDir(dataDir)
  }
})
