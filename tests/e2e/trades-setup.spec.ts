/**
 * Journal setup (spec 6.8) and Find's Trades tab (spec 6.9) on the sample journal: the sheet
 * opened from the gear menu, the Accounts lens and a picker's "Edit list…", each on its own
 * section; accounts added, edited, archived, brought back, added several at once, and one in use
 * kept with Archive offered; a group made and put on an entry by the legs editor; rules added,
 * switched off, reordered, the time-window rule waiting for hours, new entries carrying the rules
 * now on while old ones keep theirs; list items renamed, given another word (read on the next
 * Enter), archived and reset; a killzone's hours; his clock under You (the windows keep their
 * New York hours), fees per side, his usual stop, Track my rules; an account's names in imported
 * files; his name in its places only; the breakeven band; Find over trades with the notes' Find unchanged; narrow windows, the three
 * themes and the keyboard alone.
 *
 * Every check of a change reads what is STORED as well as what is shown. Every entry is made up.
 */
import type { ElectronApplication, Locator, Page } from '@playwright/test'
import { DEFAULT_SETUPS } from '@shared/trades/defaults'
import type { EntryData, JournalConfig } from '@shared/trades/types'
import { expect, test } from './fixtures'
import { setAutocorrect } from './helpers'
import { launch, removeDataDir, setWindowSize, type Launched } from './launch'
import { blankEntry, boxInput, FRIDAY_MORNING, fromFile, logRows, noSidewaysScroll, openTrades, scoredTrade, seedJournal, storedConfig, storedLog, tabTrades, trades, type JournalHandle } from './trades-helpers'
import { sampleConfig, sampleEntries } from './trades-seed'

interface Handle extends JournalHandle {
  setNow: (ms: number) => void
  shortcuts: { trigger: (id: string) => boolean }
}

const SIZE = { width: 960, height: 900 }
const THURSDAY_MORNING = Date.UTC(2026, 10, 26, 15, 30)
const live: Launched[] = []
const dirs = new Set<string>()

test.afterEach(async () => {
  for (const ctx of live.splice(0)) await ctx.quit()
  for (const dir of dirs) removeDataDir(dir)
  dirs.clear()
})

const setNow = (app: ElectronApplication, ms: number): Promise<void> => app.evaluate((_electron, at) => (globalThis as unknown as { __tnTest: Handle }).__tnTest.setNow(at), ms)

/** The sample journal (and `extra` after it) on the Log; `ids` in the order given. */
async function withSample(extra: EntryData[] = [], options: { now?: number; entries?: boolean } = {}): Promise<Launched & { ids: string[] }> {
  const ctx = await launch({ size: SIZE })
  live.push(ctx)
  dirs.add(ctx.dataDir)
  // His words are typed in lower case (short nq, the fvg) and checked as stored, so fixing
  // spelling as it is typed is off here; autocorrect.spec.ts tests it, in the trade box too.
  await setAutocorrect(ctx.page, false)
  await setNow(ctx.app, options.now ?? FRIDAY_MORNING)
  const ids = await seedJournal(ctx.app, [...(options.entries === false ? [] : sampleEntries()), ...extra], sampleConfig())
  await openTrades(ctx.page)
  return { ...ctx, ids }
}

const sheet = (page: Page): Locator => page.getByTestId('journal-setup')
const section = (page: Page): Locator => page.getByTestId('setup-section')
const accountRow = (page: Page, name: string): Locator => page.getByTestId('setup-account').filter({ has: page.locator(`input[aria-label="Account name"][value="${name}"]`) })
const entryPage = (page: Page): Locator => page.getByTestId('entry-page')
const stored = async (app: ElectronApplication): Promise<JournalConfig> => storedConfig(app)

async function openFromGear(page: Page): Promise<void> {
  await page.getByTestId('gear').click()
  await page.getByRole('menuitem', { name: 'Journal setup' }).click()
  await settled(page)
}

/** The sheet is in and has finished sliding in (a box measured mid-slide pokes past the edge). */
async function settled(page: Page): Promise<void> {
  await expect(sheet(page)).toBeVisible()
  await sheet(page).evaluate((el) => Promise.all(el.getAnimations({ subtree: true }).map((animation) => animation.finished)))
}

async function goTo(page: Page, name: 'accounts' | 'groups' | 'rules' | 'lists' | 'times' | 'you'): Promise<void> {
  await page.getByTestId(`setup-tab-${name}`).click()
  await expect(section(page)).toHaveAttribute('data-section', name)
}

async function closeSheet(page: Page): Promise<void> {
  await page.keyboard.press('Escape')
  await expect(sheet(page)).toHaveCount(0)
}

/** Type into a box and leave it (leaving saves at once). */
async function retype(box: Locator, text: string): Promise<void> {
  await box.fill(text)
  await box.press('Tab')
}

async function openEntryById(page: Page, id: string): Promise<void> {
  await page.locator(`[data-testid="log-row"][data-id="${id}"]`).click()
  await expect(entryPage(page)).toBeVisible()
}

/** Open the quick box (the log-trade hotkey's panel: the list holds no box since 0.3.0). */
async function quickBox(app: ElectronApplication, page: Page): Promise<void> {
  expect(await app.evaluate(() => (globalThis as unknown as { __tnTest: Handle }).__tnTest.shortcuts.trigger('logTrade'))).toBe(true)
  await expect(boxInput(page, 'overlay')).toBeFocused()
}

/** The quick box's one line for a trade typed today: his words, not a fill, so said only until his copier's file confirms it. */
const SAID = 'Saved: said only until your copier file confirms it'
/** The same, once that day's file holds a trade like it: no import fills it now, so he links it (said/model.ts `saidWait`). */
const SAID_LINK = 'Saved: said only. Your file for that day is in: open it and choose Link'

/** Type a trade's paragraph into the quick box and press Enter; resolves to the entry it became, once it is saved and read. */
async function logWords(app: ElectronApplication, page: Page, text: string): Promise<EntryData> {
  const before = (await storedLog(app)).length
  await quickBox(app, page)
  await page.keyboard.insertText(text)
  await page.keyboard.press('Enter')
  await expect.poll(async () => (await storedLog(app)).length).toBe(before + 1)
  await expect(page.getByTestId('trade-capture').getByTestId('box-status')).toHaveText(SAID)
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('trade-capture')).toHaveCount(0)
  const entries = await storedLog(app)
  return entries.find((entry) => entry.data.rawText === text)!.data
}

// ---------------------------------------------------------------- opening, and accounts

test('opened from the gear menu, the Accounts lens and Edit list… on the right section, which stays while the sheet is open', async () => {
  const { page, ids } = await withSample()
  await openFromGear(page)
  await expect(section(page)).toHaveAttribute('data-section', 'accounts')
  await expect(page.getByTestId('setup-tab-accounts')).toBeFocused()
  await expect(page.getByTestId('setup-saved')).toHaveText('Changes save as you make them')
  await goTo(page, 'times')
  await goTo(page, 'groups')
  await expect(page.getByTestId('setup-tab-groups')).toHaveAttribute('aria-selected', 'true')
  await closeSheet(page)

  await page.getByTestId('lens-accounts').click()
  await page.getByRole('menuitem', { name: 'Journal setup…' }).click()
  await settled(page)
  await expect(section(page)).toHaveAttribute('data-section', 'accounts')
  await closeSheet(page)

  // A picker's "Edit list…" opens Lists (the trade page's setup chips: "+" opens the picker).
  await openEntryById(page, ids[0]!)
  await entryPage(page).getByTestId('trade-chips-add-setups').click()
  await page.getByRole('button', { name: 'Edit list…' }).click()
  await expect(section(page)).toHaveAttribute('data-section', 'lists')
})

test('accounts: "also written as" teaches the journal e1 for Apex Eval 1, stored only while there are some', async () => {
  const { app, page } = await withSample()
  await openFromGear(page)
  const row = accountRow(page, 'Apex Eval 1')
  // None yet: a small link, no empty box.
  await expect(row.getByTestId('setup-account-aliases')).toHaveCount(0)
  await row.getByRole('button', { name: 'Other spellings for Apex Eval 1' }).click()
  const box = row.getByTestId('setup-account-aliases')
  await expect(box).toBeFocused()
  await page.keyboard.type('e1,  eval one , Apex Eval 1')
  await page.keyboard.press('Tab')
  await expect(box).toHaveValue('e1, eval one')
  await expect.poll(async () => (await stored(app)).accounts.find((a) => a.id === 'acct-apex-e1')!.aliases).toEqual(['e1', 'eval one'])
  await expect(page.getByTestId('setup-saved')).toHaveText('Saved')
  // The others are left as they were, with no aliases stored.
  expect((await stored(app)).accounts.filter((a) => a.id !== 'acct-apex-e1').every((a) => !('aliases' in a))).toBe(true)

  // Emptied: nothing is stored, and the link is back.
  await retype(box, '')
  await expect(row.getByTestId('setup-account-aliases')).toHaveCount(0)
  await expect(row.getByTestId('setup-account-aliases-open')).toBeVisible()
  await expect.poll(async () => 'aliases' in (await stored(app)).accounts.find((a) => a.id === 'acct-apex-e1')!).toBe(false)
})

test('accounts: added, edited, archived and brought back, removed when unused, kept with Archive offered when in use, and several at once', async () => {
  const { app, page } = await withSample()
  await openFromGear(page)
  await expect(page.getByTestId('setup-account')).toHaveCount(5)

  // Add one: it gets a free name, focused to be typed over.
  await page.getByTestId('setup-add-account').click()
  const name = page.getByTestId('setup-account').last().getByTestId('setup-account-name')
  await expect(name).toHaveValue('Account 6')
  await expect(name).toBeFocused()
  await page.keyboard.type('Acme 1')
  await page.keyboard.press('Tab')
  const row = page.getByTestId('setup-account').last()
  await retype(row.getByTestId('setup-account-firm'), 'Acme')
  // The kind: a menu like the app's others, the keyboard on the one chosen.
  await row.getByTestId('setup-account-kind').click()
  await expect(page.getByRole('menuitemcheckbox', { name: 'Evaluation' })).toBeFocused()
  await expect(page.getByRole('menuitemcheckbox', { name: 'Evaluation' })).toHaveAttribute('aria-checked', 'true')
  await page.getByRole('menuitemcheckbox', { name: 'Funded' }).click()
  await expect(row.getByTestId('setup-account-kind')).toHaveAccessibleName('Kind of Acme 1: Funded')
  await expect(row.getByTestId('setup-account-kind')).toBeFocused()
  await row.getByTestId('setup-account-size').fill('150k')
  await row.getByTestId('setup-account-size').press('Enter')
  await expect(row.getByTestId('setup-account-size')).toHaveValue('150k')
  await expect.poll(async () => (await stored(app)).accounts.find((a) => a.name === 'Acme 1')).toMatchObject({ firm: 'Acme', kind: 'funded', sizeCents: 15_000_000, archived: false })
  await expect(page.getByTestId('setup-saved')).toHaveText('Saved')
  const acmeId = (await stored(app)).accounts.find((a) => a.name === 'Acme 1')!.id

  // A size that cannot be read stays in the box, unsaved, with a plain hint.
  await row.getByTestId('setup-account-size').fill('lots')
  await row.getByTestId('setup-account-size').press('Enter')
  await expect(row.getByText('A size, like 50k')).toBeVisible()
  expect((await stored(app)).accounts.find((a) => a.id === acmeId)!.sizeCents).toBe(15_000_000)
  await row.getByTestId('setup-account-size').fill('150k')
  await row.getByTestId('setup-account-size').press('Enter')

  // Its colour, from the dot.
  await row.getByTestId('setup-account-color').click()
  await page.getByRole('radiogroup', { name: 'Colour of Acme 1' }).getByRole('radio', { name: 'Pink' }).click()
  await expect.poll(async () => (await stored(app)).accounts.find((a) => a.id === acmeId)!.color).toBe('pink')

  // Archive, then bring back from the folded list.
  await row.getByTestId('setup-account-archive').click()
  await expect.poll(async () => (await stored(app)).accounts.find((a) => a.id === acmeId)!.archived).toBe(true)
  await expect(page.getByTestId('setup-account')).toHaveCount(5)
  await page.getByTestId('setup-accounts-archived').getByRole('button', { name: /Archived/ }).click()
  const archived = page.locator(`[data-testid="setup-account-archived"][data-id="${acmeId}"]`)
  await expect(archived).toContainText('Acme · Funded · 150k')
  await archived.getByRole('button', { name: 'Bring back' }).click()
  await expect.poll(async () => (await stored(app)).accounts.find((a) => a.id === acmeId)!.archived).toBe(false)

  // Unused: Remove takes it away.
  await page.locator(`[data-testid="setup-account"][data-id="${acmeId}"]`).getByTestId('setup-account-remove').click()
  await expect.poll(async () => (await stored(app)).accounts.some((a) => a.id === acmeId)).toBe(false)

  // In use: it stays, the row says why, and offers Archive.
  const apex = accountRow(page, 'Apex Eval 1')
  await expect(apex).toContainText('37 entries')
  await apex.getByTestId('setup-account-remove').click()
  await expect(apex.getByTestId('setup-account-kept')).toHaveText('Apex Eval 1 is on 37 entries, so it stays. Archive takes it out of the pickers and keeps it on those entries. Archive it')
  expect((await stored(app)).accounts.find((a) => a.id === 'acct-apex-e1')!.archived).toBe(false)
  await apex.getByRole('button', { name: 'Archive it' }).click()
  await expect.poll(async () => (await stored(app)).accounts.find((a) => a.id === 'acct-apex-e1')).toMatchObject({ archived: true, name: 'Apex Eval 1' })
  // Out of the lens's pickers, still on its entries.
  expect((await storedLog(app)).filter((entry) => entry.data.legs.some((leg) => leg.accountId === 'acct-apex-e1')).length).toBe(37)

  // Add several: names already taken are skipped.
  await page.getByTestId('setup-add-several-open').click()
  await page.getByTestId('setup-several-firm').fill('Apex')
  await page.getByTestId('setup-several-size').fill('50k')
  await page.getByTestId('setup-several-count').fill('3')
  await page.getByTestId('setup-several-count').press('Enter')
  await expect(page.getByTestId('setup-several-preview')).toHaveText('Adds Apex Eval 3 to Apex Eval 5, 3 accounts.')
  await page.getByTestId('setup-several-add').click()
  await expect.poll(async () => (await stored(app)).accounts.map((a) => a.name)).toEqual(['Apex Eval 1', 'Apex Eval 2', 'Apex PA', 'Topstep 50k', 'Personal', 'Apex Eval 3', 'Apex Eval 4', 'Apex Eval 5'])
  const made = (await stored(app)).accounts.slice(-3)
  expect(made.every((a) => a.firm === 'Apex' && a.kind === 'evaluation' && a.sizeCents === 5_000_000)).toBe(true)
})

test('accounts: a changed kind says where its trades go from now on, and Archive says it is done; each has its Undo', async () => {
  const { app, page } = await withSample()
  await openFromGear(page)
  const kindOf = async (name: string): Promise<string | undefined> => (await stored(app)).accounts.find((account) => account.name === name)?.kind
  const kind = accountRow(page, 'Apex PA').getByTestId('setup-account-kind')
  const note = accountRow(page, 'Apex PA').getByTestId('setup-kind-note')
  const choose = async (label: string): Promise<void> => {
    await kind.click()
    await page.getByRole('menuitemcheckbox', { name: label, exact: true }).click()
  }
  // The kind it has already: nothing changes, nothing is said.
  await choose('Funded')
  await expect(note).toHaveCount(0)
  await choose('Sim')
  await expect(note).toHaveText('From now on its trades go to the calendar that is showing. Undo')
  await choose('Evaluation')
  await expect(note).toHaveText('From now on its trades go to Eval. Undo')
  await expect.poll(() => kindOf('Apex PA')).toBe('evaluation')
  // Undo: the kind before, and the keyboard back on it.
  await note.getByTestId('setup-kind-undo').click()
  await expect(note).toHaveCount(0)
  await expect(kind).toHaveText('Sim')
  await expect(kind).toBeFocused()
  await expect.poll(() => kindOf('Apex PA')).toBe('sim')

  // Archive: gone from the list, said in one line, back with its Undo and in its place.
  const names = (): Promise<string[]> => page.getByTestId('setup-account-name').evaluateAll((fields) => fields.map((field) => (field as HTMLInputElement).value))
  const before = await names()
  await accountRow(page, 'Apex PA').getByTestId('setup-account-archive').click()
  const said = page.locator('.toast').filter({ hasText: 'Apex PA archived' })
  await expect(said).toBeVisible()
  expect(await names()).toEqual(before.filter((name) => name !== 'Apex PA'))
  await said.getByRole('button', { name: 'Undo' }).click()
  await expect(page.getByTestId('setup-account')).toHaveCount(before.length)
  expect(await names()).toEqual(before)
  await expect.poll(async () => (await stored(app)).accounts.find((account) => account.name === 'Apex PA')?.archived).toBe(false)
})

test('groups: one made here, with a size per member, is put on an entry by the legs editor’s group button', async () => {
  const { app, page, ids } = await withSample()
  await openFromGear(page)
  await goTo(page, 'groups')
  await expect(page.getByTestId('setup-group')).toHaveCount(2)
  await page.getByTestId('setup-add-group').click()
  const group = page.getByTestId('setup-group').last()
  await expect(group.getByTestId('setup-group-name')).toBeFocused()
  await page.keyboard.type('Topstep pair')
  await page.keyboard.press('Tab')
  await expect(group).toContainText('No accounts in it yet.')
  for (const name of ['Topstep 50k', 'Personal']) {
    await group.getByTestId('setup-member-add').click()
    await page.getByRole('listbox', { name: 'Add to Topstep pair' }).getByRole('option', { name }).click()
  }
  await expect(group.getByTestId('setup-member')).toHaveCount(2)
  await expect(group.locator('.account-dots .account-dot')).toHaveCount(2)
  const topstep = group.locator('[data-testid="setup-member"][data-account="acct-ts-50k"]')
  await topstep.getByRole('button', { name: 'More: Contracts on Topstep 50k' }).click()
  await topstep.getByRole('button', { name: 'More: Contracts on Topstep 50k' }).click()
  await expect.poll(async () => (await stored(app)).groups.find((g) => g.name === 'Topstep pair')?.members).toEqual([
    { accountId: 'acct-ts-50k', contracts: 2 },
    { accountId: 'acct-own', contracts: null }
  ])
  const groupId = (await stored(app)).groups.find((g) => g.name === 'Topstep pair')!.id
  await closeSheet(page)

  await openEntryById(page, ids[0]!)
  await page.getByTestId('fact-legs-toggle').click()
  await page.locator(`[data-testid="legs-group"][data-group="${groupId}"]`).click()
  await expect
    .poll(async () => (await storedLog(app)).find((entry) => entry.id === ids[0])!.data.legs.filter((leg) => leg.accountId === 'acct-ts-50k' || leg.accountId === 'acct-own').map((leg) => leg.accountId))
    .toEqual(['acct-ts-50k', 'acct-own'])
})

// ---------------------------------------------------------------- rules

test('rules: added, switched off, reordered, a quiet note past seven, the time-window rule waits for hours; a new entry carries the rules now on, an old one keeps its own', async () => {
  const { app, page, ids } = await withSample()
  const oldRules = (await storedLog(app)).find((entry) => entry.id === ids[0])!.data.rules
  await openFromGear(page)
  await goTo(page, 'rules')
  await expect(page.getByTestId('setup-rules-keep')).toHaveText('Entries keep the rules they were logged with: changes here apply from the next entry.')
  await expect(page.getByTestId('setup-rules-count')).toHaveText('5 on')

  const add = page.getByTestId('setup-rule-add').getByRole('textbox')
  for (const text of ['Wait for displacement', 'No trades after two losses', 'Journal before lunch']) {
    await add.fill(text)
    await add.press('Enter')
  }
  await expect(page.getByTestId('setup-rules-count')).toHaveText('8 on · A short list is easier to keep in mind while you trade.')
  await expect.poll(async () => (await stored(app)).rules.filter((r) => r.active).length).toBe(8)

  await page.getByRole('switch', { name: 'Risk as planned: on new entries' }).click()
  await page.getByRole('switch', { name: 'Journal before lunch: on new entries' }).click()
  await expect(page.getByTestId('setup-rules-note')).toHaveCount(0)
  await page.getByRole('button', { name: 'Move Wait for displacement up' }).click()
  await page.getByRole('button', { name: 'Move Wait for displacement up' }).click()
  // Its words, too.
  const wait = page.getByTestId('setup-rule').filter({ has: page.locator('input[value="Wait for displacement"]') })
  // A rule with no other words shows a small link, not an empty box; the link opens the box.
  await expect(wait.getByTestId('setup-rule-aliases')).toHaveCount(0)
  await wait.getByRole('button', { name: 'Other spellings for Wait for displacement' }).click()
  await expect(wait.getByTestId('setup-rule-aliases')).toBeFocused()
  await retype(wait.getByTestId('setup-rule-aliases'), 'displacement,  waited for displacement ')
  await expect(wait.getByTestId('setup-rule-aliases')).toHaveValue('displacement, waited for displacement')

  // The time-window rule stays off until hours are set.
  const timeRule = page.getByRole('switch', { name: 'Inside my time window: on new entries' })
  await expect(timeRule).toBeDisabled()
  // Empty boxes, not hours that look set; the example is in the help line.
  await expect(page.getByTestId('setup-window-start')).toHaveValue('')
  await expect(page.getByTestId('setup-window-start')).not.toHaveAttribute('placeholder', /\d/)
  await expect(page.getByTestId('setup-window-end')).not.toHaveAttribute('placeholder', /\d/)
  await expect(page.getByTestId('setup-window-help')).toHaveText('Set both to switch this rule on, e.g. 9:30 to 11:30.')
  await page.getByTestId('setup-window-start').fill('930')
  await page.getByTestId('setup-window-start').press('Enter')
  await page.getByTestId('setup-window-end').fill('1130')
  await page.getByTestId('setup-window-end').press('Enter')
  await expect(timeRule).toBeEnabled()
  await timeRule.click()
  await expect.poll(async () => (await stored(app)).profile.tradingWindow).toEqual({ startMin: 570, endMin: 690 })

  const config = await stored(app)
  const on = config.rules.filter((r) => r.active && !r.archived)
  expect(on.map((r) => r.text)).toEqual(['Liquidity swept first', 'Waited for the killzone', 'HTF bias aligned', 'Wait for displacement', 'Did not move the stop', 'Inside my time window', 'No trades after two losses'])
  expect(config.rules.find((r) => r.text === 'Wait for displacement')!.aliases).toEqual(['displacement', 'waited for displacement'])

  // Archive one: it folds away and stays off.
  await page.getByRole('button', { name: 'Archive No trades after two losses' }).click()
  await expect.poll(async () => (await stored(app)).rules.find((r) => r.text === 'No trades after two losses')).toMatchObject({ archived: true, active: false })
  await closeSheet(page)

  const fresh = await logWords(app, page, 'small long on es off the 5m fvg, quick scalp')
  expect(fresh.rules.map((r) => r.text)).toEqual(['Liquidity swept first', 'Waited for the killzone', 'HTF bias aligned', 'Wait for displacement', 'Did not move the stop', 'Inside my time window'])
  // The old entry is exactly as it was.
  expect((await storedLog(app)).find((entry) => entry.id === ids[0])!.data.rules).toEqual(oldRules)
})

// ---------------------------------------------------------------- lists

test('lists: a renamed item follows on old entries, a new word is read on the next Enter, a clash is pointed out, archived items leave the pickers and stay on entries, and reset', async () => {
  const unicornEntry = scoredTrade('took the unicorn on es after the sweep', 150, 30_000, { setup: 'unicorn', loggedAt: FRIDAY_MORNING - 3_600_000 })
  const { app, page, ids } = await withSample([unicornEntry])
  const silver = (await storedLog(app)).find((entry) => entry.data.setup === 'silver-bullet')!
  await openFromGear(page)
  await goTo(page, 'lists')
  const item = (id: string): Locator => page.locator(`[data-testid="setup-item"][data-id="${id}"]`)

  await retype(item('silver-bullet').getByTestId('setup-item-name'), 'SB 10am')
  await expect.poll(async () => (await stored(app)).setups.find((s) => s.id === 'silver-bullet')!.name).toBe('SB 10am')
  // Other words show as a box only when there are some; otherwise a small link opens it.
  if ((await stored(app)).setups.find((s) => s.id === 'turtle-soup')!.aliases.length === 0) {
    await expect(item('turtle-soup').getByTestId('setup-item-aliases')).toHaveCount(0)
    await item('turtle-soup').getByRole('button', { name: 'Other spellings for Turtle Soup' }).click()
  }
  await retype(item('turtle-soup').getByTestId('setup-item-aliases'), 'wick fill, judas')
  await expect(item('turtle-soup').getByTestId('setup-item-clash')).toHaveText('“judas” also reads as Judas Swing.')
  await expect.poll(async () => (await stored(app)).setups.find((s) => s.id === 'turtle-soup')!.aliases).toEqual(['wick fill', 'judas'])
  await retype(item('turtle-soup').getByTestId('setup-item-aliases'), 'wick fill')
  await expect(item('turtle-soup').getByTestId('setup-item-clash')).toHaveCount(0)

  // Adding a name the list has points at it instead of making a second.
  const add = page.getByTestId('setup-item-add').getByRole('textbox')
  await add.fill('unicorn')
  await add.press('Enter')
  await expect(page.getByTestId('setup-item-already')).toHaveText('Unicorn is already in the list.')
  await add.fill('Breaker retest')
  await add.press('Enter')
  await expect.poll(async () => (await stored(app)).setups.at(-1)!.name).toBe('Breaker retest')

  await item('unicorn').getByTestId('setup-item-archive').click()
  await expect.poll(async () => (await stored(app)).setups.find((s) => s.id === 'unicorn')!.archived).toBe(true)
  // Another list, and back: the four lists are one control.
  await page.getByRole('radiogroup', { name: 'List' }).getByRole('radio', { name: 'Mistakes' }).click()
  await expect(page.getByTestId('setup-lists')).toHaveAttribute('data-list', 'mistakes')
  await page.getByRole('radiogroup', { name: 'List' }).getByRole('radio', { name: 'Setups' }).click()
  await closeSheet(page)

  // The old silver bullet entry shows the new name; the unicorn one keeps Unicorn.
  const setupOn = (): Locator => entryPage(page).getByTestId('trade-chips-setups').locator('[data-testid="tick"][data-on]')
  await openEntryById(page, silver.id)
  await expect(setupOn()).toHaveText('SB 10am')
  await page.keyboard.press('Escape')
  await openEntryById(page, ids.at(-1)!)
  await expect(setupOn()).toHaveText('Unicorn')
  await page.keyboard.press('Escape')
  // …and Unicorn is gone from the chips and the picker of any other entry.
  await openEntryById(page, silver.id)
  await expect(entryPage(page).getByTestId('trade-chips-setups').getByTestId('tick').filter({ hasText: 'Unicorn' })).toHaveCount(0)
  await entryPage(page).getByTestId('trade-chips-add-setups').click()
  const picker = page.getByRole('listbox', { name: 'Setup' })
  await expect(picker.getByRole('option', { name: 'SB 10am' })).toBeVisible()
  await expect(picker.getByRole('option', { name: 'Unicorn' })).toHaveCount(0)
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await expect(entryPage(page)).toHaveCount(0)

  // The new word is read on the next Enter (the words are stored first, the fill right after).
  const text = 'took the wick fill long on es at 942, stop 6098'
  await logWords(app, page, text)
  await expect.poll(async () => (await storedLog(app)).find((entry) => entry.data.rawText === text)!.data.setup).toBe('turtle-soup')

  // Reset: the starting list as it was; his own items archived, never dropped.
  await openFromGear(page)
  await goTo(page, 'lists')
  await page.getByTestId('setup-list-reset').getByRole('button', { name: 'Reset to the starting list' }).click()
  await expect(page.getByTestId('setup-list-reset')).toContainText('Put the starting setups back as they first were?')
  await page.getByRole('button', { name: 'Put it back' }).click()
  await expect.poll(async () => (await stored(app)).setups.slice(0, DEFAULT_SETUPS.length)).toEqual(DEFAULT_SETUPS)
  expect((await stored(app)).setups.at(-1)).toMatchObject({ name: 'Breaker retest', archived: true })
  await expect(page.getByTestId('setup-list-reset').getByRole('button', { name: 'Reset to the starting list' })).toBeDisabled()
})

// ---------------------------------------------------------------- times

// Rewritten for DAY.md 5.11: the clock moved from Times to You ("My clock") and changes through
// the journal's `switchClock`, so the sessions and killzones keep their New York hours on the new
// clock (before, a new zone left their hours as they were). The killzone's own hours are checked
// first, on the clock the entry was typed on.
test('times: a killzone’s new hours move the worked-out killzone; a new clock under You moves the windows to keep their New York hours, the clock typed times are read on and the Calendar’s today', async () => {
  const nine = blankEntry({ rawText: 'long es at 9 off the fvg', entryMin: 9 * 60, direction: 'long', instrument: 'ES', loggedAt: THURSDAY_MORNING - 3_600_000, day: '2026-11-26' })
  const { app, page, ids } = await withSample([nine], { now: THURSDAY_MORNING })
  await page.getByRole('tab', { name: 'Calendar' }).click()
  await expect(page.locator('.cal-cell.is-today')).toHaveAttribute('data-day', '2026-11-26')
  await page.getByTestId('trades-tab-log').click()

  // The 9:00 entry is in the NY AM killzone (8:30 to 11:00) until its hours move to 9:15.
  await openEntryById(page, ids.at(-1)!)
  await expect(entryPage(page).getByTestId('fact-row-worked')).toContainText('NY AM killzone')
  await page.keyboard.press('Escape')
  await openFromGear(page)
  await goTo(page, 'times')
  await expect(page.getByTestId('setup-times-clock')).toContainText('These hours are on your clock, New York time.')
  const killzone = page.locator('[data-testid="setup-window"][data-id="kz-ny-am"]')
  await killzone.getByTestId('setup-window-from').fill('915')
  await killzone.getByTestId('setup-window-from').press('Enter')
  await expect.poll(async () => (await stored(app)).windows.find((w) => w.id === 'kz-ny-am')).toMatchObject({ startMin: 555, endMin: 660 })
  await expect(killzone).toContainText('1 h 45 min')
  await closeSheet(page)
  await openEntryById(page, ids.at(-1)!)
  await expect(entryPage(page).getByTestId('fact-row-worked')).not.toContainText('NY AM killzone')
  await page.keyboard.press('Escape')

  // Reset puts the hours back.
  await openFromGear(page)
  await goTo(page, 'times')
  await page.getByRole('button', { name: 'Reset to the starting times' }).click()
  await page.getByRole('button', { name: 'Put it back' }).click()
  await expect.poll(async () => (await stored(app)).windows.find((w) => w.id === 'kz-ny-am')).toMatchObject({ startMin: 510, endMin: 660 })

  // "Change my clock" leads to You. Tokyo is 14 hours ahead of New York in November: every window moves by that.
  await page.getByRole('button', { name: 'Change my clock' }).click()
  await expect(section(page)).toHaveAttribute('data-section', 'you')
  await expect(page.getByTestId('setup-zone-help')).toContainText('It is 10:30 there now.')
  await page.getByTestId('setup-zone-button').click()
  await page.keyboard.type('tokyo')
  await page.keyboard.press('Enter')
  await expect.poll(async () => (await stored(app)).profile.timeZone).toBe('Asia/Tokyo')
  expect((await stored(app)).profile.clockChecked).toBe(true)
  await expect(page.getByTestId('setup-zone-button')).toContainText('Tokyo')
  await expect(page.getByTestId('setup-zone-help')).toContainText('It is 0:30 there now.')
  await expect(page.getByTestId('setup-saved')).toHaveAttribute('data-status', 'saved')
  // 8:30 to 11:00 in New York is 22:30 to 1:00 in Tokyo.
  expect((await stored(app)).windows.find((w) => w.id === 'kz-ny-am')).toMatchObject({ startMin: 22 * 60 + 30, endMin: 60 })
  await goTo(page, 'times')
  await expect(page.getByTestId('setup-times-clock')).toContainText('These hours are on your clock, Tokyo time.')
  await expect(killzone.getByTestId('setup-window-from')).toHaveValue('22:30')
  await expect(killzone).toContainText('2 h 30 min, past midnight')
  // The starting times are New York's hours as Tokyo's clock reads them: there is nothing to reset.
  await expect(page.getByRole('button', { name: 'Reset to the starting times' })).toBeDisabled()
  await closeSheet(page)
  // 00:30 on Friday in Tokyo: Friday is today now.
  await page.getByRole('tab', { name: 'Calendar' }).click()
  await expect(page.locator('.cal-cell.is-today')).toHaveAttribute('data-day', '2026-11-27')

  // A paragraph with no time, in the quick box: its day is Tokyo's, and no time is filled in for him.
  // That Friday's file (the sample's) holds an NQ short already, so the line says to link it.
  await page.getByTestId('trades-tab-log').click()
  await quickBox(app, page)
  await page.keyboard.insertText('short nq off the 1m fvg')
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('trade-capture').getByTestId('box-status')).toHaveText(SAID_LINK)
  await expect.poll(async () => (await storedLog(app)).find((entry) => entry.data.rawText === 'short nq off the 1m fvg')?.data.day).toBe('2026-11-27')
  expect((await storedLog(app)).find((entry) => entry.data.rawText === 'short nq off the 1m fvg')!.data.entryMin).toBeNull()
})

// ---------------------------------------------------------------- you

test('his name shows in its places and nowhere else; the breakeven band changes a result’s mark', async () => {
  // An R and no outcome typed: the band decides what it is. His file brought it, so it has a result to mark.
  const small = fromFile(blankEntry({ rawText: 'tiny win, basically flat', r: 8, loggedAt: FRIDAY_MORNING - 60_000, day: '2026-11-27' }))
  const { app, page, ids } = await withSample([small])
  await openFromGear(page)
  await goTo(page, 'you')
  await retype(page.getByTestId('setup-name'), '  Sam ')
  await expect.poll(async () => (await stored(app)).profile.name).toBe('Sam')
  await expect(page.getByTestId('setup-name')).toHaveValue('Sam')
  await expect(page.getByTestId('setup-band-help')).toHaveText('A result from −0.10R to +0.10R counts as breakeven (BE), not a win (W) or a loss (L). The R itself is kept as it is.')
  await closeSheet(page)

  const nameCount = (): Promise<number> => trades(page).evaluate((root) => ((root as HTMLElement).innerText.match(/\bSam\b/g) ?? []).length)
  // Not on the Log with entries, not in the strip.
  expect(await nameCount()).toBe(0)
  await page.getByTestId('log-day-page').first().click()
  await expect(page.getByTestId('day-page')).toBeVisible()
  await expect(page.getByTestId('day-page').locator('.day-kicker')).toHaveText('Sam’s day')
  expect(await nameCount()).toBe(1)
  await page.keyboard.press('Escape')

  // The band: 0.08R is breakeven at ±0.10R, a win with no band.
  const mark = page.locator(`[data-testid="log-row"][data-id="${ids.at(-1)}"] .result-mark`).first()
  await expect(mark).toHaveClass(/is-breakeven/)
  await openFromGear(page)
  await goTo(page, 'you')
  await expect(page.getByTestId('setup-band')).toHaveAccessibleName('Breakeven band: ±0.10R')
  await page.getByTestId('setup-band').click()
  await page.keyboard.press('Home')
  await expect(page.getByRole('menuitemcheckbox', { name: 'None' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('setup-band')).toHaveAccessibleName('Breakeven band: None')
  await expect.poll(async () => (await stored(app)).profile.breakevenBandR100).toBe(0)
  await expect(page.getByTestId('setup-band-help')).toHaveText('Only a result of exactly 0R is breakeven. Anything above is a win (W), anything below a loss (L).')
  await closeSheet(page)
  await expect(mark).toHaveClass(/is-win/)
})

test('his name on the empty list', async () => {
  const { app, page } = await withSample([], { entries: false })
  await expect(page.getByTestId('log-empty')).toContainText('No trades yet. They come here from the day you log.')
  await openFromGear(page)
  await goTo(page, 'you')
  await retype(page.getByTestId('setup-name'), 'Sam')
  await expect.poll(async () => (await stored(app)).profile.name).toBe('Sam')
  await closeSheet(page)
  await expect(page.getByTestId('log-empty')).toContainText('No trades yet, Sam. They come here from the day you log.')
  // Emptied again, no name is used.
  await openFromGear(page)
  await goTo(page, 'you')
  await retype(page.getByTestId('setup-name'), '')
  await expect.poll(async () => (await stored(app)).profile.name).toBe('')
  await closeSheet(page)
  await expect(page.getByTestId('log-empty')).toContainText('No trades yet. They come here from the day you log.')
})

// ---------------------------------------------------------------- Find

test('Find’s Trades tab finds an entry by a word of its paragraph and by its setup and opens it; the notes’ Find is as it was', async () => {
  const { app, page } = await withSample()
  const entries = await storedLog(app)
  // A word only one paragraph has.
  const counts = new Map<string, number>()
  for (const entry of entries) for (const word of new Set(entry.data.rawText.toLowerCase().match(/[a-z]{7,}/g) ?? [])) counts.set(word, (counts.get(word) ?? 0) + 1)
  const word = [...counts].find(([, n]) => n === 1)![0]
  const target = entries.find((entry) => entry.data.rawText.toLowerCase().includes(word))!

  // Find opens on the notes as it always has; its Trades tab is one click away.
  await page.keyboard.press('Control+k')
  const palette = page.getByTestId('palette')
  await expect(palette.getByRole('tab', { name: 'Find', exact: true })).toHaveAttribute('aria-selected', 'true')
  await palette.getByTestId('find-tab-trades').click()
  await expect(palette.getByTestId('find-tab-trades')).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByTestId('find-trades-input')).toBeFocused()
  await expect(page.getByTestId('find-trade')).toHaveCount(8)
  await page.keyboard.type(word)
  await expect(page.getByTestId('find-trade')).toHaveCount(1)
  await expect(page.getByTestId('find-trade').locator('mark').first()).toBeVisible()
  await page.keyboard.press('Enter')
  await expect(palette).toHaveCount(0)
  await expect(entryPage(page).locator('.entry')).toHaveAttribute('data-entry', target.id)
  await page.keyboard.press('Escape')

  // By setup, from the Notes tab: the Trades tab is brought forward with the entry.
  await page.keyboard.press('Control+1')
  await expect(trades(page)).toBeHidden()
  await page.keyboard.press('Control+k')
  await expect(palette.getByRole('tab', { name: 'Find', exact: true })).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByRole('combobox', { name: 'Find notes' })).toBeFocused()
  await expect(page.getByRole('combobox', { name: 'Find notes' })).toHaveAttribute('placeholder', 'Find a word in your notes')
  // By keyboard: the Trades tab is out of the Tab order (Tab through the notes' tabs is as it was); → reaches it.
  await expect(palette.getByTestId('find-tab-trades')).toHaveAttribute('tabindex', '-1')
  await palette.getByRole('tab', { name: 'Pinned', exact: true }).focus()
  await page.keyboard.press('ArrowRight')
  await expect(palette.getByTestId('find-tab-trades')).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByTestId('find-trades-input')).toBeFocused()
  await page.keyboard.type('turtle soup')
  const turtles = entries.filter((entry) => entry.data.setup === 'turtle-soup').map((entry) => entry.id)
  await expect(page.getByTestId('find-trade')).toHaveCount(turtles.length)
  const first = await page.getByTestId('find-trade').first().getAttribute('data-id')
  expect(turtles).toContain(first)
  await page.getByTestId('find-trade').first().click()
  await expect(tabTrades(page)).toHaveAttribute('aria-selected', 'true')
  await expect(entryPage(page).locator('.entry')).toHaveAttribute('data-entry', first!)

  // Nothing found: one calm line.
  await page.keyboard.press('Control+k')
  await palette.getByTestId('find-tab-trades').click()
  await page.keyboard.type('zzzqqq')
  await expect(page.getByTestId('find-trades-results')).toContainText('No entry has all of those words.')
  // Back to Find: the notes' search, keyboard in it.
  await palette.getByRole('tab', { name: 'Find', exact: true }).click()
  await expect(page.getByRole('combobox', { name: 'Find notes' })).toBeFocused()
  await palette.getByRole('tab', { name: 'Pinned', exact: true }).click()
  await expect(palette).toHaveAttribute('aria-label', 'Pinned notes')
})

// ---------------------------------------------------------------- what the import takes from him (DAY.md 5.11)

test('you: "Use this computer’s clock" keeps the sessions at their New York hours with one Undo; fees per side, my usual stop and Track my rules are stored, and go when emptied', async () => {
  // This computer is in Chicago; the journal runs on New York time.
  const ctx = await launch({ size: SIZE, env: { TZ: 'America/Chicago' } })
  live.push(ctx)
  dirs.add(ctx.dataDir)
  const { app, page } = ctx
  await setNow(app, FRIDAY_MORNING)
  await seedJournal(app, sampleEntries(), sampleConfig())
  await openTrades(page)
  await openFromGear(page)
  await goTo(page, 'you')

  await expect(page.getByTestId('setup-zone-button')).toContainText('New York')
  await page.getByRole('button', { name: 'Use this computer’s clock (Chicago)' }).click()
  await expect.poll(async () => (await stored(app)).profile.timeZone).toBe('America/Chicago')
  await expect(page.getByTestId('setup-zone-button')).toContainText('Chicago')
  await expect(page.getByTestId('setup-zone-help')).toContainText('It is 9:30 there now.')
  // Offered only while the two clocks differ.
  await expect(page.getByTestId('setup-zone-computer')).toHaveCount(0)
  // NY AM, 8:30 to 11:00 in New York, is 7:30 to 10:00 on Chicago's clock.
  expect((await stored(app)).windows.find((w) => w.id === 'kz-ny-am')).toMatchObject({ startMin: 450, endMin: 600 })

  // Fees: typed in dollars, stored in cents per market; emptied, the market goes.
  await retype(page.getByTestId('setup-fee-MES'), '0.62')
  await retype(page.getByTestId('setup-fee-NQ'), '2.14')
  await expect.poll(async () => (await stored(app)).profile.feePerSide).toEqual({ MES: 62, NQ: 214 })
  await expect(page.getByTestId('setup-fees')).toContainText('The copier’s file has no fees. With this, your money is after fees, on the days already here too.')
  await retype(page.getByTestId('setup-fee-NQ'), '')
  await expect.poll(async () => (await stored(app)).profile.feePerSide).toEqual({ MES: 62 })
  // Words are not an amount: the box says so and nothing is stored.
  await retype(page.getByTestId('setup-fee-ES'), 'a lot')
  await expect(page.getByTestId('setup-fees').getByRole('status')).toContainText('An amount')
  expect((await stored(app)).profile.feePerSide).toEqual({ MES: 62 })
  await retype(page.getByTestId('setup-fee-ES'), '')

  // My usual stop, in points.
  await retype(page.getByTestId('setup-stop-sp'), '4')
  await retype(page.getByTestId('setup-stop-nq'), '15.5')
  await expect.poll(async () => (await stored(app)).profile.usualStop).toEqual({ sp: 400, nq: 1550 })
  await retype(page.getByTestId('setup-stop-nq'), '')
  await expect.poll(async () => (await stored(app)).profile.usualStop).toEqual({ sp: 400, nq: null })

  // Track my rules: off until he switches it on.
  const rules = page.getByRole('switch', { name: 'Track my rules' })
  await expect(rules).toHaveAttribute('aria-checked', 'false')
  await expect(page.getByTestId('setup-track-rules')).toContainText('Off: your rules and the plan are shown nowhere.')
  await rules.focus()
  await page.keyboard.press('Space')
  await expect(rules).toHaveAttribute('aria-checked', 'true')
  await expect.poll(async () => (await stored(app)).profile.trackRules).toBe(true)
  await page.keyboard.press('Space')
  await expect.poll(async () => (await stored(app)).profile.trackRules).toBe(false)
  await expect(page.getByTestId('setup-saved')).toHaveAttribute('data-status', 'saved')

  // One Undo takes the clock back, windows and all.
  await closeSheet(page)
  await trades(page).focus()
  await page.keyboard.press('Control+z')
  await expect.poll(async () => (await stored(app)).profile.timeZone).toBe('America/New_York')
  expect((await stored(app)).windows.find((w) => w.id === 'kz-ny-am')).toMatchObject({ startMin: 510, endMin: 660 })
  // The fees and the stop were not part of that step.
  expect((await stored(app)).profile.feePerSide).toEqual({ MES: 62 })
})

test('accounts: the names an account has in imported files are small chips, each removable', async () => {
  const ctx = await launch({ size: SIZE })
  live.push(ctx)
  dirs.add(ctx.dataDir)
  const { app, page } = ctx
  await setNow(app, FRIDAY_MORNING)
  const accounts = sampleConfig().accounts!.map((account, index) => (index === 0 ? { ...account, platformIds: ['APEX-000000-01', 'APEX-OLD-07'] } : index === 1 ? { ...account, platformIds: ['APEX-000000-02'] } : account))
  await seedJournal(app, [], { ...sampleConfig(), accounts })
  await openTrades(page)
  await openFromGear(page)

  const first = accountRow(page, 'Apex Eval 1')
  await expect(first.getByTestId('setup-account-platform')).toHaveText(['APEX-000000-01', 'APEX-OLD-07'])
  await expect(first.getByRole('group', { name: 'Names of Apex Eval 1 in imported files' })).toBeVisible()
  // An account no file has named shows nothing about files.
  await expect(accountRow(page, 'Apex PA').getByTestId('setup-account-platforms')).toHaveCount(0)

  // By keyboard: the chip's own button.
  await first.getByRole('button', { name: 'Remove APEX-OLD-07 from Apex Eval 1' }).focus()
  await page.keyboard.press('Enter')
  await expect(first.getByTestId('setup-account-platform')).toHaveText(['APEX-000000-01'])
  await expect.poll(async () => (await stored(app)).accounts[0]!.platformIds).toEqual(['APEX-000000-01'])
  await first.getByRole('button', { name: 'Remove APEX-000000-01 from Apex Eval 1' }).click()
  await expect(first.getByTestId('setup-account-platforms')).toHaveCount(0)
  await expect.poll(async () => 'platformIds' in (await stored(app)).accounts[0]!).toBe(false)
  expect((await stored(app)).accounts[1]!.platformIds).toEqual(['APEX-000000-02'])
  for (const width of [680, 420]) {
    await setWindowSize(app, page, width, 800)
    expect(await noSidewaysScroll(page), `accounts at ${width}`).toEqual([])
  }
})

// ---------------------------------------------------------------- widths, themes, keyboard

test('960, 680 and 420 px with no sideways scroll on any section, the three themes, and the keyboard alone', async () => {
  const { app, page } = await withSample()
  await openFromGear(page)
  const sections = ['accounts', 'groups', 'rules', 'lists', 'times', 'you'] as const
  for (const width of [960, 680, 420]) {
    await setWindowSize(app, page, width, 800)
    for (const name of sections) {
      await goTo(page, name)
      expect(await noSidewaysScroll(page), `${name} at ${width}`).toEqual([])
    }
    // The section list is on the left from 720 px, a row of tabs above it below that.
    const nav = await page.getByTestId('setup-tabs').evaluate((el) => getComputedStyle(el).flexDirection)
    expect(nav, `nav at ${width}`).toBe(width >= 720 ? 'column' : 'row')
  }
  // A long account name cannot push anything sideways.
  await goTo(page, 'accounts')
  await retype(page.getByTestId('setup-account-name').first(), 'A very long account name that goes on and on past the edge of any box')
  await page.getByTestId('setup-add-several-open').click()
  expect(await noSidewaysScroll(page)).toEqual([])
  await page.getByRole('button', { name: 'Cancel' }).click()
  await setWindowSize(app, page, 960, 800)
  await closeSheet(page)

  for (const theme of ['Paper', 'Midnight', 'Charcoal'] as const) {
    await page.keyboard.press('Control+,')
    await page.getByRole('radiogroup', { name: 'Theme' }).getByRole('radio', { name: theme }).click()
    await page.keyboard.press('Escape')
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme.toLowerCase())
    await openFromGear(page)
    const look = await sheet(page).evaluate((el) => ({ sheet: getComputedStyle(el).backgroundColor, ink: getComputedStyle(el.querySelector('.setup-head h2')!).color }))
    expect(look.sheet, theme).not.toBe('rgba(0, 0, 0, 0)')
    expect(look.ink, theme).not.toBe(look.sheet)
    expect(await noSidewaysScroll(page)).toEqual([])
    await closeSheet(page)
  }

  // Keyboard only: the gear menu, the section list, a colour, a name.
  await page.getByTestId('gear').focus()
  await page.keyboard.press('Enter')
  await page.getByRole('menuitem', { name: 'Journal setup' }).focus()
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('setup-tab-accounts')).toBeFocused()
  await page.keyboard.press('ArrowDown')
  await expect(page.getByTestId('setup-tab-groups')).toBeFocused()
  await expect(section(page)).toHaveAttribute('data-section', 'groups')
  await page.keyboard.press('ArrowUp')
  await expect(section(page)).toHaveAttribute('data-section', 'accounts')
  // Tab leaves the tablist for the first account's colour; Enter opens the six, → and Enter choose.
  await page.keyboard.press('Tab')
  await expect(page.getByTestId('setup-account-color').first()).toBeFocused()
  await page.keyboard.press('Enter')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('Enter')
  await expect.poll(async () => (await stored(app)).accounts[0]!.color).toBe('violet')
  await expect(page.getByTestId('setup-account-color').first()).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(page.getByTestId('setup-account-name').first()).toBeFocused()
  await page.keyboard.press('Control+a')
  await page.keyboard.type('Apex E1')
  // Ctrl+Z inside a box is the box's own undo, never the journal's.
  await page.keyboard.press('Control+z')
  await expect(page.getByTestId('setup-account-name').first()).not.toHaveValue('Apex E1')
  await page.keyboard.press('Control+a')
  await page.keyboard.type('Apex E1')
  await page.keyboard.press('Enter')
  await expect.poll(async () => (await stored(app)).accounts[0]!.name).toBe('Apex E1')
  await page.keyboard.press('Escape')
  await expect(sheet(page)).toHaveCount(0)
  expect(await logRows(page).count()).toBeGreaterThan(0)
})
