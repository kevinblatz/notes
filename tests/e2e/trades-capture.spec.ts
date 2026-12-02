/**
 * Capture: the box he types into, the receipt it turns into, and the fact sheet (spec 6.1, 6.2).
 *
 * Every test types words as he would, presses Enter, and checks what is STORED (through the
 * library in the main process) as well as what the receipt shows. Paragraphs are made up for the
 * tests, except the owner's real note (tests/unit/trades/corpus.ts), which is typed as he wrote it.
 */
import type { ElectronApplication, Locator, Page } from '@playwright/test'
import { REAL_NOTE } from '../unit/trades/corpus'
import { expect, test } from './fixtures'
import { collectConsoleErrors, copyImageToClipboard, makePng } from './helpers'
import { launch, removeDataDir, setWindowSize, type Launched, type LaunchOptions } from './launch'
import { boxInput, FRIDAY, FRIDAY_MORNING, logRows, noSidewaysScroll, openTrades, seedJournal, storedConfig, storedDraft, storedLog, type JournalHandle } from './trades-helpers'
import { sampleConfig, sampleEntries } from './trades-seed'

interface Handle extends JournalHandle {
  windows: { isShown: () => boolean; hide: () => void; show: (focus?: boolean) => void }
  shortcuts: { trigger: (id: string) => boolean }
  hotkeys: { record: { lastHandBack: string | null } }
  testHooks: { failSaves: boolean }
  setNow: (ms: number) => void
}

const SIZE = { width: 960, height: 900 }
const live: Launched[] = []
const dirs = new Set<string>()

async function start(options: LaunchOptions = {}): Promise<Launched> {
  const ctx = await launch({ size: SIZE, ...options })
  live.push(ctx)
  dirs.add(ctx.dataDir)
  return ctx
}
async function stop(ctx: Launched): Promise<void> {
  const index = live.indexOf(ctx)
  if (index >= 0) live.splice(index, 1)
  await ctx.quit()
}
test.afterEach(async () => {
  for (const ctx of live.splice(0)) await ctx.quit()
  for (const dir of dirs) removeDataDir(dir)
  dirs.clear()
})

const setNow = (app: ElectronApplication, ms: number): Promise<void> => app.evaluate((_electron, at) => (globalThis as unknown as { __tnTest: Handle }).__tnTest.setNow(at), ms)
const press = (app: ElectronApplication, id: string): Promise<boolean> => app.evaluate((_electron, hotkey) => (globalThis as unknown as { __tnTest: Handle }).__tnTest.shortcuts.trigger(hotkey), id)
const shown = (app: ElectronApplication): Promise<boolean> => app.evaluate(() => (globalThis as unknown as { __tnTest: Handle }).__tnTest.windows.isShown())
const failSaves = (app: ElectronApplication, on: boolean): Promise<void> =>
  app.evaluate((_electron, value) => {
    ;(globalThis as unknown as { __tnTest: Handle }).__tnTest.testHooks.failSaves = value
  }, on)

const receipt = (page: Page): Locator => page.getByTestId('receipt')
const receiptLine = (page: Page): Locator => page.getByTestId('receipt-line')
const fact = (page: Page, id: string): Locator => page.getByTestId(`fact-${id}`)
const chip = (page: Page, id: string): Locator => fact(page, id).locator('button.chip-main')
const offers = (page: Page): Locator => page.getByTestId('offer')
const several = (page: Page): Locator => page.getByRole('radiogroup', { name: 'One trade or several' }).getByRole('radio', { name: 'Several' })
const focusedText = (page: Page): Promise<string> => page.evaluate(() => (document.activeElement?.textContent ?? '').trim())

/** A fresh window on Trades, that Friday morning. */
async function openJournal(seed: { entries?: boolean; accounts?: boolean } = {}, options: LaunchOptions = {}): Promise<Launched> {
  const ctx = await start(options)
  await setNow(ctx.app, FRIDAY_MORNING)
  if (seed.entries) await seedJournal(ctx.app, sampleEntries(), sampleConfig())
  else if (seed.accounts) await seedJournal(ctx.app, [], sampleConfig())
  await openTrades(ctx.page)
  return ctx
}

/** Type a paragraph into the box as one paste-like step (the words are what matters, not the keys) and press Enter. */
async function log(page: Page, text: string, variant: 'inline' | 'overlay' = 'inline'): Promise<void> {
  await boxInput(page, variant).click()
  await page.keyboard.insertText(text)
  await page.keyboard.press('Enter')
  await expect(receipt(page)).toBeVisible()
  await expect(receiptLine(page)).not.toHaveText('')
}

const SINGLE = 'took a long on mes at 6104 got in at 942 after ssl got swept, 5 min fvg + mss, stop 96 tp 20, out 6120. 2 cons on all 3 evals. hit tp +2r. felt calm didnt move my stop, it was a silver bullet'

test('the real note: Enter saves the words, fills what is plainly said as one step, and Undo or Ctrl+Z takes every fill back', async () => {
  const { app, page } = await openJournal()
  const errors = await collectConsoleErrors(page)
  await log(page, REAL_NOTE)

  // The receipt: the line, the paragraph still in the box as typed, the facts.
  await expect(receiptLine(page)).toHaveText('Filled 10 from your words')
  await expect(boxInput(page)).toHaveValue(REAL_NOTE)
  await expect(fact(page, 'setup')).toHaveText('Continuation')
  await expect(fact(page, 'timeframe:5m')).toHaveText('5m')
  await expect(fact(page, 'confluence:fvg')).toHaveText('FVG 5m')
  await expect(fact(page, 'day')).toHaveText('Wed Nov 25')
  await expect(fact(page, 'window')).toHaveText('8:45–9:30')
  await expect(fact(page, 'tradeCount')).toHaveText('4–5 trades')
  await expect(fact(page, 'net')).toHaveText('+$1,400 across 3 accounts')
  await expect(fact(page, 'legs')).toHaveText('3 evals × 10, +$1,400 in total')
  // A run: the switch has flipped and there are no prices. Nothing was invented.
  await expect(several(page)).toBeChecked()
  await expect(page.getByTestId('fact-row-prices')).toContainText('Run')
  for (const id of ['entryPrice', 'stopPrice', 'direction', 'instrument', 'entryMin', 'outcome']) await expect(fact(page, id)).toHaveCount(0)
  await expect(offers(page)).toHaveCount(2)
  await expect(offers(page).nth(0)).toContainText('MES')
  await expect(offers(page).nth(1)).toHaveText('Add to your rules: “not to trade first 15 min”?')
  await expect(page.getByText('I only fill what’s plainly said. Add or change anything, or leave it.')).toBeVisible()

  // Stored: one entry, his words exactly, the fills marked as read from them.
  await expect.poll(async () => (await storedLog(app))[0]?.data.reader.applied.length).toBe(10)
  let [entry] = await storedLog(app)
  expect(await storedDraft(app)).toBeNull()
  expect(entry!.data).toMatchObject({ draft: false, kind: 'run', day: '2026-11-25', rawText: REAL_NOTE, setup: 'continuation', windowStartMin: 525, windowEndMin: 570, tradeCountMin: 4, tradeCountMax: 5, contracts: 10, instrument: null, direction: null, entryPrice: null, entryMin: null })
  expect(entry!.data.legs).toMatchObject([{ accountId: null, unnamed: { count: 3, kind: 'evaluation' }, netCents: 140000 }])
  expect(entry!.data.origins.kind).toEqual({ from: 'words', key: 'kind:run' })
  expect(entry!.data.writeUp?.sections.length).toBeGreaterThan(0)
  await expect(logRows(page)).toHaveCount(1)

  // Undo on the receipt: every fill goes, the entry holds his words.
  await page.getByTestId('receipt-undo').click()
  await expect(receiptLine(page)).toHaveText('Taken back. Your words are saved as typed.')
  await expect(fact(page, 'setup')).toHaveCount(0)
  await expect.poll(async () => (await storedLog(app))[0]?.data.reader.applied.length).toBe(0)
  ;[entry] = await storedLog(app)
  expect(entry!.data).toMatchObject({ kind: 'trade', day: FRIDAY, rawText: REAL_NOTE, setup: null, legs: [], contracts: null, timeframes: [], confluences: [] })
  await expect(boxInput(page)).toHaveValue(REAL_NOTE)

  // Filled again, then Ctrl+Z from a chip (not typing): the same step back.
  await page.getByTestId('receipt-refill').click()
  await expect(receiptLine(page)).toHaveText('Filled 10 from your words')
  await expect.poll(async () => (await storedLog(app))[0]?.data.kind).toBe('run')
  await chip(page, 'setup').focus()
  await page.keyboard.press('Control+z')
  await expect(receiptLine(page)).toHaveText('Taken back. Your words are saved as typed.')
  await expect.poll(async () => (await storedLog(app))[0]?.data.reader.applied.length).toBe(0)
  expect((await storedLog(app))[0]!.data).toMatchObject({ kind: 'trade', rawText: REAL_NOTE, setup: null })
  expect(errors).toEqual([])
})

test('one trade with prices: hundredths, the market, the direction and R; chips and words light each other; the net shows its arithmetic', async () => {
  const { app, page } = await openJournal({ accounts: true })
  await log(page, SINGLE)
  await expect(receiptLine(page)).toHaveText('Filled 19 from your words')
  await expect(fact(page, 'instrument')).toHaveText('MES')
  await expect(fact(page, 'direction')).toHaveText('Long')
  await expect(fact(page, 'entryPrice')).toHaveText('In 6104.00')
  await expect(fact(page, 'entryMin')).toHaveText('9:42')
  await expect(fact(page, 'stopPrice')).toHaveText('Stop 6096.00')
  await expect(fact(page, 'targetPrice')).toHaveText('Target 6120.00')
  await expect(fact(page, 'exitPrice')).toHaveText('Out 6120.00')
  await expect(fact(page, 'r')).toHaveText('+2R')
  await expect(fact(page, 'legs')).toHaveText('Apex Eval 1, Apex Eval 2, Topstep 50k × 2 MES, +$160 each')
  await expect(page.getByTestId('fact-row-plan')).toContainText('2 of 2 followed')
  await expect(page.getByTestId('fact-row-worked')).toContainText('NY AM (from 9:42)')
  await expect(page.getByRole('radiogroup', { name: 'One trade or several' }).getByRole('radio', { name: 'One trade' })).toBeChecked()

  await expect.poll(async () => (await storedLog(app))[0]?.data.reader.applied.length).toBe(19)
  const [entry] = await storedLog(app)
  expect(entry!.data).toMatchObject({ kind: 'trade', instrument: 'MES', direction: 'long', entryPrice: 610400, stopPrice: 609600, targetPrice: 612000, exitPrice: 612000, entryMin: 582, r: 200, outcome: 'win', contracts: 2, setup: 'silver-bullet', day: FRIDAY })
  expect(entry!.data.legs.map((leg) => leg.accountId)).toEqual(['acct-apex-e1', 'acct-apex-e2', 'acct-ts-50k'])
  expect(entry!.data.origins.entryPrice).toEqual({ from: 'words', key: 'entryPrice:610400' })
  expect(entry!.data.rules.filter((rule) => rule.answer === 'followed').map((rule) => rule.ruleId)).toEqual(['sweep-first', 'no-move-stop'])

  // The net is worked out, and a click shows how (math.ts's figures).
  await expect(fact(page, 'net')).toHaveText('+$480 across 3 accounts, before fees')
  await chip(page, 'net').click()
  await expect(page.getByTestId('fact-sum')).toHaveText('16 pts × $5 × 2 × 3 accounts = +$480, before fees')
  await chip(page, 'net').click()
  await expect(page.getByTestId('fact-sum')).toHaveCount(0)

  // Pointing at a chip lights its words; focusing does too; pointing at words lights their chip.
  const lit = page.locator('.words-piece.is-lit')
  await chip(page, 'setup').hover()
  await expect(lit).toHaveText('silver bullet')
  await expect(chip(page, 'setup')).toHaveAttribute('title', 'From your words: “silver bullet”')
  await chip(page, 'stopPrice').focus()
  await expect(lit).toHaveText('stop 96')
  await page.keyboard.press('Tab')
  const words = (await page.locator('.words-piece', { hasText: 'calm' }).boundingBox())!
  await page.mouse.move(words.x + words.width / 2, words.y + words.height / 2)
  await expect(fact(page, 'state:calm@')).toHaveClass(/is-lit/)
  await page.mouse.move(5, 5)
  await expect(page.locator('.chip.is-lit')).toHaveCount(0)

  // The plan opens to every rule, with the words that answered it.
  await page.getByTestId('fact-plan-toggle').click()
  const rules = page.getByTestId('plan-rule')
  await expect(rules).toHaveCount(5)
  await expect(rules.filter({ hasText: 'Did not move the stop' })).toContainText('“didnt move my stop”')
  await rules.filter({ hasText: 'Risk as planned' }).getByRole('radio', { name: 'Not this time' }).click()
  await expect(page.getByTestId('fact-row-plan')).toContainText('2 of 3 followed')
  await expect.poll(async () => (await storedLog(app))[0]?.data.rules.find((rule) => rule.ruleId === 'risk-planned')?.answer).toBe('broken')
})

test('Not sure by keyboard: Tab enters the row, N drops, Y takes, 1 and 2 choose, and only three offers show at once', async () => {
  const { app, page } = await openJournal()
  await log(page, 'long nq 21450 stop 21430 out 21480, 2 micros')
  await expect(offers(page)).toHaveCount(2)
  await expect(offers(page).nth(0)).toHaveText('MNQ?')
  await expect(offers(page).nth(1)).toHaveText('Around 10:30, when you logged it?')
  await expect.poll(async () => (await storedLog(app))[0]?.data.reader.applied.length).toBe(5)
  expect((await storedLog(app))[0]!.data).toMatchObject({ instrument: null, entryMin: null })

  // Tab from the words goes straight into the row. N drops the first: it is remembered as turned down.
  await expect(boxInput(page)).toBeFocused()
  await page.keyboard.press('Tab')
  expect(await focusedText(page)).toBe('MNQ?')
  await page.keyboard.press('n')
  await expect(offers(page)).toHaveCount(1)
  await expect.poll(async () => (await storedLog(app))[0]?.data.reader.dismissed).toContain('instrument:MNQ')
  expect((await storedLog(app))[0]!.data.instrument).toBeNull()
  // The keyboard is on the chip that took its place. Y takes it: the logged time, set by hand.
  await expect.poll(() => focusedText(page)).toBe('Around 10:30, when you logged it?')
  await page.keyboard.press('y')
  await expect(page.getByTestId('not-sure')).toHaveCount(0)
  await expect(fact(page, 'entryMin')).toHaveText('10:30')
  await expect(fact(page, 'entryMin')).toHaveAttribute('data-state', 'plain')
  await expect.poll(async () => (await storedLog(app))[0]?.data.entryMin).toBe(630)
  expect((await storedLog(app))[0]!.data.origins.entryMin).toBeUndefined()
  // With the row empty the keyboard is back in the words (the receipt still showing), and Enter there is Done.
  await expect(boxInput(page)).toBeFocused()
  await expect(receipt(page)).toBeVisible()
  await page.keyboard.press('Enter')
  await expect(receipt(page)).toHaveCount(0)
  await expect(boxInput(page)).toHaveValue('')

  // Two readings: 2 picks the second. Then Enter on the rule offer adds the rule to his list and to the entry.
  await log(page, REAL_NOTE)
  await page.keyboard.press('Tab')
  expect(await focusedText(page)).toBe('MES')
  await page.keyboard.press('2')
  await expect(fact(page, 'instrument')).toHaveText('MNQ')
  await expect.poll(async () => (await storedLog(app)).find((entry) => entry.data.kind === 'run')?.data.origins.instrument).toEqual({ from: 'words', key: 'instrument:MNQ' })
  await expect.poll(() => focusedText(page)).toBe('Add to your rules: “not to trade first 15 min”?')
  await page.keyboard.press('Enter')
  await expect.poll(async () => (await storedConfig(app)).rules.map((rule) => rule.text)).toContain('Not to trade first 15 min')
  await expect.poll(async () => (await storedLog(app)).find((entry) => entry.data.kind === 'run')?.data.rules.map((rule) => rule.text)).toContain('Not to trade first 15 min')
  // With the rule on his list, the same words now ask whether it was followed: in the journal's words, never "broken".
  await expect(offers(page)).toHaveCount(1)
  await expect(offers(page)).toHaveText(/^Not to trade first 15 min:\s*Followed\s*or\s*Not this time\s*\?$/)
  await expect.poll(() => focusedText(page)).toBe('Followed')
  await page.keyboard.press('2')
  await expect(page.getByTestId('not-sure')).toHaveCount(0)
  await expect.poll(async () => (await storedLog(app)).find((entry) => entry.data.kind === 'run')?.data.rules.find((rule) => rule.text === 'Not to trade first 15 min')?.answer).toBe('broken')
  await expect(page.getByTestId('fact-row-plan')).toContainText('0 of 1 followed')
  await expect(page.getByTestId('fact-row-plan')).toContainText('Not to trade first 15 min: not this time')
  await expect(boxInput(page)).toBeFocused()
  await expect(receipt(page)).toBeVisible()
  await page.keyboard.press('Enter')
  await expect(receipt(page)).toHaveCount(0)

  // More than three offers: three show, the rest behind "+N more". The ✕ on a chip drops it as N does.
  await log(page, 'think i went short around 6100 on the micros, stop maybe 6110, probably a judas swing, i know my rule is not to trade lunch')
  await expect(offers(page)).toHaveCount(3)
  const more = Number((await page.getByTestId('not-sure-more').textContent())?.match(/^\+(\d+) more$/)?.[1])
  expect(more).toBeGreaterThanOrEqual(1)
  await page.getByTestId('not-sure-more').click()
  await expect(offers(page)).toHaveCount(3 + more)
  await offers(page).filter({ hasText: 'Stop 6110?' }).getByRole('button', { name: 'Drop Stop 6110' }).click()
  await expect(offers(page)).toHaveCount(2 + more)
  await expect.poll(async () => (await storedLog(app)).find((entry) => entry.data.rawText.startsWith('think i went'))?.data.reader.dismissed).toContain('stopPrice:611000')
})

test('reading again after adding words: nothing dropped comes back, nothing set by hand changes, and a chip can be set by hand or taken back', async () => {
  const { app, page } = await openJournal({ accounts: true })
  await log(page, 'took a long on mes at 6104 after ssl got swept, 5 min fvg, stop 96 tp 20. it was a silver bullet. micros')
  const stored = async () => (await storedLog(app))[0]!.data
  await expect.poll(async () => (await stored()).reader.applied.length).toBeGreaterThan(5)
  expect(await stored()).toMatchObject({ setup: 'silver-bullet', stopPrice: 609600, instrument: 'MES' })

  // Taken back with ✕: the value goes and the reading is remembered as turned down.
  await fact(page, 'setup').getByRole('button', { name: 'Take back Silver Bullet' }).click()
  await expect(fact(page, 'setup')).toHaveCount(0)
  await expect.poll(async () => (await stored()).setup).toBeNull()
  expect((await stored()).reader.dismissed).toContain('setup:silver-bullet')
  expect((await stored()).reader.applied).not.toContain('setup:silver-bullet')
  // Backspace on a chip does the same.
  await chip(page, 'confluence:fvg').focus()
  await page.keyboard.press('Backspace')
  await expect(fact(page, 'confluence:fvg')).toHaveCount(0)
  await expect.poll(async () => (await stored()).confluences.map((item) => item.id)).not.toContain('fvg')

  // Set by hand in the chip's editor: the stored origin is gone, the chip is plain.
  await expect(fact(page, 'stopPrice')).toHaveAttribute('data-state', 'words')
  await chip(page, 'stopPrice').click()
  const field = page.getByTestId('fact-field')
  await expect(field).toBeFocused()
  await field.fill('6095.5')
  await page.keyboard.press('Enter')
  await expect(fact(page, 'stopPrice')).toHaveText('Stop 6095.50')
  await expect(fact(page, 'stopPrice')).toHaveAttribute('data-state', 'plain')
  await expect(chip(page, 'stopPrice')).toBeFocused()
  await expect.poll(async () => (await stored()).stopPrice).toBe(609550)
  expect((await stored()).origins.stopPrice).toBeUndefined()
  // A picker for a list: the direction's menu, the market's picker.
  await chip(page, 'direction').click()
  await page.getByRole('menuitemcheckbox', { name: 'Short' }).click()
  await expect(fact(page, 'direction')).toHaveText('Short')
  await expect.poll(async () => (await stored()).direction).toBe('short')
  expect((await stored()).origins.direction).toBeUndefined()

  // More words, Enter: the whole paragraph is read again.
  await boxInput(page).click()
  await page.keyboard.press('Control+End')
  await page.keyboard.type(' felt calm, out 6120')
  await expect(page.getByTestId('box-status')).toHaveText('Enter reads it again')
  await page.keyboard.press('Enter')
  await expect(receiptLine(page)).toHaveText('Filled 2 more from your words')
  await expect(fact(page, 'state:calm@')).toHaveText('Calm')
  await expect(fact(page, 'exitPrice')).toHaveText('Out 6120.00')
  await expect.poll(async () => (await stored()).exitPrice).toBe(612000)
  const after = await stored()
  expect(after.rawText).toBe('took a long on mes at 6104 after ssl got swept, 5 min fvg, stop 96 tp 20. it was a silver bullet. micros felt calm, out 6120')
  // Dropped stays dropped; by hand stays as set.
  expect(after.setup).toBeNull()
  expect(after.confluences.map((item) => item.id)).not.toContain('fvg')
  expect(after.stopPrice).toBe(609550)
  expect(after.direction).toBe('short')
  expect(after.origins.stopPrice).toBeUndefined()
  await expect(fact(page, 'setup')).toHaveCount(0)
  // The receipt's Undo takes back this reading only.
  await page.getByTestId('receipt-undo').click()
  await expect.poll(async () => (await stored()).exitPrice).toBeNull()
  expect((await stored()).stopPrice).toBe(609550)

  // Unchanged text and Enter: Done. The entry is at the top of the Log and the box is empty again.
  await boxInput(page).click()
  await page.keyboard.press('Enter')
  await expect(receipt(page)).toHaveCount(0)
  await expect(boxInput(page)).toHaveValue('')
  await expect(boxInput(page)).not.toBeFocused()
  await expect(logRows(page)).toHaveCount(1)
  expect(await storedDraft(app)).toBeNull()
})

test('a new list item from a picker goes into his lists; a picked date and "Several" are set by hand', async () => {
  const { app, page } = await openJournal()
  await log(page, 'long es from the fvg')
  const stored = async () => (await storedLog(app))[0]!.data
  await page.getByTestId('fact-add').click()
  await page.getByRole('menuitem', { name: 'Setup' }).click()
  await page.getByRole('textbox', { name: 'Setup: type to narrow the list' }).fill('Lunch fade')
  await page.keyboard.press('Enter')
  await expect(fact(page, 'setup')).toHaveText('Lunch fade')
  await expect(fact(page, 'setup')).toHaveAttribute('data-state', 'plain')
  await expect.poll(async () => (await storedConfig(app)).setups.map((item) => item.name)).toContain('Lunch fade')
  await expect.poll(async () => (await stored()).setup).toBe('lunch-fade')

  // The day: yesterday is the trading day before.
  await page.getByTestId('box-day').click()
  await page.getByRole('menuitemcheckbox', { name: 'Yesterday' }).click()
  await expect(page.getByTestId('box-day')).toHaveText('Yesterday')
  await expect.poll(async () => (await stored()).day).toBe('2026-11-26')
  expect((await stored()).origins.day).toBeUndefined()
  // The switch.
  await several(page).click()
  await expect.poll(async () => (await stored()).kind).toBe('run')
  expect((await stored()).origins.kind).toBeUndefined()
  await expect(page.getByTestId('fact-row-prices')).toHaveCount(0)
})

test('pictures: pasted into the box they wait on the draft, go onto the entry with their role, and a later one is "after" once there is a result', async () => {
  const { app, page } = await openJournal()
  await boxInput(page).click()
  await page.keyboard.insertText('long es 6100 stop 6090 out 6110')
  await copyImageToClipboard(app, makePng(320, 200, [60, 120, 160]))
  await page.keyboard.press('Control+v')
  await expect(page.getByTestId('box-shots').getByRole('listitem')).toHaveCount(1)
  await expect.poll(async () => (await storedDraft(app))?.data.shots.length).toBe(1)
  await page.keyboard.press('Enter')
  await expect(fact(page, 'exitPrice')).toHaveText('Out 6110.00')
  await expect.poll(async () => (await storedLog(app))[0]?.data.shots.map((shot) => shot.role)).toEqual(['entry'])
  expect((await storedLog(app))[0]!.data.shots[0]).toMatchObject({ width: 320, height: 200 })
  expect(await storedDraft(app)).toBeNull()

  // Pasted while the receipt shows: onto that entry (not a new draft), and it has a result now.
  await copyImageToClipboard(app, makePng(300, 180, [160, 90, 60]))
  await page.keyboard.press('Control+v')
  await expect.poll(async () => (await storedLog(app))[0]?.data.shots.map((shot) => shot.role)).toEqual(['entry', 'after'])
  expect(await storedDraft(app)).toBeNull()
  await expect(page.getByTestId('box-shots').getByRole('listitem')).toHaveCount(2)
  await page.getByRole('button', { name: 'Remove picture 2' }).click()
  await expect.poll(async () => (await storedLog(app))[0]?.data.shots.length).toBe(1)

  // The file picker is there too, and takes pictures only.
  await expect(page.getByTestId('box-add-picture')).toBeVisible()
  expect(await page.getByTestId('box-file').getAttribute('accept')).toContain('image/png')
})

test('a draft survives quitting and starting again, and is read when Enter comes', async () => {
  const first = await openJournal()
  await boxInput(first.page).click()
  await first.page.keyboard.type('short nq 21450 stop 21470')
  await expect.poll(async () => (await storedDraft(first.app))?.data.rawText).toBe('short nq 21450 stop 21470')
  await first.page.keyboard.type(', stopped')
  const dataDir = first.dataDir
  await stop(first)

  const second = await start({ dataDir })
  await setNow(second.app, FRIDAY_MORNING)
  expect((await storedDraft(second.app))?.data.rawText).toBe('short nq 21450 stop 21470, stopped')
  await openTrades(second.page)
  await expect(boxInput(second.page)).toHaveValue('short nq 21450 stop 21470, stopped')
  await expect(logRows(second.page)).toHaveCount(0)
  await boxInput(second.page).click()
  await second.page.keyboard.press('Enter')
  await expect(receipt(second.page)).toBeVisible()
  await expect(fact(second.page, 'direction')).toHaveText('Short')
  await expect.poll(async () => (await storedLog(second.app))[0]?.data.entryPrice).toBe(2145000)
  expect((await storedLog(second.app))[0]!.data).toMatchObject({ draft: false, direction: 'short', stopPrice: 2147000, rawText: 'short nq 21450 stop 21470, stopped' })
  expect(await storedDraft(second.app)).toBeNull()
})

test('the hotkey’s box: saves, shows its receipt, and Enter again closes it and gives the keyboard back', async () => {
  const { app, page } = await start()
  await setNow(app, FRIDAY_MORNING)
  const handBack = (): Promise<string | null> => app.evaluate(() => (globalThis as unknown as { __tnTest: Handle }).__tnTest.hotkeys.record.lastHandBack)
  // From hidden notes, before the journal was ever opened.
  await app.evaluate(() => (globalThis as unknown as { __tnTest: Handle }).__tnTest.windows.hide())
  await expect.poll(() => shown(app)).toBe(false)
  expect(await press(app, 'logTrade')).toBe(true)
  await expect(boxInput(page, 'overlay')).toBeFocused()
  await page.keyboard.type('short nq from the 15m ob, stopped')
  await page.keyboard.press('Enter')
  // Saved, read, and the receipt is in the panel.
  const panel = page.getByTestId('trade-capture')
  await expect(panel.getByTestId('receipt')).toBeVisible()
  await expect(panel.getByTestId('receipt-line')).toContainText('from your words')
  await expect(panel.getByTestId('fact-direction')).toHaveText('Short')
  await expect.poll(async () => (await storedLog(app)).map((entry) => entry.data.rawText)).toEqual(['short nq from the 15m ob, stopped'])
  expect((await storedLog(app))[0]!.data).toMatchObject({ draft: false, day: FRIDAY, direction: 'short' })
  expect(await shown(app)).toBe(true)
  // Ctrl+Z in the panel takes the fill back (the window's own shortcut is off while it is open); then it is filled again.
  await panel.getByTestId('fact-direction').locator('button.chip-main').focus()
  await page.keyboard.press('Control+z')
  await expect(panel.getByTestId('receipt-line')).toHaveText('Taken back. Your words are saved as typed.')
  await expect.poll(async () => (await storedLog(app))[0]?.data.direction).toBeNull()
  await panel.getByTestId('receipt-refill').click()
  await expect.poll(async () => (await storedLog(app))[0]?.data.direction).toBe('short')
  // Enter on unchanged words: Done. The panel closes and the keyboard goes back where it came from.
  await boxInput(page, 'overlay').focus()
  await page.keyboard.press('Enter')
  await expect(panel).toHaveCount(0)
  await expect.poll(() => shown(app)).toBe(false)
  expect(await handBack()).toBe('hide')
  expect(await storedDraft(app)).toBeNull()

  // Esc on a receipt with words added and not read yet: they are saved into the entry, never lost.
  await press(app, 'logTrade')
  await expect(boxInput(page, 'overlay')).toBeFocused()
  await expect(boxInput(page, 'overlay')).toHaveValue('')
  await page.keyboard.type('long es')
  await page.keyboard.press('Enter')
  await expect(panel.getByTestId('receipt')).toBeVisible()
  await page.keyboard.type(' felt calm')
  await page.keyboard.press('Escape')
  await expect(panel).toHaveCount(0)
  await expect.poll(async () => (await storedLog(app)).map((entry) => entry.data.rawText).sort()).toEqual(['long es felt calm', 'short nq from the 15m ob, stopped'])
  await expect.poll(async () => (await storedLog(app)).find((entry) => entry.data.rawText === 'long es felt calm')?.data.states.map((state) => state.id)).toEqual(['calm'])
})

test('a paragraph that reads as a run flips the switch; one that may be a run asks first; "One trade" then stays', async () => {
  const { app, page } = await openJournal()
  await log(page, 'took 2 longs both stopped')
  await expect(several(page)).toBeChecked()
  await expect(fact(page, 'tradeCount')).toHaveText('2 trades')
  await expect(fact(page, 'losers')).toHaveText('2 losers')
  await expect.poll(async () => (await storedLog(app))[0]?.data.kind).toBe('run')
  // He says it was one trade: the reading is turned down and does not come back with more words.
  await page.getByRole('radiogroup', { name: 'One trade or several' }).getByRole('radio', { name: 'One trade' }).click()
  await expect.poll(async () => (await storedLog(app))[0]?.data.kind).toBe('trade')
  await boxInput(page).click()
  await page.keyboard.press('Control+End')
  await page.keyboard.type(' on es')
  await page.keyboard.press('Enter')
  await expect(fact(page, 'instrument')).toHaveText('ES')
  await expect(several(page)).not.toBeChecked()
  expect((await storedLog(app))[0]!.data.kind).toBe('trade')
  await page.keyboard.press('Enter')
  await expect(receipt(page)).toHaveCount(0)

  // Medium confidence: it asks, and taking the offer flips the switch.
  await log(page, 'took a long at 6104 off the asia low sweep, got stopped. then flipped short at 6098 and it paid, +2r. shouldve just waited for the mss the first time')
  await expect(several(page)).not.toBeChecked()
  const ask = offers(page).filter({ hasText: 'Log as a run?' })
  await expect(ask).toHaveText('Looks like 2 trades. Log as a run?')
  await ask.locator('button.chip-main').click()
  await expect(several(page)).toBeChecked()
  await expect.poll(async () => (await storedLog(app)).find((entry) => entry.data.rawText.startsWith('took a long at 6104'))?.data.origins.kind).toEqual({ from: 'words', key: 'kind:run' })
})

test('Enter with an empty box does nothing but leave it; words alone are saved and say so; last time’s accounts can be left off', async () => {
  const { app, page } = await openJournal({ entries: true })
  const before = (await storedLog(app)).length
  await boxInput(page).click()
  await page.keyboard.press('Enter')
  await expect(boxInput(page)).not.toBeFocused()
  await expect(receipt(page)).toHaveCount(0)
  expect((await storedLog(app)).length).toBe(before)
  expect(await storedDraft(app)).toBeNull()

  // The quiet line says whose accounts a new entry starts with; ✕ leaves them off this one.
  await expect(page.getByTestId('box-same-accounts')).toContainText('as last time')
  await boxInput(page).click()
  await page.keyboard.insertText('not much today, sat on my hands')
  await page.getByTestId('box-same-accounts').getByRole('button', { name: 'Leave them off this entry' }).click()
  await expect(page.getByTestId('box-same-accounts-off')).toBeVisible()
  await boxInput(page).click()
  await page.keyboard.press('Enter')
  await expect(receiptLine(page)).toHaveText('Saved your words. Nothing to fill in from them yet.')
  await expect(page.getByTestId('receipt-undo')).toHaveCount(0)
  await expect.poll(async () => (await storedLog(app)).length).toBe(before + 1)
  const entry = (await storedLog(app)).find((item) => item.data.rawText === 'not much today, sat on my hands')!
  expect(entry.data.legs).toEqual([])
  expect(entry.data.reader.applied).toEqual([])
  await page.keyboard.press('Enter')
  await expect(receipt(page)).toHaveCount(0)

  // Left alone, the next entry carries last time's accounts as a default (dim), and ✕ on the chip clears them by hand.
  await log(page, 'long es from the fvg, felt calm')
  await expect(fact(page, 'legs')).toHaveAttribute('data-state', 'dim')
  const carried = (await storedLog(app)).find((item) => item.data.rawText === 'long es from the fvg, felt calm')!
  expect(carried.data.legs.length).toBeGreaterThan(0)
  expect(carried.data.legs.every((leg) => leg.origin?.from === 'default' && leg.netCents === null)).toBe(true)
})

test('words with no trade in them: no time is offered for them, and the page is titled from his first words', async () => {
  const { page } = await openJournal({ entries: true })
  await log(page, 'honestly idk whats wrong with me today, felt anxous all morning, kept wantign to click buttons. tired, didnt sleep good')
  await expect(page.getByTestId('fact-row-mind')).toBeVisible()
  await expect(offers(page).filter({ hasText: 'when you logged it' })).toHaveCount(0)
  await page.getByTestId('receipt-open').click()
  await expect(page.getByTestId('entry-title')).toHaveText('Fri Nov 27 · honestly idk whats wrong with me today')
  // Not a trade: no mark and no "no result yet".
  await expect(page.getByTestId('entry-figures').locator('.mark')).toHaveCount(0)
})

test('a trade with no result yet says so in words on its page, and its mark is a dotted square, not a 0', async () => {
  const { page } = await openJournal({ accounts: true })
  await log(page, 'long nq off the 5m fvg, waiting on it')
  await page.getByTestId('receipt-open').click()
  await expect(page.getByTestId('entry-no-result')).toHaveText('no result yet')
  const outline = page.getByTestId('entry-no-result').locator('.mark-outline')
  await expect(outline).toHaveAttribute('stroke-dasharray', /\d/)
  // As wide as it is tall: nothing like a digit.
  expect(await outline.evaluate((rect) => rect.getAttribute('width') === rect.getAttribute('height'))).toBe(true)
})

test('a failed write keeps the words in the box and says so; the next Enter saves them', async () => {
  const { app, page } = await openJournal()
  await boxInput(page).click()
  await page.keyboard.type('long es 6100 stop 6090')
  await expect.poll(async () => (await storedDraft(app))?.data.rawText).toBe('long es 6100 stop 6090')
  await failSaves(app, true)
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('box-status')).toHaveText('That could not be saved yet. Your words are still here.')
  await expect(boxInput(page)).toHaveValue('long es 6100 stop 6090')
  await expect(receipt(page)).toHaveCount(0)
  expect(await storedLog(app)).toEqual([])
  expect((await storedDraft(app))?.data.rawText).toBe('long es 6100 stop 6090')

  await failSaves(app, false)
  await boxInput(page).click()
  await page.keyboard.press('Enter')
  await expect(receipt(page)).toBeVisible()
  await expect(fact(page, 'entryPrice')).toHaveText('In 6100.00')
  await expect.poll(async () => (await storedLog(app))[0]?.data.stopPrice).toBe(609000)
  expect((await storedLog(app))[0]!.data.rawText).toBe('long es 6100 stop 6090')
})

test('once the receipt has settled nothing runs: no timer, no frame request, no animation', async () => {
  const { page } = await openJournal({ accounts: true })
  await log(page, SINGLE)
  await page.waitForTimeout(2500) // the one glow has played and the writes are done
  await page.evaluate(() => {
    const w = window as unknown as Record<string, unknown> & { __idle?: { counts: Record<string, number>; restore: () => void } }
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
    w.__idle = { counts, restore: () => Object.assign(w, originals) }
  })
  await page.waitForTimeout(3000)
  const idle = await page.evaluate(() => {
    const state = (window as unknown as { __idle: { counts: Record<string, number>; restore: () => void } }).__idle
    state.restore()
    return { ...state.counts, running: document.getAnimations().filter((animation) => animation.playState === 'running').length, flashing: document.querySelectorAll('.organize-flash').length }
  })
  expect(idle).toEqual({ setInterval: 0, setTimeout: 0, requestAnimationFrame: 0, running: 0, flashing: 0 })
})

test('keyboard only, from the first key to Done', async () => {
  const { app, page } = await openJournal({ accounts: true })
  // Ctrl+N puts the caret in the box.
  await page.getByTestId('trades').focus()
  await page.keyboard.press('Control+n')
  await expect(boxInput(page)).toBeFocused()
  await page.keyboard.type('long es 6100 stop 6090, 2 micros')
  await page.keyboard.press('Shift+Enter')
  await page.keyboard.type('felt calm')
  await page.keyboard.press('Enter')
  await expect(receipt(page)).toBeVisible()
  await expect.poll(async () => (await storedLog(app))[0]?.data.rawText).toBe('long es 6100 stop 6090, 2 micros\nfelt calm')
  // Into the Not sure row, drop the offers with N until the row is gone (those behind "+N more" come
  // forward as others go): the keyboard is back in the words.
  await page.keyboard.press('Tab')
  const remaining = async (): Promise<number> => {
    if ((await page.getByTestId('not-sure').count()) === 0) return 0
    const more = (await page.getByTestId('not-sure-more').count()) > 0 ? Number((await page.getByTestId('not-sure-more').textContent())?.match(/^\+(\d+) more$/)?.[1] ?? 0) : 0
    return (await offers(page).count()) + more
  }
  let left = await remaining()
  expect(left).toBeGreaterThan(0)
  while (left > 0) {
    await page.keyboard.press('n')
    left -= 1
    await expect.poll(remaining).toBe(left)
  }
  await expect(page.getByTestId('not-sure')).toHaveCount(0)
  await expect(boxInput(page)).toBeFocused()
  // Walk to a chip with Tab and change it from the keyboard: Enter opens its editor, type, Enter.
  for (let step = 0; step < 30 && !(await chip(page, 'stopPrice').evaluate((element) => element === document.activeElement)); step++) await page.keyboard.press('Tab')
  await expect(chip(page, 'stopPrice')).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('fact-field')).toBeFocused()
  await page.keyboard.press('Control+a')
  await page.keyboard.type('6088')
  await page.keyboard.press('Enter')
  await expect(chip(page, 'stopPrice')).toBeFocused()
  await expect.poll(async () => (await storedLog(app))[0]?.data.stopPrice).toBe(608800)
  // Esc from a chip closes the box: Done without the mouse.
  await page.keyboard.press('Escape')
  await expect(receipt(page)).toHaveCount(0)
  await expect(logRows(page)).toHaveCount(1)

  // Ctrl+N again while an earlier receipt is still showing starts a new entry: its words never go into the old one.
  await page.keyboard.press('Control+n')
  await page.keyboard.type('short nq, stopped')
  await page.keyboard.press('Enter')
  await expect(receipt(page)).toBeVisible()
  await page.getByTestId('log-summary').click()
  await expect(receipt(page)).toBeVisible()
  await page.keyboard.press('Control+n')
  await expect(boxInput(page)).toBeFocused()
  await expect(receipt(page)).toHaveCount(0)
  await expect(boxInput(page)).toHaveValue('')
  await page.keyboard.type('a third thought')
  await page.keyboard.press('Enter')
  await expect.poll(async () => (await storedLog(app)).map((entry) => entry.data.rawText).sort()).toEqual(['a third thought', 'long es 6100 stop 6090, 2 micros\nfelt calm', 'short nq, stopped'])
})

test('nothing scrolls sideways at 680 and 420 px, with a long paragraph, many chips and a long setup name', async () => {
  const { app, page } = await openJournal({ entries: true })
  const long = `${REAL_NOTE} ${'and then more words about the same thing '.repeat(120)}`
  // At 680 the hint under an empty box is one unbroken line, never "Enter saves it ·" over the rest;
  // the Log's scroller keeps its scrollbar's room, so a shorter list never shifts sideways.
  await setWindowSize(app, page, 680, 800)
  const status = page.getByTestId('box-status')
  await expect(status).toHaveText('Enter saves it · Shift+Enter for a new line')
  expect(await status.evaluate((element) => element.getClientRects().length === 1 && element.getBoundingClientRect().height < parseFloat(getComputedStyle(element).lineHeight || '16') * 1.5 + 2)).toBe(true)
  expect(await page.locator('.trades-view').evaluate((element) => getComputedStyle(element).scrollbarGutter)).toBe('stable')
  for (const width of [680, 420]) {
    await setWindowSize(app, page, width, 800)
    await log(page, width === 680 ? long : SINGLE)
    expect(await noSidewaysScroll(page), `${width}px receipt`).toEqual([])
    // The box grows to a sensible height, then scrolls inside itself.
    const box = await boxInput(page).evaluate((element) => ({ height: element.clientHeight, scrolls: element.scrollHeight > element.clientHeight }))
    expect(box.height).toBeLessThanOrEqual(362)
    if (width === 680) expect(box.scrolls).toBe(true)
    // A setup with a very long name stays inside its row, and so do the rules when they are open.
    if (width === 420) {
      await chip(page, 'setup').click()
      await page.getByRole('textbox', { name: 'Setup: type to narrow the list' }).fill('A setup with a very long name that goes on and on past any sensible width')
      await page.keyboard.press('Enter')
      await expect(fact(page, 'setup')).toContainText('A setup with a very long name')
      await page.getByTestId('fact-plan-toggle').click()
      await expect(page.getByTestId('plan-rule')).toHaveCount(5)
    }
    expect(await noSidewaysScroll(page), `${width}px receipt, edited`).toEqual([])
    await boxInput(page).click()
    await page.keyboard.press('Enter')
    await expect(receipt(page)).toHaveCount(0)
    expect(await noSidewaysScroll(page), `${width}px box`).toEqual([])
  }
})

test('the three themes: the receipt is drawn from the theme’s own tokens', async () => {
  const { page } = await openJournal({ accounts: true })
  await log(page, SINGLE)
  const setTheme = async (label: 'Charcoal' | 'Midnight' | 'Paper'): Promise<void> => {
    await page.keyboard.press('Control+,')
    await page.getByRole('radiogroup', { name: 'Theme' }).getByRole('radio', { name: label }).click()
    await page.keyboard.press('Escape')
    await expect(page.locator('.sheet')).toHaveCount(0)
    await expect(page.locator('html')).toHaveAttribute('data-theme', label.toLowerCase())
  }
  for (const theme of ['Charcoal', 'Midnight', 'Paper'] as const) {
    await setTheme(theme)
    await expect(receipt(page)).toBeVisible()
    const seen = await page.evaluate(() => {
      const token = (name: string): string => {
        const probe = document.createElement('div')
        probe.style.color = `var(${name})`
        document.body.append(probe)
        const value = getComputedStyle(probe).color
        probe.remove()
        return value
      }
      const style = (selector: string): CSSStyleDeclaration => getComputedStyle(document.querySelector(selector)!)
      return {
        ink: token('--ink'),
        accent: token('--accent'),
        sheet: token('--sheet'),
        figure: style('[data-testid="fact-r"] .chip-text').color,
        net: style('[data-testid="fact-net"] .chip-text').color,
        dot: style('[data-testid="fact-instrument"] .chip-dot').backgroundColor,
        frame: style('.box-frame').backgroundColor,
        words: style('[data-capture-input="inline"]').color
      }
    })
    // Figures stay in ink (never a gain or loss colour); the dot is the accent; the box sits on the sheet.
    expect(seen.figure, `${theme} R`).toBe(seen.ink)
    expect(seen.net, `${theme} net`).toBe(seen.ink)
    expect(seen.words, `${theme} words`).toBe(seen.ink)
    expect(seen.dot, `${theme} dot`).toBe(seen.accent)
    expect(seen.frame, `${theme} frame`).toBe(seen.sheet)
  }
})

test('words added to a receipt and not read yet are kept when he leaves the Log for another view', async () => {
  const { app, page } = await openJournal({ accounts: true })
  await log(page, 'long mes 6104 stop 6096')
  const id = (await storedLog(app))[0]!.id
  await boxInput(page).press('End')
  await page.keyboard.insertText(' out 6120 felt calm')
  // Straight to the Calendar: the Log, and the box with it, go away.
  await page.getByTestId('trades-tab-calendar').click()
  await expect(page.getByTestId('capture-box')).toHaveCount(0)
  await expect.poll(async () => (await storedLog(app)).find((entry) => entry.id === id)?.data.rawText).toBe('long mes 6104 stop 6096 out 6120 felt calm')
})

test('Undo on the receipt after another entry was trashed: the fills go, the receipt says so, and Ctrl+Z still brings the other entry back', async () => {
  const { app, page } = await openJournal({ entries: true })
  await log(page, SINGLE)
  await expect(page.getByTestId('receipt-undo')).toBeVisible()
  const id = await page.getByTestId('capture-box').getAttribute('data-receipt')
  const other = logRows(page).nth(3)
  await other.click()
  await expect(page.getByTestId('entry-page')).toBeVisible()
  await page.getByTestId('entry-trash').click()
  await expect(page.getByTestId('entry-page')).toHaveCount(0)
  const trashed = (await storedLog(app)).length
  await page.getByTestId('receipt-undo').click()
  await expect(receiptLine(page)).toHaveText('Taken back. Your words are saved as typed.')
  await expect(page.getByTestId('receipt-undo')).toHaveCount(0)
  await expect.poll(async () => (await storedLog(app)).find((entry) => entry.id === id)?.data.instrument).toBeNull()
  // The trash is still the step Ctrl+Z takes back, once.
  await page.getByTestId('receipt-done').click()
  await page.keyboard.press('Control+z')
  await expect.poll(async () => (await storedLog(app)).length).toBe(trashed + 1)
  await page.keyboard.press('Control+z')
  await page.waitForTimeout(400)
  expect((await storedLog(app)).find((entry) => entry.id === id)?.data.instrument).toBeNull()
})

test('words added to a receipt are a step of their own: Ctrl+Z takes them back first, and the first fill after', async () => {
  const { app, page } = await openJournal({ accounts: true })
  await log(page, 'long mes 6104 stop 6096')
  const id = await page.getByTestId('capture-box').getAttribute('data-receipt')
  const stored = async () => (await storedLog(app)).find((entry) => entry.id === id)!.data
  await expect.poll(async () => (await stored()).instrument).toBe('MES')
  await boxInput(page).press('End')
  await page.keyboard.insertText(' ok')
  await page.keyboard.press('Enter')
  await expect.poll(async () => (await stored()).rawText).toBe('long mes 6104 stop 6096 ok')
  await page.getByTestId('receipt-done').click()
  await page.keyboard.press('Control+z')
  await expect.poll(async () => (await stored()).rawText).toBe('long mes 6104 stop 6096')
  expect((await stored()).instrument).toBe('MES')
  await page.keyboard.press('Control+z')
  await expect.poll(async () => (await stored()).instrument).toBeNull()
  expect((await stored()).rawText).toBe('long mes 6104 stop 6096')
})

test('the hotkey pressed again while its panel still shows a receipt starts a new entry: the new words never go into the old one', async () => {
  const { app, page } = await openJournal({ accounts: true })
  await page.keyboard.press('Control+1')
  await press(app, 'logTrade')
  await expect(boxInput(page, 'overlay')).toBeFocused()
  await page.keyboard.insertText('long mes 6104 stop 6096')
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('trade-capture').getByTestId('receipt')).toBeVisible()
  await expect(receiptLine(page)).not.toHaveText('')
  await expect(page.getByTestId('trade-capture').getByTestId('box-status')).not.toHaveText('Saving…')
  const first = (await storedLog(app))[0]!.id
  // He went back to the chart without Done; a while later, the next trade.
  await press(app, 'logTrade')
  await expect(boxInput(page, 'overlay')).toBeFocused()
  await expect(page.getByTestId('trade-capture').getByTestId('receipt')).toHaveCount(0)
  await expect(boxInput(page, 'overlay')).toHaveValue('')
  await page.keyboard.insertText('short nq 21000')
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('trade-capture').getByTestId('receipt')).toBeVisible()
  await expect.poll(async () => (await storedLog(app)).map((entry) => entry.data.rawText).sort()).toEqual(['long mes 6104 stop 6096', 'short nq 21000'])
  expect((await storedLog(app)).find((entry) => entry.id === first)!.data.rawText).toBe('long mes 6104 stop 6096')
})
