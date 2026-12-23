/**
 * The keyboard and the pictures of an open note: what he types belongs in the note whatever he
 * clicked before, tags are quick to add and to take back, a picture goes where he pastes it, and
 * comes out again for any other app; a chart can be drawn on and stays as it was.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { ElectronApplication, Locator, Page } from '@playwright/test'
import { expect, test } from './fixtures'
import { clickEmptySpace, copyHtmlToClipboard, copyImageToClipboard, editorBody, focusView, makePaintedPng, makePng, noteByText, notes, readPng, storedNotes, writeNote } from './helpers'
import { launch, type Launched } from './launch'

const RED = makePng(640, 360, [220, 60, 60])
const BLUE = makePng(480, 300, [60, 60, 220])
/** Dark with a light corner, so that a copy of it can be told from any other. */
const CHART = makePaintedPng(800, 450, (x, y) => (x < 80 && y < 40 ? [240, 240, 240] : [18, 24, 32]))

let ctx: Launched
test.beforeEach(async () => {
  ctx = await launch({ size: { width: 960, height: 1000 } })
})
test.afterEach(async () => {
  await ctx.quit()
})

const lines = (page: Page): Promise<string[]> =>
  editorBody(page).evaluate((root) =>
    Array.from(root.children)
      .map((child) => (child.matches('.image-node') || child.querySelector('.image-node') ? `[${child.querySelector<HTMLInputElement>('.image-caption')?.value ?? ''}]` : (child.textContent ?? '')))
      .filter((line, index, all) => line !== '' || index < all.length - 1)
  )
const pictures = (page: Page): Locator => page.locator('.focus-editor .image-node')
const chips = (page: Page): Locator => page.locator('.tag-row .tag-chip')
const menu = (page: Page): Locator => page.locator('.popover .menu-item')

async function newNote(page: Page): Promise<void> {
  await clickEmptySpace(page)
  await expect(focusView(page)).toBeVisible()
}

async function paste(app: ElectronApplication, page: Page, png: Buffer, count: number): Promise<void> {
  await copyImageToClipboard(app, png)
  await page.keyboard.press('Control+v')
  await expect(pictures(page)).toHaveCount(count)
}

/** A menu closes when what is under it scrolls: into sight first, and the scroll is over before the click. */
async function rightClick(page: Page, target: Locator): Promise<void> {
  await target.scrollIntoViewIfNeeded()
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
  await target.click({ button: 'right' })
}

async function log(page: Page): Promise<void> {
  await page.keyboard.press('Control+Enter')
  await expect(focusView(page)).toBeHidden()
}

/** What the clipboard holds: its types, and the picture on it. */
const clipboardPicture = (app: ElectronApplication): Promise<{ types: string[]; png: string | null }> =>
  app.evaluate(async ({ clipboard }) => {
    const items = (await (clipboard as unknown as { read: () => Promise<Array<{ types: string[]; getType: (type: string) => Promise<Blob> }>> }).read()) ?? []
    const types = items.flatMap((item) => [...item.types])
    const held = items.find((item) => item.types.includes('image/png'))
    return { types, png: held ? Buffer.from(await (await held.getType('image/png')).arrayBuffer()).toString('base64') : null }
  })

const attachments = (): string[] => readdirSync(join(ctx.dataDir, 'library', 'attachments'))

test('a click on q, a picture’s button or a tag never takes his words: the next letters go into the note', async () => {
  const { page } = ctx
  await newNote(page)
  await page.keyboard.type('long from the low')

  // The q switch: a space after it would have flipped it back.
  const q = page.getByTestId('q-switch')
  const was = await q.getAttribute('aria-checked')
  await q.click()
  await page.keyboard.type(' and held')
  await expect(q).not.toHaveAttribute('aria-checked', was!)
  expect(await lines(page)).toEqual(['long from the low and held'])

  // A tag added with Enter, the field left empty with Esc: the note has the keyboard again.
  await page.locator('.tag-row').getByRole('button', { name: 'Add tag' }).click()
  await page.keyboard.type('Setups')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Escape')
  await page.keyboard.type(', out at 2R')
  await expect(chips(page)).toHaveText(['Setups'])
  // Taken off with the mouse: typing goes on where it was.
  await page.getByRole('button', { name: 'Remove tag Setups' }).click()
  await page.keyboard.type('.')
  await expect(chips(page)).toHaveCount(0)
  expect(await lines(page)).toEqual(['long from the low and held, out at 2R.'])

  // A button he clicked has no use for letters, Enter or Backspace either.
  await page.getByRole('button', { name: 'Hide formatting' }).click()
  await page.keyboard.press('Enter')
  await page.keyboard.type('flat now')
  expect(await lines(page)).toEqual(['long from the low and held, out at 2R.', 'flat now'])

  // Tab he did not mean stays in his words; in a list it moves the line in.
  await page.keyboard.press('Tab')
  await page.keyboard.type('!')
  expect((await lines(page)).at(-1)).toBe('flat now!')
  // Shift+Tab still leaves the text, and a button reached that way keeps its keys.
  await page.keyboard.press('Shift+Tab')
  expect(await editorBody(page).evaluate((element) => element.contains(document.activeElement))).toBe(false)
})

test('tags: typing narrows the known ones, Enter takes the first, and Ctrl+Z puts back the last change', async () => {
  const { page, app } = ctx
  await newNote(page)
  await page.keyboard.type('sized down after two losses')
  const add = page.locator('.tag-row').getByRole('button', { name: 'Add tag' })
  const suggestions = page.locator('.tag-row .tag-suggestion')
  await add.click()
  await page.keyboard.type('jo')
  await expect(suggestions).toHaveText(['Journal'])
  await expect(suggestions.first()).toHaveClass(/is-next/)
  await page.keyboard.press('Enter')
  await expect(chips(page)).toHaveText(['Journal'])
  // Words no tag starts with are a tag of their own.
  await page.keyboard.type('patience')
  await expect(suggestions).toHaveCount(0)
  await page.keyboard.press('Enter')
  await expect(chips(page)).toHaveText(['Journal', 'patience'])
  // Taken back from the field itself, which is still open; typed again.
  await page.keyboard.press('Control+z')
  await expect(chips(page)).toHaveText(['Journal'])
  await page.keyboard.type('patience')
  await page.keyboard.press('Enter')
  await expect(chips(page)).toHaveText(['Journal', 'patience'])
  await page.keyboard.press('Enter')

  // The last change comes back with Ctrl+Z, once; the words only after that.
  await page.getByRole('button', { name: 'Remove tag Journal' }).click()
  await expect(chips(page)).toHaveText(['patience'])
  await page.keyboard.press('Control+z')
  await expect(chips(page)).toHaveText(['Journal', 'patience'])
  expect(await lines(page)).toEqual(['sized down after two losses'])
  await page.getByRole('button', { name: 'Remove tag patience' }).click()
  // Words typed within half a second of each other are one step.
  await page.waitForTimeout(700)
  await page.keyboard.type(' today')
  await page.keyboard.press('Control+z')
  await expect(chips(page)).toHaveText(['Journal'])
  expect(await lines(page)).toEqual(['sized down after two losses'])
  await log(page)
  expect((await storedNotes(app))[0]!.tags).toEqual(['Journal'])
})

test('a chart pasted in the title or a caption goes in the note; a picture copied with its address is a picture', async () => {
  const { page, app } = ctx
  await newNote(page)
  await page.keyboard.type('swept the low')
  await page.locator('.focus-title').click()
  await page.keyboard.type('Thursday')
  await paste(app, page, RED, 1)
  await expect(page.locator('.focus-title')).toHaveValue('Thursday')
  expect(await lines(page)).toEqual(['[]', '', '', 'swept the low'])

  await pictures(page).first().locator('img').click()
  await page.locator('.image-caption').fill('the entry')
  await page.locator('.image-caption').click()
  await paste(app, page, BLUE, 2)
  expect(await lines(page)).toEqual(['[the entry]', '[]', '', '', 'swept the low'])

  // As a browser copies a picture: the picture, a page with nothing but it, and its address.
  await editorBody(page).locator('p').last().click()
  await app.evaluate(async ({ clipboard, ClipboardItem }, base64) => {
    clipboard.clear()
    await clipboard.write([
      new ClipboardItem({
        'image/png': new Blob([Buffer.from(base64, 'base64')], { type: 'image/png' }),
        'text/html': '<img src="https://example.com/chart.png">',
        'text/plain': 'https://example.com/chart.png'
      })
    ])
  }, CHART.toString('base64'))
  await page.keyboard.press('Control+v')
  await expect(pictures(page)).toHaveCount(3)
  // Words of a page with a picture of them stay words.
  await editorBody(page).locator('p').last().click()
  await copyHtmlToClipboard(app, '<p>held the retest</p>', 'held the retest')
  await page.keyboard.press('Control+v')
  await expect(editorBody(page)).toContainText('held the retest')
  await expect(pictures(page)).toHaveCount(3)
})

test('a picture comes out of a note: copy, save, open bigger; pasted again it is the same one', async () => {
  const { page, app } = ctx
  await newNote(page)
  await page.keyboard.type('first note')
  await paste(app, page, CHART, 1)
  await pictures(page).first().locator('img').click()
  await page.locator('.image-caption').fill('4H context')
  const stored = attachments().length
  await copyHtmlToClipboard(app, '<p>other</p>', 'other')

  // Ctrl+C on the chosen picture: the picture, pixel for pixel, and nothing else.
  await page.waitForTimeout(600) // not a double click
  await pictures(page).first().locator('img').click()
  await expect(editorBody(page)).toHaveClass(/ProseMirror-hideselection/)
  await page.keyboard.press('Control+c')
  await expect.poll(async () => (await clipboardPicture(app)).png).not.toBeNull()
  const copied = await clipboardPicture(app)
  expect(copied.types).toEqual(['image/png'])
  const out = readPng(Buffer.from(copied.png!, 'base64'))
  expect([out.width, out.height, out.rgbAt(5, 5), out.rgbAt(400, 300)]).toEqual([800, 450, [240, 240, 240], [18, 24, 32]])
  await log(page)

  // Pasted into another note, it has its caption and is not stored twice.
  await newNote(page)
  await page.keyboard.type('second note')
  await page.keyboard.press('Control+v')
  await expect(pictures(page)).toHaveCount(1)
  expect(await lines(page)).toEqual(['second note', '[4H context]'])
  expect(attachments()).toHaveLength(stored)
  // The same chart a minute later, one candle further, is a picture of its own.
  await copyImageToClipboard(app, makePaintedPng(800, 450, (x, y) => (x < 80 && y < 40 ? [240, 240, 240] : x === 700 && y > 200 && y < 210 ? [60, 200, 90] : [18, 24, 32])))
  await page.keyboard.press('Control+v')
  await expect(pictures(page)).toHaveCount(2)
  expect(await lines(page)).toEqual(['second note', '[4H context]', '[]'])
  expect(attachments().length).toBeGreaterThan(stored)

  // Right-click on it.
  await rightClick(page, pictures(page).first().locator('img'))
  await expect(menu(page).first()).toBeVisible()
  expect((await menu(page).allInnerTexts()).map((text) => text.split('\n')[0]).slice(0, 5)).toEqual(['Open bigger', 'Copy picture', 'Save picture as', 'Draw on this', 'Cut'])
  const target = join(ctx.dataDir, 'saved.png')
  const names = await app.evaluate(({ dialog }, filePath) => {
    const asked: string[] = []
    ;(globalThis as unknown as { __asked: string[] }).__asked = asked
    dialog.showSaveDialog = (async (_win: unknown, options: { defaultPath: string }) => {
      asked.push(options.defaultPath)
      return { canceled: false, filePath }
    }) as unknown as typeof dialog.showSaveDialog
    return asked
  }, target)
  expect(names).toEqual([])
  await menu(page).filter({ hasText: 'Save picture as' }).click()
  await expect(page.locator('.toast')).toContainText('Picture saved')
  expect(existsSync(target)).toBe(true)
  const saved = readPng(readFileSync(target))
  expect([saved.width, saved.height, saved.rgbAt(5, 5)]).toEqual([800, 450, [240, 240, 240]])
  expect((await app.evaluate(() => (globalThis as unknown as { __asked: string[] }).__asked))[0]).toMatch(/4H context\.png$/)
  // Cut is for the picture under the pointer, not for what is chosen.
  await rightClick(page, pictures(page).nth(1).locator('img'))
  await menu(page).filter({ hasText: 'Cut' }).click()
  await expect(pictures(page)).toHaveCount(1)
  expect(await lines(page)).toEqual(['second note', '[4H context]'])
  await log(page)

  // The same on a card, and in the viewer.
  await rightClick(page, noteByText(page, 'second note').locator('.note-image img').first())
  await expect(menu(page).first()).toHaveText(/Open bigger/)
  await copyHtmlToClipboard(app, '<p>other</p>', 'other')
  await menu(page).filter({ hasText: 'Copy picture' }).click()
  await expect.poll(async () => (await clipboardPicture(app)).png).not.toBeNull()
  await copyHtmlToClipboard(app, '<p>other</p>', 'other')
  await noteByText(page, 'second note').locator('.note-image-button').first().click()
  await expect(page.getByRole('button', { name: 'Save picture as' })).toBeVisible()
  await page.keyboard.press('Control+c')
  await expect.poll(async () => (await clipboardPicture(app)).png).not.toBeNull()
})

test('a note’s charts open as a set, from the note and from its card; one dropped on a card goes into that note', async () => {
  const { page, app } = ctx
  await newNote(page)
  await page.keyboard.type('three charts')
  await paste(app, page, RED, 1)
  await paste(app, page, BLUE, 2)
  await paste(app, page, CHART, 3)
  const count = page.getByTestId('preview-count')
  await pictures(page).nth(1).locator('img').dblclick()
  await expect(count).toHaveText('2 of 3')
  await page.keyboard.press('ArrowRight')
  await expect(count).toHaveText('3 of 3')
  await page.keyboard.press('Escape')
  await expect(count).toHaveCount(0)
  await log(page)
  await notes(page).first().locator('.note-image-button').first().click()
  await expect(count).toHaveText('1 of 3')
  await page.keyboard.press('Escape')

  await writeNote(page, ['the other note'])
  const box = (await noteByText(page, 'the other note').boundingBox())!
  await page.evaluate(
    ({ x, y, base64 }) => {
      const transfer = new DataTransfer()
      transfer.items.add(new File([Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))], 'dropped.png', { type: 'image/png' }))
      const at = document.elementFromPoint(x, y)!
      for (const type of ['dragover', 'drop']) at.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, dataTransfer: transfer }))
    },
    { x: box.x + 60, y: box.y + box.height / 2, base64: RED.toString('base64') }
  )
  await expect(focusView(page)).toBeVisible()
  await expect(pictures(page)).toHaveCount(1)
  expect(await lines(page)).toEqual(['the other note', '[]'])
  await log(page)
  await expect(notes(page)).toHaveCount(2)
})

test('Draw on this: the chart lies under the ink, a copy with both goes in under it, and the chart stays as it was', async () => {
  const { page, app } = ctx
  await newNote(page)
  await page.keyboard.type('range high')
  await paste(app, page, CHART, 1)
  await page.waitForTimeout(700)
  await page.keyboard.type('after it')
  const before = readFileSync(join(ctx.dataDir, 'library', 'attachments', attachments()[0]!))
  await pictures(page).first().hover()
  await page.getByRole('button', { name: 'Draw on this' }).click()
  const ink = page.getByTestId('drawing-ink')
  await expect(ink).toBeVisible()
  const under = page.locator('.draw-under')
  await expect(under).toBeVisible()
  const sheet = (await under.boundingBox())!
  // A line across the middle of the chart.
  const y = sheet.y + sheet.height / 2
  await page.mouse.move(sheet.x + sheet.width * 0.25, y)
  await page.mouse.down()
  await page.mouse.move(sheet.x + sheet.width * 0.75, y, { steps: 12 })
  await page.mouse.up()
  await page.keyboard.press('Control+Enter')
  await expect(ink).toHaveCount(0)
  await expect(pictures(page)).toHaveCount(2)
  expect(await lines(page)).toEqual(['range high', '[]', '[]', 'after it'])
  await log(page)

  const content = (await storedNotes(app))[0]!.content as { content: Array<{ type: string; attrs?: { attachmentId: string; naturalWidth: number; naturalHeight: number; drawing?: unknown } }> }
  const [original, marked] = content.content.filter((block) => block.type === 'noteImage')
  const file = (id: string): Buffer => readFileSync(join(ctx.dataDir, 'library', 'attachments', attachments().find((name) => name.startsWith(id))!))
  expect(file(original!.attrs!.attachmentId).equals(before)).toBe(true)
  const picture = readPng(file(marked!.attrs!.attachmentId))
  // The chart, as large as it was, with the line on it.
  expect([picture.width, picture.height]).toEqual([800, 450])
  expect(marked!.attrs!.drawing ?? null).toBeNull()
  expect(picture.rgbAt(5, 5)).toEqual([240, 240, 240])
  expect(picture.rgbAt(400, 40)).toEqual([18, 24, 32])
  const middle = [223, 224, 225, 226, 227].map((row) => picture.rgbAt(400, row))
  expect(middle.some(([r, g, b]) => r + g + b > 3 * 120)).toBe(true)
})

test('Draw on this, then nothing drawn: the note is as it was', async () => {
  const { page, app } = ctx
  await newNote(page)
  await paste(app, page, CHART, 1)
  await pictures(page).first().hover()
  await page.getByRole('button', { name: 'Draw on this' }).click()
  await expect(page.locator('.draw-under')).toBeVisible()
  await page.keyboard.press('Control+Enter')
  await expect(page.getByTestId('drawing-ink')).toHaveCount(0)
  await expect(pictures(page)).toHaveCount(1)
})
