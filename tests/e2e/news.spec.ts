/**
 * The News tab and the session map, in the real app with made-up sources (bias-data.ts): what the
 * page shows for MES and MNQ, a story opened in place, the sections, the older news behind its
 * folds, the map behind the Chart button, the indicator's code on the clipboard, a release that is
 * already there when he opens the tab, and what the tab asks for and when it stops asking.
 *
 * Under test the app never goes online: each address is answered by a stand-in or fails as if
 * there were no connection, and the background refresh runs only when a test turns it by hand.
 * It is Wednesday 9 December 2026, 9:42 AM in Chicago unless a test says otherwise.
 */
import type { ElectronApplication, Page } from '@playwright/test'
import { CALENDAR_URL, FEEDS } from '@shared/bias/sources'
import { expect, test } from './fixtures'
import { chartJson, DECISION_AT, decisionStandIns, frontPageStandIn, MES_BARS, NOW, standIns, STATEMENT_LINK, techStandIn, wireStandIn, type StandIn } from './bias-data'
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

/** What runs off the side of the window or scrolls sideways, on the News page and in its sheet. */
async function runsOff(page: Page): Promise<string[]> {
  const wide = await noSidewaysScroll(page)
  return wide.concat(
    await page.evaluate(() => {
      const found: string[] = []
      const limit = document.documentElement.clientWidth
      for (const element of Array.from(document.querySelectorAll<HTMLElement>('[data-testid="bias"] *, [data-testid="map-sheet"], [data-testid="map-sheet"] *'))) {
        if (element.offsetParent === null) continue
        const box = element.getBoundingClientRect()
        if (box.width === 0) continue
        const overflow = getComputedStyle(element).overflowX
        const scrolls = element.scrollWidth > element.clientWidth + 1 && (overflow === 'auto' || overflow === 'scroll')
        if (box.right > limit + 1 || box.left < -1 || scrolls) found.push(`${element.tagName.toLowerCase()}.${String(element.className)} ${Math.round(box.left)}..${Math.round(box.right)} of ${limit}`)
      }
      return found
    })
  )
}

const box = async (page: Page, testId: string) => (await page.getByTestId(testId).boundingBox())!

test('News is its own tab: the news first, five top stories, every headline, and beside them the calendar, the levels, the lean and the prices', async () => {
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

  // The news comes first: the stories on the left, and beside them a rail with the calendar, the
  // levels, the lean and, last, the prices. Nothing delayed sits at the top of the page.
  const storiesBox = await box(page, 'stories')
  const railBox = await box(page, 'news-rail')
  expect(railBox.x).toBeGreaterThanOrEqual(storiesBox.x + storiesBox.width)
  expect(Math.abs(railBox.y - storiesBox.y)).toBeLessThanOrEqual(2)
  const railOrder = await page.getByTestId('news-rail').evaluate((rail) => Array.from(rail.children).map((child) => (child as HTMLElement).dataset.testid))
  expect(railOrder).toEqual(['bias-today', 'bias-levels', 'bias-lean', 'bias-tiles'])
  await expect(page.getByTestId('glance-releases')).toBeHidden()
  await expect(page.getByTestId('bias-tiles')).toContainText('Delayed 10 to 15 minutes')

  // The prices: crude oil first and large, then the six under it, each measured from yesterday's close.
  const oil = page.getByTestId('tile-oil')
  await expect(oil).toContainText('Crude oil')
  await expect(oil).toContainText('$71.40')
  await expect(oil).toContainText('+1.40 (+2.00%)')
  await expect(oil).toContainText(/Price from 9:4\d AM/)
  const tiles = page.getByTestId('bias-tiles').locator('.news-tile')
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
  expect(oilBox.y + oilBox.height).toBeLessThanOrEqual(firstTile.y)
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
  const topBox = await box(page, 'news-top')
  expect(topBox.y).toBeLessThan(oilBox.y)
  expect(topBox.y).toBeLessThan((await box(page, 'bias-headlines')).y)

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
  const titles = await stream.locator('.story-title').allInnerTexts()
  expect(titles[0]).toBe('Fed seen holding rates steady as inflation cools')
  expect(titles).toContain('Treasury yields slip before the Fed decision')
  expect(titles).toContain('Oil jumps after a surprise inventory draw')
  expect(titles.filter((title) => title.startsWith('Fed seen holding'))).toHaveLength(1)
  expect(titles.join('\n')).not.toMatch(/two days ago|gadgets/)
  expect(titles.length).toBeGreaterThanOrEqual(5)
  // Two sources carry the lead: it is as old as the first of them.
  await expect(stream.first()).toContainText('18m')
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

  // The rail never scrolls sideways, and the whole page keeps inside the window.
  expect(await runsOff(page), 'the page at 1040').toEqual([])

  // Beside a chart and at the narrowest window the rail goes under the news, with what matters of
  // it in a few lines above; nothing runs off the side, on the page or in the map.
  for (const width of [680, 420]) {
    await setWindowSize(app, page, width, 900)
    await expect(page.getByTestId('tile-oil')).toBeVisible()
    await expect(page.getByTestId('lean-side')).toBeVisible()
    const stories = await box(page, 'stories')
    expect((await box(page, 'news-rail')).y, `the rail under the news at ${width}`).toBeGreaterThanOrEqual(stories.y + stories.height)
    await expect(page.getByTestId('glance-releases')).toBeVisible()
    expect(await runsOff(page), `the page at ${width}`).toEqual([])
  }
  await expect(page.getByTestId('bias-levels')).not.toBeInViewport()
  await page.getByTestId('glance-levels').click()
  await expect(page.getByTestId('bias-levels')).toBeInViewport()
  await page.getByTestId('bias-map').click()
  await expect(page.getByTestId('map-chart')).toHaveAttribute('data-bars', /[1-9]/)
  // (The sheet slides in for a moment, as every sheet of the app does: the check waits for it to rest.)
  await expect.poll(() => runsOff(page), { message: 'the map at 420' }).toEqual([])
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('map-chart')).toHaveCount(0)
  expect(errors).toEqual([])
})

test('a story opens in place with its text, what it touches and who else carries it; sections, finding, and the older news behind its folds', async () => {
  const { app, page } = await launch({ size: { width: 1040, height: 1000 } })
  const errors = await collectConsoleErrors(page)
  // Stand in for the operating system's "open in browser".
  await app.evaluate(({ shell }) => {
    const opened: string[] = []
    ;(globalThis as unknown as { __opened: string[] }).__opened = opened
    shell.openExternal = async (url: string): Promise<void> => {
      opened.push(url)
    }
  })
  const opened = (): Promise<string[]> => app.evaluate(() => (globalThis as unknown as { __opened: string[] }).__opened)
  await setSources(app, { ...standIns(), ...frontPageStandIn(), ...techStandIn() })
  await openNews(page)
  const stories = page.getByTestId('stories')
  const top = page.getByTestId('top-story')
  const rows = page.getByTestId('bias-headlines').getByTestId('bias-headline')
  const row = (title: string) => rows.filter({ hasText: title })

  // A headline is a button: a click opens the story right there, and the browser stays shut.
  const lead = top.first()
  await expect(lead.locator('.story-head')).toHaveAttribute('aria-expanded', 'false')
  await expect(page.getByTestId('story-detail')).toHaveCount(0)
  await lead.locator('.story-head').click()
  await expect(lead.locator('.story-head')).toHaveAttribute('aria-expanded', 'true')
  const detail = lead.getByTestId('story-detail')
  await expect(detail).toBeVisible()
  expect(await opened()).toEqual([])
  // The front page gives only the headline, so the story is told in the wire's line, and says whose
  // words those are. Then what a story about that usually bears on, and the other source's telling.
  await expect(detail.getByTestId('story-text').locator('p')).toHaveText(['Traders expect no change at this afternoon’s decision.', 'In the words of investingLive, which carries the same story.'])
  await expect(detail.getByTestId('story-touches').locator('li .headline-tag')).toHaveText(['Fed', 'Inflation'])
  await expect(detail.getByTestId('story-touches').locator('li').first()).toContainText('Rate expectations.')
  await expect(detail.getByTestId('story-also').locator('li')).toHaveText(['investingLiveFed seen holding rates steady as inflation cools9:24 AM'])
  await expect(detail.getByTestId('story-related')).toHaveCount(0)
  // When and where from, to the second, and where it is filed.
  await expect(detail.getByTestId('story-stamp')).toHaveText('Reuters · Wed, Dec 9, 9:26:00 AM Chicago · Markets')
  // The article and the other telling each open in the browser, through the main process.
  await detail.getByTestId('story-open').click()
  await expect.poll(opened).toEqual(['https://news.google.com/rss/articles/made-up-0'])
  await detail.getByTestId('story-also').getByRole('button').click()
  await expect.poll(opened).toEqual(['https://news.google.com/rss/articles/made-up-0', 'https://investinglive.com/news/made-up-0/'])
  // The same story in the list by time is its own row: opening one does not open the other. Enter folds it again.
  await expect(page.getByTestId('story-detail')).toHaveCount(1)
  await lead.locator('.story-head').press('Enter')
  await expect(page.getByTestId('story-detail')).toHaveCount(0)
  await expect(lead.locator('.story-head')).toHaveAttribute('aria-expanded', 'false')
  await row('Fed seen holding rates steady').locator('.story-head').click()
  await expect(row('Fed seen holding rates steady').getByTestId('story-detail')).toBeVisible()
  await expect(lead.getByTestId('story-detail')).toHaveCount(0)
  await row('Fed seen holding rates steady').locator('.story-head').click()
  await expect(page.getByTestId('story-detail')).toHaveCount(0)

  // A desk that sends the story's own text: its paragraphs. One that sends a line: that line. One that sends only the headline says so.
  const model = row('Example Labs shows an AI model')
  await expect(model).toContainText('TechCrunch +1')
  await model.locator('.story-head').click()
  await expect(model.getByTestId('story-text').locator('p')).toHaveText([
    'Example Labs said on Wednesday that its new model can write and run tests for the code it produces.',
    'The company, which is made up, said the model would reach its customers early next year.'
  ])
  await expect(model.getByTestId('story-touches')).toContainText('AI')
  await expect(model.getByTestId('story-also').locator('li')).toHaveText(['The VergeExample Labs shows an AI model that writes its own tests9:14 AM'])
  await expect(model.getByTestId('story-stamp')).toContainText('· Tech')
  const plant = row('A made-up chip maker opens a second plant')
  await plant.locator('.story-head').click()
  await expect(plant.getByTestId('story-text')).toHaveText('The plant is to open in 2028.')
  const phone = row('Made-up Phones ships a folding handset')
  await phone.locator('.story-head').click()
  await expect(phone.getByTestId('story-text')).toHaveText('TechCrunch sent only the headline. The article has the story.')
  await expect(phone.getByTestId('story-also')).toHaveCount(0)
  // Several stay open at once, each until he folds it.
  await expect(page.getByTestId('story-detail')).toHaveCount(3)
  for (const open of [model, plant, phone]) await open.locator('.story-head').click()
  await expect(page.getByTestId('story-detail')).toHaveCount(0)

  // The list by time: the last two hours, newest first. What is older waits behind a fold for each stretch.
  await expect(rows.locator('.story-title')).toHaveText([
    'Fed seen holding rates steady as inflation cools',
    'Example Labs shows an AI model that writes its own tests',
    'Treasury yields slip before the Fed decision',
    'Oil jumps after a surprise inventory draw',
    'A made-up chip maker opens a second plant',
    'A made-up studio delays its next game',
    'Example Corp names a new chief executive',
    'Made-up Phones ships a folding handset'
  ])
  // When it broke, not when the front page repeated it.
  await expect(rows.first().locator('.story-time')).toHaveText('9:24 AM')
  const folds = page.getByTestId('news-earlier')
  await expect(folds).toHaveCount(3)
  await expect(folds.nth(0)).toHaveAttribute('data-group', '2-6')
  await expect(folds.nth(0).locator('.stream-group-head')).toHaveText(/^2 to 6 hours ago3:4\d AM to 7:4\d AM4 stories$/)
  await expect(folds.nth(1).locator('.stream-group-head')).toHaveText(/^6 to 12 hours agoTue 9:4\d PM to 3:4\d AM1 story$/)
  await expect(folds.nth(2).locator('.stream-group-head')).toHaveText(/^12 to 24 hours agoTue 9:4\d AM to Tue 9:4\d PM1 story$/)
  await expect(folds.getByTestId('bias-headline')).toHaveCount(0)
  await folds.nth(0).locator('.stream-group-head').click()
  await expect(folds.nth(0).locator('.stream-group-head')).toHaveAttribute('aria-expanded', 'true')
  await expect(folds.nth(0).locator('.story-title')).toHaveText([
    'Stocks edge higher before the rate decision',
    'Jobless claims fall to 205K vs 220K expected',
    'Researchers describe a post-quantum signature scheme',
    'China factory prices rise for a third month'
  ])
  // A story from hours ago opens like any other.
  await folds.nth(0).getByTestId('bias-headline').nth(2).locator('.story-head').click()
  await expect(folds.nth(0).getByTestId('story-text')).toHaveText('A made-up summary about cryptography.')
  await expect(folds.nth(0).getByTestId('story-touches')).toContainText('Quantum')
  await folds.nth(2).locator('.stream-group-head').click()
  await expect(folds.nth(2).locator('.story-title')).toHaveText(['An old made-up console gets a last update'])
  await folds.nth(0).locator('.stream-group-head').click()
  await expect(folds.nth(0).getByTestId('bias-headline')).toHaveCount(0)
  await folds.nth(2).locator('.stream-group-head').click()

  // Sections. Everything is on at first; technology shows its own leaders and only its own stories.
  const section = (name: string) => page.getByTestId(`news-section-${name}`)
  await expect(stories.getByRole('radiogroup', { name: 'Section' }).getByRole('radio')).toHaveText(['All', 'Markets', 'Stocks', 'World', 'Tech', 'Energy'])
  await expect(section('all')).toHaveAttribute('aria-checked', 'true')
  await expect(page.getByTestId('news-top').locator('h2')).toHaveText('Top stories')
  await section('tech').click()
  await expect(stories).toHaveAttribute('data-filter', 'tech')
  await expect(section('tech')).toHaveAttribute('aria-checked', 'true')
  await expect(section('all')).toHaveAttribute('aria-checked', 'false')
  await expect(page.getByTestId('news-top').locator('h2')).toHaveText('Top in Tech')
  await expect(top.first()).toContainText('Example Labs shows an AI model that writes its own tests')
  await expect(page.getByTestId('news-top')).not.toContainText('Fed seen holding')
  // Seven in all there: on a quiet list the newest eight count as recent, so nothing is folded away.
  await expect(rows.locator('.story-title')).toHaveText([
    'Example Labs shows an AI model that writes its own tests',
    'A made-up chip maker opens a second plant',
    'A made-up studio delays its next game',
    'Made-up Phones ships a folding handset',
    'Researchers describe a post-quantum signature scheme',
    'A made-up browser adds a reading mode',
    'An old made-up console gets a last update'
  ])
  await expect(folds).toHaveCount(0)
  // Energy has the oil story, which leads it. The world has one small story: nothing leads there,
  // so no leaders are shown over it. Nothing is filed under stocks yet, and the page says so.
  await section('energy').click()
  await expect(rows.locator('.story-title')).toHaveText(['Oil jumps after a surprise inventory draw'])
  await expect(top.locator('.top-story-title')).toHaveText(['Oil jumps after a surprise inventory draw'])
  await section('world').click()
  await expect(rows.locator('.story-title')).toHaveText(['China factory prices rise for a third month'])
  await expect(page.getByTestId('news-top')).toHaveCount(0)
  await section('stocks').click()
  await expect(rows).toHaveCount(0)
  await expect(page.getByTestId('bias-headlines')).toContainText('Nothing in Stocks yet.')
  await expect(page.getByTestId('news-top')).toHaveCount(0)
  // The section is remembered through the other tabs.
  await section('tech').click()
  await tabNotes(page).click()
  await openNews(page)
  await expect(stories).toHaveAttribute('data-filter', 'tech')
  await expect(rows).toHaveCount(7)
  await section('all').click()
  await expect(rows).toHaveCount(8)

  // Finding: every word typed, in a title, a source or a subject. The leaders step aside for what is found.
  const find = page.getByTestId('news-find')
  await find.fill('oil')
  await expect(page.getByTestId('bias-headlines').locator('h2')).toHaveText('Found 1')
  await expect(rows.locator('.story-title')).toHaveText(['Oil jumps after a surprise inventory draw'])
  await expect(page.getByTestId('news-top')).toHaveCount(0)
  await find.fill('techcrunch plant')
  await expect(rows.locator('.story-title')).toHaveText(['A made-up chip maker opens a second plant'])
  // What is found may be hours old: it is in its fold.
  await find.fill('console')
  await expect(page.getByTestId('bias-headlines').locator('h2')).toHaveText('Found 1')
  await expect(rows.locator('.story-title')).toHaveText(['An old made-up console gets a last update'])
  await find.fill('nothing like this')
  await expect(page.getByTestId('bias-headlines')).toContainText('Nothing in the news matches that.')
  await stories.getByRole('button', { name: 'Clear' }).click()
  await expect(find).toHaveValue('')
  await expect(page.getByTestId('bias-headlines').locator('h2')).toHaveText('Latest')
  await expect(top).toHaveCount(5)

  // Big only: the small stories step out of the list.
  await page.getByTestId('news-big').click()
  await expect(page.getByTestId('news-big')).toHaveAttribute('aria-pressed', 'true')
  await expect(rows.first()).toBeVisible()
  expect(await rows.evaluateAll((list) => list.map((item) => (item as HTMLElement).dataset.tier))).not.toContain('low')
  expect(await rows.count()).toBeLessThan(8)
  await page.getByTestId('news-big').click()
  await expect(rows).toHaveCount(8)

  // What came in since he last looked is marked. He leaves for Notes at 9:42; a story lands at 9:46; he is back at 9:52.
  await expect(page.locator('[data-new="true"]')).toHaveCount(0)
  await expect(stories.locator('.chip-new')).toHaveCount(0)
  await tabNotes(page).click()
  await setSources(app, { ...standIns(), ...frontPageStandIn(), ...techStandIn(NOW, [[4, 'Example Labs opens its AI model to everyone']]) }, NOW + 10 * 60_000)
  await openNews(page)
  const fresh = row('Example Labs opens its AI model to everyone')
  await expect(fresh).toHaveAttribute('data-new', 'true')
  await expect(page.getByTestId('bias-headlines').locator('[data-new="true"]')).toHaveCount(1)
  await expect(section('all').locator('.chip-new')).toHaveText('1')
  await expect(section('tech').locator('.chip-new')).toHaveText('1')
  await expect(section('markets').locator('.chip-new')).toHaveCount(0)
  await expect(page.getByTestId('bias-headlines').locator('.bias-card-head')).toContainText('1 since you last looked at 9:42 AM')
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
  await expect(chart).toHaveAttribute('aria-label', /^MNQ chart with its session levels: PDH 25,210\.00, PDL 25,080\.00, Asia High /)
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
  await expect(chart).toHaveAttribute('aria-label', /^MES chart with its session levels: PDH 7,012\.50, PDL 6,978\.25, Asia High 7,008\.75, Asia Low 6,997\.50, London High 7,010\.50, London Low 6,994\.25$/)
  await expect(ladderNames(page, 'map-sheet')).toHaveText(['PDH', 'London High', 'Last', 'Asia High', 'Asia Low', 'London Low', 'PDL'])
  await expect(news(page)).toHaveAttribute('data-symbol', 'MES')
  await expect(sheet).toContainText('Chicago time. Previous day 8:30 AM to 4:00 PM, Asia 7:00 to 11:00 PM, London 1:00 to 4:00 AM.')

  // It is called Chart: the word "map" is nowhere on the sheet or on the page behind it.
  await expect(sheet.getByRole('heading', { name: 'Chart', exact: true })).toBeVisible()
  expect(await sheet.innerText()).not.toMatch(/\bmap\b/i)
  expect(await news(page).innerText()).not.toMatch(/\bmap\b/i)

  // The sheet has no steps and no instructions: a small button for each of the two TradingView
  // indicators (today's six lines, and the week's draws) and one for the breakdown.
  await expect(sheet.getByTestId('indicator-steps')).toHaveCount(0)
  await expect(sheet).not.toContainText('Pine Editor')
  await expect(sheet.getByRole('group', { name: 'TradingView indicators, copy the code' })).toHaveText('TradingView indicatorsToday’s levelsKey levels')
  await expect(sheet.getByTestId('copy-indicator')).toHaveText('Today’s levels')
  await expect(sheet.getByTestId('copy-key-levels')).toHaveText('Key levels')
  expect(await sheet.locator('.map-sheet button:not([role="radio"])').evaluateAll((buttons) => buttons.map((button) => button.getAttribute('data-testid')))).toEqual(['copy-indicator', 'copy-key-levels', 'copy-read'])

  // The breakdown under the chart: what the bars say, a part at a time, as of their last minute.
  const breakdown = sheet.getByTestId('chart-read')
  await expect(breakdown.getByRole('heading', { level: 3 })).toHaveText(['Where price is', 'Session highs and lows', 'The week', 'Opening prices', 'Range', 'MES and MNQ'])
  await expect(breakdown.getByTestId('read-now-last')).toContainText('As of 9:41 AM Chicago. New York morning.')
  await expect(breakdown.getByTestId('read-now-below')).toContainText('London Low 6,994.25 (14.75 below); PDL 6,978.25 (30.75 below).')
  // Yesterday's high was taken and given back: swept, with how far it ran and since when it is back under.
  await expect(breakdown.getByTestId('read-levels-pdh')).toHaveAttribute('data-tone', 'swept')
  await expect(breakdown.getByTestId('read-levels-pdh')).toContainText('Taken 8:45 AM. Ran 2.25 through (7,014.75 at 8:49 AM), back under it since 9:09 AM.')
  await expect(breakdown.getByTestId('read-levels-asiaHigh')).toHaveAttribute('data-tone', 'up')
  await expect(breakdown.getByTestId('read-levels-londonLow')).toContainText('Not taken. 14.75 below the last price; made 2:08 AM.')
  await expect(breakdown.getByTestId('read-week-range')).toContainText('6,978.25 to 7,014.75')
  await expect(breakdown.getByTestId('read-opens-cash')).toContainText('7,005.00')
  await expect(breakdown.getByTestId('read-range-day')).toContainText('High 7,014.75 at 8:49 AM (New York morning), low 6,994.25 at 2:08 AM (London session).')
  await expect(breakdown.getByTestId('read-pair')).toContainText('MNQ has not taken its own')
  // Nothing in it runs off the sheet.
  expect(await runsOff(page)).toEqual([])

  // The breakdown goes on the clipboard as plain text, worked out by the app itself.
  await app.evaluate(({ clipboard }) => clipboard.writeText('something else'))
  await sheet.getByTestId('copy-read').click()
  await expect(sheet.getByTestId('copy-read')).toHaveText('Copied')
  const copiedRead = await app.evaluate(({ clipboard }) => clipboard.readText())
  expect(copiedRead.startsWith('MES, Wed, Dec 9, 9:41 AM Chicago (prices delayed 10 to 15 minutes)\n\nWHERE PRICE IS\nMES 7,009.00: As of 9:41 AM Chicago. New York morning.\n')).toBe(true)
  expect(copiedRead).toContain('\nPDH 7,012.50 [Swept]: Taken 8:45 AM.')

  // The indicator's code goes on the clipboard: the app's own file, whole.
  await app.evaluate(({ clipboard }) => clipboard.writeText('something else'))
  await sheet.getByTestId('copy-indicator').click()
  await expect(sheet.getByTestId('copy-indicator')).toHaveText('Copied')
  const code = await app.evaluate(({ clipboard }) => clipboard.readText())
  expect(code.startsWith('//@version=6\nindicator("Session Map"')).toBe(true)
  expect(code).toContain('"America/Chicago"')
  expect(code).toContain('request.security_lower_tf(syminfo.tickerid, "1"')
  expect(code.trimEnd().split('\n').length).toBeGreaterThan(150)

  // The second indicator has its own button: the week's draws, also the app's own file, whole.
  await sheet.getByTestId('copy-key-levels').click()
  await expect(sheet.getByTestId('copy-key-levels')).toHaveText('Copied')
  const keyLevels = await app.evaluate(({ clipboard }) => clipboard.readText())
  expect(keyLevels.startsWith('//@version=6\nindicator("Key Levels"')).toBe(true)
  expect(keyLevels).toContain('request.security(syminfo.tickerid, "30", keyLevels(), calc_bars_count = 5000)')
  expect(keyLevels).not.toContain('\r')
  expect(keyLevels.trimEnd().split('\n').length).toBeGreaterThan(500)
  // Nothing but those two names is taken from the window.
  expect(await page.evaluate(() => (window as unknown as { tn: { copyIndicator(which: string): Promise<void> } }).tn.copyIndicator('C:/Users/me/notes.txt').then(() => 'copied', () => 'refused'))).toBe('refused')
  expect(await app.evaluate(({ clipboard }) => clipboard.readText())).toBe(keyLevels)

  // Back, in words at the top left, closes the sheet and gives the keyboard back to the Chart button; so does Esc.
  await expect(sheet.getByTestId('sheet-back')).toHaveText('Back')
  const backBox = await box(page, 'sheet-back')
  const sheetBox = await box(page, 'map-sheet')
  expect(backBox.x - sheetBox.x).toBeLessThan(24)
  expect(backBox.y - sheetBox.y).toBeLessThan(24)
  await sheet.getByTestId('sheet-back').click()
  await expect(sheet).toHaveCount(0)
  await expect(page.getByTestId('bias-map')).toBeFocused()
  await page.getByTestId('bias-map').click()
  await expect(sheet).toBeVisible()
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
  expect(prices(first).sort()).toEqual([
    'CL=F?interval=5m',
    'DX-Y.NYB?interval=5m',
    'GC=F?interval=5m',
    'MES=F?interval=1m',
    'MES=F?interval=60m',
    'MNQ=F?interval=5m',
    'MNQ=F?interval=60m',
    '^TNX?interval=5m',
    '^VIX?interval=5m'
  ])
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
  await expect(page.getByTestId('bias-tiles').locator('.news-tile')).toHaveCount(1)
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

test('Settings discloses which features can send data online', async () => {
  const { page } = await launch({ size: { width: 760, height: 900 } })
  const errors = await collectConsoleErrors(page)
  await page.keyboard.press('Control+,')
  const line = page.getByTestId('settings-privacy')
  await expect(line).toContainText('Your journal is stored on this computer.')
  await expect(line).toContainText('Q needs no account and no API key: it works on this computer, and its optional local AI (Ollama) runs here too.')
  // No API key: nothing in Settings points to a cloud AI service.
  await expect(line).not.toContainText('OpenAI')
  await expect(page.getByTestId('settings')).not.toContainText(/openai/i)
  await expect(line).toContainText('The News tab reads public headlines, the economic calendar and delayed prices. It keeps them fresh while the app is open, and nothing about you is sent.')
  await expect(line).toContainText(/Version \d+\.\d+\.\d+\./)
  // It used to say "no network", which stopped being true when the News tab came.
  await expect(page.getByTestId('settings')).not.toContainText(/no network/i)
  expect(errors).toEqual([])
})
