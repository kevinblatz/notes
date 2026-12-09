/**
 * The News tab and the session map, in the real app with made-up sources (bias-data.ts): what the
 * page shows for MES and MNQ, the map behind the Map button, the indicator's code on the
 * clipboard, a release that is already there when he opens the tab, and what the tab asks for and
 * when it stops asking.
 *
 * Under test the app never goes online: each address is answered by a stand-in or fails as if
 * there were no connection, and the background refresh runs only when a test turns it by hand.
 * It is Wednesday 9 December 2026, 9:42 AM in Chicago unless a test says otherwise.
 */
import type { ElectronApplication, Page } from '@playwright/test'
import { CALENDAR_URL, FEEDS } from '@shared/bias/sources'
import { expect, test } from './fixtures'
import { chartJson, DECISION_AT, decisionStandIns, frontPageStandIn, MES_BARS, NOW, standIns, STATEMENT_LINK, wireStandIn, type StandIn } from './bias-data'
import { collectConsoleErrors } from './helpers'
import { launch, setWindowSize } from './launch'
import { noSidewaysScroll, openTrades, tabNotes, tabTrades } from './trades-helpers'

interface Handle {
  testHooks: { biasResponses: Record<string, StandIn> | null; biasAsked: string[] }
  setNow: (ms: number) => void
  newsTick: () => Promise<void>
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
/** An address as the app's request carries it. */
const sent = (url: string): string => new URL(url).href
/** One turn of the background refresh, as its timer makes every quarter minute in a normal run. */
const backgroundTurn = (app: ElectronApplication): Promise<void> => app.evaluate(() => (globalThis as unknown as { __tnTest: Handle }).__tnTest.newsTick())

const tabNews = (page: Page) => page.getByTestId('tab-news')
const news = (page: Page) => page.getByTestId('bias')
const ladderNames = (page: Page, within: string) => page.getByTestId(within).locator('.level-ladder tbody th')

async function openNews(page: Page): Promise<void> {
  await tabNews(page).click()
  await expect(news(page)).toHaveAttribute('data-ready', 'true')
}

test('News is its own tab: the next release, oil in front, the prices, five top headlines, the lean, the levels, the calendar and every headline', async () => {
  const { app, page } = await launch({ size: { width: 1040, height: 1000 } })
  const errors = await collectConsoleErrors(page)
  await setSources(app, { ...standIns(), ...frontPageStandIn() })

  // A third tab beside Notes and Trades, by click and by Ctrl+3.
  await expect(tabNews(page)).toHaveText('News')
  await expect(tabNews(page)).toHaveAttribute('aria-selected', 'false')
  await openNews(page)
  await expect(tabNews(page)).toHaveAttribute('aria-selected', 'true')
  await expect(tabNotes(page)).toHaveAttribute('aria-selected', 'false')
  await page.keyboard.press('Control+1')
  await expect(news(page)).toHaveCount(0)
  await page.keyboard.press('Control+3')
  await expect(news(page)).toHaveAttribute('data-ready', 'true')

  // The header: the day and the time in Chicago, the part of the day, and when anything last came in.
  await expect(page.getByTestId('bias-clock')).toContainText('Wed, Dec 9')
  await expect(page.getByTestId('bias-clock')).toContainText(/9:4\d:\d\d AM/)
  await expect(page.getByTestId('bias-clock')).toContainText('New York morning')
  await expect(page.getByTestId('news-updated')).toHaveText(/^Updated 9:4\d AM$/)
  await expect(page.getByTestId('bias-next')).toContainText('Federal Funds Rate')
  await expect(page.getByTestId('bias-next')).toContainText('today at 1:00 PM')
  await expect(page.getByTestId('bias-next')).toContainText(/in 3h 1\dm/)
  // Nothing has just come out at this hour.
  await expect(page.getByTestId('news-out')).toHaveCount(0)

  // Crude oil first and large, then the six beside it, each measured from yesterday's close.
  const oil = page.getByTestId('tile-oil')
  await expect(oil).toContainText('Crude oil')
  await expect(oil).toContainText('$71.40')
  await expect(oil).toContainText('+1.40 (+2.00%)')
  await expect(oil).toContainText(/Price from 9:4\d AM/)
  const tiles = page.getByTestId('bias-tiles').locator('.tile')
  await expect(tiles).toHaveCount(6)
  await expect(page.getByTestId('tile-MES')).toContainText('7,009.00')
  await expect(page.getByTestId('tile-MES')).toContainText('+14.00 (+0.20%)')
  await expect(page.getByTestId('tile-MES')).toHaveClass(/is-picked/)
  await expect(page.getByTestId('tile-MNQ')).toContainText('25,262.50')
  await expect(page.getByTestId('tile-vix')).toContainText('−0.70 (−4.00%)')
  await expect(page.getByTestId('tile-us10y')).toContainText('4.260%')
  await expect(page.getByTestId('tile-us10y')).toContainText('+1.0 bp')
  const oilBox = (await oil.boundingBox())!
  const firstTile = (await tiles.first().boundingBox())!
  expect(oilBox.x + oilBox.width).toBeLessThanOrEqual(firstTile.x)
  expect(parseFloat(await oil.locator('.price-hero-last').evaluate((element) => getComputedStyle(element).fontSize))).toBeGreaterThanOrEqual(38)

  // The five that matter most, large. The story two sources carry leads and is listed once, under
  // the first to have it, and names the other; an outlet the reader does not know is left out.
  const top = page.getByTestId('top-story')
  await expect(top).toHaveCount(5)
  await expect(top.first()).toContainText('Fed seen holding rates steady as inflation cools')
  await expect(top.first()).toContainText('+1')
  await expect(top.first()).toContainText('Fed')
  await expect(page.getByTestId('news-top')).not.toContainText('gadgets')
  await expect(page.getByTestId('news-top')).not.toContainText(' - Reuters')
  expect(parseFloat(await top.first().locator('.top-story-title').evaluate((element) => getComputedStyle(element).fontSize))).toBeGreaterThanOrEqual(23)
  const topBox = (await page.getByTestId('news-top').boundingBox())!
  expect(topBox.y).toBeGreaterThan(oilBox.y)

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

  // Every headline kept, newest first, each once; the one from two days ago is left out.
  const stream = page.getByTestId('bias-headline')
  const titles = await stream.locator('.headline-body > :first-child').allInnerTexts()
  expect(titles[0]).toBe('Fed seen holding rates steady as inflation cools')
  expect(titles).toContain('Treasury yields slip before the Fed decision')
  expect(titles).toContain('Oil jumps after a surprise inventory draw')
  expect(titles.filter((title) => title.startsWith('Fed seen holding'))).toHaveLength(1)
  expect(titles.join('\n')).not.toMatch(/two days ago|gadgets/)
  expect(titles.length).toBeGreaterThanOrEqual(5)
  await expect(stream.first()).toContainText('16m')
  await expect(stream.first()).toHaveAttribute('data-tier', 'high')

  // Where it all came from, and that the prices are delayed.
  const sources = page.getByTestId('bias-sources')
  for (const key of ['calendar', 'news', 'prices']) await expect(sources.locator(`[data-source="${key}"]`)).toHaveAttribute('data-ok', 'true')
  await expect(sources.locator('[data-source="news"]')).toContainText(`News (2 of ${FEEDS.length} sources)`)
  await expect(sources).toContainText('Prices are delayed 10 to 15 minutes. Your TradingView chart is the real price.')

  // Trades keeps to his trades: no market view on its strip, and its lens is where it was.
  await openTrades(page)
  await expect(page.getByTestId('trades-tab-bias')).toHaveCount(0)
  await expect(page.getByTestId('lens-period')).toBeVisible()
  await expect(news(page)).toHaveCount(0)
  await openNews(page)

  // Beside a chart and at the narrowest window nothing runs off the side, on the page or in the map.
  for (const width of [680, 420]) {
    await setWindowSize(app, page, width, 900)
    await expect(page.getByTestId('tile-oil')).toBeVisible()
    await expect(page.getByTestId('lean-side')).toBeVisible()
    expect(await noSidewaysScroll(page), `the page at ${width}`).toEqual([])
  }
  await page.getByTestId('bias-map').click()
  await expect(page.getByTestId('map-chart')).toHaveAttribute('data-bars', /[1-9]/)
  // (The sheet slides in for a moment, as every sheet of the app does: the check waits for it to rest.)
  await expect.poll(() => noSidewaysScroll(page), { message: 'the map at 420' }).toEqual([])
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('map-chart')).toHaveCount(0)
  expect(errors).toEqual([])
})

test('a release is already there when he opens the tab: the background turn reads the decision, and the page shows it without asking again', async () => {
  const { app, page } = await launch({ size: { width: 1040, height: 1000 } })
  const errors = await collectConsoleErrors(page)
  // 1:01 PM: the rate decision came out a minute ago. The window is on Notes.
  const at = DECISION_AT + 60_000
  await setSources(app, { ...standIns(), ...frontPageStandIn(at), ...decisionStandIns(), ...wireStandIn() }, at)
  expect(await asked(app)).toEqual([])

  // The background refresh takes its turn with nobody looking: every source, and the statement itself, once.
  await backgroundTurn(app)
  const fetched = await asked(app)
  expect(fetched).toContain(CALENDAR_URL)
  expect(fetched.filter((url) => url === STATEMENT_LINK)).toHaveLength(1)
  expect(prices(fetched)).toContain('CL=F?interval=5m')

  // He clicks News: the decision is on the page, first, in plain words, with the statement's own sentence.
  await tabNews(page).click()
  const out = page.getByTestId('news-out')
  await expect(out).toBeVisible()
  await expect(out).toContainText('Just out')
  await expect(out).toContainText('Federal Funds Rate · 1:00 PM')
  await expect(out.locator('.news-out-title')).toHaveText('Fed cuts rates 25 bps to 3.50%–3.75%')
  await expect(out).toContainText('the Committee decided to lower the target range for the federal funds rate by 1/4 percentage point to 3-1/2 to 3-3/4 percent.')
  await expect(out).toContainText('Federal Reserve')
  await expect(news(page)).toHaveAttribute('data-ready', 'true')
  // Under it, the numbers as the wire gave them: the US figures of that minute, the release's own, in order.
  const figures = out.getByTestId('news-figure')
  await expect(figures).toHaveCount(2)
  await expect(out.getByTestId('news-figures').locator('thead th')).toHaveText(['From FinancialJuice', 'Actual', 'Forecast', 'Previous'])
  await expect(figures.nth(0).locator('th, td')).toHaveText(['US Interest Rate Decision', '3.75%', '3.75%', '4%'])
  await expect(figures.nth(1).locator('th, td')).toHaveText(['Fed Median Rate Forecast (Next Yr)', '3.375%', '3.375%', '3.625%'])
  await expect(out).not.toContainText('German')
  // What leads as just out is not said again among the five; the list of everything still has it.
  await expect(page.getByTestId('top-story').first()).toBeVisible()
  await expect(page.getByTestId('news-top')).not.toContainText('Fed cuts rates')
  await expect(page.getByTestId('bias-headlines')).toContainText('Fed cuts rates 25 bps to 3.50%–3.75%')
  // Nor are the stories that were waiting for the decision, or the wire's lines of figures: both stay in the list of everything.
  const five = page.getByTestId('news-top')
  await expect(five).not.toContainText('Fed seen holding rates')
  await expect(five).not.toContainText('before the Fed decision')
  await expect(five).not.toContainText('Actual')
  await expect(page.getByTestId('bias-headlines')).toContainText('Fed seen holding rates steady as inflation cools')
  await expect(page.getByTestId('bias-headlines')).toContainText('US Interest Rate Decision Actual 3.75%')
  // It is above everything but the clock; the strip under it has moved on to the next release.
  expect((await out.boundingBox())!.y).toBeLessThan((await page.getByTestId('bias-next').boundingBox())!.y)
  await expect(page.getByTestId('bias-next')).toContainText('FOMC Press Conference')
  await expect(page.getByTestId('bias-next')).toContainText('today at 1:30 PM')
  await expect(page.getByTestId('bias-today')).toContainText('Federal Funds Rate')

  // All of it came from the background turn: opening the tab asked the sources for nothing more.
  expect(await asked(app)).toHaveLength(fetched.length)

  // At the narrowest window the figures stay inside the page.
  await setWindowSize(app, page, 420, 900)
  await expect(figures.nth(1)).toBeVisible()
  expect(await noSidewaysScroll(page)).toEqual([])
  expect(errors).toEqual([])
})

test('MES or MNQ: the page and the map follow the contract he picks, and the indicator\'s code is one quiet button', async () => {
  const { app, page } = await launch({ size: { width: 1040, height: 1000 } })
  const errors = await collectConsoleErrors(page)
  await setSources(app, standIns())
  await openNews(page)

  // MNQ: its own levels, its own lean.
  await news(page).locator('.bias-tools').getByRole('radio', { name: 'MNQ' }).click()
  await expect(news(page)).toHaveAttribute('data-symbol', 'MNQ')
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

  // MES from inside the sheet: the map and the page behind it both change.
  await sheet.getByRole('radio', { name: 'MES' }).click()
  await expect(chart).toHaveAttribute('aria-label', /^Session map for MES: PDH 7,012\.50, PDL 6,978\.25, Asia High 7,008\.75, Asia Low 6,997\.50, London High 7,010\.50, London Low 6,994\.25$/)
  await expect(ladderNames(page, 'map-sheet')).toHaveText(['PDH', 'London High', 'Last', 'Asia High', 'Asia Low', 'London Low', 'PDL'])
  await expect(news(page)).toHaveAttribute('data-symbol', 'MES')
  await expect(sheet).toContainText('Chicago time. Previous day 8:30 AM to 4:00 PM, Asia 7:00 to 11:00 PM, London 1:00 to 4:00 AM.')

  // The map is the sheet: no steps, no instructions, and one small button for the TradingView code.
  await expect(sheet.getByTestId('indicator-steps')).toHaveCount(0)
  await expect(sheet).not.toContainText('Pine Editor')
  await expect(sheet.getByTestId('copy-indicator')).toHaveText('Copy TradingView indicator')
  await expect(sheet.locator('.map-sheet button:not([role="radio"])')).toHaveCount(1)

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

  // The contract he picked is the one the tab opens on next time, from Notes or from Trades.
  await tabNotes(page).click()
  await expect(news(page)).toHaveCount(0)
  await tabNews(page).click()
  await expect(news(page)).toHaveAttribute('data-symbol', 'MES')
  await tabTrades(page).click()
  await expect(news(page)).toHaveCount(0)
  await expect(page.getByTestId('trades-strip')).toBeVisible()
  await tabNews(page).click()
  await expect(news(page)).toHaveAttribute('data-ready', 'true')
  expect(errors).toEqual([])
})

test('the window asks only while News is in front; a source that fails keeps its last numbers and says why', async () => {
  const { app, page } = await launch({ size: { width: 1040, height: 1000 } })
  const errors = await collectConsoleErrors(page)
  await setSources(app, standIns())

  // Nothing is asked by the window before the tab is opened, in Notes or in Trades.
  await openTrades(page)
  expect(await asked(app)).toEqual([])
  await openNews(page)
  const first = await asked(app)
  // Every source once: the calendar, each feed, and each price (the contract on the map by the minute).
  expect(first.filter((url) => !url.includes('finance.yahoo.com')).sort()).toEqual([CALENDAR_URL, ...FEEDS.map((feed) => feed.url)].map(sent).sort())
  expect(prices(first).sort()).toEqual(['CL=F?interval=5m', 'DX-Y.NYB?interval=5m', 'GC=F?interval=5m', 'MES=F?interval=1m', 'MNQ=F?interval=5m', '^TNX?interval=5m', '^VIX?interval=5m'])
  // One feed of thirteen answered here; the footer says how many, and that is not a failure.
  await expect(page.getByTestId('bias-sources').locator('[data-source="news"]')).toContainText(`News (1 of ${FEEDS.length} sources)`)
  await expect(page.getByTestId('bias-sources').locator('[data-source="news"]')).toHaveAttribute('data-ok', 'true')

  // The other contract: its map is fetched, and nothing else is fetched again.
  await news(page).locator('.bias-tools').getByRole('radio', { name: 'MNQ' }).click()
  await expect(page.getByTestId('bias-levels').getByTestId('level-pdh')).toContainText('25,210.00')
  expect(prices((await asked(app)).slice(first.length))).toEqual(['MNQ=F?interval=1m'])

  // The price feed starts refusing: the numbers stay, and the footer says why in plain words.
  const refusing = standIns()
  for (const key of Object.keys(refusing)) if (key.startsWith('chart/')) refusing[key] = { status: 429, body: '' }
  await setSources(app, refusing, NOW + 2 * 60_000)
  await tabNotes(page).click()
  await openNews(page)
  const pricesSource = page.getByTestId('bias-sources').locator('[data-source="prices"]')
  await expect(pricesSource).toHaveAttribute('data-ok', 'false')
  await expect(pricesSource).toContainText('Yahoo Finance is limiting requests; trying again in a few minutes (last answer 9:4')
  await expect(page.getByTestId('tile-MNQ')).toContainText('25,262.50')
  await expect(page.getByTestId('tile-oil')).toContainText('$71.40')
  await expect(page.getByTestId('bias-levels').getByTestId('level-pdh')).toContainText('25,210.00')
  await expect(page.getByTestId('bias-sources').locator('[data-source="calendar"]')).toHaveAttribute('data-ok', 'true')

  // Behind Notes or Trades the page is gone and the window asks for nothing more.
  await tabTrades(page).click()
  await expect(news(page)).toHaveCount(0)
  const settled = (await asked(app)).length
  await setSources(app, standIns(), NOW + 3 * 3_600_000)
  await tabNotes(page).click()
  await page.waitForTimeout(1200)
  expect(await asked(app)).toHaveLength(settled)
  expect(errors).toEqual([])
})

test('with no connection the page says so and shows what it can; a feed under another name still fills the map', async () => {
  const { app, page } = await launch({ size: { width: 1040, height: 1000 } })
  const errors = await collectConsoleErrors(page)
  // Only the calendar answers, and the micro contract is unknown: the full-size one stands in.
  const some = standIns()
  const kept: Record<string, StandIn> = { ff_calendar_thisweek: some.ff_calendar_thisweek!, [`chart/${encodeURIComponent('MES=F')}`]: { status: 404, body: '' }, [`chart/${encodeURIComponent('ES=F')}`]: { status: 200, body: chartJson(MES_BARS) } }
  await setSources(app, kept)
  await openNews(page)
  await expect(page.getByTestId('bias-today').getByTestId('bias-event')).toHaveCount(5)
  await expect(page.getByTestId('news-top')).toContainText('No headlines yet.')
  await expect(page.getByTestId('bias-headlines')).toContainText('No headlines yet.')
  const newsSource = page.getByTestId('bias-sources').locator('[data-source="news"]')
  await expect(newsSource).toContainText(`News (0 of ${FEEDS.length} sources)`)
  await expect(newsSource).toContainText('could not be reached')
  await expect(newsSource).toHaveAttribute('data-ok', 'false')
  // No oil price: the index contract that did answer is not stretched into its place.
  await expect(page.getByTestId('tile-oil')).toHaveCount(0)
  await expect(page.getByTestId('tile-MES')).toHaveAttribute('title', 'Micro E-mini S&P 500 (from ES, the full-size contract)')
  await expect(page.getByTestId('bias-tiles').locator('.tile')).toHaveCount(1)
  await page.getByTestId('bias-map').click()
  await expect(page.getByTestId('map-asof')).toContainText('From ES, the full-size contract, as of 9:41 AM')
  await page.keyboard.press('Escape')

  // Nothing at all: every card says what it is waiting for, and nothing throws.
  await setSources(app, {}, null)
  await news(page).locator('.bias-tools').getByRole('radio', { name: 'MNQ' }).click()
  await expect(news(page)).toHaveAttribute('data-ready', 'true')
  await expect(page.getByTestId('bias-lean')).toContainText('The lean appears once MNQ has a price')
  await expect(page.getByTestId('bias-levels')).toContainText('No levels yet')
  await expect(page.getByTestId('bias-sources').locator('[data-source="prices"]')).toContainText('could not be reached')
  expect(errors).toEqual([])
})
