/**
 * A setup he saw and did not take, typed into the quick box (DAY.md 5.6): "missed the short off the
 * eqh sweep, didnt take it", "wanted to short 6890 but didnt take it", "sat out the london long".
 * It is kept as a missed setup, never as a trade, and an import never gives it the numbers of a
 * trade that was open when he typed it, not even an MNQ line typed during an MES trade. "I took it"
 * makes it a trade after all. Words that only look like it ("missed my alarm") stay a thought, as
 * before, and real trade lines read exactly as before. The day reader makes no trade of such words
 * either. Made-up words and synthetic fills only.
 */
import { describe, expect, it } from 'vitest'
import { planDay, readDay, type DayContext } from '@shared/trades/dayreader'
import { defaultJournalConfig } from '@shared/trades/defaults'
import { planImport } from '@shared/trades/import/plan'
import type { FileFill, ParsedFile, PlanOptions } from '@shared/trades/import/types'
import { newEntryData } from '@shared/trades/reader/apply'
import { readerContext } from '@shared/trades/reader/context'
import { MISSED_KEY, readEntry } from '@shared/trades/reader/read'
import type { Entry, EntryData, JournalConfig } from '@shared/trades/types'
import { planQuickReading, planReading, takenAfterAll } from '../../../src/renderer/src/trades/box/reading'
import { CORPUS, SAMPLE_NOTE } from './corpus'
import { journal } from './fixtures'
import { speller } from './harness'

const A1 = 'APEX-000000-01'
/** Tuesday 1 December 2026, 09:30 in New York, the journal's clock. */
const T0 = Date.UTC(2026, 11, 1, 14, 30, 0)
const DAY = '2026-12-01'
const NOW = Date.UTC(2026, 11, 1, 22, 0, 0)
const at = (minutes: number, seconds = 0): number => T0 + minutes * 60_000 + seconds * 1000
/** 10:12, while the file's MES short (10:10 to 10:14) is open. */
const DURING = at(42)

const config = defaultJournalConfig()

function counter(prefix = 'made'): { newId: () => string } {
  let next = 0
  return { newId: () => `${prefix}-${++next}` }
}

/** His words the moment after Enter in the quick box: saved as today's entry, nothing read yet. */
function typed(rawText: string, loggedAt = DURING, id = 'box-1'): Entry {
  return { id, revision: 1, createdAt: loggedAt, updatedAt: loggedAt, deletedAt: null, data: { ...newEntryData(loggedAt, config, null, counter('new')), draft: false, rawText } }
}
const quick = (entry: Pick<Entry, 'id' | 'data'>) => planQuickReading(entry, config, [], speller, counter())
const elsewhere = (entry: Pick<Entry, 'id' | 'data'>) => planReading(entry, config, [], speller, counter())
/** The entry as the quick box leaves it once his words are read. */
const boxed = (rawText: string, loggedAt = DURING, id = 'box-1'): Entry => {
  const entry = typed(rawText, loggedAt, id)
  return { ...entry, data: quick(entry).data }
}
const notTakenOf = (text: string) => readEntry(text, readerContext(config, [], DURING, speller)).notTaken

/** Made-up lines of a setup seen and not taken (the first three are the bug's examples, saved as trades before the fix). */
const NOT_TAKEN = [
  'missed the short off the eqh sweep, didnt take it',
  'wanted to short 6890 but didnt take it',
  'sat out the london long',
  'missed the short off the eqh sweep, didnt take it. was scared',
  'sat out the london short, b signal fired but i passed',
  'saw the sweep of asia high and the 1m mss, didnt take it',
  'missed the mnq long at the ssl sweep, didnt take it',
  'passed on the long at 7400',
  'saw a long at 7390 but passed on it',
  'didnt take the trade bc of news',
  'missed the judas swing'
]
const MNQ_LINE = 'missed the mnq long at the ssl sweep, didnt take it'
/** Words with a "missed" in them that say nothing of a setup. */
const LOOK_ALIKES = ['missed my alarm', 'missed my alarm, woke up late', 'missed lunch lol', 'missing the old days', 'passed on lunch', 'missed a call from my wife', 'stayed out late last night, tired', 'would have been nice to sleep in']
/** Lines of his own trades and thoughts in a trade, from the quick box. */
const TRADE_LINES = [
  'short 6890 stop 6895',
  'took the short off the eqh sweep',
  'holding it, stop under the fvg, feels good',
  'missed the first move then took a long at 6104 off the fvg, hit tp',
  'missed my entry, chased it in at 7413',
  'long nq 21450 stop 21430 out 21480, 2 micros'
]

describe('the reader tells a setup not taken from words that only look like one', () => {
  it('names what was not taken: a side, a market, one of his setups, a trade, or a cue about trading', () => {
    for (const text of NOT_TAKEN) expect(notTakenOf(text), text).toMatchObject({ setup: true })
    expect(notTakenOf(MNQ_LINE)).toEqual({ setup: true, markets: ['MNQ'] })
    expect(notTakenOf('missed the move')).toEqual({ setup: true, markets: [] })
    expect(notTakenOf('wouldve been +3r')).toEqual({ setup: true, markets: [] })
  })

  it('reads a bare "missed" as not taken, and says nothing in it is a setup', () => {
    for (const text of LOOK_ALIKES) expect(notTakenOf(text), text).toEqual({ setup: false, markets: [] })
    // A market elsewhere in the sentence is named, and still no setup ("long day" is no side).
    expect(notTakenOf('missed my alarm, es gapped down')).toEqual({ setup: false, markets: ['ES'] })
    expect(notTakenOf('missed my alarm, long day')).toEqual({ setup: false, markets: [] })
  })

  it('reads nothing of the kind in a trade of his own', () => {
    for (const text of TRADE_LINES) expect(notTakenOf(text), text).toBeUndefined()
  })

  it('offers it exactly as before: one medium reading, never filled', () => {
    const reading = readEntry(NOT_TAKEN[0]!, readerContext(config, [], DURING, speller))
    expect(reading.suggestions.map((suggestion) => [suggestion.confidence, suggestion.key])).toEqual([['medium', MISSED_KEY]])
  })
})

describe('the quick box keeps a setup he did not take as a missed setup', () => {
  it('fills it as not taken, with the rest of the fill: no side, no market, no price, no time, on no account', () => {
    for (const text of NOT_TAKEN) {
      const plan = quick(typed(text))
      // His words are saved first, as they were typed; what was read is the one undo step after.
      expect(plan.saved.missed, text).toBe(false)
      expect(plan.data, text).toMatchObject({ rawText: text, kind: 'trade', missed: true, direction: null, instrument: null, entryPrice: null, exitPrice: null, entryMin: null, legs: [], contracts: null })
      expect(plan.data.origins.missed, text).toEqual({ from: 'words', key: MISSED_KEY })
      expect(plan.data.reader.applied, text).toContain(MISSED_KEY)
      expect(plan.filled.map((suggestion) => suggestion.key), text).toContain(MISSED_KEY)
      expect(plan.fills, text).toBe(true)
      // Nothing left to ask about it, and no time "when you logged it" for a trade not taken.
      expect(plan.offers, text).toEqual([])
    }
    // "was scared" is still read: how he felt about the one he let go.
    expect(quick(typed(NOT_TAKEN[3]!)).data.states.map((state) => state.id)).toEqual(['fearful'])
  })

  it('is the same entry when read again (on its page), and still a missed setup', () => {
    const entry = boxed(NOT_TAKEN[0]!)
    const again = elsewhere(entry)
    expect(again.data.missed).toBe(true)
    expect(again.fills).toBe(false)
    expect(again.offers).toEqual([])
  })

  it('reads elsewhere as before: the trade page offers "Did not take it" and fills nothing', () => {
    const plan = elsewhere(typed(NOT_TAKEN[0]!))
    expect(plan.data.missed).toBe(false)
    expect(plan.offers.map((offer) => offer.key)).toEqual([MISSED_KEY])
  })

  it('leaves words that only look like it a thought, exactly as before', () => {
    for (const text of LOOK_ALIKES) {
      const entry = typed(text)
      const plan = quick(entry)
      expect(plan.data.missed, text).toBe(false)
      expect(plan.data, text).toEqual(elsewhere(entry).data)
      expect(plan.offers, text).toEqual(elsewhere(entry).offers)
    }
  })

  it('reads every line of a trade of his exactly as before, the corpus and the sample day note included', () => {
    const texts = [...TRADE_LINES, SAMPLE_NOTE, ...CORPUS.map((item) => item.text)]
    let compared = 0
    for (const text of texts) {
      const entry = typed(text)
      const plan = quick(entry)
      const before = elsewhere(entry)
      if (notTakenOf(text)?.setup) {
        // A paragraph that is all about a trade not taken: kept so, and nothing else differs.
        const { [MISSED_KEY]: _spans, ...spans } = plan.data.reader.spans
        const { missed: _origin, ...origins } = plan.data.origins
        expect({ ...plan.data, missed: false, origins, reader: { ...plan.data.reader, applied: plan.data.reader.applied.filter((key) => key !== MISSED_KEY), spans } }, text).toEqual(before.data)
        continue
      }
      expect(plan.data, text).toEqual(before.data)
      expect(plan.offers, text).toEqual(before.offers)
      expect(plan.filled, text).toEqual(before.filled)
      compared++
    }
    expect(compared).toBeGreaterThan(80)
  })
})

describe('"I took it": a trade after all', () => {
  it('takes the reading back for good: a trade from his words again, and read again it stays one', () => {
    const kept = boxed(NOT_TAKEN[3]!).data
    const took = takenAfterAll(kept, config, counter())
    expect(took).toMatchObject({ missed: false, kind: 'trade', rawText: NOT_TAKEN[3] })
    expect(took.origins.missed).toBeUndefined()
    expect(took.reader.applied).not.toContain(MISSED_KEY)
    expect(took.reader.dismissed).toEqual([MISSED_KEY])
    // How he felt stays; the words are not read as not taken again, however often they are read.
    expect(took.states.map((state) => state.id)).toEqual(['fearful'])
    const again = quick({ id: 'box-1', data: took })
    expect(again.data.missed).toBe(false)
    expect(again.fills).toBe(false)
    expect(elsewhere({ id: 'box-1', data: took }).offers.map((offer) => offer.key)).not.toContain(MISSED_KEY)
  })

  it('changes nothing on a trade, and turns down a "did not take it" set by hand too', () => {
    const trade = typed('short 6890 stop 6895').data
    expect(takenAfterAll(trade, config)).toBe(trade)
    const byHand: EntryData = { ...trade, missed: true }
    expect(takenAfterAll(byHand, config)).toMatchObject({ missed: false, reader: { dismissed: [MISSED_KEY] } })
  })
})

describe('an import never gives a setup he did not take the numbers of a trade that was open', () => {
  let fillId = 0
  const fill = (t: number, side: 'buy' | 'sell', qty: number, price: number): FileFill => ({ t, account: A1, contract: 'MESZ6', side, qty, price: Math.round(price * 10_000), fillId: String(++fillId), orderId: null, feeCents: null })
  const file = (fills: FileFill[]): ParsedFile => ({ kind: 'fills', name: 'fills.csv', accounts: [A1], fills, orders: [], pairs: [], rows: fills.length, skipped: 0, warnings: [], zoned: false, completeFrom: null })
  const options = (): PlanOptions => ({ now: NOW, newId: counter('leg').newId })
  const importing = (): JournalConfig => {
    const made = journal()
    made.accounts[0]!.platformIds = [A1]
    return made
  }
  /** The file holds one MES short, in at 10:10 and out at 10:14. */
  const short = (): ParsedFile => file([fill(at(40), 'sell', 1, 7412), fill(at(44), 'buy', 1, 7421.25)])
  const onDay = (entry: Entry): Entry => ({ ...entry, data: { ...entry.data, day: DAY } })
  const actions = (entries: Entry[]) => planImport([short()], { entries, config: importing() }, options()).entries.map((item) => [item.action, item.entryId])

  it('brings the trade in as its own entry and leaves the missed setup as it is', () => {
    for (const text of NOT_TAKEN) expect(actions([onDay(boxed(text))]), text).toEqual([['new', null]])
  })

  it('an MNQ line typed while the MES short was open is not that short', () => {
    expect(actions([onDay(boxed(MNQ_LINE))])).toEqual([['new', null]])
  })

  it('an entry saved as a trade before the fix, whose words tell a setup he did not take, is not filled either', () => {
    for (const text of NOT_TAKEN) {
      const before = onDay({ ...typed(text), data: elsewhere(typed(text)).data })
      expect(before.data.missed, text).toBe(false)
      expect(actions([before]), text).toEqual([['new', null]])
    }
  })

  it('after "I took it" it is a thought in the trade he was in, when the market is that trade’s', () => {
    const took = (text: string): Entry => {
      const entry = onDay(boxed(text))
      return { ...entry, data: takenAfterAll(entry.data, importing()) }
    }
    expect(actions([took(NOT_TAKEN[0]!)])).toEqual([['fills', 'box-1']])
    // The MNQ line names another market: still not the MES short.
    expect(actions([took(MNQ_LINE)])).toEqual([['new', null]])
  })

  it('a thought in the trade, and words that only look like a missed setup, get its numbers exactly as before', () => {
    expect(actions([onDay(boxed('holding it, stop under the fvg, feels good'))])).toEqual([['fills', 'box-1']])
    expect(actions([onDay(boxed('missed my alarm'))])).toEqual([['fills', 'box-1']])
    // Typed between trades or after the grace minute: no trade's.
    expect(actions([onDay(boxed('missed my alarm', at(50)))])).toEqual([['new', null]])
  })
})

describe('the day reader makes no trade of a setup he did not take', () => {
  const context: DayContext = { day: DAY, zone: 'America/New_York', offsets: [-300, -360], instrument: 'MES', config: journal() }
  const made = (text: string) => readDay(text, [], context).made.map((trade) => [trade.direction, trade.entry, trade.exit])

  it('passed on, sat out, skipped, and a "didnt take it" that points back: no trade, the words go to the day', () => {
    for (const text of ['passed on the long at 7400', 'sat out the london long at 7390', 'skipped the short at 6890', 'saw a long at 7390 but passed on it', 'the judas short at 6890, didnt take it', 'short at 6890 on the 5m, didnt take that one', 'saw a long at 7390 and sat it out', ...NOT_TAKEN]) {
      const reading = readDay(text, [], context)
      expect(reading.made, text).toEqual([])
      expect(reading.pieces.map((piece) => piece.to.type), text).toEqual(['day'])
      const plan = planDay(reading, text, { entries: [], dayRecord: null, config: journal(), context }, { now: NOW, newId: counter().newId, speller })
      expect(plan.counts.made, text).toBe(0)
      expect(plan.create.map((data) => data.kind), text).toEqual(['day'])
    }
  })

  it('keeps the trades he took around them, with their numbers', () => {
    expect(made('took a long at 6884.50 9:50, sold 6889.25, then saw a short at 6890 but passed on it')).toEqual([['long', 688450, 688925]])
    expect(made('took a long at 6884.50 9:50, sold 6889.25. passed on the short at 6890')).toEqual([['long', 688450, 688925]])
    expect(made('sat out the london long. took a long at 6884.50 9:50, sold 6889.25')).toEqual([['long', 688450, 688925]])
    // The copier skipped an account: the trade is his all the same.
    expect(made('short 6890 out 6880, the copier skipped it')).toEqual([['short', 689000, 688000]])
    expect(made('the copier skipped the short at 6890 on PA2, out 6880')).toEqual([['short', 689000, 688000]])
  })
})
