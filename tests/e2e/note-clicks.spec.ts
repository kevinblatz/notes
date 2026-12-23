/**
 * He clicks where he wants to write, and types: on a note's card, a chart of it too, in the open note
 * beside, between, above and under the charts, in the large view, on the day's page. And a new note
 * starts with one click from anywhere. Made-up charts and words only.
 */
import type { Locator } from '@playwright/test'
import { expect, test } from './fixtures'
import { copyImageToClipboard, editorBody, focusView, noteByText, notes } from './helpers'
import { launch, type Launched } from './launch'
import { chartPng, seedNote, setNow, today, type Handle, type Part } from './photo-kit'
import { tabTrades } from './trades-helpers'

let ctx: Launched
test.beforeEach(async () => void (ctx = await launch({ size: { width: 745, height: 1010 } })))
test.afterEach(() => ctx.quit())

const type = (words: string): Promise<void> => ctx.page.keyboard.type(words)

/** The open note, block by block: `[1]` a chart, `_` an empty line, and in ( ) what lies on one sheet. */
const shown = (): Promise<string> =>
  editorBody(ctx.page).evaluate((root) => {
    const { content } = (root as unknown as { editor: { getJSON: () => { content: any[] } } }).editor.getJSON()
    const drawn = Array.from(root.children).filter((el) => !el.matches('.ProseMirror-widget, .picset-drop'))
    const read = (node: any): string => node.text ?? (node.content ?? []).map(read).join(' ')
    return drawn
      .map((el, index) => {
        const node = content[index]
        const says = node.type === 'noteImage' ? `[${node.attrs.naturalWidth % 100}${node.attrs.caption ? ` ${node.attrs.caption}` : ''}]` : read(node).trim() || '_'
        const sheet = root.classList.contains('picsets') ? !el.classList.contains('picset-off') : el.classList.contains('picset')
        return `${sheet && el.classList.contains('picset-top') ? '(' : ''}${says}${sheet && el.classList.contains('picset-foot') ? ')' : ''}`
      })
      .join(' / ')
  })
const shows = (want: string, why?: string): Promise<void> => expect.poll(shown, { message: why, timeout: 10_000 }).toBe(want)

/** A note as the app has it stored: its blocks, and when it was last changed; empty while there is none of that name. */
const stored = (title: string): Promise<string> =>
  ctx.app.evaluate((_electron, name) => {
    const note = (globalThis as unknown as { __tnTest: Handle }).__tnTest.library.listLive().find((one) => one.title === name) as unknown as { content: unknown; updatedAt: number } | undefined
    return note ? JSON.stringify([note.content, note.updatedAt]) : ''
  }, title)

const box = async (of: Locator): Promise<{ x: number; y: number; width: number; height: number }> => (await of.boundingBox())!
const line = (words: string): Locator => editorBody(ctx.page).locator('p', { hasText: words }).first()
const chart = (nth: number): Locator => editorBody(ctx.page).locator('.image-node').nth(nth)

/** A plan, a chart with two lines, a chart with one, and one he has written nothing about yet. */
const DAY: Part[] = [
  { text: 'plan', at: today(8, 0) },
  { chart: 1, at: today(8, 31) },
  { text: 'one long', at: today(8, 33) },
  { text: 'one more', at: today(8, 34) },
  { chart: 2, at: today(9, 2) },
  { text: 'two short', at: today(9, 3) },
  { chart: 3, at: today(9, 20) }
]
async function put(notesOfHis: Record<string, Part[]>, now = today(9, 40)): Promise<void> {
  const { app, page } = ctx
  await setNow(app, now)
  for (const [title, parts] of Object.entries(notesOfHis)) await seedNote(app, page, title, parts)
  await page.reload()
  await page.waitForSelector('.app[data-ready="true"]')
}
async function open(title: string): Promise<void> {
  const { page } = ctx
  await noteByText(page, title).focus()
  await page.keyboard.press('Enter')
  await expect(focusView(page)).toBeVisible()
  await page.waitForFunction(() => Array.from(document.querySelectorAll<HTMLImageElement>('.focus-editor img')).every((img) => img.complete && img.naturalWidth > 0))
  await page.waitForTimeout(300)
}
/** In the open space under the last line of the note. */
async function clickUnderIt(last: string): Promise<void> {
  await editorBody(ctx.page).evaluate((root) => root.closest('.focus-scroll')!.scrollTo(0, 1e6))
  const { x, y, height } = await box(line(last))
  await ctx.page.mouse.click(x + 200, y + height + 90)
}
async function leave(): Promise<void> {
  await ctx.page.keyboard.press('Control+Enter')
  await expect(focusView(ctx.page)).toBeHidden()
}

test('a click on his note opens it to write, on a chart of it too: under that chart, after its words', async () => {
  const { page } = ctx
  await put({ Tuesday: DAY })
  const card = noteByText(page, 'Tuesday')
  const charts = card.locator('.note-image')
  await charts.nth(0).locator('img').click()
  await expect(page.getByTestId('image-preview')).toHaveCount(0)
  await expect(focusView(page)).toBeVisible()
  await type(', then out')
  await shows('plan / ([1] / one long / one more, then out) / ([2] / two short) / ([3] / _)')
  await leave()

  // The last chart has no words yet: they go under it, though the card fades out over it.
  await page.evaluate(() => window.tn.setPreferences({ compactCards: false }))
  await expect(page.locator('.board.is-compact')).toHaveCount(0)
  await charts.nth(2).scrollIntoViewIfNeeded()
  await charts.nth(2).locator('img').click()
  await expect(focusView(page)).toBeVisible()
  await type('three is the runner')
  await shows('plan / ([1] / one long / one more, then out) / ([2] / two short) / ([3] / three is the runner)')
  await leave()

  // Its corner opens it bigger, and from there he gets back into the note: by its words, or the pencil.
  await charts.nth(1).hover()
  await charts.nth(1).getByRole('button', { name: 'Open bigger' }).click()
  const words = page.getByTestId('preview-words')
  await expect(words).toHaveText(/two short/)
  await words.locator('p').click()
  await expect(page.getByTestId('image-preview')).toHaveCount(0)
  await expect(focusView(page)).toBeVisible()
  await type(' too')
  await shows('plan / ([1] / one long / one more, then out) / ([2] / two short too) / ([3] / three is the runner)')
  await chart(0).locator('img').dblclick()
  await expect(page.getByTestId('preview-count')).toHaveText('1 of 3')
  await page.keyboard.press('ArrowRight')
  await page.getByTestId('preview-write').click()
  await expect(page.getByTestId('image-preview')).toHaveCount(0)
  await type('!')
  await shows('plan / ([1] / one long / one more, then out) / ([2] / two short too!) / ([3] / three is the runner)')
})

test('a note that ends with a chart opens with the caret on the line under it, and he types', async () => {
  const { page } = ctx
  await put({ Tuesday: [{ chart: 1 }], Wednesday: DAY })
  await noteByText(page, 'Tuesday').locator('.note-title').click()
  await expect(focusView(page)).toBeVisible()
  await expect(editorBody(page).locator('.is-selected')).toHaveCount(0)
  expect(await page.evaluate(() => window.getSelection()!.anchorNode?.nodeName)).toBe('P')
  await type('swept it')
  await shows('([1] / swept it)')
})

test('in the open note he writes where he clicks: above, between and under the charts, on a line of its own', async () => {
  const { page } = ctx
  await put({ Tuesday: DAY.slice(1, 6) })
  await open('Tuesday')
  await shows('([1] / one long / one more) / ([2] / two short)')
  const before = await stored('Tuesday')

  // Between two sheets.
  const between = async (): Promise<{ x: number; y: number }> => {
    const above = await box(line('one more'))
    const below = await box(chart(1))
    return { x: above.x + 200, y: (above.y + above.height + below.y - 11) / 2 }
  }
  await line('one more').scrollIntoViewIfNeeded()
  let at = await between()
  await page.mouse.click(at.x, at.y)
  await shows('([1] / one long / one more) / _ / _ / ([2] / two short)', 'a free line between them')
  // He goes elsewhere without a word: it is gone, nothing was stored, and there is no step to undo.
  await line('two short').click()
  await shows('([1] / one long / one more) / ([2] / two short)', 'nothing is left of it')
  await page.waitForTimeout(900)
  expect(await stored('Tuesday')).toBe(before)
  at = await between()
  await page.mouse.click(at.x, at.y)
  await type('flat till 9')
  await shows('([1] / one long / one more) / _ / flat till 9 / ([2] / two short)')

  // Under it all: not the last chart's, and not the end of its last line.
  await clickUnderIt('two short')
  await type('done for the day')
  await shows('([1] / one long / one more) / _ / flat till 9 / ([2] / two short) / _ / done for the day')

  // Above the first one, right under the title.
  await editorBody(page).evaluate((root) => root.closest('.focus-scroll')!.scrollTo(0, 0))
  const first = await box(chart(0))
  await page.mouse.click(first.x + 200, first.y - 11 - 5)
  await type('the plan')
  await shows('the plan / ([1] / one long / one more) / _ / flat till 9 / ([2] / two short) / _ / done for the day')

  // The empty line between a sheet and what follows is outside the sheet too.
  await editorBody(page).locator(':scope > p').nth(3).click()
  await shows('the plan / ([1] / one long / one more) / _ / _ / flat till 9 / ([2] / two short) / _ / done for the day')
  await type('and again')
  await shows('the plan / ([1] / one long / one more) / _ / and again / flat till 9 / ([2] / two short) / _ / done for the day')
  await leave()
  await open('Tuesday')
  await shows('the plan / ([1] / one long / one more) / _ / and again / flat till 9 / ([2] / two short) / _ / done for the day', 'and it is stored')
})

test('an empty line he only clicked is never stored, also when he types and clicks on before the note is saved', async () => {
  const { page } = ctx
  await put({ Tuesday: DAY.slice(1, 6) })
  await open('Tuesday')
  await line('two short').click()
  await page.keyboard.press('End')
  await type(' it')
  await clickUnderIt('two short it')
  await shows('([1] / one long / one more) / ([2] / two short it) / _ / _')
  await expect.poll(() => stored('Tuesday')).toContain('two short it')
  const blocks = async (): Promise<number> => (JSON.parse(await stored('Tuesday')) as [{ content: unknown[] }, number])[0].content.length
  expect(await blocks()).toBe(5)
  // From there to the title: what is stored has it, and still no empty lines.
  await page.locator('.focus-title').click()
  await page.keyboard.press('End')
  await type(' the 22nd')
  await expect.poll(() => stored('Tuesday the 22nd')).toContain('two short it')
  await leave()
  await expect(noteByText(page, 'Tuesday the 22nd')).toBeVisible()
  await open('Tuesday the 22nd')
  await shows('([1] / one long / one more) / ([2] / two short it)')
})

test('a chart pasted on such a line stands there by itself, with room for its words; Ctrl+Z takes back what he did, not the click', async () => {
  const { app, page } = ctx
  await put({ Tuesday: DAY.slice(1, 6) })
  await open('Tuesday')
  await clickUnderIt('two short')
  await copyImageToClipboard(app, await chartPng(page, 7))
  await page.keyboard.press('Control+v')
  await expect(editorBody(page).locator('.image-node')).toHaveCount(3)
  await type('new one')
  await shows('([1] / one long / one more) / ([2] / two short) / _ / ([7] / new one)')
  await page.keyboard.press('Control+z')
  await page.keyboard.press('Control+z')
  await expect(editorBody(page).locator('.image-node')).toHaveCount(2)
  await line('one more').click()
  await type('?')
  await expect.poll(shown).toContain('([1] / one long / one more?) / ([2] / two short)')
})

test('beside a line the caret goes to that line, and the scroll bar only scrolls', async () => {
  const { page } = ctx
  await put({ Tuesday: DAY })
  await open('Tuesday')
  const scroller = page.locator('.focus-scroll')
  await scroller.evaluate((element) => element.scrollTo(0, 0))
  const plan = await box(line('plan'))
  // In the margin right of it: his line, not the end of the note.
  await page.mouse.click(plan.x + plan.width + 14, plan.y + plan.height / 2)
  await type(' is long')
  await shows('plan is long / ([1] / one long / one more) / ([2] / two short) / ([3] / _)')
  expect(await scroller.evaluate((element) => element.scrollTop)).toBe(0)

  const whole = await box(scroller)
  const before = await shown()
  await page.mouse.move(whole.x + whole.width - 4, whole.y + 40)
  await page.mouse.down()
  await page.mouse.up()
  await page.waitForTimeout(150)
  expect(await scroller.evaluate((element) => element.scrollTop)).toBeLessThan(400)
  expect(await shown()).toBe(before)
})

test('a new note with a new chart in it, with one click from anywhere: the full board, an open note, the calendar', async () => {
  const { app, page } = ctx
  await put(Object.fromEntries(Array.from({ length: 12 }, (_, n) => [`note ${n + 1}`, DAY.slice(1, 4)])))
  const plus = page.getByTestId('new-note')
  const kept = (): Promise<number> => app.evaluate(() => (globalThis as unknown as { __tnTest: Handle }).__tnTest.library.listLive().length)
  await copyImageToClipboard(app, await chartPng(page, 9))
  const start = async (words: string, count: number): Promise<void> => {
    await plus.click()
    await expect(focusView(page)).toBeVisible()
    await shows('_')
    await page.keyboard.press('Control+v')
    await expect(editorBody(page).locator('.image-node')).toHaveCount(1)
    await type(words)
    await shows(`([9] / ${words})`)
    await expect.poll(kept, { timeout: 10_000 }).toBe(count)
  }
  await start('from the board', 13)
  await start('from an open note', 14)
  await tabTrades(page).click()
  await expect(page.getByTestId('trades')).toBeVisible()
  await start('from the calendar', 15)
  // The one he was in is logged first, and one he left empty is not kept.
  await plus.click()
  await shows('_')
  await leave()
  await expect(notes(page)).toHaveCount(15)
  await expect(noteByText(page, 'from an open note')).toHaveCount(1)
})
