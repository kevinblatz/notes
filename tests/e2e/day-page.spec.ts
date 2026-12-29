/**
 * The day's page, in the order he goes through it (docs/trade-journal/DAY.md 5.3): the money, the
 * trades, one box, one place for pictures. A line for the plan before the open, and after it only when
 * there is a plan; a place to paste a chart only on a day with nothing on it; no word anywhere that asks
 * for a picture taken before an entry. Everything here is made up.
 */
import type { ElectronApplication, Locator, Page } from '@playwright/test'
import { ctMoment } from '@shared/bias/clock'
import { defaultJournalConfig } from '@shared/trades/defaults'
import type { EntryData } from '@shared/trades/types'
import { expect, test } from './fixtures'
import { copyImageToClipboard, makePng } from './helpers'
import { launch, removeDataDir, type Launched } from './launch'
import { blankEntry, dayRecord, fromFile, legOf, noSidewaysScroll, openCalendar, seedJournal, storedDays, type JournalHandle } from './trades-helpers'

interface Handle extends JournalHandle {
  setNow: (ms: number) => void
}

const ZONE = 'America/Chicago'
/** Wednesday 9 December 2026. */
const DAY = '2026-12-09'
const at = (hour: number, minute: number, day = DAY): number => ctMoment(day, hour * 60 + minute)

const live: Launched[] = []
test.afterEach(async () => {
  for (const ctx of live.splice(0)) {
    await ctx.quit()
    removeDataDir(ctx.dataDir)
  }
})
const setNow = (app: ElectronApplication, ms: number): Promise<void> => app.evaluate((_electron, now) => (globalThis as unknown as { __tnTest: Handle }).__tnTest.setNow(now), ms)

async function start(entries: EntryData[], now: number, size = { width: 960, height: 1000 }): Promise<Launched> {
  const ctx = await launch({ size })
  live.push(ctx)
  await setNow(ctx.app, now)
  const config = defaultJournalConfig(ZONE, now)
  await seedJournal(ctx.app, entries, { ...config, profile: { ...config.profile, clockChecked: true } })
  await openCalendar(ctx.page, { newJournalClock: ZONE })
  return ctx
}
const dayPage = (page: Page): Locator => page.getByTestId('day-page')
async function openDay(page: Page, day = DAY): Promise<void> {
  await page.locator(`[data-testid="calendar-day"][data-day="${day}"]`).click()
  await expect(dayPage(page)).toBeVisible()
}

/** A trade out of his file, at its own minutes in Chicago. */
const traded = (day: string, inMin: number, net: number): EntryData =>
  fromFile(blankEntry({ day, loggedAt: at(15, 0, day), entryMin: inMin, exitMin: inMin + 6, instrument: 'MES', direction: 'long', contracts: 2, entryPrice: 700_000, exitPrice: 700_000 + net / 10, legs: [legOf(null, net)] }), undefined, ZONE)

/** The parts of the page from the top down, each by where it stands. */
const order = async (page: Page, ids: string[]): Promise<string[]> => {
  const tops = await Promise.all(ids.map(async (id) => ({ id, top: (await dayPage(page).getByTestId(id).first().boundingBox())!.y })))
  return tops.sort((a, b) => a.top - b.top).map(({ id }) => id)
}

test('a day with trades: the money, the trades, one box, one place for pictures, and nothing asks for one', { tag: '@mac' }, async () => {
  const { page } = await start([traded(DAY, 9 * 60 + 41, 5000), traded(DAY, 10 * 60 + 5, -2500)], at(15, 10))
  await openDay(page)
  const day = dayPage(page)
  expect(await order(page, ['day-chart', 'day-box', 'day-trades', 'day-figure'])).toEqual(['day-figure', 'day-trades', 'day-box', 'day-chart'])
  // Both trades are in the upper half of the window beside his chart.
  const second = (await day.getByTestId('day-card').nth(1).boundingBox())!
  expect(second.y + second.height).toBeLessThan(500)
  // The day is over and holds no plan: no line for one. One quiet way to put a picture there, no dashed box.
  await expect(day.getByTestId('day-plan')).toHaveCount(0)
  await expect(day.getByTestId('day-chart-invite')).toHaveCount(0)
  await expect(day.getByTestId('day-chart')).toHaveText('Add picture')
  await expect(day.locator('input[type="file"]')).toHaveCount(1)
  await expect(day).not.toContainText(/before the (open|entry)|paste/i)
  // The date is written once.
  expect((await day.innerText()).match(/December 9|Dec 9/g)).toHaveLength(1)
  expect(await noSidewaysScroll(page)).toEqual([])
})

test('before the open: a line for the plan and a place to paste a chart; both go when they are not needed', async () => {
  const { app, page } = await start([traded('2026-12-08', 9 * 60 + 41, 5000)], at(8, 10))
  await openDay(page)
  const day = dayPage(page)
  await expect(day.getByTestId('day-empty')).toHaveText('Nothing on this day yet.')
  await expect(day.getByTestId('day-plan')).toHaveAttribute('placeholder', 'Plan')
  await expect(day.getByTestId('day-morning').locator('h2')).toHaveCount(0)
  await expect(day.getByTestId('day-chart-invite')).toContainText('Paste a chart')

  // A picture pasted with the keyboard in the box goes onto the day; the place to paste one is gone.
  await expect(day.getByTestId('day-box')).toBeFocused()
  await copyImageToClipboard(app, makePng(640, 360, [120, 90, 40]))
  await page.keyboard.press('Control+v')
  const shots = day.getByTestId('day-morning-shot')
  await expect(shots).toHaveCount(1)
  await expect(day.getByTestId('day-chart-invite')).toHaveCount(0)
  await day.getByTestId('day-chart-file').setInputFiles({ name: 'chart.png', mimeType: 'image/png', buffer: makePng(640, 360, [40, 90, 120]) })
  await expect(shots).toHaveCount(2)
  await expect.poll(async () => (await storedDays(app))[0]?.data.shots.map((shot) => shot.role)).toEqual(['morning', 'morning'])
  await expect(day.getByTestId('day-empty')).toHaveCount(0)
  // Shown at a real size (the column's width), and a click opens the app's zoom.
  const widths = await shots.first().evaluate((figure) => [figure.getBoundingClientRect().width, figure.parentElement!.getBoundingClientRect().width])
  expect(widths[0]).toBeGreaterThan(400)
  expect(Math.abs(widths[0]! - widths[1]!)).toBeLessThanOrEqual(1)
  await shots.first().getByRole('button', { name: 'Open picture' }).click()
  await expect(page.getByTestId('image-preview')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(day).toBeVisible()
  await shots.nth(1).getByRole('button', { name: 'Remove picture' }).click()
  await expect(shots).toHaveCount(1)
  await expect.poll(async () => (await storedDays(app))[0]!.data.shots.length).toBe(1)

  // His plan stays on the page for good.
  await day.getByTestId('day-plan').click()
  await page.keyboard.type('bias long above 6900')
  await day.getByTestId('day-box').click()
  await expect.poll(async () => (await storedDays(app))[0]!.data.dayNotes?.morning).toBe('bias long above 6900')
  await expect(day.getByTestId('day-morning').locator('h2')).toHaveText('Plan')
  await page.keyboard.press('Escape')
  await setNow(app, at(15, 10))
  await openDay(page)
  await expect(day.getByTestId('day-plan')).toHaveValue('bias long above 6900')
})

test('half past eight comes while the page is open: an empty plan line goes, one he is typing in stays', async () => {
  const { app, page } = await start([traded('2026-12-08', 9 * 60 + 41, 5000)], at(8, 29) + 57_000)
  await openDay(page)
  const day = dayPage(page)
  await expect(day.getByTestId('day-plan')).toBeVisible()
  await day.getByTestId('day-plan').click()
  await page.waitForTimeout(4_000)
  await expect(day.getByTestId('day-plan')).toBeFocused()
  await page.keyboard.type('one trade')
  await expect(day.getByTestId('day-plan')).toHaveValue('one trade')
  await page.keyboard.press('Control+a')
  await page.keyboard.press('Backspace')
  await day.getByTestId('day-box').click()
  await expect(day.getByTestId('day-plan')).toHaveCount(0)
  await expect.poll(async () => (await storedDays(app))[0]?.data.dayNotes?.morning ?? '').toBe('')
})

test('"Nothing on this day yet." is there only when that is so', async () => {
  const { page } = await start(
    [
      traded('2026-12-08', 9 * 60 + 41, 5000),
      dayRecord('2026-12-04', { rawText: 'sat this one out' }),
      dayRecord('2026-12-03', { dayNotes: { morning: 'only the first setup', writeUps: [] } }),
      { ...traded('2026-12-01', 9 * 60 + 41, 5000), book: 'funded' }
    ],
    at(15, 10)
  )
  const empty = dayPage(page).getByTestId('day-empty')
  for (const [day, count] of [['2026-12-02', 1], ['2026-12-03', 0], ['2026-12-04', 0], ['2026-12-08', 0]] as const) {
    await openDay(page, day)
    await expect(empty, day).toHaveCount(count)
    await page.keyboard.press('Escape')
    await expect(dayPage(page)).toHaveCount(0)
  }
  // A day he traded in Funded alone: its page in Eval says where the trade is, and opens it there.
  await openDay(page, '2026-12-01')
  await expect(dayPage(page).getByTestId('day-book')).toHaveText('Eval')
  await expect(empty).toHaveCount(0)
  const there = dayPage(page).getByTestId('day-trades-elsewhere')
  await expect(there).toHaveText('Your trade is in Funded')
  await expect(dayPage(page).getByTestId('day-import')).toHaveClass(/ghost-button/)
  await there.click()
  await expect(dayPage(page).getByTestId('day-book')).toHaveText('Funded')
  await expect(dayPage(page).getByTestId('day-card')).toHaveCount(1)
  await expect(there).toHaveCount(0)
})
