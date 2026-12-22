/**
 * The window stays open around the clock, and the calendar is its home. The trading day turns at
 * 5:00 PM Chicago (the evening open): the calendar left on screen must mark the new day by itself,
 * and his click on today must open the new day.
 *
 * The page's own clock is moved here (Playwright's `page.clock`), not the app's test clock
 * (`setNow`): that one sends the window an event which draws every date again, so a test that
 * uses it cannot see a page that never looks at the time. A real clock sends nothing.
 */
import { expect, test } from './fixtures'
import { launch, removeDataDir, type Launched } from './launch'

const HOUR = 3_600_000

let ctx: Launched | null = null
test.afterEach(async () => {
  if (!ctx) return
  await ctx.quit()
  removeDataDir(ctx.dataDir)
  ctx = null
})

test('left open on the calendar, the marked day turns at 5:00 PM Chicago by itself', async () => {
  ctx = await launch({ size: { width: 1000, height: 900 }, env: { TZ: 'America/Chicago' } })
  const { page } = ctx
  // Tuesday Dec 22, 4:58 PM in Chicago; the page's timers run on this clock from here on.
  await page.clock.install({ time: Date.parse('2026-12-22T22:58:00Z') })
  await page.reload()
  await page.waitForSelector('.app[data-ready="true"]')
  await page.getByTestId('tab-trades').click()
  await expect(page.getByTestId('trades')).toHaveAttribute('data-loaded', 'true')

  const marked = page.locator('[data-testid="calendar-day"].is-today')
  await expect(marked).toHaveAttribute('data-day', '2026-12-22')

  await page.clock.runFor('01:30')
  await expect(marked).toHaveAttribute('data-day', '2026-12-22')

  // 5:01 PM: Wednesday's session is open. Nothing was clicked and no tab was changed.
  await page.clock.runFor('01:30')
  await expect(marked).toHaveAttribute('data-day', '2026-12-23')

  // Closed for the weekend: Friday stays the day until Sunday's open, which is Monday's session.
  await page.clock.fastForward(72 * HOUR)
  await expect(marked).toHaveAttribute('data-day', '2026-12-25')
  await page.clock.fastForward(48 * HOUR)
  await expect(marked).toHaveAttribute('data-day', '2026-12-28')
})
