/**
 * What must not happen while he works: work nobody asked for. The numbers of a big library are in
 * performance.spec.ts; these count what is gone through, so they say the same on any machine.
 */
import { statSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from './fixtures'
import { makePng } from './helpers'
import { launch, removeDataDir, type Launched } from './launch'
import { closePieces, openPieces, openTrades, scoredTrade, seedJournal, type JournalWindow } from './trades-helpers'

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
  await picture.click()
  await expect.poll(() => page.locator('[data-testid="image-preview"] img').evaluate((image: HTMLImageElement) => image.naturalWidth)).toBe(1920)
  await page.keyboard.press('Escape')

  await page.evaluate(() => (window as unknown as { tn: { setPreferences: (patch: { compactCards: boolean }) => Promise<unknown> } }).tn.setPreferences({ compactCards: false }))
  await again()
  await expect.poll(drawn).toEqual(['?v=preview', 1920])
  expect(made(), 'not made again').toBe(at)
})
