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
/** As a hand clicks: down, a moment, and up, perhaps a hair further on; and later than a click that would make a double click with it. */
async function press(x: number, y: number, slip: readonly [number, number] = [0, 0]): Promise<void> {
  const { page } = ctx
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.waitForTimeout(60)
  if (slip[0] || slip[1]) await page.mouse.move(x + slip[0], y + slip[1])
  await page.mouse.up()
  await page.waitForTimeout(560)
}
/** In the open space under the last line of the note. */
async function clickUnderIt(last: string): Promise<void> {
  await editorBody(ctx.page).evaluate((root) => root.closest('.focus-scroll')!.scrollTo(0, 1e6))
  const { x, y, height } = await box(line(last))
  await ctx.page.mouse.click(x + 200, y + height + 90, { delay: 25 })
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
  await charts.nth(0).locator('img').click({ delay: 25 })
  await expect(page.getByTestId('image-preview')).toHaveCount(0)
  await expect(focusView(page)).toBeVisible()
  await type(', then out')
  await shows('plan / ([1] / one long / one more, then out) / ([2] / two short) / ([3] / _)')
  await leave()

  // The last chart has no words yet: they go under it, though the card fades out over it.
  await page.evaluate(() => window.tn.setPreferences({ compactCards: false }))
  await expect(page.locator('.board.is-compact')).toHaveCount(0)
  await charts.nth(2).scrollIntoViewIfNeeded()
  await charts.nth(2).locator('img').click({ delay: 25 })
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
  await page.mouse.click(at.x, at.y, { delay: 25 })
  await shows('([1] / one long / one more) / _ / _ / ([2] / two short)', 'a free line between them')
  // He goes elsewhere without a word: it is gone, nothing was stored, and there is no step to undo.
  await line('two short').click({ delay: 25 })
  await shows('([1] / one long / one more) / ([2] / two short)', 'nothing is left of it')
  await page.waitForTimeout(900)
  expect(await stored('Tuesday')).toBe(before)
  at = await between()
  await page.mouse.click(at.x, at.y, { delay: 25 })
  await type('flat till 9')
  await shows('([1] / one long / one more) / _ / flat till 9 / ([2] / two short)')

  // Under it all: not the last chart's, and not the end of its last line.
  await clickUnderIt('two short')
  await type('done for the day')
  await shows('([1] / one long / one more) / _ / flat till 9 / ([2] / two short) / _ / done for the day')

  // Above the first one, right under the title.
  await editorBody(page).evaluate((root) => root.closest('.focus-scroll')!.scrollTo(0, 0))
  const first = await box(chart(0))
  await page.mouse.click(first.x + 200, first.y - 11 - 5, { delay: 25 })
  await type('the plan')
  await shows('the plan / ([1] / one long / one more) / _ / flat till 9 / ([2] / two short) / _ / done for the day')

  // The empty line between a sheet and what follows is outside the sheet too.
  await editorBody(page).locator(':scope > p').nth(3).click({ delay: 25 })
  await shows('the plan / ([1] / one long / one more) / _ / _ / flat till 9 / ([2] / two short) / _ / done for the day')
  await type('and again')
  await shows('the plan / ([1] / one long / one more) / _ / and again / flat till 9 / ([2] / two short) / _ / done for the day')
  await leave()
  await open('Tuesday')
  await shows('the plan / ([1] / one long / one more) / _ / and again / flat till 9 / ([2] / two short) / _ / done for the day', 'and it is stored')
})

test('Enter in the title of a note that begins with a chart: a line of its own above it, and the chart keeps its words', async () => {
  const { page } = ctx
  const CHARTS: Part[] = [{ chart: 1, at: today(8, 31) }, { text: 'one long', at: today(8, 33) }, { chart: 2, at: today(9, 2) }]
  await put({ Tuesday: CHARTS, Wednesday: [{ text: 'plan', at: today(8, 0) }, { chart: 1, at: today(8, 31) }] })
  await open('Tuesday')
  const title = focusView(page).getByLabel('Title (optional)')
  await title.click()
  await title.press('Enter')
  await shows('_ / ([1] / one long) / ([2] / _)')
  // Only a place to write, however often he comes from the title: gone when he writes elsewhere, and never stored.
  await title.click()
  await title.press('Enter')
  await shows('_ / ([1] / one long) / ([2] / _)')
  await line('one long').click()
  await shows('([1] / one long) / ([2] / _)')
  await title.click()
  await title.press('Enter')
  await type('before the bell')
  await shows('before the bell / ([1] / one long) / ([2] / _)')
  await page.keyboard.press('Control+z')
  await shows('_ / ([1] / one long) / ([2] / _)')
  await leave()
  expect((JSON.parse(await stored('Tuesday')) as [{ content: Array<{ type: string }> }])[0].content.map((block) => block.type)).toEqual(['noteImage', 'paragraph', 'noteImage', 'paragraph'])

  // The first chart has no words yet, as in a note that is named after the chart is in: what he types next goes with it.
  await put({ Thursday: [{ chart: 1, at: today(8, 31) }, {}, { chart: 2, at: today(9, 2) }, { text: 'two short', at: today(9, 3) }] })
  await open('Thursday')
  await title.click()
  await title.press('Enter')
  await type('swept the low')
  await shows('([1] / swept the low) / ([2] / two short)')
  await leave()

  // The down arrow goes to the chart, and he writes on right under it; a note that begins with words has none put in.
  await open('Tuesday')
  await title.click()
  await title.press('End')
  await title.press('ArrowDown')
  await type('in late')
  await shows('([1] / in late / one long) / ([2] / _)')
  await leave()
  await open('Wednesday')
  await title.click()
  await title.press('Enter')
  await type('the ')
  await shows('the plan / ([1] / _)')
})

test('an empty line he only clicked is never stored, also when he types and clicks on before the note is saved', async () => {
  const { page } = ctx
  await put({ Tuesday: DAY.slice(1, 6) })
  await open('Tuesday')
  await line('two short').click({ delay: 25 })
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

test('what he writes on such a line and takes back leaves no gap; till he writes on it can be done again', async () => {
  const { page } = ctx
  const NOTE = '([1] / one long / one more) / ([2] / two short)'
  await put({ Tuesday: DAY.slice(1, 6) })
  await open('Tuesday')
  const before = JSON.parse(await stored('Tuesday')) as [{ content: unknown[] }, number]
  await line('one more').scrollIntoViewIfNeeded()
  const above = await box(line('one more'))
  await page.mouse.click(above.x + 200, above.y + above.height + 15, { delay: 25 })
  await type('flat till 9')
  await shows('([1] / one long / one more) / _ / flat till 9 / ([2] / two short)')
  await page.keyboard.press('Control+z')
  await shows('([1] / one long / one more) / _ / _ / ([2] / two short)')
  await line('two short').click({ delay: 25 })
  await page.keyboard.press('Control+y')
  await shows('([1] / one long / one more) / _ / flat till 9 / ([2] / two short)', 'done again')
  await page.keyboard.press('Control+z')
  await expect.poll(async () => (JSON.parse(await stored('Tuesday')) as [{ content: unknown[] }])[0].content.length, { message: 'and never stored' }).toBe(before[0].content.length)
  await line('two short').click({ delay: 25 })
  await page.keyboard.press('End')
  await type('.')
  await shows(NOTE.replace('two short', 'two short.'), 'he goes on somewhere else')
  // Rubbed out by hand it is the same.
  const again = await box(line('one more'))
  await page.waitForTimeout(560)
  await page.mouse.click(again.x + 200, again.y + again.height + 15, { delay: 25 })
  await type('no')
  await page.keyboard.press('Backspace')
  await page.keyboard.press('Backspace')
  await line('two short').click({ delay: 25 })
  await shows(NOTE.replace('two short', 'two short.'))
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
  await line('one more').click({ delay: 25 })
  await type('?')
  await expect.poll(shown).toContain('([1] / one long / one more?) / ([2] / two short)')
})

test('a chart outlined, then a press on its words: nothing moves under the mouse, and he writes where he pressed', async () => {
  const { page } = ctx
  const NOTE = 'plan / ([1] / one long / one more) / ([2] / two short)'
  await put({ Tuesday: DAY.slice(0, 6) })
  await open('Tuesday')
  await shows(NOTE)
  for (const [nth, words] of [[0, 'one long'], [0, 'one more'], [1, 'two short']] as const)
    for (const slip of [[0, 0], [3, 1]] as const) {
      await line(words).evaluate((el) => el.scrollIntoView({ block: 'center' }))
      const picture = await box(chart(nth))
      await press(picture.x + 200, picture.y + picture.height - 90)
      await expect(chart(nth)).toHaveClass(/is-selected/)
      const { x, y, height } = await box(line(words))
      await press(x + 140, y + height / 2, slip)
      expect(Math.abs((await box(line(words))).y - y), 'the line stands where it was').toBeLessThan(1)
      await type('X')
      await shows(NOTE.replace(words, `${words}X`), `${words}, ${slip[0]} px further on`)
      await page.keyboard.press('Control+z')
      await shows(NOTE)
    }
})

test('in the room under a card he writes on a line of its own, wherever in it he presses and whatever line he was on', async () => {
  const { page } = ctx
  const NOTE = '([1] / swept the low) / _ / water, phone away / news at 10'
  await put({ Tuesday: [{ chart: 1, at: today(8, 31) }, { text: 'swept the low', at: today(8, 33) }, {}, { text: 'water, phone away', at: today(8, 40) }, { text: 'news at 10', at: today(8, 41) }] })
  await open('Tuesday')
  await shows(NOTE)
  for (const from of ['news at 10', 'swept the low'])
    for (const part of [0.15, 0.4, 0.6, 0.85]) {
      await line(from).click({ delay: 25 })
      await page.waitForTimeout(560)
      const above = await box(line('swept the low'))
      const below = await box(line('water, phone away'))
      await press(above.x + 200, above.y + above.height + (below.y - above.y - above.height) * part)
      await type('X')
      await shows(NOTE.replace('_ / ', '_ / X / '), `from "${from}", ${part} of the way down`)
      await page.keyboard.press('Control+z')
      await line(from).click({ delay: 25 })
      await page.waitForTimeout(560)
    }
})

test('a press that slips over the edge of a line marks nothing: no word goes with the next letter', async () => {
  const { page } = ctx
  const NOTE = 'plan / ([1] / one long / one more) / ([2] / two short)'
  await put({ Tuesday: DAY.slice(0, 6) })
  await open('Tuesday')
  // A line put in for him where he clicked aside: it stays for as long as Ctrl+Y can write on it again.
  const bare = async (): Promise<string> => (await shown()).replace(/ \/ _(?= )/g, '')
  for (const words of ['one long', 'one more'])
    for (const slip of [[3, 2], [0, 3]] as const)
      for (const off of [-4, -2, 0, 2, 5]) {
        await line(words).evaluate((el) => el.scrollIntoView({ block: 'center' }))
        const { x, y, height } = await box(line(words))
        await press(x + 130, y + height + off, slip)
        expect(await page.evaluate(() => window.getSelection()!.toString()), `${words}, ${off} px under it`).toBe('')
        await type('X')
        expect((await bare()).replace(' / X', '').replace('X', ''), `${words}, ${off} px under it`).toBe(NOTE)
        await page.keyboard.press('Control+z')
        await page.locator('.focus-title').click()
        await expect.poll(bare).toBe(NOTE)
      }
})

test('what he takes out from between two charts comes back between them, not with the chart above', async () => {
  const { page } = ctx
  const NOTE = '([1] / one long / one more) / ([2] / two short)'
  await put({ Tuesday: DAY.slice(1, 6) })
  await open('Tuesday')
  await line('one more').scrollIntoViewIfNeeded()
  const above = await box(line('one more'))
  await press(above.x + 200, above.y + above.height + 15)
  await type('chop all morning')
  await page.waitForTimeout(600)
  await page.keyboard.press('Shift+Home')
  await page.keyboard.press('Delete')
  await line('one long').click({ delay: 25 })
  await shows(NOTE, 'no gap is left')
  await page.keyboard.press('Control+z')
  await shows('([1] / one long / one more) / _ / chop all morning / ([2] / two short)')
  await page.keyboard.press('Control+y')
  await line('one long').click({ delay: 25 })
  await page.keyboard.press('Control+z')
  await page.keyboard.press('Control+z')
  await shows(NOTE.replace('one more)', 'one more) / _ / _'), 'all of it undone, it can still be done again')
  await page.waitForTimeout(900)
  expect((JSON.parse(await stored('Tuesday')) as [{ content: unknown[] }])[0].content).toHaveLength(5)
})

test('Up from the start of a line stops at every line above it, an empty one too, with the time that stands there', async () => {
  const { page } = ctx
  await put({ Tuesday: [{ text: 'first thing', at: today(8, 0) }, {}, {}, { text: 'second thing', at: today(8, 20) }, {}, { text: 'third thing', at: today(8, 50) }] })
  await open('Tuesday')
  await line('third thing').click({ delay: 25 })
  await page.keyboard.press('Home')
  for (let n = 0; n < 3; n++) await page.keyboard.press('ArrowUp')
  await type('X')
  await shows('first thing / _ / X / second thing / _ / third thing')
  await page.keyboard.press('Control+z')
  // Marked with Shift it goes the same way.
  await line('third thing').click({ delay: 25 })
  await page.keyboard.press('Home')
  await page.keyboard.press('Shift+ArrowUp')
  await page.keyboard.press('Shift+ArrowUp')
  expect((await page.evaluate(() => window.getSelection()!.toString())).trim()).toBe('second thing')
})

test('beside a line the caret goes to that line, and the scroll bar only scrolls', async () => {
  const { page } = ctx
  await put({ Tuesday: DAY })
  await open('Tuesday')
  const scroller = page.locator('.focus-scroll')
  await scroller.evaluate((element) => element.scrollTo(0, 0))
  const plan = await box(line('plan'))
  // In the margin right of it: his line, not the end of the note.
  await page.mouse.click(plan.x + plan.width + 14, plan.y + plan.height / 2, { delay: 25 })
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

test('wherever he clicks on a card with charts, the note opens there: in those words, or under that chart', async () => {
  const { page } = ctx
  await put({ Tuesday: [{ text: 'plan', at: today(8, 0) }, { chart: 1, at: today(8, 31) }, { text: 'one long', at: today(8, 33) }, { chart: 2, at: today(9, 2) }, {}, {}, { text: 'flat now', at: today(9, 30) }] })
  const card = noteByText(page, 'Tuesday')
  for (const compact of [true, false]) {
    await page.evaluate((compactCards) => window.tn.setPreferences({ compactCards }), compact)
    await expect(page.locator('.board.is-compact')).toHaveCount(compact ? 1 : 0)
    /** Where things are on the card, once it stands still: a card just come back is still moving. */
    const measure = (): Promise<Record<'area' | 'plan' | 'first' | 'long' | 'second' | 'flat', { left: number; right: number; top: number; bottom: number }>> =>
      card.evaluate(async (root) => {
        const line = (words: string): Element => Array.from(root.querySelectorAll('.prose p')).find((p) => p.textContent === words)!
        const [first, second] = root.querySelectorAll('.note-image')
        const now = () => {
          const of = (element: Element) => {
            const { left, right, top, bottom } = element.getBoundingClientRect()
            return { left, right, top, bottom }
          }
          return { area: of(root.querySelector('.note-body')!), plan: of(line('plan')), first: of(first!), long: of(line('one long')), second: of(second!), flat: of(line('flat now')) }
        }
        let last = now()
        for (let same = 0; same < 6; ) {
          await new Promise((next) => requestAnimationFrame(next))
          const next = now()
          same = JSON.stringify(next) === JSON.stringify(last) ? same + 1 : 0
          last = next
        }
        return last
      })
    type Places = Awaited<ReturnType<typeof measure>>
    const points: Array<[string, (on: Places) => [number, number], RegExp]> = [
      ['on the first line', ({ plan }) => [plan.left + 8, plan.top + 8], /^(Xplan|pXlan|plXan) \//],
      ['right of the first line', ({ area, plan }) => [area.right - 6, plan.top + 8], /^planX \//],
      ['on the first chart', ({ first }) => [first.left + 30, first.top + 30], /\[1\] \/ one longX/],
      ['on the edge of the first chart', ({ first }) => [first.left + 2, first.bottom - 3], /\[1\] \/ one longX/],
      ['on its words', ({ long }) => [long.left + 2, long.top + 8], /\[1\] \/ Xone long/],
      ['on the second chart, with no words yet', ({ second }) => [second.left + 30, second.top + 30], /\[2\] \/ X\) \//],
      ['on the last line', ({ flat }) => [flat.left + 2, flat.top + 8], /Xflat now$/],
      ['left of the last line, on the edge of the card', ({ area, flat }) => [area.left + 1, flat.top + 8], /Xflat now$/]
    ]
    // Beside a small chart there is room on the card.
    const { area, first } = await measure()
    if (first.right < area.right - 30) points.push(['right beside the first chart', (on) => [on.first.right + 6, on.first.top + 40], /\[1\] \/ one longX/])
    for (const [where, point, want] of points) {
      const [x, y] = point(await measure())
      await page.mouse.click(x, y, { delay: 25 })
      await expect(focusView(page)).toBeVisible()
      await type('X')
      await expect.poll(shown, { message: `${compact ? 'compact' : 'roomy'}: ${where}` }).toMatch(want)
      await page.keyboard.press('Control+z')
      await expect.poll(shown).not.toContain('X')
      await leave()
      await page.waitForTimeout(350)
    }
  }
})

test('a day of it: a chart from the board, back, on in another note, a file dropped, a chart between two charts of a long note', async () => {
  const { app, page } = ctx
  const long: Part[] = Array.from({ length: 8 }, (_, n): Part[] => [{ chart: n + 1, at: today(8, n) }, { text: `said ${n + 1}`, at: today(8, n) }]).flat()
  await put({ Monday: DAY.slice(0, 4), Tuesday: long })
  await copyImageToClipboard(app, await chartPng(page, 21))
  await page.getByTestId('new-note').click()
  await page.keyboard.press('Control+v')
  await expect(editorBody(page).locator('.image-node')).toHaveCount(1)
  await type('first look')
  await shows('([21] / first look)')
  await page.getByRole('button', { name: 'Back', exact: true }).click()
  await expect(focusView(page)).toBeHidden()

  // Another note, a click on its first line, and on.
  await noteByText(page, 'Monday').locator('.note-title').click()
  await expect(focusView(page)).toBeVisible()
  await line('plan').click({ delay: 25 })
  await page.keyboard.press('End')
  await type(' stays')
  await shows('plan stays / ([1] / one long / one more)')
  // In the room between that line and the chart.
  const [over, under] = [await box(line('plan stays')), await box(chart(0))]
  await page.mouse.click(over.x + 200, (over.y + over.height + under.y - 11) / 2, { delay: 25 })
  await type('no rush')
  await shows('plan stays / no rush / ([1] / one long / one more)')
  // A picture file let go at the end of it, and his words under it.
  const png = (await chartPng(page, 22)).toString('base64')
  const last = await box(line('one more'))
  await editorBody(page).evaluate((root, { png, x, y }) => {
    const data = new DataTransfer()
    data.items.add(new File([Uint8Array.from(atob(png), (c) => c.charCodeAt(0))], 'chart.png', { type: 'image/png' }))
    for (const type of ['dragenter', 'dragover', 'drop']) root.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: data, clientX: x, clientY: y }))
  }, { png, x: last.x + 100, y: last.y + last.height + 30 })
  await expect(editorBody(page).locator('.image-node')).toHaveCount(2)
  await type('from a file')
  await shows('plan stays / no rush / ([1] / one long / one more) / ([22] / from a file)')
  await leave()

  // The middle of a long note, between two charts.
  await copyImageToClipboard(app, await chartPng(page, 23))
  await open('Tuesday')
  await line('said 4').scrollIntoViewIfNeeded()
  await editorBody(page).evaluate((root) => root.closest('.focus-scroll')!.scrollBy(0, 200))
  const above = await box(line('said 4'))
  await page.mouse.click(above.x + 200, above.y + above.height + 15, { delay: 25 })
  await page.keyboard.press('Control+v')
  await expect(editorBody(page).locator('.image-node')).toHaveCount(9)
  await type('right between')
  await expect.poll(shown).toContain('([4] / said 4) / _ / ([23] / right between) / ([5] / said 5)')
  await page.keyboard.press('Enter')
  await type('and one more word')
  await expect.poll(shown).toContain('([4] / said 4) / _ / ([23] / right between / and one more word) / ([5] / said 5)')
  await leave()
  await open('Tuesday')
  await expect.poll(shown).toContain('([4] / said 4) / _ / ([23] / right between / and one more word) / ([5] / said 5)')
})

// ---------------------------------------------------------------- a hand is never quite still

/** A press that slips, so many milliseconds long; nothing is waited for after it. */
async function slips(x: number, y: number, [across, down]: readonly [number, number], ms = 90): Promise<void> {
  const { mouse } = ctx.page
  await mouse.move(x, y)
  await mouse.down()
  await ctx.page.waitForTimeout(ms)
  if (across || down) await mouse.move(x + across, y + down, { steps: 3 })
  await mouse.up()
}
/** Twice at one place, so many milliseconds apart. */
async function twice(x: number, y: number, apart: number): Promise<void> {
  const { mouse } = ctx.page
  await mouse.move(x, y)
  for (const clickCount of [1, 2]) {
    await mouse.down({ clickCount })
    await ctx.page.waitForTimeout(60)
    await mouse.up({ clickCount })
    if (clickCount === 1) await ctx.page.waitForTimeout(apart - 60)
  }
}
const marked = (): Promise<string> => ctx.page.evaluate(() => window.getSelection()!.toString())
const middle = (of: Locator): Promise<void> => of.evaluate((el) => el.scrollIntoView({ block: 'center' }))
/** Two charts with one line between them, and two that stand together. */
const SETS: Part[] = [
  { text: 'plan', at: today(8, 0) },
  { chart: 1, at: today(8, 31) },
  { text: 'one long', at: today(8, 33) },
  {},
  { text: 'loose thought', at: today(8, 40) },
  { chart: 2, at: today(9, 2) },
  { chart: 3, at: today(9, 3) },
  { text: 'two short', at: today(9, 4) }
]
const BOTH = 'plan / ([1] / one long) / _ / loose thought / ([2] / [3] / two short)'

test('a press on a chart that slips is a click: it is outlined, nothing moves, and he writes under it', async () => {
  const { page } = ctx
  await put({ Tuesday: SETS })
  await open('Tuesday')
  await shows(BOTH)
  // Whether the line that shows where a chart lands was ever there.
  await page.evaluate(() => {
    const seen = window as unknown as { landing: number }
    seen.landing = 0
    new MutationObserver(() => document.querySelector('.picset-drop') && seen.landing++).observe(document.querySelector('.focus-editor')!, { childList: true, subtree: true })
  })
  const under = ['plan / ([1] / X / one long) / _ / loose thought / ([2] / [3] / two short)', 'plan / ([1] / one long) / _ / loose thought / ([2] / X) / ([3] / two short)', 'plan / ([1] / one long) / _ / loose thought / ([2] / [3] / X / two short)']
  for (const nth of [0, 1, 2])
    for (const slip of [[3, 1], [5, 0], [-4, 5], [0, 7], [9, 2], [0, -9]] as const)
      for (const part of slip[0] === 5 ? [0.3, 0.75] : [0.5]) {
        const why = `chart ${nth + 1}, ${part} of the way down, ${slip} further on`
        await line('loose thought').click()
        await middle(chart(nth))
        await page.waitForTimeout(100)
        const { x, y, height } = await box(chart(nth))
        await slips(x + 220, y + height * part, slip)
        await expect(chart(nth), why).toHaveClass(/is-selected/)
        await page.waitForTimeout(150)
        await shows(BOTH, why)
        expect(Math.abs((await box(chart(nth))).y - y), `${why}: nothing scrolls`).toBeLessThan(1)
        await type('X')
        await shows(under[nth]!, why)
        await page.waitForTimeout(520)
        await page.keyboard.press('Control+z')
        await shows(BOTH)
      }
  expect(await page.evaluate(() => (window as unknown as { landing: number }).landing), 'no line shows where it would land').toBe(0)
  await expect(editorBody(page).locator('.is-carried')).toHaveCount(0)
})

test('a chart pulled further than a hand slips is moved, also only a little further; brought back, it was a click', async () => {
  const { page } = ctx
  await put({ Tuesday: SETS })
  await open('Tuesday')
  const pull = async (nth: number, stops: ReadonlyArray<readonly [number, number]>): Promise<void> => {
    await middle(chart(nth))
    await page.waitForTimeout(100)
    const { x, y, height } = await box(chart(nth))
    const from = [x + 220, y + height * 0.7] as const
    await page.mouse.move(...from)
    await page.mouse.down()
    for (const [across, down] of stops) await page.mouse.move(from[0] + across, from[1] + down, { steps: 4 })
    await page.waitForTimeout(120)
    // As far as the page has it: the line where it lands.
    const [across, down] = stops.at(-1)!
    await expect(page.locator('.picset-drop')).toHaveCount(Math.hypot(across, down) > 10 ? 1 : 0)
    await page.mouse.up()
  }
  for (const down of [12, 15, 25]) {
    await pull(2, [[0, down]])
    await shows('plan / ([1] / one long) / _ / loose thought / ([2] / two short) / ([3] / _)', `${down} px`)
    await page.keyboard.press('Control+z')
    await shows(BOTH)
    await page.waitForTimeout(560)
  }
  for (const nth of [0, 2]) {
    await pull(nth, [[60, 120], [2, 3]])
    await expect(chart(nth)).toHaveClass(/is-selected/)
    await shows(BOTH)
    await expect(editorBody(page).locator('.is-carried')).toHaveCount(0)
  }
})

test('a press on a card that slips opens the note where he pressed; what he marks on a card stays marked', async () => {
  const { page } = ctx
  await put({ Tuesday: SETS })
  const card = noteByText(page, 'Tuesday')
  const back = async (): Promise<void> => {
    await page.keyboard.press('Control+z')
    await expect.poll(shown).toBe(BOTH)
    await leave()
    await page.waitForTimeout(400)
  }
  const words = card.locator('p', { hasText: 'loose thought' })
  for (const slip of [[1, 0], [3, 1], [-4, 0], [7, -2], [9, 0]] as const)
    for (const across of [21, 32, 47]) {
      await middle(words)
      const { x, y, height } = await box(words)
      await slips(x + across, y + height / 2, slip)
      await expect(focusView(page), `${across}, ${slip} further on`).toBeVisible()
      expect(await marked()).toBe('')
      await type('X')
      const at = (await shown()).match(/\/ ([^/]*X[^/]*) \//)?.[1] ?? ''
      expect(at.replace('X', '')).toBe('loose thought')
      // Where that is on the card.
      await back()
      const left = await words.evaluate((p, n) => {
        const text = document.createTreeWalker(p, NodeFilter.SHOW_TEXT).nextNode()!
        const range = document.createRange()
        range.setStart(text, 0)
        range.setEnd(text, n)
        return range.getBoundingClientRect().right
      }, at.indexOf('X'))
      expect(Math.abs(left - (x + across)), 'the caret is where he pressed, not where he let go').toBeLessThan(8)
    }
  // On its name, and on a chart.
  for (const [on, want] of [[card.locator('.note-title'), /X$|^X/], [card.locator('.note-image').first(), /\[1\] \/ one longX\)/]] as const) {
    await middle(on)
    const { x, y, height } = await box(on)
    await slips(x + 24, y + height / 2, [7, 3])
    await expect(focusView(page)).toBeVisible()
    if (want.source.startsWith('\\[')) {
      await type('X')
      await expect.poll(shown).toMatch(want)
      await back()
    } else {
      await leave()
      await page.waitForTimeout(400)
    }
  }
  // Off the edge of the card.
  const { x, y, height } = await box(card)
  if (await card.evaluate((el) => el.getBoundingClientRect().bottom < innerHeight - 20)) {
    await slips(x + 60, y + height - 3, [0, 7])
    await expect(focusView(page)).toBeVisible()
    await leave()
    await page.waitForTimeout(400)
  }
  // Marking three letters and more is no click; the click after it is.
  await middle(words)
  const at = await box(words)
  await slips(at.x + 1, at.y + at.height / 2, [26, 0])
  await page.waitForTimeout(300)
  await expect(focusView(page)).toBeHidden()
  expect((await marked()).length).toBeGreaterThan(1)
  await press(at.x + 10, at.y + at.height / 2)
  await expect(focusView(page)).toBeVisible()
})

test('the second press of a double click is not for what came up under it', async () => {
  const { page } = ctx
  await put({ Tuesday: SETS, Monday: [{ text: 'other words', at: today(7, 0) }, { chart: 5, at: today(7, 5) }] })
  const card = noteByText(page, 'Tuesday')
  for (const apart of [120, 250])
    for (const words of ['plan', 'one long', 'loose thought', 'two short']) {
      const at = card.locator('p', { hasText: words })
      await middle(at)
      const { x, y, height } = await box(at)
      await twice(x + 2, y + height / 2, apart)
      await expect(focusView(page)).toBeVisible()
      await page.waitForTimeout(150)
      await expect(page.getByTestId('image-preview')).toHaveCount(0)
      expect(await marked()).toBe('')
      await type('X')
      await shows(BOTH.replace(words, `X${words}`), `"${words}", ${apart} ms`)
      await page.keyboard.press('Control+z')
      await shows(BOTH)
      await leave()
      await page.waitForTimeout(550)
    }
  for (const name of ['Back', 'Log note'])
    for (const apart of [120, 250]) {
      await open('Monday')
      const { x, y, width, height } = await box(page.getByRole('button', { name }).first())
      await twice(x + width / 2, y + height / 2, apart)
      await page.waitForTimeout(400)
      await expect(focusView(page), `${name}, ${apart} ms`).toBeHidden()
    }
  const had = await notes(page).count()
  const plus = await box(page.getByTestId('new-note'))
  await twice(plus.x + 10, plus.y + 10, 150)
  await type('a new one')
  await shows('a new one')
  await leave()
  await expect(notes(page)).toHaveCount(had + 1)
  // Soon after, at another place in the note, and in the note that was open already: those count.
  const first = card.locator('p', { hasText: 'plan' })
  await middle(first)
  const from = await box(first)
  await page.mouse.click(from.x + 2, from.y + from.height / 2, { delay: 30 })
  await expect(focusView(page)).toBeVisible()
  const loose = await box(line('one long'))
  await page.mouse.click(loose.x + 400, loose.y + loose.height / 2, { delay: 30 })
  await type('X')
  await shows(BOTH.replace('one long', 'one longX'))
  await page.waitForTimeout(600)
  const again = await box(line('one long'))
  await twice(again.x + 10, again.y + again.height / 2, 150)
  // Windows marks a word with the space behind it.
  await expect.poll(marked).toBe(process.platform === 'win32' ? 'one ' : 'one')
  await page.waitForTimeout(600)
  await line('one long').click({ clickCount: 3, position: { x: 10, y: again.height / 2 } })
  await expect.poll(marked).toContain('one longX')
})

test('a click on a word that slips over a letter leaves the caret there and marks nothing', async () => {
  const { page } = ctx
  await put({ Tuesday: SETS })
  await open('Tuesday')
  await middle(line('loose thought'))
  const { x, y, height } = await box(line('loose thought'))
  for (const slip of [1, 2, 3, 4, -3])
    for (const across of [8, 21, 30, 41, 55]) {
      await press(x + across, y + height / 2, [slip, 0])
      expect(await marked(), `${across}, ${slip} px`).toBe('')
      await type('X')
      const words = (await shown()).match(/\/ ([^/]*X[^/]*) \//)?.[1] ?? ''
      expect(words.replace('X', ''), `${across}, ${slip} px`).toBe('loose thought')
      await page.keyboard.press('Control+z')
      await shows(BOTH)
    }
  // Further is a marking, and so is what the keyboard marks.
  await press(x + 1, y + height / 2, [30, 0])
  expect((await marked()).length).toBeGreaterThan(1)
  await press(x + 200, y + height / 2)
  await page.keyboard.press('Shift+ArrowLeft')
  await page.waitForTimeout(100)
  expect(await marked()).toBe('t')
  // The word he marks with two presses stays marked when the second slips.
  await page.waitForTimeout(500)
  await page.mouse.move(x + 20, y + height / 2)
  await page.mouse.down()
  await page.mouse.up()
  await page.waitForTimeout(80)
  await page.mouse.down({ clickCount: 2 })
  await page.mouse.move(x + 23, y + height / 2)
  await page.mouse.up({ clickCount: 2 })
  await page.waitForTimeout(100)
  expect((await marked()).trim()).toBe('loose')
})

test('on a card, right beside a chart is that chart, from its top edge to its bottom edge', async () => {
  const { page } = ctx
  await put({ Tuesday: SETS })
  await page.evaluate(() => window.tn.setPreferences({ compactCards: true }))
  await expect(page.locator('.board.is-compact')).toHaveCount(1)
  await page.waitForTimeout(400)
  const picture = noteByText(page, 'Tuesday').locator('.note-image').first()
  const measure = async () => ({ at: await box(picture), area: await box(noteByText(page, 'Tuesday').locator('.note-body')) })
  const { at, area } = await measure()
  expect(area.x + area.width - at.x - at.width, 'there is room beside it').toBeGreaterThan(40)
  for (const [down, want] of [[2, 'one longX'], [at.height * 0.2, 'one longX'], [at.height / 2, 'one longX'], [at.height - 2, 'one longX'], [-1, 'planX']] as const)
    for (const beside of [12, 38]) {
      const now = await measure()
      await page.mouse.click(now.at.x + now.at.width + beside, now.at.y + down, { delay: 60 })
      await expect(focusView(page)).toBeVisible()
      await type('X')
      await shows(BOTH.replace(want.slice(0, -1), want), `${down} px under its top edge`)
      await page.keyboard.press('Control+z')
      await shows(BOTH)
      await leave()
      await page.waitForTimeout(400)
    }
})
