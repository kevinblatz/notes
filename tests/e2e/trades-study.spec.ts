/**
 * Study, side by side, the look-alike line and the links between notes and trades (spec 6.7,
 * 6.9, 4.2), on the sample journal (trades-seed.ts) with "today" pinned to Friday 27 November.
 *
 * What is asserted is what he sees AND what is stored: the look-alike line is similar.ts's own
 * sentence, compare's "In common" / "Only here" are similarity's facts in words, the player holds
 * the result back until the reveal and stores each answer as it is given, a note logged as a
 * trade is linked and left untouched. Then the budgets: nothing left running, no sideways scroll
 * from 1280 to 420 px, the three themes, and the keyboard alone.
 */
import { randomUUID } from 'node:crypto'
import type { ElectronApplication, Page } from '@playwright/test'
import { compareWhen } from '@shared/trades/query'
import { findLookAlikes, lookAlikeLine } from '@shared/trades/similar'
import type { Entry, EntryData, JournalConfig, Shot } from '@shared/trades/types'
import { compareFacts, doorsOf, howItWent, starredOf } from '../../src/renderer/src/trades/study/model'
import { expect, test } from './fixtures'
import { makePng, storedNotes } from './helpers'
import { launch, removeDataDir, setWindowSize, type Launched } from './launch'
import { blankEntry, dayRecord, FRIDAY, FRIDAY_MORNING, fromFile, legOf, logRows, noSidewaysScroll, openTrades, seedJournal, storedConfig, storedLog, type JournalHandle } from './trades-helpers'
import { sampleConfig, sampleEntries } from './trades-seed'

interface Handle extends JournalHandle {
  setNow: (ms: number) => void
  library: JournalHandle['library'] & {
    importImage: (input: unknown) => { id: string }
    db: { createNote: (input: unknown, extra?: Record<string, unknown>) => unknown }
  }
}

const SIZE = { width: 1280, height: 900 }
const live: Launched[] = []
const dirs = new Set<string>()

test.afterEach(async () => {
  for (const ctx of live.splice(0)) await ctx.quit()
  for (const dir of dirs) removeDataDir(dir)
  dirs.clear()
})

const setNow = (app: ElectronApplication, ms: number): Promise<void> => app.evaluate((_electron, at) => (globalThis as unknown as { __tnTest: Handle }).__tnTest.setNow(at), ms)

const NOTE_TRADE_ID = randomUUID()
const NOTE_PLAN_ID = randomUUID()
const NOTE_LOG_ID = randomUUID()
const NOTE_TRADE_TEXT = 'mnq short at 21500 stop 21520 off the 5m fvg after the sweep of the london high, out at 21460 for +2r'

const paragraph = (text: string) => ({ type: 'paragraph', content: [{ type: 'text', text }] })

/** Pictures (flat colours), the notes, and the sample journal with one more trade at its start. */
async function seed(app: ElectronApplication): Promise<{ extraId: string }> {
  const pngs = [makePng(320, 200, [70, 120, 150]), makePng(320, 200, [150, 110, 70])].map((png) => png.toString('base64'))
  const [before, after] = await app.evaluate((_electron, list) => {
    const { library } = (globalThis as unknown as { __tnTest: Handle }).__tnTest
    return list.map((b64, index) => library.importImage({ bytes: new Uint8Array(Buffer.from(b64, 'base64')), name: `chart-${index}.png`, width: 320, height: 200, preview: null }).id)
  }, pngs)
  await app.evaluate(
    (_electron, notes) => {
      const { library } = (globalThis as unknown as { __tnTest: Handle }).__tnTest
      for (const note of notes) library.db.createNote({ id: note.id, title: note.title, content: { type: 'doc', content: note.content }, tags: [], placement: { kind: 'row', index: 0 } }, note.extra)
    },
    [
      { id: NOTE_LOG_ID, title: 'Session log', content: [paragraph('Asia range tight, London swept the highs. Waiting for NY.')], extra: { sessionLog: FRIDAY } },
      { id: NOTE_PLAN_ID, title: 'My plan for the open', content: [paragraph('Only the 5m FVG after a sweep. Nothing at lunch.')], extra: {} },
      { id: NOTE_TRADE_ID, title: null, content: [paragraph(NOTE_TRADE_TEXT)], extra: {} }
    ]
  )
  const shots: Shot[] = [
    { id: randomUUID(), attachmentId: before!, role: 'before', caption: 'the sweep', width: 320, height: 200 },
    { id: randomUUID(), attachmentId: after!, role: 'after', caption: 'where it went', width: 320, height: 200 }
  ]
  // The oldest entry of all: not looked at yet, one rule answered and one left open, a before and an after
  // picture. His copier's file brought it, so it has a result to hold back and reveal.
  const extra: EntryData = fromFile(blankEntry({
    day: '2026-10-16',
    loggedAt: Date.UTC(2026, 9, 16, 14, 40),
    entryMin: 9 * 60 + 50,
    instrument: 'MES',
    direction: 'long',
    setup: 'silver-bullet',
    r: 150,
    legs: [legOf('acct-apex-e1', 30_000)],
    rules: [
      { ruleId: 'sweep-first', text: 'Liquidity swept first', answer: 'followed' },
      { ruleId: 'killzone', text: 'Waited for the killzone', answer: null }
    ],
    shots,
    rawText: 'ssl swept before the open and price came back into the 5m fvg. took the long on mes. tp hit for +1.5r. felt calm the whole time'
  }))
  const config = await storedConfig(app)
  const ids = await seedJournal(app, [extra, ...sampleEntries()], { ...sampleConfig(), profile: { ...config.profile, name: 'Sam', trackRules: true } })
  return { extraId: ids[0]! }
}

/** The sample journal and the notes, the window started on them, the Trades tab open. */
async function withSample(size = SIZE): Promise<Launched & { extraId: string }> {
  const first = await launch({ size })
  dirs.add(first.dataDir)
  const { extraId } = await seed(first.app)
  await first.quit()
  // Started again so the board loads the notes made behind its back.
  const ctx = await launch({ size, dataDir: first.dataDir })
  live.push(ctx)
  await setNow(ctx.app, FRIDAY_MORNING)
  await openTrades(ctx.page)
  await expect(logRows(ctx.page).first()).toBeVisible()
  return { ...ctx, extraId }
}

const view = (page: Page, key: 'log' | 'study'): Promise<void> => page.getByTestId(`trades-tab-${key}`).click()
const player = (page: Page) => page.getByTestId('study-player')
const card = (page: Page) => player(page).locator('.study-card')
/** The keyboard on the page itself (nothing inside it focused), as after it opens. */
const focusPage = (page: Page): Promise<void> => page.locator('.trades-page').focus()
const shownId = (page: Page): Promise<string | null> => card(page).getAttribute('data-entry')
const storedEntry = async (app: ElectronApplication, id: string): Promise<Entry> => (await storedLog(app)).find((entry) => entry.id === id)!
const journalConfig = async (app: ElectronApplication): Promise<JournalConfig> => storedConfig(app)
const oldestFirst = (entries: Entry[], zone: string): Entry[] => [...entries].sort((a, b) => compareWhen(a, b, zone))

async function openById(page: Page, id: string): Promise<void> {
  await page.locator(`[data-testid="log-row"][data-id="${id}"]`).click()
  await expect(page.getByTestId('entry-page')).toBeVisible()
  await expect(page.getByTestId('entry-page').locator('.entry')).toHaveAttribute('data-entry', id)
}

/** Friday's first trade and what similar.ts says it looks like, worked out from what is stored. */
async function fridayFirst(app: ElectronApplication) {
  const entries = await storedLog(app)
  const config = await journalConfig(app)
  const friday = oldestFirst(
    entries.filter((entry) => entry.data.day === FRIDAY),
    config.profile.timeZone
  )[0]!
  const found = findLookAlikes(friday, entries, config)
  return { entries, config, friday, found }
}

// ---------------------------------------------------------------- the look-alike line and compare

test('Friday’s first trade looks like Thursday 19 November; Side by side pins it against the look-alikes, In common and Only here are similarity’s', async () => {
  const { app, page } = await withSample()
  const { config, friday, found } = await fridayFirst(app)
  expect(found.length).toBeGreaterThan(1)
  expect(found[0]!.entry.data.day).toBe('2026-11-19')

  await openById(page, friday.id)
  const line = page.getByTestId('entry-page').getByTestId('look-alike')
  await expect(line).toBeVisible()
  await expect(line.locator('.look-alike-text')).toHaveText(`${lookAlikeLine(friday, found[0]!, config, 'money')} And ${found.length - 1} more like this.`)
  await expect(line).toContainText('Sam, this looks like your trade from Thu Nov 19')
  // That day's result, in dollars, from math.ts.
  const thursday = howItWent(found[0]!.entry.data, config, { type: 'all' }, 'money')
  expect(thursday.figure).not.toBeNull()
  await expect(line).toContainText(`That one: ${thursday.figure}`)
  await expect(line).toContainText(`And ${found.length - 1} more like this.`)

  await line.getByRole('button', { name: 'Side by side' }).click()
  const compare = page.getByTestId('compare')
  await expect(compare).toBeVisible()
  await expect(compare.getByTestId('compare-left')).toHaveAttribute('data-entry', friday.id)
  await expect(compare.getByTestId('compare-right')).toHaveAttribute('data-entry', found[0]!.entry.id)
  const facts = compareFacts(friday, found[0]!.entry, config)
  await expect(compare.getByTestId('compare-common').locator('.compare-facts')).toHaveText(facts.common.join(' · '))
  await expect(compare.getByTestId('compare-left-only').locator('.compare-facts')).toHaveText(facts.onlyLeft.length > 0 ? facts.onlyLeft.join(' · ') : 'Nothing else')
  await expect(compare.getByTestId('compare-right-only').locator('.compare-facts')).toHaveText(facts.onlyRight.length > 0 ? facts.onlyRight.join(' · ') : 'Nothing else')
  // Words, never a score.
  await expect(compare).not.toContainText('%')
  await expect(compare.locator('.page-position .num')).toHaveText(`1 of ${found.length}`)

  // → flips the right side to the next look-alike; the pinned one stays.
  await compare.focus()
  await page.keyboard.press('ArrowRight')
  await expect(compare.getByTestId('compare-right')).toHaveAttribute('data-entry', found[1]!.entry.id)
  await expect(compare.getByTestId('compare-left')).toHaveAttribute('data-entry', friday.id)
  await expect(compare.getByTestId('compare-common').locator('.compare-facts')).toHaveText(compareFacts(friday, found[1]!.entry, config).common.join(' · ') || 'Nothing in particular')
  await page.keyboard.press('ArrowLeft')
  await expect(compare.getByTestId('compare-right')).toHaveAttribute('data-entry', found[0]!.entry.id)

  // Each side opens its entry page; Back returns to the comparison.
  await compare.getByTestId('compare-right').locator('.compare-open').click()
  await expect(page.getByTestId('entry-page').locator('.entry')).toHaveAttribute('data-entry', found[0]!.entry.id)
  await page.keyboard.press('Escape')
  await expect(compare).toBeVisible()

  // $ | R: no dollar figure in compare, nor in the line.
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('entry-page')).toHaveCount(0)
  await page.getByRole('radiogroup', { name: 'Results in dollars or R' }).getByRole('radio', { name: 'R' }).click()
  await openById(page, friday.id)
  await expect(line).not.toContainText('$')
  await expect(line).toContainText(`That one: ${howItWent(found[0]!.entry.data, config, { type: 'all' }, 'r').figure}`)
  await line.getByRole('button', { name: 'Side by side' }).click()
  await expect(compare.getByTestId('compare-left-result')).toBeVisible()
  await expect(compare).not.toContainText('$')
})

test('side by side reads straight across: a side with no picture keeps a frame as tall as the other’s, and shared rows sit on one line', async () => {
  const ctx = await launch({ size: { width: 1400, height: 900 } })
  live.push(ctx)
  dirs.add(ctx.dataDir)
  const { app, page } = ctx
  const png = makePng(800, 500, [70, 120, 150]).toString('base64')
  const attachmentId = await app.evaluate((_electron, b64) => {
    const { library } = (globalThis as unknown as { __tnTest: Handle }).__tnTest
    return library.importImage({ bytes: new Uint8Array(Buffer.from(b64, 'base64')), name: 'chart.png', width: 800, height: 500, preview: null }).id
  }, png)
  // Friday's first trade gets a picture; the look-alikes it is compared with have none.
  const entries = sampleEntries()
  const first = entries.filter((data) => data.day === FRIDAY).sort((a, b) => (a.entryMin ?? 0) - (b.entryMin ?? 0))[0]!
  first.shots = [{ id: randomUUID(), attachmentId, role: 'entry', caption: '', width: 800, height: 500 }]
  await seedJournal(app, entries, sampleConfig())
  await setNow(app, FRIDAY_MORNING)
  await openTrades(page)
  const { friday } = await fridayFirst(app)
  await openById(page, friday.id)
  await page.getByTestId('entry-page').getByTestId('look-alike').getByRole('button', { name: 'Side by side' }).click()
  const compare = page.getByTestId('compare')
  const left = compare.getByTestId('compare-left')
  const right = compare.getByTestId('compare-right')
  await expect(left.locator('.compare-shot img')).toBeVisible()
  await expect(right.locator('.compare-no-shot')).toHaveText('No picture on this one')

  const box = async (locator: ReturnType<Page['locator']>) => (await locator.boundingBox())!
  await expect.poll(async () => (await box(left.locator('.compare-shot'))).height).toBeGreaterThan(200)
  // Both frames are measured in one go, once the picture is in: two separate measurements can
  // straddle a layout pass (seen once on Windows CI as 1.3 px between them).
  const frames = () =>
    compare.evaluate((root) => {
      const shot = root.querySelector('[data-testid="compare-left"] .compare-shot')!
      const frame = root.querySelector('[data-testid="compare-right"] .compare-no-shot')!
      const img = shot.querySelector('img')
      const [a, b] = [shot.getBoundingClientRect(), frame.getBoundingClientRect()]
      return { loaded: img !== null && img.complete && img.naturalWidth > 0, height: Math.abs(b.height - a.height), top: Math.abs(b.y - a.y), shot: [a.y, a.height], frame: [b.y, b.height] }
    })
  await expect.poll(async () => (await frames()).loaded).toBe(true)
  const measured = await frames()
  expect(measured.height, JSON.stringify(measured)).toBeLessThanOrEqual(1)
  expect(measured.top, JSON.stringify(measured)).toBeLessThanOrEqual(1)
  for (const id of ['result', 'only'] as const) {
    const [a, b] = [await box(left.getByTestId(`compare-left-${id}`)), await box(right.getByTestId(`compare-right-${id}`))]
    expect(Math.abs(a.y - b.y), id).toBeLessThanOrEqual(1)
  }

  // Every fact row the two sides share starts on the same line, however each wraps.
  const rowsOf = async (side: typeof left) =>
    side.locator('.fact-block').evaluateAll((blocks) => Object.fromEntries(blocks.map((block) => [block.getAttribute('data-row'), block.getBoundingClientRect().top])))
  const [leftRows, rightRows] = [await rowsOf(left), await rowsOf(right)]
  const shared = Object.keys(leftRows).filter((id) => id in rightRows)
  expect(shared.length).toBeGreaterThan(3)
  for (const id of shared) expect(Math.abs(leftRows[id]! - rightRows[id]!), id).toBeLessThanOrEqual(1)
  // Rows keep their order on each side.
  for (const rows of [leftRows, rightRows]) {
    const tops = ['trade', 'prices', 'result', 'accounts', 'plan', 'mind', 'mistakes', 'worked'].filter((id) => id in rows).map((id) => rows[id]!)
    expect(tops).toEqual([...tops].sort((a, b) => a - b))
  }
})

test('an entry with no look-alike shows no line and takes no room', async () => {
  const { app, page } = await withSample()
  const entries = await storedLog(app)
  const config = await journalConfig(app)
  const alone = oldestFirst(entries, config.profile.timeZone).find((entry) => findLookAlikes(entry, entries, config).length === 0)!
  await openById(page, alone.id)
  await expect(page.getByTestId('entry-page').getByTestId('entry-links')).toBeVisible()
  await expect(page.getByTestId('look-alike')).toHaveCount(0)
})

// ---------------------------------------------------------------- Study

test('the three doors say what they hold; the player holds the result back, asks first, stores each answer, and ends calmly', async () => {
  const { app, page, extraId } = await withSample({ width: 960, height: 900 })
  const entries = await storedLog(app)
  const unseen = oldestFirst(
    entries.filter((entry) => entry.data.review.lookedAt === null),
    'America/New_York'
  )
  const models = entries.filter((entry) => entry.data.review.model)
  // Every one of the sample's trades has words of his: there is something to study in each.
  expect(doorsOf(entries, 'America/New_York').bare).toBe(0)

  await view(page, 'study')
  const study = page.getByTestId('study')
  await expect(study.getByTestId('study-door-replay')).toHaveAttribute('data-count', String(entries.length))
  await expect(study.getByTestId('study-door-replay')).toHaveAccessibleName(`Replay these ${entries.length}`)
  await expect(study.getByTestId('study-door-unseen')).toHaveAccessibleName(`Not looked at yet (${unseen.length})`)
  await expect(study.getByTestId('study-door-model')).toHaveAccessibleName(`Model trades (${models.length})`)
  expect(unseen[0]!.id).toBe(extraId)

  await study.getByTestId('study-door-unseen').click()
  await expect(player(page)).toBeVisible()
  await expect.poll(() => shownId(page)).toBe(extraId)
  await expect(player(page).locator('.page-position .num')).toHaveText(`1 of ${unseen.length}`)

  // Before the reveal: his setup words and the before picture; the result, the after picture and the result words are not in the page at all.
  const extra = await storedEntry(app, extraId)
  const config = await journalConfig(app)
  const result = howItWent(extra.data, config, { type: 'all' }, 'money')
  await expect(card(page).getByTestId('study-words')).toContainText('ssl swept before the open')
  await expect(card(page).getByTestId('study-pictures').locator('img')).toHaveCount(1)
  await expect(card(page).getByTestId('study-result')).toHaveCount(0)
  await expect(card(page).getByTestId('study-revealed')).toHaveCount(0)
  const before = await player(page).innerText()
  expect(before).not.toContain(result.figure!)
  expect(before).not.toContain('+1.5r')
  expect(before).not.toContain('where it went')
  expect(await player(page).locator(`img[src*="${extra.data.shots[1]!.attachmentId}"]`).count()).toBe(0)

  // Would I take this again? by the number keys, each stored as given.
  await focusPage(page)
  for (const [key, value] of [['2', 'change'], ['3', 'no'], ['1', 'yes']] as const) {
    await page.keyboard.press(key)
    await expect(card(page).locator(`[data-testid="study-take-again"] [data-value="${value}"]`)).toHaveAttribute('aria-checked', 'true')
    await expect.poll(async () => (await storedEntry(app, extraId)).data.review.takeAgain).toBe(value)
  }
  // The rule he left open is asked before the reveal, and the answer is stored.
  const rules = card(page).getByTestId('study-rules')
  await expect(rules.locator('.study-rule')).toHaveCount(1)
  await expect(rules).toContainText('Waited for the killzone')
  await rules.getByRole('radio', { name: 'Not this time' }).click()
  await expect.poll(async () => (await storedEntry(app, extraId)).data.rules.find((rule) => rule.ruleId === 'killzone')?.answer).toBe('broken')
  await expect(rules.locator('.study-rule')).toHaveCount(1)

  // Space reveals: the result, the after picture, the rest of his words.
  await focusPage(page)
  await page.keyboard.press('Space')
  await expect(card(page).getByTestId('study-result')).toContainText(result.figure!)
  await expect(card(page).getByTestId('study-later-pictures').locator('img')).toHaveCount(1)
  await expect(card(page).getByTestId('study-later-words')).toContainText('+1.5r')

  // One lesson line and the star, stored.
  await card(page).getByTestId('study-lesson').fill('Wait for the killzone even when it looks clean.')
  await page.keyboard.press('Enter')
  await expect.poll(async () => (await storedEntry(app, extraId)).data.review.lesson).toBe('Wait for the killzone even when it looks clean.')
  await card(page).getByTestId('study-model').click()
  await expect(card(page).getByTestId('study-model')).toHaveAttribute('aria-pressed', 'true')
  await expect.poll(async () => (await storedEntry(app, extraId)).data.review.model).toBe(true)
  expect((await storedEntry(app, extraId)).data.review.lookedAt).toBeNull()

  // Moving on stores when it was looked at.
  await focusPage(page)
  await page.keyboard.press('ArrowRight')
  await expect.poll(() => shownId(page)).toBe(unseen[1]!.id)
  await expect.poll(async () => (await storedEntry(app, extraId)).data.review.lookedAt ?? 0).toBeGreaterThanOrEqual(FRIDAY_MORNING)
  // ← goes back without storing anything new; → again moves on.
  await page.keyboard.press('ArrowLeft')
  await expect.poll(() => shownId(page)).toBe(extraId)
  await page.keyboard.press('ArrowRight')
  await expect.poll(() => shownId(page)).toBe(unseen[1]!.id)
  await expect(card(page).getByTestId('study-result')).toHaveCount(0)
  const second = howItWent(unseen[1]!.data, config, { type: 'all' }, 'money')
  if (second.figure) expect(await player(page).innerText()).not.toContain(second.figure)

  // Straight to the last one: "That was the last one." and back to Study, where the queue has shrunk by those moved past.
  for (let step = 2; step < unseen.length; step++) {
    await page.getByTestId('study-next').click()
    await expect.poll(() => shownId(page)).toBe(unseen[step]!.id)
  }
  await expect(page.getByTestId('study-next')).toHaveText(/Finish/)
  await page.getByTestId('study-next').click()
  await expect(page.getByTestId('study-end')).toHaveText(/That was the last one\./)
  await expect(page.getByRole('button', { name: 'Back to Study' })).toBeFocused()
  await page.getByRole('button', { name: 'Back to Study' }).click()
  await expect(page.getByTestId('study-door-unseen')).toHaveAttribute('data-count', '0')
  await expect(page.getByTestId('study-door-unseen')).toBeDisabled()
  await expect(page.getByTestId('study-door-model')).toHaveAttribute('data-count', String(models.length + 1))
  const stored = await storedLog(app)
  expect(stored.filter((entry) => entry.data.review.lookedAt === null)).toHaveLength(0)
})

test('a trade with nothing but its numbers is left out of the doors and counted, and his rules are asked only while he tracks them', async () => {
  const ctx = await launch({ size: { width: 960, height: 900 } })
  dirs.add(ctx.dataDir)
  live.push(ctx)
  const { app, page } = ctx
  await setNow(app, FRIDAY_MORNING)
  const trade = (rawText: string, entryMin: number): EntryData =>
    fromFile(blankEntry({ day: '2026-11-25', entryMin, instrument: 'MES', direction: 'long', legs: [legOf('acct-apex-e1', 10_000)], rules: [{ ruleId: 'killzone', text: 'Waited for the killzone', answer: null }], rawText }))
  const ids = await seedJournal(app, [trade('swept the low, then long', 580), trade('', 600), trade('', 620)], sampleConfig())
  await openTrades(page)
  await view(page, 'study')
  const door = page.getByTestId('study-door-replay')
  await expect(door).toHaveAttribute('data-count', '1')
  await expect(page.getByTestId('study')).toContainText('2 without a picture or words.')
  await door.click()
  await expect.poll(() => shownId(page)).toBe(ids[0]!)
  await expect(player(page).locator('.page-position .num')).toHaveText('1 of 1')
  await expect(card(page).getByTestId('study-take-again')).toBeVisible()
  await expect(card(page).getByTestId('study-rules')).toHaveCount(0)
  // It went well: the mark the list and the day have, and its money in its colour.
  await focusPage(page)
  await page.keyboard.press('Space')
  await expect(card(page).getByTestId('study-result').getByRole('img', { name: 'Win' })).toHaveText('W')
  await expect(card(page).getByTestId('study-result')).toContainText('+$100')
})

test('replaying one he studied before: no answer is chosen before the reveal, then "Last time: Yes"; a new answer replaces it', async () => {
  const { app, page } = await withSample({ width: 960, height: 900 })
  await view(page, 'study')
  await page.getByTestId('study-door-model').click()
  await expect(player(page)).toBeVisible()
  const id = (await shownId(page))!
  expect((await storedEntry(app, id)).data.review.takeAgain).toBe('yes')

  const again = card(page).getByTestId('study-take-again')
  // Before the reveal he judges it fresh: nothing chosen, nothing said about last time.
  await expect(again.locator('[aria-checked="true"]')).toHaveCount(0)
  await expect(again).not.toContainText('Last time')
  await expect(card(page).getByTestId('study-last-time')).toHaveCount(0)

  // After the reveal his earlier answer is shown as what it was, still not chosen.
  await focusPage(page)
  await page.keyboard.press('Space')
  await expect(card(page).getByTestId('study-result')).toBeVisible()
  await expect(card(page).getByTestId('study-last-time')).toHaveText('Last time: Yes')
  await expect(again.locator('[aria-checked="true"]')).toHaveCount(0)

  // A new answer replaces it: chosen, stored, and the "last time" line goes.
  await again.getByRole('radio', { name: 'With a change' }).click()
  await expect(again.locator('[data-value="change"]')).toHaveAttribute('aria-checked', 'true')
  await expect(card(page).getByTestId('study-last-time')).toHaveCount(0)
  await expect.poll(async () => (await storedEntry(app, id)).data.review.takeAgain).toBe('change')
})

test('each study answer is its own Ctrl+Z step: an earlier ★ on the entry page never takes them back with it', async () => {
  const { app, page, extraId } = await withSample({ width: 960, height: 900 })
  const review = async () => {
    const data = (await storedEntry(app, extraId)).data
    return { model: data.review.model, takeAgain: data.review.takeAgain, lesson: data.review.lesson, rule: data.rules.find((rule) => rule.ruleId === 'killzone')?.answer ?? null }
  }
  // An earlier step: ★ on the entry page.
  await openById(page, extraId)
  await page.getByTestId('entry-model').click()
  await expect.poll(async () => (await review()).model).toBe(true)
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('entry-page')).toHaveCount(0)

  // Then the study answers: would I take it again, the open rule, a lesson line (written twice: one step).
  await view(page, 'study')
  await page.getByTestId('study-door-unseen').click()
  await expect.poll(() => shownId(page)).toBe(extraId)
  await focusPage(page)
  await page.keyboard.press('2')
  await card(page).getByTestId('study-rules').getByRole('radio', { name: 'Not this time' }).click()
  await focusPage(page)
  await page.keyboard.press('Space')
  const lesson = card(page).getByTestId('study-lesson')
  await lesson.fill('Wait for the killzone.')
  await page.keyboard.press('Enter')
  await lesson.fill('Wait for the killzone, even when it looks clean.')
  await page.keyboard.press('Enter')
  await expect.poll(review).toEqual({ model: true, takeAgain: 'change', lesson: 'Wait for the killzone, even when it looks clean.', rule: 'broken' })

  // Ctrl+Z takes them back one at a time, newest first, and the ★ last.
  await focusPage(page)
  await page.keyboard.press('Control+z')
  await expect.poll(review).toEqual({ model: true, takeAgain: 'change', lesson: '', rule: 'broken' })
  await expect(lesson).toHaveValue('')
  await page.keyboard.press('Control+z')
  await expect.poll(review).toEqual({ model: true, takeAgain: 'change', lesson: '', rule: null })
  await page.keyboard.press('Control+z')
  await expect.poll(review).toEqual({ model: true, takeAgain: null, lesson: '', rule: null })
  await page.keyboard.press('Control+z')
  await expect.poll(review).toEqual({ model: false, takeAgain: null, lesson: '', rule: null })
  // Leaving the emptied lesson field writes nothing back.
  await lesson.focus()
  await focusPage(page)
  await expect.poll(async () => (await review()).lesson).toBe('')
})

test('an empty journal: Study says one calm line', async () => {
  const ctx = await launch({ size: { width: 960, height: 800 } })
  live.push(ctx)
  dirs.add(ctx.dataDir)
  await openTrades(ctx.page)
  await view(ctx.page, 'study')
  await expect(ctx.page.getByTestId('study-empty')).toBeVisible()
  await expect(ctx.page.getByTestId('study').locator('button')).toHaveCount(0)
})

// ---------------------------------------------------------------- links between notes and trades

test('links: that day’s session log opens; a note is linked and unlinked (stored)', async () => {
  const { app, page } = await withSample()
  const { friday } = await fridayFirst(app)
  await openById(page, friday.id)
  const links = page.getByTestId('entry-links')
  await expect(links.getByTestId('link-session-log')).toContainText('Session log, Today')

  await links.getByTestId('link-note').click()
  const picker = page.getByRole('listbox', { name: 'Link a note' })
  await expect(picker).toBeVisible()
  await page.keyboard.type('plan for')
  await expect(picker.getByRole('option')).toHaveCount(1)
  await page.keyboard.press('Enter')
  await expect(links.getByTestId('link-note-row')).toHaveText('My plan for the open')
  await expect.poll(async () => (await storedEntry(app, friday.id)).data.noteIds).toEqual([NOTE_PLAN_ID])

  // Unlink: stored, and the keyboard lands on "Link a note".
  await links.getByRole('button', { name: 'Unlink My plan for the open' }).click()
  await expect(links.getByTestId('link-note-row')).toHaveCount(0)
  await expect.poll(async () => (await storedEntry(app, friday.id)).data.noteIds).toEqual([])
  await expect(links.getByTestId('link-note')).toBeFocused()

  // The session log opens as a note (the Notes tab comes forward).
  await links.getByTestId('link-session-log').getByRole('button').click()
  await expect(page.locator('.app')).toHaveAttribute('data-tab', 'notes')
  await expect(page.getByTestId('focus-view')).toContainText('London swept the highs')
})

test('Log as a trade from a card and from an open note: the entry holds the note’s words and link, the note is untouched, Undo takes back the fills', async () => {
  const { app, page } = await withSample()
  await page.getByTestId('tab-notes').click()
  const notesBefore = JSON.stringify(await storedNotes(app))
  const before = (await storedLog(app)).length

  // From the card's menu.
  const cardNote = page.locator('.note').filter({ hasText: 'mnq short at 21500' }).first()
  await cardNote.hover()
  await cardNote.getByRole('button', { name: 'Note actions' }).click()
  await page.getByRole('menu', { name: 'Note actions' }).getByRole('menuitem', { name: 'Log as a trade' }).click()
  await expect(page.locator('.app')).toHaveAttribute('data-tab', 'trades')
  await expect(page.getByTestId('entry-page')).toBeVisible()
  await expect.poll(async () => (await storedLog(app)).length).toBe(before + 1)
  const made = async (): Promise<Entry> => (await storedLog(app)).find((entry) => entry.data.noteIds.includes(NOTE_TRADE_ID))!
  await expect.poll(async () => (await made())?.data.instrument).toBe('MNQ')
  const entry = await made()
  expect(entry.data.rawText).toBe(NOTE_TRADE_TEXT)
  expect(entry.data.noteIds).toEqual([NOTE_TRADE_ID])
  expect(entry.data.direction).toBe('short')
  expect(entry.data.draft).toBe(false)
  await expect(page.getByTestId('entry-page').locator('.entry')).toHaveAttribute('data-entry', entry.id)
  const toast = page.locator('.toast').filter({ hasText: /^Filled \d+ from your words/ })
  await expect(toast).toBeVisible()
  // The note is exactly as it was.
  expect(JSON.stringify(await storedNotes(app))).toBe(notesBefore)

  // Undo takes back the fills in one step; his words and the link stay.
  await toast.getByRole('button', { name: 'Undo' }).click()
  await expect.poll(async () => (await made()).data.instrument).toBeNull()
  const undone = await made()
  expect(undone.data.direction).toBeNull()
  expect(undone.data.rawText).toBe(NOTE_TRADE_TEXT)
  expect(undone.data.noteIds).toEqual([NOTE_TRADE_ID])

  // The entry page lists the note it came from.
  await expect(page.getByTestId('entry-links').getByTestId('link-note-row')).toContainText('mnq short at 21500')

  // From the open note's menu (right-click in the text).
  await page.getByTestId('tab-notes').click()
  await page.locator('.note').filter({ hasText: 'My plan for the open' }).first().click()
  await expect(page.getByTestId('focus-view')).toBeVisible()
  await page.locator('.focus-editor .ProseMirror').click({ button: 'right' })
  await page.getByRole('menu', { name: 'Edit' }).getByRole('menuitem', { name: 'Log as a trade' }).click()
  await expect(page.locator('.app')).toHaveAttribute('data-tab', 'trades')
  await expect.poll(async () => (await storedLog(app)).filter((each) => each.data.noteIds.includes(NOTE_PLAN_ID)).length).toBe(1)
  const fromOpen = (await storedLog(app)).find((each) => each.data.noteIds.includes(NOTE_PLAN_ID))!
  expect(fromOpen.data.rawText).toBe('My plan for the open\nOnly the 5m FVG after a sweep. Nothing at lunch.')
  await expect(page.getByTestId('entry-page').locator('.entry')).toHaveAttribute('data-entry', fromOpen.id)
  expect(JSON.stringify(await storedNotes(app))).toBe(notesBefore)
})

// ---------------------------------------------------------------- budgets

/** Timers, frames and animations the page asks for while nothing happens. */
async function idleFor(page: Page, ms = 1500): Promise<{ setInterval: number; setTimeout: number; requestAnimationFrame: number; animations: number }> {
  await page.evaluate(() => {
    const w = window as unknown as Record<string, unknown> & { __studyIdle?: { counts: Record<string, number>; restore: () => void } }
    const counts: Record<string, number> = { setInterval: 0, setTimeout: 0, requestAnimationFrame: 0 }
    const originals: Record<string, unknown> = {}
    for (const name of Object.keys(counts)) {
      const original = w[name] as (...args: unknown[]) => unknown
      originals[name] = original
      w[name] = (...args: unknown[]) => {
        counts[name]!++
        return original.apply(window, args)
      }
    }
    w.__studyIdle = { counts, restore: () => Object.assign(w, originals) }
  })
  await page.waitForTimeout(ms)
  return page.evaluate(() => {
    const idle = (window as unknown as { __studyIdle: { counts: Record<string, number>; restore: () => void } }).__studyIdle
    idle.restore()
    return {
      setInterval: idle.counts.setInterval ?? 0,
      setTimeout: idle.counts.setTimeout ?? 0,
      requestAnimationFrame: idle.counts.requestAnimationFrame ?? 0,
      animations: document.getAnimations().filter((animation) => animation.playState === 'running').length
    }
  })
}

const IDLE = { setInterval: 0, setTimeout: 0, requestAnimationFrame: 0, animations: 0 }

test('nothing left running: the doors, the player before and after the reveal, compare', async () => {
  const { app, page } = await withSample()
  await view(page, 'study')
  await page.waitForTimeout(700)
  // After the start the word list is read in, a little at a time while nothing else is going on: a slow machine is still at it here.
  await expect.poll(async () => (await idleFor(page, 700)).setTimeout, { timeout: 30_000 }).toBe(0)
  expect(await idleFor(page)).toEqual(IDLE)
  await page.getByTestId('study-door-replay').click()
  await expect(player(page)).toBeVisible()
  await page.waitForTimeout(700)
  expect(await idleFor(page)).toEqual(IDLE)
  await page.getByTestId('study-reveal').click()
  await page.waitForTimeout(700)
  expect(await idleFor(page)).toEqual(IDLE)
  await page.keyboard.press('Escape')
  await view(page, 'log')
  const { friday } = await fridayFirst(app)
  await openById(page, friday.id)
  await page.getByTestId('look-alike-compare').click()
  await expect(page.getByTestId('compare')).toBeVisible()
  await page.waitForTimeout(700)
  expect(await idleFor(page)).toEqual(IDLE)
})

test('1280, 680 and 420 px: no sideways scroll on the doors, the player or compare; three themes', async () => {
  const { app, page } = await withSample()
  const { friday } = await fridayFirst(app)
  for (const width of [1280, 680, 420]) {
    await setWindowSize(app, page, width, 900)
    await view(page, 'study')
    await expect(page.getByTestId('study')).toBeVisible()
    expect(await noSidewaysScroll(page), `doors at ${width}`).toEqual([])
    await page.getByTestId('study-door-unseen').click()
    await expect(player(page)).toBeVisible()
    expect(await noSidewaysScroll(page), `player at ${width}`).toEqual([])
    await page.getByTestId('study-reveal').click()
    await expect(card(page).getByTestId('study-result')).toBeVisible()
    expect(await noSidewaysScroll(page), `revealed at ${width}`).toEqual([])
    await page.keyboard.press('Escape')
    await view(page, 'log')
    await openById(page, friday.id)
    expect(await noSidewaysScroll(page), `links at ${width}`).toEqual([])
    await page.getByTestId('look-alike-compare').click()
    await expect(page.getByTestId('compare')).toBeVisible()
    expect(await noSidewaysScroll(page), `compare at ${width}`).toEqual([])
    // Under 760 px the two sides stack.
    const [left, right] = await Promise.all(['compare-left', 'compare-right'].map((id) => page.getByTestId(id).boundingBox()))
    if (width < 760) expect(right!.y).toBeGreaterThan(left!.y + left!.height - 1)
    else expect(Math.abs(right!.y - left!.y)).toBeLessThan(2)
    await page.keyboard.press('Escape')
    await page.keyboard.press('Escape')
  }

  await setWindowSize(app, page, 960, 800)
  for (const theme of ['Charcoal', 'Midnight', 'Paper'] as const) {
    await page.keyboard.press('Control+,')
    await page.getByRole('radiogroup', { name: 'Theme' }).getByRole('radio', { name: theme }).click()
    await page.keyboard.press('Escape')
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme.toLowerCase())
    await view(page, 'study')
    await page.getByTestId('study-door-replay').click()
    await page.getByTestId('study-reveal').click()
    // The figure stays in ink; only the mark carries gain or loss.
    const seen = await card(page).getByTestId('study-result').evaluate((element) => ({
      ink: getComputedStyle(document.documentElement).getPropertyValue('--ink').trim(),
      figure: getComputedStyle(element.querySelector('.num')!).color,
      text: getComputedStyle(element.closest('.study-card')!.querySelector('.study-context-facts')!).color
    }))
    expect(seen.ink).not.toBe('')
    expect(seen.figure).toBe(seen.text)
    await page.keyboard.press('Escape')
  }
})

test('keyboard only: a door by Tab and Enter, the answers by keys, Space, → on to the next, Esc back', async () => {
  const { app, page, extraId } = await withSample({ width: 960, height: 900 })
  // End goes to the strip's last tab: Study, now that the market page is a tab of its own (News).
  await page.getByTestId('trades-tab-log').focus()
  await page.keyboard.press('End')
  await expect(page.getByTestId('trades-tab-study')).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('study')).toBeVisible()
  // Tab reaches the first door (the strip's lens controls come first).
  for (let step = 0; step < 20; step++) {
    if (await page.getByTestId('study-door-replay').evaluate((element) => element === document.activeElement)) break
    await page.keyboard.press('Tab')
  }
  await expect(page.getByTestId('study-door-replay')).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(page.getByTestId('study-door-unseen')).toBeFocused()
  await page.keyboard.press('Enter')
  await expect.poll(() => shownId(page)).toBe(extraId)
  await page.keyboard.press('2')
  await expect.poll(async () => (await storedEntry(app, extraId)).data.review.takeAgain).toBe('change')
  // The open rule by Tab and Enter.
  const notThisTime = card(page).getByTestId('study-rules').getByRole('radio', { name: 'Did not apply' })
  for (let step = 0; step < 20; step++) {
    if (await notThisTime.evaluate((element) => element === document.activeElement)) break
    await page.keyboard.press('Tab')
  }
  await expect(notThisTime).toBeFocused()
  await page.keyboard.press('Enter')
  await expect.poll(async () => (await storedEntry(app, extraId)).data.rules.find((rule) => rule.ruleId === 'killzone')?.answer).toBe('na')
  // Space on a focused answer keeps its own meaning; the reveal button by Enter.
  await page.getByTestId('study-reveal').focus()
  await page.keyboard.press('Enter')
  await expect(card(page).getByTestId('study-result')).toBeVisible()
  await expect(card(page).getByTestId('study-revealed')).toBeFocused()
  await page.keyboard.press('ArrowRight')
  await expect.poll(async () => (await storedEntry(app, extraId)).data.review.lookedAt ?? 0).toBeGreaterThanOrEqual(FRIDAY_MORNING)
  await expect.poll(() => shownId(page)).not.toBe(extraId)
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('study')).toBeVisible()
  await expect(page.getByTestId('study-door-unseen')).toBeFocused()
})

// ---------------------------------------------------------------- the Starred shelf (DAY.md 5.7)

/**
 * A journal with three starred trades (a win with a picture, a loss without one, one with no result yet), an unstarred one, a
 * starred one in Trash and a day record. His copier's file brought each trade, so each has its result (or none yet) to show.
 */
async function withStars(size = { width: 1400, height: 900 }): Promise<Launched & { ids: { win: string; loss: string; open: string; plain: string } }> {
  const ctx = await launch({ size })
  live.push(ctx)
  dirs.add(ctx.dataDir)
  const { app, page } = ctx
  await setNow(app, FRIDAY_MORNING)
  const picture = await app.evaluate((_electron, b64) => (globalThis as unknown as { __tnTest: Handle }).__tnTest.library.importImage({ bytes: new Uint8Array(Buffer.from(b64, 'base64')), name: 'chart.png', width: 640, height: 400, preview: null }).id, makePng(640, 400, [40, 90, 120]).toString('base64'))
  const shot: Shot = { id: 'shot-star', attachmentId: picture, role: 'entry', caption: '', width: 640, height: 400 }
  const trade = (patch: Partial<EntryData>): EntryData => fromFile(blankEntry({ instrument: 'MES', contracts: 5, ...patch }))
  const [win, loss, open, plain, gone] = await seedJournal(
    app,
    [
      trade({ day: '2026-11-24', entryMin: 8 * 60 + 36, direction: 'short', entryPrice: 681_225, exitPrice: 680_450, r: 155, outcome: 'win', legs: [legOf('acct-apex-e1', 15_500)], label: 'the clean sweep of the 8:30 high', starredAt: FRIDAY_MORNING - 60_000, shots: [shot], rawText: 'sold 5 after the 830 high got swept' }),
      trade({ day: FRIDAY, entryMin: 9 * 60 + 47, direction: 'short', entryPrice: 681_650, exitPrice: 682_225, r: -115, outcome: 'loss', legs: [legOf('acct-apex-e1', -11_500)], starredAt: FRIDAY_MORNING - 30_000, rawText: 'yet another short against the trend' }),
      trade({ day: '2026-11-25', entryMin: 10 * 60 + 5, direction: 'long', label: 'still open in my head', starredAt: FRIDAY_MORNING - 10_000, rawText: 'long off the 5m fvg, waiting on it' }),
      trade({ day: FRIDAY, entryMin: 10 * 60 + 30, direction: 'long', r: 100, outcome: 'win', legs: [legOf('acct-apex-e1', 10_000)], rawText: 'a plain winner' }),
      trade({ day: FRIDAY, entryMin: 11 * 60, direction: 'long', r: 100, starredAt: FRIDAY_MORNING - 5_000, rawText: 'starred, then thrown away' }),
      dayRecord(FRIDAY, { rawText: 'the day as a whole' })
    ],
    sampleConfig()
  )
  await app.evaluate((_electron, id) => (globalThis as unknown as { __tnTest: Handle }).__tnTest.library.trashEntry(id), gone!)
  await openTrades(page)
  await expect(logRows(page).first()).toBeVisible()
  return { ...ctx, ids: { win: win!, loss: loss!, open: open!, plain: plain! } }
}

const tiles = (page: Page) => page.getByTestId('shelf-tile')
const tile = (page: Page, id: string) => page.locator(`[data-testid="shelf-tile"][data-id="${id}"]`)
const shelfOrder = (page: Page): Promise<string[]> => tiles(page).evaluateAll((list) => list.map((each) => (each as HTMLElement).dataset.id ?? ''))

test('the Starred shelf: nothing starred says one calm line above the doors, and the doors are as they were', async () => {
  const { page } = await withSample()
  await view(page, 'study')
  await expect(page.getByTestId('shelf')).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Starred' })).toBeVisible()
  await expect(page.getByTestId('shelf-empty')).toHaveText('Star a trade you want to come back to. It waits here.')
  await expect(tiles(page)).toHaveCount(0)
  // The shelf is on top; the three doors stand under it.
  const [shelf, door] = await Promise.all([page.getByTestId('shelf').boundingBox(), page.getByTestId('study-door-replay').boundingBox()])
  expect(shelf!.y + shelf!.height).toBeLessThanOrEqual(door!.y)
  for (const key of ['replay', 'unseen', 'model']) await expect(page.getByTestId(`study-door-${key}`)).toBeVisible()
})

test('the Starred shelf: a tile per starred trade, newest star first, with its picture or its numbers, name, day, mark and money; a click opens the trade', async () => {
  const { app, page, ids } = await withStars()
  const stored = await storedLog(app)
  const config = await journalConfig(app)
  await view(page, 'study')

  // Every starred trade, newest star first: never the unstarred one, the one in Trash or the day record.
  const expected = starredOf(stored, config.profile.timeZone).map((entry) => entry.id)
  expect(expected).toEqual([ids.open, ids.loss, ids.win])
  expect(await shelfOrder(page)).toEqual(expected)
  await expect(page.getByTestId('shelf-empty')).toHaveCount(0)

  // With a picture: the picture leads; under it his name for the trade, the day, the mark and the money.
  const win = tile(page, ids.win)
  await expect(win.locator('img')).toHaveAttribute('src', /.+/)
  await expect.poll(() => win.locator('img').evaluate((img) => (img as HTMLImageElement).naturalWidth)).toBe(640)
  await expect(win.locator('.shelf-title')).toHaveText('the clean sweep of the 8:30 high')
  await expect(win.locator('.shelf-date')).toHaveText('Tue Nov 24')
  await expect(win.locator('.result-mark')).toHaveText('W')
  await expect(win.locator('.shelf-money')).toHaveText('+$155')
  await expect(win.getByTestId('shelf-numbers')).toHaveCount(0)

  // Without a picture: its numbers set large (what it made, in to out), and the one-line trade name.
  const loss = tile(page, ids.loss)
  await expect(loss.locator('img')).toHaveCount(0)
  await expect(loss.getByTestId('shelf-numbers').locator('.money')).toHaveText('−$115')
  await expect(loss.getByTestId('shelf-numbers')).toContainText('6816.5')
  await expect(loss.getByTestId('shelf-numbers')).toContainText('6822.25')
  await expect(loss.getByTestId('shelf-numbers')).toContainText('−5.75 pts')
  await expect(loss.locator('.shelf-title')).toHaveText('MES short at 9:47')
  await expect(loss.locator('.shelf-date')).toHaveText('Fri Nov 27')
  await expect(loss.locator('.result-mark')).toHaveText('L')
  // The money is said once on such a tile, and it is its largest thing.
  await expect(loss.locator('.money')).toHaveCount(1)
  const sizes = await loss.evaluate((element) => ({ money: parseFloat(getComputedStyle(element.querySelector('.money-figure')!).fontSize), title: parseFloat(getComputedStyle(element.querySelector('.shelf-title')!).fontSize) }))
  expect(sizes.money).toBeGreaterThan(sizes.title)
  // Money and the mark wear the gain and loss colours.
  const colours = await page.evaluate(() => {
    const token = (name: string): string => {
      const probe = document.createElement('div')
      probe.style.color = `var(${name})`
      document.body.append(probe)
      const value = getComputedStyle(probe).color
      probe.remove()
      return value
    }
    const colour = (selector: string): string => getComputedStyle(document.querySelector(selector)!).color
    return { gain: token('--gain-ink'), loss: token('--loss-ink'), won: colour('.shelf-money .money-figure'), lost: colour('[data-testid="shelf-numbers"] .money-figure') }
  })
  expect(colours.won).toBe(colours.gain)
  expect(colours.lost).toBe(colours.loss)

  // No result yet: it says so, and draws no mark and no figure (never a zero).
  const open = tile(page, ids.open)
  await expect(open.getByTestId('shelf-numbers')).toHaveText('No result yet')
  await expect(open.locator('.result-mark')).toHaveCount(0)
  await expect(open.locator('.money')).toHaveCount(0)
  await expect(open.locator('.shelf-title')).toHaveText('still open in my head')

  // A click opens the trade's page; Esc comes back to the shelf.
  await win.getByTestId('shelf-open').click()
  await expect(page.getByTestId('entry-page')).toBeVisible()
  await expect(page.getByTestId('entry-words')).toHaveText('sold 5 after the 830 high got swept')
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('entry-page')).toHaveCount(0)
  await expect(tiles(page)).toHaveCount(3)

  // The shelf is his own selection: a filter on the list narrows the doors, never the shelf.
  await view(page, 'log')
  await page.getByTestId('log-filter').click()
  await page.getByTestId('log-filter-input').fill('result loss')
  await page.keyboard.press('Enter')
  await expect(logRows(page)).toHaveCount(1)
  await view(page, 'study')
  await expect(tiles(page)).toHaveCount(3)
  await expect(page.getByTestId('study-door-replay')).toHaveAttribute('data-count', '1')

  // With dollars hidden a tile shows R and no dollar figure.
  await page.getByRole('radiogroup', { name: 'Results in dollars or R' }).getByRole('radio', { name: 'R' }).click()
  await expect(win.locator('.shelf-money')).toHaveText('+1.6R')
  await expect(loss.getByTestId('shelf-numbers')).toContainText('−1.2R')
  expect(await page.getByTestId('shelf').innerText()).not.toContain('$')
})

test('the Starred shelf by keyboard: Tab reaches a tile, Enter opens it; the star takes a trade off (stored), the keyboard stays on the shelf, and Ctrl+Z brings it back', async () => {
  const { app, page, ids } = await withStars({ width: 960, height: 900 })
  const starredAt = async (id: string): Promise<number | null> => (await storedLog(app)).find((entry) => entry.id === id)?.data.starredAt ?? null
  await view(page, 'study')
  await expect(tiles(page)).toHaveCount(3)

  // The first tile is the first thing Tab reaches in the view; its name says what it is.
  await page.getByTestId('trades-tab-study').focus()
  for (let step = 0; step < 12 && !(await tile(page, ids.open).getByTestId('shelf-open').evaluate((button) => button === document.activeElement)); step++) await page.keyboard.press('Tab')
  await expect(tile(page, ids.open).getByTestId('shelf-open')).toBeFocused()
  await expect(tile(page, ids.open).getByTestId('shelf-open')).toHaveAccessibleName('Open still open in my head, Wed Nov 25')
  await expect(tile(page, ids.win).getByTestId('shelf-open')).toHaveAccessibleName('Open the clean sweep of the 8:30 high, Tue Nov 24, Win')
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('entry-page')).toBeVisible()
  await expect(page.getByTestId('entry-words')).toHaveText('long off the 5m fvg, waiting on it')
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('entry-page')).toHaveCount(0)

  // Tab again: the tile's star. It is on, and pressing it takes the trade off the shelf.
  await tile(page, ids.open).getByTestId('shelf-open').focus()
  await page.keyboard.press('Tab')
  const star = tile(page, ids.open).getByTestId('shelf-star')
  await expect(star).toBeFocused()
  await expect(star).toHaveAttribute('aria-pressed', 'true')
  await page.keyboard.press('Enter')
  await expect(tiles(page)).toHaveCount(2)
  expect(await shelfOrder(page)).toEqual([ids.loss, ids.win])
  await expect.poll(() => starredAt(ids.open)).toBeNull()
  // The trade itself is untouched, and the keyboard is on the tile that took its place.
  expect((await storedLog(app)).find((entry) => entry.id === ids.open)!.data.rawText).toBe('long off the 5m fvg, waiting on it')
  await expect(tile(page, ids.loss).getByTestId('shelf-open')).toBeFocused()

  // One Undo brings it back, in its place.
  await page.keyboard.press('Control+z')
  await expect(tiles(page)).toHaveCount(3)
  expect(await shelfOrder(page)).toEqual([ids.open, ids.loss, ids.win])
  await expect.poll(() => starredAt(ids.open).then((at) => typeof at)).toBe('number')

  // The last tile taken off: the keyboard goes to the one before it; with none left, the calm line is back.
  await tile(page, ids.win).getByTestId('shelf-star').click()
  await expect(tile(page, ids.loss).getByTestId('shelf-open')).toBeFocused()
  await tile(page, ids.loss).getByTestId('shelf-star').click()
  await tile(page, ids.open).getByTestId('shelf-star').click()
  await expect(tiles(page)).toHaveCount(0)
  await expect(page.getByTestId('shelf-empty')).toHaveText('Star a trade you want to come back to. It waits here.')
  await expect.poll(async () => (await storedLog(app)).filter((entry) => entry.data.starredAt != null).length).toBe(0)
  // A trade starred in the list comes onto the shelf.
  await view(page, 'log')
  const row = page.locator(`[data-testid="log-row"][data-id="${ids.plain}"]`)
  await row.hover()
  await row.getByTestId('log-star').click()
  await view(page, 'study')
  expect(await shelfOrder(page)).toEqual([ids.plain])
})

test('the Starred shelf at 1400, 680 and 420 px, in the three themes, and with nothing left running', async () => {
  const { app, page } = await withStars()
  await view(page, 'study')
  const across = async (): Promise<number> => {
    const tops = await tiles(page).evaluateAll((list) => list.map((each) => Math.round(each.getBoundingClientRect().top)))
    return tops.filter((top) => top === tops[0]).length
  }
  for (const [width, columns] of [[1400, 3], [680, 2], [420, 1]] as const) {
    await setWindowSize(app, page, width, 900)
    await expect.poll(across, { message: `tiles across at ${width}` }).toBe(columns)
    expect(await noSidewaysScroll(page), `shelf at ${width}`).toEqual([])
    // A long name is cut inside its tile, never wider than it.
    expect(await tiles(page).evaluateAll((list) => list.every((each) => Array.from(each.querySelectorAll<HTMLElement>('*')).every((part) => part.getBoundingClientRect().right <= each.getBoundingClientRect().right + 1))), `inside the tile at ${width}`).toBe(true)
  }
  await setWindowSize(app, page, 960, 800)
  await page.waitForTimeout(700)
  expect(await idleFor(page)).toEqual(IDLE)

  for (const theme of ['Charcoal', 'Midnight', 'Paper'] as const) {
    await page.keyboard.press('Control+,')
    await page.getByRole('radiogroup', { name: 'Theme' }).getByRole('radio', { name: theme }).click()
    await page.keyboard.press('Escape')
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme.toLowerCase())
    const seen = await page.evaluate(() => {
      const token = (name: string, property: 'color' | 'backgroundColor' = 'color'): string => {
        const probe = document.createElement('div')
        probe.style[property] = `var(${name})`
        document.body.append(probe)
        const value = getComputedStyle(probe)[property]
        probe.remove()
        return value
      }
      const style = (selector: string): CSSStyleDeclaration => getComputedStyle(document.querySelector(selector)!)
      return {
        ink: token('--ink'),
        sheet: token('--sheet', 'backgroundColor'),
        star: token('--star'),
        gain: token('--gain-ink'),
        loss: token('--loss-ink'),
        tile: style('.shelf-open').backgroundColor,
        title: style('.shelf-title').color,
        heading: style('.shelf-heading').color,
        starOn: style('[data-testid="shelf-star"]').color,
        won: style('.shelf-money .money-figure').color,
        lost: style('[data-testid="shelf-numbers"] .money-figure').color
      }
    })
    expect(seen.tile, `${theme} tile`).toBe(seen.sheet)
    expect(seen.title, `${theme} title`).toBe(seen.ink)
    expect(seen.heading, `${theme} heading`).toBe(seen.ink)
    expect(seen.starOn, `${theme} star`).toBe(seen.star)
    expect(seen.won, `${theme} gain`).toBe(seen.gain)
    expect(seen.lost, `${theme} loss`).toBe(seen.loss)
  }
})
