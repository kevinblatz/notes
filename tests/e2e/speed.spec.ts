/**
 * What must not happen while he works: work nobody asked for. The numbers of a big library are in
 * performance.spec.ts; these count what is gone through, so they say the same on any machine.
 */
import { statSync } from 'node:fs'
import { join } from 'node:path'
import type { Page } from '@playwright/test'
import { expect, test } from './fixtures'
import { makePng } from './helpers'
import { launch, removeDataDir, type Launched } from './launch'
import { closePieces, openPieces, openTrades, scoredTrade, seedJournal, trades, type JournalWindow } from './trades-helpers'

const MINUTE = 60_000

let ctx: Launched | null = null
test.afterEach(async () => {
  if (!ctx) return
  await ctx.quit()
  removeDataDir(ctx.dataDir)
  ctx = null
})

test('with Q on, a minute that passes goes through no trade again, until one written ahead of its time has come', async () => {
  ctx = await launch({ size: { width: 1000, height: 900 }, env: { TZ: 'America/Chicago' } })
  const { page, app } = ctx
  // Ten trades of the days before, and one of today that the file puts at 11:00 in New York (10:00 in Chicago).
  const day = '2026-12-10'
  const ahead = scoredTrade('one the clock has not reached', 100, 10_000, { day, entryMin: 11 * 60, exitMin: 11 * 60 })
  await seedJournal(app, [...Array.from({ length: 10 }, (_, n) => scoredTrade(`trade ${n}`, 100, 10_000, { day: `2026-12-0${n < 5 ? 3 : 4}`, entryMin: 600 + n, exitMin: 605 + n })), ahead])
  // Q's page once, as he has: from then on it watches from behind.
  await page.getByTestId('tab-q').click()
  await expect.poll(() => page.evaluate(() => (JSON.parse(localStorage.getItem('tn.q.coach.1') ?? '{}') as { prefs?: { activatedAt?: number } }).prefs?.activatedAt ?? 0)).toBeGreaterThan(0)
  await page.getByTestId('tab-notes').click()

  await page.clock.install({ time: Date.parse('2026-12-10T15:30:00Z') })
  await page.reload()
  await page.waitForSelector('.app[data-ready="true"]')
  await openTrades(page, { view: 'stay' })
  await openPieces(page)
  // From here on every look at a trade is counted.
  await page.evaluate(() => {
    const counted = window as unknown as JournalWindow & { __looks: number }
    counted.__looks = 0
    for (const entry of Object.values(counted.__tnJournal.getTrades().entries)) {
      const data = entry.data
      Object.defineProperty(entry, 'data', { configurable: true, enumerable: true, get: () => (counted.__looks++, data) })
    }
  })
  await closePieces(page)
  await page.getByTestId('tab-notes').click()
  const looks = (): Promise<number> => page.evaluate(() => (window as unknown as { __looks: number }).__looks)
  await page.clock.runFor(2 * MINUTE)

  const before = await looks()
  await page.clock.runFor(10 * MINUTE)
  expect(await looks(), 'looks at his trades in ten minutes with nothing changed').toBe(before)

  // 10:00 in Chicago: the trade that was ahead counts, so they are gone through once more.
  await page.clock.runFor(20 * MINUTE)
  expect(await looks()).toBeGreaterThanOrEqual(before + 11)
})

test('a compact card draws a chart from a small copy, made once; a roomy card and the opened picture show the large one', async () => {
  ctx = await launch({ size: { width: 960, height: 900 } })
  const { page, app, dataDir } = ctx
  const id = await app.evaluate((_electron, png) => {
    interface Seed {
      importImage: (input: { bytes: Uint8Array; name: null; width: number; height: number; preview: null }) => { id: string }
      createNote: (input: { id: string; title: string; content: unknown; tags: string[]; placement: { kind: 'row'; index: number } }) => unknown
    }
    const { library } = (globalThis as unknown as { __tnTest: { library: Seed } }).__tnTest
    const picture = library.importImage({ bytes: new Uint8Array(Buffer.from(png, 'base64')), name: null, width: 1920, height: 1080, preview: null })
    const chart = { type: 'noteImage', attrs: { attachmentId: picture.id, width: 100, caption: '', naturalWidth: 1920, naturalHeight: 1080 } }
    library.createNote({ id: 'note-with-a-chart', title: 'With a chart', content: { type: 'doc', content: [chart] }, tags: [], placement: { kind: 'row', index: 0 } })
    return picture.id
  }, makePng(1920, 1080, [40, 120, 200]).toString('base64'))
  const picture = page.locator('.board .note-image img')
  const drawn = (): Promise<unknown> => picture.evaluate((image: HTMLImageElement) => [new URL(image.src).search, image.naturalWidth])
  const again = async (): Promise<void> => {
    await page.reload()
    await page.waitForSelector('.app[data-ready="true"]')
  }

  // The first time there is no small copy yet: the card shows the picture there is.
  await again()
  await expect.poll(drawn).toEqual(['?v=small', 1920])
  const place = await picture.boundingBox()
  const copy = join(dataDir, 'library', 'attachments-small', `${id}.webp`)
  const made = (): number => statSync(copy, { throwIfNoEntry: false })?.mtimeMs ?? 0
  await expect.poll(made).toBeGreaterThan(0)
  const at = made()

  await again()
  await expect.poll(drawn).toEqual(['?v=small', 720])
  expect(await picture.boundingBox(), 'the card looks as it did').toEqual(place)
  await page.locator('.board .note-image-zoom').click()
  await expect.poll(() => page.locator('[data-testid="image-preview"] img').evaluate((image: HTMLImageElement) => image.naturalWidth)).toBe(1920)
  await page.keyboard.press('Escape')

  await page.evaluate(() => (window as unknown as { tn: { setPreferences: (patch: { compactCards: boolean }) => Promise<unknown> } }).tn.setPreferences({ compactCards: false }))
  await again()
  await expect.poll(drawn).toEqual(['?v=preview', 1920])
  expect(made(), 'not made again').toBe(at)
})

/** One picture the window painted: how many cards were drawn, and the first card he sees with its place. */
interface Picture { cards: number; first: string; top: number }

/**
 * Write down what each picture of the board shows from every start of the window on, read at the last moment before
 * it is painted: a box that changes in each frame calls an observer, and the change that one makes calls a second
 * one, after everything else that listens to sizes has had its turn. What he does as soon as there are cards
 * (`localStorage.atFirst`) is part of the start.
 */
async function watchStarts(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const pictures: Picture[] = []
    Object.assign(window, { __pictures: pictures })
    const board = (): HTMLElement => document.querySelector<HTMLElement>('[data-testid="board-scroll"]')!
    const look = (): void => {
      const cards = [...document.querySelectorAll<HTMLElement>('.board > .note')]
      if (!cards.length || board().hidden) return
      const from = board().getBoundingClientRect().top
      const first = cards.find((card) => card.getBoundingClientRect().bottom > from)!
      const now = { cards: cards.length, first: first.dataset.noteId!, top: Math.round(first.getBoundingClientRect().top) }
      if (JSON.stringify(now) !== JSON.stringify(pictures.at(-1))) pictures.push(now)
    }
    document.addEventListener('DOMContentLoaded', () => {
      const outer = document.body.appendChild(document.createElement('div'))
      const inner = outer.appendChild(document.createElement('div'))
      outer.style.cssText = 'position:fixed;left:-99px;top:0;height:1px;width:10px'
      inner.style.cssText = 'height:1px;width:5px'
      let frame = 0
      new ResizeObserver(() => { inner.style.width = `${5 + (frame % 2)}px` }).observe(outer)
      new ResizeObserver(look).observe(inner)
      const tick = (): void => {
        outer.style.width = `${10 + (++frame % 2)}px`
        requestAnimationFrame(tick)
      }
      requestAnimationFrame(tick)
    })
    const cards = new MutationObserver(() => {
      if (!document.querySelector('.board > .note')) return
      cards.disconnect()
      if (localStorage.getItem('atFirst') === 'scrolls') board().scrollTop -= 900
      if (localStorage.getItem('atFirst') === 'leaves') document.querySelector<HTMLElement>('[data-testid="tab-trades"]')!.click()
    })
    cards.observe(document, { subtree: true, childList: true })
  })
}

test('a start with 1,000 notes draws the part he last wrote in first, and nothing he sees moves when the rest comes', async () => {
  test.setTimeout(180_000)
  ctx = await launch({ size: { width: 960, height: 900 } })
  // One under the other, of different heights; the last one written goes in the middle.
  await ctx.app.evaluate(() => {
    interface Seed {
      db: { transaction: (work: () => void) => void }
      createNote: (input: { id: string; title: null; content: unknown; tags: string[]; placement: { kind: 'row'; index: number } }) => unknown
    }
    const { library } = (globalThis as unknown as { __tnTest: { library: Seed } }).__tnTest
    const line = (text: string): unknown => ({ type: 'paragraph', content: [{ type: 'text', text }] })
    const write = (n: number, index: number): unknown =>
      library.createNote({ id: `long-year-${n}`, title: null, content: { type: 'doc', content: Array.from({ length: 1 + ((n * 7) % 5) }, (_, k) => line(`note ${n}, line ${k + 1}`)) }, tags: [], placement: { kind: 'row', index } })
    library.db.transaction(() => {
      for (let n = 0; n < 999; n++) write(n, n)
      write(999, 500)
    })
  })
  const { page } = ctx
  const last = page.locator('[data-note-id="long-year-999"]')
  await watchStarts(page)
  for (const atFirst of ['looks', 'scrolls', 'leaves']) {
    await page.evaluate((what) => localStorage.setItem('atFirst', what), atFirst)
    const started = Date.now()
    await page.reload()
    await expect(page.locator('.board > .note')).toHaveCount(1000)
    // Loose on purpose (one or two seconds here): the clock only catches a start that has gone wrong.
    expect(Date.now() - started, atFirst).toBeLessThan(20_000)
    if (atFirst === 'leaves') {
      // Back from Trades, where he went before the rest was there.
      await expect(trades(page)).toBeVisible()
      await page.getByTestId('tab-notes').click()
    }
    const pictures = (): Promise<Picture[]> => page.evaluate(() => (window as unknown as { __pictures: Picture[] }).__pictures)
    await expect.poll(async () => (await pictures()).at(-1)?.cards, { message: atFirst }).toBe(1000)
    if (atFirst !== 'scrolls') await expect(last).toBeInViewport({ ratio: 1 })
    const [first, ...rest] = await pictures()
    if (atFirst !== 'leaves') expect(first!.cards, `${atFirst}: cards in the first picture`).toBeLessThanOrEqual(100)
    for (const picture of rest) {
      expect(picture.first, atFirst).toBe(first!.first)
      expect(Math.abs(picture.top - first!.top), `${atFirst}: ${JSON.stringify([first, picture])}`).toBeLessThanOrEqual(2)
    }
  }
  // All of them are there; the ones far from what he sees are neither laid out nor drawn.
  const drawn = await page.evaluate(() => [...document.querySelectorAll('.board > .note')].filter((card) => card.lastElementChild!.checkVisibility({ contentVisibilityAuto: true })).length)
  expect(drawn).toBeGreaterThan(0)
  expect(drawn, 'cards laid out').toBeLessThan(100)
})

test('turning the month looks at the trades of the weeks it shows, never at the rest of the journal', async () => {
  ctx = await launch({ size: { width: 1000, height: 900 } })
  const { page, app } = ctx
  // Two years up to this month, ten trades in each.
  const months = Array.from({ length: 24 }, (_, n) => `${2024 + Math.floor((n + 11) / 12)}-${String(((n + 11) % 12) + 1).padStart(2, '0')}`)
  await seedJournal(app, months.flatMap((month) => Array.from({ length: 10 }, (_, n) => scoredTrade(`trade ${n}`, 100, 10_000, { day: `${month}-${String(n + 10).padStart(2, '0')}`, entryMin: 600, exitMin: 605 }))))
  await openTrades(page, { view: 'calendar' })
  await openPieces(page)
  // From here on the day of every trade that is looked at is written down.
  await page.evaluate(() => {
    const scope = window as unknown as JournalWindow & { __days: Set<string> }
    scope.__days = new Set()
    for (const entry of Object.values(scope.__tnJournal.getTrades().entries)) {
      const data = entry.data
      Object.defineProperty(entry, 'data', { configurable: true, enumerable: true, get: () => (scope.__days.add(data.day), data) })
    }
  })
  await closePieces(page)
  const calendar = page.getByTestId('calendar')
  for (let turn = 0; turn < 3; turn++) {
    await page.evaluate(() => (window as unknown as { __days: Set<string> }).__days.clear())
    const month = await calendar.getAttribute('data-month')
    await page.getByTestId('calendar-previous').click()
    await expect(calendar).not.toHaveAttribute('data-month', month!)
    const seen = await page.evaluate(() => ({
      looked: [...(window as unknown as { __days: Set<string> }).__days].sort(),
      shown: [...document.querySelectorAll('[data-testid="calendar-day"]')].map((cell) => cell.getAttribute('data-day')!)
    }))
    expect(seen.looked.length, 'the month was drawn from its trades').toBeGreaterThan(0)
    // A weekend has no cell of its own, but its trades belong to the week.
    expect(seen.looked.filter((day) => day < seen.shown[0]! || day > seen.shown.at(-1)!)).toEqual([])
  }
})
