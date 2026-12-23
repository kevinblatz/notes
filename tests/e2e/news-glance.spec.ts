/**
 * The News tab at a glance, in the real app with made-up sources (bias-data.ts): what is over the
 * news on a narrow window, a day the market is closed, a week whose calendar has not come, no
 * connection, a number kept beside its release, a press conference, coming back to the place he
 * was at, a kept copy that holds nonsense, and what a request carries.
 *
 * It is Wednesday 9 December 2026, 9:42 AM in Chicago unless a test says otherwise.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { ElectronApplication, Page } from '@playwright/test'
import { CALENDAR_URL, FEEDS } from '@shared/bias/sources'
import { expect, test } from './fixtures'
import { CALENDAR_ROWS, DECISION_AT, decisionStandIns, frontPageStandIn, NOW, standIns, techStandIn, wireStandIn, type StandIn } from './bias-data'
import { collectConsoleErrors } from './helpers'
import { freshDataDir, launch, setWindowSize } from './launch'
import { noSidewaysScroll, tabNotes } from './trades-helpers'

const MINUTE = 60_000
type Answer = StandIn & { etag?: string }
interface Handle {
  testHooks: { biasResponses: Record<string, Answer> | null; biasAsked: string[]; biasSent: Record<string, Record<string, string>> }
  setNow: (ms: number) => void
  newsTick: () => Promise<void>
}
async function setSources(app: ElectronApplication, responses: Record<string, Answer>, now: number): Promise<void> {
  await app.evaluate(
    (_electron, input) => {
      const handle = (globalThis as unknown as { __tnTest: Handle }).__tnTest
      handle.testHooks.biasResponses = input.responses
      handle.setNow(input.now)
    },
    { responses, now }
  )
}
const tick = (app: ElectronApplication): Promise<void> => app.evaluate(() => (globalThis as unknown as { __tnTest: Handle }).__tnTest.newsTick())
const sent = (app: ElectronApplication): Promise<Record<string, Record<string, string>>> => app.evaluate(() => (globalThis as unknown as { __tnTest: Handle }).__tnTest.testHooks.biasSent)
async function openNews(page: Page): Promise<void> {
  await page.getByTestId('tab-news').click()
  await expect(page.getByTestId('bias')).toHaveAttribute('data-ready', 'true')
}
const wire = (at: number, lines: Array<[secondsAfter: number, title: string]>): Record<string, Answer> => ({
  'financialjuice.com/feed': {
    status: 200,
    body: `<?xml version="1.0"?><rss version="2.0"><channel><title>Made-up wire</title>${lines
      .map(([after, title]) => `<item><title>FinancialJuice: ${title}</title><link>https://www.financialjuice.com/News/${encodeURIComponent(title)}</link><pubDate>${new Date(at + after * 1000).toUTCString()}</pubDate><description></description></item>`)
      .join('')}</channel></rss>`
  }
})

test('beside a chart: the next release, the rest of the day and the nearest levels are over the news, and a press goes to the full card', async () => {
  const { app, page } = await launch({ size: { width: 680, height: 900 } })
  const errors = await collectConsoleErrors(page)
  await setSources(app, { ...standIns(), ...frontPageStandIn() }, NOW)
  await openNews(page)
  const glance = page.getByTestId('news-glance')
  for (const width of [680, 420]) {
    await setWindowSize(app, page, width, 900)
    await expect(glance.getByTestId('bias-next')).toContainText('Federal Funds Rate')
    // What moves the index and is still to come today: not the one already named, nothing low, nothing from abroad.
    await expect(glance.locator('.near-release')).toHaveText(['12:01 PM10-y Bond Auction', '1:30 PMFOMC Press Conference'])
    // Everything over the price has been taken this morning: only the one under it is left.
    await expect(glance.getByTestId('glance-levels')).toContainText(/6,994\.25\s*London Low\s*−14\.75/)
    await expect(glance.getByTestId('glance-levels')).toContainText('MES 7,009.00, 9:41 AM')
    // All of it is on the first screen, over the stories.
    const box = (await glance.boundingBox())!
    expect(box.y + box.height).toBeLessThan(360)
    expect(box.y + box.height).toBeLessThanOrEqual((await page.getByTestId('stories').boundingBox())!.y)
    expect(await noSidewaysScroll(page)).toEqual([])
  }
  await expect(page.getByTestId('bias-today')).not.toBeInViewport()
  await glance.getByTestId('glance-releases').click()
  await expect(page.getByTestId('bias-today')).toBeInViewport()
  // With the cards beside the news there is nothing to repeat over it.
  await setWindowSize(app, page, 1100, 900)
  await expect(page.getByTestId('bias-next')).toBeVisible()
  await expect(glance.getByTestId('glance-releases')).toBeHidden()
  await expect(glance.getByTestId('glance-levels')).toBeHidden()
  expect(errors).toEqual([])
})

test('Christmas: the early stop is on the clock the day before, and on the day no side is called and every old time has its day', async () => {
  const { app, page } = await launch({ size: { width: 1040, height: 1000 } })
  const errors = await collectConsoleErrors(page)
  await setSources(app, standIns(), Date.UTC(2026, 11, 24, 17, 0))
  await openNews(page)
  await expect(page.getByTestId('bias-holiday')).toContainText('12:15 PM')
  await setSources(app, standIns(), Date.UTC(2026, 11, 25, 16, 0))
  await page.reload()
  await openNews(page)
  await expect(page.getByTestId('bias-clock')).toContainText(/closed/i)
  await expect(page.getByTestId('lean-side')).toHaveText('No lean: the market is closed')
  await expect(page.getByTestId('bias-lean').locator('.lean-meter')).toHaveCount(0)
  await expect(page.getByTestId('lean-cautions')).toContainText('This is where it stood at the close.')
  // The made-up prices are from the ninth: a clock time alone would be taken for today's.
  await expect(page.getByTestId('bias-levels').getByTestId('level-last')).toContainText('Dec 9, 9:41 AM')
  await expect(page.getByTestId('bias-levels').getByTestId('level-pdh')).toContainText('Taken Dec 9, 8:45 AM')
  await expect(page.getByTestId('tile-oil')).toContainText('Price from Dec 9, 9:41 AM')
  // With the day in front of the time, nothing runs out of the levels' card, and no price and no name out of its tile.
  const card = (await page.getByTestId('bias-levels').boundingBox())!
  const table = (await page.getByTestId('bias-levels').locator('.level-ladder').boundingBox())!
  expect(table.x + table.width).toBeLessThanOrEqual(card.x + card.width)
  expect(
    await page.getByTestId('bias-tiles').evaluate((tiles) => Array.from(tiles.querySelectorAll<HTMLElement>('.news-tile > span')).filter((part) => part.scrollWidth > part.clientWidth + 1 && getComputedStyle(part).display !== 'inline').map((part) => part.textContent))
  ).toEqual([])
  expect(await noSidewaysScroll(page)).toEqual([])
  expect(errors).toEqual([])
})

test('a Monday with last week’s calendar still held does not say that nothing is on it', async () => {
  const { app, page } = await launch({ size: { width: 680, height: 900 } })
  const errors = await collectConsoleErrors(page)
  // Monday the 14th, 6:45 AM: the file is still the week of the ninth.
  await setSources(app, standIns(), Date.UTC(2026, 11, 14, 12, 45))
  await openNews(page)
  await expect(page.getByTestId('bias-today')).toContainText("Today's calendar has not come in yet.")
  await expect(page.getByTestId('bias-today')).not.toContainText('Nothing on the calendar')
  await expect(page.getByTestId('glance-releases')).toHaveText("Today's calendar has not come in yet.")
  // Once it is there, the day is read from it.
  const monday = [{ title: 'Made-up Index', country: 'USD', date: '2026-12-14T10:00:00-05:00', impact: 'High', forecast: '1.0', previous: '0.9' }]
  await setSources(app, { ...standIns(), ff_calendar_thisweek: { status: 200, body: JSON.stringify(monday) } }, Date.UTC(2026, 11, 14, 12, 52))
  await tick(app)
  await tabNotes(page).click()
  await openNews(page)
  await expect(page.getByTestId('bias-next')).toContainText('Made-up Index')
  await expect(page.getByTestId('bias-today')).not.toContainText('has not come in yet')
  expect(errors).toEqual([])
})

test('no connection is said at the top with the time it went, and one source that stops is said where it matters', async () => {
  const { app, page } = await launch({ size: { width: 1040, height: 1000 } })
  const errors = await collectConsoleErrors(page)
  await setSources(app, { ...standIns(), ...wire(NOW, [[-120, 'A made-up line about factory orders']]) }, NOW)
  await tick(app)
  await openNews(page)
  await expect(page.getByTestId('news-updated')).toHaveText('Updated 9:42 AM')
  await tabNotes(page).click()
  // The connection goes, and the timer comes round for two hours.
  for (const minutes of [6, 7, 12, 60, 120]) {
    await setSources(app, {}, NOW + minutes * MINUTE)
    await tick(app)
  }
  await openNews(page)
  await expect(page.getByTestId('news-updated')).toHaveText('No connection since 9:42 AM')
  await expect(page.getByTestId('news-updated')).toHaveClass(/is-out/)
  // What was there is still there, and is said to be old.
  await expect(page.getByTestId('bias-levels').getByTestId('level-last')).toContainText('9:41 AM')
  await expect(page.getByTestId('lean-side')).toHaveText(/^No lean: prices are 2h \d+m old$/)
  // Back again, but without the prices and the fast wire: the header is itself, and those two are named.
  const back = standIns()
  for (const key of Object.keys(back)) if (key.startsWith('chart/')) back[key] = { status: 500, body: '' }
  await tabNotes(page).click()
  for (const minutes of [121, 122, 124, 128, 134, 141]) {
    await setSources(app, back, NOW + minutes * MINUTE)
    await tick(app)
  }
  await openNews(page)
  await expect(page.getByTestId('news-updated')).toHaveText(/^Updated 1[12]:\d\d [AP]M$/)
  await expect(page.getByTestId('stories').getByTestId('news-late')).toHaveText('FinancialJuice has not answered since 9:42 AM: headlines may be late.')
  await expect(page.getByTestId('bias-levels').getByTestId('news-late')).toHaveText('No new prices since 9:42 AM.')
  await expect(page.getByTestId('bias-tiles').getByTestId('news-late')).toHaveText('No new prices since 9:42 AM.')
  expect(errors).toEqual([])
})

test('a number stays beside its release after the first three quarters of an hour; a press conference waits for no result', async () => {
  const { app, page } = await launch({ size: { width: 1040, height: 1000 } })
  const errors = await collectConsoleErrors(page)
  const cpi = Date.UTC(2026, 11, 10, 13, 30)
  const rows = [{ title: 'Core CPI m/m', country: 'USD', date: '2026-12-10T08:30:00-05:00', impact: 'High', forecast: '0.3%', previous: '0.3%' }, ...CALENDAR_ROWS]
  const calendar = { ff_calendar_thisweek: { status: 200, body: JSON.stringify(rows) } }
  await setSources(app, { ...standIns(), ...calendar, ...wire(cpi, [[4, 'US Core CPI MoM Actual 0.4% (Forecast 0.3%, Previous 0.3%)'], [3, 'US CPI MoM Actual 0.5% (Forecast 0.3%, Previous 0.2% ,Revision 0.1%)']]) }, cpi + MINUTE)
  await tick(app)
  await setSources(app, { ...standIns(), ...calendar, ...wire(cpi, [[5400, 'A made-up line about something else']]) }, cpi + 95 * MINUTE)
  await openNews(page)
  await expect(page.getByTestId('news-out')).toHaveCount(0)
  const event = (title: string) => page.getByTestId('bias-event').filter({ hasText: title })
  await expect(event('Core CPI m/m').locator('.event-when')).toHaveText('0.4%')
  await expect(event('CPI m/m').filter({ hasNotText: 'Core' }).locator('.event-when')).toHaveText('0.5%')
  await expect(event('CPI m/m').filter({ hasNotText: 'Core' }).locator('.event-figures')).toHaveText('Forecast 0.3% · Previous 0.2% (rev. 0.1%)')

  // The afternoon before: fifty minutes after the decision the chair is speaking.
  const at = DECISION_AT + 50 * MINUTE
  await setSources(app, { ...standIns(), ...decisionStandIns(), ...wireStandIn(), ...wire(DECISION_AT, [[2700, 'Fed Chair: we can wait to see how the made-up economy does']]) }, at)
  await tick(app)
  await page.reload()
  await openNews(page)
  const out = page.getByTestId('news-out')
  await expect(out).toContainText('Speaking since 1:30 PM')
  await expect(out).toContainText('FOMC Press Conference')
  await expect(out).not.toContainText('The result shows here')
  await expect(out.locator('.news-out-title')).toHaveText('Fed Chair: we can wait to see how the made-up economy does')
  expect(errors).toEqual([])
})

test('a note in the middle of a story: back on News it is still open, and so is everything else he had set', async () => {
  const { app, page } = await launch({ size: { width: 700, height: 900 } })
  const errors = await collectConsoleErrors(page)
  await setSources(app, { ...standIns(), ...frontPageStandIn(), ...techStandIn() }, NOW)
  await openNews(page)
  const story = page.getByTestId('bias-headlines').getByTestId('bias-headline').filter({ hasText: 'Fed seen holding rates steady' })
  await story.locator('.story-head').click()
  await expect(story).toHaveAttribute('data-open', 'true')
  const fold = page.getByTestId('news-earlier').first()
  await fold.locator('.stream-group-head').click()
  await expect(fold).toHaveAttribute('data-open', 'true')
  await page.getByTestId('news-big').click()
  await page.keyboard.press('Control+1')
  await expect(page.getByTestId('bias')).toHaveCount(0)
  await openNews(page)
  await expect(page.getByTestId('news-big')).toHaveAttribute('aria-pressed', 'true')
  await expect(story).toHaveAttribute('data-open', 'true')
  // So few are big that none is folded away: with all of them back, his fold is still open.
  await page.getByTestId('news-big').click()
  await expect(fold).toHaveAttribute('data-open', 'true')
  await page.getByTestId('news-find').fill('folding')
  await expect(page.getByTestId('bias-headlines').getByTestId('bias-headline')).toHaveCount(1)
  await page.keyboard.press('Control+1')
  await expect(page.getByTestId('bias')).toHaveCount(0)
  await openNews(page)
  await expect(page.getByTestId('news-find')).toHaveValue('folding')
  await expect(page.getByTestId('bias-headlines').getByTestId('bias-headline')).toHaveCount(1)
  expect(errors).toEqual([])
})

test('a story he has open stays open, where it is, while the page brings itself up to date and a bigger paper picks it up', async () => {
  test.setTimeout(90_000)
  const { app, page } = await launch({ size: { width: 700, height: 900 } })
  const errors = await collectConsoleErrors(page)
  const title = 'Made-up Bank halts all dollar trading after system outage'
  // The front pages answer from the start, without the story: one that gives nothing to read is left alone for longer, and how much longer would depend on when it was asked.
  const fronts = (title: string, outlet: string, at: number): Record<string, Answer> => {
    const body = `<?xml version="1.0"?><rss version="2.0"><channel><title>Made-up front page</title><item><title>${title} - ${outlet}</title><link>https://news.google.com/rss/articles/made-up-${at}</link><pubDate>${new Date(at).toUTCString()}</pubDate><description></description><source url="https://www.example.com">${outlet}</source></item></channel></rss>`
    return Object.fromEntries(FEEDS.filter((feed) => feed.kind === 'outlets').map((feed) => [feed.url, { status: 200, body }]))
  }
  const answers = { ...standIns(), ...techStandIn(), ...wire(NOW, [[-120, title]]), ...fronts('A made-up garden fair opens', 'Made-up Gazette', NOW - 30 * MINUTE) }
  await setSources(app, answers, NOW)
  await openNews(page)
  const story = page.getByTestId('bias-headlines').getByTestId('bias-headline').filter({ hasText: 'Made-up Bank halts' })
  await story.locator('.story-head').click()
  await expect(story).toHaveAttribute('data-open', 'true')
  await expect(story.locator('.story-time')).toHaveText('9:40 AM')
  // Four minutes on the wire has more lines and a front page carries the story in a few other words; the page asks by itself.
  const lines: Array<[number, string]> = [[230, 'A made-up line about harbour fees'], [200, 'A second made-up line about wheat'], [-120, title]]
  await setSources(app, { ...answers, ...wire(NOW, lines), ...fronts('Made-up Bank halts dollar trading after system outage, Fed says', 'Reuters', NOW + 3 * MINUTE) }, NOW + 4 * MINUTE)
  await expect(story).toContainText('Reuters', { timeout: 45_000 })
  await expect(page.getByTestId('bias-headlines')).toContainText('A second made-up line about wheat')
  await expect(story).toHaveCount(1)
  await expect(story).toHaveAttribute('data-open', 'true')
  await expect(story.locator('.story-time')).toHaveText('9:40 AM')
  expect(errors).toEqual([])
})

test('a time that is no time in the kept copy: News is drawn from the rest of it, and Notes is one key away', async () => {
  const dataDir = freshDataDir()
  mkdirSync(join(dataDir, 'library'), { recursive: true })
  const event = { id: 'a', title: 'Made-up release', country: 'USD', at: NOW + 60 * MINUTE, impact: 'high', forecast: '', previous: '', key: false }
  const story = { title: 'Oil jumps on a made-up supply cut', link: 'https://example.com/a', at: NOW - 5 * MINUTE, summary: '', category: '' }
  writeFileSync(
    join(dataDir, 'library', 'bias-cache.json'),
    JSON.stringify({ v: 2, calendar: { at: 9e18, value: [event] }, feeds: { financialjuice: { at: NOW - 5 * MINUTE, value: [story] }, investinglive: { at: NOW, value: [{ ...story, at: 9e18 }] } }, tiles: { oil: { at: NOW, value: [{ t: 9e18, o: 1, h: 1, l: 1, c: 1 }] } } })
  )
  const { app, page } = await launch({ dataDir, size: { width: 960, height: 900 } })
  const errors = await collectConsoleErrors(page)
  await setSources(app, {}, NOW)
  await openNews(page)
  await expect(page.getByTestId('top-story')).toHaveCount(1)
  await expect(page.getByTestId('bias-today')).toContainText('The calendar has not loaded yet.')
  await page.keyboard.press('Control+1')
  await expect(page.getByTestId('bias')).toHaveCount(0)
  await expect(page.locator('.app')).toBeVisible()
  expect(errors).toEqual([])
})

test('a request says nothing about the app or about him, and what is held is not sent for again', async () => {
  const { app, page } = await launch({ size: { width: 1040, height: 1000 } })
  const errors = await collectConsoleErrors(page)
  const feed = FEEDS.find((item) => !item.optional)!
  const answers = { ...standIns(), ...wire(NOW, [[-300, 'A made-up line about factory orders']]) }
  answers['financialjuice.com/feed'] = { ...answers['financialjuice.com/feed']!, etag: '"made-up-1"' }
  await setSources(app, answers, NOW)
  await openNews(page)
  const first = await sent(app)
  expect(Object.keys(first).length).toBeGreaterThanOrEqual(FEEDS.length)
  for (const [url, headers] of Object.entries(first)) {
    const said = JSON.stringify(headers)
    expect(said, url).not.toMatch(/trading|notes|electron/i)
    expect(headers, url).not.toHaveProperty('cookie')
    expect(headers, url).not.toHaveProperty('referer')
    expect(headers, url).not.toHaveProperty('if-none-match')
  }
  expect(first[new URL(CALENDAR_URL).href]).toBeDefined()
  // The name every one of them goes out under is an ordinary browser's.
  const name = await app.evaluate(({ session }) => session.fromPartition('bias-sources').getUserAgent())
  expect(name).toMatch(/^Mozilla\/5\.0 \([^()]+\) AppleWebKit\/[\d.]+ \(KHTML, like Gecko\) Chrome\/\d+\.0\.0\.0 Safari\/[\d.]+$/)
  // A minute later the wire is told which copy is held, answers "still the same", and the page keeps it.
  await tabNotes(page).click()
  await setSources(app, answers, NOW + 70_000)
  await openNews(page)
  expect((await sent(app))[new URL(feed.url).href]).toHaveProperty('if-none-match', '"made-up-1"')
  await expect(page.getByTestId('bias-headlines')).toContainText('A made-up line about factory orders')
  await expect(page.getByTestId('news-updated')).toHaveText('Updated 9:43 AM')
  expect(errors).toEqual([])
})
