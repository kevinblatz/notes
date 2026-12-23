/**
 * What he wrote that day, on the day itself (docs/trade-journal/DAY.md 5.3): the lines and pictures of
 * his notes with q on, and what he told Q at the chart, by the time; before the open in the place of a
 * plan he did not type; folded once they stand on the page of a trade out of his file. A picture and the
 * words under it are one row, here, around its trade and in what Q says. A trade without a
 * picture shows the one from his notes. "Nothing on this day yet." only when that is true. Every word,
 * price and picture is made up.
 */
import type { ElectronApplication, Locator, Page } from '@playwright/test'
import { ctMoment } from '@shared/bias/clock'
import { defaultJournalConfig } from '@shared/trades/defaults'
import type { EntryData } from '@shared/trades/types'
import { expect, test } from './fixtures'
import { copyImageToClipboard, focusView, makePng } from './helpers'
import { launch, removeDataDir, type Launched } from './launch'
import { blankEntry, fromFile, legOf, noSidewaysScroll, openCalendar, seedJournal, storedEntries, storedLog, tabNotes, tabTrades, viewTab, type JournalHandle } from './trades-helpers'

interface Handle extends JournalHandle {
  setNow: (ms: number) => void
  library: JournalHandle['library'] & {
    importImage: (input: { bytes: Uint8Array; name: string | null; width: number; height: number; preview: null }) => { id: string }
    db: { createNote: (input: unknown, extra?: Record<string, unknown>) => unknown }
  }
}

const ZONE = 'America/Chicago'
/** Wednesday 9 December 2026, and the days before it. */
const DAY = '2026-12-09'
const TUESDAY = '2026-12-08'
const MONDAY = '2026-12-07'
const FRIDAY = '2026-12-04'
const at = (hour: number, minute: number, day = DAY): number => ctMoment(day, hour * 60 + minute)

const live: Launched[] = []
test.afterEach(async () => {
  for (const ctx of live.splice(0)) {
    await ctx.quit()
    removeDataDir(ctx.dataDir)
  }
})

/** One line, or one picture (its colour), by the time he put it there; with no time, from before notes kept one. Without words, an empty line. */
type Piece = { at?: number; text: string } | { at: number; picture: [number, number, number] }
interface MadeNote {
  id: string
  title: string
  pieces: Piece[]
  extra?: Record<string, unknown>
}
/** Two empty lines under a picture: what follows is none of its words (shared/pictureWords.ts). */
const APART: Piece[] = [{ text: '' }, { text: '' }]
const NOTE = '00000000-0000-4000-8000-0000000000a1'
const LOG = '00000000-0000-4000-8000-0000000000a2'
const CHOP = '00000000-0000-4000-8000-0000000000a3'

/** The notes as he left them, there when the window opens. Gives the id of each picture by its place among them all. */
const seedNotes = (app: ElectronApplication, notes: MadeNote[]): Promise<string[]> =>
  app.evaluate(
    (_electron, made) => {
      const { library } = (globalThis as unknown as { __tnTest: Handle }).__tnTest
      const pictures: string[] = []
      for (const note of made) {
        const content = note.pieces.map((piece) => {
          const time = piece.at === undefined ? {} : { writtenAt: piece.at }
          if (!('png' in piece)) return { type: 'paragraph', attrs: time, ...(piece.text ? { content: [{ type: 'text', text: piece.text }] } : {}) }
          const { id } = library.importImage({ bytes: new Uint8Array(Buffer.from(piece.png, 'base64')), name: 'chart.png', width: 480, height: 270, preview: null })
          pictures.push(id)
          return { type: 'noteImage', attrs: { attachmentId: id, caption: '', width: null, ...time } }
        })
        library.db.createNote({ id: note.id, title: note.title, content: { type: 'doc', content }, tags: [], placement: { kind: 'row', index: 0 } }, note.extra)
      }
      return pictures
    },
    notes.map((note) => ({ ...note, pieces: note.pieces.map((piece) => ('picture' in piece ? { at: piece.at, png: makePng(480, 270, piece.picture).toString('base64') } : piece)) })) as Array<Omit<MadeNote, 'pieces'> & { pieces: Array<{ at?: number; text: string } | { at: number; png: string }> }>
  )

async function start(notes: MadeNote[], entries: EntryData[], now: number, size = { width: 960, height: 1100 }): Promise<Launched & { pictures: string[]; ids: string[] }> {
  const ctx = await launch({ size })
  live.push(ctx)
  await ctx.app.evaluate((_electron, ms) => (globalThis as unknown as { __tnTest: Handle }).__tnTest.setNow(ms), now)
  const pictures = await seedNotes(ctx.app, notes)
  const config = defaultJournalConfig(ZONE, now)
  const ids = await seedJournal(ctx.app, entries, { ...config, profile: { ...config.profile, clockChecked: true } })
  await ctx.page.reload()
  await openCalendar(ctx.page, { newJournalClock: ZONE })
  return { ...ctx, pictures, ids }
}
const cell = (page: Page, day: string): Locator => page.locator(`[data-testid="calendar-day"][data-day="${day}"]`)
const dayPage = (page: Page): Locator => page.getByTestId('day-page')
async function openDay(page: Page, day = DAY): Promise<Locator> {
  await cell(page, day).click()
  await expect(dayPage(page)).toBeVisible()
  return dayPage(page)
}
/** A list's rows as they read: "8:05 bias long"; a picture without words by its note. */
const rows = (list: Locator): Promise<string[]> =>
  list.getByTestId('day-note').evaluateAll((items) => items.map((item) => [item.querySelector('time')?.textContent, item.querySelector('img') ? '[picture]' : null, item.querySelector('.dn-words, .said-words')?.textContent?.trim()].filter(Boolean).join(' ')))
/** The words of the line the caret is in. */
const caretLine = (page: Page): Promise<string | null> => page.evaluate(() => window.getSelection()?.anchorNode?.parentElement?.closest('p')?.textContent ?? null)

/** A trade out of his file, at its own minutes in Chicago. */
const traded = (inMin: number, outMin: number, net: number): EntryData =>
  fromFile(blankEntry({ day: DAY, loggedAt: at(15, 0), entryMin: inMin, exitMin: outMin, instrument: 'MES', direction: 'long', contracts: 2, entryPrice: 700_000, exitPrice: 700_000 + net / 10, legs: [legOf(null, net)] }), undefined, ZONE)

const RED: [number, number, number] = [170, 60, 50]
const BLUE: [number, number, number] = [50, 70, 170]
const GREEN: [number, number, number] = [60, 140, 90]

test('a day he only wrote on: the calendar says so, its page has what he wrote, each line opens the note there, and q off takes it away', async () => {
  const { app, page } = await start(
    [
      { id: NOTE, title: '12/8 Trade notes', pieces: [{ at: at(8, 5, TUESDAY), text: 'bias long off the 4H gap' }, { at: at(8, 12, TUESDAY), picture: RED }, ...APART, { at: at(9, 40, TUESDAY), text: 'they took the low and never came back' }, { at: at(9, 40, TUESDAY), text: 'no clean retest, watching' }] },
      { id: LOG, title: 'Session log · Tue 8 Dec', pieces: [{ at: at(12, 41, TUESDAY), text: '12:41 — choppy, sitting on hands' }], extra: { sessionLog: TUESDAY } },
      { id: CHOP, title: '12/7 Trade notes', pieces: [{ at: at(14, 0, MONDAY), text: 'No trades today, all chop.' }] }
    ],
    [],
    at(9, 30)
  )
  // One dim word on the squares; nothing on a day he wrote nothing on, and the month counts what it did.
  await expect(cell(page, TUESDAY).getByTestId('calendar-day-wrote')).toHaveText('Notes')
  await expect(cell(page, MONDAY).getByTestId('calendar-day-wrote')).toHaveText('No trades')
  await expect(cell(page, FRIDAY).getByTestId('calendar-day-wrote')).toHaveCount(0)

  const day = await openDay(page, TUESDAY)
  await expect(day.getByTestId('day-empty')).toHaveCount(0)
  await expect(day).not.toContainText('Nothing on this day yet.')
  expect(await rows(day.getByTestId('day-early'))).toEqual(['8:05 bias long off the 4H gap', '8:12 [picture] 12/8 Trade notes'])
  const notes = day.getByTestId('day-notes')
  await expect(notes.getByRole('heading')).toHaveText('Your notes')
  expect(await rows(notes)).toEqual(['9:40 they took the low and never came back', '9:40 no clean retest, watching', '12:41 choppy, sitting on hands'])
  // The minute of the line above is not said again until he points at the row.
  const again = notes.getByTestId('day-note').nth(1).locator('time')
  await expect(again).toHaveCSS('opacity', '0')
  await notes.getByTestId('day-note').nth(1).hover()
  await expect(again).toHaveCSS('opacity', '1')
  expect(await noSidewaysScroll(page)).toEqual([])

  // Alt + arrows walk the days he wrote on too; the days between with nothing are passed by.
  await page.keyboard.press('Alt+ArrowLeft')
  await expect(day.getByTestId('day-notes')).toContainText('No trades today, all chop.')
  await page.keyboard.press('Alt+ArrowRight')
  await expect(notes).toContainText('choppy, sitting on hands')

  // A picture opens large by its corner, and is a way into the note, to write under it; a line opens its note there.
  await day.getByTestId('day-early').getByRole('button', { name: 'Open bigger' }).click()
  await expect(page.getByTestId('image-preview')).toBeVisible()
  await page.keyboard.press('Escape')
  await day.getByTestId('day-early').getByRole('button', { name: 'Write under this picture' }).click()
  await expect(focusView(page)).toBeVisible()
  await expect(page.getByTestId('image-preview')).toHaveCount(0)
  await page.keyboard.type('swept it first')
  await expect.poll(() => caretLine(page)).toBe('swept it first')
  await expect(page.locator('.focus-editor .node-noteImage + p')).toHaveText('swept it first')
  for (let i = 0; i < 'swept it first'.length; i++) await page.keyboard.press('Backspace')
  await tabTrades(page).click()
  await notes.getByRole('button', { name: 'no clean retest, watching' }).click()
  await expect(focusView(page)).toBeVisible()
  await expect.poll(() => caretLine(page)).toBe('no clean retest, watching')

  // Switched off, the note leaves the day and the calendar at once; the day's other lines stay.
  await focusView(page).getByRole('switch', { name: 'q', exact: true }).click()
  await tabTrades(page).click()
  await expect(day.getByTestId('day-early')).toHaveCount(0)
  await expect.poll(() => rows(notes)).toEqual(['12:41 choppy, sitting on hands'])
  await tabNotes(page).click()
  await focusView(page).getByRole('switch', { name: 'q', exact: true }).click()
  await tabTrades(page).click()
  await expect(day.getByTestId('day-early')).toBeVisible()
  // Nothing of his was made into a trade.
  expect(await storedEntries(app)).toEqual([])

  await page.keyboard.press('Escape')
  await openDay(page, FRIDAY)
  await expect(day.getByTestId('day-empty')).toHaveText('Nothing on this day yet.')
  await expect(day.getByTestId('day-notes')).toHaveCount(0)
})

test('a day with trades out of his file: his morning stands for the plan, the lines on the trades fold, and a trade shows the chart from his notes', async () => {
  const morning: Piece[] = [{ at: at(8, 5), text: 'bias long off the 4H gap' }]
  const { app, page, pictures, ids } = await start(
    [
      {
        id: NOTE,
        title: '12/9 Trade notes',
        pieces: [...morning, { at: at(8, 36), text: 'in off the retest' }, { at: at(8, 40), picture: RED }, { at: at(8, 43), text: 'gave back 6 pts' }, { at: at(11, 5), picture: BLUE }, ...APART, ...[0, 1, 2, 3, 4, 5, 6].map((n) => ({ at: at(13, 10 + n), text: `afternoon ${n + 1}` }))]
      }
    ],
    [traded(8 * 60 + 35, 8 * 60 + 41, 5_000), traded(11 * 60, 11 * 60 + 9, -2_500), traded(14 * 60 + 30, 14 * 60 + 33, 1_000)],
    at(15, 10)
  )
  const [first, second] = pictures
  const day = await openDay(page)
  expect(await rows(day.getByTestId('day-early'))).toEqual(['8:05 bias long off the 4H gap'])
  await expect(day.getByTestId('day-plan')).toHaveCount(0)

  // Under the box and the picture spot: what is on no trade's page, its first five; the rest on a click.
  const notes = day.getByTestId('day-notes')
  await expect(notes.getByTestId('day-note')).toHaveCount(5)
  await notes.getByTestId('day-notes-all').click()
  await expect(notes.getByTestId('day-note')).toHaveCount(7)
  const fold = notes.getByTestId('day-notes-on-trades')
  await expect(fold).toHaveText('4 lines on your trades')
  await expect(fold).toHaveAttribute('aria-expanded', 'false')
  await fold.click()
  expect((await rows(notes)).slice(0, 5)).toEqual(['8:36 in off the retest', '8:40 [picture] gave back 6 pts', '11:05 [picture] 12/9 Trade notes', '13:10 afternoon 1', '13:11 afternoon 2'])
  await fold.click()
  await expect(notes).not.toContainText('in off the retest')

  // The cards: each trade's own chart out of his notes; one with none near it has none. Every card is as high as another.
  const cards = day.getByTestId('day-card')
  const thumb = (n: number): Locator => cards.nth(n).getByTestId('day-card-shot')
  await expect(thumb(0)).toHaveAttribute('data-from', 'notes')
  await expect(thumb(0).locator('img')).toHaveAttribute('src', new RegExp(first!))
  await expect(thumb(1).locator('img')).toHaveAttribute('src', new RegExp(second!))
  await expect(thumb(2)).toHaveCount(0)
  const boxes = await cards.evaluateAll((all) => all.map((card) => Math.round(card.getBoundingClientRect().height)))
  expect(new Set(boxes).size).toBe(1)
  const lefts = await Promise.all([0, 1].map(async (n) => Math.round((await thumb(n).boundingBox())!.x)))
  expect(lefts[0]).toBe(lefts[1])
  // He wrote about two of them in his notes: nothing says that no trade has notes.
  await expect(day.getByTestId('day-nudge')).toHaveText('Go through them')

  // The trade's own page: the chart, with where it is from; a click opens the note there.
  await cards.first().getByTestId('day-card-open').click()
  const trade = page.getByTestId('entry-page')
  const stage = trade.getByTestId('entry-shot')
  await expect(stage.locator('img')).toHaveAttribute('src', new RegExp(first!))
  const from = trade.getByTestId('entry-shot-from')
  await expect(from).toHaveText('From your notes, 8:40')
  // His own picture on the trade takes its place, on the page and on the card.
  await copyImageToClipboard(app, makePng(640, 360, GREEN))
  await trade.focus()
  await page.keyboard.press('Control+v')
  await expect(from).toHaveCount(0)
  const own = async (): Promise<string | undefined> => (await storedLog(app)).find((entry) => entry.id === ids[0])!.data.shots[0]?.attachmentId
  await expect.poll(own).toBeTruthy()
  await expect(stage.locator('img')).toHaveAttribute('src', new RegExp((await own())!))
  await page.keyboard.press('Escape')
  await expect(thumb(0)).toHaveAttribute('data-from', 'trade')

  // The other trade's opens its note; as a picture on the Log too.
  await cards.nth(1).getByTestId('day-card-open').click()
  await expect(from).toHaveText('From your notes, 11:05')
  await from.click()
  await expect(focusView(page)).toBeVisible()
  await tabTrades(page).click()
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await viewTab(page, 'log').click()
  await page.getByTestId('log-layout-pictures').click()
  await expect(page.locator(`[data-testid="log-tile"][data-id="${ids[1]}"] img`)).toHaveAttribute('src', new RegExp(second!))
})

test('a picture and the words under it are one row on the day, around its trade and in what Q says; a line from after the entry stands where he wrote it', async () => {
  const { page } = await start(
    [
      {
        id: NOTE,
        title: '12/9 Trade notes',
        pieces: [{ at: at(8, 36), picture: RED }, { at: at(8, 37), text: 'long off the gap' }, { at: at(8, 44), text: 'added here' }, { at: at(15, 20), text: 'should have held it' }, ...APART, { at: at(13, 10), text: 'water, phone away' }]
      }
    ],
    [traded(8 * 60 + 40, 8 * 60 + 50, 5_000)],
    at(15, 40)
  )
  /** What the rows of a list say, piece by piece. */
  const said = (list: Locator): Promise<string[]> =>
    list.evaluateAll((items) => items.map((item) => [...item.querySelectorAll('time, img, .ni-lead, .dn-words, .notes-around-words, .q-notes-words')].map((one) => (one.tagName === 'IMG' ? '[picture]' : one.textContent!.trim())).join(' | ')))
  const day = await openDay(page)
  const notes = day.getByTestId('day-notes')
  // What is on the trade's page is folded: the line he wrote hours after it is not, and has its picture beside it.
  expect(await said(notes.getByTestId('day-note'))).toEqual(['13:10 | water, phone away', '15:20 | [picture] | 8:36 | should have held it'])
  const fold = notes.getByTestId('day-notes-on-trades')
  await expect(fold).toHaveText('3 lines on your trades')
  await fold.click()
  const whole = ['8:36 | [picture] | long off the gap | 8:37 | added here | 8:44 | should have held it | 15:20', '13:10 | water, phone away']
  expect(await said(notes.getByTestId('day-note'))).toEqual(whole)
  expect(await noSidewaysScroll(page)).toEqual([])
  // Opened large it has its words, as in the note.
  await notes.getByRole('button', { name: 'Open bigger' }).click()
  await expect(page.getByTestId('preview-words')).toContainText('should have held it')
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('image-preview')).toHaveCount(0)

  // Around the trade: before the entry what he wrote before it, and no more.
  await day.getByTestId('day-card').first().getByTestId('day-card-open').click()
  const around = page.getByTestId('notes-around-row')
  await expect(around.locator('.notes-around-place')).toHaveText(['before entry', 'in the trade'])
  expect(await said(around)).toEqual(['8:36 AM CT | [picture] | long off the gap | 8:37 AM CT', '8:44 AM CT | [picture] | 8:36 AM CT | added here'])
  expect(await noSidewaysScroll(page)).toEqual([])

  // Q lists the trade among them, so the line he wrote in it stands after it.
  await page.getByTestId('tab-q').click()
  await page.getByLabel('Message Q').fill('what happened today between 8:30 and 9:00')
  await page.getByLabel('Message Q').press('Enter')
  const answer = page.locator('.q-line:not(.you)').last().getByTestId('q-timeline-row')
  await expect(answer).toHaveCount(3)
  const [first, , last] = await said(answer)
  expect([first, last]).toEqual(['8:36 AM CT | [picture] | long off the gap | 8:37 AM CT', '8:44 AM CT | Under your 8:36 AM chart you wrote | [picture] | added here'])
  // Its picture opens large here too.
  await answer.last().getByRole('button', { name: 'Open picture' }).click()
  await expect(page.getByTestId('preview-words')).toContainText('added here')
  await page.keyboard.press('Escape')

  // With the note switched off nothing of it is anywhere: no words, and no picture beside them.
  await answer.last().getByRole('button', { name: 'Open note' }).click()
  await focusView(page).getByRole('switch', { name: 'q', exact: true }).click()
  await page.getByTestId('tab-q').click()
  await expect(answer.locator('.q-notes-gone')).toHaveText(['This note is no longer shared with Q.', 'This note is no longer shared with Q.', 'This note is no longer shared with Q.'])
  await expect(answer.locator('img, .ni-lead')).toHaveCount(0)
  await tabTrades(page).click()
  await expect(page.getByTestId('entry-page')).toBeVisible()
  await expect(page.getByTestId('notes-around')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(day).toBeVisible()
  await expect(notes).toHaveCount(0)
})

test('what he told Q at the chart stands on that day among his notes, and can be taken away and back', async () => {
  const { app, page } = await start([{ id: NOTE, title: '12/9 Trade notes', pieces: [{ at: at(8, 50), text: 'displacement up' }] }], [], at(9, 30))
  await page.getByTestId('tab-q').click()
  const input = page.getByLabel('Message Q')
  for (const words of ['Looking at an MES long after the sweep', "I'm in."]) {
    await input.fill(words)
    await input.press('Enter')
    await expect(page.locator('.q-bubble').last()).not.toContainText('…')
  }
  await tabTrades(page).click()
  const day = await openDay(page)
  const notes = day.getByTestId('day-notes')
  await expect.poll(() => rows(notes)).toEqual(['8:50 displacement up', '9:30 Looking at an MES long after the sweep to Q', "9:30 I'm in. to Q"])
  expect(await storedLog(app)).toHaveLength(0)

  const told = notes.getByTestId('said-to-q')
  await told.first().click()
  await page.getByRole('menuitem', { name: 'Remove' }).click()
  await expect(told).toHaveCount(1)
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(told).toHaveCount(2)
  await expect(told.first()).toContainText('Looking at an MES long')
})

test('a setup he tells Q he passes on is on his calendar at once, once: Undo takes it back whole, and his words in the evening go onto the one that is there', async () => {
  const { app, page } = await start([], [], at(9, 36))
  const setNow = (ms: number): Promise<void> => app.evaluate((_electron, to) => (globalThis as unknown as { __tnTest: Handle }).__tnTest.setNow(to), ms)
  await page.getByTestId('tab-q').click()
  const input = page.getByLabel('Message Q')
  const reply = page.locator('.q-line:not(.you)').last()
  const say = async (words: string, answer: string): Promise<void> => {
    await input.fill(words)
    await input.press('Enter')
    await expect(reply).toContainText(answer)
  }
  await say('Looking at an MNQ short off the London high', 'Idea · MNQ short')
  const pass = 'I’m passing on it, no shift yet'
  await say(pass, 'Saved as “Didn’t take it” in Trades.')
  await expect(reply).toContainText('MNQ short at 9:36')
  expect(await storedLog(app)).toHaveLength(1)
  await reply.getByRole('button', { name: 'Undo' }).click()
  await expect(reply).toContainText('Removed this change from Trades.')
  expect(await storedLog(app)).toHaveLength(0)

  // The idea is open again; this time it stays.
  await say(pass, 'Saved as “Didn’t take it” in Trades.')
  await reply.getByRole('button', { name: 'View trade' }).click()
  const trade = page.getByTestId('entry-page')
  await expect(trade).toBeVisible()
  // His words are the setup's own: not a second time as notes around it.
  await expect(trade.getByTestId('said-to-q')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await tabTrades(page).click()
  await openCalendar(page)
  const day = (await dayPage(page).isVisible()) ? dayPage(page) : await openDay(page)
  const cards = day.getByTestId('day-card')
  await expect(cards).toHaveCount(1)
  await expect(cards).toContainText('MNQ')
  await expect(cards.getByTestId('day-card-mark')).toHaveText('missed')
  await expect(day.getByTestId('said-to-q')).toHaveCount(0)

  await setNow(at(15, 40))
  await day.getByTestId('day-box').click()
  await page.keyboard.type('skipped the short off the london high, scared')
  await page.keyboard.press('Enter')
  await expect.poll(async () => (await storedLog(app)).map(({ data }) => data.rawText)).toEqual([`Looking at an MNQ short off the London high\n${pass}\n\nskipped the short off the london high, scared`])
  await expect(cards).toHaveCount(1)
  expect((await storedLog(app))[0]!.data).toMatchObject({ missed: true, instrument: 'MNQ', direction: 'short', entryMin: 9 * 60 + 36, outcome: null, contracts: null })
})
