/**
 * The board under his hands: paste, Enter and Ctrl+N start the next note, Ctrl+Z takes back what he
 * did last and says so, a click on the fade is the end of the note, the menu is where he clicks,
 * the app opens at the note he wrote last, and Find goes to the words he looked for.
 */
import type { ElectronApplication, Locator, Page } from '@playwright/test'
import { expect, test } from './fixtures'
import { board, boardLabels, clickEmptySpace, copyHtmlToClipboard, copyImageToClipboard, editorBody, focusView, makePng, noteByText, notes, storedLayout, storedNotes, writeNote } from './helpers'
import { freshDataDir, launch, type Launched } from './launch'
import { seedNote } from './photo-kit'

const RED = makePng(640, 360, [220, 60, 60])

let ctx: Launched
test.beforeEach(async () => {
  ctx = await launch({ size: { width: 960, height: 900 } })
})
test.afterEach(async () => {
  await ctx.quit()
})

const lines = (page: Page): Promise<string[]> => editorBody(page).evaluate((root) => Array.from(root.querySelectorAll(':scope > p')).map((line) => line.textContent ?? ''))
const caretLine = (page: Page): Promise<string> => page.evaluate(() => (getSelection()?.focusNode?.parentElement?.closest('.ProseMirror > *')?.textContent ?? '').trim())
const toast = (page: Page, text: string): Locator => page.locator('.toast').filter({ hasText: text })

async function log(page: Page): Promise<void> {
  await page.keyboard.press('Control+Enter')
  await expect(focusView(page)).toBeHidden()
}

/** Notes straight into the store, as written on earlier days; the app is started again on them. */
async function seeded(app: ElectronApplication, texts: string[][]): Promise<void> {
  await app.evaluate((_electron, input) => {
    const { library } = (globalThis as unknown as { __tnTest: { library: { createNote: (note: unknown) => unknown } } }).__tnTest
    input.forEach((words, index) =>
      library.createNote({
        id: `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`,
        title: null,
        content: { type: 'doc', content: words.map((text) => ({ type: 'paragraph', content: text ? [{ type: 'text', text }] : [] })) },
        tags: [],
        placement: { kind: 'row', index: 999 }
      })
    )
  }, texts)
}

test('paste, Enter and Ctrl+N start the next note; in a note Ctrl+N logs it first', async () => {
  const { page, app } = ctx
  // A chart pasted with no note open: a note with the chart in it.
  await copyImageToClipboard(app, RED)
  await page.keyboard.press('Control+v')
  await expect(focusView(page)).toBeVisible()
  await expect(page.locator('.focus-editor .image-node')).toHaveCount(1)
  await page.keyboard.type('swept and held')
  // On to the next one.
  await page.keyboard.press('Control+n')
  await expect(page.locator('.focus-editor .image-node')).toHaveCount(0)
  await page.keyboard.type('second')
  await expect.poll(async () => (await storedNotes(app)).length).toBeGreaterThan(0)
  await log(page)
  await expect(notes(page)).toHaveCount(2)

  // Enter with no card chosen.
  await page.keyboard.press('Enter')
  await expect(focusView(page)).toBeVisible()
  await page.keyboard.type('third')
  await log(page)

  // Words, as they were copied.
  await copyHtmlToClipboard(app, '<p>plan</p><ul><li>wait for 8:30</li></ul>', 'plan\nwait for 8:30')
  await page.keyboard.press('Control+v')
  await expect(editorBody(page).locator('li')).toHaveText(['wait for 8:30'])
  await log(page)
  expect(await storedLayout(app)).toEqual([['swept and held'], ['second'], ['third'], ['plan']])

  // Nothing worth a note: nothing opens. Ctrl+F is Find, on the board and in a note.
  await copyHtmlToClipboard(app, '<p> </p>', ' ')
  await page.keyboard.press('Control+v')
  await expect(focusView(page)).toBeHidden()
  await page.keyboard.press('Control+f')
  await expect(page.getByTestId('palette')).toBeVisible()
  // In Find's box a paste is only words.
  await page.keyboard.press('Control+v')
  await expect(focusView(page)).toBeHidden()
  await page.keyboard.press('Escape')
})

test('Ctrl+Z takes back what he did last, says what it was, and never goes back past a note he wrote', async () => {
  const { page, app } = ctx
  await writeNote(page, ['first'])
  await writeNote(page, ['second'])
  await clickEmptySpace(page)
  await page.keyboard.type('checks')
  await page.keyboard.press('Enter')
  await page.keyboard.type('[ ] stop in')
  await log(page)
  const tick = notes(page).filter({ hasText: 'checks' }).locator('input[type="checkbox"]')
  await expect(tick).toHaveCount(1)

  await noteByText(page, 'second').focus()
  await page.keyboard.press('Alt+ArrowUp')
  await expect.poll(async () => (await storedLayout(app)).flat()[0]).toBe('second')
  const moved = await boardLabels(page)
  await tick.check()
  await expect(tick).toBeChecked()
  await board(page).evaluate(() => (document.activeElement as HTMLElement).blur())
  await page.keyboard.press('Control+z')
  await expect(tick).not.toBeChecked()
  await expect(toast(page, 'Tick undone')).toBeVisible()
  expect(await boardLabels(page)).toEqual(moved)

  // A pin, then a fold; each comes back, last first.
  const first = noteByText(page, 'first')
  await first.hover()
  await first.getByRole('button', { name: 'Pin', exact: true }).click()
  await expect(first).toHaveClass(/is-pinned/)
  await first.click({ button: 'right' })
  await page.locator('.popover .menu-item').filter({ hasText: 'Collapse' }).click()
  await expect(first.locator('.note-collapsed')).toHaveCount(1)
  await board(page).evaluate(() => (document.activeElement as HTMLElement).blur())
  await page.keyboard.press('Control+z')
  await expect(first.locator('.note-collapsed')).toHaveCount(0)
  await expect(first).toHaveClass(/is-pinned/)
  await page.keyboard.press('Control+z')
  await expect(first).not.toHaveClass(/is-pinned/)
  await expect(toast(page, 'Pin undone')).toBeVisible()

  // He writes a note: Ctrl+Z after it leaves the board alone.
  await writeNote(page, ['written since'])
  const now = await boardLabels(page)
  await page.keyboard.press('Control+z')
  await page.waitForTimeout(400)
  expect(await boardLabels(page)).toEqual(now)
})

test('a click on the fade is the end of the note; the menu opens where he right-clicks; Delete goes on to the next card', async () => {
  const { page } = ctx
  await writeNote(page, Array.from({ length: 24 }, (_, i) => `line ${i + 1}`))
  await writeNote(page, ['after'])
  await writeNote(page, ['last'])
  const card = notes(page).first()
  await card.scrollIntoViewIfNeeded()
  const body = (await card.locator('.note-body').boundingBox())!
  // A line he can read: the caret goes there.
  await page.mouse.click(body.x + 20, body.y + 40)
  await expect(focusView(page)).toBeVisible()
  expect(await caretLine(page)).toMatch(/^line [1-3]$/)
  await page.keyboard.press('Escape')
  await expect(focusView(page)).toBeHidden()
  const again = (await card.locator('.note-body').boundingBox())!
  await page.mouse.click(again.x + 20, again.y + again.height - 10)
  await expect(focusView(page)).toBeVisible()
  await page.keyboard.type(' and on')
  expect((await lines(page)).at(-1)).toBe('line 24 and on')
  await log(page)

  const box = (await card.boundingBox())!
  await page.mouse.click(box.x + 90, box.y + 60, { button: 'right' })
  const popover = page.locator('.popover')
  await expect(popover).toBeVisible()
  await expect.poll(async () => Math.round((await popover.boundingBox())!.x - (box.x + 90))).toBeLessThan(12)
  expect(Math.abs((await popover.boundingBox())!.y - (box.y + 60))).toBeLessThan(12)
  await page.keyboard.press('Escape')
  await expect(popover).toHaveCount(0)

  await noteByText(page, 'after').focus()
  await page.keyboard.press('Delete')
  await expect(notes(page)).toHaveCount(2)
  await expect(noteByText(page, 'last')).toBeFocused()
  await page.keyboard.press('Delete')
  await expect(notes(page)).toHaveCount(1)
  await expect(card).toBeFocused()
})

test('the app opens at the note he wrote last, with room around it, and Find opens a note at the words, which glow', async () => {
  const dataDir = freshDataDir()
  await ctx.quit()
  ctx = await launch({ dataDir, size: { width: 960, height: 900 } })
  await seeded(ctx.app, Array.from({ length: 70 }, (_, i) => [`day ${i + 1}`, 'swept the low', 'held', i === 30 ? 'the FVG at the open held' : 'no trade', ...Array.from({ length: 30 }, () => 'and then nothing'), i === 5 ? 'an odd wick at 10:12' : 'flat']))
  await ctx.quit()
  ctx = await launch({ dataDir, size: { width: 960, height: 900 } })
  const { page } = ctx
  const last = notes(page).filter({ hasText: 'day 70' })
  await expect(notes(page)).toHaveCount(70)
  await expect(last).toBeInViewport()
  const scroll = (await page.getByTestId('board-scroll').boundingBox())!
  await expect.poll(async () => scroll.y + scroll.height - ((await last.boundingBox())!.y + (await last.boundingBox())!.height)).toBeGreaterThanOrEqual(20)

  // Under the fade of its card, 64 notes up: the note opens there.
  await page.keyboard.press('Control+f')
  await page.keyboard.type('odd wick')
  await page.keyboard.press('Enter')
  await expect(focusView(page)).toBeVisible()
  expect(await caretLine(page)).toBe('an odd wick at 10:12')
  await expect(editorBody(page).locator('p').filter({ hasText: 'odd wick' })).toBeInViewport()
  expect(await page.evaluate(() => [...(CSS.highlights.get('found') ?? [])].map(String))).toEqual(['odd wick'])
  await expect.poll(() => page.evaluate(() => CSS.highlights.has('found'))).toBe(false)
  await page.keyboard.press('Escape')

  // His word for it, and in sight on the card: the board goes to it at once, and it glows there.
  await page.keyboard.press('Control+k')
  await page.keyboard.type('fair value gap')
  await page.keyboard.press('Enter')
  await expect(focusView(page)).toBeHidden()
  await expect(notes(page).filter({ hasText: 'day 31' })).toBeInViewport({ timeout: 1000 })
  expect(await page.evaluate(() => [...(CSS.highlights.get('found') ?? [])].map(String))).toEqual(['FVG'])
  // Ctrl+Enter opens it at the words.
  await page.keyboard.press('Control+k')
  await page.keyboard.type('fvg')
  await page.keyboard.press('Control+Enter')
  await expect(focusView(page)).toBeVisible()
  expect(await caretLine(page)).toBe('the FVG at the open held')
})

test('Find: what is found under a chart shows that chart small, with its words alone', async () => {
  const { app, page } = ctx
  await seedNote(app, page, 'Thursday', [{ text: 'plan for the retest' }, { chart: 1 }, { text: 'swept the low' }, { chart: 2 }, { text: 'stop under the wick' }, { chart: 3 }, { text: 'took the next one' }])
  await seedNote(app, page, 'Rules', [{ text: 'no retest, no trade' }])
  await page.reload()
  await page.waitForSelector('.app[data-ready="true"]')
  const second = await app.evaluate(() => {
    const { library } = (globalThis as unknown as { __tnTest: { library: { listLive: () => Array<{ title: string; content: { content: Array<{ attrs?: { attachmentId?: string } }> } }> } } }).__tnTest
    return library.listLive().find((note) => note.title === 'Thursday')!.content.content[3]!.attrs!.attachmentId!
  })
  await page.keyboard.press('Control+k')
  const row = page.getByTestId('palette').locator('.result')
  // Notes as they are listed before he types: no charts.
  await expect(row).toHaveCount(2)
  await expect(page.locator('.result-picture')).toHaveCount(0)
  await page.keyboard.type('wick')
  await expect(row).toHaveCount(1)
  await expect(row.locator('.result-snippet')).toHaveText('stop under the wick')
  const small = row.locator('.result-picture')
  await expect(small).toHaveAttribute('src', new RegExp(second))
  await expect.poll(() => small.evaluate((image) => (image as HTMLImageElement).naturalWidth)).toBeGreaterThan(0)
  const box = (await small.boundingBox())!
  expect(box.width).toBeLessThanOrEqual(76)
  expect(box.height).toBeLessThanOrEqual(42)
  expect(box.width / box.height).toBeCloseTo(1602 / 860, 1)
  // Words that stand with no chart: none beside them, in either note.
  await page.keyboard.press('Control+a')
  await page.keyboard.type('retest')
  await expect(row).toHaveCount(2)
  await expect(page.locator('.result-picture')).toHaveCount(0)
})

test('the copier’s file dropped on the notes goes to the import sheet, from the board and from a note', async () => {
  const { page } = ctx
  const drop = (selector: string): Promise<void> =>
    page.evaluate((where) => {
      const transfer = new DataTransfer()
      transfer.items.add(new File(['a,b\n1,2\n'], 'orders_history_1.csv', { type: 'text/csv' }))
      const at = document.querySelector(where)!
      for (const type of ['dragover', 'drop']) at.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: transfer }))
    }, selector)
  await drop('[data-testid="board"]')
  await expect(page.getByTestId('import-problems')).toContainText('orders_history_1.csv')
  await page.keyboard.press('Escape')
  await page.keyboard.press('Control+1')
  await clickEmptySpace(page)
  await page.keyboard.type('my words')
  await drop('.focus-editor .ProseMirror')
  await expect(page.getByTestId('import-problems')).toContainText('orders_history_1.csv')
  await page.keyboard.press('Escape')
  await page.keyboard.press('Control+1')
  expect(await lines(page)).toEqual(['my words'])
})
