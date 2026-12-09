/**
 * The Bias view and the session map, in the real app with made-up sources (bias-data.ts): what
 * the view shows for MES and MNQ, the map behind the Map button, the indicator's code on the
 * clipboard, and what the view asks for and when it stops asking.
 *
 * Under test the app never goes online: each address the view asks is answered by a stand-in or
 * fails as if there were no connection. It is Wednesday 9 December 2026, 9:42 AM in Chicago.
 */
import type { ElectronApplication, Page } from '@playwright/test'
import { expect, test } from './fixtures'
import { chartJson, MES_BARS, NOW, standIns, type StandIn } from './bias-data'
import { collectConsoleErrors } from './helpers'
import { launch, setWindowSize } from './launch'
import { noSidewaysScroll, openTrades, tabNotes, tabTrades, viewTab } from './trades-helpers'

interface Handle {
  testHooks: { biasResponses: Record<string, StandIn> | null; biasAsked: string[] }
  setNow: (ms: number) => void
}

/** Put the stand-in sources in place and the app's clock at `now`. */
async function setSources(app: ElectronApplication, responses: Record<string, StandIn>, now: number | null = NOW): Promise<void> {
  await app.evaluate(
    (_electron, input) => {
      const handle = (globalThis as unknown as { __tnTest: Handle }).__tnTest
      handle.testHooks.biasResponses = input.responses
      if (input.now !== null) handle.setNow(input.now)
    },
    { responses, now }
  )
}

const asked = (app: ElectronApplication): Promise<string[]> => app.evaluate(() => (globalThis as unknown as { __tnTest: Handle }).__tnTest.testHooks.biasAsked.slice())
const prices = (urls: readonly string[]): string[] => urls.filter((url) => url.includes('finance.yahoo.com')).map((url) => decodeURIComponent(url.split('/chart/')[1]!.split('&')[0]!))

async function openBias(page: Page): Promise<void> {
  await openTrades(page)
  await viewTab(page, 'bias').click()
  await expect(page.getByTestId('bias')).toHaveAttribute('data-ready', 'true')
}

const bias = (page: Page) => page.getByTestId('bias')
const ladderNames = (page: Page, within: string) => page.getByTestId(within).locator('.level-ladder tbody th')

test('the Bias view shows the day on one page: the next release, the lean with its reasons, the levels, the calendar, the tiles and the headlines', async () => {
  const { app, page } = await launch({ size: { width: 1040, height: 1000 } })
  const errors = await collectConsoleErrors(page)
  await setSources(app, standIns())
  await openBias(page)

  // The header: the day and the time in Chicago, and the part of the day.
  await expect(page.getByTestId('bias-clock')).toContainText('Wed, Dec 9')
  await expect(page.getByTestId('bias-clock')).toContainText(/9:4\d:\d\d AM/)
  await expect(page.getByTestId('bias-clock')).toContainText('New York morning')
  await expect(page.getByTestId('bias-next')).toContainText('Federal Funds Rate')
  await expect(page.getByTestId('bias-next')).toContainText('today at 1:00 PM')
  await expect(page.getByTestId('bias-next')).toContainText(/in 3h 1\dm/)

  // The lean, counted from numbers he can see beside it.
  await expect(page.getByTestId('lean-side')).toHaveText('Mixed')
  await expect(page.getByTestId('bias-lean')).toContainText('3 up · 2 down')
  await expect(page.getByTestId('lean-reason-index')).toHaveText("MES is up 0.20% since yesterday's close")
  await expect(page.getByTestId('lean-reason-previousDay')).toHaveText("Took yesterday's high (7,012.50) at 8:45 AM and is back under it")
  await expect(page.getByTestId('lean-reason-london')).toHaveText('Took the London high (7,010.50) at 8:41 AM and is back under it')
  await expect(page.getByTestId('lean-reason-asia')).toHaveText('Above the Asia high (7,008.75)')
  await expect(page.getByTestId('lean-reason-oil')).toContainText('takes no side here')
  await expect(page.getByTestId('lean-cautions')).toHaveCount(0)

  // The levels from the highest down, with the last price in its place among them.
  await expect(ladderNames(page, 'bias-levels')).toHaveText(['PDH', 'London High', 'Last', 'Asia High', 'Asia Low', 'London Low', 'PDL'])
  const levels = page.getByTestId('bias-levels')
  await expect(levels.getByTestId('level-pdh')).toContainText('7,012.50')
  await expect(levels.getByTestId('level-pdh')).toContainText('+3.50')
  await expect(levels.getByTestId('level-pdh')).toContainText('Taken 8:45 AM')
  await expect(levels.getByTestId('level-asiaLow')).toContainText('Taken 1:41 AM')
  await expect(levels.getByTestId('level-londonLow')).toContainText('6,994.25')
  await expect(levels.getByTestId('level-londonLow')).toContainText('Holding')
  await expect(levels.getByTestId('level-pdl')).toContainText('−30.75')
  await expect(levels.getByTestId('level-last')).toContainText('7,009.00')

  // Today: every US release and the high-impact ones of other currencies; low impact is folded away.
  const today = page.getByTestId('bias-today')
  await expect(today.getByTestId('bias-event')).toHaveCount(5)
  await expect(today.getByTestId('bias-event').first()).toContainText('7:30 AM')
  await expect(today.getByTestId('bias-event').first()).toContainText('Forecast 220K · Previous 215K')
  await expect(today.getByTestId('bias-event').first()).toContainText('out')
  await expect(today.locator('[data-impact="high"]')).toHaveCount(4)
  await expect(today.getByTestId('bias-event').nth(3)).toContainText('Federal Funds Rate')
  await expect(today.getByTestId('bias-event').nth(3)).toContainText(/in 3h 1\dm/)
  await today.getByTestId('bias-low-toggle').click()
  await expect(today.getByTestId('bias-event')).toHaveCount(6)
  await expect(today.getByTestId('bias-later')).toContainText('Thu 7:30 AM')
  await expect(today.getByTestId('bias-later')).toContainText('CPI m/m')
  await expect(today.getByTestId('bias-notes')).toContainText('Contract roll Mon, Dec 14 (in 5 days): volume moves to March (H).')

  // The tiles, each measured from yesterday's close.
  await expect(page.getByTestId('bias-tiles').locator('.tile')).toHaveCount(7)
  await expect(page.getByTestId('tile-MES')).toContainText('7,009.00')
  await expect(page.getByTestId('tile-MES')).toContainText('+14.00 (+0.20%)')
  await expect(page.getByTestId('tile-MES')).toHaveClass(/is-picked/)
  await expect(page.getByTestId('tile-MNQ')).toContainText('25,262.50')
  await expect(page.getByTestId('tile-oil')).toContainText('$71.40')
  await expect(page.getByTestId('tile-vix')).toContainText('−0.70 (−4.00%)')
  await expect(page.getByTestId('tile-us10y')).toContainText('4.260%')
  await expect(page.getByTestId('tile-us10y')).toContainText('+1.0 bp')

  // The headlines, the ones most likely to matter first; the one from two days ago is left out.
  const headlines = page.getByTestId('bias-headline')
  await expect(headlines).toHaveCount(5)
  await expect(headlines.first()).toContainText('Fed seen holding rates steady as inflation cools')
  await expect(headlines.first()).toHaveAttribute('data-tier', 'high')
  await expect(headlines.first()).toContainText('18m')
  await expect(headlines.first()).toContainText('Inflation')
  await expect(headlines.last()).toHaveAttribute('data-tier', 'low')

  // Where it all came from, and that the prices are delayed.
  const sources = page.getByTestId('bias-sources')
  for (const key of ['calendar', 'news', 'prices']) await expect(sources.locator(`[data-source="${key}"]`)).toHaveAttribute('data-ok', 'true')
  await expect(sources).toContainText('Prices are delayed')

  // The lens covers his trades, not the market: it is off the strip here and back on the other views.
  await expect(page.getByTestId('lens-period')).toHaveCount(0)
  await viewTab(page, 'calendar').click()
  await expect(page.getByTestId('lens-period')).toBeVisible()
  await expect(bias(page)).toHaveCount(0)
  await viewTab(page, 'bias').click()
  await expect(bias(page)).toHaveAttribute('data-ready', 'true')

  // Beside a chart and at the narrowest window nothing runs off the side, in the view or in the map.
  for (const width of [680, 420]) {
    await setWindowSize(app, page, width, 900)
    await expect(page.getByTestId('lean-side')).toBeVisible()
    expect(await noSidewaysScroll(page), `the view at ${width}`).toEqual([])
  }
  await page.getByTestId('bias-map').click()
  await expect(page.getByTestId('map-chart')).toHaveAttribute('data-bars', /[1-9]/)
  // (The sheet slides in for a moment, as every sheet of the app does: the check waits for it to rest.)
  await expect.poll(() => noSidewaysScroll(page), { message: 'the map at 420' }).toEqual([])
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('map-chart')).toHaveCount(0)
  expect(errors).toEqual([])
})

test('MES or MNQ: the view and the map follow the contract he picks, and the indicator\'s code is one click away', async () => {
  const { app, page } = await launch({ size: { width: 1040, height: 1000 } })
  const errors = await collectConsoleErrors(page)
  await setSources(app, standIns())
  await openBias(page)

  // MNQ: its own levels, its own lean.
  await bias(page).locator('.bias-tools').getByRole('radio', { name: 'MNQ' }).click()
  await expect(bias(page)).toHaveAttribute('data-symbol', 'MNQ')
  await expect(page.getByTestId('lean-side')).toHaveText('Bullish')
  await expect(page.getByTestId('lean-reason-previousDay')).toHaveText("Above yesterday's high (25,210.00)")
  await expect(page.getByTestId('bias-levels').getByTestId('level-pdh')).toContainText('25,210.00')
  await expect(page.getByTestId('tile-MNQ')).toHaveClass(/is-picked/)
  await expect(page.getByTestId('tile-MES')).toContainText('7,009.00')

  // The map: the same levels on a chart and as a list.
  await page.getByTestId('bias-map').click()
  const sheet = page.getByTestId('map-sheet')
  await expect(sheet).toBeVisible()
  const chart = sheet.getByTestId('map-chart')
  await expect(chart).toHaveAttribute('aria-label', /^Session map for MNQ: PDH 25,210\.00, PDL 25,080\.00, Asia High /)
  expect(Number(await chart.getAttribute('data-bars'))).toBeGreaterThan(200)
  await expect(sheet.getByTestId('map-asof')).toContainText('as of 9:41 AM')
  await expect(sheet.getByTestId('level-pdl')).toContainText('25,080.00')
  // The chart is drawn: its canvas holds ink, not a blank sheet.
  const inked = await chart.evaluate((element) => {
    const canvas = element as HTMLCanvasElement
    const data = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data
    let count = 0
    for (let index = 3; index < data.length; index += 4) if (data[index]! > 0) count++
    return count
  })
  expect(inked).toBeGreaterThan(2000)

  // MES from inside the sheet: the map and the view behind it both change.
  await sheet.getByRole('radio', { name: 'MES' }).click()
  await expect(chart).toHaveAttribute('aria-label', /^Session map for MES: PDH 7,012\.50, PDL 6,978\.25, Asia High 7,008\.75, Asia Low 6,997\.50, London High 7,010\.50, London Low 6,994\.25$/)
  await expect(ladderNames(page, 'map-sheet')).toHaveText(['PDH', 'London High', 'Last', 'Asia High', 'Asia Low', 'London Low', 'PDL'])
  await expect(bias(page)).toHaveAttribute('data-symbol', 'MES')
  await expect(sheet).toContainText('Chicago time. Previous day is the day session (8:30 AM to 4:00 PM), Asia is 7:00 to 11:00 PM, London is 1:00 to 4:00 AM.')

  // What he came for is first in the sheet: the way onto his own TradingView chart, above the
  // app's map, with the steps open until he has copied the code once.
  const indicator = sheet.getByTestId('map-indicator')
  await expect(indicator).toContainText('Put these lines on your TradingView chart')
  await expect(sheet.getByTestId('indicator-steps')).toHaveAttribute('open', '')
  await expect(indicator).toContainText('In TradingView open Pine Editor, replace what is there with the code, and choose Add to chart.')
  await expect(indicator).toContainText('TradingView lets no other app draw on a chart')
  expect((await indicator.boundingBox())!.y).toBeLessThan((await chart.boundingBox())!.y)

  // The indicator's code goes on the clipboard: the app's own file, whole.
  await app.evaluate(({ clipboard }) => clipboard.writeText('something else'))
  await sheet.getByTestId('copy-indicator').click()
  await expect(sheet.getByTestId('copy-indicator')).toHaveText('Copied')
  const code = await app.evaluate(({ clipboard }) => clipboard.readText())
  expect(code.startsWith('//@version=6\nindicator("Session Map"')).toBe(true)
  expect(code).toContain('"America/Chicago"')
  expect(code).toContain('request.security_lower_tf(syminfo.tickerid, "1"')
  expect(code.trimEnd().split('\n').length).toBeGreaterThan(150)

  // Esc closes the map and gives the keyboard back to the Map button.
  await page.keyboard.press('Escape')
  await expect(sheet).toHaveCount(0)
  await expect(page.getByTestId('bias-map')).toBeFocused()

  // Once the code has been copied the steps are folded away next time, one click from open.
  await page.keyboard.press('Enter')
  await expect(sheet.getByTestId('copy-indicator')).toHaveText('Copy indicator code')
  await expect(sheet.getByTestId('indicator-steps')).not.toHaveAttribute('open', '')
  await sheet.getByText('How to add it (one time, about a minute)').click()
  await expect(sheet.getByTestId('indicator-steps')).toHaveAttribute('open', '')
  await page.keyboard.press('Escape')
  await expect(sheet).toHaveCount(0)

  // The contract he picked is the one the view opens on next time.
  await tabNotes(page).click()
  await expect(bias(page)).toHaveCount(0)
  await tabTrades(page).click()
  await expect(bias(page)).toHaveAttribute('data-symbol', 'MES')
  expect(errors).toEqual([])
})

test('the view asks only while it is showing and Live is on; a source that fails keeps its last numbers and says why', async () => {
  const { app, page } = await launch({ size: { width: 1040, height: 1000 } })
  const errors = await collectConsoleErrors(page)
  await setSources(app, standIns())

  // Nothing is asked before the Bias view is opened.
  await openTrades(page)
  expect(await asked(app)).toEqual([])
  await viewTab(page, 'bias').click()
  await expect(bias(page)).toHaveAttribute('data-ready', 'true')
  const first = await asked(app)
  expect(first.filter((url) => !url.includes('finance.yahoo.com')).sort()).toEqual([
    'https://feeds.content.dowjones.io/public/rss/mw_topstories',
    'https://investinglive.com/feed/news',
    'https://nfs.faireconomy.media/ff_calendar_thisweek.json',
    'https://www.federalreserve.gov/feeds/press_monetary.xml'
  ])
  expect(prices(first).sort()).toEqual(['CL=F?interval=5m', 'DX-Y.NYB?interval=5m', 'GC=F?interval=5m', 'MES=F?interval=1m', 'MNQ=F?interval=5m', '^TNX?interval=5m', '^VIX?interval=5m'])

  // Live off: nothing is fetched, even for another contract; what is held stays on show.
  await page.getByRole('switch', { name: 'Live updates' }).click()
  await expect(page.getByTestId('bias-off')).toBeVisible()
  await expect(bias(page)).toHaveAttribute('data-live', 'false')
  await bias(page).locator('.bias-tools').getByRole('radio', { name: 'MNQ' }).click()
  await expect(bias(page)).toHaveAttribute('data-ready', 'true')
  await expect(page.getByTestId('tile-MNQ')).toContainText('25,262.50')
  await expect(page.getByTestId('bias-levels')).toContainText('No levels yet')
  expect(await asked(app)).toHaveLength(first.length)

  // Live on again: the contract on the map is fetched.
  await page.getByRole('switch', { name: 'Live updates' }).click()
  await expect(page.getByTestId('bias-levels').getByTestId('level-pdh')).toContainText('25,210.00')
  expect(prices((await asked(app)).slice(first.length))).toEqual(['MNQ=F?interval=1m'])

  // The price feed starts refusing: the numbers stay, and the footer says why in plain words.
  const refusing = standIns()
  for (const key of Object.keys(refusing)) if (key.startsWith('chart/')) refusing[key] = { status: 429, body: '' }
  await setSources(app, refusing, NOW + 2 * 60_000)
  await page.getByRole('switch', { name: 'Live updates' }).click()
  await page.getByRole('switch', { name: 'Live updates' }).click()
  const pricesSource = page.getByTestId('bias-sources').locator('[data-source="prices"]')
  await expect(pricesSource).toHaveAttribute('data-ok', 'false')
  await expect(pricesSource).toContainText('Yahoo Finance is limiting requests; trying again in a few minutes (last answer 9:4')
  await expect(page.getByTestId('tile-MNQ')).toContainText('25,262.50')
  await expect(page.getByTestId('bias-levels').getByTestId('level-pdh')).toContainText('25,210.00')
  await expect(page.getByTestId('bias-sources').locator('[data-source="calendar"]')).toHaveAttribute('data-ok', 'true')

  // On another view, and behind the Notes tab, the view is gone and nothing more is asked.
  await viewTab(page, 'calendar').click()
  await expect(bias(page)).toHaveCount(0)
  const settled = (await asked(app)).length
  await setSources(app, standIns(), NOW + 3 * 3_600_000)
  await tabNotes(page).click()
  await page.waitForTimeout(1200)
  expect(await asked(app)).toHaveLength(settled)
  expect(errors).toEqual([])
})

test('with no connection the view says so and shows what it can; a feed under another name still fills the map', async () => {
  const { app, page } = await launch({ size: { width: 1040, height: 1000 } })
  const errors = await collectConsoleErrors(page)
  // Only the calendar answers, and the micro contract is unknown: the full-size one stands in.
  const some = standIns()
  const kept: Record<string, StandIn> = { ff_calendar_thisweek: some.ff_calendar_thisweek!, [`chart/${encodeURIComponent('MES=F')}`]: { status: 404, body: '' }, [`chart/${encodeURIComponent('ES=F')}`]: { status: 200, body: chartJson(MES_BARS) } }
  await setSources(app, kept)
  await openBias(page)
  await expect(page.getByTestId('bias-today').getByTestId('bias-event')).toHaveCount(5)
  await expect(page.getByTestId('bias-headlines')).toContainText('No headlines yet.')
  await expect(page.getByTestId('bias-sources').locator('[data-source="news"]')).toContainText('investingLive could not be reached')
  await expect(page.getByTestId('tile-MES')).toHaveAttribute('title', 'Micro E-mini S&P 500 (from ES, the full-size contract)')
  await expect(page.getByTestId('bias-tiles').locator('.tile')).toHaveCount(1)
  await page.getByTestId('bias-map').click()
  await expect(page.getByTestId('map-asof')).toContainText('From ES, the full-size contract, as of 9:41 AM')
  await page.keyboard.press('Escape')

  // Nothing at all: every card says what it is waiting for, and nothing throws.
  await setSources(app, {}, null)
  await bias(page).locator('.bias-tools').getByRole('radio', { name: 'MNQ' }).click()
  await expect(bias(page)).toHaveAttribute('data-ready', 'true')
  await expect(page.getByTestId('bias-lean')).toContainText('The lean appears once MNQ has a price')
  await expect(page.getByTestId('bias-levels')).toContainText('No levels yet')
  await expect(page.getByTestId('bias-sources').locator('[data-source="prices"]')).toContainText('could not be reached')
  expect(errors).toEqual([])
})
