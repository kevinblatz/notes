/**
 * Charts pasted in a note while he writes: a picture is never typed over, never lost because he
 * moved on, goes where the caret was, and comes into view. Opened bigger, it has its words under it.
 * And voice typing writes each word once.
 */
import type { ElectronApplication, Page } from '@playwright/test'
import { expect, test } from './fixtures'
import { clickEmptySpace, copyImageToClipboard, editorBody, focusView, makePng, notes, storedNotes } from './helpers'
import { launch, removeDataDir, type Launched } from './launch'
import { seedNote, setNow, today } from './photo-kit'

let ctx: Launched
test.beforeEach(async () => {
  ctx = await launch({ size: { width: 960, height: 1040 } })
})
test.afterEach(async () => {
  await ctx.quit()
  removeDataDir(ctx.dataDir)
})

/** The open note, block by block: its words, and a picture as [its width in pixels]. */
const blocks = (page: Page): Promise<string[]> =>
  page.evaluate(() => [...document.querySelectorAll('.focus-editor .ProseMirror > *')].map((el) => (el.querySelector('.image-node') || el.classList.contains('image-node') ? `[${el.querySelector('img')?.getAttribute('width')}]` : (el.textContent ?? ''))))
/** The stored notes the same way. */
const stored = async (app: ElectronApplication): Promise<string[][]> =>
  (await storedNotes(app)).map((note) =>
    ((note.content as { content?: Array<{ type: string; attrs?: { naturalWidth?: number }; content?: Array<{ text?: string }> }> }).content ?? []).map((node) => (node.type === 'noteImage' ? `[${node.attrs?.naturalWidth}]` : (node.content ?? []).map((part) => part.text ?? '').join('')))
  )
const chart = (app: ElectronApplication, width = 640, height = 360): Promise<void> => copyImageToClipboard(app, makePng(width, height, [40, 160, 150]))
const withChart = async (words: string): Promise<void> => {
  const { app, page } = ctx
  await chart(app)
  await clickEmptySpace(page)
  if (words) await page.keyboard.type(words)
  await page.keyboard.press('Control+v')
  await expect(page.locator('.image-node img')).toBeVisible()
}

test('Enter in a caption, then writing on: the words go under the chart', async () => {
  const { app, page } = ctx
  await withChart('entry')
  await page.locator('.image-node img').click()
  await page.locator('.image-caption').click()
  await page.keyboard.type('the entry at 0.79')
  await page.keyboard.press('Enter')
  await page.keyboard.type('held nicely')
  await expect.poll(() => blocks(page)).toEqual(['entry', '[640]', 'held nicely'])
  // Under this chart, wherever the caret was before.
  await editorBody(page).getByText('entry').click()
  await page.locator('.image-caption').click()
  await page.keyboard.press('Enter')
  await page.keyboard.type('from the retest')
  await page.keyboard.press('Control+Enter')
  await expect.poll(() => stored(app)).toEqual([['entry', '[640]', 'from the retest', 'held nicely']])
})

test('a chart first, then a title, Enter and the words; and a chart that is selected takes nothing pasted or typed', async () => {
  const { app, page } = ctx
  await withChart('')
  await page.locator('.focus-title').click()
  await page.keyboard.type('Friday')
  await page.keyboard.press('Enter')
  await page.keyboard.type('swept the low')
  await expect.poll(() => blocks(page)).toEqual(['[640]', 'swept the low'])

  await page.locator('.image-node img').click()
  await app.evaluate(({ clipboard }) => clipboard.writeText('from the chat'))
  await page.keyboard.press('Control+v')
  await expect.poll(async () => (await blocks(page)).slice(0, 2)).toEqual(['[640]', 'from the chat'])
  await page.locator('.image-node img').click()
  await chart(app, 500, 300)
  await page.keyboard.press('Control+v')
  await expect.poll(async () => (await blocks(page)).filter((block) => block.startsWith('['))).toEqual(['[640]', '[500]'])
})

test('a drawing edited and closed, then writing on: the drawing stays', async () => {
  const { page } = ctx
  const stroke = async (y: number): Promise<void> => {
    const box = (await page.getByTestId('drawing-space').boundingBox())!
    await page.mouse.move(box.x + 300, box.y + y)
    await page.mouse.down()
    await page.mouse.move(box.x + 500, box.y + y + 60, { steps: 5 })
    await page.mouse.up()
  }
  await clickEmptySpace(page)
  await page.keyboard.type('the range')
  await page.keyboard.press('Control+Shift+D')
  await expect(page.getByTestId('drawing-space')).toBeVisible()
  await stroke(200)
  await page.keyboard.press('Control+Enter')
  await expect(page.locator('.image-node')).toHaveCount(1)
  await page.locator('.image-node').hover()
  await page.locator('.image-edit').click()
  await expect(page.getByTestId('drawing-space')).toBeVisible()
  await stroke(300)
  await page.keyboard.press('Control+Enter')
  await expect(page.getByTestId('drawing-space')).toBeHidden()
  await page.keyboard.type('and again')
  await expect(editorBody(page)).toContainText('and again')
  await expect(page.locator('.image-node')).toHaveCount(1)
})

test('Backspace held down stops at a chart; pressed again it takes it', async () => {
  const { page } = ctx
  await withChart('swept the low')
  await page.keyboard.type('retst')
  // Down without up: every one after the first is a repeat, as a held key sends.
  for (let i = 0; i < 14; i++) await page.keyboard.down('Backspace')
  await page.keyboard.up('Backspace')
  expect((await blocks(page)).slice(0, 2)).toEqual(['swept the low', '[640]'])
  await page.keyboard.press('Backspace')
  await page.keyboard.press('Backspace')
  await expect(page.locator('.image-node')).toHaveCount(0)
})

test('paste a chart and log the note, leave it or quit at once: the chart is in it', async () => {
  const { app, page } = ctx
  /** A card grows when its chart is in: a click meant for the space below it would land on it. */
  const drawn = (count: number): Promise<void> => expect(notes(page).locator('.note-image img')).toHaveCount(count)
  await chart(app, 2560, 1440)
  await clickEmptySpace(page)
  await page.keyboard.type('logged at once')
  await page.keyboard.press('Control+v')
  await page.keyboard.press('Control+Enter')
  await expect(focusView(page)).toBeHidden()
  await drawn(1)
  // Only a chart, and Esc.
  await clickEmptySpace(page)
  await page.keyboard.press('Control+v')
  await page.keyboard.press('Escape')
  await expect(focusView(page)).toBeHidden()
  await expect.poll(async () => (await stored(app)).map((note) => note.filter(Boolean)).sort()).toEqual([['[2560]'], ['logged at once', '[2560]']])
  await drawn(2)

  await clickEmptySpace(page)
  await page.keyboard.type('and quit')
  await page.keyboard.press('Control+v')
  await ctx.quit()
  ctx = await launch({ dataDir: ctx.dataDir })
  expect((await stored(ctx.app)).map((note) => note.filter(Boolean))).toContainEqual(['and quit', '[2560]'])
})

test('paste a chart and keep typing: it goes in where the caret was, in order, as one step of undo', async () => {
  const { app, page } = ctx
  await clickEmptySpace(page)
  await page.keyboard.type('swept the high')
  for (const [width, height] of [[2560, 1440], [400, 300], [1280, 720]] as const) {
    await chart(app, width, height)
    await page.keyboard.press('Control+v')
  }
  await page.keyboard.type('waiting for the retest', { delay: 25 })
  await expect.poll(async () => (await blocks(page)).filter(Boolean)).toEqual(['swept the high', '[2560]', '[400]', '[1280]', 'waiting for the retest'])
  await page.waitForTimeout(700)

  // Words, a chart, words: each has its own step.
  await page.keyboard.press('Control+Enter')
  await chart(app)
  await clickEmptySpace(page)
  await page.keyboard.type('swept the low')
  await page.keyboard.press('Control+v')
  await expect(page.locator('.image-node')).toHaveCount(1)
  await page.keyboard.type('long')
  await page.keyboard.press('Control+z')
  await expect.poll(async () => (await blocks(page)).filter(Boolean)).toEqual(['swept the low', '[640]'])
  await page.keyboard.press('Control+z')
  await expect.poll(async () => (await blocks(page)).filter(Boolean)).toEqual(['swept the low'])
})

test('charts pasted one after another come into view, and the line being written keeps room under it', async () => {
  const { app, page } = ctx
  await clickEmptySpace(page)
  for (let i = 1; i <= 4; i++) {
    await chart(app, 1280, 720)
    await page.keyboard.press('Control+v')
    await expect(page.locator('.image-node img')).toHaveCount(i)
    await expect.poll(() => page.evaluate(() => {
      const picture = [...document.querySelectorAll('.focus-editor .image-node img')].at(-1)!.getBoundingClientRect()
      const seen = document.querySelector('.focus-scroll')!.getBoundingClientRect()
      return Math.round(((Math.min(picture.bottom, seen.bottom) - Math.max(picture.top, seen.top)) / picture.height) * 100)
    })).toBe(100)
  }
  for (let i = 0; i < 12; i++) {
    await page.keyboard.type(`line ${i}`)
    await page.keyboard.press('Enter')
  }
  await page.keyboard.type('the last')
  const room = await page.evaluate(() => document.querySelector('.focus-scroll')!.getBoundingClientRect().bottom - window.getSelection()!.getRangeAt(0).getBoundingClientRect().bottom)
  expect(room).toBeGreaterThan(80)
})

test('opened bigger, a chart has its words under it, each with its own time; they step along with it, scroll, and copy as words', async () => {
  const { app, page } = ctx
  await setNow(app, today(21, 30))
  const written = (type: string, text: string, at: number, attrs = {}) => ({ type, attrs, content: [{ type: 'paragraph', attrs: { writtenAt: at }, content: [{ type: 'text', text }] }] })
  await seedNote(app, page, 'made-up day', [
    { text: 'plan', at: today(8, 0) },
    { chart: 1, at: today(9, 40) },
    { text: 'swept the low', at: today(9, 41) },
    { node: { type: 'bulletList', content: [written('listItem', 'held the retest', today(9, 55)), written('listItem', 'out at the high', today(21, 5))] } },
    { node: { type: 'taskList', content: [written('taskItem', 'stop moved', today(21, 5), { checked: true })] } },
    { chart: 2, caption: '10:05:00 \u00b7 ES1! 1,234.25', at: today(10, 5) },
    ...Array.from({ length: 40 }, (_, i) => ({ text: `made-up line ${i + 1}`, at: today(10, 6) })),
    {},
    { text: 'nobody\u2019s', at: today(11, 0) }
  ])
  await page.reload()
  await page.waitForSelector('.app[data-ready="true"]')
  await notes(page).first().focus()
  await page.keyboard.press('Enter')
  await expect(page.locator('.image-node img')).toHaveCount(2)
  // The first chart copied and pasted at the end of the note, with other words.
  await page.locator('.image-node img').first().click()
  await page.keyboard.press('Control+c')
  await page.keyboard.press('Control+End')
  await page.keyboard.press('Control+v')
  await expect(page.locator('.image-node img')).toHaveCount(3)
  await page.keyboard.type('the same chart at night')

  const view = page.getByTestId('image-preview')
  const words = view.getByTestId('preview-words')
  const said = async (): Promise<string[]> => [`${await view.getByTestId('preview-count').innerText()}, ${await view.getByTestId('preview-when').allInnerTexts()}`, ...(await words.locator('.preview-word').allInnerTexts()).map((row) => row.replace(/\s*\n\s*/g, ' | '))]
  const first = ['1 of 3, 9:40 AM', 'swept the low | 9:41 AM', 'held the retest | 9:55 AM', 'out at the high | 9:05 PM', 'stop moved']
  await page.locator('.image-node img').last().dblclick()
  await expect.poll(said).toEqual(['3 of 3, 9:40 AM', 'the same chart at night | 9:30 PM'])
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('ArrowLeft')
  await expect.poll(said).toEqual(first)
  // As the note has them, to read here: the box is ticked and stays so.
  await expect(words.getByRole('checkbox')).toBeChecked()
  await expect(words.getByRole('checkbox')).toBeDisabled()
  // Close under the chart, from its left edge on.
  const [chartBox, wordsBox] = [(await view.locator('.viewer-picture').boundingBox())!, (await words.boundingBox())!]
  expect(wordsBox.y - (chartBox.y + chartBox.height)).toBeGreaterThan(2)
  expect(wordsBox.y - (chartBox.y + chartBox.height)).toBeLessThan(16)
  expect(Math.abs(wordsBox.x - chartBox.x)).toBeLessThan(16)

  // Marked and copied they are words, and letting go of the mouse closes nothing.
  const line = (await words.getByText('swept the low').boundingBox())!
  await page.mouse.move(line.x + 1, line.y + line.height / 2)
  await page.mouse.down()
  await page.mouse.move(line.x + 420, line.y + line.height / 2, { steps: 6 })
  await page.mouse.up()
  await expect(view).toBeVisible()
  await page.keyboard.press('Control+c')
  await expect.poll(() => app.evaluate(({ clipboard }) => clipboard.readText())).toContain('swept the low')

  // Long words scroll with the arrows, and start at their top each time.
  const under = view.locator('.viewer-under')
  const scrolled = (): Promise<number> => under.evaluate((el) => Math.round(el.scrollTop))
  await page.keyboard.press('ArrowRight')
  await expect(words).toContainText('made-up line 1')
  // A snapshot says its own clock; it is not said twice, and what stands apart is not here.
  expect((await said())[0]).toBe('2 of 3, ')
  await expect(words).not.toContainText('nobody')
  expect(await scrolled()).toBe(0)
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('ArrowDown')
  await expect.poll(scrolled).toBeGreaterThan(20)
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('ArrowRight')
  await expect(words).toContainText('made-up line 1')
  expect(await scrolled()).toBe(0)

  // Zoomed in, the words stay in sight at the foot, and the arrows move the chart.
  await page.keyboard.press('ArrowLeft')
  await expect.poll(said).toEqual(first)
  await page.keyboard.press('+')
  await page.keyboard.press('+')
  await expect(view.getByTestId('stage-frame')).toHaveAttribute('data-zoomed', 'true')
  await expect(words.getByText('swept the low')).toBeInViewport({ ratio: 1 })
  await page.keyboard.press('ArrowRight')
  expect((await said())[0]).toBe('1 of 3, 9:40 AM')
  await page.keyboard.press('0')
  // A click beside them closes it, as beside the chart.
  await expect(view.getByTestId('stage-frame')).not.toHaveAttribute('data-zoomed', 'true')
  await page.waitForTimeout(300)
  const beside = (await under.boundingBox())!
  await page.mouse.click(beside.x + beside.width - 24, beside.y + 6)
  await expect(view).toBeHidden()
})

test('opened bigger from a card: the chart he clicked, though the same one stands in the note twice', async () => {
  const { app, page } = ctx
  await seedNote(app, page, 'made-up day', [{ chart: 1 }, { text: 'in the morning' }, { text: 'and later' }])
  const again = await app.evaluate(() => {
    const { library } = (globalThis as unknown as { __tnTest: { library: { listLive: () => Array<{ content: { content: Array<Record<string, unknown>> } }> } } }).__tnTest
    return library.listLive()[0]!.content.content[0]!
  })
  await seedNote(app, page, 'the same twice', [{ node: again as never }, { text: 'in the morning' }, { node: again as never }, { text: 'at night' }])
  await page.reload()
  await page.waitForSelector('.app[data-ready="true"]')
  const card = notes(page).filter({ hasText: 'the same twice' })
  const words = page.getByTestId('preview-words')
  await card.locator('.note-image-zoom').nth(1).click()
  await expect(page.getByTestId('preview-count')).toHaveText('2 of 2')
  await expect(words).toHaveText('at night')
  await page.keyboard.press('ArrowLeft')
  await expect(words).toHaveText('in the morning')
  await page.keyboard.press('Escape')
  await card.locator('.note-image img').nth(1).click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Open bigger' }).click()
  await expect(words).toHaveText('at night')
})

/** One phrase through an input method (voice typing, the emoji panel, accents): it grows, then it is put in. */
async function compose(page: Page, steps: readonly string[]): Promise<void> {
  const cdp = await page.context().newCDPSession(page)
  for (const step of steps) {
    await cdp.send('Input.imeSetComposition', { text: step, selectionStart: step.length, selectionEnd: step.length })
    await page.waitForTimeout(60)
  }
  await cdp.send('Input.insertText', { text: steps.at(-1)! })
  await page.waitForTimeout(150)
}

test('voice typing writes each line once, and each keeps its time', async () => {
  const { app, page } = ctx
  await clickEmptySpace(page)
  await compose(page, ['sw', 'swept', 'swept the', 'swept the low'])
  await page.keyboard.press('Enter')
  await compose(page, ['lo', 'long', 'long from', 'long from the retest'])
  await page.keyboard.press('Enter')
  await compose(page, ['é'])
  await page.keyboard.type('tait')
  expect(await blocks(page)).toEqual(['swept the low', 'long from the retest', 'était'])
  await page.keyboard.press('Control+Enter')
  await expect.poll(() => stored(app)).toEqual([['swept the low', 'long from the retest', 'était']])
  const [note] = await storedNotes(app)
  const times = (note!.content as { content: Array<{ attrs?: { writtenAt?: number | null } }> }).content.map((line) => typeof line.attrs?.writtenAt)
  expect(times).toEqual(['number', 'number', 'number'])
})
