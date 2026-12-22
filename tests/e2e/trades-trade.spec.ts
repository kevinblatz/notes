/**
 * The trade page and the picture viewer (DAY.md 5.4) on a made-up day: the numbers against what
 * is STORED and the pure modules run here on it; ‹ › through the day; the star; the name; chips
 * ticked and unticked, and a confluence added to his list; his words edited and read again; a
 * marked word's popover against the pure figures, and "Show them"; going through the day by the
 * keyboard alone; pictures onto the stage (paste, file, the day's chart standing in); the
 * viewer's zoom and pan (wheel at the pointer, drag within bounds, double click, the buttons and
 * keys, 1:1, Full window); the Notes zoom; wide and narrow windows, the three themes, and
 * nothing left running.
 *
 * Every entry and picture is made up (trades-seed.ts and below).
 */
import type { ElectronApplication, Locator, Page } from '@playwright/test'
import { entryNet, outcomeOf, pointsOf, realizedR } from '@shared/trades/math'
import { compareWhen, filterEntries, queryContext } from '@shared/trades/query'
import type { Entry, EntryData, JournalConfig, Shot } from '@shared/trades/types'
import { markStats, placeLine, placeOf } from '../../src/renderer/src/trades/entry/tradeview'
import { accountsLine } from '../../src/renderer/src/trades/facts/model'
import { clock, count, heldFor, price, pts, r as rText, shortTally } from '../../src/renderer/src/trades/format'
import { expect, test } from './fixtures'
import { clickEmptySpace, copyImageToClipboard, focusView, makePaintedPng, makePng, notes, setAutocorrect } from './helpers'
import { launch, removeDataDir, setWindowSize, type Launched } from './launch'
import { blankEntry, dayRecord, FRIDAY, FRIDAY_MORNING, fromFile, legOf, logRows, noSidewaysScroll, openTrades, seedJournal, storedConfig, storedLog, drawnMoney, type JournalHandle } from './trades-helpers'
import { sampleConfig, sampleEntries } from './trades-seed'

const SIZE = { width: 1200, height: 900 }
const live: Launched[] = []
const dirs = new Set<string>()

test.afterEach(async () => {
  for (const ctx of live.splice(0)) await ctx.quit()
  for (const dir of dirs) removeDataDir(dir)
  dirs.clear()
})

const setNow = (app: ElectronApplication, ms: number): Promise<void> => app.evaluate((_electron, at) => (globalThis as unknown as { __tnTest: JournalHandle & { setNow: (ms: number) => void } }).__tnTest.setNow(at), ms)

/** A picture in four flat quarters, 1920 by 1080: where a point of it is on screen can be told exactly. */
const QUARTERS = makePaintedPng(1920, 1080, (x, y) => (y < 540 ? (x < 960 ? [38, 70, 120] : [38, 120, 110]) : x < 960 ? [120, 60, 60] : [110, 100, 40]))
/** Larger than a preview: the app keeps a smaller copy of it beside the full file. */
const LARGE = makePng(2400, 1350, [60, 110, 220])

async function seedPictures(app: ElectronApplication, pngs: Buffer[]): Promise<string[]> {
  return app.evaluate(
    (_electron, list) => {
      const { library } = (globalThis as unknown as { __tnTest: { library: { importImage: (input: unknown) => { id: string } } } }).__tnTest
      return list.map((item, index) => library.importImage({ bytes: new Uint8Array(Buffer.from(item.b64, 'base64')), name: `chart-${index}.png`, width: item.width, height: item.height, preview: null }).id)
    },
    pngs.map((png) => ({ b64: png.toString('base64'), width: png.readUInt32BE(16), height: png.readUInt32BE(20) }))
  )
}

const WORDS = 'second trade i sold 3 at 6214.25 off the 5m fvg after the sweep of the overnight high. felt calm and let it run because the first one ran without me.'
const FOUR = ['acct-apex-e1', 'acct-apex-e2', 'acct-apex-pa', 'acct-ts-50k']

interface Day extends Launched {
  /** Friday's four made-up trades, in time order, each brought by his copier's file: a win with pictures and words, a loss, a win and a flat one without words. */
  main: string
  loss: string
  third: string
  flat: string
  /** A sample trade of another day with no pictures. */
  bare: string
  /** Thursday: two trades made from words alone, no file behind them (said only), one with no market, one whose market is only assumed. */
  fromWords: string
  assumed: string
}

/** The sample journal and one made-up Friday on four accounts, the Trades tab open on the list. */
async function withDay(options: { size?: { width: number; height: number }; dayChart?: boolean; trackRules?: boolean } = {}): Promise<Day> {
  const ctx = await launch({ size: options.size ?? SIZE })
  live.push(ctx)
  dirs.add(ctx.dataDir)
  // His words are typed in lower case (short nq, the fvg) and checked as stored, so fixing
  // spelling as it is typed is off here; autocorrect.spec.ts tests it, in the trade box too.
  await setAutocorrect(ctx.page, false)
  await setNow(ctx.app, FRIDAY_MORNING)
  const pictures = await seedPictures(ctx.app, [QUARTERS, makePng(640, 400, [60, 90, 140]), makePng(640, 400, [140, 90, 60])])
  const shot = (index: number, role: Shot['role'], caption = ''): Shot => ({ id: `shot-${index}`, attachmentId: pictures[index]!, role, caption, width: index === 0 ? 1920 : 640, height: index === 0 ? 1080 : 400 })
  const on = (cents: number, accounts = FOUR): EntryData['legs'] => accounts.map((id) => legOf(id, cents))
  const friday: Partial<EntryData> = { day: FRIDAY, loggedAt: FRIDAY_MORNING, instrument: 'MES', contracts: 3 }
  const extra: EntryData[] = [
    fromFile(blankEntry({ ...friday, entryMin: 9 * 60 + 38, exitMin: 9 * 60 + 49, direction: 'short', entryPrice: 621425, exitPrice: 620650, stopPrice: 621825, targetPrice: 620600, setup: 'silver-bullet', confluences: [{ id: 'fvg', tf: '5m' }, { id: 'sweep', tf: null }], legs: on(11625), rawText: WORDS, shots: [shot(0, 'entry', 'the entry'), shot(1, 'exit'), shot(2, 'after', 'ran to the lows')] })),
    fromFile(blankEntry({ ...friday, entryMin: 10 * 60 + 2, exitMin: 10 * 60 + 5, direction: 'long', entryPrice: 620700, exitPrice: 620450, stopDistance: 400, origins: { stopDistance: { from: 'default' } }, legs: on(-3750) })),
    fromFile(blankEntry({ ...friday, entryMin: 10 * 60 + 20, exitMin: 10 * 60 + 31, direction: 'short', entryPrice: 620900, exitPrice: 620400, legs: on(7500, FOUR.slice(0, 2)) })),
    fromFile(blankEntry({ ...friday, entryMin: 10 * 60 + 50, exitMin: 10 * 60 + 52, direction: 'short', entryPrice: 620300, exitPrice: 620300, legs: on(0, FOUR.slice(0, 1)) })),
    blankEntry({ day: '2026-11-26', loggedAt: FRIDAY_MORNING - 86_400_000, direction: 'short', entryPrice: 620300, exitPrice: 619800, rawText: 'sold at 6203 and covered at 6198' }),
    blankEntry({ day: '2026-11-26', loggedAt: FRIDAY_MORNING - 86_000_000, direction: 'long', entryPrice: 619900, exitPrice: 620200, instrument: 'MES', origins: { instrument: { from: 'default' } }, rawText: 'bought 6199 out at 6202' }),
    ...(options.dayChart ? [dayRecord(FRIDAY, { shots: [{ id: 'day-chart', attachmentId: pictures[0]!, role: 'chart', caption: '', width: 1920, height: 1080 }] })] : [])
  ]
  const config = await storedConfig(ctx.app)
  const sample = sampleEntries()
  const ids = await seedJournal(ctx.app, [...sample, ...extra], { ...sampleConfig(), profile: { ...config.profile, name: 'Sam', ...(options.trackRules ? { trackRules: true } : {}) } })
  await openTrades(ctx.page)
  await expect(logRows(ctx.page).first()).toBeVisible()
  const [main, loss, third, flat, fromWords, assumed] = ids.slice(sample.length)
  const bare = ids[sample.findIndex((data) => data.day === '2026-11-25')]!
  return { ...ctx, main: main!, loss: loss!, third: third!, flat: flat!, bare, fromWords: fromWords!, assumed: assumed! }
}

const entryPage = (page: Page): Locator => page.getByTestId('entry-page')
const shownId = (page: Page): Promise<string | null> => page.locator('.trades-page .entry').getAttribute('data-entry')
const storedEntry = async (app: ElectronApplication, id: string): Promise<Entry> => (await storedLog(app)).find((entry) => entry.id === id)!
const scrollTo = (page: Page, top: number): Promise<void> => page.locator('.trades-page .page-scroll').evaluate((element, y) => element.scrollTo(0, y), top)

async function openById(page: Page, id: string): Promise<void> {
  await page.locator(`[data-testid="log-row"][data-id="${id}"]`).click()
  await expect(entryPage(page)).toBeVisible()
  await expect.poll(() => shownId(page)).toBe(id)
}

/** Friday's trades in time order, as the page counts them. */
async function fridayOrder(app: ElectronApplication): Promise<string[]> {
  const config = await storedConfig(app)
  return (await storedLog(app))
    .filter((entry) => entry.data.day === FRIDAY)
    .sort((a, b) => compareWhen(a, b, config.profile.timeZone))
    .map((entry) => entry.id)
}

const stage = (page: Page): Locator => page.getByTestId('entry-stage')
const frame = (page: Page): Locator => stage(page).getByTestId('stage-frame')
const layer = (page: Page): Locator => stage(page).getByTestId('stage-layer')

interface Box {
  x: number
  y: number
  width: number
  height: number
}
/** Where the picture is, once any eased move has ended. */
async function geometry(page: Page, within: Locator = stage(page)): Promise<{ frame: Box; layer: Box; scale: number }> {
  await expect(within.getByTestId('stage-layer')).not.toHaveClass(/is-easing/)
  // A page that has just opened settles from a hair smaller: measured once that is over.
  await page.waitForFunction(() => document.getAnimations().every((animation) => animation.playState !== 'running'))
  return within.evaluate((root) => {
    const box = (element: Element): Box => {
      const rect = element.getBoundingClientRect()
      return { x: rect.x, y: rect.y, width: rect.width, height: rect.height }
    }
    const frameElement = root.querySelector('[data-testid="stage-frame"]')!
    const layerElement = root.querySelector<HTMLElement>('[data-testid="stage-layer"]')!
    return { frame: box(frameElement), layer: box(layerElement), scale: Number(layerElement.dataset.scale) }
  })
}
const scaleOf = (page: Page, within: Locator = stage(page)): Promise<number> => within.getByTestId('stage-layer').evaluate((element) => Number((element as HTMLElement).dataset.scale ?? 0))
/** The point of the picture (in its own pixels) under a point of the screen. */
const pictureAt = (at: { layer: Box; scale: number }, x: number, y: number): { x: number; y: number } => ({ x: (x - at.layer.x) / at.scale, y: (y - at.layer.y) / at.scale })

/** Timers, frame requests and animations started or running while the page sits still. */
async function activity(page: Page, ms = 1500): Promise<{ setInterval: number; setTimeout: number; requestAnimationFrame: number; running: number }> {
  await page.evaluate(() => {
    const scope = window as unknown as Record<string, unknown>
    const counts: Record<string, number> = { setInterval: 0, setTimeout: 0, requestAnimationFrame: 0 }
    const originals: Record<string, unknown> = {}
    for (const name of Object.keys(counts)) {
      const original = scope[name] as (...args: unknown[]) => unknown
      originals[name] = original
      scope[name] = (...args: unknown[]) => {
        counts[name]! += 1
        return original.apply(window, args)
      }
    }
    scope.__tradeIdle = { counts, restore: () => Object.assign(scope, originals) }
  })
  await page.waitForTimeout(ms)
  return page.evaluate(() => {
    const idle = (window as unknown as { __tradeIdle: { counts: Record<string, number>; restore: () => void } }).__tradeIdle
    idle.restore()
    return {
      setInterval: idle.counts.setInterval ?? 0,
      setTimeout: idle.counts.setTimeout ?? 0,
      requestAnimationFrame: idle.counts.requestAnimationFrame ?? 0,
      running: document.getAnimations().filter((animation) => animation.playState === 'running').length
    }
  })
}

// ---------------------------------------------------------------- the numbers and the bar

test('the page of a trade: every number equals the stored entry and the worked-out money; a number is changed in place as one undo step', async () => {
  const { app, page, main, loss } = await withDay()
  const config = await storedConfig(app)
  await openById(page, main)
  const data = (await storedEntry(app, main)).data
  const net = entryNet(data, { config })
  expect(net.cents).toBe(46500)

  // The money, the mark, points and R.
  await expect(page.getByTestId('entry-net')).toHaveText(drawnMoney(net.cents))
  await expect(page.getByTestId('entry-net')).toHaveAttribute('data-tone', 'gain')
  await expect(page.getByTestId('entry-mark')).toHaveAttribute('aria-label', 'Win')
  expect(outcomeOf(data, { config })).toBe('win')
  await expect(page.getByTestId('entry-points')).toHaveText(pts(pointsOf(data)!))
  await expect(page.getByTestId('entry-r')).toHaveText(rText(realizedR(data, { config })!))
  // Side, size, market; In and Out with their times and the time held; stop and target.
  await expect(page.getByTestId('trade-direction')).toHaveAttribute('aria-label', 'Side: Short')
  await expect(page.getByTestId('trade-contracts')).toHaveText('3')
  await expect(page.getByTestId('trade-instrument')).toHaveText('MES')
  await expect(page.getByTestId('trade-entryPrice')).toHaveText(price(data.entryPrice!))
  await expect(page.getByTestId('trade-entryMin')).toHaveText(clock(data.entryMin!))
  await expect(page.getByTestId('trade-exitPrice')).toHaveText(price(data.exitPrice!))
  await expect(page.getByTestId('trade-exitMin')).toHaveText(clock(data.exitMin!))
  await expect(page.getByTestId('trade-out-note')).toHaveText(heldFor((data.exitMin! - data.entryMin!) * 60_000)!)
  await expect(page.getByTestId('trade-stopPrice')).toHaveText(price(data.stopPrice!))
  await expect(page.getByTestId('trade-targetPrice')).toHaveText(price(data.targetPrice!))
  // Where its time falls, and the accounts.
  await expect(page.getByTestId('fact-row-worked')).toHaveText(placeLine(placeOf(data, config)))
  expect(placeLine(placeOf(data, config))).toContain('NY AM')
  await expect(page.getByTestId('trade-accounts')).toHaveText(accountsLine(data, config, 'money'))
  // Its place in its day.
  const order = await fridayOrder(app)
  await expect(page.getByTestId('trade-position')).toHaveText(`Trade ${order.indexOf(main) + 1} of ${order.length}`)
  expect(order.length).toBe(6)
  // No offers, no "Add a detail", no plan while he does not track rules.
  await expect(page.getByTestId('offer')).toHaveCount(0)
  await expect(page.getByTestId('fact-add')).toHaveCount(0)
  await expect(page.getByTestId('fact-add-line')).toHaveCount(0)
  await expect(page.getByTestId('fact-plan-toggle')).toHaveCount(0)
  await expect(page.getByTestId('trade-size-question')).toHaveCount(0)

  // A number is changed in place: the target, typed; stored; one Ctrl+Z takes it back.
  await page.getByTestId('trade-targetPrice').click()
  const field = page.getByTestId('fact-field')
  await expect(field).toBeFocused()
  await field.fill('6203.5')
  await page.keyboard.press('Enter')
  await expect.poll(async () => (await storedEntry(app, main)).data.targetPrice).toBe(620350)
  await expect(page.getByTestId('trade-targetPrice')).toHaveText('6203.50')
  await expect(page.getByTestId('fact-field')).toHaveCount(0)
  await expect(page.getByTestId('trade-targetPrice')).toBeFocused()
  await page.keyboard.press('Control+z')
  await expect.poll(async () => (await storedEntry(app, main)).data.targetPrice).toBe(620600)
  await expect(page.getByTestId('trade-targetPrice')).toHaveText('6206.00')

  // The money opens to each account; a net typed on one account changes the total, stored.
  await page.getByTestId('fact-legs-toggle').click()
  await expect(page.getByTestId('legs-editor')).toBeVisible()
  const leg = page.locator('[data-testid="leg-row"][data-account="acct-ts-50k"]')
  await leg.getByTestId('leg-net').fill('200')
  await leg.getByTestId('leg-net').press('Enter')
  await expect.poll(async () => entryNet((await storedEntry(app, main)).data, { config }).cents).toBe(54875)
  await expect(page.getByTestId('entry-net')).toHaveText(drawnMoney(54875))
  await page.getByTestId('fact-legs-toggle').click()
  await expect(page.getByTestId('legs-editor')).toHaveCount(0)

  // A loss: coloured as one, its usual stop dim, the target a quiet dash that can be set.
  await page.keyboard.press('Escape')
  await openById(page, loss)
  const lost = (await storedEntry(app, loss)).data
  await expect(page.getByTestId('entry-net')).toHaveText(drawnMoney(entryNet(lost, { config }).cents))
  await expect(page.getByTestId('entry-net')).toHaveAttribute('data-tone', 'loss')
  await expect(page.getByTestId('entry-mark')).toHaveAttribute('aria-label', 'Loss')
  await expect(page.getByTestId('trade-stopDistance')).toHaveText('4 pts')
  await expect(page.getByTestId('trade-stopDistance')).toHaveAttribute('data-dim', 'true')
  await expect(page.getByTestId('trade-targetPrice')).toHaveText('—')
  await expect(page.getByTestId('trade-targetPrice')).toHaveAttribute('aria-label', 'Target: not set')
  await expect(page.getByTestId('trade-out-note')).toHaveText('3 min')
})

test('‹ › and Alt+← Alt+→ walk the trades of its day, in time order, and stop at its ends', async () => {
  const { app, page, main } = await withDay()
  const order = await fridayOrder(app)
  expect(order[0]).toBe(main)
  await openById(page, main)
  await expect(page.getByTestId('trade-previous')).toBeDisabled()
  await page.getByTestId('trade-next').click()
  await expect.poll(() => shownId(page)).toBe(order[1])
  await expect(page.getByTestId('trade-position')).toHaveText('Trade 2 of 6')
  // The keyboard stays on the button, so Enter goes on.
  await expect(page.getByTestId('trade-next')).toBeFocused()
  await page.keyboard.press('Enter')
  await expect.poll(() => shownId(page)).toBe(order[2])
  await page.keyboard.press('Alt+ArrowRight')
  await expect.poll(() => shownId(page)).toBe(order[3])
  await page.keyboard.press('Alt+ArrowLeft')
  await expect.poll(() => shownId(page)).toBe(order[2])
  // Also while typing: the name box does not swallow it, and what was typed is kept.
  await page.getByTestId('trade-name').click()
  await page.keyboard.type('late one')
  await page.keyboard.press('Alt+ArrowRight')
  await expect.poll(() => shownId(page)).toBe(order[3])
  await expect.poll(async () => (await storedEntry(app, order[2]!)).data.label).toBe('late one')
  await page.keyboard.press('Alt+ArrowRight')
  await page.keyboard.press('Alt+ArrowRight')
  await expect.poll(() => shownId(page)).toBe(order[5])
  await expect(page.getByTestId('trade-next')).toBeDisabled()
  await page.keyboard.press('Alt+ArrowRight')
  expect(await shownId(page)).toBe(order[5])
  // One Esc is back to the list: stepping replaced the page, it did not stack six.
  await page.keyboard.press('Escape')
  await expect(entryPage(page)).toHaveCount(0)
})

test('the star, by click and by S; the name, stored, and one Ctrl+Z takes it back', async () => {
  const { app, page, main } = await withDay()
  await openById(page, main)
  const star = page.getByTestId('entry-star')
  await expect(star).toHaveAttribute('aria-pressed', 'false')
  await star.click()
  await expect(star).toHaveAttribute('aria-pressed', 'true')
  await expect.poll(async () => typeof (await storedEntry(app, main)).data.starredAt).toBe('number')
  // S anywhere on the page that is not a text box.
  await page.getByTestId('trade-numbers').click({ position: { x: 4, y: 4 } })
  await page.keyboard.press('s')
  await expect(star).toHaveAttribute('aria-pressed', 'false')
  await expect.poll(async () => (await storedEntry(app, main)).data.starredAt ?? null).toBeNull()
  await page.keyboard.press('s')
  await expect.poll(async () => typeof (await storedEntry(app, main)).data.starredAt).toBe('number')

  // The name: one line; an "s" typed in it is a letter, not the star.
  const name = page.getByTestId('trade-name')
  await expect(name).toHaveAttribute('placeholder', 'Name this trade')
  await name.click()
  await page.keyboard.type('  silver bullet off the overnight sweep  ')
  await page.keyboard.press('Enter')
  await expect.poll(async () => (await storedEntry(app, main)).data.label).toBe('silver bullet off the overnight sweep')
  await expect(name).toHaveValue('silver bullet off the overnight sweep')
  await expect(star).toHaveAttribute('aria-pressed', 'true')
  // Changed again, then left: still one step.
  await name.fill('SB off the sweep')
  await page.keyboard.press('Tab')
  await expect.poll(async () => (await storedEntry(app, main)).data.label).toBe('SB off the sweep')
  await page.getByTestId('trade-numbers').click({ position: { x: 4, y: 4 } })
  await page.keyboard.press('Control+z')
  await expect.poll(async () => (await storedEntry(app, main)).data.label ?? '').toBe('')
  await expect(name).toHaveValue('')
  // The star was its own step and is still there.
  expect(typeof (await storedEntry(app, main)).data.starredAt).toBe('number')
})

test('a run opens in the same page without In and Out; the plan shows only when he tracks rules; one quiet question for a trade from words that names no contract', async () => {
  const { app, page, bare, fromWords, assumed } = await withDay({ trackRules: true })
  const config = await storedConfig(app)
  const entries = await storedLog(app)

  // A run: its window and counts, its money; no In, Out, stop or target.
  const run = entries.find((entry) => entry.data.kind === 'run' && entry.data.day === '2026-10-29')!
  await openById(page, run.id)
  await expect(page.locator('.trades-page .entry')).toHaveAttribute('data-kind', 'run')
  await expect(page.getByTestId('trade-window')).toHaveText('9:30–10:15')
  await expect(page.getByTestId('trade-tradeCount')).toHaveText('4 trades')
  await expect(page.getByTestId('trade-winners')).toHaveText('3 winners')
  await expect(page.getByTestId('trade-losers')).toHaveText('1 loser')
  await expect(page.getByTestId('entry-net')).toHaveText(drawnMoney(entryNet(run.data, { config }).cents))
  for (const id of ['trade-entryPrice', 'trade-exitPrice', 'trade-stopPrice', 'trade-targetPrice', 'trade-direction', 'entry-points']) await expect(page.getByTestId(id)).toHaveCount(0)
  await expect(page.getByTestId('entry-words')).toHaveText(run.data.rawText)
  // A count is changed in place like any number.
  await page.getByTestId('trade-losers').click()
  await page.getByTestId('fact-field').fill('2')
  await page.keyboard.press('Enter')
  await expect.poll(async () => (await storedEntry(app, run.id)).data.losers).toBe(2)
  await page.keyboard.press('Control+z')
  await expect.poll(async () => (await storedEntry(app, run.id)).data.losers).toBe(1)
  await page.keyboard.press('Escape')

  // The plan: there because he tracks rules; each rule answered in place.
  await openById(page, bare)
  await expect(page.getByTestId('trade-plan')).toHaveText('Plan · 5 of 5 followed')
  await page.getByTestId('fact-plan-toggle').click()
  await expect(page.getByTestId('plan-rule')).toHaveCount(5)
  await page.getByTestId('plan-rule').first().getByRole('radio', { name: 'Not this time' }).click()
  await expect.poll(async () => (await storedEntry(app, bare)).data.rules[0]!.answer).toBe('broken')
  await expect(page.getByTestId('trade-plan')).toHaveText('Plan · 4 of 5 followed')
  await page.keyboard.press('Escape')

  // Made from words, no contract said: one quiet question, answered with one click (and one undo). Typed
  // ("sold at 6203 and covered at 6198") with no file behind it, it is said only: no money and no points.
  await openById(page, fromWords)
  const question = page.getByTestId('trade-size-question')
  await expect(question).toContainText('Which market?')
  await expect(question.getByRole('button')).toHaveText(['MES', 'ES', 'MNQ', 'NQ'])
  await expect(page.getByTestId('entry-said-only')).toHaveText('Said only · counts once your Tradesyncer import confirms the fill')
  await expect(page.getByTestId('entry-net')).toHaveCount(0)
  await expect(page.getByTestId('entry-points')).toHaveCount(0)
  // The points his words give (+5 pts) are kept on it for when a file confirms the fill.
  expect(pts(pointsOf((await storedEntry(app, fromWords)).data)!)).toBe('+5 pts')
  await question.getByRole('button', { name: 'MES', exact: true }).click()
  await expect.poll(async () => (await storedEntry(app, fromWords)).data.instrument).toBe('MES')
  await expect(question).toHaveCount(0)
  await expect(page.getByTestId('trade-instrument')).toHaveText('MES')
  await page.keyboard.press('Control+z')
  await expect.poll(async () => (await storedEntry(app, fromWords)).data.instrument).toBeNull()
  await expect(question).toBeVisible()
  // A market that was only assumed: micro or mini, the assumed one shown dim until he says.
  await page.keyboard.press('Alt+ArrowRight')
  await expect.poll(() => shownId(page)).toBe(assumed)
  await expect(question).toContainText('Micro or mini?')
  await expect(question.getByRole('button')).toHaveText(['MES', 'ES'])
  await expect(page.getByTestId('trade-instrument')).toHaveAttribute('data-dim', 'true')
  await question.getByRole('button', { name: 'ES', exact: true }).click()
  await expect.poll(async () => (await storedEntry(app, assumed)).data).toMatchObject({ instrument: 'ES' })
  expect((await storedEntry(app, assumed)).data.origins.instrument).toBeUndefined()
  await expect(question).toHaveCount(0)
  await expect(page.getByTestId('trade-instrument')).not.toHaveAttribute('data-dim', 'true')
})

// ---------------------------------------------------------------- chips

test('chips: ticked and unticked with one click and one undo each; a setup is one of; a list with nothing on the trade is its name and "+"; a new confluence joins his list', async () => {
  const { app, page, main } = await withDay()
  await openById(page, main)
  const row = (list: string): Locator => page.getByTestId(`trade-chips-${list}`)
  const chip = (list: string, id: string): Locator => row(list).locator(`[data-testid="tick"][data-id="${id}"]`)
  const confluences = async (): Promise<string[]> => (await storedEntry(app, main)).data.confluences.map((item) => `${item.id}@${item.tf ?? ''}`)

  // The ones on come first.
  expect(await row('confluences').getByTestId('tick').evaluateAll((chips) => chips.slice(0, 3).map((element) => `${element.getAttribute('data-id')}:${element.getAttribute('aria-pressed')}`))).toEqual(['fvg:true', 'sweep:true', expect.stringMatching(/:false$/)])
  await expect(chip('confluences', 'fvg')).toHaveText('FVG 5m')
  // While he ticks, no chip moves: the next click lands where he aimed.
  const order = (): Promise<string[]> => row('confluences').getByTestId('tick').evaluateAll((chips) => chips.map((element) => element.getAttribute('data-id') ?? ''))
  const opened = await order()

  await chip('confluences', 'mss').click()
  await expect.poll(confluences).toEqual(['fvg@5m', 'sweep@', 'mss@'])
  await expect(chip('confluences', 'mss')).toHaveAttribute('aria-pressed', 'true')
  expect(await order()).toEqual(opened)
  await chip('confluences', 'fvg').click()
  await expect.poll(confluences).toEqual(['sweep@', 'mss@'])
  await expect(chip('confluences', 'fvg')).toHaveAttribute('aria-pressed', 'false')
  expect(await order()).toEqual(opened)
  // Each was its own step.
  await page.keyboard.press('Control+z')
  await expect.poll(confluences).toEqual(['fvg@5m', 'sweep@', 'mss@'])
  await page.keyboard.press('Control+z')
  await expect.poll(confluences).toEqual(['fvg@5m', 'sweep@'])
  expect(await order()).toEqual(opened)
  // Opened again, the ones on come first.
  const last = opened[opened.length - 1]!
  await chip('confluences', last).click()
  await expect.poll(confluences).toEqual(['fvg@5m', 'sweep@', `${last}@`])
  expect(await order()).toEqual(opened)
  await page.keyboard.press('Alt+ArrowRight')
  await expect.poll(() => shownId(page)).not.toBe(main)
  await page.keyboard.press('Alt+ArrowLeft')
  await expect.poll(() => shownId(page)).toBe(main)
  expect((await order()).slice(0, 3)).toEqual(['fvg', 'sweep', last])
  await chip('confluences', last).click()
  await expect.poll(confluences).toEqual(['fvg@5m', 'sweep@'])

  // A setup is one of: the chip on the trade is in sight, the others wait behind "+", and picking one replaces it.
  const chips = (list: string): Promise<string[]> => row(list).getByTestId('tick').evaluateAll((all) => all.map((element) => `${element.getAttribute('data-id')}:${element.getAttribute('aria-pressed')}`))
  const pick = async (list: string, menu: string, name: string): Promise<void> => {
    await page.getByTestId(`trade-chips-add-${list}`).click()
    await page.getByRole('listbox', { name: menu }).getByRole('option').filter({ has: page.getByText(name, { exact: true }) }).click()
  }
  expect(await chips('setups')).toEqual(['silver-bullet:true'])
  await pick('setups', 'Setup', 'Unicorn')
  await expect.poll(async () => (await storedEntry(app, main)).data.setup).toBe('unicorn')
  // The one it was stays in sight, unticked: a slip is one click back.
  await expect.poll(() => chips('setups')).toEqual(['silver-bullet:false', 'unicorn:true'])
  await chip('setups', 'unicorn').click()
  await expect.poll(async () => (await storedEntry(app, main)).data.setup).toBeNull()
  await expect.poll(() => chips('setups')).toEqual(['silver-bullet:false', 'unicorn:false'])
  await page.keyboard.press('Control+z')
  await page.keyboard.press('Control+z')
  await expect.poll(async () => (await storedEntry(app, main)).data.setup).toBe('silver-bullet')

  // State of mind and mistakes have nothing on this trade: each is its name and "+", with no choices
  // laid out. The first one he picks makes it a row of its own, and the list he picks from stays open.
  expect(await chips('states')).toEqual([])
  expect(await chips('mistakes')).toEqual([])
  expect((await row('states').boundingBox())!.y).toBe((await row('mistakes').boundingBox())!.y)
  await pick('states', 'State of mind', 'Calm')
  await expect.poll(async () => (await storedEntry(app, main)).data.states).toEqual([{ id: 'calm', phase: null }])
  await expect(page.getByRole('listbox', { name: 'State of mind' })).toBeVisible()
  await page.keyboard.press('Escape')
  expect(await chips('states')).toEqual(['calm:true'])
  await expect(entryPage(page)).toBeVisible()
  await pick('mistakes', 'Mistakes', 'No plan')
  await expect.poll(async () => (await storedEntry(app, main)).data.mistakes).toEqual([{ id: 'no-plan' }])
  await page.keyboard.press('Escape')
  expect((await row('mistakes').boundingBox())!.y).toBeGreaterThan((await row('states').boundingBox())!.y)

  // "+": type to find, and add a new one to his list.
  await page.getByTestId('trade-chips-add-confluences').click()
  const search = page.getByRole('textbox', { name: /Confluences: type to narrow/ })
  await expect(search).toBeFocused()
  await search.fill('Asia range high')
  await page.getByText('Add “Asia range high”').click()
  await expect.poll(async () => (await storedConfig(app)).confluences.some((item) => item.name === 'Asia range high')).toBe(true)
  const added = (await storedConfig(app)).confluences.find((item) => item.name === 'Asia range high')!
  await expect.poll(confluences).toEqual(['fvg@5m', 'sweep@', `${added.id}@`])
  await page.keyboard.press('Escape')
  await expect(chip('confluences', added.id)).toHaveAttribute('aria-pressed', 'true')
  await expect(chip('confluences', added.id)).toHaveText('Asia range high')
  // It is his now: on another trade it is there to tick (behind "+", or in the row).
  await chip('confluences', added.id).click()
  await expect.poll(confluences).toEqual(['fvg@5m', 'sweep@'])
  expect((await storedConfig(app)).confluences.some((item) => item.id === added.id)).toBe(true)
})

// ---------------------------------------------------------------- words

test('his words: written, read as one undo step with its line and Undo; what the reader ticked and he unticked stays off', async () => {
  const { app, page, third } = await withDay()
  await openById(page, third)
  const data = async (): Promise<EntryData> => (await storedEntry(app, third)).data
  await expect(page.getByTestId('entry-words')).toHaveCount(0)
  await page.getByTestId('entry-add-words').click()
  const box = page.getByTestId('entry-words-input')
  await expect(box).toBeFocused()
  await page.keyboard.type('shorted the 5m fvg after the sweep, felt calm')
  // Esc leaves the box (saving); the page stays.
  await page.keyboard.press('Escape')
  await expect.poll(async () => (await data()).rawText).toBe('shorted the 5m fvg after the sweep, felt calm')
  await expect(entryPage(page)).toBeVisible()
  await expect(page.getByTestId('entry-words')).toHaveText('shorted the 5m fvg after the sweep, felt calm')
  await expect(page.getByTestId('entry-edit-words')).toBeFocused()
  // The reader read them (they were stored first, on their own): ticked from his words, shown as such.
  await expect.poll(async () => (await data()).confluences.map((item) => item.id).sort()).toEqual(['fvg', 'sweep'])
  const read = await data()
  expect(read.confluences.every((item) => item.origin?.from === 'words')).toBe(true)
  const fvg = page.getByTestId('trade-chips-confluences').locator('[data-testid="tick"][data-id="fvg"]')
  await expect(fvg).toHaveAttribute('aria-pressed', 'true')
  await expect(fvg).toHaveClass(/is-words/)
  await expect(page.getByTestId('entry-words-line')).toContainText(/Filled \d/)
  // The marks: his list items, as buttons.
  await expect(page.locator('button.marked-mark[data-mark="confluence"]')).toHaveCount(2)
  // No row of offers, no "Not sure".
  await expect(page.getByTestId('offer')).toHaveCount(0)
  await expect(entryPage(page)).not.toContainText('Not sure')

  // Undo on the line takes the words and everything read from them back, as one step.
  await page.getByTestId('entry-words-undo').click()
  await expect.poll(async () => (await data()).rawText).toBe('')
  expect((await data()).confluences).toEqual([])
  await expect(page.getByTestId('entry-add-words')).toBeVisible()

  // Written again; he unticks what the reader ticked; a later edit does not put it back.
  await page.getByTestId('entry-add-words').click()
  await page.keyboard.type('shorted the 5m fvg after the sweep')
  await page.getByTestId('trade-numbers').click({ position: { x: 4, y: 4 } })
  await expect.poll(async () => (await data()).confluences.length).toBe(2)
  await fvg.click()
  await expect.poll(async () => (await data()).confluences.map((item) => item.id)).toEqual(['sweep'])
  expect((await data()).reader.dismissed.some((key) => key.includes('fvg'))).toBe(true)
  // A click on the words puts the caret there; more is typed at the end.
  await page.getByTestId('entry-edit-words').click()
  await expect(box).toBeFocused()
  await page.keyboard.press('Control+End')
  await page.keyboard.type(', held to the lows')
  await page.getByTestId('trade-numbers').click({ position: { x: 4, y: 4 } })
  await expect.poll(async () => (await data()).rawText).toBe('shorted the 5m fvg after the sweep, held to the lows')
  expect((await data()).confluences.map((item) => item.id)).toEqual(['sweep'])
  await expect(fvg).toHaveAttribute('aria-pressed', 'false')
  // One Ctrl+Z takes the edit back, and only the edit.
  await page.keyboard.press('Control+z')
  await expect.poll(async () => (await data()).rawText).toBe('shorted the 5m fvg after the sweep')
})

test('a marked word: its popover says what the trades with that tag made (the pure figures), and Show them lands on the list filtered', async () => {
  const { app, page, main } = await withDay()
  await openById(page, main)
  const config = await storedConfig(app)
  const entries = await storedLog(app)
  const ctx = queryContext(config, entries, FRIDAY)
  const stats = markStats({ kind: 'confluence', id: 'fvg' }, entries, config.ui.lens, ctx)!
  expect(stats.trades).toBeGreaterThan(5)

  await expect(page.getByTestId('entry-words')).toHaveText(WORDS)
  await page.locator('button.marked-mark[data-mark-id="fvg"]').click()
  const pop = page.getByTestId('mark-pop')
  await expect(pop).toBeVisible()
  // The words did not become a box.
  await expect(page.getByTestId('entry-words-input')).toHaveCount(0)
  await expect(pop.getByTestId('mark-pop-name')).toHaveText('FVG')
  await expect(pop.getByTestId('mark-pop-count')).toHaveText(count(stats.trades, 'trade', 'trades'))
  await expect(pop.getByTestId('mark-pop-tally')).toHaveText(shortTally(stats.summary))
  await expect(pop.getByTestId('mark-pop-net')).toHaveText(drawnMoney(stats.netCents!))
  // Esc closes the popover only.
  await page.keyboard.press('Escape')
  await expect(pop).toHaveCount(0)
  await expect(entryPage(page)).toBeVisible()

  await page.locator('button.marked-mark[data-mark-id="fvg"]').click()
  await expect(pop.getByTestId('mark-pop-show')).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(entryPage(page)).toHaveCount(0)
  await expect(page.getByTestId('log')).toBeVisible()
  await expect.poll(async () => (await storedConfig(app)).ui.lens.filters).toEqual([{ dim: 'confluence', values: ['fvg'], not: false }])
  const expected = new Set(filterEntries(entries, { ...config.ui.lens, filters: [stats.filter] }, ctx).map((entry) => entry.id))
  await expect(logRows(page).first()).toBeVisible()
  const shown = await logRows(page).evaluateAll((rows) => rows.map((element) => (element as HTMLElement).dataset.id ?? ''))
  expect(shown.length).toBeGreaterThan(0)
  expect(shown.every((id) => expected.has(id))).toBe(true)
})

// ---------------------------------------------------------------- going through the day

test('going through the day by the keyboard alone: Enter saves and goes on, an empty Enter skips, Shift+Enter is a new line, Esc saves and goes back', async () => {
  const { app, page, loss, third, flat } = await withDay()
  const text = async (id: string): Promise<string> => (await storedEntry(app, id)).data.rawText
  // Into the list and onto the loss by the keyboard: the first row, then down to it, Enter.
  await logRows(page).first().click()
  await page.keyboard.press('Escape')
  await expect(entryPage(page)).toHaveCount(0)
  const rows = await logRows(page).evaluateAll((list) => list.map((row) => (row as HTMLElement).dataset.id ?? ''))
  for (let n = 0; n < rows.indexOf(loss); n++) await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Enter')
  await expect.poll(() => shownId(page)).toBe(loss)

  // The menu: "Go through the 3 trades without notes".
  const tabTo = async (testId: string): Promise<void> => {
    for (let n = 0; n < 60 && (await page.evaluate(() => document.activeElement?.getAttribute('data-testid'))) !== testId; n++) await page.keyboard.press('Tab')
    await expect(page.getByTestId(testId)).toBeFocused()
  }
  const choose = async (name: string): Promise<void> => {
    await expect(page.getByRole('menuitem', { name })).toBeVisible()
    for (let n = 0; n < 12 && (await page.evaluate(() => document.activeElement?.textContent ?? '')) !== name; n++) await page.keyboard.press('ArrowDown')
    await expect(page.getByRole('menuitem', { name })).toBeFocused()
    await page.keyboard.press('Enter')
  }
  await tabTo('entry-menu')
  await page.keyboard.press('Enter')
  await choose('Go through the 3 trades without notes')

  const walk = page.getByTestId('walk-page')
  await expect(walk).toBeVisible()
  const box = page.getByTestId('entry-words-input')
  await expect(box).toBeFocused()
  await expect(page.getByTestId('trade-position')).toHaveText('Going through the day · 1 of 3')
  expect(await shownId(page)).toBe(loss)
  // The same page under the words: its numbers are there.
  await expect(walk.getByTestId('entry-net')).toHaveText(drawnMoney(-15000))

  await page.keyboard.type('chased the long, no reason')
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('trade-position')).toHaveText('Going through the day · 2 of 3')
  await expect.poll(() => shownId(page)).toBe(third)
  await expect(box).toBeFocused()
  await expect(box).toHaveValue('')
  await expect.poll(() => text(loss)).toBe('chased the long, no reason')

  // A picture pasted meanwhile lands on the trade showing, and the box keeps the keyboard.
  await copyImageToClipboard(app, makePng(640, 400, [90, 90, 160]))
  await page.keyboard.press('Control+v')
  await expect.poll(async () => (await storedEntry(app, third)).data.shots.length).toBe(1)
  await expect(walk.getByTestId('entry-shot')).toHaveAttribute('data-own', 'true')
  await expect(box).toBeFocused()
  // An empty Enter skips.
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('trade-position')).toHaveText('Going through the day · 3 of 3')
  await expect.poll(() => shownId(page)).toBe(flat)
  await expect(box).toBeFocused()
  // Shift+Enter is a new line.
  await page.keyboard.type('got out flat')
  await page.keyboard.press('Shift+Enter')
  await page.keyboard.type('fine by me')
  await expect(box).toHaveValue('got out flat\nfine by me')
  await page.keyboard.press('Enter')

  // After the last one: the day's page, and one line on what was done.
  await expect(walk).toHaveCount(0)
  await expect(page.getByTestId('day-page')).toBeVisible()
  await expect(page.locator('.toasts')).toContainText('Notes on 2 trades. 1 skipped.')
  await expect.poll(() => text(flat)).toBe('got out flat\nfine by me')
  expect(await text(third)).toBe('')
  expect(await text(loss)).toBe('chased the long, no reason')

  // Each note was one step: Ctrl+Z takes back the last one only.
  await page.keyboard.press('Control+z')
  await expect.poll(() => text(flat)).toBe('')
  expect(await text(loss)).toBe('chased the long, no reason')

  // Esc: what is typed is saved, and the day is back.
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('day-page')).toHaveCount(0)
  await expect.poll(() => shownId(page)).toBe(loss)
  await tabTo('entry-menu')
  await page.keyboard.press('Enter')
  await choose('Go through the 2 trades without notes')
  await expect(walk).toBeVisible()
  await expect.poll(() => shownId(page)).toBe(third)
  await expect(box).toBeFocused()
  await page.keyboard.type('typed, then left')
  await page.keyboard.press('Escape')
  await expect(walk).toHaveCount(0)
  await expect.poll(() => text(third)).toBe('typed, then left')
  await expect(page.getByTestId('day-page')).toBeVisible()
})

// ---------------------------------------------------------------- pictures

test('pictures: an empty stage takes a paste and a chosen file; a new picture is the stage; the strip, a caption, a role, Remove; the day’s chart stands in', async () => {
  const { app, page, bare, loss } = await withDay({ dayChart: true })
  await openById(page, bare)
  const shots = async (id: string): Promise<Shot[]> => (await storedEntry(app, id)).data.shots
  await expect(page.getByTestId('entry-stage-empty')).toContainText('Paste a chart')
  await expect(stage(page)).toHaveCount(0)

  // Ctrl+V.
  await copyImageToClipboard(app, QUARTERS)
  await page.keyboard.press('Control+v')
  await expect.poll(async () => (await shots(bare)).length).toBe(1)
  const first = (await shots(bare))[0]!
  expect(first).toMatchObject({ role: 'after', width: 1920, height: 1080 })
  const shown = page.getByTestId('entry-shot')
  await expect(shown).toHaveAttribute('data-shot', first.id)
  await expect(shown).toHaveAttribute('data-own', 'true')
  await expect.poll(() => stage(page).locator('img').evaluate((image) => (image as HTMLImageElement).naturalWidth)).toBeGreaterThan(0)
  // One picture: no strip of thumbs.
  await expect(page.getByTestId('entry-thumb')).toHaveCount(0)

  // A chosen file: it becomes the stage, and the strip holds both.
  await page.getByTestId('entry-file').setInputFiles({ name: 'second.png', mimeType: 'image/png', buffer: makePng(800, 500, [150, 80, 60]) })
  await expect.poll(async () => (await shots(bare)).length).toBe(2)
  const second = (await shots(bare))[1]!
  await expect(shown).toHaveAttribute('data-shot', second.id)
  await expect(page.getByTestId('entry-thumb')).toHaveCount(2)
  await page.locator(`[data-testid="entry-thumb"][data-shot="${first.id}"]`).click()
  await expect(shown).toHaveAttribute('data-shot', first.id)
  await expect(page.locator(`[data-testid="entry-thumb"][data-shot="${first.id}"]`)).toHaveAttribute('aria-pressed', 'true')
  // ← → on the stage while the picture fits.
  await frame(page).focus()
  await page.keyboard.press('ArrowRight')
  await expect(shown).toHaveAttribute('data-shot', second.id)
  await expect(frame(page)).toBeFocused()
  await page.keyboard.press('ArrowLeft')
  await expect(shown).toHaveAttribute('data-shot', first.id)

  // A caption (stored after a pause), a role, Remove with Undo.
  await page.getByTestId('shot-caption').fill('swept the lows first')
  await expect.poll(async () => (await shots(bare))[0]!.caption).toBe('swept the lows first')
  await page.getByTestId('shot-role').click()
  await page.getByRole('menu', { name: 'Role' }).getByRole('menuitemcheckbox', { name: 'Before' }).click()
  await expect.poll(async () => (await shots(bare)).find((item) => item.id === first.id)!.role).toBe('before')
  await page.getByTestId('shot-remove').click()
  await expect.poll(async () => (await shots(bare)).map((item) => item.id)).toEqual([second.id])
  await expect(shown).toHaveAttribute('data-shot', second.id)
  await page.locator('.toasts').getByRole('button', { name: 'Undo' }).click()
  await expect.poll(async () => (await shots(bare)).length).toBe(2)
  expect((await shots(bare)).find((item) => item.id === first.id)).toMatchObject({ caption: 'swept the lows first', role: 'before' })

  // A trade with no picture of its own, on a day that has a chart: the day's chart, as it is, and nothing to remove here.
  await page.keyboard.press('Escape')
  await openById(page, loss)
  await expect(shown).toHaveAttribute('data-shot', 'day-chart')
  await expect(shown).not.toHaveAttribute('data-own', 'true')
  await expect(page.getByTestId('shot-remove')).toHaveCount(0)
  await expect(page.getByTestId('entry-strip')).toContainText('From the day’s page')
  expect(await shots(loss)).toEqual([])
  // His own picture takes its place.
  await copyImageToClipboard(app, makePng(640, 400, [90, 90, 160]))
  await page.keyboard.press('Control+v')
  await expect.poll(async () => (await shots(loss)).length).toBe(1)
  await expect(shown).toHaveAttribute('data-own', 'true')
})

// ---------------------------------------------------------------- the viewer

test('the viewer: the wheel zooms at the pointer, drag pans within bounds, double click, the buttons and keys, 1:1 shows real pixels, Full window and Esc', async () => {
  const { page, main } = await withDay()
  await openById(page, main)
  await expect.poll(() => scaleOf(page)).toBeGreaterThan(0)
  const fit = await geometry(page)
  // The whole picture, touching the frame's sides, centred between top and bottom.
  expect(fit.scale).toBeCloseTo(fit.frame.width / 1920, 4)
  expect(fit.layer.x).toBeCloseTo(fit.frame.x, 0)
  expect(fit.layer.width).toBeCloseTo(fit.frame.width, 0)
  expect(fit.layer.y + fit.layer.height / 2).toBeCloseTo(fit.frame.y + fit.frame.height / 2, 0)
  await expect(stage(page).getByTestId('stage-zoom')).toHaveText(`${Math.round(fit.scale * 100)}%`)
  await expect(stage(page).getByTestId('stage-fit')).toBeDisabled()
  await expect(stage(page).getByRole('button', { name: 'Zoom out' })).toBeDisabled()
  await expect(frame(page)).toHaveAttribute('aria-label', 'Entry picture: the entry')

  // The wheel: closer at the pointer; the picture's point under it stays put, and the page does not scroll.
  // (A whole pixel: that is where the pointer really is.)
  const at = { x: Math.round(fit.frame.x + fit.frame.width * 0.3), y: Math.round(fit.frame.y + fit.frame.height * 0.42) }
  await page.mouse.move(at.x, at.y)
  await page.mouse.wheel(0, -300)
  await expect.poll(() => scaleOf(page)).toBeCloseTo(fit.scale * Math.exp(0.45), 4)
  const once = await geometry(page)
  const under = pictureAt(once, at.x, at.y)
  await page.mouse.wheel(0, -300)
  await expect.poll(() => scaleOf(page)).toBeCloseTo(fit.scale * Math.exp(0.9), 4)
  const twice = await geometry(page)
  expect(pictureAt(twice, at.x, at.y).x).toBeCloseTo(under.x, 0)
  expect(pictureAt(twice, at.x, at.y).y).toBeCloseTo(under.y, 0)
  await page.mouse.wheel(0, 300)
  const back = await geometry(page)
  expect(back.scale).toBeCloseTo(once.scale, 4)
  expect(pictureAt(back, at.x, at.y).x).toBeCloseTo(under.x, 0)
  expect(await page.locator('.trades-page .page-scroll').evaluate((element) => element.scrollTop)).toBe(0)
  await expect(frame(page)).toHaveAttribute('data-zoomed', 'true')

  // Drag: the picture follows the pointer, and cannot be dragged out of sight.
  await page.mouse.wheel(0, -300)
  const before = await geometry(page)
  await page.mouse.down()
  await page.mouse.move(at.x - 60, at.y - 40, { steps: 4 })
  await page.mouse.up()
  const dragged = await geometry(page)
  expect(dragged.layer.x).toBeCloseTo(before.layer.x - 60, 0)
  expect(dragged.layer.y).toBeCloseTo(before.layer.y - 40, 0)
  expect(dragged.scale).toBe(before.scale)
  for (let n = 0; n < 8; n++) {
    await page.mouse.move(dragged.frame.x + 20, dragged.frame.y + 20)
    await page.mouse.down()
    await page.mouse.move(dragged.frame.x + dragged.frame.width - 20, dragged.frame.y + dragged.frame.height - 20, { steps: 3 })
    await page.mouse.up()
  }
  const corner = await geometry(page)
  expect(corner.layer.x).toBeCloseTo(corner.frame.x, 0)
  expect(corner.layer.y).toBeCloseTo(corner.frame.y, 0)
  for (let n = 0; n < 8; n++) {
    // (Started above the zoom buttons, which sit in that corner.)
    await page.mouse.move(dragged.frame.x + dragged.frame.width - 20, dragged.frame.y + dragged.frame.height - 70)
    await page.mouse.down()
    await page.mouse.move(dragged.frame.x + 20, dragged.frame.y + 20, { steps: 3 })
    await page.mouse.up()
  }
  const far = await geometry(page)
  expect(far.layer.x + far.layer.width).toBeCloseTo(far.frame.x + far.frame.width, 0)
  expect(far.layer.y + far.layer.height).toBeCloseTo(far.frame.y + far.frame.height, 0)

  // The buttons: Fit, closer and further by 1.4, never smaller than fit.
  await stage(page).getByTestId('stage-fit').click()
  await expect.poll(() => scaleOf(page)).toBeCloseTo(fit.scale, 4)
  const fitted = await geometry(page)
  for (const side of ['x', 'y', 'width', 'height'] as const) expect(fitted.layer[side], side).toBeCloseTo(fit.layer[side], 1)
  await stage(page).getByRole('button', { name: 'Zoom in' }).click()
  await expect.poll(() => scaleOf(page)).toBeCloseTo(fit.scale * 1.4, 4)
  await stage(page).getByRole('button', { name: 'Zoom out' }).click()
  await stage(page).getByRole('button', { name: 'Zoom out' }).click({ force: true })
  await expect.poll(() => scaleOf(page)).toBeCloseTo(fit.scale, 4)
  // Up to eight times fit, and no further.
  for (let n = 0; n < 9; n++) await stage(page).getByRole('button', { name: 'Zoom in' }).click({ force: true })
  await expect.poll(() => scaleOf(page)).toBeCloseTo(fit.scale * 8, 4)
  await expect(stage(page).getByRole('button', { name: 'Zoom in' })).toBeDisabled()

  // 1:1: one pixel of the picture on one pixel of the screen.
  await stage(page).getByTestId('stage-real').click()
  await expect.poll(() => scaleOf(page)).toBe(1)
  await expect(stage(page).getByTestId('stage-zoom')).toHaveText('100%')
  const real = await geometry(page)
  expect(real.layer.width).toBeCloseTo(1920, 0)
  expect(real.layer.height).toBeCloseTo(1080, 0)
  expect(await stage(page).locator('img').evaluate((image) => (image as HTMLImageElement).naturalWidth)).toBe(1920)
  await expect(stage(page).getByTestId('stage-real')).toBeDisabled()

  // Double click: back to fit; from fit, close at the point.
  await page.mouse.dblclick(at.x, at.y)
  await expect.poll(() => scaleOf(page)).toBeCloseTo(fit.scale, 4)
  await page.mouse.dblclick(at.x, at.y)
  await expect.poll(() => scaleOf(page)).toBeCloseTo(fit.scale * 2.5, 4)
  const close = await geometry(page)
  // The point of the picture that was under the pointer is still under it (to the pixel the pointer is on).
  expect(Math.abs(close.layer.x + pictureAt(fit, at.x, at.y).x * close.scale - at.x)).toBeLessThanOrEqual(1)

  // The keys, on the stage: 0 and Home fit, + and − zoom, the arrows move a zoomed picture.
  await frame(page).focus()
  await page.keyboard.press('0')
  await expect.poll(() => scaleOf(page)).toBeCloseTo(fit.scale, 4)
  await page.keyboard.press('+')
  await page.keyboard.press('+')
  await expect.poll(() => scaleOf(page)).toBeCloseTo(fit.scale * 1.96, 4)
  const keyed = await geometry(page)
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowDown')
  const moved = await geometry(page)
  expect(moved.layer.x).toBeCloseTo(keyed.layer.x - 80, 0)
  expect(moved.layer.y).toBeCloseTo(keyed.layer.y - 80, 0)
  // The picture was moved, not changed: ← → step through the pictures only while it fits.
  await expect(page.getByTestId('entry-shot')).toHaveAttribute('data-shot', 'shot-0')
  await page.keyboard.press('-')
  await expect.poll(() => scaleOf(page)).toBeCloseTo(fit.scale * 1.4, 4)
  await page.keyboard.press('Home')
  await expect.poll(() => scaleOf(page)).toBeCloseTo(fit.scale, 4)

  // Full window: the same picture over the whole window; Esc leaves it, and only it.
  for (let n = 0; n < 3; n++) await page.keyboard.press('+')
  await expect.poll(() => scaleOf(page)).toBeCloseTo(fit.scale * 1.4 ** 3, 4)
  await stage(page).getByTestId('stage-full').click()
  await expect(stage(page)).toHaveAttribute('data-full', 'true')
  await expect(frame(page)).toBeFocused()
  const window = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }))
  const full = await geometry(page)
  const tools = (await stage(page).locator('.viewer-tools').boundingBox())!
  // All of the window but the line its tools stand in: they never cover a candle.
  expect(full.frame.width).toBe(window.width)
  expect(full.frame.height).toBeGreaterThanOrEqual(window.height - 32)
  expect(tools.y).toBeGreaterThanOrEqual(full.frame.y + full.frame.height)
  // The zoom is kept: the same picture, the same size, in a larger frame.
  expect(full.scale).toBeCloseTo(fit.scale * 1.4 ** 3, 4)
  await page.keyboard.press('0')
  await expect.poll(() => scaleOf(page)).toBeCloseTo(Math.min(window.width / 1920, window.height / 1080), 4)
  await page.keyboard.press('Escape')
  await expect(stage(page)).not.toHaveAttribute('data-full', 'true')
  await expect(entryPage(page)).toBeVisible()
  await expect(stage(page).getByTestId('stage-full')).toBeFocused()
  await expect.poll(() => scaleOf(page)).toBeCloseTo(fit.scale, 4)
  // The keys are the viewer's from its buttons too: no need to go back onto the picture first.
  await page.keyboard.press('+')
  await expect.poll(() => scaleOf(page)).toBeCloseTo(fit.scale * 1.4, 4)
  await page.keyboard.press('0')
  await expect.poll(() => scaleOf(page)).toBeCloseTo(fit.scale, 4)
  await expect(stage(page).getByTestId('stage-full')).toBeFocused()
})

test('zoomed past the preview, the full file is loaded: a pasted 2400 px picture is sharp at 1:1', async () => {
  const { app, page, bare } = await withDay()
  await openById(page, bare)
  await copyImageToClipboard(app, LARGE)
  await page.keyboard.press('Control+v')
  await expect.poll(async () => (await storedEntry(app, bare)).data.shots.length).toBe(1)
  const image = stage(page).locator('img')
  const natural = (): Promise<number> => image.evaluate((element) => (element as HTMLImageElement).naturalWidth)
  // At fit the smaller copy is enough.
  await expect.poll(natural).toBe(1800)
  await expect(image).toHaveAttribute('data-variant', 'preview')
  // The picture is laid out at its full size whichever copy is drawn.
  await expect.poll(() => scaleOf(page)).toBeGreaterThan(0)
  expect((await geometry(page)).scale).toBeCloseTo((await geometry(page)).frame.width / 2400, 4)
  await stage(page).getByTestId('stage-real').click()
  await expect(image).toHaveAttribute('data-variant', 'full')
  await expect.poll(natural).toBe(2400)
  expect((await geometry(page)).layer.width).toBeCloseTo(2400, 0)
  // And it stays the full file once loaded.
  await stage(page).getByTestId('stage-fit').click()
  await expect(image).toHaveAttribute('data-variant', 'full')
})

test('the Notes zoom is the same viewer: wheel at the pointer, double click, the keys, and Esc closes it', async () => {
  const ctx = await launch({ size: { width: 960, height: 900 } })
  live.push(ctx)
  dirs.add(ctx.dataDir)
  const { app, page } = ctx
  await clickEmptySpace(page)
  await copyImageToClipboard(app, LARGE)
  await page.keyboard.press('Control+v')
  await expect.poll(() => page.locator('.image-node img').evaluateAll((images) => images.length === 1 && (images[0] as HTMLImageElement).naturalWidth > 0)).toBe(true)
  await page.keyboard.press('Control+Enter')
  await expect(focusView(page)).toBeHidden()
  await notes(page).first().locator('.note-image-button').first().click()
  const preview = page.getByTestId('image-preview')
  await expect(preview).toBeVisible()
  await expect.poll(() => scaleOf(page, preview)).toBeGreaterThan(0)
  await expect(preview.getByTestId('stage-frame')).toBeFocused()
  const fit = await geometry(page, preview)
  expect(fit.scale).toBeCloseTo(Math.min(fit.frame.width / 2400, fit.frame.height / 1350), 4)
  // No "Full window" here: it already is one.
  await expect(preview.getByTestId('stage-full')).toHaveCount(0)

  const at = { x: Math.round(fit.frame.x + fit.frame.width * 0.35), y: Math.round(fit.frame.y + fit.frame.height * 0.5) }
  await page.mouse.move(at.x, at.y)
  await page.mouse.wheel(0, -300)
  await page.mouse.wheel(0, -300)
  const once = await geometry(page, preview)
  expect(once.scale).toBeCloseTo(fit.scale * Math.exp(0.9), 4)
  const under = pictureAt(once, at.x, at.y)
  await page.mouse.wheel(0, -300)
  const twice = await geometry(page, preview)
  expect(pictureAt(twice, at.x, at.y).x).toBeCloseTo(under.x, 0)
  expect(pictureAt(twice, at.x, at.y).y).toBeCloseTo(under.y, 0)
  await page.mouse.dblclick(at.x, at.y)
  await expect.poll(() => scaleOf(page, preview)).toBeCloseTo(fit.scale, 4)
  await page.keyboard.press('+')
  await expect.poll(() => scaleOf(page, preview)).toBeCloseTo(fit.scale * 1.4, 4)
  await page.keyboard.press('1')
  await expect.poll(() => scaleOf(page, preview)).toBe(1)
  await page.keyboard.press('0')
  await expect.poll(() => scaleOf(page, preview)).toBeCloseTo(fit.scale, 4)
  // Esc closes the zoom only.
  await page.keyboard.press('Escape')
  await expect(preview).toBeHidden()
  await expect(focusView(page)).toBeHidden()
  // A click beside the picture closes it too.
  await notes(page).first().locator('.note-image-button').first().click()
  await expect(preview).toBeVisible()
  await expect.poll(() => scaleOf(page, preview)).toBeGreaterThan(0)
  const again = await geometry(page, preview)
  await page.mouse.click(again.frame.x + again.frame.width / 2, again.layer.y + again.layer.height + (again.frame.y + again.frame.height - again.layer.y - again.layer.height) / 2)
  await expect(preview).toBeHidden()
})

// ---------------------------------------------------------------- windows, themes, at rest

test('1400, 900, 680 and 420 px: the stage beside the numbers from 900 px and above them when narrower; nothing scrolls sideways with everything open', async () => {
  const { app, page, main } = await withDay({ size: { width: 1400, height: 900 } })
  await openById(page, main)
  await page.getByTestId('fact-legs-toggle').click()
  await expect(page.getByTestId('legs-editor')).toBeVisible()
  await page.getByTestId('trade-name').fill('a long name for a trade that says a lot about what it was and why he took it at all')
  await page.keyboard.press('Enter')
  const boxes = async (): Promise<{ stage: Box; numbers: Box }> => ({ stage: (await page.getByTestId('entry-shot').boundingBox())!, numbers: (await page.getByTestId('trade-numbers').boundingBox())! })
  for (const [width, height] of [[1400, 900], [900, 800], [680, 900], [420, 800]] as const) {
    await setWindowSize(app, page, width, height)
    await expect.poll(() => scaleOf(page)).toBeGreaterThan(0)
    for (const top of [0, 500, 99999]) {
      await scrollTo(page, top)
      expect(await noSidewaysScroll(page), `${width} px at ${top}`).toEqual([])
    }
    await scrollTo(page, 0)
    const at = await boxes()
    if (width >= 900) {
      // Side by side, the stage two thirds.
      expect(at.numbers.x, `${width} px`).toBeGreaterThan(at.stage.x + at.stage.width)
      expect(at.stage.width / (at.stage.width + at.numbers.width), `${width} px`).toBeGreaterThan(0.62)
      expect(at.stage.width / (at.stage.width + at.numbers.width), `${width} px`).toBeLessThan(0.7)
    } else {
      expect(at.numbers.y, `${width} px`).toBeGreaterThan(at.stage.y + at.stage.height)
      expect(Math.abs(at.numbers.x - at.stage.x), `${width} px`).toBeLessThanOrEqual(1)
    }
    // The picture still fits its stage.
    const view = await geometry(page)
    expect(view.layer.width, `${width} px`).toBeLessThanOrEqual(view.frame.width + 1)
    expect(view.layer.height, `${width} px`).toBeLessThanOrEqual(view.frame.height + 1)
  }
  // Going through the day at 420 px.
  await page.getByTestId('fact-legs-toggle').click()
  await page.getByTestId('entry-menu').click()
  await page.getByRole('menuitem', { name: /^Go through the 3 trades/ }).click()
  await expect(page.getByTestId('walk-page')).toBeVisible()
  expect(await noSidewaysScroll(page), 'the walk at 420 px').toEqual([])
  // Narrow: the box, then the stage, then the numbers. Wide: the numbers stand beside the box from its top.
  const walkBoxes = async (): Promise<Record<'words' | 'stage' | 'numbers', { x: number; y: number; width: number; height: number }>> => ({
    words: (await page.getByTestId('walk-words').boundingBox())!,
    stage: (await page.getByTestId('walk-page').getByTestId('entry-shots').boundingBox())!,
    numbers: (await page.getByTestId('walk-page').getByTestId('trade-numbers').boundingBox())!
  })
  const narrow = await walkBoxes()
  expect(narrow.stage.y).toBeGreaterThan(narrow.words.y + narrow.words.height - 1)
  expect(narrow.numbers.y).toBeGreaterThan(narrow.stage.y + narrow.stage.height - 1)
  await setWindowSize(app, page, 1400, 900)
  const wide = await walkBoxes()
  expect(Math.abs(wide.numbers.y - wide.words.y)).toBeLessThanOrEqual(8)
  expect(wide.numbers.x).toBeGreaterThan(wide.words.x + wide.words.width)
  expect(wide.stage.y).toBeGreaterThan(wide.words.y + wide.words.height - 1)
  expect(Math.abs(wide.stage.x - wide.words.x)).toBeLessThanOrEqual(12)
  expect(await noSidewaysScroll(page), 'the walk at 1400 px').toEqual([])
})

test('the three themes: money and the mark in the gain and loss inks, the rest in ink, the stage on its well', async () => {
  const { page, main, loss } = await withDay()
  await openById(page, main)
  for (const theme of ['Charcoal', 'Midnight', 'Paper'] as const) {
    await page.keyboard.press('Control+,')
    await page.getByRole('radiogroup', { name: 'Theme' }).getByRole('radio', { name: theme }).click()
    await page.keyboard.press('Escape')
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme.toLowerCase())
    for (const [id, ink] of [[main, '--gain-ink'], [loss, '--loss-ink']] as const) {
      for (let n = 0; n < 6 && (await shownId(page)) !== id; n++) await page.keyboard.press(id === loss ? 'Alt+ArrowRight' : 'Alt+ArrowLeft')
      await expect.poll(() => shownId(page)).toBe(id)
      const seen = await page.evaluate((name) => {
        const token = (value: string): string => {
          const probe = document.createElement('span')
          probe.style.color = `var(${value})`
          document.body.append(probe)
          const colour = getComputedStyle(probe).color
          probe.remove()
          return colour
        }
        const colour = (selector: string): string => getComputedStyle(document.querySelector(selector)!).color
        return {
          ink: token('--ink'),
          result: token(name),
          net: colour('[data-testid="entry-net"] .money-figure'),
          mark: colour('[data-testid="entry-mark"]'),
          price: colour('[data-testid="trade-entryPrice"]'),
          points: colour('[data-testid="entry-points"]'),
          name: colour('[data-testid="trade-name"]'),
          ground: getComputedStyle(document.querySelector('.trades-page')!).backgroundColor,
          well: getComputedStyle(document.querySelector('.trade-stage-view .viewer, .trade-stage-empty')!).backgroundColor
        }
      }, ink)
      expect(seen.net, `${theme} ${ink}`).toBe(seen.result)
      expect(seen.mark, `${theme} ${ink}`).toBe(seen.result)
      expect(seen.result, theme).not.toBe(seen.ink)
      expect(seen.price, theme).toBe(seen.ink)
      expect(seen.points, theme).toBe(seen.ink)
      expect(seen.name, theme).toBe(seen.ink)
      expect(seen.well, theme).not.toBe(seen.ground)
      expect(seen.well, theme).not.toBe('rgba(0, 0, 0, 0)')
    }
  }
})

test('nothing is left running: after zooming, a popover, an edit and the walk, the page sits still', async () => {
  const { page, main } = await withDay()
  await openById(page, main)
  await expect.poll(() => scaleOf(page)).toBeGreaterThan(0)
  // Eased moves, a drag, Full window and back.
  await stage(page).getByRole('button', { name: 'Zoom in' }).click()
  await stage(page).getByRole('button', { name: 'Zoom in' }).click()
  const at = await geometry(page)
  await page.mouse.move(at.frame.x + 100, at.frame.y + 100)
  await page.mouse.wheel(0, -200)
  await page.mouse.down()
  await page.mouse.move(at.frame.x + 160, at.frame.y + 140, { steps: 3 })
  await page.mouse.up()
  await stage(page).getByTestId('stage-full').click()
  await page.keyboard.press('Escape')
  await page.mouse.dblclick(at.frame.x + 100, at.frame.y + 100)
  // A popover and an edit.
  await page.locator('button.marked-mark[data-mark-id="fvg"]').click()
  await page.keyboard.press('Escape')
  await page.getByTestId('entry-edit-words').click()
  await page.keyboard.press('Escape')
  await page.getByTestId('trade-chips-confluences').locator('[data-testid="tick"][data-id="mss"]').click()
  await geometry(page)
  await page.waitForTimeout(700)
  const still = await activity(page)
  expect(still.setInterval, 'setInterval on the trade page').toBe(0)
  expect(still.running, 'animations on the trade page').toBe(0)
  expect(still.requestAnimationFrame, 'frame requests on the trade page').toBeLessThanOrEqual(1)
  expect(still.setTimeout, 'timers on the trade page').toBeLessThanOrEqual(1)

  // Going through the day, the box open and waiting.
  await page.getByTestId('entry-menu').click()
  await page.getByRole('menuitem', { name: /^Go through the 3 trades/ }).click()
  await expect(page.getByTestId('entry-words-input')).toBeFocused()
  await page.keyboard.type('a note')
  await page.waitForTimeout(700)
  const walking = await activity(page)
  expect(walking.setInterval, 'setInterval in the walk').toBe(0)
  expect(walking.running, 'animations in the walk').toBe(0)
  expect(walking.requestAnimationFrame, 'frame requests in the walk').toBeLessThanOrEqual(1)
})
