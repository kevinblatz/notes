/**
 * The import as the window runs it (src/renderer/src/trades/import/flow.ts): files to a review,
 * a review to what is stored, on the made-up Tradesyncer files under tests/fixtures/tradesyncer.
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { defaultJournalConfig } from '@shared/trades/defaults'
import { newAccountsFor, planImport } from '@shared/trades/import'
import { sanitizeEntryData, sanitizeJournalConfig } from '@shared/trades/sanitize'
import { calendarsOf, entriesIn, seenIn } from '@shared/trades/book'
import type { Account, AccountKind, Book, Entry, EntryData, JournalConfig } from '@shared/trades/types'
import { market, text } from './made-files'
import { applyImport, COPY_GROUP_NAME, failureText, idBook, readFiles, reviewOf, startingChoices, stepsOf, withDismissed, type Choices, type Doors, type GivenFile, type Review } from '../../../src/renderer/src/trades/import/flow'

const ZONE = 'America/Chicago'
const NOW = Date.UTC(2026, 10, 20, 22, 0, 0)
const TODAY = '2026-11-20'

const given = (file: string, name = file): GivenFile => ({ name, text: readFileSync(resolve(__dirname, '../../fixtures/tradesyncer', file), 'utf8') })

function ids(prefix: string): () => string {
  let n = 0
  return () => `${prefix}-${String(++n).padStart(6, '0')}`
}

const asEntry = (id: string, data: EntryData): Entry => ({ id, revision: 1, createdAt: NOW, updatedAt: NOW, deletedAt: null, data })
const account = (id: string, name: string, patch: Partial<Account> = {}): Account => ({ id, name, firm: '', kind: 'evaluation', sizeCents: null, color: 'blue', archived: false, ...patch })

function harness(config: JournalConfig = defaultJournalConfig(ZONE, NOW), entries: Entry[] = []) {
  const newId = ids('id')
  const book = idBook(ids('kept'))
  const review = (files: GivenFile[], choices: Partial<Choices> = {}, journal: { config: JournalConfig; entries: Entry[] } = { config, entries }): Review =>
    reviewOf(readFiles(files, journal.config.profile.timeZone).files, journal, { ...startingChoices(), ...choices }, { now: NOW, newId, ids: book, today: TODAY })
  return { review, config, entries }
}

/** A journal that takes what the doors are given, as the window's store would (entries through the sanitiser). */
function journal(start: JournalConfig) {
  const state = { config: start, entries: [] as Entry[], calls: [] as string[], toasts: [] as string[], opened: [] as string[], openedIn: [] as string[], failConfig: false, failBatch: false }
  const entryId = ids('entry')
  const doors: Doors = {
    saveConfig: async (recipe) => {
      state.calls.push('config')
      if (state.failConfig) return false
      state.config = sanitizeJournalConfig(recipe(state.config))
      return true
    },
    applyBatch: async (batch, label) => {
      state.calls.push(`batch:${label}`)
      if (state.failBatch) return { ok: false, made: [] }
      const made = (batch.create ?? []).map((data) => asEntry(entryId(), sanitizeEntryData(data, NOW)))
      state.entries = [...state.entries.map((entry) => {
        const change = (batch.update ?? []).find((item) => item.id === entry.id)
        return change ? { ...entry, data: sanitizeEntryData(change.recipe(entry.data), NOW) } : entry
      }), ...made]
      return { ok: true, made: made.map((entry) => entry.id) }
    },
    undoBatchStep: async () => true,
    toast: (message) => {
      state.calls.push('toast')
      state.toasts.push(message)
    },
    openDay: (day, book) => {
      state.calls.push('open')
      state.opened.push(day)
      state.openedIn.push(book)
    }
  }
  return { state, doors }
}

describe('reading the files he gave', () => {
  it('reads an export, and says in plain words what a file is when it is not one', () => {
    const read = readFiles([given('day-four-accounts.csv'), given('not-a-csv.csv'), given('missing-columns.csv'), { name: 'empty.csv', text: '' }], ZONE)
    expect(read.files).toHaveLength(1)
    expect(read.problems.map((problem) => problem.name)).toEqual(['not-a-csv.csv', 'missing-columns.csv', 'empty.csv'])
    expect(read.problems[0]!.message).toBe('This is not an export I know. Its first line is: “<!doctype html>”.')
    expect(read.problems[1]!.message).toBe('This looks like Tradesyncer’s orders history without the columns accountName and fillPrice. Export it again with every column.')
    expect(read.problems[2]!.message).toBe('This file is empty.')
  })

  it('reads the same file once when it is given twice, and cuts a long first line', () => {
    expect(readFiles([given('leader-alone.csv'), given('leader-alone.csv')], ZONE).files).toHaveLength(1)
    const text = failureText({ error: 'not-csv', header: 'x'.repeat(400) })
    expect(text.length).toBeLessThan(180)
    expect(text.endsWith('…”.')).toBe(true)
    expect(failureText({ error: 'too-large', header: '' })).toBe('This file is too large to be an export of orders.')
  })
})

describe('the review of a four-account day', () => {
  it('adds the four accounts under short names in the order of their platform names, and its lines and totals are the engine’s', () => {
    const { review, config } = harness()
    const files = readFiles([given('day-four-accounts.csv')], ZONE).files
    const got = review([given('day-four-accounts.csv')])
    expect(got.source).toBe('Tradesyncer orders · 4 accounts · Wed Nov 18')
    expect(got.newAccounts.map((item) => [item.name, item.platform, item.trades])).toEqual([
      ['Eval 1', 'APEX-000000-01', 8],
      ['Eval 2', 'APEX-000000-02', 8],
      ['Eval 3', 'APEX-000000-03', 8],
      ['Eval 4', 'APEX-000000-04', 8]
    ])
    expect(got.alsoOn).toBeNull()

    // The same plan the engine makes with these accounts.
    const first = planImport(files, { entries: [], config }, { now: NOW, newId: ids('x') })
    const accounts = newAccountsFor(first.accounts.map((item) => item.name).sort(), config, { newId: ids('a') })
    const plan = planImport(files, { entries: [], config }, { now: NOW, newId: ids('y'), accounts })
    const lines = got.days.flatMap((day) => day.lines)
    expect(got.days.map((day) => [day.day, day.label])).toEqual([['2026-11-18', 'Wed Nov 18']])
    expect(lines.map((line) => [line.minutes, line.market, line.direction, line.qty, line.entry, line.exit, line.note])).toEqual(
      plan.entries.map((item) => [item.line.minutes, item.line.market, item.line.direction, item.line.qty, item.line.entry, item.line.exit, 'New'])
    )
    expect(lines.map((line) => line.cents)).toEqual(plan.entries.map((item) => item.line.grossCents))
    expect(got.totals.map((total) => [total.name, total.platform, total.trades, total.cents])).toEqual([
      ['Eval 1', 'APEX-000000-01', 8, 25625],
      ['Eval 2', 'APEX-000000-02', 8, 25375],
      ['Eval 3', 'APEX-000000-03', 8, 25375],
      ['Eval 4', 'APEX-000000-04', 8, 25375]
    ])
    expect(got.sum).toBe(101750)
    expect(got.fees).toBe('before')
    expect(got.tally).toEqual({ trades: 8, wins: 4, losses: 3, flats: 1 })
    expect(got.count).toBe(8)
    expect(got.warnings).toEqual([])
    // Every leg is on its account from the start.
    for (const line of lines) expect(line.planned.data.legs.map((leg) => leg.accountId).sort()).toEqual(got.newAccounts.map((item) => item.id).sort())
  })

  it('keeps each new account’s id from one review to the next, takes his names, and renames the others with their kind and the firm', () => {
    const { review } = harness()
    const a = review([given('day-four-accounts.csv')])
    const b = review([given('day-four-accounts.csv')], { names: { 'apex-000000-02': '  the  big one ' }, kinds: Object.fromEntries(['01', '02', '03', '04'].map((n) => [`apex-000000-${n}`, 'funded'] as const)), firm: 'Apex' })
    expect(b.newAccounts.map((item) => item.id)).toEqual(a.newAccounts.map((item) => item.id))
    expect(b.newAccounts.map((item) => item.name)).toEqual(['Apex Funded 1', 'the big one', 'Apex Funded 3', 'Apex Funded 4'])
    expect(b.newAccounts[1]!.prefilled).toBe('Apex Funded 2')
    expect(b.config.accounts.map((item) => [item.name, item.kind, item.firm, item.platformIds])).toEqual([
      ['Apex Funded 1', 'funded', 'Apex', ['APEX-000000-01']],
      ['the big one', 'funded', 'Apex', ['APEX-000000-02']],
      ['Apex Funded 3', 'funded', 'Apex', ['APEX-000000-03']],
      ['Apex Funded 4', 'funded', 'Apex', ['APEX-000000-04']]
    ])
  })

  it('skips names he already uses, and a trade he left out is not written', () => {
    const base = defaultJournalConfig(ZONE, NOW)
    const { review } = harness({ ...base, accounts: [account('acct-00000001', 'Eval 1')] })
    const got = review([given('day-four-accounts.csv')])
    expect(got.newAccounts.map((item) => item.name)).toEqual(['Eval 2', 'Eval 3', 'Eval 4', 'Eval 5'])
    const key = got.days[0]!.lines[2]!.key
    const less = review([given('day-four-accounts.csv')], { leftOut: new Set([key]) })
    expect(less.count).toBe(7)
    expect(less.days[0]!.lines[2]!.included).toBe(false)
    expect(stepsOf(less).create).toHaveLength(7)
    // The large figure is what Import would store: without the one he left out.
    expect(less.sum).toBe(got.sum! - got.days[0]!.lines[2]!.cents!)
    expect(less.tally.trades).toBe(7)
  })

  it('with a fee per side the money is after fees', () => {
    const base = defaultJournalConfig(ZONE, NOW)
    const { review } = harness({ ...base, profile: { ...base.profile, feePerSide: { MES: 62 } } })
    const got = review([given('day-four-accounts.csv')])
    // The leader: 5+5+5+5+5+6+5+7 = 43 contracts, two sides each, 62 cents a side.
    expect(got.totals[0]!.cents).toBe(25625 - 43 * 2 * 62)
    expect(got.fees).toBe('after')
    expect(got.sum).toBe(101750 - 4 * 43 * 2 * 62)
    expect(got.days[0]!.lines[0]!.cents).toBe(4 * (25000 - 5 * 2 * 62))
  })
})

describe('importing', () => {
  it('stores the accounts first, then one batch, says so with Undo and opens the day; the same file again makes no step', async () => {
    const { review, config } = harness()
    const { state, doors } = journal(config)
    const steps = stepsOf(review([given('day-four-accounts.csv')]), [], TODAY)
    expect(steps.label).toBe('Import 8 trades for Wed Nov 18')
    expect(await applyImport(steps, doors)).toBe('done')
    expect(state.calls).toEqual(['config', 'batch:Import 8 trades for Wed Nov 18', 'toast', 'open'])
    expect(state.toasts).toEqual(['8 trades imported for Wed Nov 18'])
    expect(state.opened).toEqual(['2026-11-18'])
    expect(state.config.accounts.map((item) => [item.name, item.platformIds])).toEqual([
      ['Eval 1', ['APEX-000000-01']],
      ['Eval 2', ['APEX-000000-02']],
      ['Eval 3', ['APEX-000000-03']],
      ['Eval 4', ['APEX-000000-04']]
    ])
    expect(state.entries).toHaveLength(8)
    for (const entry of state.entries) {
      // The leader's leg first, then the copies as the file has them: one leg per account, each from the file.
      expect(entry.data.legs[0]!.accountId).toBe(state.config.accounts[0]!.id)
      expect(entry.data.legs.map((leg) => leg.accountId).sort()).toEqual(state.config.accounts.map((item) => item.id).sort())
      expect(entry.data.legs.every((leg) => leg.netFrom === 'file')).toBe(true)
      expect(entry.data.imported?.source).toBe('tradesyncer')
    }

    const again = review([given('day-four-accounts.csv')], {}, { config: state.config, entries: state.entries })
    expect(again.newAccounts).toEqual([])
    expect(again.days[0]!.lines.map((line) => line.note)).toEqual(Array(8).fill('Already here'))
    expect(again.count).toBe(0)
    state.calls.length = 0
    expect(await applyImport(stepsOf(again, [], TODAY), doors)).toBe('nothing')
    expect(state.calls).toEqual([])
  })

  it('files of two days are one import: both days are named, and the day with the most trades opens', async () => {
    const { review, config } = harness()
    const got = review([given('day-four-accounts.csv'), given('page-2-of-2.csv')])
    expect(got.days.map((day) => [day.label, day.lines.length])).toEqual([['Wed Nov 18', 8], ['Thu Nov 19', 2]])
    expect(got.source).toBe('Tradesyncer orders · 4 accounts · Wed Nov 18 to Thu Nov 19')
    const steps = stepsOf(got, [], TODAY)
    expect(steps.toast).toBe('10 trades imported for Wed Nov 18 and Thu Nov 19')
    expect(steps.day).toBe('2026-11-18')
    const { state, doors } = journal(config)
    expect(await applyImport(steps, doors)).toBe('done')
    expect(state.opened).toEqual(['2026-11-18'])
    // One trade alone is said in the singular.
    const one = review([given('unknown-status.csv')])
    expect(stepsOf(one, [], TODAY).toast).toBe('1 trade imported for Fri Nov 20')
  })

  it('imports nothing when the accounts cannot be stored, and says "partly" when a trade cannot', async () => {
    const { review, config } = harness()
    const steps = stepsOf(review([given('day-four-accounts.csv')]), [], TODAY)
    const a = journal(config)
    a.state.failConfig = true
    expect(await applyImport(steps, a.doors)).toBe('config')
    expect(a.state.calls).toEqual(['config'])
    const b = journal(config)
    b.state.failBatch = true
    expect(await applyImport(steps, b.doors)).toBe('partly')
    expect(b.state.toasts).toEqual([])
    expect(b.state.opened).toEqual([])
  })

  it('Eval | Funded: importing onto one calendar leaves the other one’s typed trades of that day exactly as they are', () => {
    // Made up: typed that day, on no account, and at a price and side no trade of the file has.
    const typed = (id: string, patch: Partial<EntryData> = {}): Entry =>
      asEntry(id, sanitizeEntryData({ kind: 'trade', day: TODAY, loggedAt: NOW, instrument: 'NQ', direction: 'short', entryMin: 14 * 60 + 30, entryPrice: 2_500_000, exitPrice: 2_499_000, rawText: 'one more by hand', legs: [], ...patch }, NOW))
    const day = given('day-four-accounts.csv')
    const config = defaultJournalConfig(ZONE, NOW)
    const fileDay = harness(config).review([day]).days[0]!.day
    const entries = [typed('typed-eval-1', { day: fileDay }), typed('typed-funded-1', { day: fileDay, book: 'funded' })]
    for (const book of ['eval', 'funded'] as const) {
      const review = reviewOf(readFiles([day], ZONE).files, { config, entries }, startingChoices(), { now: NOW, newId: ids('id'), ids: idBook(ids('kept')), today: TODAY, book })
      expect(review.plan.counts.new, book).toBe(8)
      const update = stepsOf(review, [], TODAY).update
      expect(update.map((item) => item.id), book).toEqual([`typed-${book}-1`])
      expect(update[0]!.data.legs.length, book).toBeGreaterThan(0)
    }
  })

  describe('Eval | Funded: each account’s trades in the calendar of its kind', () => {
    const ONE = 'APEX-000000-01'
    const TWO = 'APEX-000000-02'
    const THREE = 'APEX-000000-03'
    const FOUR = 'APEX-000000-04'
    /** The day with the fourth account called what a funded one is by its platform. */
    const PA = `PA-${FOUR}`
    const firstFunded = (): GivenFile => {
      const whole = given('day-four-accounts.csv')
      return { ...whole, text: whole.text.replaceAll(FOUR, PA) }
    }
    /** The rows of these accounts only, as a copier's file of a part of his accounts. */
    const part = (accounts: string[], name: string, of = given('day-four-accounts.csv')): GivenFile => {
      const rows = of.text.split('\r\n')
      return { name, text: [rows[0]!, ...rows.slice(1).filter((line) => accounts.some((each) => line.endsWith(`,${each}`)))].join('\r\n') }
    }
    const EVALS = [ONE, TWO, THREE].map((platform, index) => account(`acct-0000000${index + 1}`, `Eval ${index + 1}`, { platformIds: [platform] }))
    /** The sheet with a calendar showing, against a journal that keeps what it is given. */
    function sheet(accounts: Account[] = []) {
      const newId = ids('id')
      const book = idBook(ids('kept'))
      const { state, doors } = journal({ ...defaultJournalConfig(ZONE, NOW), accounts })
      const look = (file: GivenFile, showing: Book, choices: Partial<Choices> = {}): Review =>
        reviewOf(readFiles([file], ZONE).files, { config: state.config, entries: state.entries }, { ...startingChoices(), ...choices }, { now: NOW, newId, ids: book, today: TODAY, book: showing })
      const run = async (review: Review): Promise<void> => expect(await applyImport(stepsOf(review, [], TODAY), doors)).toBe('done')
      /** What a calendar holds: its trades, its own accounts' money, and which accounts those are. */
      const made = (showing: Book): { trades: number; cents: number; accounts: string[] } => {
        const own = entriesIn(state.entries, showing)
        const named = (id: string | null): string => state.config.accounts.find((each) => each.id === id)?.platformIds?.[0] ?? ''
        const legs = own.flatMap((entry) => entry.data.legs)
        return { trades: own.length, cents: legs.reduce((sum, leg) => sum + (leg.netCents ?? 0), 0), accounts: [...new Set(legs.map((leg) => named(leg.accountId)))].sort() }
      }
      return { state, look, run, made }
    }
    /** What the sheet says of each calendar it speaks of. */
    const says = (review: Review): Array<[Book, number | null, number, number]> => [review, ...(review.also ? [review.also] : [])].map((made) => [made.of, made.sum, made.tally.trades, made.accounts])

    it('his first funded day, one file with three evaluations and the new account: each calendar gets its own, whichever is showing', async () => {
      for (const showing of ['eval', 'funded'] as const) {
        const { state, look, run, made } = sheet(EVALS)
        const review = look(firstFunded(), showing)
        // The platform's own name says it: PA.
        expect(review.newAccounts.map((each) => [each.platform, each.kind, each.name]), showing).toEqual([[PA, 'funded', 'Funded 1']])
        expect(review.goes, showing).toEqual([{ book: 'eval', trades: 8 }, { book: 'funded', trades: 8 }])
        // The money of the two is said apart, the calendar showing first.
        const figures: Array<[Book, number, number, number]> = [['eval', 76375, 8, 3], ['funded', 25375, 8, 1]]
        expect(says(review), showing).toEqual(showing === 'eval' ? figures : [...figures].reverse())
        expect([review.count, review.elsewhere], showing).toEqual([8, 0])
        expect(review.days[0]!.lines.map((line) => line.note), showing).toEqual(Array(8).fill('New'))
        // A line's money is of the calendar showing: the first trade made five contracts’ 50 points on each account.
        expect(review.days[0]!.lines[0]!.cents, showing).toBe(showing === 'eval' ? 75000 : 25000)
        expect(stepsOf(review, [], TODAY).book, showing).toBe(showing)
        await run(review)
        expect(state.entries, showing).toHaveLength(8)
        expect([made('eval'), made('funded')], showing).toEqual([{ trades: 8, cents: 76375, accounts: [ONE, TWO, THREE] }, { trades: 8, cents: 25375, accounts: [PA] }])
        expect(state.openedIn, showing).toEqual([showing])
        // The next drop of it: everything is here, in both, and nothing is written.
        const again = look(firstFunded(), showing)
        expect([again.count, again.elsewhere, again.goes, says(again)], showing).toEqual([0, 0, null, says(review)])
      }
    })

    it('a new account whose name does not say what it is starts as the calendar showing, and his choice on its line counts', async () => {
      const { look, run, made } = sheet(EVALS)
      const whole = given('day-four-accounts.csv')
      const asEval = look(whole, 'eval')
      expect(asEval.newAccounts.map((each) => [each.kind, each.name])).toEqual([['evaluation', 'Eval 4']])
      // Simply to the calendar showing: nothing to say.
      expect([asEval.goes, asEval.also]).toEqual([null, null])
      const asFunded = look(whole, 'eval', { kinds: { [FOUR.toLowerCase()]: 'funded' } })
      expect(asFunded.newAccounts.map((each) => [each.kind, each.name])).toEqual([['funded', 'Funded 1']])
      expect(asFunded.goes).toEqual([{ book: 'eval', trades: 8 }, { book: 'funded', trades: 8 }])
      await run(asFunded)
      expect([made('eval').cents, made('funded').cents]).toEqual([76375, 25375])
    })

    it('every account new: one kind and one name for each, numbered by kind', () => {
      const { look } = sheet()
      expect(look(firstFunded(), 'eval').newAccounts.map((each) => each.name)).toEqual(['Eval 1', 'Eval 2', 'Eval 3', 'Funded 1'])
      const got = look(given('day-four-accounts.csv'), 'funded')
      expect(got.newAccounts.map((each) => each.name)).toEqual(['Funded 1', 'Funded 2', 'Funded 3', 'Funded 4'])
      expect(got.config.accounts.every((each) => each.kind === 'funded')).toBe(true)
      const kinds: Record<string, AccountKind> = { [TWO.toLowerCase()]: 'evaluation', [THREE.toLowerCase()]: 'personal' }
      expect(look(given('day-four-accounts.csv'), 'funded', { kinds }).newAccounts.map((each) => each.name)).toEqual(['Funded 1', 'Eval 1', 'Personal 1', 'Funded 2'])
    })

    it('a file of the funded account alone, with Eval showing: its trades and the page that opens are Funded’s', async () => {
      const { state, look, run, made } = sheet(EVALS)
      const review = look(part([PA], 'funded.csv', firstFunded()), 'eval')
      expect(review.goes).toEqual([{ book: 'funded', trades: 8 }])
      expect(says(review)).toEqual([['funded', 25375, 8, 1]])
      expect(review.days[0]!.lines.map((line) => line.note)).toEqual(Array(8).fill('New, in Funded'))
      await run(review)
      expect(state.openedIn).toEqual(['funded'])
      // As a Funded trade always was stored: on the trade itself.
      expect(state.entries.every((entry) => entry.data.book === 'funded' && entry.data.legs.every((leg) => !('book' in leg)))).toBe(true)
      expect([made('eval').trades, made('funded')]).toEqual([0, { trades: 8, cents: 25375, accounts: [PA] }])
    })

    it('two files of the same copied trades, one after the other: one trade each, and each calendar has its own money', async () => {
      const { state, look, run, made } = sheet(EVALS)
      await run(look(part([ONE, TWO], 'evals.csv'), 'eval'))
      const second = look(part([THREE, PA], 'more.csv', firstFunded()), 'eval')
      expect(second.plan.counts).toMatchObject({ new: 0, joins: 8 })
      expect(second.goes).toEqual([{ book: 'eval', trades: 8 }, { book: 'funded', trades: 8 }])
      await run(second)
      expect(state.entries).toHaveLength(8)
      expect([made('eval'), made('funded')]).toEqual([{ trades: 8, cents: 76375, accounts: [ONE, TWO, THREE] }, { trades: 8, cents: 25375, accounts: [PA] }])
      // The funded one joining alone goes to Funded and nowhere else.
      const alone = sheet(EVALS)
      await alone.run(alone.look(part([ONE], 'evals.csv'), 'eval'))
      expect(alone.look(part([PA], 'funded.csv', firstFunded()), 'eval').goes).toEqual([{ book: 'funded', trades: 8 }])
      expect(alone.look(part([PA], 'funded.csv', firstFunded()), 'funded').goes).toBeNull()
    })

    it('one file with every account: the ones unticked are left out whole, and the same file brings them later', async () => {
      const { state, look, run, made } = sheet()
      const whole = firstFunded()
      const all = look(whole, 'eval')
      expect(all.totals.map((total) => total.ticked)).toEqual([true, true, true, true])
      const evals = look(whole, 'eval', { skipped: new Set(['apex-000000-03', PA.toLowerCase()]) })
      // Their rows stay, with the file's figures, to be ticked again; nothing else of theirs does.
      expect(evals.totals.map((total) => [total.platform, total.ticked, total.cents])).toEqual([[ONE, true, 25625], [TWO, true, 25375], [THREE, false, 25375], [PA, false, 25375]])
      expect(evals.newAccounts.map((each) => [each.platform, each.name])).toEqual([[ONE, 'Eval 1'], [TWO, 'Eval 2']])
      expect(evals.sum).toBe(51000)
      expect(evals.also).toBeNull()
      expect(evals.tally).toEqual({ trades: 8, wins: 4, losses: 3, flats: 1 })
      expect(evals.days[0]!.lines[0]!.cents).toBe(50000)
      await run(evals)
      expect(state.config.accounts.map((each) => each.platformIds)).toEqual([[ONE], [TWO]])
      // Then the same file with every account ticked: the two others join the trades that are here.
      const rest = look(whole, 'eval')
      expect(rest.plan.counts).toEqual({ new: 0, fills: 0, joins: 8, refresh: 0, same: 0 })
      expect(rest.newAccounts.map((each) => each.name)).toEqual(['Eval 3', 'Funded 1'])
      await run(rest)
      expect([made('eval'), made('funded')]).toEqual([{ trades: 8, cents: 76375, accounts: [ONE, TWO, THREE] }, { trades: 8, cents: 25375, accounts: [PA] }])
      // With no account ticked there is nothing to import, and nothing is said of the file's trades being here.
      const none = look(whole, 'eval', { skipped: new Set([ONE, TWO, THREE, PA].map((name) => name.toLowerCase())) })
      expect([none.count, none.sum, none.tally.trades, none.newAccounts, none.skipped, none.goes]).toEqual([0, null, 0, [], 4, null])
    })

    it('a trade he left out stays out when he unticks an account after it', () => {
      const { look } = sheet()
      const whole = given('day-four-accounts.csv')
      const line = look(whole, 'eval').days[0]!.lines[2]!
      const less = look(whole, 'eval', { leftOut: new Set(line.keys), skipped: new Set([ONE.toLowerCase()]) })
      expect(less.days[0]!.lines.map((each) => each.included)).toEqual([true, true, false, true, true, true, true, true])
    })

    it('the funded account trades another size: each calendar has its own, on the sheet and after', async () => {
      const rows = [
        market('long', 3, '09:30:00', 6900),
        market('short', 3, '09:40:00', 6904),
        market('long', 1, '09:30:01', 6900.25, { account: TWO }),
        market('short', 1, '09:40:01', 6904, { account: TWO })
      ]
      const { state, look, run } = sheet([EVALS[0]!, account('acct-00000009', 'Funded 1', { kind: 'funded', platformIds: [TWO] })])
      const two = { name: 'two.csv', text: text(rows) }
      const line = (showing: Book) => look(two, showing).days[0]!.lines[0]!
      expect((['eval', 'funded'] as const).map((showing) => [line(showing).qty, line(showing).cents])).toEqual([[3, 6000], [1, 1875]])
      await run(look(two, 'eval'))
      expect((['eval', 'funded'] as const).map((showing) => seenIn(state.entries[0]!.data, showing).contracts)).toEqual([3, 1])
      expect(look(two, 'funded').count).toBe(0)
    })

    it('the day opens in the calendar the trades are in: the one showing when any of them is there, else the other', async () => {
      const PLUS = [...EVALS, account('acct-00000004', 'Funded 1', { kind: 'funded', platformIds: [FOUR] })]
      const { state, look, run } = sheet(PLUS)
      const alone = part([FOUR], 'funded.csv')
      const day = look(alone, 'eval').days[0]!.day
      const said = (id: string, patch: Partial<EntryData>): Entry => asEntry(id, sanitizeEntryData({ kind: 'trade', day, loggedAt: NOW, instrument: 'MES', book: 'funded', rawText: 'told Q', ...patch }, NOW))
      // Every one of the funded account's trades is one he typed in Funded; Eval is showing.
      const times = look(alone, 'eval').days[0]!.lines.map((line) => ({ entryMin: line.minutes, direction: line.direction }))
      state.entries = times.map((at, index) => said(`said-${index}`, at))
      const filled = look(alone, 'eval')
      expect(filled.plan.counts).toMatchObject({ fills: 8, new: 0 })
      expect(filled.goes).toEqual([{ book: 'funded', trades: 8 }])
      expect(filled.days[0]!.lines.every((line) => line.book === 'funded' && line.note.endsWith(', in Funded'))).toBe(true)
      expect(stepsOf(filled, [], TODAY)).toMatchObject({ day, book: 'funded' })
      await run(filled)
      expect([state.opened, state.openedIn]).toEqual([[day], ['funded']])
      // The whole file: the evaluations join them, and are in the calendar showing.
      const whole = look(given('day-four-accounts.csv'), 'eval')
      expect(whole.goes).toBeNull()
      expect(stepsOf(whole, [], TODAY).book).toBe('eval')
      // Dropped once more on Eval, the funded account's file: all here, in the other calendar.
      const again = look(alone, 'eval')
      expect([again.count, again.elsewhere, again.goes]).toEqual([0, 8, null])
      expect(look(alone, 'funded').elsewhere).toBe(0)
    })

    it('what he told Q in Funded, taken on evaluations: the file’s trade is Eval’s, with his words', async () => {
      const { state, look, run, made } = sheet(EVALS)
      const file = part([ONE, TWO, THREE], 'evals.csv')
      const day = look(file, 'eval').days[0]!
      state.entries = day.lines.map((line, index) => asEntry(`said-${index}`, sanitizeEntryData({ kind: 'trade', day: day.day, loggedAt: NOW, instrument: 'MES', book: 'funded', rawText: `told Q ${index}`, entryMin: line.minutes, direction: line.direction }, NOW)))
      const filled = look(file, 'eval')
      expect([filled.goes, filled.elsewhere]).toEqual([null, 0])
      expect(filled.days[0]!.lines[0]!.note).toBe('Adds numbers to your 8:35 MES long, now in Eval')
      await run(filled)
      expect(state.entries.map((entry) => [entry.data.rawText, calendarsOf(entry.data).join()])).toEqual(day.lines.map((_line, index) => [`told Q ${index}`, 'eval']))
      expect([made('eval').cents, made('funded').trades]).toEqual([76375, 0])
    })
  })

  it('remembers the Downloads files it took, the newest 40', () => {
    const { review, config } = harness()
    const steps = stepsOf(review([given('day-four-accounts.csv')]), ['orders_history_1.csv|100|5'], TODAY)
    expect(steps.config(config).importing?.dismissed).toEqual(['orders_history_1.csv|100|5'])
    let held = config
    for (let n = 0; n < 45; n++) held = withDismissed(held, [`file-${n}.csv|1|${n}`])
    expect(held.importing!.dismissed).toHaveLength(40)
    expect(held.importing!.dismissed[39]).toBe('file-44.csv|1|44')
    expect(withDismissed(held, ['file-44.csv|1|44'])).toBe(held)
  })
})

describe('a page that starts inside a trade', () => {
  it('says from when the file is whole, first and in his words, and still imports its whole trades', () => {
    const { review } = harness()
    const got = review([given('page-1-of-2.csv', 'orders_history_1.csv')])
    expect(got.warnings[0]).toBe('This file starts at 8:35. It has exactly 100 orders, where a Tradesyncer export can stop: export the earlier orders too and drop them here.')
    // The engine's own sentence about the same thing is not said a second time.
    expect(got.warnings.filter((warning) => /middle of a trade/.test(warning))).toEqual([])
    expect(got.days.flatMap((day) => day.lines)).toHaveLength(8)
    expect(got.count).toBe(8)
    expect(got.days[0]!.lines[0]!.minutes).toBe(8 * 60 + 35)
  })

  it('names the accounts when not all are cut (a copy’s leader with it), and says nothing once the other page is in the journal', async () => {
    const { state, doors } = journal(defaultJournalConfig(ZONE, NOW))
    const look = () => harness(state.config, state.entries).review([given('page-1-of-2.csv')])
    // The same page without the other accounts' rows that end the trade before it.
    const page = given('page-1-of-2.csv')
    const rows = page.text.split(/\r?\n/)
    const own = { name: page.name, text: rows.filter((row, index) => index === 0 || row.includes('APEX-000000-02') || !/2026-11-19 14:3[01]:/.test(row)).join('\n') }
    expect(harness().review([own]).warnings[0]).toMatch(/^This file starts at 8:35 on Eval 1 and Eval 2\. The orders before that are missing/)
    const both = harness(state.config).review([given('page-1-of-2.csv'), given('page-2-of-2.csv')])
    expect(await applyImport(stepsOf(both, [], TODAY), doors)).toBe('done')
    expect(look().warnings).toEqual([])
    expect(look().count).toBe(0)
  })

  it('reads two pages given together as one export: ten trades, nothing cut off', () => {
    const { review } = harness()
    const got = review([given('page-1-of-2.csv'), given('page-2-of-2.csv')])
    expect(got.plan.completeFrom).toBeNull()
    expect(got.days.flatMap((day) => day.lines)).toHaveLength(10)
    expect(got.totals.map((total) => total.cents)).toEqual([26250, 26000, 26000, 26000])
    expect(got.warnings.filter((warning) => /starts at/.test(warning))).toEqual([])
  })
})

describe('a file of one account', () => {
  const base = defaultJournalConfig(ZONE, NOW)
  const mine: JournalConfig = { ...base, accounts: [account('acct-lead0001', 'Lead', { platformIds: ['APEX-000000-01'] }), account('acct-copy0002', 'Copy A'), account('acct-copy0003', 'Copy B'), account('acct-old00004', 'Old', { archived: true })] }

  it('offers his other accounts as boxes; ticked ones get the same trades worked out by size, kept as a copy group', async () => {
    const { review } = harness(mine)
    const plain = review([given('leader-alone.csv')])
    // Named by his name for the account; the platform's name sits beside it on the sheet.
    expect(plain.source).toBe('Tradesyncer orders · Lead · Wed Nov 18')
    expect(plain.sourceParts.account).toEqual({ name: 'Lead', platform: 'APEX-000000-01' })
    expect(plain.alsoOn).toEqual({ lead: 'Lead', options: [{ id: 'acct-copy0002', name: 'Copy A', ticked: false }, { id: 'acct-copy0003', name: 'Copy B', ticked: false }], line: 'Only this account' })
    expect(plain.config).toBe(mine)
    expect(plain.days[0]!.lines[0]!.planned.data.legs).toHaveLength(1)

    const both = review([given('leader-alone.csv')], { alsoOn: ['acct-copy0002', 'acct-copy0003'] })
    expect(both.alsoOn!.line).toBe('Copy A and Copy B get the same trades, worked out by size')
    const group = both.config.groups.find((item) => item.name === COPY_GROUP_NAME)!
    expect(group.members.map((member) => member.accountId)).toEqual(['acct-lead0001', 'acct-copy0002', 'acct-copy0003'])
    expect(both.config.importing?.copyTo).toBe(group.id)
    expect(both.days[0]!.lines[0]!.planned.data.legs.map((leg) => [leg.accountId, leg.netFrom, leg.contracts])).toEqual([
      ['acct-lead0001', 'file', 5],
      ['acct-copy0002', null, 5],
      ['acct-copy0003', null, 5]
    ])

    // Stored, and remembered the next time: the boxes come ticked.
    const { state, doors } = journal(mine)
    expect(await applyImport(stepsOf(both, [], TODAY), doors)).toBe('done')
    expect(state.config.importing?.copyTo).toBe(group.id)
    const next = harness(state.config).review([given('unknown-status.csv')])
    expect(next.alsoOn!.options.map((option) => option.ticked)).toEqual([true, true])
    // One box taken off: the journal's own group changes, no second one is made.
    const one = harness(state.config).review([given('unknown-status.csv')], { alsoOn: ['acct-copy0003'] })
    expect(one.config.groups.filter((item) => item.name === COPY_GROUP_NAME)).toHaveLength(1)
    expect(one.config.groups.find((item) => item.name === COPY_GROUP_NAME)!.members.map((member) => member.accountId)).toEqual(['acct-lead0001', 'acct-copy0003'])
    // None: only this account, and the group is left alone.
    const none = harness(state.config).review([given('unknown-status.csv')], { alsoOn: [] })
    expect(none.config.importing?.copyTo).toBeNull()
    expect(none.config.groups).toBe(state.config.groups)
  })

  it('with boxes ticked, the large figure is all their money together, and says how much of it is worked out', () => {
    const { review } = harness(mine)
    const alone = review([given('leader-alone.csv')])
    expect([alone.sum, alone.copies]).toEqual([25625, null])
    const both = review([given('leader-alone.csv')], { alsoOn: ['acct-copy0002', 'acct-copy0003'] })
    expect([both.sum, both.copies]).toEqual([3 * 25625, { accounts: 3, worked: 2 }])
    expect(both.days[0]!.lines.reduce((sum, line) => sum + line.cents!, 0)).toBe(both.sum)
    // The account's own row stays its own.
    expect(both.totals.map((total) => [total.name, total.cents])).toEqual([['Lead', 25625]])
  })

  it('a file of several accounts is the whole truth: what was ticked for a file of one adds nothing to it', async () => {
    const { state, doors } = journal({ ...mine, accounts: [...mine.accounts, account('acct-copy0005', 'Copy C')] })
    const first = harness(state.config).review([given('leader-alone.csv')], { alsoOn: ['acct-copy0002', 'acct-copy0005'] })
    expect(await applyImport(stepsOf(first, [], TODAY), doors)).toBe('done')
    expect(state.config.importing?.copyTo).not.toBeNull()
    state.entries = []
    const four = harness(state.config).review([given('day-four-accounts.csv')], { ties: { 'apex-000000-02': '', 'apex-000000-03': '', 'apex-000000-04': '' } })
    expect([four.sum, four.copies, four.alsoOn]).toEqual([101750, null, null])
    for (const line of four.days[0]!.lines) expect(line.planned.data.legs).toHaveLength(4)
  })

  it('uses a group of his own when it is exactly the ticked accounts', () => {
    const grouped: JournalConfig = { ...mine, groups: [{ id: 'group-own00001', name: 'Apex copy', members: [{ accountId: 'acct-lead0001', contracts: 2 }, { accountId: 'acct-copy0002', contracts: 1 }] }] }
    const got = harness(grouped).review([given('leader-alone.csv')], { alsoOn: ['acct-copy0002'] })
    expect(got.config.groups).toBe(grouped.groups)
    expect(got.config.importing?.copyTo).toBe('group-own00001')
  })

  it('a new account with no other accounts has no boxes; the engine’s warnings follow without the file’s name', () => {
    const got = harness().review([given('unknown-status.csv')])
    expect(got.alsoOn).toBeNull()
    expect(got.newAccounts.map((item) => item.name)).toEqual(['Eval 1'])
    expect(got.warnings.length).toBeGreaterThan(0)
    for (const warning of got.warnings) expect(warning.startsWith('unknown-status.csv')).toBe(false)
  })
})
