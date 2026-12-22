/**
 * Watching a trade again: the charts at its fills taken out of the recording (q/tape/FrameReview)
 * and the player (q/tape/Player), on a small made-up recording (tape-seed.ts). Recording itself is
 * off in a test build (q-replay.spec.ts).
 */
import { existsSync, renameSync, utimesSync } from 'node:fs'
import type { Page } from '@playwright/test'
import { momentOf } from '@shared/trades/time'
import type { EntryData } from '@shared/trades/types'
import { expect, test } from './fixtures'
import { launch, removeDataDir, type Launched } from './launch'
import { sceneOf, seedTape, type Colour } from './tape-seed'
import { FRIDAY, openTrades, scoredTrade, seedJournal, storedLog } from './trades-helpers'

const SECOND = 1000
/** In at 9:45 and out at 9:50 in New York, which the player says as 8:45 and 8:50 in Chicago. */
const IN = momentOf(FRIDAY, 9 * 60 + 45, 'America/New_York')
const OUT = momentOf(FRIDAY, 9 * 60 + 50, 'America/New_York')

let ctx: Launched
/** The trade that was recorded, and one of the same day nobody recorded. */
let trade: string
let other: string
/** The recording: a minute before the entry (red), the entry (green, and yellow right after it), the exit (blue). */
let files: string[]

test.beforeEach(async () => {
  ctx = await launch({ size: { width: 1000, height: 900 } })
  const ids = await seedJournal(ctx.app, [scoredTrade('Recorded', 200, 25000, { instrument: 'ES', direction: 'long', entryMin: 585, exitMin: 590 }), scoredTrade('Not recorded', 100, 12500, { instrument: 'ES', entryMin: 660, exitMin: 665 })])
  trade = ids[0]!
  other = ids[1]!
  files = await seedTape(ctx.page, ctx.dataDir, [
    { colour: 'red', start: IN - 61 * SECOND, ms: 2500 },
    { colour: 'green', start: IN - SECOND, ms: 2500 },
    { colour: 'yellow', start: IN + 1.5 * SECOND, ms: 2500 },
    { colour: 'blue', start: OUT - SECOND, ms: 2500 }
  ])
  await openTrades(ctx.page)
})
test.afterEach(async () => {
  await ctx.quit()
  removeDataDir(ctx.dataDir)
})

const stored = async (id: string): Promise<EntryData> => (await storedLog(ctx.app)).find((entry) => entry.id === id)!.data
async function openTrade(page: Page, id: string): Promise<void> {
  await page.locator(`[data-testid="log-row"][data-id="${id}"]`).click()
  await expect(page.locator('.trades-page .entry')).toHaveAttribute('data-entry', id)
}

test('the charts at the fills come out of the recording, and only the ones he ticks are saved with the trade', async () => {
  const { page } = ctx
  await openTrade(page, trade)
  await expect(page.getByTestId('replay-coverage')).toContainText('Q recording · 0:10 of video · entry and exit covered · gaps')
  await page.getByRole('button', { name: 'Get charts from replay' }).click()
  // Each from its own recording, one second in: the moment asked for, not the nearest file's first picture.
  for (const [name, colour] of [['Before', 'red'], ['Entry', 'green'], ['Exit', 'blue']] as const) {
    const picture = page.getByRole('img', { name: `${name} replay frame` })
    await expect(picture).toBeVisible()
    const scene = await sceneOf(picture)
    expect(scene.colour, name).toBe(colour)
    expect(Math.abs(scene.along - 0.4), `${name}, ${scene.along}`).toBeLessThan(0.09)
  }
  const save = page.getByRole('button', { name: 'Save selected charts' })
  await expect(save).toBeDisabled()
  expect((await stored(trade)).shots).toEqual([])

  // Looked at large, and closed again.
  await page.getByRole('button', { name: 'Enlarge Before chart' }).click()
  const large = page.locator('dialog.qt-enlarged')
  await expect(large.getByRole('img', { name: 'Enlarged Before chart' })).toBeVisible()
  await expect(large).toContainText('Before · Nov 27, 2026, 08:44:00 CT')
  await large.getByRole('button', { name: 'Close' }).click()
  await expect(large).toBeHidden()

  await page.getByRole('checkbox', { name: 'Confirm Entry chart' }).check()
  await page.getByRole('checkbox', { name: 'Confirm Exit chart' }).check()
  await save.click()
  await expect(page.getByText('Saved 2 replay pictures.')).toBeVisible()
  const { shots, rawText, legs } = await stored(trade)
  expect(shots.map(({ role, caption }) => [role, caption])).toEqual([
    ['entry', 'Session replay · Nov 27, 2026, 08:45:00 CT'],
    ['exit', 'Session replay · Nov 27, 2026, 08:50:00 CT']
  ])
  // Nothing else of the trade is touched.
  expect(rawText).toBe('Recorded')
  expect(legs[0]!.netCents).toBe(25000)
  const colours = await page.evaluate(
    (ids) =>
      Promise.all(
        ids.map(async (id) => {
          const image = new Image()
          image.crossOrigin = 'anonymous'
          image.src = `tn-attachment://file/${id}?v=full`
          await image.decode()
          const canvas = document.createElement('canvas')
          canvas.width = image.naturalWidth
          canvas.height = image.naturalHeight
          const ctx = canvas.getContext('2d')!
          ctx.drawImage(image, 0, 0)
          const [red, green, blue] = ctx.getImageData(canvas.width - 12, 90, 1, 1).data
          return green! > red! && green! > blue! ? 'green' : blue! > red! ? 'blue' : 'red'
        })
      ),
    shots.map((shot) => shot.attachmentId)
  )
  expect(colours).toEqual(['green', 'blue'])

  // The same charts again are not saved twice.
  await page.getByRole('button', { name: 'Get charts from replay' }).click()
  await page.getByRole('checkbox', { name: 'Confirm Entry chart' }).check()
  await save.click()
  await expect(page.getByText('These charts are already on the trade.')).toBeVisible()
  expect((await stored(trade)).shots).toHaveLength(2)

  // A recording that is not what it was when he looked: nothing is saved from it.
  await page.getByRole('button', { name: 'Get charts from replay' }).click()
  await page.getByRole('checkbox', { name: 'Confirm Before chart' }).check()
  utimesSync(files[0]!, 1, 1)
  await save.click()
  await expect(page.getByText('Could not verify the selected recordings. No pictures saved.')).toBeVisible()
  expect((await stored(trade)).shots).toHaveLength(2)
  await page.getByTestId('entry-page').getByRole('button', { name: 'Dismiss' }).click()
  await expect(page.getByRole('img', { name: 'Before replay frame' })).toHaveCount(0)

  // A trade nobody recorded has nothing to take a chart from.
  await page.keyboard.press('Escape')
  await openTrade(page, other)
  await expect(page.getByTestId('replay-coverage')).toHaveText('No recording overlaps this trade in the current replay folder.')
  await expect(page.getByRole('button', { name: 'Get charts from replay' })).toHaveCount(0)
})

test('the player goes to the fills, plays on from one file to the next, stops where nothing was recorded, and keeps his notes', async () => {
  const { page } = ctx
  await openTrade(page, trade)
  await page.getByRole('button', { name: 'Watch replay' }).click()
  const video = page.getByLabel('Recorded TradingView window')
  const clock = page.locator('.qt-controls time')
  /** The recording that shows, and the second of it. */
  const shows = async (colour: Colour, second: number): Promise<void> => {
    await expect.poll(async () => (await video.count()) > 0 && (await sceneOf(video)).colour, { message: `${colour} shows` }).toBe(colour)
    await expect.poll(async () => Math.abs((await sceneOf(video)).along * 2.5 - second), { message: `${colour} at ${second} s` }).toBeLessThan(0.25)
  }
  // It opens on the first thing recorded, and says what is missing.
  await shows('red', 0)
  await expect(clock).toHaveText('08:43:59')
  await expect(page.locator('.qt-description')).toContainText('15:00 window · America/Chicago')
  await expect(page.locator('.qt-gaps summary')).toContainText('14:50 missing across 4 gaps.')

  // To the entry, then on: into the file that follows at once, and no further than what was recorded.
  await page.getByRole('button', { name: 'Entry at 08:45:00' }).click()
  await shows('green', 1)
  await expect(clock).toHaveText('08:45:00')
  await page.evaluate(() => {
    const seen: number[][] = []
    Object.assign(window, { __seen: seen })
    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!
    const look = (): void => {
      const video = document.querySelector<HTMLVideoElement>('.qt-film video')
      if (!video?.videoWidth || video.paused) return
      ctx.drawImage(video, 0, 0)
      const [red, green, blue] = ctx.getImageData(1, 60, 1, 1).data
      seen.push([red!, green!, blue!])
    }
    Object.assign(window, { __looking: window.setInterval(look, 40) })
  })
  await page.getByRole('button', { name: 'Play video' }).click()
  await expect(page.getByText('No recording at 08:45:04')).toBeVisible({ timeout: 20_000 })
  const seen = await page.evaluate(() => {
    const scope = window as unknown as { __seen: number[][]; __looking: number }
    window.clearInterval(scope.__looking)
    return scope.__seen
  })
  expect(seen.some(([red, green, blue]) => green! > red! + 40 && green! > blue!), 'the entry played').toBe(true)
  expect(seen.some(([red, green, blue]) => red! > 120 && green! > 110 && blue! < 90), 'and what came right after it').toBe(true)
  await page.getByRole('button', { name: 'Continue at 08:49:59' }).click()
  await expect(page.getByText(/^No recording at 08:50:01/)).toBeVisible({ timeout: 20_000 })
  await page.getByRole('button', { name: 'Go to first frame' }).click()
  await shows('red', 0)

  // By the keyboard a second at a time; the speed he chose holds in the next file.
  await page.getByLabel('Recording position').focus()
  await page.keyboard.press('ArrowRight')
  await shows('red', 1)
  await expect(clock).toHaveText('08:44:00')
  await page.getByLabel('Playback speed').selectOption('2')
  await page.getByRole('button', { name: 'Exit at 08:50:00' }).click()
  await shows('blue', 1)
  expect(await video.evaluate((element) => (element as HTMLVideoElement).playbackRate)).toBe(2)

  // A note at the moment that shows, and it says it was written after it.
  await page.getByRole('button', { name: 'Bookmark frame' }).click()
  await page.getByLabel('Bookmark note').fill('Gave back the last leg')
  await page.keyboard.press('Enter')
  await expect(page.locator('.qt-controls small[role="status"]')).toHaveText('Saved for 08:50:00 · written after that moment, so Q marks it hindsight')
  const note = page.getByRole('button', { name: 'Note at 08:50:00' })
  await expect(note).toContainText('Gave back the last leg')
  await expect(note).toContainText('Hindsight')

  // A file that is gone says so, and plays again once it is back.
  renameSync(files[0]!, `${files[0]!}.away`)
  await page.getByLabel('Recording position').press('Home')
  await page.getByRole('button', { name: 'Continue at 08:43:59' }).click()
  await expect(page.getByText('This segment is missing, damaged or no longer in the active folder.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Continue at 08:44:59' })).toBeVisible()
  renameSync(`${files[0]!}.away`, files[0]!)
  await page.getByRole('button', { name: 'Retry segment' }).click()
  await shows('red', 0)
  expect(files.every((file) => existsSync(file))).toBe(true)
})
