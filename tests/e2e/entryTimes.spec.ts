/**
 * When each entry of a note was written: the faint time beside it in the open note, read from the
 * app's clock (moved here with the test hooks). It is kept with the note through a restart,
 * Organize and a cut and paste, it is never part of the note's text, and the board shows only the
 * note's own stamps. Session log lines and snapshots carry the moment of their hotkey and, since
 * they start with their own clock, no second label. Writing from before times were kept is given
 * none when it is dragged, cut, copied or pasted.
 */
import type { ElectronApplication, Locator, Page } from '@playwright/test'
import { expect, test } from './fixtures'
import { clickEmptySpace, collectConsoleErrors, editorBody, focusView, makePng, noteByText, setAutocorrect } from './helpers'
import { freshDataDir, launch, removeDataDir, setWindowSize } from './launch'

interface Block {
  type: string
  attrs?: Record<string, unknown>
  content?: Block[]
  text?: string
}
interface StoredNote {
  plainText: string
  content: { content?: Block[] }
  extra: Record<string, unknown>
}
interface Handle {
  library: {
    listLive: () => StoredNote[]
    importImage: (input: { bytes: Uint8Array; name: string; width: number; height: number; preview: null }) => { id: string }
    createNote: (input: { id: string; title: string | null; content: unknown; tags: string[]; placement: { kind: 'row'; index: number } }) => unknown
  }
  shortcuts: { trigger: (id: string) => boolean }
  testHooks: { desktopSources: Array<{ id: string; name: string; png: string }> | null }
  setNow: (ms: number) => void
}

const SIZE = { width: 960, height: 1000 }

/** Today at this time on the computer's clock, as the app's clock will read it. */
function today(hours: number, minutes: number, seconds = 0): number {
  const now = new Date()
  return new Date(now.getFullYear(), now.getMonth(), now.getDate(), hours, minutes, seconds).getTime()
}

const setNow = (app: ElectronApplication, ms: number): Promise<void> =>
  app.evaluate((_electron, at) => (globalThis as unknown as { __tnTest: Handle }).__tnTest.setNow(at), ms)

/** Set the app's clock and press a hotkey in the same moment, so the time the press carries is known. */
const pressAt = (app: ElectronApplication, id: string, ms: number): Promise<boolean> =>
  app.evaluate(
    (_electron, input) => {
      const handle = (globalThis as unknown as { __tnTest: Handle }).__tnTest
      handle.setNow(input.ms)
      return handle.shortcuts.trigger(input.id)
    },
    { id, ms }
  )

/** Each entry of the stored note holding `text` with a time or a picture: its words (or "[picture]") and its time. */
const storedTimes = (app: ElectronApplication, text: string): Promise<Array<[string, number | null]>> =>
  app.evaluate((_electron, has) => {
    const note = (globalThis as unknown as { __tnTest: Handle }).__tnTest.library.listLive().find((one) => one.plainText.includes(has))!
    const out: Array<[string, number | null]> = []
    const walk = (blocks: Block[] | undefined): void => {
      for (const block of blocks ?? []) {
        const words = (block.content ?? []).map((child) => child.text ?? '').join('')
        if (block.type === 'noteImage') out.push(['[picture]', (block.attrs?.writtenAt as number | undefined) ?? null])
        else if (['paragraph', 'heading', 'codeBlock'].includes(block.type)) {
          if (words) out.push([words, (block.attrs?.writtenAt as number | undefined) ?? null])
        } else walk(block.content)
      }
    }
    walk(note.content.content)
    return out
  }, text)

/** The labels in the open note: the words of the entry each is beside (or "[picture]"), and what it says. */
const labels = (page: Page): Promise<Array<{ entry: string; day: string | null; time: string | null; title: string | null }>> =>
  editorBody(page).evaluate((root) =>
    Array.from(root.querySelectorAll('.entry-written')).map((label) => ({
      entry: label.closest('.image-node') ? '[picture]' : (label.closest('p, h1, h2, h3, pre')?.textContent ?? ''),
      day: label.getAttribute('data-day'),
      time: label.getAttribute('data-time'),
      title: label.getAttribute('title')
    }))
  )

/** Within the minute that starts at `ms`. */
const inMinute = (value: number | null, ms: number): boolean => value !== null && value >= ms && value < ms + 60_000

test('each entry shows the time it was written, faintly beside it; entries of one minute share it; it stays through a restart, Organize and a cut and paste', async () => {
  const dataDir = freshDataDir()
  let ctx = await launch({ dataDir, size: SIZE })
  let errors = await collectConsoleErrors(ctx.page)
  let { page, app } = ctx
  // The third line keeps a typed misspelling ("teh") for Organize to fix later, so fixing
  // spelling as it is typed is off here; autocorrect.spec.ts tests that.
  await setAutocorrect(page, false)

  await setNow(app, today(9, 41, 7))
  await clickEmptySpace(page)
  await page.keyboard.type('Drew the overnight range before the open.')
  await page.keyboard.press('Enter')
  await page.keyboard.type('Same minute, so it shares the label above.')
  await setNow(app, today(9, 43, 30))
  await page.keyboard.press('Enter')
  await page.keyboard.type('price came back to teh level after lunch')
  const lines = ['Drew the overnight range before the open.', 'Same minute, so it shares the label above.', 'price came back to teh level after lunch'] as const

  // The times are beside the text, never in it.
  await expect(editorBody(page).locator('p')).toHaveText(lines)
  expect(await editorBody(page).evaluate((root) => root.textContent)).toBe(lines.join(''))
  await expect.poll(() => labels(page)).toEqual([
    { entry: lines[0], day: null, time: '9:41 AM', title: expect.stringMatching(/^Written \w+, \w+ \d{1,2}, \d{4} at 9:41:\d\d AM/) },
    { entry: lines[2], day: null, time: '9:43 AM', title: expect.stringMatching(/^Written .* at 9:43:\d\d AM/) }
  ])
  // Small, in the margin left of the text, on the entry's first line.
  const place = await editorBody(page).evaluate((root) => {
    const label = root.querySelector('.entry-written')!
    const line = label.closest('p')!
    const at = label.getBoundingClientRect()
    const text = line.getBoundingClientRect()
    return {
      size: getComputedStyle(label, '::after').fontSize,
      inMargin: at.right <= text.left - 8 && at.left >= 0,
      onFirstLine: at.top >= text.top - 1 && at.bottom <= text.top + parseFloat(getComputedStyle(line).lineHeight) + 1
    }
  })
  expect(place).toEqual({ size: '10.5px', inMargin: true, onFirstLine: true })
  // A window too narrow for the margin: at the end of the entry's first line, still beside the words, not over them.
  await setWindowSize(app, page, 560, SIZE.height)
  const narrow = await editorBody(page).evaluate((root) => {
    const label = root.querySelector('.entry-written')!
    const line = label.closest('p')!
    const at = label.getBoundingClientRect()
    const text = line.getBoundingClientRect()
    const words = document.createRange()
    words.selectNodeContents(line.lastChild!)
    const first = words.getClientRects()[0]!
    return { atLineEnd: Math.abs(at.right - text.right) <= 1, clearOfWords: at.left >= first.right, onFirstLine: Math.abs(at.top - text.top) <= 1 }
  })
  expect(narrow).toEqual({ atLineEnd: true, clearOfWords: true, onFirstLine: true })
  // There too it takes the pointer, so hovering it gives the moment, and a click on it puts the
  // caret at the end of that line, as a click beside the words does.
  const label = editorBody(page).locator('.entry-written').first()
  const middle = await label.evaluate((time) => {
    const box = time.getBoundingClientRect()
    return { x: box.left + box.width / 2, y: box.top + box.height / 2 }
  })
  expect(await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.classList.contains('entry-written') ?? false, middle)).toBe(true)
  await page.mouse.move(middle.x, middle.y)
  expect(await label.evaluate((time) => time.matches(':hover'))).toBe(true)
  await page.mouse.click(middle.x, middle.y)
  const caret = await editorBody(page).evaluate((root) => {
    const selection = window.getSelection()!
    const line = root.querySelector(':scope > p')!
    const before = document.createRange()
    before.setStart(line, 0)
    before.setEnd(selection.focusNode!, selection.focusOffset)
    return { inLine: line.contains(selection.focusNode), offset: before.toString().length, collapsed: selection.isCollapsed }
  })
  expect(caret).toEqual({ inLine: true, offset: lines[0].length, collapsed: true })
  await setWindowSize(app, page, SIZE.width, SIZE.height)

  // Logged: the card shows the words and the note's own stamps, and no entry times.
  await page.keyboard.press('Control+Enter')
  await expect(focusView(page)).toBeHidden()
  const card = noteByText(page, lines[0])
  await expect(card.locator('.prose p')).toHaveText(lines)
  await expect(card.getByTestId('note-stamps')).toBeVisible()
  await expect(card.locator('.entry-written')).toHaveCount(0)
  // Stored with the note, from the app's clock.
  const stored = await storedTimes(app, lines[0])
  expect(stored.map(([words]) => words)).toEqual(lines)
  expect([inMinute(stored[0]![1], today(9, 41)), inMinute(stored[1]![1], today(9, 41)), inMinute(stored[2]![1], today(9, 43))]).toEqual([true, true, true])
  expect(errors).toEqual([])

  // ---- restart: the same times beside the same entries.
  await ctx.quit()
  ctx = await launch({ dataDir, size: SIZE })
  errors = await collectConsoleErrors(ctx.page)
  ;({ page, app } = ctx)
  await noteByText(page, lines[0]).locator('.prose p').first().click()
  await expect(focusView(page)).toBeVisible()
  await expect.poll(async () => (await labels(page)).map(({ entry, time }) => [entry, time])).toEqual([
    [lines[0], '9:41 AM'],
    [lines[2], '9:43 AM']
  ])

  // Organize fixes the words and keeps every time.
  await setNow(app, today(10, 5))
  await page.keyboard.press('Control+Shift+O')
  await expect(editorBody(page).locator('p').nth(2)).toHaveText('Price came back to the level after lunch.')
  await expect(page.locator('.save-status[data-state="saved"]')).toBeVisible()
  expect((await storedTimes(app, lines[0])).map(([, at]) => at)).toEqual(stored.map(([, at]) => at))

  // Cut the first line and paste it at the end: it keeps the time it was written, and its label goes with it.
  await editorBody(page).locator('p').first().click({ clickCount: 3 })
  await page.keyboard.press('Control+x')
  // The open space under the note continues writing at its end.
  const under = (await focusView(page).getByTestId('note-stamps').boundingBox())!
  await page.mouse.click(under.x + 100, under.y + under.height + 80)
  await page.keyboard.press('Enter')
  await page.keyboard.press('Control+v')
  await expect(editorBody(page).locator('p').last()).toHaveText(lines[0])
  await expect.poll(async () => (await labels(page)).map(({ entry, time }) => [entry, time])).toEqual([
    [lines[1], '9:41 AM'],
    ['Price came back to the level after lunch.', '9:43 AM'],
    [lines[0], '9:41 AM']
  ])
  await page.keyboard.press('Control+Enter')
  await expect(focusView(page)).toBeHidden()
  const moved = await storedTimes(app, lines[0])
  expect(moved.map(([words]) => words)).toEqual([lines[1], 'Price came back to the level after lunch.', lines[0]])
  expect(moved.map(([, at]) => at)).toEqual([stored[1]![1], stored[2]![1], stored[0]![1]])
  expect(errors).toEqual([])
  await ctx.quit()
  removeDataDir(dataDir)
})

test('a quick note and a chart snapshot keep the moment of their hotkey and show it once, by their own clock', async () => {
  const ctx = await launch({ size: SIZE })
  const { page, app } = ctx
  const errors = await collectConsoleErrors(page)
  const chart = makePng(1600, 900, [40, 160, 150]).toString('base64')
  await app.evaluate((_electron, png) => {
    ;(globalThis as unknown as { __tnTest: Handle }).__tnTest.testHooks.desktopSources = [{ id: 'window:42:0', name: 'ES1! 6,123.25 ▲ +0.35% Unnamed - Google Chrome', png }]
  }, chart)

  await pressAt(app, 'quickNote', today(10, 32, 14))
  await expect(page.getByTestId('quick-note')).toBeVisible()
  await page.keyboard.type('Swept the overnight low')
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('quick-note')).toBeHidden()
  await pressAt(app, 'snapshot', today(10, 35, 2))
  await expect.poll(async () => (await storedTimes(app, 'Swept the overnight low')).length).toBe(2)
  const [line, picture] = await storedTimes(app, 'Swept the overnight low')
  expect(line![0]).toBe('10:32:14 — Swept the overnight low')
  expect(picture![0]).toBe('[picture]')
  // The moment of each press, to the second its words show.
  expect([line![1]! - today(10, 32, 14), picture![1]! - today(10, 35, 2)].map((ms) => ms >= 0 && ms < 1000)).toEqual([true, true])

  // Open the log: the line and the picture say their time already, so neither gets a label.
  await noteByText(page, 'Swept the overnight low').locator('.prose p').first().click()
  await expect(focusView(page)).toBeVisible()
  await expect(page.locator('.focus-editor .image-node img')).toHaveCount(1)
  expect(await labels(page)).toEqual([])
  // A line written in the snapshot's minute shares its time; one written later gets its own.
  await setNow(app, today(10, 35, 40))
  await page.keyboard.press('Control+End')
  await page.keyboard.type('Waiting for the retest')
  await setNow(app, today(10, 41, 5))
  await page.keyboard.press('Enter')
  await page.keyboard.type('Long on the retest')
  await expect.poll(async () => (await labels(page)).map(({ entry, time }) => [entry, time])).toEqual([['Long on the retest', '10:41 AM']])
  await expect(editorBody(page).locator(':scope > p').first()).toHaveText('10:32:14 — Swept the overnight low')
  expect(errors).toEqual([])
  await ctx.quit()
  removeDataDir(ctx.dataDir)
})

test('writing from before times were kept keeps having none when it is dragged, cut and pasted, or copied into another note', async () => {
  const dataDir = freshDataDir()
  // A note written before times were kept: three lines and a picture, none with a time.
  const seeding = await launch({ dataDir, size: SIZE })
  await seeding.app.evaluate((_electron, png) => {
    const { library } = (globalThis as unknown as { __tnTest: Handle }).__tnTest
    const chart = library.importImage({ bytes: new Uint8Array(Buffer.from(png, 'base64')), name: 'old-chart.png', width: 320, height: 180, preview: null })
    const line = (text: string): Block => ({ type: 'paragraph', ...(text ? { content: [{ type: 'text', text }] } : {}) })
    const content = [line('Old plan line one'), line('Old plan line two'), line('Old plan line three'), { type: 'noteImage', attrs: { attachmentId: chart.id, width: 40, caption: '' } }, line(''), line('')]
    library.createNote({ id: 'note-old-lines-0001', title: null, content: { type: 'doc', content }, tags: [], placement: { kind: 'row', index: 0 } })
  }, makePng(320, 180, [200, 120, 40]).toString('base64'))
  await seeding.quit()
  const ctx = await launch({ dataDir, size: SIZE })
  const { page, app } = ctx
  const errors = await collectConsoleErrors(page)
  await setNow(app, today(9, 41, 12))
  await noteByText(page, 'Old plan line one').locator('.prose p').first().click()
  await expect(focusView(page)).toBeVisible()
  const line = (text: string): Locator => editorBody(page).locator(':scope > p', { hasText: text })
  const lastLine = (): Locator => editorBody(page).locator(':scope > p').last()
  const picture = page.locator('.focus-editor .image-node')
  /** The caret at the end of the note: the open space under it continues writing there. */
  const toEnd = async (): Promise<void> => {
    const under = (await focusView(page).getByTestId('note-stamps').boundingBox())!
    await page.mouse.click(under.x + 100, under.y + under.height + 80)
  }

  // Dragged with the mouse onto the empty last line.
  await line('Old plan line two').click({ clickCount: 3 })
  const from = (await line('Old plan line two').boundingBox())!
  const to = (await lastLine().boundingBox())!
  await page.mouse.move(from.x + 30, from.y + from.height / 2)
  await page.mouse.down()
  await page.mouse.move(to.x + 30, to.y + to.height / 2, { steps: 12 })
  await page.mouse.up()
  await expect(lastLine()).toHaveText('Old plan line two')
  // Cut and pasted on a new line at the end, and the picture after it.
  await line('Old plan line one').click({ clickCount: 3 })
  await page.keyboard.press('Control+x')
  await toEnd()
  await page.keyboard.press('Enter')
  await page.keyboard.press('Control+v')
  await expect(lastLine()).toHaveText('Old plan line one')
  await picture.locator('img').click()
  await expect(picture).toHaveClass(/is-selected/)
  await page.keyboard.press('Control+x')
  await expect(picture).toHaveCount(0)
  await toEnd()
  await page.keyboard.press('Control+v')
  await expect(picture.locator('img')).toHaveCount(1)
  expect(await labels(page)).toEqual([])
  // Copied into a new note, with a line written there.
  await line('Old plan line three').click({ clickCount: 3 })
  await page.keyboard.press('Control+c')
  await page.keyboard.press('Control+Enter')
  await expect(focusView(page)).toBeHidden()
  await clickEmptySpace(page)
  await expect(focusView(page)).toBeVisible()
  await page.keyboard.press('Control+v')
  await page.keyboard.press('Enter')
  await page.keyboard.type('A line written today')
  await expect.poll(async () => (await labels(page)).map(({ entry, time }) => [entry, time])).toEqual([['A line written today', '9:41 AM']])
  await page.keyboard.press('Control+Enter')
  await expect(focusView(page)).toBeHidden()

  expect(await storedTimes(app, 'Old plan line one')).toEqual([
    ['Old plan line three', null],
    ['Old plan line two', null],
    ['Old plan line one', null],
    ['[picture]', null]
  ])
  const copied = await storedTimes(app, 'A line written today')
  expect(copied.map(([words, at]) => [words, at === null ? null : inMinute(at, today(9, 41))])).toEqual([
    ['Old plan line three', null],
    ['A line written today', true]
  ])
  expect(errors).toEqual([])
  await ctx.quit()
  removeDataDir(dataDir)
})
