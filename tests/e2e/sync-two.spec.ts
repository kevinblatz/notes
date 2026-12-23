/** Two computers that did the same thing, or changed one thing at once: what he sees on each (docs/SYNC.md). The basics: sync.spec.ts. */
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import type { ElectronApplication, Page } from '@playwright/test'
import type { Note } from '@shared/types'
import { expect, test } from './fixtures'
import { editorBody, focusView, notes, writeNote } from './helpers'
import { launch, type Launched } from './launch'
import { blankEntry, openTrades, seedJournal, storedConfig, storedEntries, storedLog, storedTrash } from './trades-helpers'

test.describe.configure({ timeout: 150_000 })
const OVER = { timeout: 25_000 }
const csv = readFileSync(resolve(__dirname, '../fixtures/tradesyncer/day-four-accounts.csv'), 'utf8')

let clouds: string[]
test.beforeEach(() => {
  clouds = [0, 1].map(() => mkdtempSync(join(tmpdir(), 'tn-cloud-')))
})
test.afterEach(() => clouds.forEach((cloud) => rmSync(cloud, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })))
const computer = (): Promise<Launched> => launch({ size: { width: 800, height: 900 }, env: { TRADING_NOTES_SYNC_PLACES: `OneDrive=${clouds[0]}\nDropbox=${clouds[1]}`, TRADING_NOTES_SYNC_EVERY: '700' } })

async function openPanel(page: Page): Promise<void> {
  await page.getByTestId('gear').click()
  await page.getByRole('menuitem', { name: 'Sync computers' }).click()
  await expect(page.getByTestId('sync')).toBeVisible()
}
const closePanel = (page: Page): Promise<void> => page.getByTestId('sync').getByRole('button', { name: 'Close' }).click()
const status = (page: Page) => page.getByTestId('sync-status')
async function link(first: Page, second: Page): Promise<void> {
  await openPanel(first)
  await first.getByRole('button', { name: 'Use OneDrive' }).click()
  await expect(status(first)).toContainText('Your notes are in OneDrive now', OVER)
  await closePanel(first)
  await openPanel(second)
  await second.getByTestId('sync-bring').click()
  await expect(status(second)).toContainText('Same as your', OVER)
  await closePanel(second)
}

async function dropFile(page: Page): Promise<void> {
  await page.evaluate((text: string) => {
    const given = new DataTransfer()
    given.items.add(new File([text], 'orders_history_1.csv', { type: 'text/csv', lastModified: 0 }))
    for (const kind of ['dragover', 'drop']) document.querySelector('[data-testid="trades"]')!.dispatchEvent(new DragEvent(kind, { bubbles: true, cancelable: true, dataTransfer: given }))
  }, csv)
  await expect(page.getByTestId('import-sheet')).toBeVisible()
}
async function money(app: ElectronApplication): Promise<{ legs: number[]; net: number; accounts: string[]; used: number }> {
  const [log, { accounts }] = [await storedLog(app), await storedConfig(app)]
  const legs = log.flatMap((entry) => entry.data.legs)
  return { legs: log.map((entry) => entry.data.legs.length), net: legs.reduce((sum, leg) => sum + (leg.netCents ?? 0), 0), accounts: accounts.map((account) => account.name).sort(), used: new Set(legs.map((leg) => leg.accountId)).size }
}

test('the same file brought in on both before they are linked: each account and its money once, and the file again says so', async () => {
  const [one, two] = [await computer(), await computer()]
  for (const { page } of [one, two]) {
    await openTrades(page)
    await dropFile(page)
    await page.getByTestId('import-run').click()
    await expect(page.getByTestId('day-page')).toBeVisible()
  }
  const alone = await money(one.app)
  expect(alone).toMatchObject({ legs: Array.from({ length: 8 }, () => 4), used: 4 })
  await link(one.page, two.page)
  for (const { app } of [one, two]) await expect.poll(() => money(app), OVER).toEqual(alone)
  await one.page.waitForTimeout(2500)
  expect(await money(one.app)).toEqual(alone)
  expect(await money(two.app)).toEqual(alone)
  await openTrades(one.page)
  await dropFile(one.page)
  await expect(one.page.getByTestId('import-sheet')).toContainText('Already here')
  await expect(one.page.getByTestId('import-sheet')).not.toContainText('Updates its numbers')
  await one.quit()
  await two.quit()
})

test('the same file brought in on both at one moment: once on both, and Ctrl+Z takes all of it back', async () => {
  const [one, two] = [await computer(), await computer()]
  await writeNote(one.page, ['a note'])
  await link(one.page, two.page)
  for (const { page } of [one, two]) {
    await openTrades(page)
    await dropFile(page)
  }
  await Promise.all([one, two].map(({ page }) => page.getByTestId('import-run').click()))
  const legs = Array.from({ length: 8 }, () => 4)
  for (const { app } of [one, two]) await expect.poll(() => money(app), OVER).toMatchObject({ legs, used: 4 })
  await one.page.waitForTimeout(6000)
  for (const { app } of [one, two]) {
    const { accounts, ...found } = await money(app)
    expect(found).toMatchObject({ legs, used: 4 })
    expect(new Set(accounts).size).toBe(accounts.length)
  }
  await one.page.keyboard.press('Control+z')
  for (const { app } of [one, two]) await expect.poll(async () => (await storedLog(app)).length, OVER).toBe(0)
  await one.quit()
  await two.quit()
})

test('the words the other wrote on a trade stay when he goes on in the box he has open on it', async () => {
  const [one, two] = [await computer(), await computer()]
  await writeNote(one.page, ['something'])
  await seedJournal(one.app, [blankEntry({ rawText: 'long from the low' })])
  await link(one.page, two.page)
  const words = async (which: Launched): Promise<string> => (await storedEntries(which.app))[0]?.data.rawText ?? ''
  await expect.poll(() => words(two), OVER).toBe('long from the low')
  const box = async (page: Page): Promise<void> => {
    await openTrades(page)
    await page.getByTestId('log-row').first().click()
    await page.getByTestId('entry-page').getByRole('button', { name: 'Edit' }).first().click()
    await expect(page.getByTestId('entry-words-input')).toBeVisible()
    await page.keyboard.press('Control+End')
  }
  await box(two.page)
  await two.page.keyboard.type(', the Mac wrote this')
  await expect.poll(() => words(one), OVER).toBe('long from the low, the Mac wrote this')
  // He looks at his chart, the caret still in the box; on the PC he adds to it.
  await box(one.page)
  await one.page.keyboard.type(', the PC wrote that')
  await one.page.keyboard.press('Escape')
  await expect.poll(() => words(one)).toContain('the PC wrote that')
  await two.page.waitForTimeout(6000)
  expect(await words(two)).toBe('long from the low, the Mac wrote this')
  await two.page.keyboard.type(' and went on')
  await two.page.keyboard.press('Escape')
  for (const which of [one, two]) {
    await expect.poll(() => words(which), OVER).toContain('the PC wrote that')
    await expect.poll(() => words(which), OVER).toContain('and went on')
    expect(await storedTrash(which.app)).toEqual([])
  }
  await one.quit()
  await two.quit()
})

test('a long note he reads stays where it is when lines come in above and further down at once', async () => {
  const [one, two] = [await computer(), await computer()]
  type Lib = { listLive: () => Note[]; createNote: (input: object) => unknown; saveNote: (input: object) => unknown }
  await one.app.evaluate(() => {
    const { library } = (globalThis as unknown as { __tnTest: { library: Lib } }).__tnTest
    const content = { type: 'doc', content: Array.from({ length: 70 }, (_, n) => ({ type: 'paragraph', content: [{ type: 'text', text: `long line ${n} about the open` }] })) }
    library.createNote({ id: 'long-note-1', title: 'Long', content, tags: [], placement: { kind: 'row', index: 0 } })
  })
  await link(one.page, two.page)
  const { page } = two
  await notes(page).first().click()
  await expect(focusView(page)).toBeVisible()
  await editorBody(page).getByText('long line 40 ').click()
  await page.keyboard.press('Home')
  await page.keyboard.press('Shift+End')
  await page.waitForTimeout(3300)
  const top = async (): Promise<number> => Math.round((await editorBody(page).getByText('long line 40 ').boundingBox())!.y)
  const before = await top()
  await one.app.evaluate(() => {
    const { library } = (globalThis as unknown as { __tnTest: { library: Lib } }).__tnTest
    const note = library.listLive()[0]!
    const line = (text: string) => ({ type: 'paragraph', content: [{ type: 'text', text }] })
    const content = [...note.content.content!]
    content.splice(41, 0, line('right under it'))
    content.unshift(line('top 1'), line('top 2'), line('top 3'))
    library.saveNote({ id: note.id, expectedRevision: note.revision, content: { type: 'doc', content } })
  })
  await expect(editorBody(page)).toContainText('top 1', OVER)
  await expect(editorBody(page)).toContainText('right under it')
  expect(Math.abs((await top()) - before)).toBeLessThanOrEqual(1)
  await one.quit()
  await two.quit()
})

test('the panel left open on the second one: the first one’s notes show up in it by themselves', async () => {
  const [one, two] = [await computer(), await computer()]
  await writeNote(one.page, ['a note'])
  await openPanel(two.page)
  await expect(two.page.getByRole('button', { name: 'Use OneDrive' })).toBeVisible()
  await expect(two.page.getByTestId('sync-bring')).toHaveCount(0)
  await openPanel(one.page)
  await one.page.getByRole('button', { name: 'Use OneDrive' }).click()
  await two.page.getByTestId('sync-bring').click(OVER)
  await expect(status(two.page)).toContainText('Same as your', OVER)
  await closePanel(two.page)
  await expect(notes(two.page)).toHaveCount(1, OVER)
  await one.quit()
  await two.quit()
})

test('the panel says it when syncing is stopped on the other, and which folder his notes go through now', async () => {
  const [one, two] = [await computer(), await computer()]
  await writeNote(one.page, ['a note'])
  await link(one.page, two.page)
  await openPanel(one.page)
  await expect(status(one.page)).toContainText('Same as your', OVER)
  await openPanel(two.page)
  await two.page.getByTestId('sync-stop').click()
  await expect(status(one.page)).toContainText(/Syncing is stopped on your (other )?(PC|Mac)\./, OVER)
  await expect(status(one.page)).not.toContainText('Same as')
  await one.page.getByTestId('sync-stop').click()
  await one.page.getByRole('button', { name: 'Use Dropbox' }).click()
  await expect(status(one.page)).toContainText('Your notes are in Dropbox now', OVER)
  await closePanel(two.page)
  await openPanel(two.page)
  await expect(two.page.locator('.sync-holds')).toHaveCount(1, OVER)
  await expect(two.page.locator('.sync-holds')).toContainText('Dropbox')
  await two.page.getByTestId('sync-bring').click()
  await expect(status(two.page)).toContainText('Same as your', OVER)
  await one.quit()
  await two.quit()
})
