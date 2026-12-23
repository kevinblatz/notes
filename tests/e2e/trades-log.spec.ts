/**
 * Trades, the list (DAY.md 5.5) on the sample journal: the default view under day headings, the
 * list's one line and his tags, the star in a row, sorting by a heading, grouping, Filter, saved
 * views, search, the pictures layout, rows by keyboard, Export CSV, $ | R, Columns…, the empty
 * states, 2,000 entries, narrow windows and the three themes. The list holds no box.
 *
 * What is shown is checked against the pure modules (query.ts) run here on what is STORED, so a
 * figure on screen can only be right for the right reason. Every entry is made up (trades-seed.ts).
 */
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { ElectronApplication, Page } from '@playwright/test'
import { filterEntries, groupContext, groupEntries, netOf, queryContext, searchEntries, sortEntries, summarize, type QueryContext, type Summary } from '@shared/trades/query'
import type { ColumnKey, Entry, EntryData, JournalConfig, SortKey } from '@shared/trades/types'
import type { Unit } from '../../src/renderer/src/trades/format'
import { fitColumns, ROW_HEIGHT } from '../../src/renderer/src/trades/log/arrange'
import { holdsSaid } from '../../src/renderer/src/trades/log/facts'
import { tagsOf } from '../../src/renderer/src/trades/log/tags'
import { expect, test } from './fixtures'
import { makePng } from './helpers'
import { launch, removeDataDir, setWindowSize, type Launched, type LaunchOptions } from './launch'
import { blankEntry, dayRecord, FRIDAY, FRIDAY_MORNING, fromFile, logRows, noSidewaysScroll, openTrades, seedJournal, storedConfig, storedDays, storedLog, storedTrash, viewTab, wordsEntry, drawnMoney, drawn, type JournalHandle } from './trades-helpers'
import { sampleConfig, sampleEntries } from './trades-seed'

const SIZE = { width: 960, height: 900 }
const live: Launched[] = []
const dirs = new Set<string>()

async function start(options: LaunchOptions = {}): Promise<Launched> {
  const ctx = await launch({ size: SIZE, ...options })
  live.push(ctx)
  dirs.add(ctx.dataDir)
  return ctx
}

test.afterEach(async () => {
  for (const ctx of live.splice(0)) await ctx.quit()
  for (const dir of dirs) removeDataDir(dir)
  dirs.clear()
})

const setNow = (app: ElectronApplication, ms: number): Promise<void> => app.evaluate((_electron, at) => (globalThis as unknown as { __tnTest: { setNow: (ms: number) => void } }).__tnTest.setNow(at), ms)

/** The sample journal, with the trader's name set; the Trades tab open on the Log. */
async function withSample(extra: EntryData[] = [], options: LaunchOptions = {}): Promise<Launched & { ids: string[] }> {
  const ctx = await start(options)
  await setNow(ctx.app, FRIDAY_MORNING)
  const config = await storedConfig(ctx.app)
  const ids = await seedJournal(ctx.app, [...sampleEntries(), ...extra], { ...sampleConfig(), profile: { ...config.profile, name: 'Sam' } })
  await openTrades(ctx.page)
  await expect(logRows(ctx.page).first()).toBeVisible()
  return { ...ctx, ids }
}

/** What is stored, and the context query.ts needs to work on it as the window does. */
async function stored(app: ElectronApplication): Promise<{ entries: Entry[]; config: JournalConfig; ctx: QueryContext }> {
  const entries = await storedLog(app)
  const config = await storedConfig(app)
  return { entries, config, ctx: queryContext(config, entries, FRIDAY, config.ui.lens.scope) }
}

/** Store pictures (flat colours) and give back their attachment ids. */
async function seedPictures(app: ElectronApplication, count: number): Promise<string[]> {
  const pngs = Array.from({ length: count }, (_, index) => makePng(320, 200, [40 + index * 20, 120, 150]).toString('base64'))
  return app.evaluate((_electron, list) => {
    const { library } = (globalThis as unknown as { __tnTest: { library: { importImage: (input: unknown) => { id: string } } } }).__tnTest
    return list.map((b64, index) => library.importImage({ bytes: new Uint8Array(Buffer.from(b64, 'base64')), name: `chart-${index}.png`, width: 320, height: 200, preview: null }).id)
  }, pngs)
}

/** What a list holds, as its line and its headings show it. */
const onScreen = (summary: Summary, unit: Unit): string => drawn(holdsSaid(summary, unit))

const WHEN_DESC: SortKey[] = [{ by: 'when', dir: 'desc' }]
const rowIds = (page: Page): Promise<string[]> => logRows(page).evaluateAll((rows) => rows.map((row) => (row as HTMLElement).dataset.id ?? ''))
/** A heading as the pure function says it: its label, and "8 trades · 4 W 3 L · +$720" (the money stands apart on screen). */
const heads = (page: Page): Promise<Array<{ label: string; summary: string }>> =>
  page.getByTestId('log-group-head').evaluateAll((rows) =>
    rows.map((row) => ({
      label: row.querySelector('.log-group-label')?.textContent ?? '',
      summary: [row.querySelector('.log-group-summary')?.getAttribute('title') ?? '', (row.querySelector('[data-testid="log-group-figure"]')?.textContent ?? '').trim()].filter(Boolean).join(' · ')
    }))
  )
/** The list's one line as the pure function says it: "38 trades · 23 W 13 L · +$4,210". */
const lineOf = (page: Page): Promise<string> =>
  page.getByTestId('log-summary').evaluate((line) => {
    const text = line.querySelector('[data-testid="log-summary-text"]')?.textContent ?? ''
    const figure = line.querySelector('[data-testid="log-summary-money"] .money-figure')?.textContent ?? line.querySelector('[data-testid="log-summary-r"]')?.textContent ?? ''
    return [text.trim(), figure.trim()].filter(Boolean).join(' · ')
  })
const headings = (page: Page): Promise<string[]> => page.getByTestId('log-head').getByRole('columnheader').evaluateAll((cells) => cells.map((cell) => (cell as HTMLElement).dataset.column ?? '').filter(Boolean))
/** The width the list fits its columns to. */
const listWidth = (page: Page): Promise<number> => page.getByTestId('log').evaluate((log) => log.clientWidth)
/** An item of the list's "⋯" menu: 'Saved views…', 'Group by…', 'Columns…', 'Export CSV'. */
const more = async (page: Page, item: string): Promise<void> => {
  await page.getByTestId('log-more').click()
  await page.getByRole('menu', { name: 'List options' }).getByRole('menuitem', { name: new RegExp(`^${item}`) }).click()
}
const groupBy = async (page: Page, name: string): Promise<void> => {
  await more(page, 'Group by…')
  await page.getByRole('menu', { name: 'Group by' }).first().getByRole('menuitemcheckbox', { name, exact: true }).click()
}
/** The saved view showing, as the "⋯" menu names it; '' when what shows is no saved view. */
const viewName = async (page: Page): Promise<string> => {
  await page.getByTestId('log-more').click()
  const hint = await page.getByRole('menu', { name: 'List options' }).getByRole('menuitem', { name: /^Saved views…/ }).locator('.menu-hint').allTextContents()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('menu', { name: 'List options' })).toHaveCount(0)
  return hint.join('')
}
const tag = (page: Page, key: string) => page.locator(`[data-testid="log-tag"][data-key="${key}"]`)
const sortButton = (page: Page, column: string) => page.locator(`[data-testid="log-head"] [data-column="${column}"] button`)
const selectedId = (page: Page): Promise<string | null> => page.locator('[data-stop][aria-selected="true"]').first().getAttribute('data-id')
const setTheme = async (page: Page, label: 'Charcoal' | 'Midnight' | 'Paper'): Promise<void> => {
  await page.keyboard.press('Control+,')
  await page.getByRole('radiogroup', { name: 'Theme' }).getByRole('radio', { name: label }).click()
  await page.keyboard.press('Escape')
  await expect(page.locator('.sheet')).toHaveCount(0)
  await expect(page.locator('html')).toHaveAttribute('data-theme', label.toLowerCase())
}

// ---------------------------------------------------------------- the default view

test('the default view: grouped by day with today first, each day with what it made, and one line equal to query.ts on the same trades', async () => {
  const { app, page } = await withSample()
  const { entries, ctx } = await stored(app)

  // What the list holds is said once, with what it made: the sum over the stored entries, by the same function Stats uses.
  expect(await lineOf(page)).toBe(onScreen(summarize(entries, ctx), 'money'))
  // The two setups he saw and did not take (Oct 22, Nov 11) are no trades: they are counted after the tally.
  // His words alone (Nov 13, Nov 20) hold no trade of any kind, and are counted nowhere.
  await expect(page.getByTestId('log-summary-text')).toHaveText(/^\d+ trades · \d+ W \d+ L 1 BE · 2 not taken$/)
  // The money is the largest thing on the list.
  const sizes = await page.evaluate(() => Array.from(document.querySelectorAll<HTMLElement>('[data-testid="log"] *')).filter((element) => element.children.length === 0 && (element.textContent ?? '').trim() !== '').map((element) => parseFloat(getComputedStyle(element).fontSize)))
  expect(parseFloat(await page.locator('[data-testid="log-summary-money"] .money-figure').evaluate((figure) => getComputedStyle(figure).fontSize))).toBe(Math.max(...sizes))

  // One heading per trading day, newest first, each with its own trades and its own money.
  const grouping = groupEntries(sortEntries(entries, WHEN_DESC, ctx), 'day', ctx)
  const shown = await heads(page)
  expect(shown.map((head) => head.label)).toEqual(grouping.groups.map((group, index) => (index === 0 ? `Today · ${group.label}` : group.label)))
  expect(shown[0]!.label).toBe('Today · Fri Nov 27')
  expect(shown.map((head) => head.summary)).toEqual(grouping.groups.map((group) => onScreen(group.summary, 'money')))
  // Every entry is a row, in the order the shared selector gives (the trade page walks the same order).
  expect(await rowIds(page)).toEqual(grouping.groups.flatMap((group) => group.entries.map((entry) => entry.id)))
  expect(await viewName(page)).toBe('All trades')
  // The default columns (DAY.md 5.5), as many as fit this width: the day is said by the heading.
  expect(await headings(page)).toEqual(fitColumns(await listWidth(page), null, 'money', true).columns)
  expect(await headings(page)).toEqual(['star', 'time', 'side', 'size', 'in', 'out', 'confluences', 'name', 'r', 'net'])
  // A day's money stands right above the money of its trades.
  const edges = await page.evaluate(() => {
    const right = (selector: string): number => Math.round(document.querySelector(selector)!.getBoundingClientRect().right)
    return [right('[data-testid="log-group-head"] .money'), right('[data-testid="log-row"] .is-net .money')]
  })
  expect(edges[0]).toBe(edges[1])

  // A row: when, which way, how big, R and money in tabular figures, the W / L mark, the colour of its edge.
  const first = logRows(page).first()
  await expect(first).toContainText('10:40')
  await expect(first.locator('.is-side')).toHaveText('Long')
  await expect(first.locator('.is-size')).toHaveText('2 NQ')
  await expect(first).toContainText('−1R')
  await expect(first.locator('.is-net')).toHaveText('−$250')
  await expect(first.locator('.result-mark')).toHaveAttribute('data-result', 'loss')
  await expect(first).toHaveAttribute('data-tone', 'loss')
  expect(await first.locator('.log-cell.is-net .money-figure').evaluate((cell) => getComputedStyle(cell).fontVariantNumeric)).toContain('tabular-nums')
  // The prices in and out, as stored.
  const priced = entries.find((entry) => entry.data.entryPrice !== null && entry.data.exitPrice !== null)!
  const pricedRow = page.locator(`[data-testid="log-row"][data-id="${priced.id}"]`)
  await expect(pricedRow.locator('.is-in')).toHaveText((priced.data.entryPrice! / 100).toFixed(2))
  await expect(pricedRow.locator('.is-out')).toHaveText((priced.data.exitPrice! / 100).toFixed(2))
  // A run reads its count; something not taken says so and carries no mark; an entry with only words shows its first words.
  await expect(logRows(page).filter({ hasText: '×4' }).first()).toContainText('MNQ')
  await expect(logRows(page).filter({ hasText: 'Not taken' })).toHaveCount(2)
  await expect(logRows(page).filter({ hasText: 'Not taken' }).first().locator('.result-mark')).toHaveCount(0)
  await expect(logRows(page).filter({ hasText: 'slept like 4 hours last night' })).toHaveCount(1)

  // A day's heading leads to that day's page.
  await page.getByTestId('log-day-page').first().click()
  await expect(page.getByTestId('day-page')).toContainText(/Nov(ember)? 27/)
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('day-page')).toHaveCount(0)

  // A click on a row selects it and opens its page; back in the list the row is still selected.
  const third = logRows(page).nth(2)
  const thirdId = await third.getAttribute('data-id')
  await third.click()
  await expect(page.getByTestId('entry-page')).toBeVisible()
  await expect(page.getByTestId('entry-words')).toHaveText(entries.find((entry) => entry.id === thirdId)!.data.rawText)
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('entry-page')).toHaveCount(0)
  expect(await selectedId(page)).toBe(thirdId)
})

test('the list holds no box and no day record: nothing to type into, and a day’s own record is never a row, a count or a tag', async () => {
  const { app, page } = await withSample([dayRecord(FRIDAY, { rawText: 'the day as a whole, slept badly', dayNotes: { morning: 'bias is short under the weekly open', writeUps: [{ id: 'w1', at: FRIDAY_MORNING, text: 'all of it in one go' }] } })])
  expect(await storedDays(app)).toHaveLength(1)
  const { entries, ctx } = await stored(app)
  // No box anywhere in the tab, and nothing that asks him to type but the search.
  await expect(page.getByTestId('capture-box')).toHaveCount(0)
  await expect(page.locator('[data-capture-input]')).toHaveCount(0)
  await expect(page.locator('#trades-view textarea')).toHaveCount(0)
  await expect(page.locator('#trades-view input[type="text"]')).toHaveCount(1)
  // The day record is in no row, no count and no figure.
  await expect(logRows(page)).toHaveCount(entries.length)
  await expect(page.locator('#trades-view')).not.toContainText('the day as a whole')
  expect(await lineOf(page)).toBe(onScreen(summarize(entries, ctx), 'money'))
  await page.getByTestId('log-search').fill('slept badly')
  await expect(logRows(page)).toHaveCount(0)
  await page.getByTestId('log-search').fill('')
  await page.getByTestId('log-layout-pictures').click()
  await expect(page.getByTestId('log-tile')).toHaveCount(entries.length)
})

test('an entry with only a picture reads "Picture only"; an empty journal says so calmly, with his name only when it is set, and leads to today', async () => {
  const { app, page } = await start()
  await setNow(app, FRIDAY_MORNING)
  await openTrades(page)
  // Nothing logged: one line, the way to the day that takes his trades, and nothing to configure.
  await expect(page.getByTestId('log-empty').locator('p')).toHaveText('No trades yet. They come here from the day you log.')
  await expect(page.getByTestId('log-bar')).toHaveCount(0)
  await expect(page.getByTestId('log-summary')).toHaveCount(0)
  await expect(page.getByTestId('capture-box')).toHaveCount(0)
  await page.getByTestId('log-open-today').click()
  await expect(page.getByTestId('day-page')).toContainText(/Nov(ember)? 27/)
  await page.keyboard.press('Escape')
  await page.keyboard.press('Control+1')

  const second = await start()
  await setNow(second.app, FRIDAY_MORNING)
  const config = await storedConfig(second.app)
  await second.app.evaluate((_electron, next) => (globalThis as unknown as { __tnTest: JournalHandle }).__tnTest.library.saveJournalConfig(next), { ...config, profile: { ...config.profile, name: 'Sam' } })
  await openTrades(second.page)
  await expect(second.page.getByTestId('log-empty').locator('p')).toHaveText('No trades yet, Sam. They come here from the day you log.')

  const third = await start()
  await setNow(third.app, FRIDAY_MORNING)
  const [picture] = await seedPictures(third.app, 1)
  await seedJournal(third.app, [blankEntry({ shots: [{ id: 'shot-1', attachmentId: picture!, role: 'before', caption: '', width: 320, height: 200 }] }), wordsEntry('words and nothing else', { loggedAt: FRIDAY_MORNING + 60_000 })])
  await openTrades(third.page)
  await expect(logRows(third.page)).toHaveCount(2)
  await expect(logRows(third.page).nth(0)).toContainText('words and nothing else')
  await expect(logRows(third.page).nth(1)).toHaveText('Picture only')
  // No result anywhere: the line says how many and draws no figure (never a zero). A picture alone and
  // words alone hold no trade: no trade is counted, and nothing beside it.
  expect(await lineOf(third.page)).toBe('0 trades')
  await expect(third.page.getByTestId('log-summary-money')).toHaveCount(0)
  // No tags on any trade: no row of chips.
  await expect(third.page.getByTestId('log-tags')).toHaveCount(0)
})

// ---------------------------------------------------------------- his tags

test('his tags: a row of chips, most used first, each with the pure figures of its trades; several picked keep the trades that have all of them', async () => {
  const { app, page } = await withSample()
  const { entries, config, ctx } = await stored(app)
  const filters = async () => (await storedConfig(app)).ui.lens.filters
  const chips = page.getByTestId('log-tag')
  const shownChips = (): Promise<Array<{ dim: string; key: string; label: string; figures: string; on: string | null }>> =>
    chips.evaluateAll((list) => list.map((chip) => ({ dim: (chip as HTMLElement).dataset.dim ?? '', key: (chip as HTMLElement).dataset.key ?? '', label: chip.textContent ?? '', figures: (chip as HTMLElement).dataset.figures ?? '', on: chip.getAttribute('aria-pressed') })))

  // The confluences and setups on at least one trade, most used first; "More" holds the rest.
  const tags = tagsOf(entries, config.ui.lens, ctx)
  expect(tags.length).toBeGreaterThan(8)
  const leading = await shownChips()
  expect(leading.length).toBeLessThan(tags.length)
  expect(leading.map((chip) => chip.key)).toEqual(tags.slice(0, leading.length).map((each) => each.key))
  await page.getByTestId('log-tags-more').click()
  await expect(page.getByTestId('log-tags-more')).toHaveAttribute('aria-expanded', 'true')
  const all = await shownChips()
  expect(all.map((chip) => [chip.dim, chip.key, chip.label])).toEqual(tags.map((each) => [each.dim, each.key, each.label]))
  // Each chip's figures are query.ts's own over the trades that carry it; it says them when pointed at.
  for (const each of tags) {
    const carrying = entries.filter((entry) => (each.dim === 'setup' ? entry.data.setup === each.key : entry.data.confluences.some((item) => item.id === each.key)))
    expect(all.find((chip) => chip.dim === each.dim && chip.key === each.key)!.figures, each.label).toBe(holdsSaid(summarize(carrying, ctx), 'money'))
  }
  await expect(tag(page, 'fvg')).toHaveAttribute('title', `FVG · ${all.find((chip) => chip.key === 'fvg')!.figures}`)
  // No count is written on a chip: its name is all it shows.
  expect(all.every((chip) => !/\d+ trades/.test(chip.label))).toBe(true)
  await page.getByTestId('log-tags-more').click()
  await expect(chips).toHaveCount(leading.length)

  // One picked: clearly on, stored as a filter of its own, and the list's line says what those trades made.
  await tag(page, 'fvg').click()
  await expect(tag(page, 'fvg')).toHaveAttribute('aria-pressed', 'true')
  const withFvg = entries.filter((entry) => entry.data.confluences.some((item) => item.id === 'fvg'))
  await expect(logRows(page)).toHaveCount(withFvg.length)
  expect(await lineOf(page)).toBe(onScreen(summarize(withFvg, ctx), 'money'))
  await expect.poll(filters).toEqual([{ dim: 'confluence', values: ['fvg'], not: false }])
  // It is not said a second time as a filter chip.
  await expect(page.getByTestId('filter-row')).toHaveCount(0)

  // A second and a third: the trades that have ALL of them.
  await tag(page, 'sweep').click()
  const both = withFvg.filter((entry) => entry.data.confluences.some((item) => item.id === 'sweep'))
  expect(both.length).toBeGreaterThan(0)
  expect(both.length).toBeLessThan(withFvg.length)
  await expect(logRows(page)).toHaveCount(both.length)
  expect(new Set(await rowIds(page))).toEqual(new Set(both.map((entry) => entry.id)))
  expect(await lineOf(page)).toBe(onScreen(summarize(both, ctx), 'money'))
  await tag(page, 'silver-bullet').click()
  const three = both.filter((entry) => entry.data.setup === 'silver-bullet')
  expect(three.length).toBeGreaterThan(0)
  await expect(logRows(page)).toHaveCount(three.length)
  expect(await lineOf(page)).toBe(onScreen(summarize(three, ctx), 'money'))
  await expect.poll(filters).toEqual([
    { dim: 'confluence', values: ['fvg'], not: false },
    { dim: 'confluence', values: ['sweep'], not: false },
    { dim: 'setup', values: ['silver-bullet'], not: false }
  ])
  // The same rows and the same line as the pure lens gives.
  const lens = (await storedConfig(app)).ui.lens
  expect(new Set(await rowIds(page))).toEqual(new Set(filterEntries(entries, lens, ctx).map((entry) => entry.id)))
  // The chips keep their places and their figures; a tag that never stands with these is dimmed, not gone.
  const now = await shownChips()
  expect(now.filter((chip) => chip.on === 'true').map((chip) => chip.key)).toEqual(['fvg', 'sweep', 'silver-bullet'])
  expect(now.find((chip) => chip.key === 'fvg')!.figures).toBe(all.find((chip) => chip.key === 'fvg')!.figures)
  const dimmed = tagsOf(entries, lens, ctx).filter((each) => each.none).map((each) => each.key)
  expect(dimmed).toContain('judas')
  await page.getByTestId('log-tags-more').click()
  expect(await page.locator('[data-testid="log-tag"].is-none').evaluateAll((list) => list.map((chip) => (chip as HTMLElement).dataset.key))).toEqual(dimmed)
  await page.getByTestId('log-tags-more').click()

  // One click takes a picked chip off.
  await tag(page, 'sweep').click()
  await expect(tag(page, 'sweep')).toHaveAttribute('aria-pressed', 'false')
  const two = withFvg.filter((entry) => entry.data.setup === 'silver-bullet')
  await expect(logRows(page)).toHaveCount(two.length)
  await expect.poll(filters).toEqual([{ dim: 'confluence', values: ['fvg'], not: false }, { dim: 'setup', values: ['silver-bullet'], not: false }])

  // By keyboard: the row is one Tab stop (the first picked chip), ← → move along it, Enter and Space pick.
  await page.getByTestId('log-more').focus()
  await page.keyboard.press('Tab')
  await expect(tag(page, 'fvg')).toBeFocused()
  await page.keyboard.press('ArrowRight')
  await expect(chips.nth(1)).toBeFocused()
  await page.keyboard.press('End')
  await expect(page.getByTestId('log-tags-more')).toBeFocused()
  await page.keyboard.press('Home')
  await expect(tag(page, 'fvg')).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(tag(page, 'fvg')).toHaveAttribute('aria-pressed', 'false')
  await expect(tag(page, 'fvg')).toBeFocused()
  await page.keyboard.press('Space')
  await expect(tag(page, 'fvg')).toHaveAttribute('aria-pressed', 'true')
  await page.keyboard.press('Space')
  await tag(page, 'silver-bullet').click()
  await expect.poll(filters).toEqual([])
  await expect(logRows(page)).toHaveCount(entries.length)
  expect(await lineOf(page)).toBe(onScreen(summarize(entries, ctx), 'money'))
})

test('the star in a row: stored, shown, on the Starred shelf in Study, and a filter of the list', async () => {
  const { app, page, ids } = await withSample()
  const { entries } = await stored(app)
  const starredAt = async (id: string): Promise<number | null> => (await storedLog(app)).find((entry) => entry.id === id)?.data.starredAt ?? null
  const rowOf = (id: string) => page.locator(`[data-testid="log-row"][data-id="${id}"]`)
  const shown = await rowIds(page)
  const [first, second] = [shown[0]!, shown[3]!]
  expect(ids).toContain(first)

  // Off, a star waits out of sight; pointed at, it shows, and a click stars the trade without opening it.
  const star = rowOf(first).getByTestId('log-star')
  expect(await star.evaluate((button) => getComputedStyle(button).opacity)).toBe('0')
  await rowOf(first).hover()
  expect(await star.evaluate((button) => getComputedStyle(button).opacity)).toBe('1')
  await star.click()
  await expect(star).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByTestId('entry-page')).toHaveCount(0)
  await expect.poll(() => starredAt(first).then((at) => typeof at)).toBe('number')
  // On, it stays in sight wherever the pointer is.
  await page.getByTestId('log-search').hover()
  expect(await star.evaluate((button) => getComputedStyle(button).opacity)).toBe('1')
  // Never a Tab stop of its own: the list is one stop.
  expect(await star.getAttribute('tabindex')).toBe('-1')
  await rowOf(second).hover()
  await rowOf(second).getByTestId('log-star').click()
  await expect.poll(() => starredAt(second).then((at) => typeof at)).toBe('number')

  // Starred is a filter of the list.
  await page.getByTestId('log-filter').click()
  await page.getByTestId('log-filter-input').fill('starred')
  await expect(page.getByTestId('log-filter-option')).toHaveText([/^Starred trades2$/])
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('filter-chip')).toHaveText(['Starred'])
  expect(await rowIds(page)).toEqual([first, second])
  await expect.poll(async () => (await storedConfig(app)).ui.lens.filters).toEqual([{ dim: 'starred', values: ['yes'], not: false }])
  await page.getByTestId('filter-clear').click()
  await expect(logRows(page)).toHaveCount(entries.length)

  // Both are on the shelf in Study, the newest star first.
  await viewTab(page, 'study').click()
  await expect(page.getByTestId('shelf-tile')).toHaveCount(2)
  expect(await page.getByTestId('shelf-tile').evaluateAll((tiles) => tiles.map((tile) => (tile as HTMLElement).dataset.id))).toEqual([second, first])

  // Ctrl+Z takes the last star back: stored, off the shelf, and off in the list.
  await page.keyboard.press('Control+z')
  await expect(page.getByTestId('shelf-tile')).toHaveCount(1)
  await expect.poll(() => starredAt(second)).toBeNull()
  await viewTab(page, 'log').click()
  await expect(rowOf(second).getByTestId('log-star')).toHaveAttribute('aria-pressed', 'false')
  await expect(rowOf(first).getByTestId('log-star')).toHaveAttribute('aria-pressed', 'true')
})

// ---------------------------------------------------------------- sorting

test('a heading click sorts down, up, off; Shift-click adds a second key; the sorted heading carries its arrow and aria-sort', async () => {
  const { app, page } = await withSample()
  const { entries, ctx } = await stored(app)
  await groupBy(page, 'No grouping')
  const order = (keys: SortKey[]): string[] => sortEntries(entries, keys.length > 0 ? keys : WHEN_DESC, ctx).map((entry) => entry.id)
  const sortOf = async (): Promise<SortKey[]> => (await storedConfig(app)).ui.arrangement.sort
  const ariaSort = (column: string): Promise<string | null> => page.locator(`[data-testid="log-head"] [data-column="${column}"]`).getAttribute('aria-sort')

  // As it starts: newest first, and the Time heading says so.
  expect(await rowIds(page)).toEqual(order(WHEN_DESC))
  expect(await ariaSort('time')).toBe('descending')
  expect(await ariaSort('net')).toBe('none')
  // Columns that cannot sort have no aria-sort and no button.
  expect(await ariaSort('side')).toBeNull()
  await expect(page.locator('[data-testid="log-head"] [data-column="side"] button')).toHaveCount(0)

  // Down.
  await sortButton(page, 'net').click()
  expect(await ariaSort('net')).toBe('descending')
  expect(await ariaSort('time')).toBe('none')
  expect(await rowIds(page)).toEqual(order([{ by: 'net', dir: 'desc' }]))
  await expect(sortButton(page, 'net').locator('svg')).toHaveCount(1)

  // A second key with Shift: setups A to Z would tie, so R breaks the ties of net.
  await sortButton(page, 'r').click({ modifiers: ['Shift'] })
  const two: SortKey[] = [{ by: 'net', dir: 'desc' }, { by: 'r', dir: 'desc' }]
  expect(await rowIds(page)).toEqual(order(two))
  expect(await ariaSort('r')).toBe('descending')
  await expect(page.locator('[data-testid="log-head"] [data-column="net"] .log-sort-place')).toHaveText('1')
  await expect(page.locator('[data-testid="log-head"] [data-column="r"] .log-sort-place')).toHaveText('2')
  await expect.poll(sortOf).toEqual(two)

  // By the keyboard: Enter on the heading steps it, Shift+Enter keeps the other key.
  await sortButton(page, 'r').focus()
  await page.keyboard.press('Shift+Enter')
  expect(await ariaSort('r')).toBe('ascending')
  expect(await rowIds(page)).toEqual(order([{ by: 'net', dir: 'desc' }, { by: 'r', dir: 'asc' }]))

  // A plain click makes Net the only key again and steps it: up, then off.
  await sortButton(page, 'net').click()
  expect(await ariaSort('net')).toBe('ascending')
  expect(await ariaSort('r')).toBe('none')
  expect(await rowIds(page)).toEqual(order([{ by: 'net', dir: 'asc' }]))
  await sortButton(page, 'net').click()
  expect(await ariaSort('net')).toBe('none')
  // Off is never "no particular order": newest first.
  expect(await rowIds(page)).toEqual(order([]))
  await expect.poll(sortOf).toEqual([])
  // Sorting never changes what the list's line adds up.
  expect(await lineOf(page)).toBe(onScreen(summarize(entries, ctx), 'money'))
})

// ---------------------------------------------------------------- grouping

test('grouping by setup, by confluence (rows repeat, no grand total) and by account (each group’s money is that account’s)', async () => {
  const { app, page } = await withSample()
  const { entries, ctx } = await stored(app)
  const sorted = sortEntries(entries, WHEN_DESC, ctx)
  const expectGroups = async (dim: 'setup' | 'confluence' | 'account'): Promise<ReturnType<typeof groupEntries>> => {
    const grouping = groupEntries(sorted, dim, ctx)
    const shown = await heads(page)
    expect(shown.map((head) => head.label)).toEqual(grouping.groups.map((group) => group.label))
    expect(shown.map((head) => head.summary)).toEqual(grouping.groups.map((group) => onScreen(group.summary, 'money')))
    expect(await rowIds(page)).toEqual(grouping.groups.flatMap((group) => group.entries.map((entry) => entry.id)))
    return grouping
  }

  await groupBy(page, 'Setup')
  const bySetup = await expectGroups('setup')
  expect(bySetup.overlapping).toBe(false)
  // No day headings now, so every row carries its date.
  expect(await headings(page)).toContain('date')
  await expect(page.getByTestId('log-day-page')).toHaveCount(0)
  await expect(page.getByTestId('log-repeat')).toHaveCount(0)
  expect(await lineOf(page)).toBe(onScreen(summarize(entries, ctx), 'money'))
  await expect.poll(async () => (await storedConfig(app)).ui.arrangement.group).toBe('setup')
  // The menu says which grouping is on.
  await page.getByTestId('log-more').click()
  await expect(page.getByRole('menuitem', { name: /^Group by…/ }).locator('.menu-hint')).toHaveText('Setup')
  await page.keyboard.press('Escape')

  // November only from here on, so that every row of the groupings below is in the page at once.
  await page.getByTestId('lens-period').click()
  await page.getByRole('menuitemcheckbox', { name: 'This month' }).click()
  const { config } = await stored(app)
  const month = filterEntries(entries, { ...config.ui.lens, period: { type: 'month' } }, ctx)
  expect(month.length).toBeGreaterThan(15)
  expect(month.length).toBeLessThan(entries.length)
  const sortedMonth = sortEntries(month, WHEN_DESC, ctx)
  const expectMonthGroups = async (dim: 'confluence' | 'account'): Promise<ReturnType<typeof groupEntries>> => {
    const grouping = groupEntries(sortedMonth, dim, ctx)
    const shown = await heads(page)
    expect(shown.map((head) => head.label)).toEqual(grouping.groups.map((group) => group.label))
    expect(shown.map((head) => head.summary)).toEqual(grouping.groups.map((group) => onScreen(group.summary, 'money')))
    expect(await rowIds(page)).toEqual(grouping.groups.flatMap((group) => group.entries.map((entry) => entry.id)))
    return grouping
  }

  // A grouping that repeats rows says so and drops the grand total: its headings would not add up to it.
  await groupBy(page, 'Confluence')
  const byConfluence = await expectMonthGroups('confluence')
  expect(byConfluence.overlapping).toBe(true)
  expect((await rowIds(page)).length).toBeGreaterThan(month.length)
  await expect(page.getByTestId('log-repeat')).toHaveText('rows repeat')
  // Without a total, the line says only how many trades he took: the ones his file brought (the 11th's
  // missed setup is none, and neither are his words alone on the 13th and the 20th). Three trades logged as one count as three.
  const took = month.filter((entry) => !entry.data.missed && !!entry.data.imported)
  const inOne = took.filter((entry) => entry.data.kind === 'run')
  expect(inOne.map((entry) => entry.data.tradeCountMin)).toEqual([3])
  expect(await lineOf(page)).toBe(`${took.length - 1 + 3} trades`)

  // By account: a heading's money, and each row's under it, is that account's alone.
  await groupBy(page, 'Account')
  const byAccount = await expectMonthGroups('account')
  const pa = byAccount.groups.find((group) => group.label === 'Apex PA')!
  const paHead = page.locator('[data-testid="log-group-head"][data-group="acct-apex-pa"]')
  await expect(paHead.locator('.log-group-summary')).toHaveText(onScreen(pa.summary, 'money').split(' · ').slice(0, -1).join(' · '))
  await expect(paHead.getByTestId('log-group-figure')).toHaveText(drawnMoney(pa.summary.net))
  const paRows = page.locator('[data-testid="log-row"][data-group="acct-apex-pa"]')
  await expect(paRows).toHaveCount(pa.entries.length)
  const inside = groupContext(pa, ctx)
  for (const index of [0, 1, 2]) {
    const entry = pa.entries[index]!
    await expect(paRows.nth(index).locator('.log-cell.is-net')).toHaveText(drawnMoney(netOf(entry, inside).cents))
    // The whole entry made more than this one account did.
    expect(netOf(entry, ctx).cents).not.toBe(netOf(entry, inside).cents)
  }
  await expect(page.getByTestId('log-repeat')).toBeVisible()
})

// ---------------------------------------------------------------- + Filter

test('Filter: one type-ahead with counts adds a filter; "Is not" adds a "not this"; the chips show under the tools; a single tag picked there lights its chip; Clear filters empties them', async () => {
  const { app, page } = await withSample()
  const { entries, ctx } = await stored(app)
  const filters = async () => (await storedConfig(app)).ui.lens.filters
  const silver = entries.filter((entry) => entry.data.setup === 'silver-bullet')

  // By typing: any part of the value or of what it is.
  await page.getByTestId('log-filter').click()
  const input = page.getByTestId('log-filter-input')
  await expect(input).toBeFocused()
  // Untyped, the idea leads and each value says how many entries have it.
  await expect(page.getByTestId('log-filter-option').first()).toHaveText(`Silver Bullet${silver.length}`)
  await input.fill('silver')
  const options = page.getByTestId('log-filter-option')
  await expect(options.first()).toContainText('Silver Bullet')
  await expect(options.first()).toHaveAccessibleName(`Setup: Silver Bullet, ${silver.length} entries`)
  await page.keyboard.press('Enter')
  await expect(page.getByRole('dialog', { name: 'Add a filter' })).toHaveCount(0)
  await expect(page.getByTestId('log-filter')).toBeFocused()
  // One setup kept is one of his tags: its chip is on in the row of tags, and nothing says it twice.
  await expect(tag(page, 'silver-bullet')).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByTestId('filter-row')).toHaveCount(0)
  await expect(logRows(page)).toHaveCount(silver.length)
  await expect.poll(filters).toEqual([{ dim: 'setup', values: ['silver-bullet'], not: false }])
  // The list's line follows the rows.
  const silverCtx = (await stored(app)).ctx
  expect(await lineOf(page)).toBe(onScreen(summarize(silver, silverCtx), 'money'))

  // "Not this", with the switch: silver bullets that were not losses.
  await page.getByTestId('log-filter').click()
  await page.getByRole('radio', { name: 'Is not' }).click()
  await page.getByTestId('log-filter-input').fill('result loss')
  await expect(page.getByTestId('log-filter-option')).toHaveCount(1)
  await page.getByTestId('log-filter-option').click()
  await expect(page.getByTestId('filter-chip')).toHaveText(['Result: not Loss'])
  // The chips stand under the tools that made them, above the list's line.
  await expect(page.getByTestId('filter-row')).toHaveCount(1)
  const below = async (upper: string, lower: string): Promise<boolean> => {
    const [a, b] = await Promise.all([page.getByTestId(upper).boundingBox(), page.getByTestId(lower).boundingBox()])
    return a !== null && b !== null && a.y + a.height <= b.y + 1
  }
  expect(await below('log-filter', 'filter-row')).toBe(true)
  expect(await below('filter-row', 'log-summary')).toBe(true)
  expect(await below('log-summary', 'log-tags')).toBe(true)
  const notLost = silver.filter((entry) => entry.data.missed || entry.data.outcome !== 'loss')
  await expect(logRows(page)).toHaveCount(notLost.length)
  await expect.poll(filters).toEqual([{ dim: 'setup', values: ['silver-bullet'], not: false }, { dim: 'outcome', values: ['loss'], not: true }])

  // A second value of the same dimension joins the first ("this or that"): no longer one tag, so it is a chip of the filter row.
  await page.getByTestId('log-filter').click()
  await page.getByTestId('log-filter-input').fill('judas')
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('filter-chip').first()).toHaveText('Setup: Silver Bullet or Judas Swing')
  await expect(tag(page, 'silver-bullet')).toHaveAttribute('aria-pressed', 'false')
  // Shift+Enter is "not this" without the switch.
  await page.getByTestId('log-filter').click()
  await page.getByTestId('log-filter-input').fill('kind didn')
  await expect(page.getByTestId('log-filter-option')).toHaveText([/^Didn’t take it/])
  await page.keyboard.press('Shift+Enter')
  await expect(page.getByTestId('filter-chip')).toHaveCount(3)
  await expect(page.getByTestId('filter-chip').last()).toContainText('not Didn’t take it')
  const expected = entries.filter((entry) => (entry.data.setup === 'silver-bullet' || entry.data.setup === 'judas') && !entry.data.missed && entry.data.outcome !== 'loss')
  await expect(logRows(page)).toHaveCount(expected.length)
  expect(new Set(await rowIds(page))).toEqual(new Set(expected.map((entry) => entry.id)))

  // Esc closes the picker without adding anything.
  await page.getByTestId('log-filter').click()
  await page.getByTestId('log-filter-input').fill('zzzz')
  await expect(page.getByText('Nothing by that name')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('filter-chip')).toHaveCount(3)

  // Filters that leave nothing (losses among entries that are not losses): one calm line and the way back.
  await page.getByTestId('log-filter').click()
  await page.getByTestId('log-filter-input').fill('result loss')
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('filter-chip')).toHaveCount(4)
  await expect(logRows(page)).toHaveCount(0)
  const empty = page.getByTestId('log-empty')
  await expect(empty).toContainText('Nothing matches.')
  expect(await lineOf(page)).toBe('0 trades')
  await empty.getByRole('button', { name: 'Clear filters' }).click()
  await expect(page.getByTestId('filter-row')).toHaveCount(0)
  await expect(logRows(page)).toHaveCount(entries.length)
  await expect.poll(filters).toEqual([])
  expect(ctx.today).toBe(FRIDAY)
})

// ---------------------------------------------------------------- saved views

test('a saved view: made from what is showing, applied after changing things, renamed and removed, and stored each time', async () => {
  const { app, page } = await withSample()
  const views = async () => (await storedConfig(app)).views.filter((view) => !view.builtIn)
  // The saved views live in the list's "⋯" menu; the view showing is named there.
  const moreButton = page.getByTestId('log-more')
  const openMenu = async () => {
    await more(page, 'Saved views…')
    return page.getByRole('menu', { name: 'Saved views' }).first()
  }

  // Built-ins first; one of them puts its lens and arrangement in place.
  let menu = await openMenu()
  await expect(menu.getByRole('menuitemcheckbox')).toHaveText(['All trades', 'This week', 'By setup', 'Not looked at yet', 'Needs your notes', 'Mistakes', 'Got away with it', 'Missed'])
  await expect(menu.getByRole('menuitemcheckbox', { name: 'All trades' })).toHaveAttribute('aria-checked', 'true')
  await menu.getByRole('menuitemcheckbox', { name: 'Got away with it' }).click()
  expect(await viewName(page)).toBe('Got away with it')
  await expect(page.getByTestId('filter-chip')).toHaveText(['Plan: Broke a rule', 'Result: Win'])
  await expect.poll(async () => (await storedConfig(app)).ui.activeViewId).toBe('got-away')

  // Something of his own: silver bullets by session, best first.
  menu = await openMenu()
  await menu.getByRole('menuitemcheckbox', { name: 'All trades' }).click()
  await page.getByTestId('log-filter').click()
  await page.getByTestId('log-filter-input').fill('silver')
  await page.keyboard.press('Enter')
  await groupBy(page, 'Session')
  await sortButton(page, 'net').click()
  expect(await viewName(page)).toBe('')
  const rowsThen = await rowIds(page)

  menu = await openMenu()
  await menu.getByRole('menuitem', { name: 'Save this view…' }).click()
  const name = page.getByTestId('log-view-name')
  await expect(name).toBeFocused()
  // Enter with nothing typed keeps the box open and saves nothing.
  await page.keyboard.press('Enter')
  await expect(name).toBeVisible()
  expect(await views()).toEqual([])
  await name.fill('Silver by session')
  await page.keyboard.press('Enter')
  await expect(name).toHaveCount(0)
  await expect(moreButton).toBeFocused()
  expect(await viewName(page)).toBe('Silver by session')
  await expect.poll(views).toMatchObject([
    {
      name: 'Silver by session',
      builtIn: false,
      lens: { filters: [{ dim: 'setup', values: ['silver-bullet'], not: false }], period: { type: 'all' }, scope: { type: 'all' } },
      arrangement: { group: 'session', sort: [{ by: 'net', dir: 'desc' }], layout: 'table' }
    }
  ])
  const saved = (await views())[0]!
  await expect.poll(async () => (await storedConfig(app)).ui.activeViewId).toBe(saved.id)

  // Change things: the view is no longer the one showing. Applying it brings all of it back.
  await groupBy(page, 'No grouping')
  await tag(page, 'silver-bullet').click()
  await expect(tag(page, 'silver-bullet')).toHaveAttribute('aria-pressed', 'false')
  expect(await viewName(page)).toBe('')
  await expect(logRows(page)).not.toHaveCount(rowsThen.length)
  menu = await openMenu()
  await expect(menu.getByRole('menuitemcheckbox').last()).toHaveText('Silver by session')
  await menu.getByRole('menuitemcheckbox', { name: 'Silver by session' }).click()
  await expect.poll(() => viewName(page)).toBe('Silver by session')
  await expect(tag(page, 'silver-bullet')).toHaveAttribute('aria-pressed', 'true')
  await expect.poll(async () => (await storedConfig(app)).ui.arrangement.group).toBe('session')
  expect(await rowIds(page)).toEqual(rowsThen)

  // Rename: the same view under a new name.
  menu = await openMenu()
  await menu.getByRole('menuitem', { name: 'Rename “Silver by session”…' }).click()
  await expect(page.getByTestId('log-view-name')).toHaveValue('Silver by session')
  await page.getByTestId('log-view-name').fill('SB sessions')
  await page.getByTestId('log-view-save').click()
  expect(await viewName(page)).toBe('SB sessions')
  await expect.poll(async () => (await views()).map((view) => [view.id, view.name])).toEqual([[saved.id, 'SB sessions']])

  // Remove: what is showing stays, the name goes; the toast's Undo brings the view back.
  menu = await openMenu()
  await menu.getByRole('menuitem', { name: 'Remove “SB sessions”' }).click()
  expect(await viewName(page)).toBe('')
  expect(await rowIds(page)).toEqual(rowsThen)
  await expect.poll(views).toEqual([])
  await page.locator('.toast').filter({ hasText: 'Removed the view “SB sessions”' }).getByRole('button', { name: 'Undo' }).click()
  await expect.poll(async () => (await views()).map((view) => view.name)).toEqual(['SB sessions'])
  menu = await openMenu()
  await menu.getByRole('menuitemcheckbox', { name: 'SB sessions' }).click()
  menu = await openMenu()
  await menu.getByRole('menuitem', { name: 'Remove “SB sessions”' }).click()
  await expect.poll(views).toEqual([])
  // Built-in views cannot be renamed or removed.
  menu = await openMenu()
  await menu.getByRole('menuitemcheckbox', { name: 'By setup' }).click()
  menu = await openMenu()
  await expect(menu.getByRole('menuitem')).toHaveText(['Save this view…'])
})

// ---------------------------------------------------------------- search

test('search narrows the rows and the list’s line; Esc clears the text first; nothing found offers "Clear search"', async () => {
  const { app, page } = await withSample()
  const { entries, ctx } = await stored(app)
  const search = page.getByTestId('log-search')
  const found = (query: string): Entry[] => {
    const ids = new Set(searchEntries(entries, query, ctx).map((result) => result.id))
    return entries.filter((entry) => ids.has(entry.id))
  }

  await search.fill('unicorn')
  const unicorn = found('unicorn')
  expect(unicorn.length).toBeGreaterThan(0)
  await expect(logRows(page)).toHaveCount(unicorn.length)
  expect(new Set(await rowIds(page))).toEqual(new Set(unicorn.map((entry) => entry.id)))
  expect(await lineOf(page)).toBe(onScreen(summarize(unicorn, ctx), 'money'))
  // The search is never stored.
  expect(JSON.stringify((await storedConfig(app)).ui)).not.toContain('unicorn')

  // Esc with text clears it and stays in the box; Esc again leaves the box.
  await search.focus()
  await page.keyboard.press('Escape')
  await expect(search).toHaveValue('')
  await expect(search).toBeFocused()
  await expect(logRows(page)).toHaveCount(entries.length)
  await page.keyboard.press('Escape')
  await expect(search).not.toBeFocused()
  await expect(page.getByTestId('log')).toBeVisible()

  // Nothing found.
  await search.fill('zzqqxx')
  await expect(logRows(page)).toHaveCount(0)
  await expect(page.getByTestId('log-empty')).toContainText('Nothing matches.')
  await expect(page.getByTestId('log-empty').getByRole('button', { name: 'Clear filters' })).toHaveCount(0)
  await page.getByTestId('log-empty').getByRole('button', { name: 'Clear search' }).click()
  await expect(search).toHaveValue('')
  await expect(logRows(page)).toHaveCount(entries.length)

  // The small ✕ in the box does the same.
  await search.fill('lunch')
  await expect(logRows(page)).toHaveCount(found('lunch').length)
  await page.getByRole('button', { name: 'Clear search' }).click()
  await expect(logRows(page)).toHaveCount(entries.length)
})

// ---------------------------------------------------------------- pictures

test('the pictures layout: a tile per entry with its cover picture or its first words, under the headings with their summaries, two across at 680 and four from 1280, opened by Enter', async () => {
  const ctx = await start()
  const { app, page } = ctx
  await setNow(app, FRIDAY_MORNING)
  const [before, entryShot, only] = await seedPictures(app, 3)
  const entries = sampleEntries()
  const last = entries[entries.length - 1]!
  const secondLast = entries[entries.length - 2]!
  // The newest entry has a "before" and an "entry" picture: the entry picture is its cover.
  last.shots = [
    { id: 'shot-a', attachmentId: before!, role: 'before', caption: 'before the open', width: 320, height: 200 },
    { id: 'shot-b', attachmentId: entryShot!, role: 'entry', caption: 'the entry', width: 320, height: 200 }
  ]
  secondLast.shots = [{ id: 'shot-c', attachmentId: only!, role: 'after', caption: '', width: 320, height: 200 }]
  await seedJournal(app, entries, sampleConfig())
  await openTrades(page)
  await expect(logRows(page).first()).toBeVisible()

  await page.getByTestId('log-layout-pictures').click()
  await expect(page.getByTestId('log')).toHaveAttribute('data-layout', 'pictures')
  await expect(page.getByTestId('log-table')).toHaveCount(0)
  const tiles = page.getByTestId('log-tile')
  await expect(tiles).toHaveCount(entries.length)
  await expect.poll(async () => (await storedConfig(app)).ui.arrangement.layout).toBe('pictures')

  // Cover: the entry picture when there is one, else the first; "2 pictures" says there is more.
  const firstTile = tiles.nth(0)
  await expect(firstTile.locator('img')).toHaveAttribute('src', new RegExp(entryShot!))
  await expect(firstTile).toContainText('2 pictures')
  await expect(firstTile.locator('.log-tile-line')).toHaveText('10:40 · NQ long · Silver Bullet')
  // Under its day heading (Group: Day, with its summary) the tile does not say the day again.
  await expect(page.getByTestId('log-group-head').first()).toContainText('Today · Fri Nov 27')
  await expect(page.getByTestId('log-group-head').first().locator('.log-group-summary')).not.toHaveText('')
  await expect(firstTile.locator('.log-tile-day')).toHaveCount(0)
  await expect(firstTile).toContainText('−$250')
  await expect(tiles.nth(1).locator('img')).toHaveAttribute('src', new RegExp(only!))
  // No picture: a quiet tile with the first words.
  await expect(tiles.nth(2).locator('img')).toHaveCount(0)
  await expect(tiles.nth(2).locator('.log-tile-words')).toContainText('shouldnt have taken a second one')
  await expect.poll(() => firstTile.locator('img').evaluate((img) => (img as HTMLImageElement).naturalWidth)).toBe(320)

  // Three across here (960), two at 680, four from 1280; never a sideways scroll. (Counted with no
  // grouping, so one day's few tiles do not cut the row short; each tile then says its day.)
  await groupBy(page, 'No grouping')
  await expect(page.getByTestId('log-group-head')).toHaveCount(0)
  await expect(firstTile.locator('.log-tile-day')).toHaveText('Fri Nov 27')
  const across = async (): Promise<number> => {
    const tops = await tiles.evaluateAll((list) => list.slice(0, 6).map((tile) => Math.round(tile.getBoundingClientRect().top)))
    return tops.filter((top) => top === tops[0]).length
  }
  expect(await across()).toBe(3)
  await setWindowSize(app, page, 680, 900)
  await expect.poll(across).toBe(2)
  expect(await noSidewaysScroll(page)).toEqual([])
  await setWindowSize(app, page, 1280, 900)
  await expect.poll(across).toBe(4)
  await setWindowSize(app, page, 420, 760)
  await expect.poll(across).toBe(2)
  expect(await noSidewaysScroll(page)).toEqual([])
  await setWindowSize(app, page, 960, 900)

  // Under another grouping the headings stay, with their summaries; and under days again.
  await groupBy(page, 'Setup')
  await expect(page.getByTestId('log-group-head').first()).toContainText('Silver Bullet')
  await groupBy(page, 'Day')
  await expect(page.getByTestId('log-group-head').first()).toContainText('Today · Fri Nov 27')

  // By keyboard: → and ↓ move over the tiles, Enter opens.
  await page.getByTestId('log-tiles').focus()
  await page.keyboard.press('ArrowRight')
  await expect(tiles.nth(0)).toHaveAttribute('aria-selected', 'true')
  await page.keyboard.press('ArrowRight')
  await expect(tiles.nth(1)).toHaveAttribute('aria-selected', 'true')
  await page.keyboard.press('ArrowDown')
  await expect(tiles.nth(4)).toHaveAttribute('aria-selected', 'true')
  await page.keyboard.press('ArrowUp')
  await page.keyboard.press('ArrowLeft')
  await expect(tiles.nth(0)).toHaveAttribute('aria-selected', 'true')
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('entry-page')).toBeVisible()
  await expect(page.getByTestId('entry-words')).toHaveText(last.rawText)
  await page.keyboard.press('Escape')
  // A click opens too.
  await tiles.nth(2).click()
  await expect(page.getByTestId('entry-words')).toContainText('shouldnt have taken a second one')
})

// ---------------------------------------------------------------- the keyboard

test('rows by keyboard only: Tab reaches the list, arrows move the selection, Enter opens, Delete trashes and Undo brings it back; the selection survives a new sort and grouping', async () => {
  const { app, page } = await withSample()
  const { entries } = await stored(app)
  const table = page.getByTestId('log-table')
  const ids = await rowIds(page)

  // Tab from the tools' last control goes to his tags (one stop for the row), then lands on the list, which selects its first row.
  await page.getByTestId('log-more').focus()
  await page.keyboard.press('Tab')
  await expect(page.getByTestId('log-tag').first()).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(table).toBeFocused()
  expect(await selectedId(page)).toBe(ids[0])
  await expect(table).toHaveAttribute('aria-activedescendant', await logRows(page).first().getAttribute('id') as string)

  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('ArrowDown')
  expect(await selectedId(page)).toBe(ids[2])
  await page.keyboard.press('ArrowUp')
  expect(await selectedId(page)).toBe(ids[1])
  await page.keyboard.press('End')
  expect(await selectedId(page)).toBe(ids[ids.length - 1])
  // Kept in view: the last row is inside the viewport.
  const inView = (): Promise<boolean> =>
    page.locator('[data-stop][aria-selected="true"]').evaluate((row) => {
      const box = row.getBoundingClientRect()
      const head = document.querySelector('[data-testid="log-head"]')!.getBoundingClientRect()
      return box.top >= head.bottom - 1 && box.bottom <= window.innerHeight + 1
    })
  expect(await inView()).toBe(true)
  await page.keyboard.press('ArrowDown')
  expect(await selectedId(page)).toBe(ids[ids.length - 1])
  await page.keyboard.press('Home')
  expect(await selectedId(page)).toBe(ids[0])
  expect(await inView()).toBe(true)
  await page.keyboard.press('PageDown')
  expect(await selectedId(page)).not.toBe(ids[0])
  await page.keyboard.press('Home')

  // The selection is drawn in ink, not in the accent (teal means gain here).
  const colours = await page.evaluate(() => {
    const probe = document.createElement('div')
    probe.style.color = 'var(--accent)'
    document.body.append(probe)
    const accent = getComputedStyle(probe).color
    probe.style.color = 'var(--ink)'
    const ink = getComputedStyle(probe).color
    probe.remove()
    const row = getComputedStyle(document.querySelector('[data-stop][aria-selected="true"]')!)
    return { accent, ink, shadow: row.boxShadow, background: row.backgroundColor }
  })
  // A wash of ink over the row; its edge keeps the colour of how the trade went.
  expect(colours.background).not.toBe('rgba(0, 0, 0, 0)')
  expect(colours.shadow).not.toContain(colours.accent)
  expect(colours.background).not.toContain(colours.accent)

  // S stars the selected row and S again takes the star off: stored each time, one Undo step each.
  await page.keyboard.press('s')
  await expect(logRows(page).first().getByTestId('log-star')).toHaveAttribute('aria-pressed', 'true')
  await expect.poll(async () => typeof (await storedLog(app)).find((entry) => entry.id === ids[0])?.data.starredAt).toBe('number')
  await page.keyboard.press('s')
  await expect(logRows(page).first().getByTestId('log-star')).toHaveAttribute('aria-pressed', 'false')
  await expect.poll(async () => (await storedLog(app)).find((entry) => entry.id === ids[0])?.data.starredAt ?? null).toBeNull()
  await expect(table).toBeFocused()

  // Enter opens that entry's page; Esc comes back to the same row with the keyboard still on the list.
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('entry-page')).toBeVisible()
  await expect(page.getByTestId('entry-words')).toHaveText(entries.find((entry) => entry.id === ids[1])!.data.rawText)
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('entry-page')).toHaveCount(0)
  await expect(table).toBeFocused()
  expect(await selectedId(page)).toBe(ids[1])

  // A new sort and a new grouping: the same entry stays selected, and in view.
  await page.keyboard.press('End')
  const lastId = ids[ids.length - 1]!
  await groupBy(page, 'Setup')
  expect(await selectedId(page)).toBe(lastId)
  expect(await inView()).toBe(true)
  await sortButton(page, 'net').click()
  expect(await selectedId(page)).toBe(lastId)
  expect(await inView()).toBe(true)
  await groupBy(page, 'Day')
  await sortButton(page, 'time').click()
  expect(await selectedId(page)).toBe(lastId)

  // Delete: to Trash, with the toast's Undo; the selection moves to the row that takes its place.
  await table.focus()
  await page.keyboard.press('Home')
  await page.keyboard.press('ArrowDown')
  expect(await selectedId(page)).toBe(ids[1])
  await page.keyboard.press('Delete')
  await expect(logRows(page)).toHaveCount(ids.length - 1)
  expect(await storedTrash(app)).toMatchObject([{ id: ids[1], kind: 'entry' }])
  expect((await storedLog(app)).map((entry) => entry.id)).not.toContain(ids[1])
  expect(await selectedId(page)).toBe(ids[2])
  await expect(table).toBeFocused()
  await page.locator('.toast').filter({ hasText: 'Entry moved to Trash' }).getByRole('button', { name: 'Undo' }).click()
  await expect(logRows(page)).toHaveCount(ids.length)
  expect(await storedTrash(app)).toEqual([])
  expect(await rowIds(page)).toEqual(ids)

  // The day by keyboard: the heading of the selected row's day is the next Tab stop.
  await table.focus()
  await page.keyboard.press('Home')
  await page.keyboard.press('Tab')
  // (The headings' sort buttons come first.)
  for (let step = 0; step < 12 && !(await page.getByTestId('log-day-page').first().evaluate((button) => button === document.activeElement)); step++) await page.keyboard.press('Tab')
  await expect(page.getByTestId('log-day-page').first()).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('day-page')).toBeVisible()
})

// ---------------------------------------------------------------- export

test('Export CSV writes the entries showing, in the order showing', async () => {
  const { app, page } = await withSample()
  const { entries, ctx } = await stored(app)
  const dir = mkdtempSync(join(tmpdir(), 'tn-log-csv-'))
  const file = join(dir, 'log.csv')
  try {
    // The native Save dialog is answered here, as the backup tests answer theirs.
    const answer = (target: string | null): Promise<void> =>
      app.evaluate(({ dialog }, path) => {
        const scope = globalThis as unknown as { __tnCsvAsked?: Array<{ defaultPath?: string }> }
        const asked = (scope.__tnCsvAsked ??= [])
        dialog.showSaveDialog = (async (...args: unknown[]) => {
          asked.push(args[args.length - 1] as { defaultPath?: string })
          return path ? { canceled: false, filePath: path } : { canceled: true, filePath: '' }
        }) as unknown as typeof dialog.showSaveDialog
      }, target)
    const exportNow = async (): Promise<void> => {
      await page.getByTestId('log-more').click()
      await page.getByRole('menuitem', { name: 'Export CSV' }).click()
    }

    // Losses only, biggest first.
    await page.getByTestId('log-filter').click()
    await page.getByTestId('log-filter-input').fill('result loss')
    await page.keyboard.press('Enter')
    await groupBy(page, 'No grouping')
    await sortButton(page, 'net').click()
    await sortButton(page, 'net').click()
    const showing = await rowIds(page)
    const { config } = await stored(app)
    const losses = sortEntries(filterEntries(entries, { ...config.ui.lens, filters: [{ dim: 'outcome', values: ['loss'], not: false }] }, ctx), [{ by: 'net', dir: 'asc' }], ctx)
    expect(losses.length).toBeGreaterThan(5)
    expect(showing).toEqual(losses.map((entry) => entry.id))

    // Cancelled: nothing written, nothing said.
    await answer(null)
    await exportNow()
    await expect.poll(() => app.evaluate(() => (globalThis as unknown as { __tnCsvAsked: unknown[] }).__tnCsvAsked.length)).toBe(1)
    expect(existsSync(file)).toBe(false)

    await answer(file)
    await exportNow()
    await expect(page.locator('.toast').filter({ hasText: `Exported ${losses.length} entries` })).toBeVisible()
    const text = readFileSync(file, 'utf8')
    expect(text.charCodeAt(0)).toBe(0xfeff)
    const lines = text.slice(1).split('\r\n').filter(Boolean)
    expect(lines[0]!.startsWith('entry id,day,weekday,kind')).toBe(true)
    // One row per leg, so an entry on three accounts is three rows; the ENTRIES come in the order showing.
    const idsInFile = lines.slice(1).map((line) => line.split(',')[0]!)
    expect(idsInFile.filter((id, index) => id !== idsInFile[index - 1])).toEqual(showing)
    const legRows = losses.reduce((sum, entry) => sum + Math.max(1, entry.data.legs.length), 0)
    expect(lines.length - 1).toBe(legRows)
    // The dialog was offered a file name, never a path of the window's choosing.
    const asked = await app.evaluate(() => (globalThis as unknown as { __tnCsvAsked: Array<{ defaultPath?: string }> }).__tnCsvAsked)
    expect(asked[1]!.defaultPath).toMatch(/trades-2026-11-27\.csv$/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

// ---------------------------------------------------------------- $ | R and Columns

test('$ | R hides every dollar figure in the list: the money column goes and R becomes the result, in the line, the headings, the table and the pictures', async () => {
  const { app, page } = await withSample()
  const { entries, ctx } = await stored(app)
  expect(await headings(page)).toContain('net')
  expect(await page.locator('#trades-view').innerText()).toContain('$')

  await page.getByRole('radiogroup', { name: 'Results in dollars or R' }).getByRole('radio', { name: 'R' }).click()
  expect(await lineOf(page)).toBe(onScreen(summarize(entries, ctx), 'r'))
  await expect(page.getByTestId('log-summary-money')).toHaveCount(0)
  expect(await headings(page)).not.toContain('net')
  expect(await headings(page)).toContain('r')
  expect(await page.locator('#trades-view').innerText()).not.toContain('$')
  // R is now the strong figure of a row; a run, which has no R, shows none.
  const first = logRows(page).first()
  await expect(first.locator('.log-cell.is-r .num')).toHaveText('−1R')
  expect(await first.locator('.log-cell.is-r .num').evaluate((cell) => getComputedStyle(cell).fontWeight)).toBe('600')
  await expect(logRows(page).filter({ hasText: 'Not taken' })).toHaveCount(2)
  // A day's heading carries its R where its money stood.
  const dayOne = groupEntries(sortEntries(entries, WHEN_DESC, ctx), 'day', ctx).groups[0]!
  expect((await heads(page))[0]!.summary).toBe(onScreen(dayOne.summary, 'r'))

  await groupBy(page, 'Account')
  expect(await page.locator('#trades-view').innerText()).not.toContain('$')
  await page.getByTestId('log-layout-pictures').click()
  await expect(page.getByTestId('log-tile').first()).toBeVisible()
  expect(await page.locator('#trades-view').innerText()).not.toContain('$')
  await expect(page.getByTestId('log-tile').first()).toContainText('R')

  await page.getByRole('radiogroup', { name: 'Results in dollars or R' }).getByRole('radio', { name: '$' }).click()
  await expect(page.getByTestId('log-tile').first()).toContainText('$')
})

test('Columns…: a column can be added, hidden and moved up the priority order; the choice is stored with the arrangement and can be put back', async () => {
  const { app, page } = await withSample()
  const columns = async () => (await storedConfig(app)).ui.arrangement.columns
  const fitted = async (chosen: ColumnKey[] | null): Promise<string[]> => fitColumns(await listWidth(page), chosen, 'money', true).columns
  await setWindowSize(app, page, 1400, 900)
  await expect.poll(() => headings(page)).toEqual(['star', 'time', 'side', 'size', 'in', 'out', 'confluences', 'name', 'r', 'net'])
  expect(await columns()).toBeNull()

  await more(page, 'Columns…')
  const panel = page.getByRole('dialog', { name: 'Columns' })
  // The ones he can switch: five on, four to add. The plan is not offered while he does not track his rules.
  await expect(panel.getByTestId('log-column')).toHaveCount(9)
  expect(await panel.getByTestId('log-column').evaluateAll((rows) => rows.map((row) => [(row as HTMLElement).dataset.column, row.querySelector('input')!.checked]))).toEqual([
    ['net', true], ['time', true], ['r', true], ['confluences', true], ['date', true], ['setup', false], ['accounts', false], ['mind', false], ['mistakes', false]
  ])
  await expect(panel.getByRole('checkbox').first()).toBeFocused()

  // Accounts added: a column of its own after the name, with a dot per account.
  await panel.getByRole('checkbox', { name: 'Accounts' }).check()
  await expect.poll(columns).toEqual(['net', 'time', 'r', 'confluences', 'date', 'accounts'])
  await expect.poll(() => headings(page)).toEqual(['star', 'time', 'side', 'size', 'in', 'out', 'confluences', 'name', 'accounts', 'r', 'net'])
  await expect(logRows(page).first().locator('.account-dot')).toHaveCount(3)

  // Accounts up the order by keyboard until it leads: in a narrow window it now outlasts the prices.
  const up = panel.getByRole('button', { name: 'Move Accounts up' })
  await up.focus()
  for (let press = 0; press < 5; press++) await page.keyboard.press('Enter')
  await expect(up).toBeFocused()
  const moved: ColumnKey[] = ['accounts', 'net', 'time', 'r', 'confluences', 'date']
  await expect.poll(columns).toEqual(moved)
  // The first column cannot go further up: pressing its button changes nothing and keeps the keyboard there.
  await page.keyboard.press('Enter')
  await expect(up).toBeFocused()
  expect(await columns()).toEqual(moved)
  await page.keyboard.press('Escape')
  await expect(panel).toHaveCount(0)
  await expect(page.getByTestId('log-more')).toBeFocused()
  await setWindowSize(app, page, 680, 900)
  await expect.poll(async () => (await headings(page)).join()).toBe((await fitted(moved)).join())
  expect(await headings(page)).toContain('accounts')
  expect(await headings(page)).not.toContain('in')
  // Wherever it ranks, a column keeps its place on screen, and the result still ends the row.
  expect((await headings(page)).at(-1)).toBe('net')
  expect(await noSidewaysScroll(page)).toEqual([])

  // Hide Time: gone from the table at once, and its room goes to the next in line.
  await more(page, 'Columns…')
  await panel.getByRole('checkbox', { name: 'Time' }).uncheck()
  const hidden: ColumnKey[] = ['accounts', 'net', 'r', 'confluences', 'date']
  await expect.poll(columns).toEqual(hidden)
  expect(await headings(page)).not.toContain('time')
  expect(await headings(page)).toEqual(await fitted(hidden))
  // Hidden columns wait at the end of the list, without move buttons.
  await expect(panel.getByTestId('log-column').last()).toHaveAttribute('data-column', 'mistakes')
  await expect(panel.locator('[data-column="time"]').getByRole('button')).toHaveCount(0)

  // Showing Time again puts it last in the order; then back to the usual columns.
  await panel.getByRole('checkbox', { name: 'Time' }).check()
  await expect.poll(async () => (await columns())?.at(-1)).toBe('time')
  await panel.getByRole('button', { name: 'Back to the usual columns' }).click()
  await expect.poll(columns).toBeNull()
  expect(await headings(page)).toEqual(await fitted(null))
  await page.keyboard.press('Escape')
  await expect(panel).toHaveCount(0)
  await expect(page.getByTestId('log-more')).toBeFocused()
})

test('a stored arrangement of his keeps what he chose, through a restart and from a 0.2.0 journal; the plan is a column only while he tracks his rules', async () => {
  // As 0.2.0 stored it: its own keys, 'market' and 'plan' among them.
  const old: ColumnKey[] = ['time', 'market', 'setup', 'accounts', 'plan', 'r', 'net']
  const first = await start({ size: { width: 1400, height: 900 } })
  await setNow(first.app, FRIDAY_MORNING)
  const config = await storedConfig(first.app)
  await seedJournal(first.app, sampleEntries(), { ...sampleConfig(), ui: { ...config.ui, view: 'log', arrangement: { ...config.ui.arrangement, columns: old } } })
  await openTrades(first.page)
  await expect(logRows(first.page).first()).toBeVisible()
  // His setup and accounts are there, the confluences he never chose are not; side and size say the market.
  expect(await headings(first.page)).toEqual(['star', 'time', 'side', 'size', 'in', 'out', 'setup', 'name', 'accounts', 'r', 'net'])
  await expect(logRows(first.page).first().locator('.is-setup')).toHaveText('Silver Bullet')
  // Nothing was rewritten by looking at it.
  expect((await storedConfig(first.app)).ui.arrangement.columns).toEqual(old)
  // The plan he had chosen shows once he tracks his rules, and is offered in Columns… then.
  await more(first.page, 'Columns…')
  await expect(first.page.getByRole('dialog', { name: 'Columns' }).getByRole('checkbox', { name: 'Plan' })).toHaveCount(0)
  await first.page.keyboard.press('Escape')
  const dataDir = first.dataDir
  await first.quit()
  live.splice(live.indexOf(first), 1)

  const second = await start({ dataDir, size: { width: 1400, height: 900 } })
  await setNow(second.app, FRIDAY_MORNING)
  const stored2 = await storedConfig(second.app)
  expect(stored2.ui.arrangement.columns).toEqual(old)
  await second.app.evaluate((_electron, next) => (globalThis as unknown as { __tnTest: JournalHandle }).__tnTest.library.saveJournalConfig(next), { ...stored2, profile: { ...stored2.profile, trackRules: true } })
  await openTrades(second.page)
  await expect(logRows(second.page).first()).toBeVisible()
  expect(await headings(second.page)).toEqual(['star', 'time', 'side', 'size', 'in', 'out', 'setup', 'name', 'accounts', 'plan', 'r', 'net'])
  await expect(logRows(second.page).first().locator('.is-plan')).toContainText('4/5')
  await more(second.page, 'Columns…')
  await expect(second.page.getByRole('dialog', { name: 'Columns' }).getByRole('checkbox', { name: 'Plan' })).toBeChecked()
})

// ---------------------------------------------------------------- years of entries

/** The sample journal over and over, each copy six weeks earlier: about `count` entries over several years. */
function manyEntries(count: number): EntryData[] {
  const out: EntryData[] = []
  for (let copy = 0; out.length < count; copy++) {
    const back = copy * 42 * 86_400_000
    for (const entry of sampleEntries()) {
      const day = new Date(Date.parse(`${entry.day}T12:00:00Z`) - back).toISOString().slice(0, 10)
      const moved = { ...entry, day, loggedAt: entry.loggedAt - back }
      // Each a trade of its own day's file: one trade of a file is in the journal once.
      out.push(entry.imported ? fromFile(moved) : moved)
    }
  }
  return out
}

test('2,000 entries: the list opens, sorts, filters and scrolls within budget, and only the rows near the viewport are in the page', async () => {
  test.setTimeout(240_000)
  const { app, page } = await start()
  await setNow(app, FRIDAY_MORNING)
  const entries = manyEntries(2000)
  await seedJournal(app, entries, sampleConfig())
  expect((await storedLog(app)).length).toBe(entries.length)

  // Times measured inside the page, from the click to the frame that shows the result, so the
  // harness's own polling is not counted. The tab opens on the calendar (its home since 0.3.0,
  // the journal fetched on first use); then the list.
  const shown = (click: string, selector: string): Promise<number> =>
    page.evaluate(
      ({ click, selector }) =>
        new Promise<number>((resolve) => {
          const started = performance.now()
          document.querySelector<HTMLElement>(click)!.click()
          const check = (): void => {
            if (document.querySelector(selector)) requestAnimationFrame(() => resolve(Math.round(performance.now() - started)))
            else requestAnimationFrame(check)
          }
          requestAnimationFrame(check)
        }),
      { click, selector }
    )
  // The clock a new journal starts on, as openTrades sets it (the seeded journal has its own).
  await page.evaluate(() => (window as unknown as { tn: { loadJournal: (zone?: string) => Promise<unknown> } }).tn.loadJournal('America/New_York'))
  const firstCalendar = await shown('[data-testid="tab-trades"]', '[data-testid="calendar-day-figure"]')
  const firstRows = await shown('[data-testid="trades-tab-log"]', '[data-testid="log-row"]')
  await expect(logRows(page).first()).toBeVisible()
  // The trades are the ones his file brought: not the setups he did not take, nor his words alone.
  // A few logged as one count as the trades they were.
  const took = entries.filter((entry) => !entry.missed && !!entry.imported).reduce((sum, entry) => sum + (entry.kind === 'run' ? entry.tradeCountMin! : 1), 0)
  await expect(page.getByTestId('log-summary-text')).toContainText(`${took.toLocaleString('en-US')} trades`)
  const inPage = (): Promise<number> => page.locator('[data-testid="log-row"], [data-testid="log-group-head"], [data-testid="log-tile"]').count()
  const bound = 220
  expect(await inPage()).toBeLessThan(bound)
  expect(await inPage()).toBeGreaterThan(20)

  /** Do something to the list and wait until the frame after it has been drawn: ms. */
  const timed = (action: string): Promise<number> =>
    page.evaluate(async (what) => {
      const scroller = document.querySelector<HTMLElement>('#trades-view')!
      const started = performance.now()
      if (what === 'sort') document.querySelector<HTMLElement>('[data-testid="log-head"] [data-column="net"] button')!.click()
      else if (what === 'bottom') scroller.scrollTop = scroller.scrollHeight
      else if (what === 'top') scroller.scrollTop = 0
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
      return performance.now() - started
    }, action)

  // A sort over all of them.
  const sortMs = await timed('sort')
  await expect(page.locator('[data-testid="log-head"] [data-column="net"]')).toHaveAttribute('aria-sort', 'descending')
  expect(await inPage()).toBeLessThan(bound)

  // A long scroll, frame by frame: every frame draws rows (never a blank stretch) and the page stays small.
  const scroll = await page.evaluate(async () => {
    const scroller = document.querySelector<HTMLElement>('#trades-view')!
    const frames: number[] = []
    let most = 0
    let blank = 0
    let last = performance.now()
    for (let step = 0; step < 90; step++) {
      scroller.scrollTop += 700
      await new Promise((resolve) => requestAnimationFrame(resolve))
      // The frame after the scroll event has put the new rows in.
      await new Promise((resolve) => requestAnimationFrame(resolve))
      const now = performance.now()
      frames.push((now - last) / 2)
      last = now
      const rows = Array.from(document.querySelectorAll<HTMLElement>('[data-testid="log-row"]'))
      most = Math.max(most, rows.length)
      // The middle of the window is on a row or on a day's heading: never on nothing.
      const middle = window.innerHeight / 2
      const drawn = Array.from(document.querySelectorAll<HTMLElement>('[data-testid="log-row"], [data-testid="log-group-head"]'))
      if (rows.length === 0 || !drawn.some((item) => item.getBoundingClientRect().top <= middle && item.getBoundingClientRect().bottom >= middle - 1)) blank++
    }
    return { average: frames.reduce((sum, ms) => sum + ms, 0) / frames.length, worst: Math.max(...frames), most, blank, scrolled: scroller.scrollTop }
  })
  expect(scroll.scrolled).toBeGreaterThan(50_000)
  expect(scroll.blank).toBe(0)
  expect(scroll.most).toBeLessThan(bound)

  // To the very end and back: the last rows are there, then the first.
  await timed('bottom')
  await expect(logRows(page).last()).toBeInViewport()
  await timed('top')
  await expect(page.getByTestId('log-group-head').first()).toBeInViewport()

  // A filter over all of them, by the picker (its counts are worked out when it opens).
  const filterStarted = Date.now()
  await page.getByTestId('log-filter').click()
  await page.getByTestId('log-filter-input').fill('unicorn')
  await page.keyboard.press('Enter')
  await expect(tag(page, 'unicorn')).toHaveAttribute('aria-pressed', 'true')
  const expected = entries.filter((entry) => entry.setup === 'unicorn' && !entry.missed).length
  await expect(page.getByTestId('log-summary-text')).toHaveText(new RegExp(`^${expected} trades`))
  const filterMs = Date.now() - filterStarted

  // Grouping by something that repeats rows, and the pictures, stay bounded too.
  // (A picked tag always shows; off again, this one goes back behind "More".)
  await tag(page, 'unicorn').click()
  await expect(page.locator('[data-testid="log-tag"][aria-pressed="true"]')).toHaveCount(0)
  const groupMs = await page.evaluate(async () => {
    const started = performance.now()
    document.querySelector<HTMLElement>('[data-testid="log-more"]')!.click()
    await new Promise((resolve) => requestAnimationFrame(resolve))
    Array.from(document.querySelectorAll<HTMLElement>('[role="menuitem"]')).find((item) => (item.textContent ?? '').startsWith('Group by…'))!.click()
    await new Promise((resolve) => requestAnimationFrame(resolve))
    Array.from(document.querySelectorAll<HTMLElement>('[role="menuitemcheckbox"]')).find((item) => item.textContent === 'Confluence')!.click()
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    return performance.now() - started
  })
  await expect(page.getByTestId('log-repeat')).toBeVisible()
  expect(await inPage()).toBeLessThan(bound)
  await page.getByTestId('log-layout-pictures').click()
  await expect(page.getByTestId('log-tile').first()).toBeVisible()
  expect(await inPage()).toBeLessThan(bound)

  console.log(`[perf] log.2000: ${JSON.stringify({ entries: entries.length, firstCalendar, firstRows, sortMs: Math.round(sortMs), filterMs, groupMs: Math.round(groupMs), scrollAverage: Math.round(scroll.average * 10) / 10, scrollWorst: Math.round(scroll.worst), mostRows: scroll.most })}`)
  // The spec's budget: under 50 ms a frame on average while scrolling. The rest are generous
  // ceilings for a shared test machine; the numbers themselves are in the line above.
  expect(scroll.average).toBeLessThan(50)
  expect(firstCalendar).toBeLessThan(3000)
  expect(firstRows).toBeLessThan(1500)
  expect(sortMs).toBeLessThan(1000)
  expect(groupMs).toBeLessThan(1500)
  expect(filterMs).toBeLessThan(4000)
})

// ---------------------------------------------------------------- narrow windows and themes

test('1400, 680 and 420 px: the table shows the columns that fit and nothing scrolls sideways, menus and panels included', async () => {
  const { app, page } = await withSample([
    wordsEntry('unbrokenwordunbrokenwordunbrokenwordunbrokenwordunbrokenwordunbrokenwordunbrokenwordunbrokenwordunbrokenword'.repeat(4), { loggedAt: FRIDAY_MORNING + 3_600_000 }),
    blankEntry({ loggedAt: FRIDAY_MORNING + 3_700_000, rawText: 'x '.repeat(10_000), confluences: Array.from({ length: 40 }, () => ({ id: 'fvg', tf: '5m' as const })), instrument: 'MNQ', direction: 'long', label: 'a name as long as a name is let to be, to the last of its eighty characters, yes' })
  ])
  const fitted = async (unit: 'money' | 'r' = 'money', byDay = true): Promise<string[]> => fitColumns(await listWidth(page), null, unit, byDay).columns

  await setWindowSize(app, page, 1400, 900)
  await expect.poll(() => headings(page)).toEqual(['star', 'time', 'side', 'size', 'in', 'out', 'confluences', 'name', 'r', 'net'])
  expect(await noSidewaysScroll(page)).toEqual([])
  // His name for a trade is in its row, cut to the room there is.
  await expect(page.getByTestId('log-name').first()).toContainText('a name as long as a name')

  await setWindowSize(app, page, 680, 900)
  await expect.poll(() => headings(page)).toEqual(['star', 'time', 'side', 'size', 'in', 'out', 'r', 'net'])
  expect(await headings(page)).toEqual(await fitted())
  expect(await noSidewaysScroll(page)).toEqual([])

  await setWindowSize(app, page, 420, 760)
  // When, which way, how big, and the result with its mark.
  await expect.poll(() => headings(page)).toEqual(['star', 'time', 'side', 'size', 'net'])
  expect(await headings(page)).toEqual(await fitted())
  const row = logRows(page).filter({ hasText: '9:52' }).first()
  await expect(row).toContainText('+$600')
  await expect(row.locator('.result-mark')).toHaveText('W')
  expect(await noSidewaysScroll(page)).toEqual([])
  // Every row is one line of the same height, whatever it holds; a narrow heading says only how many.
  expect(new Set(await logRows(page).evaluateAll((rows) => rows.map((each) => each.getBoundingClientRect().height)))).toEqual(new Set([ROW_HEIGHT]))
  await expect(page.getByTestId('log-group-head').first().locator('.log-group-summary')).toHaveText(/^\d+ trades$/)
  // Nothing is cut in half: the day and its money are whole.
  const whole = await page.getByTestId('log-group-head').first().evaluate((head) => {
    const label = head.querySelector<HTMLElement>('.log-group-label')!
    const figure = head.querySelector<HTMLElement>('.money')!
    return label.scrollWidth <= label.clientWidth + 1 && figure.getBoundingClientRect().right <= head.getBoundingClientRect().right
  })
  expect(whole).toBe(true)
  // The tags wrap inside the window, "More" opens the rest and they still fit.
  await page.getByTestId('log-tags-more').click()
  expect(await noSidewaysScroll(page)).toEqual([])
  await page.getByTestId('log-tags-more').click()

  // Each menu and panel of the tools stays inside the window.
  const inside = async (name: string, role: 'menu' | 'dialog'): Promise<void> => {
    const panel = page.getByRole(role, { name }).first()
    await expect(panel).toBeVisible()
    const box = (await panel.boundingBox())!
    expect(box.x, name).toBeGreaterThanOrEqual(0)
    expect(box.x + box.width, name).toBeLessThanOrEqual(420)
    expect(await noSidewaysScroll(page), name).toEqual([])
    await page.keyboard.press('Escape')
  }
  await page.getByTestId('log-more').click()
  await inside('List options', 'menu')
  await more(page, 'Saved views…')
  await inside('Saved views', 'menu')
  await more(page, 'Group by…')
  await inside('Group by', 'menu')
  await page.getByTestId('log-filter').click()
  await inside('Add a filter', 'dialog')
  await more(page, 'Columns…')
  await inside('Columns', 'dialog')
  await more(page, 'Saved views…')
  await page.getByRole('menuitem', { name: 'Save this view…' }).click()
  await inside('Save this view', 'dialog')

  // Other arrangements at this width.
  await groupBy(page, 'Confluence')
  expect(await noSidewaysScroll(page)).toEqual([])
  await groupBy(page, 'No grouping')
  await expect.poll(async () => (await headings(page)).join()).toBe((await fitted('money', false)).join())
  expect((await headings(page))[0]).toBe('date')
  expect(await noSidewaysScroll(page)).toEqual([])
  await page.getByRole('radiogroup', { name: 'Results in dollars or R' }).getByRole('radio', { name: 'R' }).click()
  await expect.poll(async () => (await headings(page)).join()).toBe((await fitted('r', false)).join())
  expect((await headings(page)).at(-1)).toBe('r')
  expect(await noSidewaysScroll(page)).toEqual([])

  // And wide: every default column, the day among them.
  await setWindowSize(app, page, 1900, 1000)
  await page.getByRole('radiogroup', { name: 'Results in dollars or R' }).getByRole('radio', { name: '$' }).click()
  await expect.poll(() => headings(page)).toEqual(['star', 'date', 'time', 'side', 'size', 'in', 'out', 'confluences', 'name', 'r', 'net'])
  await expect(page.locator('[data-testid="log-head"] [data-column="name"]')).toHaveText('Name')
  expect(await noSidewaysScroll(page)).toEqual([])
})

test('the three themes: rows on the ground colour, money and the W / L mark in the gain and loss colours, the rest in ink, in the table and the pictures', async () => {
  const { page } = await withSample()
  const rgb = (hex: string): string => `rgb(${parseInt(hex.slice(1, 3), 16)}, ${parseInt(hex.slice(3, 5), 16)}, ${parseInt(hex.slice(5, 7), 16)})`
  const expected = {
    Charcoal: { ground: '#1b1c1e', ink: '#ebe5d9', soft: '#b9b3a8', gain: '#6ec4bc', loss: '#f0897a', gainInk: '#8fd9d0', lossInk: '#f9b3a7' },
    Midnight: { ground: '#111213', ink: '#ebe5d9', soft: '#b9b3a8', gain: '#6ec4bc', loss: '#f0897a', gainInk: '#8fd9d0', lossInk: '#f9b3a7' },
    Paper: { ground: '#e6e3db', ink: '#25272b', soft: '#55534d', gain: '#1f7a73', loss: '#b93a2a', gainInk: '#125850', lossInk: '#8a2416' }
  } as const
  await page.getByTestId('log-table').focus()
  await page.keyboard.press('ArrowDown')

  for (const theme of ['Charcoal', 'Midnight', 'Paper'] as const) {
    await setTheme(page, theme)
    const want = expected[theme]
    const seen = await page.evaluate(() => {
      const style = (selector: string): CSSStyleDeclaration => getComputedStyle(document.querySelector(selector)!)
      return {
        sticky: style('.log-top').backgroundColor,
        head: style('.log-head').backgroundColor,
        total: style('[data-testid="log-summary-money"] .money-figure').color,
        won: style('[data-testid="log-row"][data-tone="gain"] .is-net .money-figure').color,
        lost: style('[data-testid="log-row"][data-tone="loss"] .is-net .money-figure').color,
        r: style('[data-testid="log-row"] .is-r').color,
        time: style('[data-testid="log-row"] .is-time').color,
        size: style('[data-testid="log-row"] .is-size').color,
        w: style('[data-testid="log-row"] .result-mark.is-win').color,
        l: style('[data-testid="log-row"] .result-mark.is-loss').color,
        edgeWon: style('[data-testid="log-row"][data-tone="gain"]:not(.is-selected)').boxShadow,
        edgeLost: style('[data-testid="log-row"][data-tone="loss"]:not(.is-selected)').boxShadow,
        tagOn: [style('[data-testid="log-tag"]').color, style('[data-testid="log-tag"]').backgroundColor],
        groupLabel: style('.log-group-label').color
      }
    })
    expect(seen.sticky, theme).toBe(rgb(want.ground))
    expect(seen.head, theme).toBe(rgb(want.ground))
    // Money wears the gain and loss colours (the list's own, a win's, a loss's); so do the mark and the row's edge.
    expect(seen.total, theme).toBe(rgb(want.gainInk))
    expect(seen.won, theme).toBe(rgb(want.gainInk))
    expect(seen.lost, theme).toBe(rgb(want.lossInk))
    expect(seen.w, theme).toBe(rgb(want.gainInk))
    expect(seen.l, theme).toBe(rgb(want.lossInk))
    expect(seen.edgeWon, theme).toContain(rgb(want.gain))
    expect(seen.edgeLost, theme).toContain(rgb(want.loss))
    // Everything that is not a result stays in ink.
    expect(seen.r, theme).toBe(rgb(want.soft))
    expect(seen.time, theme).toBe(rgb(want.soft))
    expect(seen.size, theme).toBe(rgb(want.ink))
    expect(seen.groupLabel, theme).toBe(rgb(want.ink))
    expect(seen.tagOn, theme).toEqual([rgb(want.soft), 'rgba(0, 0, 0, 0)'])

    // A picked tag is filled in ink: clearly on.
    await page.getByTestId('log-tag').first().click()
    expect(await page.getByTestId('log-tag').first().evaluate((chip) => [getComputedStyle(chip).color, getComputedStyle(chip).backgroundColor]), theme).toEqual([rgb(want.ground), rgb(want.ink)])
    await page.getByTestId('log-tag').first().click()

    await page.getByTestId('log-layout-pictures').click()
    await expect(page.getByTestId('log-tile').first()).toBeVisible()
    const tile = await page.evaluate(() => {
      const style = (selector: string): CSSStyleDeclaration => getComputedStyle(document.querySelector(selector)!)
      return { figure: style('[data-testid="log-tile"] .money.is-loss .money-figure').color, selected: style('[data-testid="log-tile"].is-selected').borderTopColor }
    })
    expect(tile.figure, theme).toBe(rgb(want.lossInk))
    expect(tile.selected, theme).toBe(rgb(want.ink))
    await page.getByTestId('log-layout-table').click()
    await expect(logRows(page).first()).toBeVisible()
  }
})
