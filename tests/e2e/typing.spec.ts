/**
 * What he types, dictates and pastes in a note is what the note holds, and what other apps get
 * when he copies it out: signs and clocks at the start of a line, lines without a space after a
 * full stop, tables, long scripts, links.
 */
import type { ElectronApplication, Page } from '@playwright/test'
import { expect, test } from './fixtures'
import { clickEmptySpace, copyHtmlToClipboard, editorBody, focusView, noteByText, storedNotes } from './helpers'
import { launch, type Launched } from './launch'

const ZONE = 'America/Chicago'
/** 9:41:07 AM in Chicago on Thursday 17 December 2026. */
const T0 = Date.UTC(2026, 11, 17, 15, 41, 7)
const MINUTE = 60_000

let ctx: Launched
test.beforeEach(async () => {
  ctx = await launch({ env: { TZ: ZONE } })
  await setNow(ctx.app, T0)
})
test.afterEach(async () => {
  await ctx.quit()
})

/** The open note block by block: "p: words", "ul: a / b", "ol 830: words"; the empty lines at its end left out. */
const blocks = async (page: Page): Promise<string[]> => {
  const all = await page.evaluate(() =>
    Array.from(document.querySelectorAll('.focus-editor .ProseMirror > *')).map((block) => {
      const words = Array.from(block.querySelectorAll('p')).map((line) => line.textContent)
      const tag = block.tagName.toLowerCase()
      return tag === 'ul' || tag === 'ol' ? `${tag}${block.hasAttribute('start') ? ` ${block.getAttribute('start')}` : ''}: ${words.join(' / ')}` : `${tag}: ${block.textContent}`
    })
  )
  while (all.at(-1) === 'p: ') all.pop()
  return all
}

async function newNote(page: Page): Promise<void> {
  await clickEmptySpace(page)
  await expect(focusView(page)).toBeVisible()
}

async function log(page: Page): Promise<void> {
  await page.keyboard.press('Control+Enter')
  await expect(focusView(page)).toBeHidden()
}

const setNow = (app: ElectronApplication, ms: number): Promise<void> => app.evaluate((_electron, at) => (globalThis as unknown as { __tnTest: { setNow: (ms: number) => void } }).__tnTest.setNow(at), ms)

test('signs and clocks at the start of a line stay; a list starts at its first letter', async () => {
  const { page, app } = ctx
  await newNote(page)
  const lines = ['- 2R', '+ 1.5R', '> 7410 bullish', '830. swept the low', '- 7402.25 stop', '1. 7400 held', '2. not a list yet', '* 3 trades']
  for (const line of lines) {
    await page.keyboard.type(line)
    await page.keyboard.press('Enter')
  }
  expect((await blocks(page)).slice(0, lines.length)).toEqual(lines.map((line) => `p: ${line}`))

  // With a letter after it, a dash is a bullet and "1." a numbered list, as it is typed.
  await page.keyboard.type('- wait for the sweep')
  await page.keyboard.press('Enter')
  await page.keyboard.type('then enter')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Enter')
  // So it is with a chart's time frame after it, which is no loss.
  await page.keyboard.type('- 1H triple top')
  await page.keyboard.press('Enter')
  await page.keyboard.type('swept 7400')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Enter')
  await page.keyboard.type('1. mark the levels')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Enter')
  // The next number goes on with the list above it; another number is only words.
  await page.keyboard.type('2. check the calendar')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Enter')
  await page.keyboard.type('930. open drive')
  expect((await blocks(page)).slice(lines.length)).toEqual(['ul: wait for the sweep / then enter / 1H triple top / swept 7400', 'ol: mark the levels / check the calendar', 'p: 930. open drive'])

  // Taken back with one Ctrl+Z, what he typed is there; a wrong first letter is deleted like any other.
  await page.keyboard.press('Enter')
  await page.keyboard.type('- s')
  await expect.poll(async () => (await blocks(page)).at(-1)).toBe('ul: s')
  await page.keyboard.press('Control+z')
  await expect.poll(async () => (await blocks(page)).at(-1)).toBe('p: - s')
  await page.keyboard.press('Backspace')
  await page.keyboard.type('l')
  await expect.poll(async () => (await blocks(page)).at(-1)).toBe('ul: l')
  await page.keyboard.press('Backspace')
  await page.keyboard.type('long')
  await expect.poll(async () => (await blocks(page)).at(-1)).toBe('ul: long')

  await log(page)
  // What Find and Q read has them too.
  const [stored] = await storedNotes(app)
  expect(stored!.plainText.split('\n').filter(Boolean).slice(0, lines.length)).toEqual(lines)
})

test('only what starts as a web address becomes a link by itself', async () => {
  const { page } = ctx
  await newNote(page)
  await page.keyboard.type('scared.no idea why, took it.so what, sold at.im good.it tradingview.com and https://example.com/a and www.example.org ')
  const links = (): Promise<string[]> => editorBody(page).locator('a').allTextContents()
  await expect.poll(links).toEqual(['https://example.com/a', 'www.example.org'])
  await page.keyboard.press('Enter')
  // A pasted link stays one.
  await copyHtmlToClipboard(ctx.app, '<a href="https://example.com/chart">my chart.no</a>', 'my chart.no')
  await page.keyboard.press('Control+v')
  await expect.poll(links).toEqual(['https://example.com/a', 'www.example.org', 'my chart.no'])
})

test('a pasted table is one line for each row, its cells side by side; a page’s layout and definition lists keep their words', async () => {
  const { page, app } = ctx
  await newNote(page)
  const paste = async (html: string): Promise<string[]> => {
    const from = (await blocks(page)).length
    await copyHtmlToClipboard(app, html, 'x')
    await page.keyboard.press('Control+v')
    await page.waitForTimeout(150)
    const added = (await blocks(page)).slice(from)
    await page.keyboard.press('Control+End')
    await page.keyboard.press('Enter')
    return added
  }
  expect(
    await paste(`<table class="fills"><thead><tr><th>Contract</th><th>Side</th><th>Qty</th><th>Price</th><th>P/L</th></tr></thead>
      <tbody><tr><td>MESH7</td><td>Long</td><td>2</td><td>7402.25</td><td>38.75</td></tr>
      <tr><td>MESH7</td><td></td><td>1</td><td><b>7412.50</b></td><td><p>-12.50</p></td><td></td></tr><tr><td></td><td> </td></tr></tbody></table>`)
  ).toEqual(['p: Contract · Side · Qty · Price · P/L', 'p: MESH7 · Long · 2 · 7402.25 · 38.75', 'p: MESH7 · · 1 · 7412.50 · -12.50'])
  // Excel: no header, styles and column marks around it.
  expect(await paste('<html><body><!--StartFragment--><table border=0><colgroup><col width=64></colgroup><tr height=20><td class=xl65>Mon</td><td align=right>125.50</td></tr><tr><td>Tue</td><td align=right>-80.00</td></tr></table><!--EndFragment--></body></html>')).toEqual(['p: Mon · 125.50', 'p: Tue · -80.00'])
  expect(await paste('<dl><dt>Net</dt><dd>125.50</dd><dt>Fees</dt><dd>4.12</dd></dl>')).toEqual(['p: Net · 125.50', 'p: Fees · 4.12'])
  // A page laid out with a table is no table of figures.
  expect(await paste('<table><tr><td><h2>Plan</h2><p>Wait.</p><ul><li>sweep</li></ul></td><td><p>One</p><p>Two</p></td></tr></table>')).toEqual(['h2: Plan', 'p: Wait.', 'ul: sweep', 'p: One', 'p: Two'])
  expect(await editorBody(page).locator('table, td').count()).toBe(0)
})

test('copied out of the app, lines come one under the other', async () => {
  const { page, app } = ctx
  await newNote(page)
  await page.keyboard.type('swept the low')
  await page.keyboard.press('Enter')
  await page.keyboard.type('long 7402')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Enter')
  await page.keyboard.type('- stop')
  await page.keyboard.press('Enter')
  await page.keyboard.type('target')
  await page.keyboard.press('Control+a')
  await page.keyboard.press('Control+c')
  // His own empty line stays.
  await expect.poll(() => app.evaluate(async ({ clipboard }) => (await clipboard.readText()).replace(/\r\n/g, '\n'))).toBe('swept the low\nlong 7402\n\nstop\ntarget')
  // Ctrl+Shift+S is the charts' key, not strikethrough.
  await page.keyboard.press('Control+Shift+s')
  await expect(editorBody(page).locator('s')).toHaveCount(0)
})

/** Words through an input method (voice typing, accents): they grow, then they are put in. */
async function dictate(page: Page, words: string): Promise<void> {
  const cdp = await page.context().newCDPSession(page)
  const said = words.split(' ')
  for (let count = 1; count <= said.length; count++) {
    const text = said.slice(0, count).join(' ')
    await cdp.send('Input.imeSetComposition', { text, selectionStart: text.length, selectionEnd: text.length })
    await page.waitForTimeout(40)
  }
  await cdp.send('Input.insertText', { text: words })
  await cdp.detach()
}

/** Each line with the minutes after the start it was written and changed at. */
const stamps = async (app: ElectronApplication): Promise<Array<[string, number | null, number | null]>> => {
  const [note] = await storedNotes(app)
  const minutes = (at?: number): number | null => (at === undefined ? null : Math.floor((at - T0) / MINUTE))
  return (note!.content as { content: Array<{ attrs?: { writtenAt?: number; editedAt?: number }; content?: Array<{ text?: string }> }> }).content
    .filter((block) => block.content)
    .map((block) => [block.content!.map((part) => part.text ?? '').join(''), minutes(block.attrs?.writtenAt), minutes(block.attrs?.editedAt)])
}

test('dictated lines hold what he said, once, with their time; an old line changed that way says so', async () => {
  const { page, app } = ctx
  await newNote(page)
  await dictate(page, 'swept the low')
  await expect(editorBody(page)).toHaveText('swept the low')
  await page.keyboard.press('Enter')
  await dictate(page, 'long from the retest')
  await expect(editorBody(page).locator('p')).toHaveText(['swept the low', 'long from the retest'])
  await expect(editorBody(page).locator('p[data-written-at]')).toHaveCount(2)

  await setNow(app, T0 + 30 * MINUTE)
  await dictate(page, ' and stopped')
  await expect(editorBody(page).locator('p').last()).toHaveText('long from the retest and stopped')
  await expect(editorBody(page).locator('p[data-edited-at]')).toHaveCount(1)
  await log(page)
  const [first, second] = await stamps(app)
  expect(first).toEqual(['swept the low', 0, null])
  expect(second).toEqual(['long from the retest and stopped', 0, 30])
})

test('a long script pastes in one step, every line with the moment it was pasted, and one Ctrl+Z takes it away', async () => {
  const { page, app } = ctx
  await newNote(page)
  await page.keyboard.type('the script:')
  await page.keyboard.press('Enter')
  const LINES = 3000
  await app.evaluate(({ clipboard }, lines) => clipboard.writeText(Array.from({ length: lines }, (_, index) => `plot${index} = ta.ema(close, ${index + 1})`).join('\n')), LINES)
  const steps = await page.evaluate(() => {
    const { editor } = document.querySelector('.focus-editor .ProseMirror') as unknown as { editor: { on: (event: string, listener: (event: { transaction: { steps: unknown[] }; appendedTransactions: Array<{ steps: unknown[] }> }) => void) => void } }
    const seen: number[] = []
    ;(window as unknown as { __steps: number[] }).__steps = seen
    // With what the time stamps add behind it.
    editor.on('transaction', ({ transaction, appendedTransactions }) => seen.push(...[transaction, ...appendedTransactions].map((tr) => tr.steps.length)))
    return seen
  })
  expect(steps).toEqual([])
  await page.waitForTimeout(700) // the paste is no part of the typing before it
  await page.keyboard.press('Control+v')
  await expect(editorBody(page).locator(':scope > p')).toHaveCount(LINES + 1, { timeout: 30_000 })
  await expect(editorBody(page).locator(':scope > p[data-written-at]')).toHaveCount(LINES + 1)
  // The paste, and a step or two for its first and last lines: not one for each line.
  expect((await page.evaluate(() => (window as unknown as { __steps: number[] }).__steps)).reduce((sum, count) => sum + count, 0)).toBeLessThan(10)
  await page.keyboard.press('Control+z')
  await expect(editorBody(page).locator(':scope > p')).toHaveCount(2)
})

test('an e-mail address and a web page open when clicked on the card; an address that hides a user name says it was not opened', async () => {
  const { page, app } = ctx
  await app.evaluate(({ shell }) => {
    const opened: string[] = []
    ;(globalThis as unknown as { __opened: string[] }).__opened = opened
    shell.openExternal = async (url: string): Promise<void> => {
      opened.push(url)
    }
  })
  await newNote(page)
  await copyHtmlToClipboard(
    app,
    '<p><a href="mailto:help@example.com?subject=Hello">write to help</a></p><p><a href="https://example.com/rules">the rules</a></p><p><a href="https://example.com@elsewhere.example/">example.com</a></p>',
    'x'
  )
  await page.keyboard.press('Control+v')
  await log(page)
  const card = noteByText(page, 'write to help')
  const opened = (): Promise<string[]> => app.evaluate(() => (globalThis as unknown as { __opened: string[] }).__opened)
  await card.getByRole('link', { name: 'write to help' }).click()
  await expect.poll(opened).toEqual(['mailto:help@example.com'])
  await card.getByRole('link', { name: 'the rules' }).click()
  await expect.poll(opened).toEqual(['mailto:help@example.com', 'https://example.com/rules'])
  await card.getByRole('link', { name: 'example.com', exact: true }).click()
  await expect(page.locator('.toast')).toContainText('That link was not opened')
  expect(await opened()).toHaveLength(2)
})
