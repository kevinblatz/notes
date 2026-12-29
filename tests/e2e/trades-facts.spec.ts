/**
 * A trade's numbers and lists, each changed by hand in its own small editor on the trade page
 * (facts/FactEditor): what he types or picks is stored, is his own from then on (no longer from
 * his words or a default), and one Ctrl+Z puts back what was there. Every figure is made up.
 */
import type { Locator } from '@playwright/test'
import type { EntryData, ScalarField } from '@shared/trades/types'
import { expect, test } from './fixtures'
import { launch, removeDataDir, type Launched } from './launch'
import { blankEntry, fromFile, legOf, openTrades, seedJournal, storedConfig, storedLog } from './trades-helpers'

let ctx: Launched
test.beforeEach(async () => {
  ctx = await launch({ size: { width: 1200, height: 900 } })
})
test.afterEach(async () => {
  await ctx.quit()
  removeDataDir(ctx.dataDir)
})

const stored = async (id: string): Promise<EntryData> => (await storedLog(ctx.app)).find((entry) => entry.id === id)!.data

async function openTrade(id: string): Promise<void> {
  await ctx.page.locator(`[data-testid="log-row"][data-id="${id}"]`).click()
  await expect(ctx.page.locator('.trades-page .entry')).toHaveAttribute('data-entry', id)
}

interface Edit {
  /** The value he clicks on the page. */
  at: 'window' | ScalarField
  /** What he types into its field, the choice he takes from its menu, or the letters that find it in a list. */
  type?: string
  pick?: string
  find?: string
  /** What is stored then, and what the page says where that is not worked out from the other numbers. */
  stored: Partial<EntryData>
  shows?: string
}

const valueAt = (at: Edit['at']): Locator => ctx.page.getByTestId(at === 'r' ? 'entry-r' : `trade-${at}`)

async function change({ at, type, pick, find }: Edit): Promise<void> {
  const { page } = ctx
  await valueAt(at).click()
  if (pick !== undefined) await page.getByRole('menuitemcheckbox', { name: pick }).click()
  else if (find !== undefined) {
    await page.keyboard.type(find)
    await page.keyboard.press('Enter')
  } else {
    await expect(page.getByTestId('fact-field')).toBeFocused()
    await page.getByTestId('fact-field').fill(type!)
    await page.keyboard.press('Enter')
  }
  await expect(page.locator('.popover')).toHaveCount(0)
}

/** Each change on its own: made, stored as his, seen, and taken back with one Ctrl+Z. */
async function eachByHand(id: string, edits: Edit[]): Promise<void> {
  const { page } = ctx
  for (const edit of edits) {
    const value = valueAt(edit.at)
    const before = await stored(id)
    const text = await value.textContent()
    await change(edit)
    await expect.poll(() => stored(id), { message: edit.at }).toMatchObject(edit.stored)
    expect((await stored(id)).origins[edit.at as ScalarField], `${edit.at} is his own now`).toBeUndefined()
    if (edit.shows) await expect(value, edit.at).toHaveText(edit.shows)
    // The keyboard is back on what he clicked, and one step puts back the value and where it came from.
    await expect(value, edit.at).toBeFocused()
    await page.keyboard.press('Control+z')
    await expect.poll(() => stored(id), { message: `${edit.at}, put back` }).toEqual(before)
    await expect(value, edit.at).toHaveText(text!)
  }
}

test('every number of a trade is changed in place, is his own from then on, and goes back with one Ctrl+Z', async () => {
  const { app, page } = ctx
  const [id] = await seedJournal(app, [
    fromFile(
      blankEntry({
        instrument: 'MES',
        direction: 'long',
        session: 'ny-am',
        contracts: 2,
        entryMin: 585,
        exitMin: 591,
        entryPrice: 620000,
        stopPrice: 619500,
        targetPrice: 621000,
        exitPrice: 621000,
        outcome: 'win',
        r: 200,
        legs: [legOf(null, 10000)],
        origins: { contracts: { from: 'default' }, entryMin: { from: 'default' }, direction: { from: 'default' } }
      })
    )
  ])
  await openTrades(page)
  await openTrade(id!)
  await eachByHand(id!, [
    { at: 'direction', pick: 'Short', stored: { direction: 'short' } },
    { at: 'contracts', type: '3', stored: { contracts: 3 }, shows: '3' },
    { at: 'instrument', find: 'mnq', stored: { instrument: 'MNQ' }, shows: 'MNQ' },
    { at: 'entryPrice', type: '6201.25', stored: { entryPrice: 620125 }, shows: '6201.25' },
    { at: 'entryMin', type: '944', stored: { entryMin: 584 }, shows: '9:44' },
    { at: 'exitPrice', type: '6212.5', stored: { exitPrice: 621250 }, shows: '6212.50' },
    { at: 'exitMin', type: '9:58', stored: { exitMin: 598 }, shows: '9:58' },
    { at: 'stopPrice', type: '6196', stored: { stopPrice: 619600 }, shows: '6196.00' },
    { at: 'targetPrice', type: '6215', stored: { targetPrice: 621500 }, shows: '6215.00' },
    { at: 'session', pick: 'London', stored: { session: 'london' } },
    { at: 'outcome', pick: 'Breakeven', stored: { outcome: 'breakeven' } },
    { at: 'r', type: '-1.5', stored: { r: -150 } }
  ])

  // The choice that is already set, taken again, clears it; so does an emptied field.
  await change({ at: 'direction', pick: 'Long', stored: {} })
  await expect.poll(async () => (await stored(id!)).direction).toBeNull()
  await expect(page.getByTestId('trade-direction')).toHaveText('—')
  await change({ at: 'targetPrice', type: '', stored: {} })
  await expect.poll(async () => (await stored(id!)).targetPrice).toBeNull()
  await expect(page.getByTestId('trade-targetPrice')).toHaveAttribute('aria-label', 'Target: not set')

  // What is no price is never stored, and the field says what it takes. Esc gives the text up, then closes.
  await page.getByTestId('trade-stopPrice').click()
  const field = page.getByTestId('fact-field')
  await field.fill('under the low')
  await page.keyboard.press('Enter')
  await expect(page.locator('.trade-field-hint')).toHaveText('A price, like 6104.25')
  await page.keyboard.press('Escape')
  await expect(field).toHaveValue('6195.00')
  await expect(page.locator('.trade-field-hint')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(field).toHaveCount(0)
  expect((await stored(id!)).stopPrice).toBe(619500)
  await expect(page.getByTestId('entry-page')).toBeVisible()
})

test('points and a stop in points are read as he writes them; a run has its window and its counts', async () => {
  const { app, page } = ctx
  const [id, run] = await seedJournal(app, [
    fromFile(blankEntry({ instrument: 'MES', direction: 'long', resultPoints: 1200, stopDistance: 500, origins: { stopDistance: { from: 'default' } } })),
    blankEntry({ kind: 'run', instrument: 'MES', windowStartMin: 570, windowEndMin: 615, tradeCountMin: 4, tradeCountMax: 6, winners: 3, losers: 1, breakevens: 1 })
  ])
  await openTrades(page)
  await openTrade(id!)
  await eachByHand(id!, [
    { at: 'resultPoints', type: '-4.25', stored: { resultPoints: -425 } },
    { at: 'stopDistance', type: '6', stored: { stopDistance: 600 }, shows: '6 pts' }
  ])
  // A stop that is nothing, or no number, is not taken. A field left without Enter takes what it can read.
  await page.getByTestId('trade-stopDistance').click()
  const field = page.getByTestId('fact-field')
  for (const text of ['0', 'ten']) {
    await field.fill(text)
    await page.keyboard.press('Enter')
    await expect(page.locator('.trade-field-hint')).toHaveText('Not read as a number')
  }
  await field.fill('7.5 pts')
  await page.getByTestId('entry-title').click()
  await expect(field).toHaveCount(0)
  await expect.poll(async () => (await stored(id!)).stopDistance).toBe(750)
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('entry-page')).toHaveCount(0)

  await openTrade(run!)
  await expect(page.getByTestId('trade-tradeCount')).toHaveText('4–6 trades')
  await eachByHand(run!, [
    { at: 'tradeCount', type: '5', stored: { tradeCountMin: 5, tradeCountMax: 5 }, shows: '5 trades' },
    { at: 'winners', type: '2', stored: { winners: 2 }, shows: '2 winners' },
    { at: 'losers', type: '0', stored: { losers: 0 } },
    { at: 'breakevens', type: '2', stored: { breakevens: 2 }, shows: '2 breakeven' }
  ])
  // Its window: one end alone is not a window, so nothing is stored until both are there.
  await page.getByTestId('trade-window').click()
  const window = page.getByRole('dialog', { name: 'Time window' })
  await window.getByLabel('From').fill('')
  await window.getByLabel('From').press('Enter')
  await window.getByLabel('To', { exact: true }).fill('10:30')
  await window.getByLabel('To', { exact: true }).press('Enter')
  expect(await stored(run!)).toMatchObject({ windowStartMin: 570, windowEndMin: 615 })
  await window.getByLabel('From').fill('9:35')
  await window.getByLabel('From').press('Enter')
  await expect.poll(() => stored(run!)).toMatchObject({ windowStartMin: 575, windowEndMin: 630 })
  await window.getByRole('button', { name: 'Done' }).click()
  await expect(window).toHaveCount(0)
  await expect(page.getByTestId('trade-window')).toHaveText('9:35–10:30')
  await expect(page.getByTestId('trade-window')).toBeFocused()
})

test('setups, states of mind and mistakes: found by typing, taken off again, and a new one goes into his list', async () => {
  const { app, page } = ctx
  const [id] = await seedJournal(app, [fromFile(blankEntry({ instrument: 'MES', direction: 'long', setup: 'silver-bullet', states: [{ id: 'calm', phase: 'before' }], mistakes: [{ id: 'fomo' }] }))])
  await openTrades(page)
  await openTrade(id!)
  const list = (name: string): Locator => page.getByRole('listbox', { name })

  // The setup is one of: found by its letters and taken with Enter. The one that is set, taken again, comes off.
  await page.getByTestId('trade-chips-add-setups').click()
  await page.keyboard.type('unic')
  await expect(list('Setup').getByRole('option')).toHaveCount(1)
  await page.keyboard.press('Enter')
  await expect(list('Setup')).toHaveCount(0)
  await expect.poll(async () => (await stored(id!)).setup).toBe('unicorn')
  await page.getByTestId('trade-chips-add-setups').click()
  await expect(list('Setup').getByRole('option', { name: 'Unicorn' })).toHaveAttribute('aria-selected', 'true')
  await list('Setup').getByRole('option', { name: 'Unicorn' }).click()
  await expect.poll(async () => (await stored(id!)).setup).toBeNull()
  await page.getByTestId('trade-chips-add-setups').click()
  await page.keyboard.type('Second leg')
  await page.keyboard.press('Enter')
  await expect.poll(async () => (await stored(id!)).setup).toBe('second-leg')

  // Several states and mistakes: the list stays open, and one that was there keeps what it had.
  await page.getByTestId('trade-chips-add-states').click()
  await list('State of mind').getByRole('option', { name: 'Fearful' }).click()
  await expect.poll(async () => (await stored(id!)).states).toEqual([
    { id: 'calm', phase: 'before' },
    { id: 'fearful', phase: null }
  ])
  await list('State of mind').getByRole('option', { name: 'Calm' }).click()
  await expect.poll(async () => (await stored(id!)).states).toEqual([{ id: 'fearful', phase: null }])
  await page.keyboard.type('Rushed after lunch')
  await page.getByText('Add “Rushed after lunch”').click()
  await expect.poll(async () => (await stored(id!)).states).toEqual([
    { id: 'fearful', phase: null },
    { id: 'rushed-after-lunch', phase: null }
  ])
  await page.keyboard.press('Escape')
  await expect(list('State of mind')).toHaveCount(0)

  await page.getByTestId('trade-chips-add-mistakes').click()
  await page.keyboard.type('Watched two charts')
  await page.getByText('Add “Watched two charts”').click()
  await expect.poll(async () => (await stored(id!)).mistakes).toEqual([{ id: 'fomo' }, { id: 'watched-two-charts' }])
  await page.keyboard.press('Escape')

  // All three are his lists' now, each once; a name that is there is not added a second time.
  await page.getByTestId('trade-chips-add-mistakes').click()
  await page.keyboard.type('watched TWO charts')
  await expect(list('Mistakes').getByRole('option')).toHaveCount(1)
  await expect(page.getByText(/^Add “/)).toHaveCount(0)
  await page.keyboard.press('Escape')
  const config = await storedConfig(app)
  expect(config.setups.at(-1)).toMatchObject({ id: 'second-leg', name: 'Second leg', archived: false })
  expect(config.states.at(-1)).toMatchObject({ id: 'rushed-after-lunch', name: 'Rushed after lunch' })
  expect(config.mistakes.at(-1)).toMatchObject({ id: 'watched-two-charts', name: 'Watched two charts' })
})
