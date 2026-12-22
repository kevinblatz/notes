/**
 * Charts pasted in a note while he writes: a picture is never typed over, never lost because he
 * moved on, goes where the caret was, and comes into view. And voice typing writes each word once.
 */
import type { ElectronApplication, Page } from '@playwright/test'
import { expect, test } from './fixtures'
import { clickEmptySpace, copyImageToClipboard, editorBody, focusView, makePng, storedNotes } from './helpers'
import { launch, removeDataDir, type Launched } from './launch'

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
  await chart(app, 2560, 1440)
  await clickEmptySpace(page)
  await page.keyboard.type('logged at once')
  await page.keyboard.press('Control+v')
  await page.keyboard.press('Control+Enter')
  await expect(focusView(page)).toBeHidden()
  // Only a chart, and Esc.
  await clickEmptySpace(page)
  await page.keyboard.press('Control+v')
  await page.keyboard.press('Escape')
  await expect(focusView(page)).toBeHidden()
  await expect.poll(async () => (await stored(app)).map((note) => note.filter(Boolean)).sort()).toEqual([['[2560]'], ['logged at once', '[2560]']])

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
