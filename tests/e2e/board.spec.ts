import { expect, test } from './fixtures'
import { boardLabels, clickEmptySpace, collectConsoleErrors, copyImageToClipboard, dragNote, editorBody, focusView, layoutBoxes, makePng, noteByText, notes, storedLayout, storedNotes, writeNote, type TestHandle } from './helpers'
import { launch, setWindowSize, type Launched } from './launch'
import { seedNote } from './photo-kit'

let ctx: Launched
let errors: string[]

test.beforeEach(async () => {
  ctx = await launch({ size: { width: 960, height: 1000 } })
  errors = await collectConsoleErrors(ctx.page)
})
test.afterEach(async () => {
  expect(errors, 'no console errors').toEqual([])
  await ctx.quit()
})

const LETTERS = ['Alpha', 'Bravo', 'Charlie', 'Delta', 'Echo']

async function seed(page: Launched['page'], names = LETTERS): Promise<void> {
  for (const name of names) await writeNote(page, [`${name} note`, `Details for ${name.toLowerCase()}.`])
}

const flat = (layout: string[][]): string[] => layout.flat().sort()
const ALL = LETTERS.map((name) => `${name} note`).sort()

test('new notes land where the click was: between rows, beside a note, or at the end', async () => {
  const { page, app } = ctx
  await seed(page, ['Alpha', 'Bravo'])
  await expect.poll(() => storedLayout(app)).toEqual([['Alpha note'], ['Bravo note']])

  // The gap between the two notes.
  const a = (await noteByText(page, 'Alpha note').boundingBox())!
  const b = (await noteByText(page, 'Bravo note').boundingBox())!
  await page.mouse.click(a.x + 300, (a.y + a.height + b.y) / 2)
  await expect(focusView(page)).toBeVisible()
  await page.keyboard.type('Between note')
  await page.keyboard.press('Control+Enter')
  await expect.poll(() => storedLayout(app)).toEqual([['Alpha note'], ['Between note'], ['Bravo note']])

  // The margin to the right of Bravo: side by side with it.
  const b2 = (await noteByText(page, 'Bravo note').boundingBox())!
  await page.mouse.click(b2.x + b2.width + 14, b2.y + b2.height / 2)
  await expect(focusView(page)).toBeVisible()
  await page.keyboard.type('Beside note')
  await page.keyboard.press('Control+Enter')
  await expect.poll(() => storedLayout(app)).toEqual([['Alpha note'], ['Between note'], ['Bravo note', 'Beside note']])
  const pair = await layoutBoxes(page, ['Bravo note', 'Beside note'])
  expect(pair['Beside note']!.y).toBe(pair['Bravo note']!.y)
  expect(pair['Beside note']!.x).toBeGreaterThan(pair['Bravo note']!.x + pair['Bravo note']!.width)

  // The open space below everything: appended at the end.
  await clickEmptySpace(page)
  await page.keyboard.type('Last note')
  await page.keyboard.press('Control+Enter')
  await expect.poll(() => storedLayout(app)).toEqual([['Alpha note'], ['Between note'], ['Bravo note', 'Beside note'], ['Last note']])
})

test('drag notes above, below, left and right, including around a full pair, without losing any', async () => {
  const { page, app } = ctx
  await seed(page)
  await expect.poll(() => storedLayout(app)).toEqual(LETTERS.map((n) => [`${n} note`]))

  // Above: Echo to the top.
  await dragNote(page, 'Echo note', 'Alpha note', 0.5, 0.15)
  await expect.poll(() => storedLayout(app)).toEqual([['Echo note'], ['Alpha note'], ['Bravo note'], ['Charlie note'], ['Delta note']])

  // Below: Echo back under Charlie.
  await dragNote(page, 'Echo note', 'Charlie note', 0.5, 0.85)
  await expect.poll(() => storedLayout(app)).toEqual([['Alpha note'], ['Bravo note'], ['Charlie note'], ['Echo note'], ['Delta note']])

  // Right: Bravo beside Alpha.
  await dragNote(page, 'Bravo note', 'Alpha note', 0.93, 0.5)
  await expect.poll(() => storedLayout(app)).toEqual([['Alpha note', 'Bravo note'], ['Charlie note'], ['Echo note'], ['Delta note']])

  // Left of a full pair: Charlie takes the left slot, Bravo is displaced into its own row below.
  await dragNote(page, 'Charlie note', 'Alpha note', 0.06, 0.5)
  await expect.poll(() => storedLayout(app)).toEqual([['Charlie note', 'Alpha note'], ['Bravo note'], ['Echo note'], ['Delta note']])

  // Right of a full pair: Delta takes the right slot, Charlie is displaced into its own row above.
  await dragNote(page, 'Delta note', 'Alpha note', 0.97, 0.5)
  await expect.poll(() => storedLayout(app)).toEqual([['Charlie note'], ['Alpha note', 'Delta note'], ['Bravo note'], ['Echo note']])

  // Swap sides inside the pair.
  await dragNote(page, 'Alpha note', 'Delta note', 0.97, 0.5)
  await expect.poll(() => storedLayout(app)).toEqual([['Charlie note'], ['Delta note', 'Alpha note'], ['Bravo note'], ['Echo note']])

  // Out of the pair to a row of its own, by dragging into the open space below the last note.
  await dragNote(page, 'Alpha note', 'Echo note', 0.5, 3.2)
  await expect.poll(() => storedLayout(app)).toEqual([['Charlie note'], ['Delta note'], ['Bravo note'], ['Echo note'], ['Alpha note']])

  // Every note is still there, with its words intact.
  expect(flat(await storedLayout(app))).toEqual(ALL)
  const stored = await storedNotes(app)
  expect(stored).toHaveLength(5)
  for (const name of LETTERS) expect(stored.some((n) => n.plainText === `${name} note\nDetails for ${name.toLowerCase()}.`)).toBe(true)
  await expect(notes(page)).toHaveCount(5)

  // Undo restores the previous arrangement (Ctrl+Z on the board, or the toast's Undo).
  await page.keyboard.press('Control+z')
  await expect.poll(() => storedLayout(app)).toEqual([['Charlie note'], ['Delta note', 'Alpha note'], ['Bravo note'], ['Echo note']])
  await page.keyboard.press('Control+z')
  await expect.poll(() => storedLayout(app)).toEqual([['Charlie note'], ['Alpha note', 'Delta note'], ['Bravo note'], ['Echo note']])
})

test('the board shows the landing place while dragging and Esc cancels the move', async () => {
  const { page, app } = ctx
  await seed(page, ['Alpha', 'Bravo', 'Charlie'])
  const before = await storedLayout(app)
  const source = noteByText(page, 'Charlie note')
  await source.hover({ position: { x: 30, y: 12 } })
  const handle = (await source.locator('.note-handle').boundingBox())!
  await page.mouse.move(handle.x + 8, handle.y + 8)
  await page.mouse.down()
  await page.mouse.move(handle.x, handle.y + 20, { steps: 3 })
  const target = (await noteByText(page, 'Alpha note').boundingBox())!
  await page.mouse.move(target.x + target.width * 0.5, target.y + 6, { steps: 8 })
  // Live preview: the placeholder is now first, the others have moved down, nothing is hidden or merged.
  await expect.poll(() => boardLabels(page)).toEqual(['Charlie note', 'Alpha note', 'Bravo note'])
  await expect(page.locator('.note.is-placeholder')).toHaveCount(1)
  await expect(page.locator('.drag-chip')).toHaveText('Charlie note')
  await page.waitForTimeout(250)
  await page.screenshot({ path: 'tests/e2e/shots/drag-preview.png' })
  // The stored layout does not change until the drop.
  await expect.poll(() => storedLayout(app)).toEqual(before)
  await page.keyboard.press('Escape')
  await page.mouse.up()
  await expect(page.locator('.note.is-placeholder')).toHaveCount(0)
  expect(await boardLabels(page)).toEqual(['Alpha note', 'Bravo note', 'Charlie note'])
  await expect.poll(() => storedLayout(app)).toEqual(before)
})

test('rearranging with the keyboard, and through the note menu', async () => {
  const { page, app } = ctx
  await seed(page, ['Alpha', 'Bravo', 'Charlie'])
  await noteByText(page, 'Charlie note').focus()
  await page.keyboard.press('Alt+ArrowUp')
  await expect.poll(() => storedLayout(app)).toEqual([['Alpha note'], ['Charlie note'], ['Bravo note']])
  // Focus stays on the moved note, so it can keep moving.
  await expect(noteByText(page, 'Charlie note')).toBeFocused()
  await page.keyboard.press('Alt+ArrowRight')
  await expect.poll(() => storedLayout(app)).toEqual([['Alpha note', 'Charlie note'], ['Bravo note']])
  await page.keyboard.press('Alt+ArrowLeft')
  await expect.poll(() => storedLayout(app)).toEqual([['Charlie note', 'Alpha note'], ['Bravo note']])
  await page.keyboard.press('Alt+ArrowDown')
  await expect.poll(() => storedLayout(app)).toEqual([['Alpha note'], ['Charlie note'], ['Bravo note']])
  await expect(page.locator('.sr-only')).toContainText('row 2 of 3')

  // The same moves are in the note's menu.
  await noteByText(page, 'Bravo note').hover()
  await noteByText(page, 'Bravo note').getByRole('button', { name: 'Note actions' }).click()
  await page.getByRole('menuitem', { name: 'Move up' }).click()
  await expect.poll(() => storedLayout(app)).toEqual([['Alpha note'], ['Bravo note'], ['Charlie note']])

  // Enter opens the focused note; Delete moves it to Trash.
  await noteByText(page, 'Alpha note').focus()
  await page.keyboard.press('Enter')
  await expect(focusView(page)).toBeVisible()
  await page.keyboard.press('Escape')
  await noteByText(page, 'Alpha note').focus()
  await page.keyboard.press('Delete')
  await expect(notes(page)).toHaveCount(2)
  // Ctrl+N starts a note at the end without the mouse.
  await page.keyboard.press('Control+n')
  await expect(focusView(page)).toBeVisible()
  await page.keyboard.type('Keyboard note')
  await page.keyboard.press('Control+Enter')
  await expect.poll(() => storedLayout(app)).toEqual([['Bravo note'], ['Charlie note'], ['Keyboard note']])
})

test('arrows pressed faster than the board is drawn all move the same note', async () => {
  const { page, app } = ctx
  await seed(page, ['Alpha', 'Bravo', 'Charlie', 'Delta'])
  await noteByText(page, 'Alpha note').focus()
  // Held down, or pressed again before the next picture of the board: each key goes to whatever has the focus then.
  await page.evaluate(async () => {
    for (let press = 0; press < 3; press++) {
      document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', altKey: true, bubbles: true, cancelable: true }))
      await Promise.resolve()
    }
  })
  await expect(noteByText(page, 'Alpha note')).toBeFocused()
  await expect.poll(() => storedLayout(app)).toEqual([['Bravo note'], ['Charlie note'], ['Delta note'], ['Alpha note']])
  await expect(page.locator('.sr-only')).toContainText('row 4 of 4')
})

test('a note moved with the arrows stays in sight, and what is next to it too', async () => {
  const { page, app } = ctx
  // Cards of very different heights: past a tall one the note lands far below where it was.
  await app.evaluate(() => {
    const { library } = (globalThis as unknown as { __tnTest: { library: { createNote: (input: unknown) => unknown } } }).__tnTest
    for (let n = 0; n < 12; n++) {
      const lines = n === 0 ? ['Mover note', 'Two lines.'] : Array.from({ length: n % 3 === 0 ? 2 : 14 }, (_, k) => `Note ${n}, line ${k + 1}.`)
      library.createNote({ id: `mover-note-${String(n).padStart(4, '0')}`, title: null, content: { type: 'doc', content: lines.map((text) => ({ type: 'paragraph', content: [{ type: 'text', text }] })) }, tags: [], placement: { kind: 'row', index: 999 } })
    }
  })
  await page.reload()
  await page.waitForSelector('.app[data-ready="true"]')
  await setWindowSize(app, page, 620, 620)
  /** How far the card is out of the board's window, above or below. */
  const outOfSight = (): Promise<number> =>
    noteByText(page, 'Mover note').evaluate((card) => {
      const view = document.querySelector('[data-testid="board-scroll"]')!.getBoundingClientRect()
      const box = card.getBoundingClientRect()
      return Math.round(Math.max(view.top - box.top, box.bottom - view.bottom, 0))
    })
  await noteByText(page, 'Mover note').focus()
  for (const [key, row] of [['ArrowDown', 1], ['ArrowDown', 2], ['ArrowDown', 3], ['ArrowDown', 4], ['ArrowUp', 3], ['ArrowUp', 2], ['ArrowUp', 1], ['ArrowUp', 0]] as const) {
    await page.keyboard.press(`Alt+${key}`)
    await expect.poll(async () => (await storedLayout(app)).findIndex((notes) => notes[0] === 'Mover note')).toBe(row)
    await expect.poll(outOfSight, `out of sight after ${key} to row ${row + 1}`).toBe(0)
  }
  // Held down: the same, at the end of it.
  await page.keyboard.down('Alt')
  for (let press = 0; press < 11; press++) await page.keyboard.down('ArrowDown')
  await page.keyboard.up('ArrowDown')
  await page.keyboard.up('Alt')
  await expect.poll(async () => (await storedLayout(app)).at(-1)).toEqual(['Mover note'])
  await expect.poll(outOfSight).toBe(0)
  await expect(noteByText(page, 'Mover note')).toBeFocused()
})

test('what changed on the board while another tab was open is in its place when the board shows: nothing glides', async () => {
  const { page, app } = ctx
  await seed(page, ['Alpha', 'Bravo', 'Charlie'])
  await page.getByTestId('tab-trades').click()
  await expect(page.getByTestId('trades')).toBeVisible()
  await page.evaluate(() => {
    const counted = window as unknown as { __glides: number }
    counted.__glides = 0
    const real = Element.prototype.animate
    Element.prototype.animate = function (this: Element, ...args: Parameters<Element['animate']>) {
      if (this.matches('.board > .note')) counted.__glides++
      return real.apply(this, args)
    }
  })
  // A line sent to today's log with the hotkey makes a note on the board behind the Trades tab.
  await app.evaluate(() => (globalThis as unknown as { __tnTest: { shortcuts: { trigger: (id: string) => boolean } } }).__tnTest.shortcuts.trigger('quickNote'))
  await expect(page.getByTestId('quick-note')).toBeVisible()
  await page.keyboard.type('sent from the chart')
  await page.keyboard.press('Enter')
  await expect.poll(async () => (await storedLayout(app)).length).toBe(4)
  await page.getByTestId('tab-notes').click()
  await expect(notes(page)).toHaveCount(4)
  await page.waitForTimeout(300)
  expect(await page.evaluate(() => (window as unknown as { __glides: number }).__glides)).toBe(0)
})

test('one- and two-column layouts: pairs stack when narrow and return side by side when wide', async () => {
  const { page, app } = ctx
  await seed(page, ['Alpha', 'Bravo', 'Charlie'])
  await dragNote(page, 'Bravo note', 'Alpha note', 0.93, 0.5)
  await expect.poll(() => storedLayout(app)).toEqual([['Alpha note', 'Bravo note'], ['Charlie note']])

  const geometry = async (): Promise<Record<string, { x: number; y: number; width: number }>> => {
    const boxes = await layoutBoxes(page, ['Alpha note', 'Bravo note', 'Charlie note'])
    return { Alpha: boxes['Alpha note']!, Bravo: boxes['Bravo note']!, Charlie: boxes['Charlie note']! }
  }

  // 960 px: two columns.
  let g = await geometry()
  expect(g.Alpha!.y).toBe(g.Bravo!.y)
  expect(g.Bravo!.x).toBeGreaterThan(g.Alpha!.x + g.Alpha!.width)
  expect(g.Alpha!.width).toBeGreaterThan(380)
  await page.screenshot({ path: 'tests/e2e/shots/width-960.png' })

  // 680 px: the pair stacks (Alpha above Bravo), full width, still before Charlie.
  await setWindowSize(app, page, 680, 1000)
  await expect(page.locator('.board.is-stacked')).toBeVisible()
  g = await geometry()
  expect(g.Bravo!.y).toBeGreaterThan(g.Alpha!.y)
  expect(g.Charlie!.y).toBeGreaterThan(g.Bravo!.y)
  expect(g.Alpha!.x).toBe(g.Bravo!.x)
  expect(g.Alpha!.width).toBeGreaterThan(560)
  // No horizontal scrolling and text is not squeezed.
  expect(await page.getByTestId('board-scroll').evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
  await page.screenshot({ path: 'tests/e2e/shots/width-680.png' })
  // The stored grouping is untouched by the narrow view.
  await expect.poll(() => storedLayout(app)).toEqual([['Alpha note', 'Bravo note'], ['Charlie note']])

  // Widen again: the same pair, same left-to-right order.
  await setWindowSize(app, page, 960, 1000)
  await expect(page.locator('.board.is-wide')).toBeVisible()
  g = await geometry()
  expect(g.Alpha!.y).toBe(g.Bravo!.y)
  expect(g.Bravo!.x).toBeGreaterThan(g.Alpha!.x)

  // Minimum window width stays usable.
  await setWindowSize(app, page, 420, 700)
  expect(await page.getByTestId('board-scroll').evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
  await page.screenshot({ path: 'tests/e2e/shots/width-420.png' })
})

test('arrangement survives editing, adding notes and a restart', { tag: '@mac' }, async () => {
  const { page, app, dataDir } = ctx
  await seed(page, ['Alpha', 'Bravo', 'Charlie'])
  await dragNote(page, 'Charlie note', 'Alpha note', 0.06, 0.5)
  const arranged = [['Charlie note', 'Alpha note'], ['Bravo note']]
  await expect.poll(() => storedLayout(app)).toEqual(arranged)

  // Edit a note in the pair.
  await noteByText(page, 'Alpha note').locator('.prose p').nth(1).click()
  await page.keyboard.press('End')
  await page.keyboard.type(' Edited.')
  await page.keyboard.press('Control+Enter')
  await expect.poll(() => storedLayout(app)).toEqual(arranged)
  // Returning to the board reveals the edited note and does not jump to the top.
  await expect(noteByText(page, 'Alpha note')).toBeInViewport()

  await writeNote(page, ['Delta note'])
  await expect.poll(() => storedLayout(app)).toEqual([...arranged, ['Delta note']])

  await ctx.quit()
  ctx = await launch({ dataDir, size: { width: 960, height: 1000 } })
  errors = await collectConsoleErrors(ctx.page)
  await expect.poll(() => storedLayout(ctx.app)).toEqual([...arranged, ['Delta note']])
  expect(await boardLabels(ctx.page)).toEqual(['Charlie note', 'Alpha note', 'Bravo note', 'Delta note'])
})

// ------------------------------------------------------------------ compact cards

/** What one card shows of its note: sizes in CSS pixels, and what the eye gets. */
interface CardFacts {
  /** The card, its body (what a compact card cuts) and the note's whole text. */
  card: number
  body: number
  prose: number
  /** Height of the fade at the foot of the body: 0 when nothing is cut. */
  fade: number
  /** The fade's paint, and the card's own colour. */
  fadePaint: string
  colour: string
  /** Blocks of the note the card renders, and which of them can be seen inside the body. */
  blocks: number
  seen: string[]
  hiddenGaps: number
}

/** A card that has just landed on the board is still gliding into place: measured once it is still. */
/** Nothing moves, and nothing is about to: the board comes back from a note a little larger than it is, and on a slow machine that begins a moment after the note has closed. */
const settled = (page: Launched['page']): Promise<void> =>
  page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        let calm = 0
        const look = (): void => {
          calm = document.getAnimations().every((animation) => animation.playState !== 'running') ? calm + 1 : 0
          if (calm === 10) resolve()
          else requestAnimationFrame(look)
        }
        look()
      })
  )

async function cardFacts(page: Launched['page'], text: string): Promise<CardFacts> {
  await settled(page)
  return noteByText(page, text).evaluate((card) => {
    const body = card.querySelector<HTMLElement>('.note-body')!
    const prose = card.querySelector<HTMLElement>('.prose')!
    const frame = body.getBoundingClientRect()
    const after = getComputedStyle(prose, '::after')
    const blocks = Array.from(prose.children) as HTMLElement[]
    const seen = blocks.filter((block) => {
      const box = block.getBoundingClientRect()
      return box.height > 0 && box.bottom <= frame.bottom + 0.5
    })
    return {
      card: card.getBoundingClientRect().height,
      body: frame.height,
      prose: prose.getBoundingClientRect().height,
      fade: after.content === 'none' ? 0 : parseFloat(after.height) || 0,
      fadePaint: after.backgroundImage,
      colour: getComputedStyle(card).backgroundColor,
      blocks: blocks.length,
      seen: seen.map((block) => block.textContent ?? ''),
      hiddenGaps: prose.querySelectorAll('.is-gap').length - Array.from(prose.querySelectorAll('.is-gap')).filter((gap) => (gap as HTMLElement).getClientRects().length > 0).length
    }
  })
}

/** One line of a note's text on the board, in CSS pixels. */
const lineHeight = (page: Launched['page']): Promise<number> => page.evaluate(() => parseFloat(getComputedStyle(document.querySelector('.board .prose')!).lineHeight))

async function storedNote(app: Launched['app'], text: string): Promise<{ json: string; revision: number; plainText: string }> {
  const all = await app.evaluate(() => (globalThis as unknown as { __tnTest: TestHandle }).__tnTest.library.listLive().map((note) => ({ json: JSON.stringify(note.content), revision: note.revision, plainText: note.plainText })))
  const found = all.find((note) => note.plainText.includes(text))
  if (!found) throw new Error(`No stored note with "${text}"`)
  return found
}

const storedPreferences = (app: Launched['app']): Promise<Record<string, unknown>> =>
  app.evaluate(() => (globalThis as unknown as { __tnTest: { library: { getPreferences: () => Record<string, unknown> } } }).__tnTest.library.getPreferences())

async function setCompact(page: Launched['page'], on: boolean): Promise<void> {
  await page.keyboard.press('Control+,')
  const settings = page.getByTestId('settings')
  const toggle = settings.getByRole('switch', { name: 'Compact cards' })
  await expect(toggle).toHaveAttribute('aria-checked', String(!on))
  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-checked', String(on))
  await page.keyboard.press('Escape')
  await expect(settings).toBeHidden()
}

const noSidewaysScroll = (page: Launched['page']): Promise<boolean> =>
  page.evaluate(() => {
    const scroller = document.querySelector<HTMLElement>('[data-testid="board-scroll"]')!
    const right = scroller.getBoundingClientRect().right
    const inside = Array.from(document.querySelectorAll<HTMLElement>('.board > .note, .board .note-image img')).every((element) => element.getBoundingClientRect().right <= right + 0.5)
    return scroller.scrollWidth <= scroller.clientWidth && document.documentElement.scrollWidth <= window.innerWidth && inside
  })

const GAPPY = ['First thought', '', '', 'Second thought', '', '', '', 'Third thought', '']
const LONG = Array.from({ length: 40 }, (_, i) => `Long review line ${String(i + 1).padStart(2, '0')}`)

test('a compact card leaves a note’s empty lines out; the note itself keeps every one, opened and saved again', async () => {
  const { page, app } = ctx
  await writeNote(page, GAPPY)
  // A second note with a run of line breaks inside one paragraph.
  await clickEmptySpace(page)
  await page.keyboard.type('ES rejecting 5,912')
  for (let i = 0; i < 3; i++) await page.keyboard.press('Shift+Enter')
  await page.keyboard.type('watching 5,904')
  await page.keyboard.press('Control+Enter')
  await expect(notes(page)).toHaveCount(2)
  await expect(page.locator('.board.is-compact')).toBeVisible()

  const line = await lineHeight(page)
  const stored = await storedNote(app, 'First thought')
  const emptyInStore = (JSON.parse(stored.json) as { content: Array<{ type: string; content?: unknown[] }> }).content.filter((block) => block.type === 'paragraph' && !block.content?.length).length
  expect(emptyInStore).toBeGreaterThanOrEqual(5)

  // The card: every block of the note is there (so the board and the editor agree on which is
  // which), the three thoughts are seen, the empty lines take no room at all.
  const card = await cardFacts(page, 'First thought')
  expect(card.seen).toEqual(['First thought', 'Second thought', 'Third thought'])
  expect(card.blocks).toBeGreaterThanOrEqual(8)
  expect(card.hiddenGaps).toBe(card.blocks - 3)
  expect(card.prose).toBeGreaterThan(line * 3)
  expect(card.prose).toBeLessThan(line * 3.6)
  expect(card.fade).toBe(0)
  // The gaps between the thoughts are small and even.
  const tops = await noteByText(page, 'First thought').locator('.prose > p:not(.is-gap)').evaluateAll((blocks) => blocks.map((block) => block.getBoundingClientRect().top))
  expect(tops).toHaveLength(3)
  expect(tops[1]! - tops[0]!).toBeCloseTo(tops[2]! - tops[1]!, 1)
  expect(tops[1]! - tops[0]! - line).toBeGreaterThan(2)
  expect(tops[1]! - tops[0]! - line).toBeLessThan(line * 0.4)

  // A run of line breaks reads as one new line: two lines, not four.
  const breaks = await cardFacts(page, 'ES rejecting')
  expect(breaks.prose).toBeCloseTo(line * 2, 0)
  await expect(noteByText(page, 'ES rejecting').locator('.prose br')).toHaveCount(3)
  expect(breaks.hiddenGaps).toBe(2)
  const breaksStored = await storedNote(app, 'ES rejecting')
  expect(breaksStored.json.match(/"hardBreak"/g)).toHaveLength(3)

  // Opened: the note exactly as written, every empty line in its place.
  await noteByText(page, 'First thought').locator('.prose p').first().click()
  await expect(focusView(page)).toBeVisible()
  const written = await editorBody(page).locator('p').evaluateAll((blocks) => blocks.map((block) => block.textContent ?? ''))
  expect(written.slice(0, GAPPY.length)).toEqual(GAPPY)
  // Closed without a change: nothing stored differently.
  await page.keyboard.press('Control+Enter')
  await expect(focusView(page)).toBeHidden()
  expect((await storedNote(app, 'First thought')).json).toBe(stored.json)

  // Saved again (a letter typed, saved, taken back, saved): byte for byte what it was.
  await noteByText(page, 'First thought').locator('.prose p').first().click()
  await expect(focusView(page)).toBeVisible()
  await page.keyboard.press('Control+End')
  await page.keyboard.type('x')
  await expect.poll(async () => (await storedNote(app, 'First thought')).revision, { timeout: 15_000 }).toBeGreaterThan(stored.revision)
  const between = await storedNote(app, 'First thought')
  expect(between.json).not.toBe(stored.json)
  await page.keyboard.press('Backspace')
  await page.keyboard.press('Control+Enter')
  await expect(focusView(page)).toBeHidden()
  const again = await storedNote(app, 'First thought')
  expect(again.revision).toBeGreaterThan(between.revision)
  expect(again.json).toBe(stored.json)
  expect((await cardFacts(page, 'First thought')).seen).toEqual(['First thought', 'Second thought', 'Third thought'])

  // A click on a line of the card opens the note with the caret in that very line, hidden
  // empty lines before it or not.
  await noteByText(page, 'First thought').locator('.prose p', { hasText: 'Third thought' }).click()
  await expect(focusView(page)).toBeVisible()
  await page.keyboard.press('End')
  await page.keyboard.type(' stays third')
  await page.keyboard.press('Control+Enter')
  await expect(focusView(page)).toBeHidden()
  const edited = JSON.parse((await storedNote(app, 'First thought')).json) as { content: Array<{ content?: Array<{ text?: string }> }> }
  expect(edited.content.map((block) => block.content?.map((part) => part.text ?? '').join('') ?? '').slice(0, GAPPY.length)).toEqual([...GAPPY.slice(0, 7), 'Third thought stays third', ''])
})

test('a 40-line note is cut on its card with a fade and whole when opened; a note that fits is never faded; finding the cut note still marks its card', async () => {
  const { page, app } = ctx
  await writeNote(page, ['Short note', 'Two lines of it.'])
  await writeNote(page, LONG, { title: 'The long review' })
  // A third note of nine short thoughts: the most that still fits, to the last line.
  await writeNote(page, Array.from({ length: 9 }, (_, i) => `Nine line ${i + 1}`))
  const line = await lineHeight(page)

  const long = await cardFacts(page, 'Long review line 01')
  expect(long.blocks).toBe(40)
  // About nine lines can be read; the rest is under the cut.
  expect(long.body).toBeGreaterThan(line * 9)
  expect(long.body).toBeLessThan(line * 11)
  expect(long.prose).toBeGreaterThan(line * 40)
  expect(long.seen.length).toBeGreaterThanOrEqual(8)
  expect(long.seen.length).toBeLessThanOrEqual(9)
  expect(long.seen[0]).toBe('Long review line 01')
  // The fade: there, at the foot of the body, drawn in the card's own colour.
  expect(long.fade).toBeGreaterThan(line * 2)
  expect(long.fade).toBeLessThan(line * 3)
  expect(long.fadePaint).toContain('linear-gradient')
  expect(long.fadePaint).toContain(long.colour)
  const foot = await noteByText(page, 'Long review line 01').evaluate((card) => {
    const prose = card.querySelector<HTMLElement>('.prose')!
    const body = card.querySelector<HTMLElement>('.note-body')!
    const after = getComputedStyle(prose, '::after')
    // The fade ends exactly where the body is cut.
    return { cut: body.getBoundingClientRect().height, fadeBottom: prose.getBoundingClientRect().height - parseFloat(after.bottom), scrollable: body.scrollHeight > body.clientHeight, scrollTop: body.scrollTop, overflow: getComputedStyle(body).overflowY }
  })
  expect(foot.fadeBottom).toBeCloseTo(foot.cut, 0)
  expect(foot.overflow).toBe('clip')
  // The title and the card's tools are where they always were.
  const longCard = noteByText(page, 'Long review line 01')
  await expect(longCard.locator('.note-title')).toHaveText('The long review')
  await longCard.hover()
  await expect(longCard.getByRole('button', { name: 'Note actions' })).toBeVisible()
  await expect(longCard.getByRole('button', { name: 'Pin', exact: true })).toBeVisible()
  // Hovered, the card changes colour and the fade with it.
  await expect.poll(async () => { const facts = await cardFacts(page, 'Long review line 01'); return facts.colour !== long.colour && facts.fadePaint.includes(facts.colour) }).toBe(true)
  await page.mouse.move(2, 2)

  // Notes that fit are whole and not dimmed anywhere.
  for (const text of ['Short note', 'Nine line 1']) {
    const fits = await cardFacts(page, text)
    expect(fits.fade, text).toBe(0)
    expect(fits.body, text).toBeCloseTo(fits.prose, 0)
    expect(fits.seen.length, text).toBe(fits.blocks)
  }

  // Finding a line the card shows marks the card on the board, cut as it is. (One under the cut
  // opens the note at that line: on-the-board.spec.ts.)
  await page.getByTestId('board-scroll').evaluate((element) => (element.scrollTop = 0))
  await page.keyboard.press('Control+k')
  await page.keyboard.type('review line 03')
  await expect(page.getByTestId('palette').locator('.result')).toHaveCount(1)
  await expect(page.getByTestId('palette').locator('.result mark').first()).toBeVisible()
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('palette')).toBeHidden()
  await expect(longCard).toHaveClass(/is-spotlit/)
  await expect(longCard).toBeInViewport()
  // The ring is around the whole card (the cut is inside it), the card is lit in the accent, and
  // the fade is lit with it: read in the same instant, they are the same colour.
  const spot = await longCard.evaluate((card) => {
    const style = getComputedStyle(card)
    return { ring: style.boxShadow, clipped: style.overflow, colour: style.backgroundColor, fadePaint: getComputedStyle(card.querySelector('.prose')!, '::after').backgroundImage, body: card.querySelector<HTMLElement>('.note-body')!.offsetHeight }
  })
  expect(spot.ring).not.toBe('none')
  expect(spot.clipped).toBe('visible')
  expect(spot.colour).not.toBe(long.colour)
  expect(spot.fadePaint).toContain(spot.colour)
  expect(Math.abs(spot.body - long.body)).toBeLessThan(1)
  await expect(longCard).not.toHaveClass(/is-spotlit/, { timeout: 5000 })
  expect((await cardFacts(page, 'Long review line 01')).colour).toBe(long.colour)

  // Opened: all forty lines, as written.
  const before = await storedNote(app, 'Long review line 01')
  await longCard.locator('.prose p').first().click()
  await expect(focusView(page)).toBeVisible()
  await expect(editorBody(page).locator('p')).toHaveText(LONG)
  await editorBody(page).locator('p').last().scrollIntoViewIfNeeded()
  await expect(editorBody(page).locator('p').last()).toBeInViewport()
  await page.keyboard.press('Control+Enter')
  await expect(focusView(page)).toBeHidden()
  expect((await storedNote(app, 'Long review line 01')).json).toBe(before.json)
})

test('Tab onto a checkbox under the cut shows the whole note while the focus is in it, and the cut returns after', async () => {
  const { page } = ctx
  await clickEmptySpace(page)
  await expect(focusView(page)).toBeVisible()
  for (let i = 1; i <= 12; i++) {
    await page.keyboard.type(`Plan line ${String(i).padStart(2, '0')}`)
    await page.keyboard.press('Enter')
  }
  await page.getByRole('toolbar', { name: 'Formatting', exact: true }).getByRole('button', { name: 'Checklist' }).click()
  await page.keyboard.type('Tick me when done')
  await page.keyboard.press('Control+Enter')
  await expect(focusView(page)).toBeHidden()
  const line = await lineHeight(page)
  const card = noteByText(page, 'Plan line 01')
  const tick = card.locator('li[data-type="taskItem"] input')

  // Cut: the checkbox is under it.
  const cut = await cardFacts(page, 'Plan line 01')
  expect(cut.body).toBeLessThan(line * 11)
  expect(cut.fade).toBeGreaterThan(line * 2)
  expect(cut.seen).not.toContain('Tick me when done')

  // Tab from the card to the checkbox: the note is whole, the checkbox seen and ringed.
  await card.focus()
  for (let i = 0; i < 6 && !(await tick.evaluate((input) => input === document.activeElement)); i++) await page.keyboard.press('Tab')
  expect(await tick.evaluate((input) => input === document.activeElement && input.matches(':focus-visible'))).toBe(true)
  const whole = await cardFacts(page, 'Plan line 01')
  expect(whole.fade).toBe(0)
  expect(whole.body).toBeCloseTo(whole.prose, 0)
  expect(whole.seen).toContain('Tick me when done')
  await expect(tick).toBeInViewport()
  await page.keyboard.press('Space')
  await expect(tick).toBeChecked()

  // Back on the card itself: cut again, exactly as before.
  for (let i = 0; i < 6 && !(await card.evaluate((element) => element === document.activeElement)); i++) await page.keyboard.press('Shift+Tab')
  expect(await card.evaluate((element) => element === document.activeElement)).toBe(true)
  const again = await cardFacts(page, 'Plan line 01')
  expect(again.body).toBeCloseTo(cut.body, 0)
  expect(again.fade).toBeCloseTo(cut.fade, 0)
})

test('a card with a picture and text shows both: a tall picture is kept low and whole, as wide as the note made it at most', async () => {
  const { page, app } = ctx
  await clickEmptySpace(page)
  await page.keyboard.type('Fill on the phone')
  await page.keyboard.press('Enter')
  await copyImageToClipboard(app, makePng(600, 1500, [40, 120, 200]))
  await page.keyboard.press('Control+v')
  await expect(page.locator('.image-node img')).toHaveCount(1)
  await page.keyboard.press('Control+End')
  await page.keyboard.type('Filled 2 MNQ at 21,518.25')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Enter')
  await page.keyboard.type('Commission 1.24')
  await page.keyboard.press('Control+Enter')
  await expect(focusView(page)).toBeHidden()
  const picture = noteByText(page, 'Fill on the phone').locator('.note-image img')
  await expect.poll(() => picture.evaluate((image) => (image as HTMLImageElement).naturalWidth)).toBeGreaterThan(0)
  const line = await lineHeight(page)

  const measure = async () => {
    await settled(page)
    return noteByText(page, 'Fill on the phone').evaluate((card) => {
      const image = card.querySelector<HTMLImageElement>('.note-image img')!.getBoundingClientRect()
      const body = card.querySelector<HTMLElement>('.note-body')!.getBoundingClientRect()
      const words = Array.from(card.querySelectorAll<HTMLElement>('.prose > p:not(.is-gap)')).map((block) => ({ text: block.textContent, bottom: block.getBoundingClientRect().bottom, height: block.getBoundingClientRect().height }))
      return { image: { width: image.width, height: image.height, bottom: image.bottom }, body: { bottom: body.bottom, height: body.height, width: body.width }, card: card.getBoundingClientRect().height, words, hasPicture: card.querySelector('.note-body')!.classList.contains('has-picture') }
    })
  }
  const compact = await measure()
  expect(compact.hasPicture).toBe(true)
  // The picture: whole (its own shape), no taller than about six and a half lines.
  expect(compact.image.height).toBeGreaterThan(line * 5)
  expect(compact.image.height).toBeLessThanOrEqual(line * 6.5 + 0.5)
  expect(compact.image.width / compact.image.height).toBeCloseTo(600 / 1500, 1)
  expect(compact.image.width).toBeLessThanOrEqual(compact.body.width)
  expect(compact.image.bottom).toBeLessThan(compact.body.bottom)
  // The words: every line of them inside the card, above the cut.
  expect(compact.words.map((word) => word.text)).toEqual(['Fill on the phone', 'Filled 2 MNQ at 21,518.25', 'Commission 1.24'])
  for (const word of compact.words) expect(word.bottom, String(word.text)).toBeLessThanOrEqual(compact.body.bottom + 0.5)
  expect(compact.card).toBeLessThan(line * 16)
  expect((await cardFacts(page, 'Fill on the phone')).fade).toBe(0)
  // The picture still opens.
  await noteByText(page, 'Fill on the phone').locator('.note-image-button').click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toBeHidden()

  // Two charts one after the other and a line under them: on the card they sit in a row, and
  // the line shows. In the narrowest window too (each chart smaller); nothing reaches sideways.
  await clickEmptySpace(page)
  await page.keyboard.type('Two charts')
  await page.keyboard.press('Enter')
  for (const [count, colour] of [[1, [200, 80, 60]], [2, [60, 160, 90]]] as const) {
    await copyImageToClipboard(app, makePng(800, 450, [...colour]))
    await page.keyboard.press('Control+v')
    await expect(page.locator('.image-node img')).toHaveCount(count)
    await page.keyboard.press('Control+End')
  }
  await page.keyboard.type('Both took the Asia high first')
  await page.keyboard.press('Control+Enter')
  await expect(focusView(page)).toBeHidden()
  const charts = noteByText(page, 'Two charts')
  await expect.poll(() => charts.locator('.note-image img').evaluateAll((images) => images.every((image) => (image as HTMLImageElement).naturalWidth > 0))).toBe(true)
  const row = async () => {
    await settled(page)
    return charts.evaluate((card) => {
      const body = card.querySelector<HTMLElement>('.note-body')!.getBoundingClientRect()
      const images = Array.from(card.querySelectorAll<HTMLImageElement>('.note-image img')).map((image) => image.getBoundingClientRect()).map((box) => ({ left: box.left, right: box.right, top: box.top, bottom: box.bottom, height: box.height, width: box.width }))
      const words = Array.from(card.querySelectorAll<HTMLElement>('.prose > p:not(.is-gap)')).map((block) => block.getBoundingClientRect()).map((box) => ({ top: box.top, bottom: box.bottom }))
      return { body: { bottom: body.bottom, right: body.right }, images, words }
    })
  }
  const wide = await row()
  expect(wide.images).toHaveLength(2)
  expect(wide.images[1]!.top).toBeCloseTo(wide.images[0]!.top, 0)
  expect(wide.images[1]!.left).toBeGreaterThan(wide.images[0]!.right)
  for (const image of wide.images) {
    // Several pictures are each a little lower than one alone.
    expect(image.height).toBeGreaterThan(line * 3.5)
    expect(image.height).toBeLessThanOrEqual(line * 4.5 + 0.5)
    expect(image.width / image.height).toBeCloseTo(800 / 450, 1)
  }
  expect(wide.words[1]!.top).toBeGreaterThan(wide.images[0]!.bottom)
  expect(wide.words[1]!.bottom).toBeLessThanOrEqual(wide.body.bottom + 0.5)
  expect((await cardFacts(page, 'Two charts')).fade).toBe(0)
  await setWindowSize(app, page, 420, 900)
  const narrow = await row()
  expect(narrow.images[1]!.top).toBeCloseTo(narrow.images[0]!.top, 0)
  expect(narrow.images[1]!.left).toBeGreaterThan(narrow.images[0]!.right)
  for (const image of narrow.images) {
    expect(image.right).toBeLessThanOrEqual(narrow.body.right + 0.5)
    expect(image.width).toBeLessThanOrEqual(wide.images[0]!.width)
    expect(image.width / image.height).toBeCloseTo(800 / 450, 1)
  }
  expect(narrow.words[1]!.bottom).toBeLessThanOrEqual(narrow.body.bottom + 0.5)
  expect(await noSidewaysScroll(page)).toBe(true)
  await setWindowSize(app, page, 960, 1000)

  // Compact cards off: the picture is as wide as the note made it, however tall that makes it,
  // and the two charts are one under the other again.
  await setCompact(page, false)
  const roomy = await measure()
  expect(roomy.image.width).toBeCloseTo(roomy.body.width, 0)
  expect(roomy.image.height).toBeGreaterThan(compact.image.height * 4)
  expect(roomy.card).toBeGreaterThan(compact.card * 3)
  const stacked = await row()
  expect(stacked.images[1]!.top).toBeGreaterThanOrEqual(stacked.images[0]!.bottom)
  expect(stacked.images[0]!.width).toBeGreaterThan(wide.images[0]!.width * 2)
})

test('on a card the words stand close under their chart and what starts next stands apart; a chart without words has its row to itself', async () => {
  const { page, app } = ctx
  await seedNote(app, page, 'Charts and words', [
    { text: 'plan' },
    { chart: 1 }, {},
    { chart: 2 }, { text: 'the second' }, { text: 'and more of it' },
    { chart: 3 }, { chart: 4 }, { text: 'about both' },
    {}, { text: 'loose' }
  ])
  await page.reload()
  await page.waitForSelector('.app[data-ready="true"]')
  const card = noteByText(page, 'Charts and words')
  const measure = async () => {
    await settled(page)
    await expect.poll(() => card.locator('.note-image img').evaluateAll((images) => images.every((image) => (image as HTMLImageElement).naturalWidth > 0))).toBe(true)
    return card.evaluate((element) => {
      const box = (of: Element) => ({ top: of.getBoundingClientRect().top, bottom: of.getBoundingClientRect().bottom })
      const words = Object.fromEntries(Array.from(element.querySelectorAll('.prose > p')).filter((p) => p.textContent).map((p) => [p.textContent!, box(p)]))
      return { charts: Array.from(element.querySelectorAll('.note-image img')).map(box), words, em: parseFloat(getComputedStyle(element.querySelector('.prose')!).fontSize) }
    })
  }
  for (const [compact, close, apart] of [[true, 0.15, 0.8], [false, 0.35, 1.1]] as const) {
    if (!compact) await setCompact(page, false)
    const { charts: [one, two, three, four], words, em } = await measure()
    const at = compact ? 'compact' : 'roomy'
    // The first has no words: nothing stands beside it.
    expect(two!.top, at).toBeGreaterThan(one!.bottom + 0.6 * em)
    // Close under the chart, whole lines of text apart from what comes next.
    expect(words['the second']!.top - two!.bottom, at).toBeCloseTo(close * em, -0.5)
    expect(three!.top - words['and more of it']!.bottom, at).toBeGreaterThan((apart - 0.15) * em)
    expect(three!.top - words['and more of it']!.bottom, at).toBeGreaterThan(2 * (words['the second']!.top - two!.bottom))
    expect(words['about both']!.top - Math.max(three!.bottom, four!.bottom), at).toBeCloseTo(close * em, -0.5)
    expect(words['loose']!.top - words['about both']!.bottom, at).toBeGreaterThan((apart - 0.15) * em)
    // Two with nothing between them stand in one row, as ever: level.
    if (compact) expect(four!.top).toBeCloseTo(three!.top, 0)
    else expect(four!.top).toBeGreaterThan(three!.bottom)
  }
})

test('Compact cards off (Settings) gives the roomy cards back, gaps and all, and the choice is kept', async () => {
  const { page, app, dataDir } = ctx
  await writeNote(page, GAPPY)
  await writeNote(page, LONG)
  const line = await lineHeight(page)
  expect((await storedPreferences(app)).compactCards).toBe(true)
  const compact = { gappy: await cardFacts(page, 'First thought'), long: await cardFacts(page, 'Long review line 01') }
  const storedBefore = [await storedNote(app, 'First thought'), await storedNote(app, 'Long review line 01')].map((note) => note.json)

  await setCompact(page, false)
  await expect(page.locator('.board.is-compact')).toHaveCount(0)
  expect((await storedPreferences(app)).compactCards).toBe(false)

  // The roomy card, as it always was: every empty line takes its line, paragraphs half a line
  // apart, the long note at its full length, no cut, no fade.
  const roomy = { gappy: await cardFacts(page, 'First thought'), long: await cardFacts(page, 'Long review line 01') }
  expect(roomy.gappy.hiddenGaps).toBe(0)
  expect(roomy.gappy.seen).toEqual(GAPPY.slice(0, 8))
  const size = await page.evaluate(() => parseFloat(getComputedStyle(document.querySelector('.board .prose')!).fontSize))
  expect(roomy.gappy.prose).toBeCloseTo(8 * line + 7 * size * 0.5, 0)
  expect(roomy.gappy.fade).toBe(0)
  expect(roomy.long.seen).toEqual(LONG)
  expect(roomy.long.body).toBeCloseTo(roomy.long.prose, 0)
  expect(roomy.long.prose).toBeCloseTo(40 * line + 39 * size * 0.5, 0)
  expect(roomy.long.fade).toBe(0)
  const style = await noteByText(page, 'Long review line 01').evaluate((card) => {
    const body = getComputedStyle(card.querySelector('.note-body')!)
    return { maxHeight: body.maxHeight, overflow: body.overflowY, margin: getComputedStyle(card.querySelector('.prose p')!).marginBottom }
  })
  expect(style).toEqual({ maxHeight: 'none', overflow: 'visible', margin: `${size * 0.5}px` })
  expect(roomy.long.card).toBeGreaterThan(compact.long.card * 3)
  expect(roomy.gappy.card).toBeGreaterThan(compact.gappy.card * 1.8)

  // Kept across a restart; switched on again, the compact cards are back exactly.
  await ctx.quit()
  ctx = await launch({ dataDir, size: { width: 960, height: 1000 } })
  errors = await collectConsoleErrors(ctx.page)
  await expect(notes(ctx.page)).toHaveCount(2)
  await expect(ctx.page.locator('.board.is-compact')).toHaveCount(0)
  expect((await cardFacts(ctx.page, 'Long review line 01')).body).toBeCloseTo(roomy.long.body, 0)
  await setCompact(ctx.page, true)
  await expect(ctx.page.locator('.board.is-compact')).toBeVisible()
  expect((await storedPreferences(ctx.app)).compactCards).toBe(true)
  const back = { gappy: await cardFacts(ctx.page, 'First thought'), long: await cardFacts(ctx.page, 'Long review line 01') }
  expect(back.gappy.prose).toBeCloseTo(compact.gappy.prose, 0)
  expect(back.long.body).toBeCloseTo(compact.long.body, 0)
  expect(back.long.fade).toBeCloseTo(compact.long.fade, 0)
  // None of it touched a note.
  expect([await storedNote(ctx.app, 'First thought'), await storedNote(ctx.app, 'Long review line 01')].map((note) => note.json)).toEqual(storedBefore)
})

test('compact cards in three themes and at 420, 680 and 1400 px: side by side and stacked, nothing scrolls sideways, nothing jumps, nothing left running', async () => {
  const { page, app } = ctx
  await writeNote(page, LONG)
  await writeNote(page, GAPPY)
  await writeNote(page, ['Short note'])
  // The long note and the gappy one as a pair.
  await dragNote(page, 'First thought', 'Long review line 01', 0.93, 0.3)
  await expect.poll(() => storedLayout(app)).toEqual([['Long review line 01', 'First thought'], ['Short note']])
  const line = await lineHeight(page)

  // Three themes: the fade is the card's own colour in each, and each theme has its own.
  const colours: string[] = []
  for (const theme of ['Midnight', 'Paper', 'Charcoal']) {
    await page.keyboard.press('Control+,')
    await page.getByTestId('settings').getByRole('radiogroup', { name: 'Theme' }).getByRole('radio', { name: theme }).click()
    await page.keyboard.press('Escape')
    await expect(page.getByTestId('settings')).toBeHidden()
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme.toLowerCase())
    await page.mouse.move(2, 2)
    // The card settles on the theme's sheet colour (a short transition), and the fade is in it.
    const sheet = await page.evaluate(() => {
      const probe = document.createElement('i')
      probe.style.cssText = 'position:absolute;background:var(--sheet)'
      document.body.append(probe)
      const colour = getComputedStyle(probe).backgroundColor
      probe.remove()
      return colour
    })
    await expect.poll(async () => (await cardFacts(page, 'Long review line 01')).colour).toBe(sheet)
    const facts = await cardFacts(page, 'Long review line 01')
    expect(facts.fadePaint, theme).toContain(sheet)
    expect(facts.fade, theme).toBeGreaterThan(line * 2)
    expect(facts.body, theme).toBeLessThan(line * 11)
    colours.push(sheet)
    await page.screenshot({ path: `tests/e2e/shots/compact-${theme.toLowerCase()}.png` })
  }
  expect(new Set(colours).size).toBe(3)

  // Every width, both board layouts: the cut holds, the pair keeps its arrangement, nothing
  // reaches past the window, and the board is where it is at once (nothing is measured later).
  for (const [width, layout] of [[1400, 'is-wide'], [680, 'is-stacked'], [420, 'is-stacked']] as const) {
    await setWindowSize(app, page, width, 900)
    await expect(page.locator(`.board.${layout}`)).toBeVisible()
    const boxes = await layoutBoxes(page, ['Long review line 01', 'First thought', 'Short note'])
    expect(await noSidewaysScroll(page), `${width}: nothing sideways`).toBe(true)
    const long = await cardFacts(page, 'Long review line 01')
    expect(long.fade, `${width}: fade`).toBeGreaterThan(line * 2)
    expect(long.body, `${width}: cut`).toBeLessThan(line * 11)
    const gappy = await cardFacts(page, 'First thought')
    expect(gappy.seen, `${width}: thoughts`).toEqual(['First thought', 'Second thought', 'Third thought'])
    expect(gappy.fade).toBe(0)
    if (layout === 'is-wide') {
      expect(boxes['First thought']!.y).toBe(boxes['Long review line 01']!.y)
      expect(boxes['First thought']!.x).toBeGreaterThan(boxes['Long review line 01']!.x + boxes['Long review line 01']!.width)
    } else {
      expect(boxes['First thought']!.x).toBe(boxes['Long review line 01']!.x)
      expect(boxes['First thought']!.y).toBeGreaterThan(boxes['Long review line 01']!.y + boxes['Long review line 01']!.height)
    }
    expect(boxes['Short note']!.y).toBeGreaterThan(boxes['First thought']!.y + boxes['First thought']!.height)
    await page.waitForTimeout(350)
    expect(await layoutBoxes(page, ['Long review line 01', 'First thought', 'Short note']), `${width}: no jump`).toEqual(boxes)
    await page.screenshot({ path: `tests/e2e/shots/compact-${width}.png` })
  }

  // A click on empty space under the shorter card of the row still lands a note below the row:
  // the board's geometry is the cards as they are drawn.
  await setWindowSize(app, page, 1400, 900)
  await expect(page.locator('.board.is-wide')).toBeVisible()
  const pair = await layoutBoxes(page, ['Long review line 01', 'First thought'])
  await page.mouse.click(pair['First thought']!.x + 80, pair['First thought']!.y + pair['First thought']!.height + (pair['Long review line 01']!.height - pair['First thought']!.height) / 2)
  await expect(focusView(page)).toBeVisible()
  await page.keyboard.type('Under the pair')
  await page.keyboard.press('Control+Enter')
  await expect(focusView(page)).toBeHidden()
  await expect.poll(() => storedLayout(app)).toEqual([['Long review line 01', 'First thought'], ['Under the pair'], ['Short note']])

  // At rest nothing runs for the cards: no timer, no frame request, no animation.
  await page.mouse.move(2, 2)
  await page.waitForTimeout(2200)
  const idle = await page.evaluate(async () => {
    const w = window as unknown as Record<string, (...args: unknown[]) => unknown>
    const counts = { setInterval: 0, setTimeout: 0, requestAnimationFrame: 0 }
    const originals = { setInterval: w.setInterval!, setTimeout: w.setTimeout!, requestAnimationFrame: w.requestAnimationFrame! }
    for (const name of Object.keys(originals) as Array<keyof typeof originals>) {
      w[name] = (...args: unknown[]) => {
        counts[name]++
        return originals[name].apply(window, args)
      }
    }
    await new Promise((resolve) => originals.setTimeout.call(window, resolve, 2000))
    Object.assign(w, originals)
    return { ...counts, animations: document.getAnimations().filter((animation) => animation.playState === 'running').length }
  })
  expect(idle).toEqual({ setInterval: 0, setTimeout: 0, requestAnimationFrame: 0, animations: 0 })
})

