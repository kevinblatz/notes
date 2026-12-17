/**
 * An import never gives the file's numbers to words of a setup he passed on (import/plan.ts
 * `passedOn`), even on an entry saved as a trade with its market and side set by hand: not as his
 * typed trade (`typedFor`, timed or untimed), and not the day's accounts (`alongside`). A
 * Tradesyncer export that starts mid-trade keeps its own rule beside it: a time he typed before
 * the file is whole is never pulled across (`completeFrom`). Every case has its control: the same
 * entry without the passed-on words is the file's trade, so the passed-on words are what decide.
 * Made-up words and synthetic fills only.
 */
import { describe, expect, it } from 'vitest'
import { defaultJournalConfig } from '@shared/trades/defaults'
import { planImport } from '@shared/trades/import/plan'
import type { FileFill, ParsedFile, PlanOptions } from '@shared/trades/import/types'
import { newEntryData } from '@shared/trades/reader/apply'
import type { Entry, EntryData, JournalConfig } from '@shared/trades/types'
import { journal } from './fixtures'

const A1 = 'DEMO-000000-01'
/** Tuesday 1 December 2026, 09:30 in New York, the journal's clock. */
const T0 = Date.UTC(2026, 11, 1, 14, 30, 0)
const DAY = '2026-12-01'
const NOW = Date.UTC(2026, 11, 1, 22, 0, 0)
const at = (minutes: number): number => T0 + minutes * 60_000
const config = defaultJournalConfig()

let next = 0
const newId = (): string => `id-${++next}`
let fillId = 0
const fill = (t: number, side: 'buy' | 'sell', qty: number, price: number): FileFill => ({ t, account: A1, contract: 'MESZ6', side, qty, price: Math.round(price * 10_000), fillId: String(++fillId), orderId: null, feeCents: null })
/** The file: one MES short, in at 10:10 and out at 10:14. `completeFrom`: a Tradesyncer export whole only from then. */
const short = (completeFrom: number | null = null): ParsedFile => ({
  kind: 'fills',
  name: 'orders_history.csv',
  accounts: [A1],
  fills: [fill(at(40), 'sell', 1, 7412), fill(at(44), 'buy', 1, 7421.25)],
  orders: [],
  pairs: [],
  rows: 2,
  skipped: 0,
  warnings: [],
  zoned: false,
  completeFrom,
  ...(completeFrom === null ? {} : { source: 'tradesyncer' as const })
})
const options = (): PlanOptions => ({ now: NOW, newId })
const importing = (): JournalConfig => {
  const made = journal()
  made.accounts[0]!.platformIds = [A1]
  return made
}

/** An entry saved as a trade (not marked missed), its market and side set by hand, logged long after the trade. */
function saved(rawText: string, patch: Partial<EntryData> = {}): Entry {
  const data: EntryData = { ...newEntryData(at(200), config, null, { newId }), draft: false, day: DAY, rawText, instrument: 'MES', direction: 'short', ...patch }
  return { id: 'p-1', revision: 1, createdAt: at(200), updatedAt: at(200), deletedAt: null, data }
}
const actions = (file: ParsedFile, entries: Entry[]) => planImport([file], { entries, config: importing() }, options()).entries.map((item) => [item.action, item.entryId])

const PASSED = 'missed the short off the eqh sweep, didnt take it'
const TOOK = 'took the short off the eqh sweep, held to the target'

describe('words of a setup he passed on are never his trade to fill', () => {
  it('an entry with its market set by hand and no time: the trade comes in new; without those words it is filled', () => {
    expect(actions(short(), [saved(PASSED)])).toEqual([['new', null]])
    expect(actions(short(), [saved('sat out the london short')])).toEqual([['new', null]])
    expect(actions(short(), [saved(TOOK)])).toEqual([['fills', 'p-1']])
  })

  it('an entry with its market set by hand and the time he typed: the same', () => {
    const timed = (words: string): Entry => saved(words, { entryMin: 10 * 60 + 10, origins: {} })
    expect(actions(short(), [timed(PASSED)])).toEqual([['new', null]])
    expect(actions(short(), [timed(TOOK)])).toEqual([['fills', 'p-1']])
  })

  it('with a price, it is not given the day’s accounts; his own trade of that day is', () => {
    const priced = (words: string): Entry => saved(words, { direction: 'long', entryPrice: 740_000 })
    const passed = planImport([short()], { entries: [priced('passed on the long at 7400')], config: importing() }, options())
    expect(passed.entries.map((item) => item.action)).toEqual(['new'])
    expect(passed.alongside).toEqual([])
    const taken = planImport([short()], { entries: [priced('long at 7400, stopped out')], config: importing() }, options())
    expect(taken.alongside.map((item) => [item.entryId, item.data.legs.map((leg) => leg.accountId)])).toEqual([['p-1', [importing().accounts[0]!.id]]])
  })

  it('both rules hold in one import: a time before a Tradesyncer export is whole is never pulled across, and passed-on words decide after it', () => {
    // The export is whole from 10:08; the file's short is in at 10:10.
    const file = (): ParsedFile => short(at(38))
    const typedAt = (words: string, minute: number): Entry => saved(words, { entryMin: 10 * 60 + minute, origins: {} })
    // 10:07 is within five minutes of the fill, but before the export is whole: never filled.
    expect(actions(file(), [typedAt(TOOK, 7)])).toEqual([['new', null]])
    // 10:09 is after it: his trade is filled, and words of a setup he passed on are not.
    expect(actions(file(), [typedAt(TOOK, 9)])).toEqual([['fills', 'p-1']])
    expect(actions(file(), [typedAt(PASSED, 9)])).toEqual([['new', null]])
  })
})
