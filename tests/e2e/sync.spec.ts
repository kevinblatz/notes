/**
 * Two computers and one cloud folder between them ("Sync computers"): two real apps, each with its own
 * notes file, on this one machine. The folder is an ordinary one the test makes; no cloud is asked.
 * How it works: docs/SYNC.md. What the window does with what comes in: sync-window.spec.ts.
 */
import { mkdtempSync, readdirSync, renameSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { ElectronApplication, Page } from '@playwright/test'
import type { Entry } from '@shared/trades/types'
import type { Note, RichDoc } from '@shared/types'
import { editorBody, focusView, makePng, notes, storedLayout, writeNote } from './helpers'
import { expect, test } from './fixtures'
import { launch, type Launched } from './launch'
import { blankEntry, dayRecord, FRIDAY, FRIDAY_MORNING, legOf, accountOf, fromFile, openCalendar, openTrades, seedJournal, storedEntries } from './trades-helpers'

test.describe.configure({ timeout: 120_000 })
/** A change goes over once he has paused, in a round of each of the two. */
const OVER = { timeout: 25_000 }

let cloud: string
test.beforeEach(() => {
  cloud = mkdtempSync(join(tmpdir(), 'tn-cloud-'))
})
test.afterEach(() => rmSync(cloud, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }))

const computer = (dataDir?: string): Promise<Launched> =>
  launch({ dataDir, size: { width: 800, height: 900 }, env: { TRADING_NOTES_SYNC_PLACES: `OneDrive=${cloud}`, TRADING_NOTES_SYNC_EVERY: '700' } })

interface Handle {
  library: {
    listLive: () => Note[]
    listTrash: () => Array<{ id: string; title?: string | null; preview?: string }>
    layoutState: () => { pins: string[] }
    importImage: (input: object) => { id: string }
    createNote: (input: object) => unknown
    getPageStore: (days: boolean) => Record<string, string>
    trashNote: (id: string) => unknown
  }
}
const stored = (app: ElectronApplication): Promise<Note[]> => app.evaluate(() => (globalThis as unknown as { __tnTest: Handle }).__tnTest.library.listLive())
const inTrash = (app: ElectronApplication): Promise<number> => app.evaluate(() => (globalThis as unknown as { __tnTest: Handle }).__tnTest.library.listTrash().length)
const linesOf = (note: Note | undefined): string[] => ((note?.content as RichDoc | undefined)?.content ?? []).map((node) => (node.content ?? []).map((part) => part.text ?? '').join('')).filter(Boolean)
const byText = async (app: ElectronApplication, text: string): Promise<Note | undefined> => (await stored(app)).find((note) => note.plainText.includes(text))

async function openPanel(page: Page): Promise<void> {
  await page.getByTestId('gear').click()
  await page.getByRole('menuitem', { name: 'Sync computers' }).click()
  await expect(page.getByTestId('sync')).toBeVisible()
}
const closePanel = (page: Page): Promise<void> => page.getByTestId('sync').getByRole('button', { name: 'Close' }).click()
const status = (page: Page) => page.getByTestId('sync').getByTestId('sync-status')

/** The one with his notes goes first; the other brings them over. */
async function link(first: Page, second: Page): Promise<void> {
  await openPanel(first)
  await first.getByTestId('sync').getByRole('button', { name: 'Use OneDrive' }).click()
  await expect(status(first)).toContainText('Your notes are in OneDrive now. On your other computer: gear, Sync computers, Bring them here.', OVER)
  await closePanel(first)
  await openPanel(second)
  await expect(second.getByTestId('sync')).toContainText(/Your (PC|Mac)'s notes are in OneDrive\./)
  await second.getByTestId('sync').getByRole('button', { name: 'Bring them here' }).click()
  await expect(status(second)).toContainText(/Same as your (other )?(PC|Mac)\./, OVER)
  await closePanel(second)
}

test('the first link into an empty app brings all of it', async () => {
  const pc = await computer()
  const at = Date.now() - 60_000
  // Q's memory and a chat, as the window keeps them.
  await pc.page.evaluate((at) => {
    const fact = { id: 'rule-1', text: 'No trades at lunch.', at, kind: 'Rule' }
    const lines = [{ id: 'line-1', thread: 'chat-one', who: 'You', text: 'How was my week?', at }, { id: 'line-2', thread: 'chat-one', who: 'Q', text: 'Quiet so far.', at: at + 1 }]
    localStorage.setItem('tn.q.coach.1', JSON.stringify({ version: 1, facts: [fact], lines, thread: 'chat-one', reminders: [] }))
  }, at)
  await pc.quit()
  const one = await computer(pc.dataDir)
  await writeNote(one.page, ['Alpha', 'the first'])
  await writeNote(one.page, ['Beta', 'the second'])
  await writeNote(one.page, ['Gamma', 'the third'])
  const png = makePng(320, 180, [40, 120, 200]).toString('base64')
  const picture = await one.app.evaluate((_electron, png) => {
    const { library } = (globalThis as unknown as { __tnTest: Handle }).__tnTest
    const { id } = library.importImage({ bytes: new Uint8Array(Buffer.from(png, 'base64')), name: 'chart.png', width: 320, height: 180, preview: null })
    const content = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'With a chart' }] }, { type: 'noteImage', attrs: { attachmentId: id, width: 100, naturalWidth: 320, naturalHeight: 180 } }] }
    library.createNote({ id: 'note-with-chart', title: 'Charted', content, tags: ['mes'], placement: { kind: 'row', index: 0 } })
    return id
  }, png)
  await one.page.locator('.board').getByText('the second').click({ button: 'right' })
  await one.page.getByRole('menuitem', { name: /^Pin/ }).click()
  await seedJournal(
    one.app,
    [
      fromFile(blankEntry({ rawText: 'an eval trade', shots: [], legs: [legOf('acct-eval', 12_500)] })),
      fromFile(blankEntry({ rawText: 'a funded trade', book: 'funded', legs: [legOf('acct-funded', -4_000)] })),
      dayRecord(FRIDAY, { rawText: 'about the day' })
    ],
    { accounts: [accountOf('acct-eval', { name: 'Eval one', kind: 'evaluation' }), accountOf('acct-funded', { name: 'Funded one', kind: 'funded' })] }
  )
  const two = await computer()
  await expect(two.page.getByTestId('bring-here')).toBeVisible()
  await link(one.page, two.page)

  // Without a restart: on the board, in the journal and with Q.
  await expect(notes(two.page)).toHaveCount(4)
  await expect(two.page.getByTestId('bring-here')).toHaveCount(0)
  await expect.poll(() => two.page.locator(`.board [data-picture="${picture}"] img`).evaluate((img) => (img as HTMLImageElement).naturalWidth), OVER).toBeGreaterThan(0)
  expect(await storedLayout(two.app)).toEqual(await storedLayout(one.app))
  const pins = (app: ElectronApplication) => app.evaluate(() => (globalThis as unknown as { __tnTest: Handle }).__tnTest.library.layoutState().pins)
  expect(await pins(one.app)).toHaveLength(1)
  expect(await pins(two.app)).toEqual(await pins(one.app))
  const said = (entries: Entry[]) => entries.map((entry) => JSON.stringify([entry.id, entry.data])).sort()
  expect(said(await storedEntries(two.app))).toEqual(said(await storedEntries(one.app)))
  await two.app.evaluate((_electron, now) => (globalThis as unknown as { __tnTest: { setNow: (ms: number) => Promise<void> } }).__tnTest.setNow(now), FRIDAY_MORNING)
  await openTrades(two.page, { view: 'stay' })
  await expect(two.page.getByTestId('trades')).toContainText('$125')
  await two.page.getByTestId('book-switch').click()
  await expect(two.page.getByTestId('trades')).toContainText('$40')
  await expect.poll(() => two.page.evaluate(() => (JSON.parse(localStorage.getItem('tn.q.coach.1') ?? '{}') as { facts?: Array<{ text: string }> }).facts?.map((fact) => fact.text)), OVER).toEqual(['No trades at lunch.'])
  await two.page.getByTestId('tab-q').click()
  await expect(two.page.getByText('How was my week?').first()).toBeVisible(OVER)
  await one.quit()
  await two.quit()
})

test('a line written on one shows on the other: on its board, and in the very note it has open', async () => {
  const [one, two] = [await computer(), await computer()]
  await writeNote(one.page, ['shared', 'second line'])
  await link(one.page, two.page)
  await expect(notes(two.page)).toHaveCount(1)

  await notes(one.page).first().click()
  await one.page.keyboard.press('Control+End')
  await one.page.keyboard.press('Enter')
  await one.page.keyboard.type('from the first computer')
  await expect(notes(two.page).first()).toContainText('from the first computer', OVER)
  await expect(two.page.getByTestId('board')).toBeVisible()

  // Both have it open now; the caret of the second stays in its line.
  await notes(two.page).first().click()
  await editorBody(two.page).getByText('second line').click()
  await two.page.keyboard.press('End')
  await one.page.keyboard.press('Enter')
  await one.page.keyboard.type('while you look at it')
  await expect(editorBody(two.page)).toContainText('while you look at it', OVER)
  await two.page.keyboard.type(', here')
  await expect(editorBody(one.page)).toContainText('second line, here', OVER)
  await expect(focusView(one.page)).toBeVisible()
  await expect.poll(async () => linesOf((await stored(one.app))[0]), OVER).toEqual(['shared', 'second line, here', 'from the first computer', 'while you look at it'])
  await one.quit()
  await two.quit()
})

test('he writes on both at once in the same log: both keep every word', async () => {
  const [one, two] = [await computer(), await computer()]
  await writeNote(one.page, ['the log', 'start'])
  await link(one.page, two.page)
  await expect(notes(two.page)).toHaveCount(1)
  for (const { page } of [one, two]) {
    await notes(page).first().click()
    await page.keyboard.press('Control+End')
    await page.keyboard.press('Enter')
  }
  await Promise.all([one.page.keyboard.type('sweep of the lows at ten', { delay: 60 }), two.page.keyboard.type('gap held into lunch', { delay: 60 })])
  const both = ['gap held into lunch', 'start', 'sweep of the lows at ten', 'the log']
  for (const { app, page } of [one, two]) {
    await expect.poll(async () => linesOf((await stored(app))[0]).sort(), OVER).toEqual(both)
    for (const line of both) await expect(editorBody(page)).toContainText(line, OVER)
  }
  await one.quit()
  await two.quit()
})

test('today\u2019s log begun on both before they are linked is one log with the words of both', async () => {
  const [one, two] = [await computer(), await computer()]
  const begin = (app: ElectronApplication, text: string): Promise<void> =>
    app.evaluate((_electron, text) => {
      const { library, now } = (globalThis as unknown as { __tnTest: { library: { ensureSessionLog: (at: number) => { note: Note }; saveNote: (input: object) => unknown }; now: () => number } }).__tnTest
      const { note } = library.ensureSessionLog(now())
      library.saveNote({ id: note.id, expectedRevision: note.revision, content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] } })
    }, text)
  await begin(one.app, 'opened long')
  await begin(two.app, 'waiting for ten')
  await link(one.page, two.page)
  for (const { app, page } of [one, two]) {
    await expect.poll(async () => (await stored(app)).map((note) => linesOf(note).sort()), OVER).toEqual([['opened long', 'waiting for ten']])
    await expect(notes(page)).toHaveCount(1)
    await expect(notes(page).first()).toContainText('waiting for ten')
    await expect(notes(page).first()).toContainText('opened long')
  }
  await one.quit()
  await two.quit()
})

test('deleting on one puts it in Trash on the other', async () => {
  const [one, two] = [await computer(), await computer()]
  await writeNote(one.page, ['keep me'])
  await writeNote(one.page, ['throw me away'])
  await link(one.page, two.page)
  await expect(notes(two.page)).toHaveCount(2)
  await notes(one.page).filter({ hasText: 'throw me away' }).click({ button: 'right' })
  await one.page.getByRole('menuitem', { name: /Delete|Trash/ }).click()
  await expect(notes(two.page)).toHaveCount(1, OVER)
  expect(await inTrash(two.app)).toBe(1)
  await expect(notes(two.page).first()).toContainText('keep me')
  await one.quit()
  await two.quit()
})

test('stop and start again: nothing is lost, and what each wrote in between is on both', async () => {
  const one = await computer()
  let two = await computer()
  await writeNote(one.page, ['before'])
  await link(one.page, two.page)
  await openPanel(two.page)
  await two.page.getByTestId('sync').getByRole('button', { name: 'Stop syncing on this computer' }).click()
  await expect(two.page.getByTestId('sync').getByRole('button', { name: 'Bring them here' })).toBeVisible(OVER)
  await closePanel(two.page)
  await expect(notes(two.page)).toHaveCount(1)
  await writeNote(two.page, ['written while it was off'])
  await writeNote(one.page, ['written on the other'])
  await two.page.waitForTimeout(5000)
  expect(await byText(one.app, 'while it was off')).toBeUndefined()
  expect(await byText(two.app, 'on the other')).toBeUndefined()

  await openPanel(two.page)
  await two.page.getByTestId('sync').getByRole('button', { name: 'Bring them here' }).click()
  await closePanel(two.page)
  for (const { page } of [one, two]) await expect(notes(page)).toHaveCount(3, OVER)
  // Also after a restart it is on by itself.
  await two.quit()
  await writeNote(one.page, ['while the other was closed'])
  two = await computer(two.dataDir)
  await expect(notes(two.page).filter({ hasText: 'while the other was closed' })).toHaveCount(1, OVER)
  await one.quit()
  await two.quit()
})

test('the folder away: the app goes on, says so, and it goes over when it is back', async () => {
  const [one, two] = [await computer(), await computer()]
  await writeNote(one.page, ['before'])
  await link(one.page, two.page)
  renameSync(cloud, `${cloud}-away`)
  await writeNote(one.page, ['written without a cloud'])
  await openPanel(one.page)
  await expect(one.page.getByTestId('sync-trouble')).toHaveText("OneDrive can't be reached. What you write is safe on this computer and goes over when it's back.", OVER)
  await closePanel(one.page)
  renameSync(`${cloud}-away`, cloud)
  await expect(notes(two.page).filter({ hasText: 'written without a cloud' })).toHaveCount(1, OVER)
  await openPanel(two.page)
  await expect(status(two.page)).toHaveText(/^Same as your (other )?(PC|Mac)\.Last change from it: \d{1,2}:\d\d [AP]M\.$/)
  await one.quit()
  await two.quit()
})

test('the plan of the day with the caret in it on both: what each writes is in the box of the other', async () => {
  const [one, two] = [await computer(), await computer()]
  await writeNote(one.page, ['something'])
  await link(one.page, two.page)
  for (const { app, page } of [one, two]) {
    await app.evaluate((_electron, now) => (globalThis as unknown as { __tnTest: { setNow: (ms: number) => Promise<void> } }).__tnTest.setNow(now), FRIDAY_MORNING - 75 * 60_000)
    await openCalendar(page)
    await page.keyboard.press('Control+n')
    await page.getByTestId('day-plan').click()
  }
  await one.page.keyboard.type('long above the overnight high')
  // The box of the other takes it in once he has let go of it a while (state/sync.ts).
  await expect(two.page.getByTestId('day-plan')).toHaveValue('long above the overnight high', { timeout: 45_000 })
  await two.page.keyboard.press('Control+End')
  await two.page.keyboard.press('Enter')
  await two.page.keyboard.type('two losses and done')
  await expect(one.page.getByTestId('day-plan')).toHaveValue('long above the overnight high\ntwo losses and done', { timeout: 45_000 })
  await expect(two.page.getByTestId('day-plan')).toBeFocused()
  await one.quit()
  await two.quit()
})

test('a rule told to Q is known on the other, and forgotten there it is gone here; then both are quiet', async () => {
  const [one, two] = [await computer(), await computer()]
  await writeNote(one.page, ['something'])
  await link(one.page, two.page)
  const rules = (page: Page) => page.evaluate(() => (JSON.parse(localStorage.getItem('tn.q.coach.1') ?? '{}') as { facts?: Array<{ text: string }> }).facts?.map((fact) => fact.text) ?? [])
  await one.page.getByTestId('tab-q').click()
  await one.page.getByRole('textbox', { name: 'Message Q' }).fill('Remember that I wait for a retest.')
  await one.page.keyboard.press('Enter')
  await expect.poll(() => rules(two.page), OVER).toHaveLength(1)
  await two.page.getByTestId('tab-q').click()
  await expect(two.page.getByRole('article').filter({ hasText: 'I wait for a retest.' }).first()).toBeVisible(OVER)
  await two.page.getByRole('button', { name: 'Q settings' }).click()
  await two.page.getByRole('navigation', { name: 'Settings sections' }).getByRole('button', { name: 'Memory' }).click()
  await two.page.getByRole('button', { name: /^Forget / }).first().click()
  await expect.poll(() => rules(two.page)).toEqual([])
  await expect.poll(() => rules(one.page), OVER).toEqual([])

  // Nobody writes: neither sends anything, however long they look at each other.
  await one.page.waitForTimeout(6000)
  const files = (): string[] => readdirSync(cloud, { recursive: true, encoding: 'utf8' }).filter((path) => path.endsWith('.tnsync')).sort()
  const before = files()
  await one.page.waitForTimeout(6000)
  expect(files()).toEqual(before)
  await one.quit()
  await two.quit()
})
