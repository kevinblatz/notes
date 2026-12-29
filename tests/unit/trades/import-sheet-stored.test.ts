/**
 * What the import sheet says is what is stored. For every example file and for made-up days of
 * every kind, with every choice the sheet offers: the large figure, each line and each account's
 * total are read off the sheet, the import is written into a real journal, and the journal is asked
 * for the same money the way the day's page asks (query.ts `summarize`), each calendar by itself.
 * The trades and their money are also worked out a second way that shares no code with the import
 * (generated-days.ts).
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { entriesIn, entryIn } from '@shared/trades/book'
import { defaultJournalConfig } from '@shared/trades/defaults'
import { accountIdOf, orderKeys } from '@shared/trades/import'
import { entryNet, legNet } from '@shared/trades/math'
import { isCounted, queryContext, summarize } from '@shared/trades/query'
import type { AccountKind, Book, Entry, JournalConfig } from '@shared/trades/types'
import { Library } from '../../../src/main/store/library'
import { tallyOf } from '../../../src/renderer/src/trades/format'
import { applyImport, idBook, readFiles, reviewOf, startingChoices, stepsOf, withLine, type Choices, type GivenFile, type Review } from '../../../src/renderer/src/trades/import/flow'
import { cleanupTempDirs, tempDir } from '../helpers'
import { csvOf, exported, makeDay, matchFills, random, type MadeDay } from './generated-days'

afterEach(cleanupTempDirs)

const ZONE = 'America/Chicago'
const NOW = Date.UTC(2026, 10, 20, 22, 0, 0)
const TODAY = '2026-11-20'
const fixture = (name: string): GivenFile => ({ name, text: readFileSync(resolve(__dirname, '../../fixtures/tradesyncer', name), 'utf8') })
const fileOf = (day: MadeDay, name = 'orders.csv'): GivenFile => ({ name, text: csvOf(exported(day.orders)) })

let next = 0
const newId = (): string => `made-${String(++next).padStart(8, '0')}`

/** A real journal on disk, with the window's import going through its doors. */
function journal(change: (config: JournalConfig) => JournalConfig = (config) => config) {
  const lib = new Library(tempDir(), { now: () => NOW })
  lib.saveJournalConfig(change(defaultJournalConfig(ZONE, NOW)))
  const book = idBook(newId)
  const config = (): JournalConfig => lib.loadJournal().config
  const live = (): Entry[] => lib.loadJournal().entries
  const review = (files: GivenFile[], choices: Partial<Choices> = {}, showing: Book = 'eval'): Review => {
    const read = readFiles(files, ZONE)
    expect(read.problems).toEqual([])
    return reviewOf(read.files, { config: config(), entries: [...live(), ...lib.trashedTrades()] }, { ...startingChoices(), ...choices }, { now: NOW, newId, ids: book, today: TODAY, book: showing })
  }
  const store = async (sheet: Review): Promise<void> => {
    await applyImport(stepsOf(sheet, [], TODAY), {
      saveConfig: async (recipe) => {
        lib.saveJournalConfig(recipe(config()))
        return true
      },
      applyBatch: async (batch) => {
        const made = (batch.create ?? []).map((data) => lib.createEntry({ id: newId(), data }).entry.id)
        for (const { id } of batch.back ?? []) expect(lib.restoreEntry(id)?.entry?.id).toBe(id)
        for (const { id, recipe } of [...(batch.update ?? []), ...(batch.back ?? [])]) {
          const now = live().find((entry) => entry.id === id)!
          expect(lib.saveEntry({ id, expectedRevision: now.revision, data: recipe(now.data) }).status).toBe('ok')
        }
        return { ok: true, made }
      },
      undoBatchStep: async () => true,
      toast: () => {},
      openDay: () => {}
    })
  }
  return { lib, review, store, config, live, close: () => lib.close() }
}
type Journal = ReturnType<typeof journal>

/** The money and the counts of these entries in one calendar, asked for a day at a time as its day's page does. */
function pagesSay(entries: readonly Entry[], config: JournalConfig, book: Book = 'eval') {
  const total = { net: 0, known: 0, trades: 0, wins: 0, losses: 0, flats: 0 }
  for (const day of new Set(entries.map((entry) => entry.data.day))) {
    const own = entriesIn(entries, book).filter((entry) => entry.data.day === day && isCounted(entry))
    if (own.length === 0) continue
    const summary = summarize(own, queryContext(config, [], TODAY))
    const tally = tallyOf(summary)
    total.net += summary.net
    total.known += summary.netEntries
    total.trades += tally.trades
    total.wins += tally.wins
    total.losses += tally.losses
    total.flats += tally.flats
  }
  return total
}

/** The sheet against the journal after its import. `said` names the case. */
function same(sheet: Review, own: Journal, said: string): void {
  const config = own.config()
  const lines = sheet.days.flatMap((day) => day.lines).filter((line) => line.included || line.action === 'same')
  const keys = new Set(lines.flatMap((line) => orderKeys(line.planned.data)))
  const stored = own.live().filter((entry) => orderKeys(entry.data).some((key) => keys.has(key)))
  // One entry for each line, and no trade on two of them.
  expect(stored, said).toHaveLength(lines.length)
  const all = own.live().flatMap((entry) => orderKeys(entry.data))
  expect(new Set(all).size, said).toBe(all.length)

  // The figures it says, each its own calendar's; a calendar it says nothing of has none of these trades.
  const figures = sheet.also ? [sheet, sheet.also] : [sheet]
  for (const made of figures) {
    const pages = pagesSay(stored, config, made.of)
    expect(made.sum ?? 0, `${said}: the large figure in ${made.of}`).toBe(pages.net)
    expect(made.sum === null, said).toBe(pages.known === 0)
    expect(made.tally, said).toMatchObject({ trades: pages.trades, wins: pages.wins, losses: pages.losses, flats: pages.flats })
  }
  for (const book of ['eval', 'funded'] as const) if (!figures.some((made) => made.of === book)) expect(pagesSay(stored, config, book).trades, `${said}: ${book}`).toBe(0)
  for (const line of lines) {
    const entry = stored.find((item) => orderKeys(item.data).some((key) => orderKeys(line.planned.data).includes(key)))!
    const net = entryNet(entryIn(entry, line.book).data, { config })
    expect(line.cents, `${said}: the ${line.minutes} line`).toBe(net.known ? net.cents : null)
  }
  // Each account's row, for the accounts he took.
  for (const total of sheet.totals.filter((item) => item.ticked)) {
    const id = accountIdOf(total.platform, config)!
    const nets = stored.flatMap((entry) => entry.data.legs.filter((leg) => leg.accountId === id && leg.status === 'taken').map((leg) => legNet(leg, entry.data, config.profile)))
    expect(total.cents ?? 0, `${said}: ${total.name}`).toBe(nets.reduce((sum, net) => sum + (net?.cents ?? 0), 0))
    expect(total.trades, `${said}: ${total.name}`).toBe(nets.length)
  }
}

const FIXTURES = ['day-four-accounts.csv', 'leader-alone.csv', 'page-1-of-2.csv', 'page-2-of-2.csv', 'unknown-status.csv']

describe('the example files', () => {
  for (const name of FIXTURES) {
    it(`${name}: what the sheet says is stored`, async () => {
      const own = journal()
      const sheet = own.review([fixture(name)])
      expect(sheet.count).toBeGreaterThan(0)
      await own.store(sheet)
      same(sheet, own, name)
      // Again: nothing to do, the same figures.
      const again = own.review([fixture(name)])
      expect(again.count).toBe(0)
      expect([again.sum, again.tally]).toEqual([sheet.sum, sheet.tally])
      own.close()
    })
  }

  it('the two pages in one go or one after the other end on the same journal', async () => {
    const [one, two] = [fixture('page-1-of-2.csv'), fixture('page-2-of-2.csv')]
    const figures: number[][] = []
    for (const steps of [[[one, two]], [[one], [two, one]], [[two], [one, two]]]) {
      const own = journal()
      for (const files of steps) {
        const sheet = own.review(files)
        await own.store(sheet)
        same(sheet, own, files.map((file) => file.name).join(' + '))
      }
      const pages = pagesSay(own.live(), own.config())
      figures.push([pages.trades, pages.net])
      own.close()
    }
    expect(figures).toEqual([figures[0], figures[0], figures[0]])
  })
})

describe('made-up days, with every choice on the sheet', () => {
  /** The money of the day by the other matcher, before fees, over the accounts given. */
  const truth = (day: MadeDay, without: readonly string[] = []): { cents: number; accounts: Map<string, number> } => {
    const accounts = new Map<string, number>()
    for (const trade of matchFills(day.fills)) if (trade.cents !== null && !without.includes(trade.account)) accounts.set(trade.account, (accounts.get(trade.account) ?? 0) + trade.cents)
    return { cents: [...accounts.values()].reduce((sum, cents) => sum + cents, 0), accounts }
  }

  it('one to four accounts, one or two contracts, open or closed: the large figure is the day’s own money', async () => {
    for (let seed = 1; seed <= 40; seed++) {
      const day = makeDay({ seed, accounts: 1 + (seed % 4), style: 'mixed', symbols: seed % 3 === 0 ? ['MESZ6', 'MNQZ6'] : ['MESZ6'], open: seed % 5 === 0 })
      const own = journal()
      const sheet = own.review([fileOf(day)])
      const said = `day ${seed}`
      expect(sheet.sum ?? 0, said).toBe(truth(day).cents)
      expect(sheet.copies, said).toBeNull()
      await own.store(sheet)
      same(sheet, own, said)
      own.close()
    }
  }, 60_000)

  it('with fees, trades left out, accounts left out, and other accounts ticked', async () => {
    for (let seed = 1; seed <= 40; seed++) {
      const accounts = 1 + (seed % 4)
      const day = makeDay({ seed: 1000 + seed, accounts, style: 'mixed' })
      const pick = random(seed)
      const own = journal((config) => ({
        ...config,
        profile: { ...config.profile, feePerSide: seed % 2 === 0 ? { MES: 62 } : {} },
        // A group from an earlier import: every account copies the first one.
        accounts: ['01', '02', '05', '06'].map((n, index) => ({ id: `acct-${n}`, name: `Eval ${index + 1}`, firm: '', kind: 'evaluation' as const, sizeCents: null, color: 'blue' as const, archived: false, platformIds: [`APEX-000000-${n}`] })),
        groups: [{ id: 'group-1', name: 'All', members: ['01', '02', '05', '06'].map((n) => ({ accountId: `acct-${n}`, contracts: null })) }],
        importing: { copyTo: 'group-1', zone: null, chartOffsets: [], dismissed: [] }
      }))
      const said = `day ${1000 + seed}`
      const whole = own.review([fileOf(day)])
      // Copies are worked out only when the file is of one account.
      expect(whole.copies, said).toEqual(accounts === 1 && whole.count > 0 ? { accounts: 4, worked: 3 } : null)
      let choices: Choices = startingChoices()
      for (const line of whole.days.flatMap((item) => item.lines)) if (pick() < 0.25) choices = { ...choices, ...withLine(choices, line, false) }
      if (accounts > 1 && pick() < 0.4) choices = { ...choices, skipped: new Set(['apex-000000-02']) }
      const sheet = own.review([fileOf(day)], choices)
      await own.store(sheet)
      same(sheet, own, said)
      // The rest after it: what was left out comes in, and nothing twice.
      const rest = own.review([fileOf(day)])
      await own.store(rest)
      same(rest, own, `${said}, the rest`)
      expect(rest.sum, said).toBe(whole.sum)
      expect(own.review([fileOf(day)]).count, said).toBe(0)
      own.close()
    }
  }, 60_000)

  it('evaluations, funded accounts, his own money and sim in one file, whichever calendar shows: each calendar’s figure is its own accounts’ money', async () => {
    const KINDS: readonly AccountKind[] = ['evaluation', 'funded', 'personal', 'sim']
    let both = 0
    for (let seed = 1; seed <= 40; seed++) {
      const day = makeDay({ seed: 4000 + seed, accounts: 2 + (seed % 3), style: 'mixed', symbols: seed % 4 === 0 ? ['MESZ6', 'MNQZ6'] : ['MESZ6'] })
      const pick = random(seed)
      const kinds = Object.fromEntries(['01', '02', '03', '04'].map((n) => [`apex-000000-${n}`, KINDS[Math.floor(pick() * pick() * 4)]!]))
      const showing: Book = pick() < 0.5 ? 'eval' : 'funded'
      const said = `day ${4000 + seed}, ${showing}, ${Object.values(kinds).join(' ')}`
      const calendarOf = (platform: string): Book => (kinds[platform.toLowerCase()] === 'evaluation' ? 'eval' : kinds[platform.toLowerCase()] === 'funded' ? 'funded' : showing)
      const own = journal()
      // In one go, or the first two accounts, then the whole file; what is left out comes in after.
      if (pick() < 0.4) {
        const some = own.review([fileOf(day)], { kinds, skipped: new Set(['apex-000000-01']) }, showing)
        await own.store(some)
        same(some, own, `${said}, without one`)
      }
      const sheet = own.review([fileOf(day)], { kinds }, showing)
      await own.store(sheet)
      same(sheet, own, said)
      const money = truth(day).accounts
      for (const book of ['eval', 'funded'] as const) {
        const its = [...money].filter(([account]) => calendarOf(account) === book)
        expect(pagesSay(own.live(), own.config(), book).net, `${said}: ${book}`).toBe(its.reduce((sum, [, cents]) => sum + cents, 0))
      }
      // One trade is one entry, whatever calendars it stands in, and the same file again writes nothing with either showing.
      if (sheet.also) both++
      for (const next of ['eval', 'funded'] as const) expect(own.review([fileOf(day)], { kinds }, next).count, `${said}, again on ${next}`).toBe(0)
      own.close()
    }
    expect(both).toBeGreaterThan(10)
  }, 60_000)

  it('dropped in while the day goes on: every sheet is true, and the last one is the whole day', async () => {
    for (let seed = 1; seed <= 25; seed++) {
      const day = makeDay({ seed: 2000 + seed, accounts: 1 + (seed % 3), style: seed % 2 === 0 ? 'bracket' : 'mixed', trades: 6 })
      const own = journal()
      const moments = day.fills.map((fill) => fill.at).sort((a, b) => a - b)
      const pick = random(seed)
      // Twice during the day, then at its end: the orders that were done with by then.
      for (const until of [moments[Math.floor(pick() * moments.length)]!, moments[Math.floor((0.5 + pick() / 2) * moments.length)]!, Number.POSITIVE_INFINITY]) {
        const orders = day.orders.filter((order) => (order.close ?? Number.POSITIVE_INFINITY) <= until)
        if (orders.length === 0) continue
        const sheet = own.review([fileOf({ ...day, orders })])
        await own.store(sheet)
        same(sheet, own, `day ${2000 + seed} until ${new Date(until === Number.POSITIVE_INFINITY ? 0 : until).toISOString()}`)
      }
      expect(pagesSay(own.live(), own.config()).net, `day ${2000 + seed}`).toBe(truth(day).cents)
      own.close()
    }
  }, 60_000)
})
