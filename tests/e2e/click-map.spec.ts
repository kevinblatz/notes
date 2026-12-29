/**
 * He clicks anywhere in an open note and types: the letter is where he clicked. A grid of points over a
 * note with everything in it, narrow and wide; where each letter must be is worked out here from what
 * stands on the screen before the click (`placeFor`), never read from a list. Made-up charts and words only.
 */
import { expect, test } from './fixtures'
import { editorBody, focusView, noteByText } from './helpers'
import { launch, type Launched } from './launch'
import { seedNote, setNow, today, type Block, type Part } from './photo-kit'

const words = (text: string): Block => ({ type: 'paragraph', content: [{ type: 'text', text }] })
const NOTE: Part[] = [
  { chart: 1, at: today(8, 1) }, { text: 'the first one', at: today(8, 2) },
  {}, { text: 'plan for the day', at: today(8, 5) }, { text: 'and a second thought', at: today(8, 6) },
  { node: { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'levels' }] } },
  { node: { type: 'bulletList', content: ['the high', 'the low'].map((text) => ({ type: 'listItem', content: [words(text)] })) } },
  { node: { type: 'blockquote', content: [words('sit on your hands')] } },
  { node: { type: 'taskList', content: ['sized right', 'waited for it'].map((text) => ({ type: 'taskItem', attrs: { checked: false }, content: [words(text)] })) } },
  { text: 'flat until ten', at: today(8, 20) },
  { chart: 2, at: today(8, 31) }, { text: 'one long', at: today(8, 33) }, { text: 'one more', at: today(8, 34) }, { text: 'out at the gap', at: today(8, 35) },
  { chart: 3, at: today(9, 2) }, {},
  { chart: 4, at: today(9, 10) }, { chart: 5, at: today(9, 11) }, { text: 'both of them', at: today(9, 12) },
  { node: { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'after lunch' }] } },
  { chart: 6, at: today(9, 20) }
]

interface Box { left: number; right: number; top: number; bottom: number }
/** A block of the note on the screen: a chart, or lines of words with where their letters end. */
interface Seen extends Box { kind: 'chart' | 'empty' | 'words'; sheet: string; lines: Array<Box & { text: string; end: number }> }
interface Screen { title: Box; blocks: Seen[] }

let ctx: Launched
test.afterEach(() => ctx.quit())

async function open(size: { width: number; height: number }): Promise<void> {
  ctx = await launch({ size })
  const { app, page } = ctx
  await setNow(app, today(9, 40))
  await seedNote(app, page, 'Tuesday', NOTE)
  await page.reload()
  await page.waitForSelector('.app[data-ready="true"]')
  await noteByText(page, 'Tuesday').focus()
  await page.keyboard.press('Enter')
  await expect(focusView(page)).toBeVisible()
  await page.waitForFunction(() => Array.from(document.querySelectorAll<HTMLImageElement>('.focus-editor img')).every((img) => img.complete && img.naturalWidth > 0))
  await page.waitForTimeout(300)
  // Small charts, so that the grid is mostly over what is between them. The note as it is now is what every click starts from.
  await editorBody(page).evaluate((root) => {
    const { editor } = root as unknown as { editor: any }
    const { tr } = editor.state
    editor.state.doc.forEach((node: any, pos: number) => node.type.name === 'noteImage' && tr.setNodeMarkup(pos, undefined, { ...node.attrs, width: 24 }))
    editor.view.dispatch(tr)
    const { constructor: State, plugins, doc, selection } = editor.state
    // The caret at the far end of it, where a click that does nothing leaves the letter.
    ;(window as any).asItWas = () => editor.view.updateState(State.create({ doc, plugins, selection }))
  })
  await page.waitForTimeout(200)
}

/** The note as it was, the place `y` of it in the middle of the window; what is on the screen then. */
const start = (y: number): Promise<Screen & { scrolled: number }> =>
  editorBody(ctx.page).evaluate(async (root, y) => {
    ;(window as any).asItWas()
    // A chart that was moved by the letter before is drawn anew, a moment later.
    const drawnAll = (): boolean => Array.from(root.querySelectorAll('.node-noteImage')).every((el) => (el.querySelector('img')?.getBoundingClientRect().height ?? 0) > 40)
    do await new Promise((resolve) => requestAnimationFrame(resolve))
    while (!drawnAll())
    const scroller = root.closest('.focus-scroll')!
    scroller.scrollTop = Math.max(0, y - scroller.clientHeight / 2)
    const box = (el: Element): Box => (({ left, right, top, bottom }) => ({ left, right, top, bottom }))(el.getBoundingClientRect())
    interface Box { left: number; right: number; top: number; bottom: number }
    const { doc } = (root as any).editor.state
    const drawn = Array.from(root.children).filter((el) => !el.matches('.ProseMirror-widget'))
    const most = root.classList.contains('picsets')
    let sheet = 0
    const blocks = drawn.map((el, index) => {
      const on = most ? !el.classList.contains('picset-off') : el.classList.contains('picset')
      if (el.classList.contains('picset-top')) sheet++
      const lines = (el.matches('p, h2') ? [el] : Array.from(el.querySelectorAll('p, h2'))).map((line) => {
        const letters = document.createRange()
        letters.selectNodeContents(line)
        const ends = Array.from(line.childNodes).filter((node) => node.nodeType === 3).map((node) => { letters.selectNodeContents(node); return letters.getBoundingClientRect().right })
        return { ...box(line), text: line.textContent ?? '', end: Math.max(line.getBoundingClientRect().left, ...ends) }
      })
      const node = doc.child(index)
      return { ...box(el), kind: node.type.name === 'noteImage' ? 'chart' : node.textContent ? 'words' : 'empty', sheet: on ? String(sheet) : '', lines: node.type.name === 'noteImage' ? [] : lines } as any
    })
    return { title: box(document.querySelector('.focus-title')!), blocks, scrolled: scroller.scrollTop }
  }, y)

/** The note in one line: `[3]` a chart, `_` an empty line, the sheets in ( ); and the title before it. */
const shown = (): Promise<string> =>
  editorBody(ctx.page).evaluate((root) => {
    const { doc } = (root as any).editor.state
    const read = (node: any): string => (node.type.name === 'noteImage' ? `[${node.attrs.naturalWidth % 100}]` : node.isTextblock ? node.textContent || '_' : (() => { const all: string[] = []; node.forEach((child: any) => all.push(read(child))); return all.join(' + ') })())
    const most = root.classList.contains('picsets')
    const says = Array.from(root.children).filter((el) => !el.matches('.ProseMirror-widget')).map((el, index) => {
      const on = most ? !el.classList.contains('picset-off') : el.classList.contains('picset')
      return `${on && el.classList.contains('picset-top') ? '(' : ''}${read(doc.child(index))}${on && el.classList.contains('picset-foot') ? ')' : ''}`
    })
    return `${document.querySelector<HTMLTextAreaElement>('.focus-title')!.value} | ${says.join(' / ')}`
  })

/** Under so many px between two lines there is no room of its own: the nearer line is meant. */
const ROOM = 12

/** Where a letter must be after a click there, in words, and whether the note then says so. */
function placeFor({ title, blocks }: Screen, x: number, y: number): { what: string; free: boolean; right: (now: string) => boolean } {
  const read = (now: string): string[] => now.slice(now.indexOf(' | ') + 3).split(' / ')
  const bare = (block: string): string => block.replace(/^\(|\)$/g, '')
  if (y <= title.bottom) return { what: 'in the title', free: false, right: (now) => (x < title.left ? now.startsWith('XTuesday |') : /^[^|]*X/.test(now)) }
  const under = blocks.findIndex(({ bottom }) => bottom > y)
  const index = under < 0 ? blocks.length : under
  const here = blocks[index]
  const inLine = (line: { text: string; left: number; end: number }) => ({
    what: `in "${line.text}"${x < line.left ? ', before it' : x > line.end + 2 ? ', after it' : ''}`,
    free: false,
    right: (now: string): boolean => {
      const [before, after] = [`X${line.text}`, `${line.text}X`]
      const parts = read(now).flatMap((block) => bare(block).split(' + '))
      if (x < line.left) return parts.includes(before)
      if (x > line.end + 2) return parts.includes(after)
      return parts.some((part) => part.includes('X') && part.replace('X', '') === line.text)
    }
  })
  /** On a line of its own between two blocks, on no sheet. */
  const between = (index: number) => ({
    what: `between block ${index - 1} and ${index}, on no sheet`,
    free: true,
    right: (now: string): boolean => {
      const said = read(now)
      const at = said.indexOf('X')
      // What stood above still stands above it, what stood below below it, the empty lines aside.
      const full = (some: string[]): number => some.filter((block) => bare(block) !== '_').length
      return at >= 0 && full(said.slice(0, at)) === blocks.slice(0, index).filter(({ kind }) => kind !== 'empty').length && !onSheet(said, at)
    }
  })
  if (here && here.top <= y) {
    if (here.kind === 'chart') return { what: `right under chart ${index}`, free: false, right: (now) => bare(read(now)[index + 1] ?? '') === 'X' }
    if (here.kind === 'words') return inLine(nearest(here.lines, y))
    if (here.sheet) return { what: 'on the line kept for the chart', free: false, right: (now) => bare(read(now)[index] ?? '') === 'X' }
    return between(index + 1)
  }
  const above = blocks[index - 1]
  if (!here && above?.kind === 'empty') return { what: 'on the line kept for the last chart', free: false, right: (now) => bare(read(now)[index - 1] ?? '') === 'X' }
  // The empty line under a sheet, and what is around it.
  if (above?.kind === 'empty') return between(index)
  const room = (here?.top ?? Infinity) - (above?.bottom ?? title.bottom)
  if (room > ROOM && (here?.sheet || above?.sheet || !here)) return between(index)
  return inLine(nearest([...(above?.lines ?? []), ...(here?.lines ?? [])], y))
}
const nearest = <T extends Box>(lines: T[], y: number): T => lines.reduce((a, b) => (Math.max(b.top - y, y - b.bottom) < Math.max(a.top - y, y - a.bottom) ? b : a))
function onSheet(said: string[], at: number): boolean {
  let open = false
  for (let index = 0; index <= at; index++) {
    if (said[index]!.startsWith('(')) open = true
    if (index === at) return open
    if (said[index]!.endsWith(')')) open = false
  }
  return false
}
/** The same words, charts and order, with one letter more. */
const rest = (now: string): string => now.slice(now.indexOf(' | ') + 3).replace('X', '').split(' / ').map((block) => block.replace(/[()]/g, '')).filter((block) => block !== '_' && block !== '').join(' / ')

for (const [name, size] of [['narrow', { width: 745, height: 1010 }], ['wide', { width: 1500, height: 960 }]] as const) {
  test(`wherever he clicks he writes there: ${name}`, async () => {
    test.setTimeout(120_000)
    await open(size)
    const { page } = ctx
    const first = await start(0)
    const before = rest(await shown())
    const { left, right } = first.blocks[1]!.lines[0]!
    // Left of the text (in a wide window on the times that stand there), on the words, beside a chart and the words, right of the text.
    const columns = [left - 30, left + 26, left + (right - left) * 0.62, right + 16]
    const end = first.blocks.at(-1)!.bottom + 150
    const wrong: string[] = []
    let [clicks, free] = [0, 0]
    let column = 0
    for (let y = first.title.top + 6; y < end; y += 4.6, column = (column + 1) % columns.length) {
      const x = columns[column]!
      const screen = await start(y)
      const at = y - screen.scrolled
      const want = placeFor(screen, x, at)
      // A box to tick, Add tag: they are no place to write.
      if (await page.evaluate(([x, y]) => document.elementFromPoint(x!, y!)?.closest('button, input') !== null, [x, at])) continue
      // Right on an edge, half a pixel decides.
      if (placeFor(screen, x, at - 1).what !== want.what || placeFor(screen, x, at + 1).what !== want.what) continue
      await page.mouse.click(x, at, { delay: 20 })
      await page.keyboard.type('X')
      const now = await shown()
      clicks++
      if (want.free) free++
      if (!want.right(now) || rest(now) !== before) wrong.push(`x ${Math.round(x)} y ${Math.round(y)}: ${want.what}, but ${now}`)
      if (now.startsWith('Tuesday |')) continue
      await page.locator('.focus-title').fill('Tuesday')
    }
    expect(wrong.slice(0, 12), `${wrong.length} of ${clicks} clicks`).toEqual([])
    expect(clicks).toBeGreaterThan(240)
    expect(free).toBeGreaterThan(40)
  })
}

/** Of the note as it was, where to click: `at` a place on the screen, from what stands there. */
async function spot(y: number, at: (blocks: Seen[]) => { x: number; y: number }): Promise<{ x: number; y: number }> {
  return at((await start(y)).blocks)
}

test('two clicks are a click where there are no words, three where there is no line, and so is one with a hand that slips', async () => {
  await open({ width: 745, height: 1010 })
  const { page } = ctx
  const { blocks } = await start(0)
  const down = (index: number): number => blocks[index]!.top
  const says = async (want: string, why: string): Promise<void> => expect.poll(async () => ` / ${(await shown()).split(' | ')[1]} / `, { message: why }).toContain(` / ${want} / `)
  /** Later than any click that would make a double click with it. */
  const pause = (): Promise<void> => page.waitForTimeout(560)
  const room = (index: number) => (all: Seen[]) => ({ x: all[1]!.lines[0]!.left + 140, y: (all[index - 1]!.bottom + all[index]!.top) / 2 })
  const beside = (index: number) => (all: Seen[]) => ({ x: all[index]!.lines[0]!.end + 90, y: all[index]!.lines[0]!.top + 12 })

  for (const clickCount of [2, 3]) {
    let at = await spot(down(14), room(14))
    await page.mouse.click(at.x, at.y, { clickCount, delay: 20 })
    await page.keyboard.type('X')
    await says('out at the gap) / _ / X / ([3]', `${clickCount} clicks between two charts`)
    await pause()
    // Three beside its words mark the whole line, as everywhere.
    for (const [index, line] of clickCount === 3 ? [] : ([[4, 'and a second thought'], [11, 'one long'], [7, 'sit on your hands']] as const)) {
      at = await spot(down(index), beside(index))
      await page.mouse.click(at.x, at.y, { clickCount, delay: 20 })
      await page.keyboard.type('X')
      await says(`${line}X`, `${clickCount} clicks beside a line: none of its words is gone`)
      await pause()
    }
  }
  // On a word they mark it, as everywhere: on Windows with the space behind it.
  let at = await spot(down(4), (all) => ({ x: all[4]!.lines[0]!.left + 75, y: all[4]!.lines[0]!.top + 12 }))
  await page.mouse.dblclick(at.x, at.y, { delay: 20 })
  await page.keyboard.type('X')
  await says(process.platform === 'win32' ? 'and a Xthought' : 'and a X thought', 'a word')
  await pause()

  // On a chart they open it bigger; back in the note he writes under it.
  at = await spot(down(10), (all) => ({ x: all[10]!.left + 70, y: all[10]!.top + 50 }))
  await page.mouse.dblclick(at.x, at.y, { delay: 20 })
  await expect(page.getByTestId('image-preview')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('image-preview')).toHaveCount(0)
  await page.keyboard.type('X')
  await expect.poll(shown).toContain('([2] / X / one long')
  await pause()

  at = await spot(down(14), room(14))
  await page.mouse.move(at.x, at.y)
  await page.mouse.down()
  await page.mouse.move(at.x + 7, at.y + 3)
  await page.mouse.up()
  await page.waitForTimeout(60)
  await page.keyboard.type('X')
  await says('out at the gap) / _ / X / ([3]', 'a hand that slips')
  await pause()

  // Words can still be marked from there.
  at = await spot(down(14), room(14))
  await page.mouse.move(at.x, at.y)
  await page.mouse.down()
  await page.mouse.move(at.x - 60, at.y - 24, { steps: 4 })
  await page.mouse.move(at.x - 110, at.y - 30, { steps: 4 })
  await page.mouse.up()
  await page.waitForTimeout(60)
  expect(await page.evaluate(() => window.getSelection()!.toString().trim().length)).toBeGreaterThan(3)
})

test('before he clicks he sees where he would write, and before he types whether it goes with a chart', async () => {
  await open({ width: 745, height: 1010 })
  const { page } = ctx
  const mark = page.locator('.free-here')
  /** The charts and lines the line down the side stands beside, or nothing. */
  const beside = (): Promise<string> =>
    editorBody(page).evaluate((root) => {
      const [top, foot] = ['top', 'foot'].map((end) => root.querySelector(`.picset-here.picset-${end}`))
      if (!top || !foot) return ''
      const line = getComputedStyle(top, '::before')
      const all = Array.from(root.children).filter((el) => !el.matches('.ProseMirror-widget'))
      const { doc } = (root as any).editor.state
      const said = all.slice(all.indexOf(top), all.indexOf(foot) + 1).map((el) => { const node = doc.child(all.indexOf(el)); return node.type.name === 'noteImage' ? `[${node.attrs.naturalWidth % 100}]` : node.textContent || '_' })
      const [from, to] = [top.getBoundingClientRect().top, foot.getBoundingClientRect().bottom]
      // From the one to the other, the round corners aside.
      const tall = parseFloat(line.height)
      return line.content !== 'none' && tall > (to - from) * 0.6 && tall < to - from ? said.join(' / ') : `drawn ${tall} px of ${to - from}`
    })
  const { blocks } = await start(0)
  const down = (index: number): number => blocks[index]!.top
  const left = blocks[3]!.lines[0]!.left

  const all = (await start(down(14))).blocks
  const [above, below] = [all[13]!, all[14]!]
  expect(below.top - above.bottom).toBeGreaterThanOrEqual(28)
  expect(below.top - above.bottom).toBeLessThanOrEqual(32)
  const before = await editorBody(page).evaluate((root) => root.getBoundingClientRect().height)
  // The page says that it scrolled a frame later.
  await page.waitForTimeout(80)
  await page.mouse.move(left + 200, (above.bottom + below.top) / 2)
  await expect(mark).toHaveCount(1)
  const box = (await mark.boundingBox())!
  expect(Math.abs(box.x - left)).toBeLessThanOrEqual(1)
  expect(box.y).toBeGreaterThanOrEqual(above.bottom)
  expect(box.y + box.height).toBeLessThanOrEqual(below.top)
  expect(await editorBody(page).evaluate((root) => root.getBoundingClientRect().height), 'nothing moves').toBe(before)
  expect(await page.evaluate(([x, y]) => getComputedStyle(document.elementFromPoint(x!, y!)!).cursor, [left + 200, (above.bottom + below.top) / 2])).toMatch(/text$/)
  // On a line there is nothing to show.
  await page.mouse.move(left + 40, above.bottom - 20)
  await expect(mark).toHaveCount(0)

  await page.mouse.click(left + 40, above.bottom - 20)
  await expect.poll(beside).toBe('[2] / one long / one more / out at the gap')
  await page.mouse.move(left + 200, (above.bottom + below.top) / 2)
  await expect(mark).toHaveCount(1)
  await page.waitForTimeout(560)
  await page.mouse.click(left + 200, (above.bottom + below.top) / 2)
  await expect(mark).toHaveCount(0)
  await expect.poll(beside, { message: 'a line of its own goes with none' }).toBe('')
  await page.keyboard.type('flat')
  await expect.poll(beside).toBe('')
  await expect(mark).toHaveCount(0)

  // Under a chart with no words the line kept for them; Enter on it stays with the chart, Enter again leaves it.
  await start(down(15))
  await page.keyboard.press('Control+End')
  await expect.poll(beside).toBe('[6] / _')
  await page.keyboard.press('Enter')
  await expect.poll(beside).toBe('[6] / _ / _')
  await page.keyboard.press('Enter')
  await expect.poll(beside).toBe('')
  await page.keyboard.press('Backspace')
  await expect.poll(beside).toBe('[6] / _ / _')
  // A chart that is chosen is written under. In the title he writes on none.
  const now = (await start(down(16))).blocks
  await page.mouse.click(now[16]!.left + 60, now[16]!.top + 40)
  await expect.poll(beside).toBe('[4] / [5] / both of them')
  await page.locator('.focus-title').evaluate((title: HTMLTextAreaElement) => title.focus({ preventScroll: true }))
  await expect.poll(() => editorBody(page).evaluate((root) => getComputedStyle(root.querySelector('.picset-top.picset-here')!, '::before').content)).toBe('none')
})
