/**
 * Editing on the trade page and the legs editor (DAY.md 5.4; SPEC 6.3, 3.4) on the sample
 * journal: opened from the list, its title and figures against the pure modules, $ | R; the star
 * of a model example and every "⋯" item, stored, with the list following; Move to Trash and
 * back; pictures by file and by paste, role on arrival and by hand, captions, Remove and Undo;
 * his words read again when edited; the legs editor (statuses, steppers, the All row, a total
 * shared to the cent, fees, groups, Same as last time, Name them with one Ctrl+Z); a failed write
 * and Try again; entries with only a picture or only words; narrow windows, the three themes,
 * and the keyboard alone.
 *
 * The page's own new parts (its place in the day, the star, the name, the chips, the marks,
 * going through the day, the viewer) are in trades-trade.spec.ts.
 *
 * What is shown is checked against what is STORED and against the pure modules run here on it.
 * Every entry is made up (trades-seed.ts).
 */
import type { ElectronApplication, Page } from '@playwright/test'
import { entryNet, realizedR } from '@shared/trades/math'
import { compareWhen, headlineOf, queryContext } from '@shared/trades/query'
import type { Entry, EntryData, JournalConfig } from '@shared/trades/types'
import { r as rText } from '../../src/renderer/src/trades/format'
import { expect, test } from './fixtures'
import { copyImageToClipboard, makePng, setAutocorrect } from './helpers'
import { launch, removeDataDir, setWindowSize, type Launched, type LaunchOptions } from './launch'
import { blankEntry, FRIDAY, FRIDAY_MORNING, legOf, logRows, noSidewaysScroll, openTrades, seedJournal, storedConfig, storedLog, storedTrash, wordsEntry, drawnMoney, type JournalHandle } from './trades-helpers'
import { sampleConfig, sampleEntries } from './trades-seed'

interface Handle extends JournalHandle {
  testHooks: { failSaves: boolean }
  setNow: (ms: number) => void
}

const SIZE = { width: 960, height: 900 }
const live: Launched[] = []
const dirs = new Set<string>()

test.afterEach(async () => {
  for (const ctx of live.splice(0)) await ctx.quit()
  for (const dir of dirs) removeDataDir(dir)
  dirs.clear()
})

const setNow = (app: ElectronApplication, ms: number): Promise<void> => app.evaluate((_electron, at) => (globalThis as unknown as { __tnTest: Handle }).__tnTest.setNow(at), ms)
const failSaves = (app: ElectronApplication, on: boolean): Promise<void> =>
  app.evaluate((_electron, value) => {
    ;(globalThis as unknown as { __tnTest: Handle }).__tnTest.testHooks.failSaves = value
  }, on)

/** Store pictures (flat colours) and give back their attachment ids. */
async function seedPictures(app: ElectronApplication, count: number): Promise<string[]> {
  const pngs = Array.from({ length: count }, (_, index) => makePng(320, 200, [40 + index * 30, 120, 150]).toString('base64'))
  return app.evaluate((_electron, list) => {
    const { library } = (globalThis as unknown as { __tnTest: { library: { importImage: (input: unknown) => { id: string } } } }).__tnTest
    return list.map((b64, index) => library.importImage({ bytes: new Uint8Array(Buffer.from(b64, 'base64')), name: `chart-${index}.png`, width: 320, height: 200, preview: null }).id)
  }, pngs)
}

/** The sample journal (and `extra` after it), the Trades tab open on the Log. */
async function withSample(extra: (pictures: string[]) => EntryData[] = () => [], options: LaunchOptions & { pictures?: number } = {}): Promise<Launched & { ids: string[] }> {
  const ctx = await launch({ size: SIZE, ...options })
  live.push(ctx)
  dirs.add(ctx.dataDir)
  // His words are typed in lower case (short nq, the fvg) and checked as stored, so fixing
  // spelling as it is typed is off here; autocorrect.spec.ts tests it, in the trade box too.
  await setAutocorrect(ctx.page, false)
  await setNow(ctx.app, FRIDAY_MORNING)
  const pictures = options.pictures ? await seedPictures(ctx.app, options.pictures) : []
  const config = await storedConfig(ctx.app)
  const ids = await seedJournal(ctx.app, [...sampleEntries(), ...extra(pictures)], { ...sampleConfig(), profile: { ...config.profile, name: 'Sam' } })
  await openTrades(ctx.page)
  await expect(logRows(ctx.page).first()).toBeVisible()
  return { ...ctx, ids }
}

const entryPage = (page: Page) => page.getByTestId('entry-page')
const shownId = (page: Page): Promise<string | null> => entryPage(page).locator('.entry').getAttribute('data-entry')
const rowIds = (page: Page): Promise<string[]> => logRows(page).evaluateAll((rows) => rows.map((row) => (row as HTMLElement).dataset.id ?? ''))
const storedEntry = async (app: ElectronApplication, id: string): Promise<Entry> => (await storedLog(app)).find((entry) => entry.id === id)!
const position = (page: Page) => entryPage(page).getByTestId('trade-position')

async function openById(page: Page, id: string): Promise<void> {
  await page.locator(`[data-testid="log-row"][data-id="${id}"]`).click()
  await expect(entryPage(page)).toBeVisible()
  await expect.poll(() => shownId(page)).toBe(id)
}

/** The page's menu, then one of its items. */
async function menu(page: Page, name: string): Promise<void> {
  await page.getByTestId('entry-menu').click()
  await page.getByRole('menu', { name: 'Trade' }).getByRole(/…|Trash/.test(name) ? 'menuitem' : 'menuitemcheckbox', { name }).click()
}

const legRow = (page: Page, accountId: string) => page.locator(`[data-testid="leg-row"][data-account="${accountId}"]`)
async function openLegs(page: Page): Promise<void> {
  await page.getByTestId('fact-legs-toggle').click()
  await expect(page.getByTestId('legs-editor')).toBeVisible()
}

const theLast = (entries: Entry[]): Entry => entries.find((entry) => entry.data.rawText.startsWith('tried the long side'))!

// ---------------------------------------------------------------- the bar and the figures

test('opened from the list: the title and the figures equal the pure modules, the money leads, and $ | R follows the lens', async () => {
  const { app, page } = await withSample()
  const entries = await storedLog(app)
  const config = await storedConfig(app)
  const ctx = queryContext(config, entries, FRIDAY)
  const order = await rowIds(page)

  await openById(page, order[0]!)
  const first = entries.find((entry) => entry.id === order[0])!
  await expect(page.getByTestId('page-back')).toHaveText('Trades')
  await expect(page.getByTestId('entry-title')).toHaveText(headlineOf(first, ctx))
  await expect(page.getByTestId('entry-net')).toHaveText(drawnMoney(entryNet(first.data, { config }).cents))
  await expect(page.getByTestId('entry-r')).toHaveText(rText(realizedR(first.data, { config })!))
  await expect(page.getByTestId('fact-legs-toggle').locator('.account-dot')).toHaveCount(first.data.legs.filter((leg) => leg.status === 'taken').length)
  await expect(page.getByTestId('entry-mark')).toHaveAttribute('aria-label', 'Loss')
  // Its place is in its day (DAY.md 5.4), not in the list.
  const day = entries.filter((entry) => entry.data.day === first.data.day).sort((a, b) => compareWhen(a, b, config.profile.timeZone))
  await expect(position(page)).toHaveText(`Trade ${day.findIndex((entry) => entry.id === first.id) + 1} of ${day.length}`)
  // Money is the largest thing on the page, in tabular numerals, coloured as what it was (DAY.md 2.4: this replaces "figures stay in ink").
  const looks = await page.evaluate(() => {
    const size = (selector: string): number => Number.parseFloat(getComputedStyle(document.querySelector(selector)!).fontSize)
    const figure = document.querySelector('[data-testid="entry-net"] .money-figure')!
    return { numerals: getComputedStyle(figure).fontVariantNumeric, net: size('[data-testid="entry-net"] .money-figure'), others: [...document.querySelectorAll('[data-testid="entry-page"] .page-scroll *')].filter((element) => !element.closest('[data-testid="entry-net"]') && element.textContent?.trim()).map((element) => Number.parseFloat(getComputedStyle(element).fontSize)) }
  })
  expect(looks.numerals).toContain('tabular-nums')
  expect(looks.net).toBeGreaterThan(Math.max(...looks.others))
  await expect(page.getByTestId('entry-net')).toHaveAttribute('data-tone', 'loss')

  // Plain ← → are no longer the trades' (they are the pictures', on the stage): the page stays.
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowLeft')
  expect(await shownId(page)).toBe(order[0])
  await page.keyboard.press('Escape')
  await expect(entryPage(page)).toHaveCount(0)

  // $ | R: with R the dollar figure goes and R leads.
  await page.getByRole('radiogroup', { name: 'Results in dollars or R' }).getByRole('radio', { name: 'R' }).click()
  await openById(page, first.id)
  await expect(page.getByTestId('entry-net')).toHaveCount(0)
  await expect(page.getByTestId('entry-r')).toHaveText('−1R')
  await expect(entryPage(page)).not.toContainText('$')
})

test('the model example and every "⋯" item are stored and the list follows; Move to Trash closes the page, and Undo and Ctrl+Z bring the entry back', async () => {
  // The items that say what a trade was are for one he wrote himself; a file's trade is what the file says.
  const { app, page } = await withSample(() => [blankEntry({ day: FRIDAY, loggedAt: FRIDAY_MORNING - 3_600_000, instrument: 'MES', direction: 'long', outcome: 'win', rawText: 'typed it myself, long MES and a win' })])
  const filed = theLast(await storedLog(app)).id
  await openById(page, filed)
  await page.getByTestId('entry-menu').click()
  await expect(page.getByRole('menu', { name: 'Trade' })).toBeVisible()
  await expect(page.getByRole('menuitemcheckbox')).toHaveCount(0)
  await expect(page.getByRole('menuitem', { name: 'Log time…' })).toHaveCount(0)
  await page.keyboard.press('Escape')
  await page.getByTestId('entry-model').click()
  await expect(page.getByTestId('entry-model')).toHaveAttribute('aria-pressed', 'true')
  await expect.poll(async () => (await storedEntry(app, filed)).data.review.model).toBe(true)
  await menu(page, 'Move to Trash')
  await expect(entryPage(page)).toHaveCount(0)
  await expect.poll(async () => (await storedTrash(app)).some((item) => item.id === filed)).toBe(true)
  await page.locator('.toast').filter({ hasText: 'Entry moved to Trash' }).getByRole('button', { name: 'Undo' }).click()
  await expect.poll(async () => (await storedLog(app)).some((entry) => entry.id === filed)).toBe(true)

  const id = (await storedLog(app)).find((entry) => entry.data.rawText.startsWith('typed it myself'))!.id
  await openById(page, id)
  await menu(page, 'Several')
  await expect.poll(async () => (await storedEntry(app, id)).data.kind).toBe('run')
  await menu(page, 'One trade')
  await expect.poll(async () => (await storedEntry(app, id)).data.kind).toBe('trade')
  expect((await storedEntry(app, id)).data.reader.dismissed).toContain('kind:run')

  await menu(page, 'Didn’t take it')
  await expect.poll(async () => (await storedEntry(app, id)).data.missed).toBe(true)
  await expect(page.getByTestId('entry-mark')).toHaveAttribute('aria-label', 'Missed')
  await expect(page.getByTestId('entry-net')).toHaveCount(0)

  // Log time…: the day and the time it happened.
  await menu(page, 'Log time…')
  const when = page.getByTestId('entry-time')
  await when.getByTestId('entry-time-day').fill('2026-11-25')
  await when.getByTestId('entry-time-in').fill('9:15')
  await when.getByTestId('entry-time-in').press('Enter')
  await when.getByTestId('entry-time-done').click()
  await expect.poll(async () => [(await storedEntry(app, id)).data.day, (await storedEntry(app, id)).data.entryMin]).toEqual(['2026-11-25', 555])
  expect((await storedEntry(app, id)).data.origins.day).toBeUndefined()
  await expect(page.getByTestId('entry-title')).toContainText('Wed Nov 25')

  // Back in the Log: the row sits under its new day and says it was not taken.
  await page.keyboard.press('Escape')
  const row = page.locator(`[data-testid="log-row"][data-id="${id}"]`)
  await expect(row).toHaveAttribute('data-group', '2026-11-25')
  await expect(row).toContainText('Not taken')

  // Move to Trash from the menu: the page closes; the toast's Undo brings it back.
  await openById(page, id)
  await menu(page, 'Move to Trash')
  await expect(entryPage(page)).toHaveCount(0)
  await expect.poll(async () => (await storedTrash(app)).some((item) => item.id === id)).toBe(true)
  await page.locator('.toast').filter({ hasText: 'Entry moved to Trash' }).getByRole('button', { name: 'Undo' }).click()
  await expect.poll(async () => (await storedLog(app)).some((entry) => entry.id === id)).toBe(true)
  // And again from the bar's button, then Ctrl+Z.
  await openById(page, id)
  await page.getByTestId('entry-trash').click()
  await expect(entryPage(page)).toHaveCount(0)
  await expect.poll(async () => (await storedLog(app)).some((entry) => entry.id === id)).toBe(false)
  await page.keyboard.press('Control+z')
  await expect.poll(async () => (await storedLog(app)).some((entry) => entry.id === id)).toBe(true)
  await expect(row).toBeVisible()
})

// ---------------------------------------------------------------- pictures

test('pictures: by file and by paste with the role on arrival, a role by hand, a caption stored, Remove and Undo, ← → on the stage, Full window', async () => {
  // Beside the sample: a trade he only typed (no file behind it), its win in his words.
  const { app, page } = await withSample(() => [blankEntry({ day: FRIDAY, loggedAt: FRIDAY_MORNING - 3_600_000, instrument: 'MES', direction: 'long', outcome: 'win', rawText: 'typed it myself, long MES and a win' })])
  const id = (await storedLog(app)).find((entry) => entry.data.rawText.startsWith('slept like 4 hours'))!.id
  await openById(page, id)
  const shots = async () => (await storedEntry(app, id)).data.shots
  const shown = page.getByTestId('entry-shot')

  // No pictures: an empty stage that asks for one, with one button (the file picker).
  await expect(page.getByTestId('entry-shots')).toHaveAttribute('data-count', '0')
  await expect(shown).toHaveCount(0)
  await expect(page.getByTestId('entry-stage-empty')).toContainText('Paste a chart')
  await expect(page.getByTestId('entry-shots').getByRole('button')).toHaveCount(1)

  // By the file picker: no result yet, so the role is Entry.
  await page.getByTestId('entry-file').setInputFiles({ name: 'chart.png', mimeType: 'image/png', buffer: makePng(320, 200, [40, 160, 150]) })
  await expect.poll(async () => (await shots()).map((shot) => [shot.role, shot.width])).toEqual([['entry', 320]])
  await expect(shown).toBeVisible()
  // By paste.
  await copyImageToClipboard(app, makePng(640, 360, [200, 60, 60]))
  await page.keyboard.press('Control+v')
  await expect.poll(async () => (await shots()).map((shot) => shot.role)).toEqual(['entry', 'entry'])
  const [firstShot, secondShot] = (await shots()).map((shot) => shot.id)
  // The one that arrived is the one on the stage; the strip holds both.
  await expect(shown).toHaveAttribute('data-shot', secondShot!)
  await expect(page.getByTestId('entry-thumb')).toHaveCount(2)

  // A role by hand: the strip follows (HTF comes first).
  await page.getByTestId('shot-role').click()
  await page.getByRole('menu', { name: 'Role' }).getByRole('menuitemcheckbox', { name: 'HTF' }).click()
  await expect.poll(async () => (await shots()).find((shot) => shot.id === secondShot)?.role).toBe('htf')
  await expect(shown).toHaveAttribute('data-role', 'htf')
  await expect(page.getByTestId('entry-thumb').first()).toHaveAttribute('data-shot', secondShot!)
  await expect(page.getByTestId('entry-thumb').first()).toHaveAttribute('aria-pressed', 'true')

  // A caption, saved as he types.
  await page.getByTestId('shot-caption').click()
  await page.keyboard.type('daily bias, sell side below')
  await expect.poll(async () => (await shots()).find((shot) => shot.id === secondShot)?.caption).toBe('daily bias, sell side below')

  // ← → on the stage step through the pictures (HTF first), not the trades.
  await page.getByTestId('stage-frame').focus()
  await page.keyboard.press('ArrowRight')
  await expect(shown).toHaveAttribute('data-shot', firstShot!)
  await page.keyboard.press('ArrowLeft')
  await expect(shown).toHaveAttribute('data-shot', secondShot!)
  expect(await shownId(page)).toBe(id)

  // Full window (this replaces the 0.2.0 zoom): the caption names it; Esc leaves it and the page stays.
  await page.getByTestId('stage-full').click()
  await expect(page.getByTestId('entry-stage')).toHaveAttribute('data-full', 'true')
  await expect(page.getByRole('dialog', { name: 'HTF picture: daily bias, sell side below' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('entry-stage')).not.toHaveAttribute('data-full', 'true')
  await expect(entryPage(page)).toBeVisible()
  expect(await shownId(page)).toBe(id)

  // Remove, then the toast's Undo; Remove again, then Ctrl+Z.
  await page.getByTestId('shot-remove').click()
  await expect.poll(async () => (await shots()).length).toBe(1)
  await page.locator('.toast').filter({ hasText: 'Picture removed' }).getByRole('button', { name: 'Undo' }).click()
  await expect.poll(async () => (await shots()).map((shot) => shot.id)).toEqual([firstShot, secondShot])
  await page.locator(`[data-testid="entry-thumb"][data-shot="${secondShot}"]`).click()
  await page.getByTestId('shot-remove').click()
  await expect.poll(async () => (await shots()).length).toBe(1)
  await page.getByTestId('shot-role').focus()
  await page.keyboard.press('Control+z')
  await expect.poll(async () => (await shots()).length).toBe(2)

  // On an entry with a result, a picture arrives as After.
  await page.keyboard.press('Escape')
  const scored = theLast(await storedLog(app)).id
  await openById(page, scored)
  await page.getByTestId('entry-file').setInputFiles({ name: 'after.png', mimeType: 'image/png', buffer: makePng(320, 200, [90, 90, 160]) })
  await expect.poll(async () => (await storedEntry(app, scored)).data.shots.map((shot) => shot.role)).toEqual(['after'])
  // On a trade he only typed (said only, in no figure) the result is in his words: After as well.
  const typed = (await storedLog(app)).find((entry) => entry.data.rawText.startsWith('typed it myself'))!
  expect(typed.data.imported ?? null).toBeNull()
  await page.keyboard.press('Escape')
  await expect(entryPage(page)).toHaveCount(0)
  await openById(page, typed.id)
  await expect(page.getByTestId('entry-said-only')).toBeVisible()
  await page.getByTestId('entry-file').setInputFiles({ name: 'typed-after.png', mimeType: 'image/png', buffer: makePng(320, 200, [160, 90, 90]) })
  await expect.poll(async () => (await storedEntry(app, typed.id)).data.shots.map((shot) => shot.role)).toEqual(['after'])
})

// ---------------------------------------------------------------- his words

test('his words as typed (no Organized switch); editing them reads the words again as one undo step, keeping what was set by hand', async () => {
  const organized: EntryData = wordsEntry('ssl got swept, 5 min fvg + mss. felt calm', {
    day: FRIDAY,
    loggedAt: FRIDAY_MORNING + 60_000,
    writeUp: { tidy: 'SSL got swept, 5 min FVG + MSS. Felt calm.', wordsFixed: 2, sections: [{ heading: 'saw', sentences: ['SSL got swept, 5 min FVG + MSS.'] }, { heading: 'felt', sentences: ['Felt calm.'] }] }
  })
  const handSet: EntryData = wordsEntry('long at 6104 off the fvg', { day: FRIDAY, loggedAt: FRIDAY_MORNING + 120_000, instrument: 'ES' })
  const { app, page } = await withSample(() => [organized, handSet])
  const entries = await storedLog(app)
  const withWriteUp = entries.find((entry) => entry.data.rawText.startsWith('ssl got swept'))!.id
  const edited = entries.find((entry) => entry.data.rawText === 'long at 6104 off the fvg')!.id

  // His words exactly as typed, also on an entry that has a write-up: the Organized view is gone (DAY.md 1.5).
  await openById(page, withWriteUp)
  await expect(page.getByTestId('entry-words')).toHaveText('ssl got swept, 5 min fvg + mss. felt calm')
  await expect(page.getByRole('radiogroup', { name: 'Show your words' })).toHaveCount(0)
  await expect(page.getByTestId('entry-writeup')).toHaveCount(0)
  await page.keyboard.press('Escape')

  // Editing: new facts appear, the instrument he set by hand stays.
  await openById(page, edited)
  const before = await storedEntry(app, edited)
  expect(before.data.direction).toBeNull()
  await page.getByTestId('entry-words').click()
  const box = page.getByTestId('entry-words-input')
  await expect(box).toBeFocused()
  await page.keyboard.press('Control+End')
  await page.keyboard.type(', stop 6096. hit tp at 6120')
  await page.keyboard.press('Tab')
  await expect.poll(async () => (await storedEntry(app, edited)).data.rawText).toBe('long at 6104 off the fvg, stop 6096. hit tp at 6120')
  // The words are stored first, on their own, and what they say a moment later.
  await expect.poll(async () => (await storedEntry(app, edited)).data.stopPrice).toBe(609600)
  const after = (await storedEntry(app, edited)).data
  expect(after.instrument).toBe('ES')
  expect(after.origins.instrument).toBeUndefined()
  expect(after.direction).toBe('long')
  expect(after.stopPrice).toBe(609600)
  expect(after.reader.applied.length).toBeGreaterThan(0)
  for (const key of after.reader.applied) expect(after.reader.spans[key]?.length ?? 0).toBeGreaterThan(0)
  expect(after.reader.applied.some((key) => key.startsWith('instrument'))).toBe(false)
  await expect(page.getByTestId('entry-words-line')).toContainText('from your words')
  await expect(page.getByTestId('trade-stopPrice')).toHaveText('6096.00')

  // One Ctrl+Z takes the words and the reading back together.
  await page.getByTestId('entry-edit-words').focus()
  await page.keyboard.press('Control+z')
  await expect.poll(async () => (await storedEntry(app, edited)).data.rawText).toBe('long at 6104 off the fvg')
  const undone = (await storedEntry(app, edited)).data
  expect(undone.stopPrice).toBeNull()
  expect(undone.direction).toBeNull()
  await expect(page.getByTestId('entry-words')).toHaveText('long at 6104 off the fvg')
})

test('an entry with only a picture, and one with only words', async () => {
  const { app, page } = await withSample(
    (pictures) => [
      blankEntry({ day: FRIDAY, loggedAt: FRIDAY_MORNING + 60_000, shots: [{ id: 'only-shot', attachmentId: pictures[0]!, role: 'entry', caption: '', width: 320, height: 200 }] }),
      wordsEntry('just words, nothing else', { day: FRIDAY, loggedAt: FRIDAY_MORNING + 120_000 })
    ],
    { pictures: 1 }
  )
  const entries = await storedLog(app)
  const picture = entries.find((entry) => entry.data.shots.some((shot) => shot.id === 'only-shot'))!.id
  const words = entries.find((entry) => entry.data.rawText === 'just words, nothing else')!.id

  await openById(page, picture)
  await expect(page.getByTestId('entry-shot')).toBeVisible()
  await expect(page.getByTestId('entry-words')).toHaveCount(0)
  await expect(page.getByTestId('entry-add-words')).toBeVisible()
  await expect(page.getByTestId('entry-title')).toHaveText('Fri Nov 27')
  // "+ Add words" opens an empty box; leaving it empty saves nothing.
  await page.getByTestId('entry-add-words').click()
  await expect(page.getByTestId('entry-words-input')).toBeFocused()
  await page.keyboard.type('swept the low first')
  await page.keyboard.press('Tab')
  await expect.poll(async () => (await storedEntry(app, picture)).data.rawText).toBe('swept the low first')
  await page.keyboard.press('Escape')

  await openById(page, words)
  await expect(page.getByTestId('entry-words')).toHaveText('just words, nothing else')
  await expect(page.getByTestId('entry-shot')).toHaveCount(0)
  await expect(page.getByTestId('entry-add-picture')).toBeVisible()
  await expect(page.getByTestId('entry-net')).toHaveCount(0)
})

// ---------------------------------------------------------------- the legs editor

test('legs: Skipped leaves the net, a stepper, the All row, a total shared by size to the cent, fees, a typed net wins, a group, Same as last time', async () => {
  const { app, page } = await withSample()
  const id = theLast(await storedLog(app)).id
  await openById(page, id)
  await openLegs(page)
  const legs = async () => (await storedEntry(app, id)).data.legs
  const config = (await storedConfig(app)) as JournalConfig
  const net = async () => entryNet((await storedEntry(app, id)).data, { config }).cents

  expect(await net()).toBe(-25000)
  // Skipped: the PA leaves the net.
  await legRow(page, 'acct-apex-pa').getByTestId('leg-status').click()
  await page.getByRole('menu', { name: 'Apex PA' }).getByRole('menuitemcheckbox', { name: 'Skipped' }).click()
  await expect.poll(async () => (await legs()).find((leg) => leg.accountId === 'acct-apex-pa')?.status).toBe('skipped')
  await expect.poll(net).toBe(-20000)
  await expect(page.getByTestId('legs-total')).toHaveText('2 accounts × 2 NQ · −\u2060$200 · 1 skipped')

  // A stepper puts Topstep on, typing sets its size.
  await legRow(page, 'acct-ts-50k').getByRole('button', { name: 'More contracts on Topstep 50k' }).click()
  await expect.poll(async () => (await legs()).find((leg) => leg.accountId === 'acct-ts-50k')?.contracts).toBe(1)
  await legRow(page, 'acct-ts-50k').getByRole('textbox', { name: 'Contracts on Topstep 50k' }).fill('3')
  await legRow(page, 'acct-ts-50k').getByRole('textbox', { name: 'Contracts on Topstep 50k' }).press('Enter')
  await expect.poll(async () => (await legs()).find((leg) => leg.accountId === 'acct-ts-50k')?.contracts).toBe(3)

  // The All row: every leg one size, every leg taken.
  const all = page.getByTestId('legs-all')
  await all.getByRole('textbox', { name: 'Contracts on every account' }).fill('2')
  await all.getByRole('textbox', { name: 'Contracts on every account' }).press('Enter')
  await expect.poll(async () => (await legs()).map((leg) => leg.contracts)).toEqual([2, 2, 2, 2])
  await all.getByTestId('legs-all-status').click()
  await page.getByRole('menu', { name: 'Every account' }).getByRole('menuitemcheckbox', { name: 'Taken' }).click()
  await expect.poll(async () => (await legs()).every((leg) => leg.status === 'taken')).toBe(true)

  // A total typed on the All row is shared by size, exactly.
  await legRow(page, 'acct-apex-pa').getByRole('button', { name: 'Fewer contracts on Apex PA' }).click()
  await expect.poll(async () => (await legs()).find((leg) => leg.accountId === 'acct-apex-pa')?.contracts).toBe(1)
  await all.getByTestId('legs-all-net').fill('1000.01')
  await all.getByTestId('legs-all-net').press('Enter')
  await expect.poll(async () => (await legs()).reduce((sum, leg) => sum + (leg.netCents ?? 0), 0)).toBe(100001)
  const shared = await legs()
  expect(shared.every((leg) => leg.netFrom === 'split')).toBe(true)
  expect(shared.map((leg) => leg.netCents)).toEqual([28572, 28572, 14286, 28571])
  await expect(page.getByTestId('leg-split')).toHaveCount(4)
  expect(await net()).toBe(100001)

  // A size changed shares out again; the parts still add up.
  await legRow(page, 'acct-apex-pa').getByRole('button', { name: 'More contracts on Apex PA' }).click()
  await expect.poll(async () => (await legs()).map((leg) => leg.netCents)).toEqual([25001, 25000, 25000, 25000])

  // A net typed on one leg wins and is no longer "split by size".
  await legRow(page, 'acct-apex-e1').getByTestId('leg-net').fill('500')
  await legRow(page, 'acct-apex-e1').getByTestId('leg-net').press('Enter')
  await expect.poll(async () => (await legs()).find((leg) => leg.accountId === 'acct-apex-e1')?.netFrom).toBe('typed')
  expect((await legs()).find((leg) => leg.accountId === 'acct-apex-e1')?.netCents).toBe(50000)
  await expect(page.getByTestId('leg-split')).toHaveCount(3)

  // Fees on each account, from the All row; one leg's own fees.
  await all.getByTestId('legs-all-fees').fill('4.12')
  await all.getByTestId('legs-all-fees').press('Enter')
  await expect.poll(async () => (await legs()).map((leg) => leg.feesCents)).toEqual([412, 412, 412, 412])
  await legRow(page, 'acct-ts-50k').getByTestId('leg-fees').fill('')
  await legRow(page, 'acct-ts-50k').getByTestId('leg-fees').press('Enter')
  await expect.poll(async () => (await legs()).find((leg) => leg.accountId === 'acct-ts-50k')?.feesCents).toBeNull()
  await expect(page.getByTestId('legs-total')).toContainText('fees $12.36')

  // A group comes off with one click, and goes back on with its sizes.
  const apex = page.locator('[data-testid="legs-group"][data-group="group-apex"]')
  await expect(apex).toHaveAttribute('aria-pressed', 'true')
  await apex.click()
  await expect.poll(async () => (await legs()).map((leg) => leg.accountId)).toEqual(['acct-ts-50k'])
  await apex.click()
  await expect.poll(async () => (await legs()).map((leg) => [leg.accountId, leg.contracts])).toEqual([
    ['acct-ts-50k', 2],
    ['acct-apex-e1', 2],
    ['acct-apex-e2', 2],
    ['acct-apex-pa', 1]
  ])
  // Archived accounts are not offered.
  await expect(page.getByTestId('leg-row')).toHaveCount(5)

  // Same as last time, on an entry without accounts: the accounts and sizes of the one before.
  await page.keyboard.press('Escape')
  const entries = await storedLog(app)
  const words = entries.find((entry) => entry.data.rawText.startsWith('slept like 4 hours'))!
  await openById(page, words.id)
  // Words alone show no rows of numbers until asked ("Add a detail" is gone: DAY.md 5.4); then Accounts opens the editor.
  await expect(page.getByTestId('fact-legs-toggle')).toHaveCount(0)
  await page.getByTestId('trade-add-numbers').click()
  await page.getByTestId('fact-legs-toggle').click()
  await expect(page.getByTestId('legs-editor')).toBeVisible()
  await page.getByTestId('legs-same').click()
  const earlier = entries.filter((entry) => entry.id !== words.id && entry.data.legs.length > 0 && entry.data.loggedAt <= words.data.loggedAt).sort((a, b) => b.data.loggedAt - a.data.loggedAt)[0]!
  await expect.poll(async () => (await storedEntry(app, words.id)).data.legs.map((leg) => leg.accountId)).toEqual(earlier.data.legs.map((leg) => leg.accountId))
  expect((await storedEntry(app, words.id)).data.legs.every((leg) => leg.netCents === null && leg.status === 'taken')).toBe(true)
})

test('Name them: the accounts and a group are made, the counted leg becomes named legs that add up, and one Ctrl+Z takes all of it back', async () => {
  const counted = blankEntry({ day: FRIDAY, loggedAt: FRIDAY_MORNING + 60_000, rawText: 'up 1400 across 3 evals', instrument: 'NQ', legs: [legOf(null, 140000, { unnamed: { count: 3, kind: 'evaluation', firm: 'Apex' }, contracts: 2 })] })
  const { app, page } = await withSample(() => [counted])
  const id = (await storedLog(app)).find((entry) => entry.data.rawText === 'up 1400 across 3 evals')!.id
  const accountsBefore = (await storedConfig(app)).accounts.length
  await openById(page, id)
  await openLegs(page)
  const row = page.locator('[data-testid="leg-row"][data-account=""]')
  await expect(row).toContainText('3 Apex evals, not named')
  await row.getByTestId('leg-name-them').click()
  const form = page.getByTestId('legs-name-form')
  await expect(form.getByTestId('legs-name')).toHaveCount(3)
  expect(await form.getByTestId('legs-name').evaluateAll((inputs) => inputs.map((input) => (input as HTMLInputElement).value))).toEqual(['Eval 1', 'Eval 2', 'Eval 3'])
  await expect(form.getByTestId('legs-name-firm')).toHaveValue('Apex')
  await expect(form.getByTestId('legs-name-group')).toBeChecked()
  // The kind is a small menu like the statuses, not a native select; the names follow it until he types one.
  const kind = form.getByTestId('legs-name-kind')
  await expect(kind).toHaveAccessibleName('Kind: Eval')
  await kind.click()
  await page.getByRole('menu', { name: 'Kind' }).getByRole('menuitemcheckbox', { name: 'Funded account' }).click()
  await expect(kind).toHaveAccessibleName('Kind: Funded account')
  await expect(kind).toBeFocused()
  await kind.click()
  await page.getByRole('menu', { name: 'Kind' }).getByRole('menuitemcheckbox', { name: 'Eval' }).click()
  await expect(kind).toHaveText('Eval')
  expect(await form.getByTestId('legs-name').evaluateAll((inputs) => inputs.map((input) => (input as HTMLInputElement).value))).toEqual(['Eval 1', 'Eval 2', 'Eval 3'])
  await form.getByTestId('legs-name').nth(2).fill('Apex Eval 3')
  await form.getByTestId('legs-name-save').click()

  await expect.poll(async () => (await storedConfig(app)).accounts.length).toBe(accountsBefore + 3)
  const config = await storedConfig(app)
  const made = config.accounts.slice(-3)
  expect(made.map((account) => [account.name, account.firm, account.kind])).toEqual([
    ['Eval 1', 'Apex', 'evaluation'],
    ['Eval 2', 'Apex', 'evaluation'],
    ['Apex Eval 3', 'Apex', 'evaluation']
  ])
  expect(config.groups.find((group) => group.name === 'Apex evals')?.members).toEqual(made.map((account) => ({ accountId: account.id, contracts: 2 })))
  await expect.poll(async () => (await storedEntry(app, id)).data.legs.map((leg) => leg.accountId)).toEqual(made.map((account) => account.id))
  const legs = (await storedEntry(app, id)).data.legs
  expect(legs.reduce((sum, leg) => sum + leg.netCents!, 0)).toBe(140000)
  expect(legs.every((leg) => leg.netFrom === 'split' && leg.contracts === 2)).toBe(true)
  await expect(page.getByTestId('leg-split')).toHaveCount(3)

  // One Ctrl+Z: the counted leg is back and the new accounts and group are gone.
  await page.keyboard.press('Control+z')
  await expect.poll(async () => (await storedEntry(app, id)).data.legs.map((leg) => leg.unnamed?.count ?? null)).toEqual([3])
  await expect.poll(async () => (await storedConfig(app)).accounts.length).toBe(accountsBefore)
  expect((await storedConfig(app)).groups.some((group) => group.name === 'Apex evals')).toBe(false)
  expect((await storedEntry(app, id)).data.legs[0]!.netCents).toBe(140000)
})

// ---------------------------------------------------------------- saving

test('a write that fails says Not saved, calmly; Try again saves what he had done', async () => {
  const { app, page } = await withSample()
  const id = theLast(await storedLog(app)).id
  await openById(page, id)
  await expect(page.getByTestId('entry-saved')).toHaveText('Saved')
  await failSaves(app, true)
  await page.getByTestId('entry-model').click()
  await expect(page.getByTestId('entry-saved')).toHaveAttribute('data-state', 'failed')
  await expect(page.getByTestId('entry-saved')).toContainText('Not saved')
  expect((await storedEntry(app, id)).data.review.model).toBe(false)
  // Never in the colour of an error.
  const colours = await page.getByTestId('entry-saved').evaluate((element) => {
    const probe = document.createElement('span')
    probe.style.color = 'var(--danger)'
    document.body.append(probe)
    const danger = getComputedStyle(probe).color
    probe.remove()
    return { danger, shown: getComputedStyle(element).color }
  })
  expect(colours.shown).not.toBe(colours.danger)
  await failSaves(app, false)
  // The app tries again by itself as well, and may have been quicker: then there is nothing left to press.
  await page.getByTestId('entry-retry').click({ timeout: 2000 }).catch(() => undefined)
  await expect.poll(async () => (await storedEntry(app, id)).data.review.model).toBe(true)
  await expect(page.getByTestId('entry-saved')).toHaveText('Saved')
  await expect(page.getByTestId('entry-model')).toHaveAttribute('aria-pressed', 'true')
})

// ---------------------------------------------------------------- widths, themes, keyboard

test('1280, 680 and 420 px: nothing scrolls sideways, with 200 legs, a 20,000 character paragraph and a long caption; from 900 px the numbers sit beside the stage', async () => {
  const long = blankEntry({
    day: FRIDAY,
    loggedAt: FRIDAY_MORNING + 60_000,
    rawText: `${'swept the asia low then the london low then waited for the 5m fvg, '.repeat(290)}done`.slice(0, 20000),
    legs: Array.from({ length: 200 }, (_, index) => legOf(null, 1000 + index, { unnamed: { count: 1, kind: 'evaluation', firm: `Firm with a rather long name ${index}` }, contracts: 1 }))
  })
  const { app, page } = await withSample((pictures) => [{ ...long, shots: [{ id: 'wide', attachmentId: pictures[0]!, role: 'entry', caption: 'a caption that goes on and on '.repeat(9).trim(), width: 320, height: 200 }] }], { pictures: 1 })
  const id = (await storedLog(app)).find((entry) => entry.data.legs.length === 200)!.id
  await openById(page, id)
  await openLegs(page)
  await expect(page.getByTestId('leg-row')).toHaveCount(205)

  await setWindowSize(app, page, 1280, 900)
  const side = await page.getByTestId('trade-numbers').boundingBox()
  const main = await page.getByTestId('entry-shot').boundingBox()
  expect(side!.x).toBeGreaterThan(main!.x + main!.width - 1)
  expect(await noSidewaysScroll(page)).toEqual([])
  for (const width of [680, 420]) {
    await setWindowSize(app, page, width, 900)
    const below = await page.getByTestId('trade-numbers').boundingBox()
    const above = await page.getByTestId('entry-shot').boundingBox()
    expect(below!.y, `${width}: one column`).toBeGreaterThan(above!.y + above!.height - 1)
    expect(await noSidewaysScroll(page), `${width} px`).toEqual([])
  }
  // The sample's own last entry, at the narrowest, with its legs open.
  await page.keyboard.press('Escape')
  await openById(page, theLast(await storedLog(app)).id)
  await openLegs(page)
  expect(await noSidewaysScroll(page)).toEqual([])
})

test('the three themes: the page is drawn from the theme’s tokens: the money in the loss ink, every other figure in ink', async () => {
  const { app, page } = await withSample()
  await openById(page, theLast(await storedLog(app)).id)
  await openLegs(page)
  for (const theme of ['Charcoal', 'Midnight', 'Paper'] as const) {
    await page.keyboard.press('Control+,')
    await page.getByRole('radiogroup', { name: 'Theme' }).getByRole('radio', { name: theme }).click()
    await page.keyboard.press('Escape')
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme.toLowerCase())
    await expect(entryPage(page)).toBeVisible()
    const seen = await page.evaluate(() => {
      const token = (name: string): string => {
        const probe = document.createElement('span')
        probe.style.color = `var(${name})`
        document.body.append(probe)
        const value = getComputedStyle(probe).color
        probe.remove()
        return value
      }
      const color = (selector: string): string => getComputedStyle(document.querySelector(selector)!).color
      return { ink: token('--ink'), soft: token('--ink-soft'), loss: token('--loss-ink'), title: color('[data-testid="entry-title"]'), net: color('[data-testid="entry-net"] .money-figure'), r: color('[data-testid="entry-r"]'), price: color('[data-testid="trade-entryMin"]'), total: color('[data-testid="legs-total"]') }
    })
    expect(seen.title, theme).toBe(seen.soft)
    // DAY.md 2.4: a result in money is coloured (this replaces "figures stay in ink").
    expect(seen.net, theme).toBe(seen.loss)
    expect(seen.r, theme).toBe(seen.ink)
    expect(seen.price, theme).toBe(seen.ink)
    expect(seen.total, theme).toBe(seen.ink)
  }
})

test('the keyboard alone: open from the list, the model example, the legs editor, a stepper, the menu, Alt+→, and back', async () => {
  const { app, page } = await withSample()
  const order = await rowIds(page)
  // Into the list, then Enter.
  await logRows(page).first().click()
  await page.keyboard.press('Escape')
  await expect(entryPage(page)).toHaveCount(0)
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Enter')
  await expect(entryPage(page)).toBeVisible()
  const id = (await shownId(page))!
  expect(id).toBe(order[1])

  const tabTo = async (matches: (element: { testId: string | null; label: string | null }) => boolean, most = 90): Promise<void> => {
    for (let n = 0; n < most; n++) {
      await page.keyboard.press('Tab')
      const at = await page.evaluate(() => ({ testId: document.activeElement?.getAttribute('data-testid') ?? null, label: document.activeElement?.getAttribute('aria-label') ?? null }))
      if (matches(at)) return
    }
    throw new Error('not reached by Tab')
  }
  await tabTo((at) => at.testId === 'fact-legs-toggle')
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('legs-editor')).toBeVisible()
  await tabTo((at) => at.label === 'More contracts on Personal')
  await page.keyboard.press('Enter')
  await expect.poll(async () => (await storedEntry(app, id)).data.legs.some((leg) => leg.accountId === 'acct-own')).toBe(true)
  await tabTo((at) => at.testId === 'entry-model')
  await page.keyboard.press('Space')
  await expect.poll(async () => (await storedEntry(app, id)).data.review.model).toBe(true)
  // The menu by keyboard: Esc closes it and gives the keyboard back.
  await page.getByTestId('entry-menu').focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('menu', { name: 'Trade' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('menu', { name: 'Trade' })).toHaveCount(0)
  await expect(page.getByTestId('entry-menu')).toBeFocused()
  // Alt+→ from a button walks to the next trade of the day (the row above in the list, which is newest first).
  await page.keyboard.press('Alt+ArrowRight')
  await expect.poll(() => shownId(page)).toBe(order[0])
  await page.keyboard.press('Escape')
  await expect(entryPage(page)).toHaveCount(0)
  await expect(page.getByTestId('log')).toBeVisible()
})

test('a caption typed after another change is never taken back under that change’s name: Ctrl+Z takes the caption first', async () => {
  const { app, page } = await withSample(
    (pictures) => [blankEntry({ day: FRIDAY, loggedAt: FRIDAY_MORNING + 60_000, rawText: 'one chart', shots: [{ id: 'cap-shot', attachmentId: pictures[0]!, role: 'entry', caption: '', width: 320, height: 200 }] })],
    { pictures: 1 }
  )
  const id = (await storedLog(app)).find((entry) => entry.data.rawText === 'one chart')!.id
  await openById(page, id)
  await page.getByTestId('entry-star').click()
  await expect.poll(async () => typeof (await storedEntry(app, id)).data.starredAt).toBe('number')
  await page.getByTestId('shot-caption').click()
  await page.keyboard.type('entry on the 5m fvg retest')
  await expect.poll(async () => (await storedEntry(app, id)).data.shots[0]!.caption).toBe('entry on the 5m fvg retest')
  await entryPage(page).locator('.page-scroll').click({ position: { x: 5, y: 5 } })
  await page.keyboard.press('Control+z')
  await expect.poll(async () => (await storedEntry(app, id)).data.shots[0]!.caption).toBe('')
  expect(typeof (await storedEntry(app, id)).data.starredAt).toBe('number')
  await page.keyboard.press('Control+z')
  await expect.poll(async () => (await storedEntry(app, id)).data.starredAt ?? null).toBeNull()
})

test('Esc in the Name them form closes the form only; the page stays and nothing is made', async () => {
  const counted = blankEntry({ day: FRIDAY, loggedAt: FRIDAY_MORNING + 60_000, rawText: 'up 1400 across 3 evals', instrument: 'NQ', legs: [legOf(null, 140000, { unnamed: { count: 3, kind: 'evaluation', firm: 'Apex' }, contracts: 2 })] })
  const { app, page } = await withSample(() => [counted])
  const id = (await storedLog(app)).find((entry) => entry.data.rawText === 'up 1400 across 3 evals')!.id
  const accountsBefore = (await storedConfig(app)).accounts.length
  await openById(page, id)
  await openLegs(page)
  await page.locator('[data-testid="leg-row"][data-account=""]').getByTestId('leg-name-them').click()
  await expect(page.getByTestId('legs-name')).toHaveCount(3)
  await page.getByTestId('legs-name').first().fill('Apex 1')
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('legs-name-form')).toHaveCount(0)
  await expect(entryPage(page)).toBeVisible()
  await expect(page.getByTestId('legs-editor')).toBeVisible()
  expect((await storedConfig(app)).accounts.length).toBe(accountsBefore)
})
