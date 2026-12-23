/**
 * He writes with the chart beside the notes: a click on the chart, the show/hide key or a quick
 * note in the middle of a word must leave the field as it was, and the keyboard back in it after.
 * (Playwright normally tells the page it always has the keyboard; that is switched off here.)
 */
import { expect, test } from './fixtures'
import { clickEmptySpace, storedNotes } from './helpers'
import { launch, removeDataDir, type Launched } from './launch'
import { blankEntry, FRIDAY_MORNING, logRows, openTrades, scoredTrade, seedJournal, storedLog } from './trades-helpers'

interface Handles {
  __tnTest: { setNow(ms: number): void; shortcuts: { trigger(action: string): void }; windows: { hide(): void; show(focus?: boolean): void } }
  __chart?: { destroy(): void }
}
let ctx: Launched | null = null
let dataDir = ''
test.afterEach(async () => {
  await ctx?.quit()
  ctx = null
  removeDataDir(dataDir)
})

const hasKeyboard = (l: Launched): Promise<boolean> => l.page.evaluate(() => document.hasFocus())

async function start(): Promise<Launched> {
  ctx = await launch({ size: { width: 960, height: 900 } })
  dataDir = ctx.dataDir
  await ctx.app.evaluate((_electron, at) => (globalThis as unknown as Handles).__tnTest.setNow(at), FRIDAY_MORNING)
  return ctx
}
async function realKeyboard(l: Launched): Promise<void> {
  const session = await l.page.context().newCDPSession(l.page)
  await session.send('Emulation.setFocusEmulationEnabled', { enabled: false })
  await l.app.evaluate(({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows()[0]!
    win.focus()
    win.webContents.focus()
  })
  await expect.poll(() => hasKeyboard(l)).toBe(true)
}
/** Click the chart, then the notes again. */
async function lookAtChart(l: Launched): Promise<void> {
  await l.app.evaluate(({ BrowserWindow }) => {
    const chart = new BrowserWindow({ x: 1000, y: 40, width: 500, height: 400 })
    ;(globalThis as unknown as Handles).__chart = chart
    chart.show()
    chart.focus()
  })
  await expect.poll(() => hasKeyboard(l)).toBe(false)
  await l.app.evaluate(({ BrowserWindow }) => {
    ;(globalThis as unknown as Handles).__chart!.destroy()
    const win = BrowserWindow.getAllWindows()[0]!
    win.focus()
    win.webContents.focus()
  })
  await expect.poll(() => hasKeyboard(l)).toBe(true)
}
async function hideAndShow(l: Launched): Promise<void> {
  await l.app.evaluate(() => (globalThis as unknown as Handles).__tnTest.windows.hide())
  await expect.poll(() => hasKeyboard(l)).toBe(false)
  await l.app.evaluate(() => (globalThis as unknown as Handles).__tnTest.windows.show(true))
  await expect.poll(() => hasKeyboard(l)).toBe(true)
}
async function quickNote(l: Launched): Promise<void> {
  const strip = l.page.locator('.quick-note-input')
  await l.app.evaluate(() => (globalThis as unknown as Handles).__tnTest.shortcuts.trigger('quickNote'))
  await expect(strip).toBeFocused()
  await l.page.keyboard.type('alert at 7410')
  await l.page.keyboard.press('Enter')
  await expect(strip).toHaveCount(0)
}
const INTERRUPTIONS = [['the chart', lookAtChart], ['the show and hide key', hideAndShow], ['a quick note', quickNote]] as const

for (const [name, interrupt] of INTERRUPTIONS) {
  test(`the words on a trade go on where they were after ${name}`, async () => {
    const l = await start()
    const [id] = await seedJournal(l.app, [blankEntry({ rawText: 'Long.' })])
    const trade = async () => (await storedLog(l.app)).find((entry) => entry.id === id)!.data
    await openTrades(l.page)
    await realKeyboard(l)
    await logRows(l.page).first().click()
    await l.page.getByTestId('entry-edit-words').click()
    await l.page.keyboard.type(' Waited for the sweep, stopped out once and was down 400')
    await interrupt(l)
    await expect(l.page.getByTestId('entry-words-input')).toBeFocused()
    // Stored already, and not read: half a sentence says things he did not mean.
    if (name !== 'a quick note') await expect.poll(async () => (await trade()).rawText).toContain('was down 400')
    expect((await trade()).legs).toEqual([])
    await l.page.keyboard.type(' on it. In at 74')
    await interrupt(l)
    await l.page.keyboard.type('02.25')
    await l.page.keyboard.press('Escape')
    const whole = 'Long. Waited for the sweep, stopped out once and was down 400 on it. In at 7402.25'
    await expect.poll(async () => [(await trade()).rawText, (await trade()).entryPrice]).toEqual([whole, 740_225])
    // Not one of those letters was taken for the star's key.
    expect((await trade()).starredAt ?? null).toBeNull()
    // One time in the box is one step back, however often he looked away.
    await l.page.getByTestId('entry-words-undo').click()
    await expect.poll(async () => (await trade()).rawText).toBe('Long.')
  })

  test(`a price half typed is not stored, and goes on after ${name}`, async () => {
    const l = await start()
    const [id] = await seedJournal(l.app, [scoredTrade('Long.', 200, 20_000)])
    const price = async () => (await storedLog(l.app)).find((entry) => entry.id === id)!.data.entryPrice
    await openTrades(l.page)
    await realKeyboard(l)
    await logRows(l.page).first().click()
    await l.page.getByTestId('trade-entryPrice').click()
    await expect(l.page.getByTestId('fact-field')).toBeFocused()
    await l.page.keyboard.type('74')
    await interrupt(l)
    expect(await price()).toBeNull()
    await expect(l.page.getByTestId('fact-field')).toBeFocused()
    await l.page.keyboard.type('02.25')
    await l.page.keyboard.press('Enter')
    await expect.poll(price).toBe(740_225)
  })

  test(`a tag half typed is not added, and goes on after ${name}`, async () => {
    const l = await start()
    await realKeyboard(l)
    await clickEmptySpace(l.page)
    await l.page.keyboard.type('Range day')
    await l.page.getByRole('button', { name: 'Add tag' }).click()
    await l.page.keyboard.type('liq')
    await interrupt(l)
    await l.page.keyboard.type('uidity')
    await l.page.keyboard.press('Enter')
    await expect.poll(async () => (await storedNotes(l.app)).find((note) => note.plainText === 'Range day')?.tags).toEqual(['liquidity'])
  })
}
