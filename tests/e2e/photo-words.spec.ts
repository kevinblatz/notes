/**
 * A chart and the words under it in the open note, as he does it: paste, type, paste, type, move one,
 * copy one to another note, delete, undo, start the app again. Each step says what the note shows,
 * block by block: what lies on one sheet stands in ( ), `_` is an empty line, [1] a chart and {1} one
 * that is outlined. Made-up charts and words only.
 */
import { expect, test } from './fixtures'
import { clickEmptySpace, copyImageToClipboard, editorBody, focusView, makePaintedPng, noteByText } from './helpers'
import { launch, type Launched } from './launch'
import { chartPng, seedNote, setNow, today, type Handle, type Part } from './photo-kit'

let ctx: Launched
test.beforeEach(async () => void (ctx = await launch({ size: { width: 745, height: 1010 } })))
test.afterEach(() => ctx.quit())

const press = (key: string): Promise<void> => ctx.page.keyboard.press(key)
const type = (words: string): Promise<void> => ctx.page.keyboard.type(words)
const line = (words: string) => editorBody(ctx.page).locator('p', { hasText: words }).first()
const chart = (nth: number) => editorBody(ctx.page).locator('.image-node img').nth(nth)
/** As long as it takes until what he does next is a new step of undo. */
const pause = (): Promise<void> => ctx.page.waitForTimeout(600)

/** The open note: its words as it holds them, its sheets as the page draws them. */
const shown = (): Promise<string> =>
  editorBody(ctx.page).evaluate((root) => {
    const { content } = (root as unknown as { editor: { getJSON: () => { content: any[] } } }).editor.getJSON()
    const drawn = Array.from(root.children).filter((el) => !el.matches('.ProseMirror-widget, .picset-drop'))
    if (drawn.length !== content.length) return `${content.length} blocks and ${drawn.length} drawn`
    const read = (node: any): string => node.text ?? (node.type === 'noteImage' ? '[in it]' : (node.content ?? []).map(read).join(' '))
    return drawn
      .map((el, index) => {
        const node = content[index]
        let says = read(node).trim() || '_'
        if (node.type === 'noteImage') {
          const name = node.attrs.drawing ? 'drawn' : node.attrs.naturalWidth % 100
          says = el.querySelector('.image-node.is-selected') ? `{${name}}` : `[${name}]`
        } else if (node.type === 'paragraph') {
          const page = el.cloneNode(true) as HTMLElement
          page.querySelectorAll('.entry-written').forEach((one) => one.remove())
          if ((page.textContent ?? '').trim() !== (says === '_' ? '' : says)) says += ` (on the page: ${page.textContent})`
        }
        const sheet = root.classList.contains('picsets') ? !el.classList.contains('picset-off') : el.classList.contains('picset')
        return `${sheet && el.classList.contains('picset-top') ? '(' : ''}${says}${sheet && el.classList.contains('picset-foot') ? ')' : ''}`
      })
      .join(' / ')
  })
/** Read until it is this. */
const shows = (want: string, why?: string): Promise<void> => expect.poll(shown, { message: why, timeout: 10_000 }).toBe(want)
/** The same, whichever chart is outlined. */
const holds = (want: string, why?: string): Promise<void> => expect.poll(async () => (await shown()).replace(/\{(\w+)\}/g, '[$1]'), { message: why, timeout: 10_000 }).toBe(want)

/** A plan, a chart with two lines, a chart with one: what most of these start from. */
const day: Part[] = [
  { text: 'plan', at: today(8, 0) },
  { chart: 1, at: today(9, 40) },
  { text: 'one long', at: today(9, 41) },
  { text: 'one more', at: today(9, 42) },
  { chart: 2, at: today(10, 5) },
  { text: 'two short', at: today(10, 6) }
]
const DAY = 'plan / ([1] / one long / one more) / ([2] / two short)'

/** Open a stored note from the board with the keyboard. */
async function go(title: string): Promise<void> {
  const { page } = ctx
  await noteByText(page, title).focus()
  await press('Enter')
  await page.waitForFunction(() => {
    const root = document.querySelector('.focus-editor .ProseMirror')
    return !!root && Array.from(root.querySelectorAll('img')).every((img) => img.complete && img.naturalWidth > 0)
  })
  await page.waitForTimeout(300)
}
const leave = async (): Promise<void> => {
  await press('Control+Enter')
  await expect(focusView(ctx.page)).toBeHidden()
}
/** Notes he wrote before there were sheets, the first of them open. */
async function open(parts: Part[] = day, now = today(10, 8), others: Record<string, Part[]> = {}): Promise<void> {
  const { app, page } = ctx
  await setNow(app, now)
  for (const [title, more] of Object.entries(others)) await seedNote(app, page, title, more)
  await seedNote(app, page, 'made-up day', parts)
  await page.reload()
  await page.waitForSelector('.app[data-ready="true"]')
  await go('made-up day')
}
/** The caret in a line of the note: at its start, its end or so many letters in. */
async function caret(words: string, where: 'start' | 'end' | number): Promise<void> {
  await line(words).click({ delay: 25 })
  await press(where === 'end' ? 'End' : 'Home')
  if (typeof where === 'number') for (let i = 0; i < where; i++) await press('ArrowRight')
}
/** Paste a made-up chart, and wait until it stands in the note. */
async function paste(n: number): Promise<void> {
  const pictures = editorBody(ctx.page).locator('.image-node')
  const had = await pictures.count()
  await copyImageToClipboard(ctx.app, await chartPng(ctx.page, n))
  await press('Control+v')
  await expect(pictures).toHaveCount(had + 1)
  await pause()
}
/** A chart as big as a whole screen at 200%: it takes a moment to read in. */
const copyBig = async (n: number): Promise<void> => copyImageToClipboard(ctx.app, await chartPng(ctx.page, n, 'cream', 5100 + n, 2880))

/** Every block of a stored note with when it was written, as his clock said it. */
async function stored(title: string): Promise<string> {
  const blocks = await ctx.app.evaluate((_electron, name) => {
    const note = (globalThis as unknown as { __tnTest: Handle }).__tnTest.library.listLive().find((one) => one.title === name)
    const read = (node: any): string =>
      node.type === 'noteImage' ? `[${node.attrs.naturalWidth % 100}]@${node.attrs.writtenAt ?? '-'}` : (node.text ?? (node.content ?? []).map(read).join('') + (node.attrs?.writtenAt ? `@${node.attrs.writtenAt}` : '') + (node.attrs?.editedAt ? ` changed @${node.attrs.editedAt}` : ''))
    return (note?.content.content ?? []).map((node) => read(node) || '_')
  }, title)
  return blocks.join(' / ').replace(/\d{13}/g, (ms) => new Date(Number(ms)).toTimeString().slice(0, 5))
}

test.describe('as he writes', () => {
  test('a morning: paste, type, paste, type, move one, copy one to another note, delete one, take it back, start the app again', async () => {
    const { app, page } = ctx
    await open([{ text: 'plan', at: today(8, 0) }], today(9, 34), { 'made-up other': [{ text: 'other plan', at: today(7, 0) }] })
    await caret('plan', 'end')
    await press('Enter')
    await paste(1)
    await shows('plan / ([1] / _)', 'the chart has its sheet before he types')
    await type('swept the low')
    await shows('plan / ([1] / swept the low)')
    await setNow(app, today(9, 50))
    await press('Enter')
    await shows('plan / ([1] / swept the low / _)')
    await paste(2)
    await shows('plan / ([1] / swept the low) / ([2] / _)')
    await type('long off the gap')
    await press('Enter')
    await type('stop under the wick')
    await press('Enter')
    await paste(3)
    await type('out at the high')
    const morning = 'plan / ([1] / swept the low) / ([2] / long off the gap / stop under the wick) / ([3] / out at the high)'
    await shows(morning)

    await drag(chart(2), chart(1), 30)
    await shows('plan / ([1] / swept the low) / ({3} / out at the high) / ([2] / long off the gap / stop under the wick)', 'its words came along')
    await press('Control+z')
    await shows(morning)

    await chart(1).click({ delay: 25 })
    await press('Delete')
    await shows('plan / ([1] / swept the low) / _ / long off the gap / stop under the wick / ([3] / out at the high)', 'its words stay, and not under the chart above')
    await press('Control+z')
    await shows(morning.replace('[2]', '{2}'))

    // From the end of the line above to the end of its words, with the mouse.
    await caret('swept the low', 'end')
    await line('stop under the wick').click({ modifiers: ['Shift'], position: { x: 300, y: 12 } })
    await press('Control+c')
    await leave()
    await go('made-up other')
    await press('Control+End')
    await press('Control+v')
    const other = 'other plan / ([2] / long off the gap / stop under the wick)'
    await shows(other)
    await expect.poll(() => stored('made-up other')).toBe('other plan@07:00 / [2]@09:50 / long off the gap@09:50 / stop under the wick@09:50')
    await leave()
    await go('made-up day')
    await shows(morning, 'copying took nothing')

    const { dataDir } = ctx
    const kept = [await stored('made-up day'), await stored('made-up other')]
    await ctx.quit()
    ctx = await launch({ dataDir, size: { width: 745, height: 1010 } })
    // The note he was in is open again.
    await expect(focusView(ctx.page)).toBeVisible()
    await shows(morning)
    await leave()
    await go('made-up other')
    await shows(other)
    expect([await stored('made-up day'), await stored('made-up other')]).toEqual(kept)
  })

  test('Enter stays on the sheet, Enter twice leaves it, and Backspace goes back', async () => {
    await open()
    await caret('two short', 'end')
    await press('Enter')
    await shows('plan / ([1] / one long / one more) / ([2] / two short / _)')
    await press('Enter')
    await shows('plan / ([1] / one long / one more) / ([2] / two short) / _ / _')
    await press('Backspace')
    await shows('plan / ([1] / one long / one more) / ([2] / two short / _)')
    await press('Enter')
    await type('water, phone away')
    await shows('plan / ([1] / one long / one more) / ([2] / two short) / _ / water, phone away')
    await press('Home')
    await press('Backspace')
    await shows('plan / ([1] / one long / one more) / ([2] / two short / water, phone away)', 'the empty line taken out, they are one')
  })

  test('a line typed long after, straight under a chart or its words, is its words too, with its own time', async () => {
    await open([...day, { chart: 3, at: today(10, 7) }, {}], today(11, 30))
    await line('two short').click({ delay: 25 })
    await press('End')
    await press('Enter')
    await type('done for the day')
    await pause()
    await setNow(ctx.app, today(12, 0))
    await editorBody(ctx.page).locator(':scope > p').last().click()
    await type('an hour later')
    await shows('plan / ([1] / one long / one more) / ([2] / two short / done for the day) / ([3] / an hour later)')
    await setNow(ctx.app, today(21, 0))
    await caret('one more', 'end')
    await press('Enter')
    await type('should have held')
    await shows('plan / ([1] / one long / one more / should have held) / ([2] / two short / done for the day) / ([3] / an hour later)')
    await expect.poll(() => stored('made-up day')).toBe('plan@08:00 / [1]@09:40 / one long@09:41 / one more@09:42 / should have held@21:00 / [2]@10:05 / two short@10:06 / done for the day@11:30 / [3]@10:07 / an hour later@12:00')
  })

  test('charts pasted one after the other share the words under the last', async () => {
    await open()
    await caret('two short', 'end')
    for (const n of [4, 5, 6]) await paste(n)
    await type('for all three')
    await shows('plan / ([1] / one long / one more) / ([2] / two short) / ([4] / [5] / [6] / for all three)')
  })

  test('as fast as he can press, and the words typed at once: in the order he pasted them, and the words under the last', async () => {
    const { app, page } = ctx
    await open([{ text: 'plan', at: today(8, 0) }])
    await caret('plan', 'end')
    await press('Enter')
    const charts = [await chartPng(page, 5), await chartPng(page, 6), await chartPng(page, 7)]
    for (const png of charts) {
      await copyImageToClipboard(app, png)
      await press('Control+v')
    }
    await type('for all of them')
    await shows('plan / ([5] / [6] / [7] / for all of them)')
    // One step back at a time to the start, and forward again.
    await pause()
    for (let step = 0; step < 12 && (await shown()) !== 'plan / _'; step++) await press('Control+z')
    await shows('plan / _')
    for (let step = 0; step < 12; step++) await press('Control+y')
    await shows('plan / ([5] / [6] / [7] / for all of them)')
  })

  test('a chart under a bare one is of its set, but one put in well before keeps its own sheet', async () => {
    const { app, page } = ctx
    await setNow(app, today(10, 0))
    await clickEmptySpace(page)
    await paste(1)
    await setNow(app, today(10, 1))
    await paste(2)
    await shows('([1] / [2] / _)')
    await setNow(app, today(10, 26))
    await paste(3)
    await shows('([1] / [2] / _) / ([3] / _)')
    await type('this one only')
    await shows('([1] / [2] / _) / ([3] / this one only)')
    await press('Control+z')
    await press('Control+z')
    await shows('([1] / [2] / _)')
  })

  test('where a pasted chart goes, and what he types on: never into older words, one Ctrl+Z each', async () => {
    test.slow()
    await open([{ text: 'a loose line', at: today(8, 0) }, ...day.slice(1)])
    const { page } = ctx
    const NOTE = 'a loose line / ([1] / one long / one more) / ([2] / two short)'
    const cases: Array<[string, () => Promise<void>, string]> = [
      ['a chart outlined: under its words', () => chart(0).click({ delay: 25 }), 'a loose line / ([1] / one long / one more) / ([3] / new words) / ([2] / two short)'],
      ['in its caption: there too', () => editorBody(page).locator('.image-caption').first().click(), 'a loose line / ([1] / one long / one more) / ([3] / new words) / ([2] / two short)'],
      ['at the end of its words', () => caret('one more', 'end'), 'a loose line / ([1] / one long / one more) / ([3] / new words) / ([2] / two short)'],
      ['at the end of a line before others of it: those stay apart', () => caret('one long', 'end'), 'a loose line / ([1] / one long) / ([3] / new words) / _ / one more / ([2] / two short)'],
      ['at the very start of one', () => caret('one more', 'start'), 'a loose line / ([1] / one long) / ([3] / new words) / _ / one more / ([2] / two short)'],
      ['in the middle of one: cut in two', () => caret('one more', 3), 'a loose line / ([1] / one long / one) / ([3] / new words) / _ / more / ([2] / two short)'],
      ['in the middle of a loose line', () => caret('a loose line', 7), 'a loose / ([3] / new words) / _ / line / ([1] / one long / one more) / ([2] / two short)'],
      ['at the very start of a loose line: that line is its words', () => caret('a loose line', 'start'), '([3] / new words / a loose line) / ([1] / one long / one more) / ([2] / two short)'],
      ['in the title: at the top, the older line apart', () => page.locator('.focus-title').click(), '([3] / new words) / _ / a loose line / ([1] / one long / one more) / ([2] / two short)']
    ]
    for (const [where, put, want] of cases) {
      await put()
      await paste(3)
      await shows(want.replace('new words', '_'), where)
      await type('new words')
      await shows(want, where)
      await press('Control+z')
      await press('Control+z')
      await holds(NOTE, `${where}: taken back`)
      await pause()
    }
  })

  test('what he types while a big chart is read in goes under it, with its own time', async () => {
    await open()
    await copyBig(8)
    await caret('two short', 'end')
    await press('Control+v')
    await ctx.page.keyboard.type('about the new one', { delay: 15 })
    await press('Enter')
    await ctx.page.keyboard.type('and more', { delay: 15 })
    await shows('plan / ([1] / one long / one more) / ([2] / two short) / ([8] / about the new one / and more)')
    await type(' of it')
    await shows('plan / ([1] / one long / one more) / ([2] / two short) / ([8] / about the new one / and more of it)', 'his caret stayed with his words')
    await expect.poll(() => stored('made-up day')).toBe('plan@08:00 / [1]@09:40 / one long@09:41 / one more@09:42 / [2]@10:05 / two short@10:06 / [8]@10:08 / about the new one@10:08 / and more of it@10:08')
    // Between the words of another chart: those that stood there stay apart.
    await caret('one long', 'end')
    await copyBig(9)
    await press('Control+v')
    await ctx.page.keyboard.type('then this', { delay: 15 })
    await shows('plan / ([1] / one long) / ([9] / then this) / _ / one more / ([2] / two short) / ([8] / about the new one / and more of it)')
  })

  test('a big chart still being read in never takes the keyboard out of the title or the quick note strip', async () => {
    await open([{ text: 'plan', at: today(8, 0) }])
    const { app, page } = ctx
    const title = page.locator('.focus-title')
    const strip = page.locator('[data-strip] input, [data-strip] textarea').first()
    const big = (k: number): Buffer => makePaintedPng(1910 + k, 1050, (x, y) => [(x * y + k * 9) % 256, (x * 7 + y * 13) % 256, (x ^ y) % 256])
    for (const [k, box, words] of [[1, title, ' and the short'], [2, strip, 'out at the high']] as const) {
      await caret('plan', 'end')
      await copyImageToClipboard(app, big(k))
      await press('Control+v')
      if (box === title) await title.click()
      else await app.evaluate(() => (globalThis as unknown as { __tnTest: { shortcuts: { trigger: (id: string) => boolean } } }).__tnTest.shortcuts.trigger('quickNote'))
      await expect(box).toBeFocused()
      await press('End')
      // It goes in while he types.
      await page.keyboard.type(words, { delay: 60 })
      await expect(editorBody(page).locator('.image-node')).toHaveCount(k)
      expect(await box.inputValue()).toContain(words)
      await expect(editorBody(page).locator('p').filter({ hasText: /short|high/ })).toHaveCount(0)
    }
  })

  test('a big chart still being read in goes where he pasted it, and his caret stays in the line he clicked since, where he sees it', async () => {
    const NOTE = 'plan / news at ten / ([1] / one long) / _ / loose thought'
    await open([{ text: 'plan', at: today(8, 0) }, { text: 'news at ten', at: today(8, 1) }, { chart: 1, at: today(8, 31) }, { text: 'one long', at: today(8, 33) }, {}, { text: 'loose thought', at: today(8, 40) }])
    const { page } = ctx
    await shows(NOTE)
    const pictures = editorBody(page).locator('.image-node')
    const top = async (words: string): Promise<number> => (await line(words).boundingBox())!.y
    /** Paste on an empty line of its own under a line, go to another one, and write there till it has come. */
    const goOn = async (under: string, to: string, want: string): Promise<void> => {
      await caret(under, 'end')
      await press('Enter')
      await pause()
      await copyBig(7)
      const { x, y, height } = (await line(to).boundingBox())!
      await page.mouse.move(x + 300, y + height / 2)
      await press('Control+v')
      await page.mouse.down()
      await page.waitForTimeout(60)
      await page.mouse.up()
      const stood = await top(to)
      await expect(pictures, 'still being read in').toHaveCount(1)
      for (const letter of ' and out until then') {
        await type(letter)
        await page.waitForTimeout(25)
      }
      await expect(pictures).toHaveCount(2)
      await page.waitForTimeout(300)
      await type('!')
      await holds(want)
      expect(Math.abs((await top(to)) - stood), 'the line he is on stands where it was').toBeLessThan(3)
    }
    await goOn('loose thought', 'news at ten', 'plan / news at ten and out until then! / ([1] / one long) / _ / loose thought / ([7] / _)')
    // He takes back what he wrote after it came, then the chart, then the rest.
    for (let step = 0; step < 12 && (await shown()) !== NOTE; step++) await press('Control+z')
    await shows(NOTE)
    // The other way: it goes in above him, and nothing jumps under his eyes.
    await goOn('plan', 'loose thought', 'plan / ([7] / _) / _ / news at ten / ([1] / one long) / _ / loose thought and out until then!')
    for (let step = 0; step < 12 && (await shown()) !== NOTE; step++) await press('Control+z')
    await shows(NOTE)

    // One here, one there: each where he pasted it, the caret under the last.
    await caret('loose thought', 'end')
    await press('Enter')
    await pause()
    await press('Control+v')
    await line('plan').click({ delay: 25 })
    await press('End')
    await press('Enter')
    await press('Control+v')
    await type('for the second')
    await expect(pictures).toHaveCount(3)
    await holds('plan / ([7] / for the second) / _ / news at ten / ([1] / one long) / _ / loose thought / ([7] / _)')
  })

  test('an input method, letter by letter: under a bare chart, after its words, off its sheet and inside a line', async () => {
    const { app, page } = ctx
    await setNow(app, today(9, 34))
    await clickEmptySpace(page)
    await paste(1)
    const cdp = await page.context().newCDPSession(page)
    const compose = async (parts: string[], done: string): Promise<void> => {
      for (const part of parts) {
        await cdp.send('Input.imeSetComposition', { text: part, selectionStart: part.length, selectionEnd: part.length })
        await page.waitForTimeout(60)
      }
      await cdp.send('Input.insertText', { text: done })
    }
    await compose(['s', 'sw', 'swe', 'swept'], 'swept the low')
    await shows('([1] / swept the low)')
    await press('Enter')
    await compose(['w', 'wa', 'wai'], 'waiting')
    await shows('([1] / swept the low / waiting)')
    await press('Enter')
    await press('Enter')
    await compose(['l', 'lo'], 'loose words')
    await shows('([1] / swept the low / waiting) / _ / loose words')
    await caret('swept', 'end')
    await compose([' a', ' an', ' and'], ' and held')
    await shows('([1] / swept the low and held / waiting) / _ / loose words')
  })
})

test.describe('Backspace, Delete and Enter at a chart', () => {
  test('against a chart they outline it, a second press removes it, and its words never go under the one above', async () => {
    await open()
    for (const key of ['Backspace', 'Control+Backspace']) {
      await caret('one long', 'start')
      await press(key)
      await shows('plan / ({1} / one long / one more) / ([2] / two short)', key)
    }
    await press('Backspace')
    await shows('plan / one long / one more / ([2] / two short)')
    await press('Control+z')
    await shows('plan / ({1} / one long / one more) / ([2] / two short)')
    for (const key of ['Delete', 'Control+Delete']) {
      await caret('one more', 'end')
      await press(key)
      await shows('plan / ([1] / one long / one more) / ({2} / two short)', key)
    }
    await press('Delete')
    await shows('plan / ([1] / one long / one more) / _ / two short')
    await press('Control+z')
    await shows('plan / ([1] / one long / one more) / ({2} / two short)')
  })

  test('held down they stop at it', async () => {
    const hold = async (key: string): Promise<void> => {
      for (let i = 0; i < 14; i++) await ctx.page.keyboard.down(key)
      await ctx.page.keyboard.up(key)
      await pause()
    }
    await open([{ text: 'plan', at: today(8, 0) }, { chart: 1, at: today(9, 40) }, { text: 'one', at: today(9, 41) }, { chart: 2, at: today(10, 5) }, { text: 'two short', at: today(10, 6) }])
    await caret('one', 'end')
    await hold('Backspace')
    await shows('plan / ([1] / _) / ([2] / two short)')
    await press('Backspace')
    await shows('plan / ({1} / [2] / two short)')
    await press('Control+z')
    await shows('plan / ([1] / _) / ([2] / two short)')
    await caret('plan', 'start')
    await hold('Delete')
    await shows('_ / ([1] / _) / ([2] / two short)')
    await press('Delete')
    await shows('({1} / _) / ([2] / two short)')
  })

  test('pressed right after a click they act where he clicked, not on the chart that was outlined', async () => {
    await open()
    /** A click into a line and a key, with no moment between them for the editor to hear of the click: a busy computer hands it both at once. */
    const clickAndPress = (words: string, key: string, keyCode: number): Promise<void> =>
      editorBody(ctx.page).evaluate(
        (root, { words, key, keyCode }) => {
          const line = Array.from(root.querySelectorAll('p')).find((p) => p.textContent?.includes(words))!
          getSelection()!.selectAllChildren(line)
          getSelection()!.collapseToEnd()
          root.dispatchEvent(new KeyboardEvent('keydown', { key, keyCode, bubbles: true, cancelable: true }))
        },
        { words, key, keyCode }
      )
    await chart(0).click({ delay: 25 })
    await shows('plan / ({1} / one long / one more) / ([2] / two short)')
    await clickAndPress('one more', 'Delete', 46)
    await shows('plan / ([1] / one long / one more) / ({2} / two short)')
    await clickAndPress('two short', 'Enter', 13)
    await type('x')
    await shows('plan / ([1] / one long / one more) / ([2] / two short / x)')
  })

  test('Enter on an outlined chart goes to the line under it, its own empty one when it has one', async () => {
    await open([...day, { chart: 3, at: today(10, 7) }, {}])
    await chart(0).click({ delay: 25 })
    await press('Enter')
    await type('x')
    await shows('plan / ([1] / x / one long / one more) / ([2] / two short) / ([3] / _)')
    await chart(2).click({ delay: 25 })
    await press('Enter')
    await type('y')
    await shows('plan / ([1] / x / one long / one more) / ([2] / two short) / ([3] / y)')
    await chart(1).click({ delay: 25 })
    await press('Shift+Enter')
    await type('z')
    await shows('plan / ([1] / x / one long / one more) / ([2] / z / two short) / ([3] / y)', 'Shift+Enter never puts a line in its place')
    await press('Control+z')
    await shows('plan / ([1] / x / one long / one more) / ({2} / two short) / ([3] / y)')
    await caret('two short', 'start')
    await press('Enter')
    await shows('plan / ([1] / x / one long / one more) / ([2] / _) / _ / two short / ([3] / y)', 'at the start of its first line, as of any other: the line is off the sheet')
    await pause()
    await press('Backspace')
    await shows('plan / ([1] / x / one long / one more) / ([2] / two short) / ([3] / y)', 'and Backspace takes it back in, with no gap')
    await press('Control+z')
    await shows('plan / ([1] / x / one long / one more) / ([2] / _) / _ / two short / ([3] / y)')
  })
})

test.describe('deleted, cut and taken back', () => {
  test('a chart cut leaves its words apart, its words deleted leave it bare, and both cut together are pasted together', async () => {
    await open()
    await chart(1).click({ delay: 25 })
    await press('Control+x')
    await shows('plan / ([1] / one long / one more) / _ / two short')
    await press('Control+z')
    await shows('plan / ([1] / one long / one more) / ({2} / two short)')

    await caret('two short', 'end')
    await press('Shift+Home')
    await press('Delete')
    await shows('plan / ([1] / one long / one more) / ([2] / _)')
    await press('Control+z')
    await shows(DAY)

    await caret('plan', 'end')
    await line('one more').click({ modifiers: ['Shift'], position: { x: 300, y: 12 } })
    await press('Control+x')
    await shows('plan / ([2] / two short)')
    await caret('two short', 'end')
    await press('Control+v')
    await shows('plan / ([2] / two short) / ([1] / one long / one more)')
  })

  test('undone to the start and done again, step by step: the same sheets and the same note', async () => {
    await open([{ text: 'plan', at: today(8, 0) }])
    await caret('plan', 'end')
    await press('Enter')
    for (const n of [1, 2, 3]) {
      await paste(n)
      await type(`words ${n}`)
      await press('Enter')
      await type(`more ${n}`)
    }
    await pause()
    await chart(1).click({ delay: 25 })
    await press('Delete')
    await shows('plan / ([1] / words 1 / more 1) / _ / words 2 / more 2 / ([3] / words 3 / more 3)')
    await press('Control+z')
    const all = 'plan / ([1] / words 1 / more 1) / ([2] / words 2 / more 2) / ([3] / words 3 / more 3)'
    await shows(all.replace('[2]', '{2}'))
    await expect.poll(() => stored('made-up day')).toContain('more 3')
    const kept = await stored('made-up day')
    let steps = 0
    for (; steps < 40 && (await shown()) !== 'plan'; steps++) await press('Control+z')
    await shows('plan')
    for (let step = 0; step < steps; step++) await press('Control+y')
    await holds(all)
    await expect.poll(() => stored('made-up day')).toBe(kept)
  })
})

/** Take something of the note with the mouse and let it go over another thing of it, so far below its top. */
async function drag(what: ReturnType<typeof chart>, over: ReturnType<typeof chart>, below: number, letGo = true): Promise<void> {
  const { page } = ctx
  const heights = async (): Promise<[number, number]> => [(await what.boundingBox())!.y + 50, (await over.boundingBox())!.y + below]
  // The higher of the two places at the top of what is seen.
  const high = Math.min(...(await heights()))
  await page.locator('.focus-scroll').evaluate((el, by) => void (el.scrollTop += by), high - 130)
  await page.waitForTimeout(200)
  const [from, to] = await heights()
  expect(Math.min(from, to), 'both can be seen').toBeGreaterThan(95)
  expect(Math.max(from, to), 'both can be seen').toBeLessThan(1000)
  const { x } = (await what.boundingBox())!
  await page.mouse.move(x + 160, from)
  await page.mouse.down()
  await page.mouse.move(x + 170, from + 12, { steps: 4 })
  await page.mouse.move(x + 170, to, { steps: 14 })
  await page.waitForTimeout(200)
  if (letGo) await page.mouse.up()
}

test.describe('moved', () => {
  test('a chart dragged takes its words along, shows where it lands, and lands between two sheets', async () => {
    await open()
    const { page } = ctx
    await drag(chart(1), chart(0), 30, false)
    // A line where it goes, and what is carried paler.
    const landing = page.locator('.picset-drop')
    await expect(landing).toHaveCount(1)
    // All three at one moment: the note may still scroll under the mouse.
    const [at, above, below] = await page.evaluate(() => {
      const body = document.querySelector('.focus-editor .ProseMirror')!
      const plan = Array.from(body.querySelectorAll('p')).find((line) => line.textContent!.includes('plan'))!
      return [document.querySelector('.picset-drop')!.getBoundingClientRect().top, plan.getBoundingClientRect().bottom, body.querySelector('.image-node')!.getBoundingClientRect().top] as const
    })
    expect(at).toBeGreaterThan(above - 1)
    expect(at).toBeLessThan(below)
    await expect(editorBody(page).locator('> .is-carried')).toHaveCount(2)
    await page.mouse.up()
    await shows('plan / ({2} / two short) / ([1] / one long / one more)')
    await expect(landing).toHaveCount(0)
    await expect(editorBody(page).locator('.is-carried')).toHaveCount(0)
    await press('Control+z')
    await shows(DAY)
    await expect.poll(() => stored('made-up day')).toBe('plan@08:00 / [1]@09:40 / one long@09:41 / one more@09:42 / [2]@10:05 / two short@10:06')
  })

  test('one of several goes alone; let go where it was, nothing moves', async () => {
    await open([...day, { chart: 3, at: today(10, 20) }, { chart: 4, at: today(10, 21) }, { text: 'three and four', at: today(10, 22) }])
    const NOTE = `${DAY} / ([3] / [4] / three and four)`
    await drag(chart(3), line('two short'), 14)
    await shows(`${DAY} / ({4} / [3] / three and four)`)
    await press('Control+z')
    await shows(NOTE)
    await drag(chart(0), chart(0), 60)
    await holds(NOTE)
  })

  test('with more marked than the chart he takes hold of, only that one and its words go', async () => {
    await open()
    await caret('one long', 'start')
    await line('two short').click({ modifiers: ['Shift'], position: { x: 40, y: 12 } })
    await drag(chart(1), chart(0), 20)
    await shows('plan / ({2} / two short) / ([1] / one long / one more)')
    await press('Control+z')
    await holds(DAY)
  })

  test('a bare chart put right on top of a loose line has that line for its words; one with words does not', async () => {
    await open([{ text: 'plan', at: today(8, 0) }, { text: 'long off the gap', at: today(9, 50) }, {}, { chart: 1, at: today(9, 52) }, {}, { chart: 2, at: today(10, 20) }, { text: 'two short', at: today(10, 21) }, {}, { text: 'water', at: today(10, 30) }], today(10, 40))
    const NOTE = 'plan / long off the gap / _ / ([1] / _) / ([2] / two short) / _ / water'
    await shows(NOTE)
    await drag(chart(0), line('long off the gap'), 3)
    await shows('plan / ({1} / _ / long off the gap) / _ / ([2] / two short) / _ / water')
    await press('Control+z')
    await shows(NOTE)
    await drag(chart(1), line('long off the gap'), 3)
    await shows('plan / ({2} / two short) / _ / long off the gap / _ / ([1] / _) / _ / water')
    await press('Control+z')
    await shows(NOTE)
  })

  test('a chart dragged into the room above a loose line stands there by itself, and the line stays with none', async () => {
    await open([{ chart: 1, at: today(8, 31) }, { text: 'one long', at: today(8, 33) }, {}, { text: 'loose thought', at: today(8, 40) }, { chart: 2, at: today(9, 2) }, { chart: 3, at: today(9, 3) }, { text: 'two short', at: today(9, 4) }])
    const NOTE = '([1] / one long) / _ / loose thought / ([2] / [3] / two short)'
    await shows(NOTE)
    for (const [nth, left] of [[1, '([3] / two short)'], [2, '([2] / two short)']] as const) {
      // Right under the words of the first chart: an empty line is between it and the loose one.
      await drag(chart(nth), line('one long'), 30)
      await shows(`([1] / one long) / ({${nth + 1}} / _) / _ / loose thought / ${left}`)
      await press('Control+z')
      await holds(NOTE)
    }
    // Right on top of the line, it is that line's.
    await drag(chart(1), line('loose thought'), 3)
    await shows('([1] / one long) / _ / ({2} / loose thought) / ([3] / two short)')
    await press('Control+z')
    await holds(NOTE)
  })

  test('a picture file dragged in shows where it lands, and never cuts a line', async () => {
    await open([{ text: 'a loose line that is a little longer', at: today(8, 0) }, ...day.slice(1)])
    const { page } = ctx
    const NOTE = 'a loose line that is a little longer / ([1] / one long / one more) / ([2] / two short)'
    /** Files from outside over a point of a line, and let go there. */
    const bring = async (words: string, across: number, kinds: string[], n = 5, file = { name: 'dropped.png', type: 'image/png' }): Promise<void> => {
      await line(words).scrollIntoViewIfNeeded()
      const box = (await line(words).boundingBox())!
      const base64 = (await chartPng(page, n)).toString('base64')
      await page.evaluate(
        ({ x, y, base64, kinds, file }) => {
          const transfer = new DataTransfer()
          transfer.items.add(new File([Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))], file.name, { type: file.type }))
          for (const kind of kinds) document.elementFromPoint(x, y)!.dispatchEvent(new DragEvent(kind, { bubbles: true, cancelable: true, clientX: x, clientY: y, dataTransfer: transfer }))
        },
        { x: box.x + across, y: box.y + box.height / 2, base64, kinds, file }
      )
    }
    const landing = page.locator('.picset-drop')
    // His copier's file opens the import sheet: it lands nowhere in the note.
    await bring('a loose line', 90, ['dragover'], 5, { name: 'fills.csv', type: 'text/csv' })
    await expect(landing).toHaveCount(0)
    await bring('a loose line', 90, ['dragover'])
    await expect(landing).toHaveCount(1)
    await page.evaluate(() => document.querySelector('.focus-editor .ProseMirror')!.dispatchEvent(new DragEvent('dragleave', { bubbles: true })))
    await expect(landing).toHaveCount(0)

    await bring('a loose line', 2, ['dragover', 'drop'])
    await shows('({5} / a loose line that is a little longer) / ([1] / one long / one more) / ([2] / two short)', 'at the start of a loose line: right on top of it')
    await expect(landing).toHaveCount(0)
    await press('Control+z')
    await shows(NOTE)
    await bring('one more', 30, ['dragover', 'drop'], 7)
    await shows('a loose line that is a little longer / ([1] / one long / one more) / ([7] / _) / ([2] / two short)', 'on a line of a chart: under its words')
  })
})

test.describe('what is a chart’s and what is nobody’s', () => {
  test('snapshots of a log start their own, a line the app wrote is nobody’s, and between two charts that touch there is room for a third', async () => {
    await open(
      [
        { chart: 1, at: today(9, 40) },
        { chart: 2, at: today(9, 41) },
        { text: 'for both', at: today(9, 42) },
        { chart: 3, caption: '10:02:10 \u00b7 ES1! 1,234.25', at: today(10, 2, 10) },
        { chart: 4, caption: '10:30:00 \u00b7 ES1! 1,236.00', at: today(10, 30) },
        { text: 'typed under the second', at: today(10, 31) },
        { text: '10:33:05 \u2014 in on the retest', at: today(10, 33, 5) }
      ],
      today(10, 40)
    )
    const rest = '([3]) / ([4] / typed under the second) / 10:33:05 \u2014 in on the retest'
    await shows(`([1] / [2] / for both) / ${rest}`)
    await chart(0).click({ delay: 25 })
    await press('ArrowDown')
    await paste(6)
    await shows(`([1] / _) / ([6] / _) / ([2] / for both) / ${rest}`)
    await press('Control+z')
    await shows(`([1] / [2] / for both) / ${rest}`)
    await chart(0).click({ delay: 25 })
    await paste(6)
    await shows(`([1] / [2] / for both) / ([6] / _) / ${rest}`)
  })

  test('a copy with his ink on it goes right under its chart and shares its words; a drawing is a chart too', async () => {
    await open()
    const { page } = ctx
    const stroke = async (): Promise<void> => {
      await page.getByTestId('drawing-space').waitFor()
      await page.waitForTimeout(700)
      await page.mouse.move(220, 300)
      await page.mouse.down()
      await page.mouse.move(420, 380, { steps: 8 })
      await page.mouse.up()
      await press('Control+Enter')
      await page.getByTestId('drawing-space').waitFor({ state: 'detached' })
    }
    await editorBody(page).locator('.image-node').first().hover()
    await editorBody(page).locator('.image-node').first().getByRole('button', { name: 'Draw on this' }).click()
    await stroke()
    await shows('plan / ([1] / {1} / one long / one more) / ([2] / two short)')
    await type('typed after it')
    await shows('plan / ([1] / [1] / typed after it / one long / one more) / ([2] / two short)')
    await press('Control+z')
    await press('Control+z')
    await holds(DAY)
    await caret('two short', 'end')
    await press('Control+Shift+D')
    await stroke()
    await shows(`${DAY} / ([drawn] / _)`)
    await type('about the drawing')
    await shows(`${DAY} / ([drawn] / about the drawing)`)
  })

  test('sixty lines, a list, a quote and a checklist are all its words; under a line across nothing is', async () => {
    const block = (kind: string, item: string, words: string): Part => ({ node: { type: kind, content: [{ type: item, content: [{ type: 'paragraph', content: [{ type: 'text', text: words }] }] }] } })
    const lines = Array.from({ length: 60 }, (_, i) => `line ${i + 1}`)
    await open([
      { chart: 1, at: today(9, 40) },
      ...lines.map((text) => ({ text, at: today(9, 41) })),
      block('bulletList', 'listItem', 'an item'),
      { node: { type: 'blockquote', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'a quote' }] }] } },
      block('taskList', 'taskItem', 'a task'),
      { node: { type: 'horizontalRule' } },
      { text: 'under the line across', at: today(10, 0) }
    ])
    await shows(`([1] / ${lines.join(' / ')} / an item / a quote / a task) / _ / under the line across`)
  })

  test('a picture inside a quote or a list has no sheet, and a note only opened and left is stored as it was', async () => {
    const { app, page } = ctx
    await open()
    // As an older note could hold them.
    const inside = await app.evaluate(() => (globalThis as unknown as { __tnTest: Handle }).__tnTest.library.listLive()[0]!.content.content!.filter((node) => node.type === 'noteImage'))
    await leave()
    const text = (words: string) => ({ type: 'paragraph', content: [{ type: 'text', text: words }] })
    await seedNote(app, page, 'made-up inside', [
      { text: 'above', at: today(9, 0) },
      { node: { type: 'blockquote', content: [text('quoted'), inside[0]!, text('under it')] } },
      { node: { type: 'bulletList', content: [{ type: 'listItem', content: [text('an item'), inside[1]!] }] } },
      { text: 'below', at: today(9, 30) }
    ])
    await page.reload()
    await page.waitForSelector('.app[data-ready="true"]')
    const read = (): Promise<string> => app.evaluate(() => JSON.stringify((globalThis as unknown as { __tnTest: Handle }).__tnTest.library.listLive()))
    const before = await read()
    for (const [title, want] of [['made-up inside', 'above / quoted [in it] under it / an item [in it] / below'], ['made-up day', DAY]] as const) {
      await go(title)
      await shows(want)
      await leave()
    }
    await page.waitForTimeout(1500)
    expect(await read()).toBe(before)
  })
})

test('the note goes over half and back: every sheet is still where it was', async () => {
  await open([...Array.from({ length: 6 }, (_, i) => ({ text: `loose ${i}`, at: today(8, i) })), { chart: 1, at: today(9, 40) }, { text: 'one', at: today(9, 41) }])
  const loose = 'loose 0 / loose 1 / loose 2 / loose 3 / loose 4 / loose 5'
  const most = (): Promise<boolean> => editorBody(ctx.page).evaluate((root) => root.classList.contains('picsets'))
  await shows(`${loose} / ([1] / one)`)
  expect(await most()).toBe(false)
  await caret('one', 'end')
  const more = Array.from({ length: 16 }, (_, i) => `w${i}`)
  for (const words of more) {
    await press('Enter')
    await type(words)
  }
  await shows(`${loose} / ([1] / one / ${more.join(' / ')})`)
  expect(await most()).toBe(true)
  for (let i = 0; i < 40; i++) await press('Control+z')
  await shows(`${loose} / ([1] / one)`)
  expect(await most()).toBe(false)
})

for (const scale of ['1.25', '1.5'])
  test(`the pieces of a sheet join without a seam at ${scale}`, async () => {
    await ctx.quit()
    ctx = await launch({ size: { width: 596, height: 1400 }, args: [`--force-device-scale-factor=${scale}`] })
    const { page } = ctx
    const list = { type: 'bulletList', content: ['x', 'y'].map((text) => ({ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] })) }
    const quote = { type: 'blockquote', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'a quote' }] }] }
    await open([{ chart: 1, at: today(9, 0) }, { text: 'one', at: today(9, 1) }, { text: 'two', at: today(9, 2) }, { node: list }, { node: quote }, { text: 'three', at: today(9, 3) }, {}, { text: 'loose', at: today(9, 4) }])
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
    await page.locator('.focus-scroll').evaluate((el) => (el.scrollTop = 0))
    await page.waitForTimeout(400)
    const picture = (await page.screenshot({ scale: 'device' })).toString('base64')
    const seen = await page.evaluate(async (base64) => {
      const image = new Image()
      image.src = `data:image/png;base64,${base64}`
      await image.decode()
      const canvas = document.createElement('canvas')
      canvas.width = image.width
      canvas.height = image.height
      const g = canvas.getContext('2d', { willReadFrequently: true })!
      g.drawImage(image, 0, 0)
      const ratio = window.devicePixelRatio
      const root = document.querySelector('.focus-editor .ProseMirror')!
      const top = root.querySelector(':scope > .picset-top')!
      const foot = root.querySelector(':scope > .picset-foot')!
      const sheet = getComputedStyle(top).backgroundColor.match(/[\d.]+/g)!.slice(0, 3).map(Number)
      let joints = 0
      let other = 0
      for (let el = top; el !== foot; el = el.nextElementSibling!) {
        const box = el.getBoundingClientRect()
        joints++
        // The rows around the joint, in the sheet's own margin at both sides.
        for (const x of [box.left + 4, box.right - 4])
          for (let row = Math.floor(box.bottom * ratio) - 3; row <= Math.floor(box.bottom * ratio) + 3; row++) {
            const pixel = g.getImageData(Math.round(x * ratio), row, 1, 1).data
            if (sheet.some((want, k) => Math.abs(want - pixel[k]!) > 1)) other++
          }
      }
      return { joints, other }
    }, picture)
    expect(seen).toEqual({ joints: 5, other: 0 })
  })

test('a chart put between two words of a line takes the blank with it, and Ctrl+Z brings the line back as it was', async () => {
  await open([{ text: 'left half of it right half of it', at: today(8, 0) }], today(8, 5))
  const NOTE = 'left half of it right half of it'
  for (const at of ['left half of it'.length, 'left half of it '.length]) {
    await caret('left half', at)
    await paste(5)
    // As the note has it, blanks and all.
    const halves = await editorBody(ctx.page).locator('> p').evaluateAll((lines) => lines.map((line) => line.textContent!).filter(Boolean))
    expect(halves.map((half) => half.trimEnd())).toEqual(['left half of it', 'right half of it'])
    await press('Control+z')
    await expect.poll(() => editorBody(ctx.page).locator('> p').first().evaluate((el) => el.textContent)).toBe(NOTE)
    await shows(NOTE)
    await pause()
  }
})

test('the words "Add a caption" stand in the middle of their field at every text size', async () => {
  await open()
  const { page } = ctx
  for (const fontSize of [13, 17, 22, 28]) {
    await page.evaluate((size) => window.tn.setPreferences({ fontSize: size }), fontSize)
    await chart(0).click()
    const field = editorBody(page).locator('.image-caption').first()
    await expect(field).toBeVisible()
    await page.waitForTimeout(200)
    const { height, needs, row, above, below } = await field.evaluate((el) => {
      const { height, lineHeight, paddingTop, paddingBottom } = getComputedStyle(el)
      return { height: parseFloat(height), needs: el.scrollHeight, row: parseFloat(lineHeight), above: parseFloat(paddingTop), below: parseFloat(paddingBottom) }
    })
    expect(needs, `nothing is cut at ${fontSize}`).toBeLessThanOrEqual(Math.ceil(height))
    expect(above).toBe(below)
    expect(Math.abs(height - row - above - below), `as high as its row at ${fontSize}`).toBeLessThan(1)
  }
})
