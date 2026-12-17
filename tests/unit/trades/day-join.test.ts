/**
 * The whole chain on a made-up day (DAY.md 4): the copier's file becomes entries, one write-up
 * of the day is placed onto them, a trade the file does not hold is made from the words, and no
 * number that came from the file is changed by a word. Every figure is from
 * tests/fixtures/tradesyncer/README.md (day-four-accounts.csv, Wed 18 Nov 2026, Chicago's clock).
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { dayContextFor, dayTradesFor, planDay, readDay, type DayPlan } from '@shared/trades/dayreader'
import { defaultJournalConfig } from '@shared/trades/defaults'
import { newAccountsFor, parseFile, planImport, type ParsedFile } from '@shared/trades/import'
import { entryNet, isSaidOnly, outcomeOf } from '@shared/trades/math'
import { sanitizeEntryData } from '@shared/trades/sanitize'
import type { Entry, EntryData, JournalConfig } from '@shared/trades/types'
import { speller } from './harness'

const ZONE = 'America/Chicago'
const DAY = '2026-11-18'
const NOW = Date.UTC(2026, 10, 18, 22, 0, 0)

function ids(prefix: string): () => string {
  let n = 0
  return () => `${prefix}${++n}`
}
const asEntry = (id: string, data: EntryData): Entry => ({ id, revision: 1, createdAt: NOW, updatedAt: NOW, deletedAt: null, data })

/** The fixture day imported into an empty journal on Chicago's clock: its four accounts added, one entry per copied trade. */
function importedDay(feePerSide: number | null = null): { config: JournalConfig; entries: Entry[] } {
  const text = readFileSync(resolve(__dirname, '../../fixtures/tradesyncer/day-four-accounts.csv'), 'utf8')
  const parsed = parseFile(text, { name: 'orders_history_1.csv', zone: ZONE })
  if ('error' in parsed) throw new Error(parsed.error)
  const files: ParsedFile[] = [parsed]
  const base = defaultJournalConfig(ZONE, NOW)
  if (feePerSide !== null) base.profile.feePerSide = { MES: feePerSide }
  const newId = ids('id')
  const first = planImport(files, { entries: [], config: base }, { now: NOW, newId })
  const accounts = newAccountsFor(first.accounts.filter((account) => account.accountId === null).map((account) => account.name), base, { newId })
  const plan = planImport(files, { entries: [], config: base }, { now: NOW, newId, accounts })
  const config: JournalConfig = { ...base, accounts: [...base.accounts, ...accounts] }
  const entryId = ids('e')
  // Through the sanitiser, as the journal stores them.
  return { config, entries: plan.entries.map((planned) => asEntry(entryId(), sanitizeEntryData(planned.data, NOW))) }
}

// Typed the way he types, about the fixture day: one trade the file does not hold (8:20), then its eight, then a lesson.
const WRITE_UP =
  'slept bad and came in tired. first one 8:20 shorted 5 at 6890.00 covered at 6893.50 for a loss, chased it. ' +
  'then 8:35 long 5 at 6902.00 off the fvg, sold 6912.00 at 8:41 at the target. ' +
  'shorted 5 at 6915.50 8:44 after the sweep of the highs, covered 6913.00. ' +
  'long again 6909.75 at 8:50 got stopped out 6906.50 was impatient. ' +
  'short 6904.00 8:55 stopped 6907.00 revenge trade. ' +
  'long 5 at 6908.00 9:05 moved my stop to entry and got stopped out at 6908.00 9:09. ' +
  'bought 6 at 6911.00 9:20 sold 6913.50 9:31. ' +
  'short 6914.25 at 9:39 stopped 6916.75. ' +
  'last one short 7 at 6918.00 9:50 covered 6915.50 9:52.'

function place(config: JournalConfig, entries: Entry[], dayRecord: Entry | null = null): { plan: DayPlan; clock: number | null; made: number } {
  const context = dayContextFor(DAY, entries, config, { computerZone: ZONE, speller })
  const reading = readDay(WRITE_UP, dayTradesFor(entries, DAY, config), context)
  const plan = planDay(reading, WRITE_UP, { entries, dayRecord, config, context }, { now: NOW, newId: ids('n'), speller })
  return { plan, clock: reading.clock, made: reading.made.length }
}

describe('a day from the file to the words', () => {
  it('imports the day as eight entries with a leg per account, marked as from the file through the sanitiser', () => {
    const { config, entries } = importedDay()
    expect(config.accounts).toHaveLength(4)
    expect(entries).toHaveLength(8)
    for (const entry of entries) {
      expect(entry.data.kind).toBe('trade')
      expect(entry.data.day).toBe(DAY)
      expect(entry.data.imported?.source).toBe('tradesyncer')
      expect(entry.data.legs).toHaveLength(4)
      expect(entry.data.legs.every((leg) => leg.netFrom === 'file' && leg.accountId !== null)).toBe(true)
    }
    // The day's money over the four accounts, before fees (README: +$1,017.50).
    const total = entries.reduce((sum, entry) => sum + entryNet(entry.data, { type: 'all' }, config).cents, 0)
    expect(total).toBe(101_750)
  })

  it('with a fee per side, every imported leg is after fees and says where the fees are from', () => {
    const { config, entries } = importedDay(62)
    for (const entry of entries) {
      for (const leg of entry.data.legs) {
        expect(leg.feesFrom).toBe('setting')
        // Each contract is bought once and sold once.
        expect(leg.feesCents).toBe((leg.contracts ?? 0) * 2 * 62)
      }
    }
    // 43 contracts a round trip on each account (5+5+5+5+5+6+5+7), four accounts.
    const total = entries.reduce((sum, entry) => sum + entryNet(entry.data, { type: 'all' }, config).cents, 0)
    expect(total).toBe(101_750 - 43 * 2 * 62 * 4)
  })

  it('places one write-up of the day onto the eight trades, makes the ninth from the words, and changes no number from the file', () => {
    const { config, entries } = importedDay()
    const { plan, clock, made } = place(config, entries)
    expect(clock).toBe(-360)
    expect(made).toBe(1)
    expect(plan.already).toBe(false)
    expect(plan.counts.onTrades).toBe(8)
    expect(plan.counts.made).toBe(1)

    const band = config.profile.breakevenBandR100
    const numbers = (data: EntryData): unknown => [data.day, data.entryMin, data.exitMin, data.instrument, data.direction, data.contracts, data.entryPrice, data.exitPrice, data.stopPrice, data.targetPrice, data.outcome, data.r, data.legs, data.imported]
    expect(plan.update.filter((change) => entries.some((entry) => entry.id === change.id))).toHaveLength(8)
    for (const entry of entries) {
      const change = plan.update.find((item) => item.id === entry.id)!
      expect(numbers(change.data), entry.id).toEqual(numbers(entry.data))
      expect(outcomeOf(change.data, band), entry.id).toBe(outcomeOf(entry.data, band))
      // Its own words, with its own entry price in them.
      const price = ((entry.data.entryPrice ?? 0) / 100).toFixed(2)
      expect(change.data.rawText, entry.id).toContain(price)
      // The recipe gives the same result on the entry as it stands.
      expect(numbers(change.recipe(entry.data))).toEqual(numbers(entry.data))
    }
    // The flat trade: "got stopped out" is said, and it stays what its numbers say (never a loss from a word).
    const flat = entries.find((entry) => entry.data.entryPrice === 690_800)!
    const flatAfter = plan.update.find((item) => item.id === flat.id)!.data
    expect(flatAfter.rawText).toContain('moved my stop to entry')
    expect(flatAfter.outcome).toBe(flat.data.outcome)
    expect(entryNet(flatAfter, { type: 'all' }, config).cents).toBe(0)

    // The trade the file does not hold, from his words: its numbers his own, on the day's accounts, money worked out.
    const madeTrade = plan.create.find((data) => data.kind === 'trade')!
    expect(madeTrade.day).toBe(DAY)
    expect(madeTrade.direction).toBe('short')
    expect(madeTrade.contracts).toBe(5)
    expect(madeTrade.entryPrice).toBe(689_000)
    expect(madeTrade.exitPrice).toBe(689_350)
    expect(madeTrade.entryMin).toBe(8 * 60 + 20)
    expect(madeTrade.instrument).toBe('MES')
    expect(madeTrade.imported ?? null).toBeNull()
    expect(madeTrade.rawText).toContain('chased it')
    expect(madeTrade.legs).toHaveLength(4)
    // Made from his words alone, it is said only: in no figure until a file confirms it.
    expect(isSaidOnly(madeTrade)).toBe(true)
    expect(entryNet(madeTrade, { type: 'all' }, config).known).toBe(false)
    // What it will count once a file confirms it: 3.50 points against him on 5 contracts at $5 a point, on four accounts.
    const confirmed: EntryData = { ...madeTrade, imported: { source: 'tradesyncer', at: NOW, contract: 'MESZ6', trades: [], tIn: NOW, tOut: NOW } }
    expect(entryNet(confirmed, { type: 'all' }, config).cents).toBe(-35_000)

    // The day's own record: the write-up whole, and the words that belong to no trade.
    const record = plan.create.find((data) => data.kind === 'day')!
    expect(record.day).toBe(DAY)
    expect(record.dayNotes?.writeUps.map((writeUp) => writeUp.text)).toEqual([WRITE_UP])
    expect(record.rawText).toContain('slept bad')
    // Kept by the sanitiser as a day record.
    expect(sanitizeEntryData(record, NOW).dayNotes?.writeUps).toHaveLength(1)
  })

  it('the same write-up again changes nothing', () => {
    const { config, entries } = importedDay()
    const first = place(config, entries).plan
    const after = entries.map((entry) => asEntry(entry.id, first.update.find((item) => item.id === entry.id)?.data ?? entry.data))
    const record = asEntry('day1', sanitizeEntryData(first.create.find((data) => data.kind === 'day')!, NOW))
    const madeEntry = asEntry('made1', sanitizeEntryData(first.create.find((data) => data.kind === 'trade')!, NOW))
    const again = place(config, [...after, madeEntry], record).plan
    expect(again.already).toBe(true)
    expect(again.create).toEqual([])
    expect(again.update).toEqual([])
  })
})
