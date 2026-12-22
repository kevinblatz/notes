/** A chart pasted on a trade, a day or in the quick box goes where it was pasted, however soon he moves on. */
import type { Page } from '@playwright/test'
import { expect, test } from './fixtures'
import { copyImageToClipboard, makePng } from './helpers'
import { launch, removeDataDir, type Launched } from './launch'
import { boxInput, dayRecord, FRIDAY_MORNING, logRows, openCalendar, openTrades, scoredTrade, seedJournal, storedDays, storedDraft, storedLog } from './trades-helpers'

let ctx: Launched
test.beforeEach(async () => {
  ctx = await launch({ size: { width: 960, height: 900 } })
  await ctx.app.evaluate((_electron, at) => (globalThis as unknown as { __tnTest: { setNow: (ms: number) => void } }).__tnTest.setNow(at), FRIDAY_MORNING)
})
test.afterEach(async () => {
  await ctx.quit()
  removeDataDir(ctx.dataDir)
})

const pasteChart = async (page: Page): Promise<void> => {
  await copyImageToClipboard(ctx.app, makePng(2560, 1440, [40, 160, 150]))
  await page.keyboard.press('Control+v')
}
const pictures = async (): Promise<Record<string, number>> => Object.fromEntries((await storedLog(ctx.app)).map((entry) => [entry.data.rawText.slice(0, 7), entry.data.shots.length]))
const trades = () => [
  scoredTrade('trade A one', 200, 20_000, { entryMin: 575, exitMin: 580 }),
  scoredTrade('trade B two', -100, -10_000, { entryMin: 600, exitMin: 605, loggedAt: FRIDAY_MORNING + 60_000 }),
  scoredTrade('trade C three', 100, 10_000, { entryMin: 630, exitMin: 635, loggedAt: FRIDAY_MORNING + 120_000 })
]

for (const [away, key] of [['the page closed', 'Escape'], ['the next trade', 'Alt+ArrowRight']] as const) {
  test(`pasted on a trade, then ${away} at once`, async () => {
    const { app, page } = ctx
    await seedJournal(app, trades())
    await openTrades(page)
    await logRows(page).filter({ hasText: 'trade B' }).click()
    await expect(page.getByTestId('entry-page')).toBeVisible()
    await pasteChart(page)
    await page.keyboard.press(key)
    await expect.poll(pictures).toEqual({ 'trade A': 0, 'trade B': 1, 'trade C': 0 })
    expect(await storedDraft(app)).toBeNull()
  })
}

test('pasted on a trade, then Quit at once', async () => {
  const { app, page } = ctx
  await seedJournal(app, trades())
  await openTrades(page)
  await logRows(page).filter({ hasText: 'trade B' }).click()
  await expect(page.getByTestId('entry-page')).toBeVisible()
  await pasteChart(page)
  await ctx.quit()
  ctx = await launch({ dataDir: ctx.dataDir })
  expect(await pictures()).toEqual({ 'trade A': 0, 'trade B': 1, 'trade C': 0 })
})

for (const [when, seed] of [['with trades', [scoredTrade('friday trade', 200, 20_000, { entryMin: 575, exitMin: 580 })]], ['before any trade', []]] as const) {
  test(`pasted on a day ${when}, then the day before at once`, async () => {
    const { app, page } = ctx
    await seedJournal(app, [dayRecord('2026-11-25', { rawText: 'Wednesday words' }), scoredTrade('a trade of Wednesday', 200, 20_000, { day: '2026-11-25' } as never), ...seed])
    await openCalendar(page)
    await page.keyboard.press('Control+n')
    await expect(page.getByTestId('day-box')).toBeVisible()
    await pasteChart(page)
    await page.keyboard.press('Alt+ArrowLeft')
    await expect.poll(async () => (await storedDays(app)).find((day) => day.data.day === '2026-11-27')?.data.shots.map((shot) => shot.role)).toEqual([seed.length > 0 ? 'chart' : 'morning'])
    expect((await storedDays(app)).find((day) => day.data.day === '2026-11-25')!.data.shots).toEqual([])
  })
}

test('words and a chart in the quick box, then Enter at once: the trade has the chart', async () => {
  const { app, page } = ctx
  await app.evaluate(() => (globalThis as unknown as { __tnTest: { shortcuts: { trigger: (id: string) => boolean } } }).__tnTest.shortcuts.trigger('logTrade'))
  await expect(boxInput(page, 'overlay')).toBeFocused()
  await page.keyboard.type('short mes 6104 after the sweep, stop 6110, out 6090')
  await pasteChart(page)
  await page.keyboard.press('Enter')
  await expect.poll(async () => (await storedLog(app)).map((entry) => entry.data.shots.length)).toEqual([1])
  expect(await storedDraft(app)).toBeNull()
})
