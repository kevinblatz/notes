/**
 * A chart pasted on a trade, a day or in the quick box goes where it was pasted, however soon he moves on.
 * One copied in a note brings the words under it there as its caption, and "Log as a trade" on a chart
 * of a note takes that chart with its words. The note stays as it is. Charts and words are made up.
 */
import type { Locator, Page } from '@playwright/test'
import { expect, test } from './fixtures'
import { copyHtmlToClipboard, copyImageToClipboard, focusView, makePng, noteByText } from './helpers'
import { launch, removeDataDir, type Launched } from './launch'
import { seedNote } from './photo-kit'
import { boxInput, dayRecord, FRIDAY_MORNING, logRows, openCalendar, openTrades, scoredTrade, seedJournal, storedDays, storedDraft, storedLog } from './trades-helpers'

let ctx: Launched
test.beforeEach(async () => {
  ctx = await launch({ size: { width: 960, height: 900 } })
  await ctx.app.evaluate((_electron, at) => (globalThis as unknown as { __tnTest: { setNow: (ms: number) => void } }).__tnTest.setNow(at), FRIDAY_MORNING)
})
test.afterEach(async () => {
  await ctx.quit()
  removeDataDir(ctx.dataDir)
})

const pasteChart = async (page: Page): Promise<void> => {
  await copyImageToClipboard(ctx.app, makePng(2560, 1440, [40, 160, 150]))
  await page.keyboard.press('Control+v')
}
const pictures = async (): Promise<Record<string, number>> => Object.fromEntries((await storedLog(ctx.app)).map((entry) => [entry.data.rawText.slice(0, 7), entry.data.shots.length]))
const trades = () => [
  scoredTrade('trade A one', 200, 20_000, { entryMin: 575, exitMin: 580 }),
  scoredTrade('trade B two', -100, -10_000, { entryMin: 600, exitMin: 605, loggedAt: FRIDAY_MORNING + 60_000 }),
  scoredTrade('trade C three', 100, 10_000, { entryMin: 630, exitMin: 635, loggedAt: FRIDAY_MORNING + 120_000 })
]

for (const [away, key] of [['the page closed', 'Escape'], ['the next trade', 'Alt+ArrowRight']] as const) {
  test(`pasted on a trade, then ${away} at once`, async () => {
    const { app, page } = ctx
    await seedJournal(app, trades())
    await openTrades(page)
    await logRows(page).filter({ hasText: 'trade B' }).click()
    await expect(page.getByTestId('entry-page')).toBeVisible()
    await pasteChart(page)
    await page.keyboard.press(key)
    await expect.poll(pictures).toEqual({ 'trade A': 0, 'trade B': 1, 'trade C': 0 })
    expect(await storedDraft(app)).toBeNull()
  })
}

test('pasted on a trade, then Quit at once', async () => {
  const { app, page } = ctx
  await seedJournal(app, trades())
  await openTrades(page)
  await logRows(page).filter({ hasText: 'trade B' }).click()
  await expect(page.getByTestId('entry-page')).toBeVisible()
  await pasteChart(page)
  await ctx.quit()
  ctx = await launch({ dataDir: ctx.dataDir })
  expect(await pictures()).toEqual({ 'trade A': 0, 'trade B': 1, 'trade C': 0 })
})

for (const [when, seed] of [['with trades', [scoredTrade('friday trade', 200, 20_000, { entryMin: 575, exitMin: 580 })]], ['before any trade', []]] as const) {
  test(`pasted on a day ${when}, then the day before at once`, async () => {
    const { app, page } = ctx
    await seedJournal(app, [dayRecord('2026-11-25', { rawText: 'Wednesday words' }), scoredTrade('a trade of Wednesday', 200, 20_000, { day: '2026-11-25' } as never), ...seed])
    await openCalendar(page)
    await page.keyboard.press('Control+n')
    await expect(page.getByTestId('day-box')).toBeVisible()
    await pasteChart(page)
    await page.keyboard.press('Alt+ArrowLeft')
    await expect.poll(async () => (await storedDays(app)).find((day) => day.data.day === '2026-11-27')?.data.shots.map((shot) => shot.role)).toEqual([seed.length > 0 ? 'chart' : 'morning'])
    expect((await storedDays(app)).find((day) => day.data.day === '2026-11-25')!.data.shots).toEqual([])
  })
}

test('words and a chart in the quick box, then Enter at once: the trade has the chart', async () => {
  const { app, page } = ctx
  await app.evaluate(() => (globalThis as unknown as { __tnTest: { shortcuts: { trigger: (id: string) => boolean } } }).__tnTest.shortcuts.trigger('logTrade'))
  await expect(boxInput(page, 'overlay')).toBeFocused()
  await page.keyboard.type('short mes 6104 after the sweep, stop 6110, out 6090')
  await pasteChart(page)
  await page.keyboard.press('Enter')
  await expect.poll(async () => (await storedLog(app)).map((entry) => entry.data.shots.length)).toEqual([1])
  expect(await storedDraft(app)).toBeNull()
})

// ---------------------------------------------------------------- out of a note

/** A moment of a day in November 2026 on Chicago's clock (CST). */
const at = (day: number, hour: number, minute: number): number => Date.UTC(2026, 10, day, hour + 6, minute)
/** A note of Wednesday with two charts and their words, written on through Friday. */
async function withNote(): Promise<{ id: string; charts: string[]; content: () => Promise<string> }> {
  const { app, page } = ctx
  const id = await seedNote(app, page, '11/25 trades', [
    { text: 'plan: one idea at a time', at: at(25, 8, 2) },
    { chart: 1, caption: 'the sweep', at: at(25, 8, 52) },
    { text: 'long mes at 6104 off the low', at: at(25, 8, 53) },
    { text: 'stop 6100', at: at(25, 8, 54) },
    {},
    { text: 'water', at: at(25, 9, 30) },
    { chart: 2, at: at(27, 9, 10) },
    {},
    { text: 'waiting on the retest', at: at(27, 9, 11) }
  ])
  const stored = (): Promise<{ content?: Array<{ attrs?: Record<string, unknown> }> }> =>
    app.evaluate((_electron, id) => (globalThis as unknown as { __tnTest: { library: { listLive: () => Array<{ id: string; content: { content?: Array<{ attrs?: Record<string, unknown> }> } }> } } }).__tnTest.library.listLive().find((note) => note.id === id)!.content, id)
  await page.reload()
  await expect(noteByText(page, '11/25 trades')).toBeVisible()
  return { id, charts: (await stored()).content!.flatMap((block) => (block.attrs?.attachmentId ? [String(block.attrs.attachmentId)] : [])), content: async () => JSON.stringify(await stored()) }
}
/** Whether a picture is on the clipboard. */
const copied = (): Promise<boolean> =>
  ctx.app.evaluate(async ({ clipboard }) => (await (clipboard as unknown as { read: () => Promise<Array<{ types: string[] }>> }).read()).some((item) => item.types.includes('image/png')))
/** Right-click, then one of the menu. A menu closes when what is under it scrolls: into sight first, and the scroll is over before the click. */
async function choose(target: Locator, name: string): Promise<void> {
  await target.scrollIntoViewIfNeeded()
  await target.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
  await target.click({ button: 'right' })
  await target.page().getByRole('menuitem', { name }).click()
}

test('a chart copied in a note brings its caption and its words to a trade and to a day, as its caption there; the note keeps them', async () => {
  const { app, page } = ctx
  await seedJournal(app, trades())
  const note = await withNote()
  const before = await note.content()
  // From its card, onto a trade.
  await copyHtmlToClipboard(app, '<p>other</p>', 'other')
  await choose(noteByText(page, '11/25 trades').locator('.note-image img').first(), 'Copy picture')
  await expect.poll(copied).toBe(true)
  await openTrades(page)
  await logRows(page).filter({ hasText: 'trade B' }).click()
  await expect(page.getByTestId('entry-page')).toBeVisible()
  await page.keyboard.press('Control+v')
  const onTrade = async (): Promise<unknown[]> => (await storedLog(app)).find((entry) => entry.data.rawText.startsWith('trade B'))!.data.shots.map(({ attachmentId, caption, width }) => ({ attachmentId, caption, width }))
  // The note's own picture, not a second copy of it.
  await expect.poll(onTrade).toEqual([{ attachmentId: note.charts[0], caption: 'the sweep · long mes at 6104 off the low · stop 6100', width: 1601 }])

  // With Ctrl+C in the open note, onto the day. The empty line between the chart and its words ends nothing.
  await page.keyboard.press('Escape')
  await page.getByTestId('tab-notes').click()
  await copyHtmlToClipboard(app, '<p>other</p>', 'other')
  await noteByText(page, '11/25 trades').focus()
  await page.keyboard.press('Enter')
  await focusView(page).locator('.image-node img').nth(1).click()
  await expect(focusView(page).locator('.ProseMirror')).toHaveClass(/ProseMirror-hideselection/)
  await page.keyboard.press('Control+c')
  await expect.poll(copied).toBe(true)
  await openCalendar(page)
  await page.keyboard.press('Control+n')
  await expect(page.getByTestId('day-box')).toBeVisible()
  await page.keyboard.press('Control+v')
  const onDay = async () => (await storedDays(app)).flatMap((day) => day.data.shots.map((shot) => [day.data.day, shot.attachmentId, shot.caption]))
  await expect.poll(onDay).toEqual([['2026-11-27', note.charts[1], 'waiting on the retest']])

  // Any other chart comes with no words, and the note is as it was.
  await pasteChart(page)
  await expect.poll(async () => (await onDay()).map(([, , caption]) => caption)).toEqual(['waiting on the retest', ''])
  expect(await note.content()).toBe(before)
})

test('Log as a trade on a chart of a note takes that chart and the words under it, on the day he put it in; anywhere else it takes the whole note', async () => {
  const { app, page } = ctx
  const note = await withNote()
  const before = await note.content()
  const made = async () => (await storedLog(app)).map(({ data }) => ({ day: data.day, words: data.rawText, charts: data.shots.map((shot) => shot.attachmentId), captions: data.shots.map((shot) => shot.caption), notes: data.noteIds }))
  // On its card.
  await choose(noteByText(page, '11/25 trades').locator('.note-image img').first(), 'Log as a trade')
  await expect(page.getByTestId('entry-page')).toBeVisible()
  const first = { day: '2026-11-25', words: 'long mes at 6104 off the low\nstop 6100', charts: [note.charts[0]], captions: ['the sweep'], notes: [note.id] }
  await expect.poll(made).toEqual([first])
  // Its words are read as any he types.
  await expect.poll(async () => (await storedLog(app)).map(({ data }) => [data.instrument, data.direction, data.entryPrice])).toEqual([['MES', 'long', 610_400]])

  // In the open note.
  await page.getByTestId('tab-notes').click()
  await noteByText(page, '11/25 trades').focus()
  await page.keyboard.press('Enter')
  await choose(focusView(page).locator('.image-node img').nth(1), 'Log as a trade')
  await expect(page.getByTestId('entry-page')).toBeVisible()
  const second = { day: '2026-11-27', words: 'waiting on the retest', charts: [note.charts[1]], captions: [''], notes: [note.id] }
  const each = async () => (await made()).sort((a, b) => a.words.length - b.words.length)
  await expect.poll(each).toEqual([second, first])

  // On its words, the note: it is open again as he comes back.
  await page.getByTestId('tab-notes').click()
  await choose(focusView(page).locator('.ProseMirror').getByText('water'), 'Log as a trade')
  await expect.poll(async () => (await each())[2]).toMatchObject({ words: expect.stringMatching(/^11\/25 trades\nplan: one idea at a time\n/), charts: note.charts })
  expect(await note.content()).toBe(before)
})
