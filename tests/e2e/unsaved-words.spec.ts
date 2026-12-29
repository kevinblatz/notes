/**
 * The app ends, or hides, while the caret is still in a field of the trades side: what he typed
 * there is stored, as an open note's words are.
 */
import { expect, test } from './fixtures'
import { clickEmptySpace, storedNotes } from './helpers'
import { launch, removeDataDir, type Launched } from './launch'
import { blankEntry, FRIDAY_MORNING, logRows, openCalendar, openTrades, scoredTrade, seedJournal, storedDays, storedLog } from './trades-helpers'

interface Handles {
  __tnTest: { setNow(ms: number): void; windows: { hide(): void; requestFlush(ms: number, last?: boolean): Promise<string> } }
}
let ctx: Launched | null = null
let dataDir = ''
test.afterEach(async () => {
  await ctx?.quit()
  ctx = null
  removeDataDir(dataDir)
})

const PARA = 'Waited for the sweep, then the gap. In at 7402.25'

async function start(at = FRIDAY_MORNING): Promise<Launched> {
  ctx = await launch({ size: { width: 960, height: 900 } })
  dataDir = ctx.dataDir
  await ctx.app.evaluate((_electron, ms) => (globalThis as unknown as Handles).__tnTest.setNow(ms), at)
  return ctx
}
async function again(): Promise<Launched> {
  await ctx!.quit()
  ctx = await launch({ dataDir })
  return ctx
}
async function writingOnTrade(l: Launched): Promise<string> {
  const [id] = await seedJournal(l.app, [blankEntry({ rawText: 'Long.' })])
  await openTrades(l.page)
  await logRows(l.page).first().click()
  await l.page.getByTestId('entry-edit-words').click()
  await l.page.keyboard.type(` ${PARA}`)
  return id!
}
const tradeOf = async (l: Launched, id: string) => (await storedLog(l.app)).find((entry) => entry.id === id)!.data

test('Quit with the caret in the words on a trade: they are stored, and read when the journal next opens', async () => {
  const id = await writingOnTrade(await start())
  const l = await again()
  expect((await tradeOf(l, id)).rawText).toBe(`Long. ${PARA}`)
  await openTrades(l.page)
  await expect.poll(async () => (await tradeOf(l, id)).entryPrice).toBe(740_225)
})

test('Hidden, or Windows shutting down, with the caret in the words on a trade', async () => {
  const l = await start()
  const id = await writingOnTrade(l)
  await l.app.evaluate(() => (globalThis as unknown as Handles).__tnTest.windows.hide())
  await expect.poll(async () => (await tradeOf(l, id)).rawText).toBe(`Long. ${PARA}`)
  await l.page.keyboard.type(', out at 7410')
  expect(await l.app.evaluate(() => (globalThis as unknown as Handles).__tnTest.windows.requestFlush(1000, true))).toBe('saved')
  expect((await tradeOf(l, id)).rawText).toBe(`Long. ${PARA}, out at 7410`)
})

test('Quit with the caret in the plan', async () => {
  // 8:15 in Chicago: the plan is written before the open.
  const l = await start(FRIDAY_MORNING - 75 * 60_000)
  await openCalendar(l.page)
  await l.page.keyboard.press('Control+n')
  await l.page.getByTestId('day-plan').click()
  await l.page.keyboard.type(PARA)
  expect((await storedDays((await again()).app))[0]?.data.dayNotes?.morning).toBe(PARA)
})

test('Quit with the caret in a price', async () => {
  const l = await start()
  const [id] = await seedJournal(l.app, [scoredTrade('Long.', 200, 20_000)])
  await openTrades(l.page)
  await logRows(l.page).first().click()
  await l.page.getByTestId('trade-entryPrice').click()
  await l.page.keyboard.type('7402.25')
  // Hiding is not leaving it: the price may be half typed.
  await l.app.evaluate(() => (globalThis as unknown as Handles).__tnTest.windows.requestFlush(1000))
  expect((await tradeOf(l, id!)).entryPrice).toBeNull()
  expect((await tradeOf(await again(), id!)).entryPrice).toBe(740_225)
})

test('Quit with the caret in a new tag', async () => {
  const l = await start()
  await clickEmptySpace(l.page)
  await l.page.keyboard.type('Range day')
  await l.page.getByRole('button', { name: 'Add tag' }).click()
  await l.page.keyboard.type('liquidity')
  expect((await storedNotes((await again()).app)).map((note) => note.tags)).toEqual([['liquidity']])
})
