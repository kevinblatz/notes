/**
 * A setup he saw and did not take, typed into the quick box (DAY.md 5.6): "missed the short off the
 * eqh sweep, didnt take it", "wanted to short 6890 but didnt take it", "sat out the london long".
 * It is kept as a missed setup, never as a trade, and an import never gives it the numbers of a
 * trade that was open when he typed it, not even an MNQ line typed during an MES trade. "I took it"
 * makes it a trade after all. Words that only look like it ("missed my alarm") stay a thought, as
 * before, and real trade lines read exactly as before. The day reader makes no trade of such words
 * either. A review of this fix pinned both ways of going wrong with its own lines: words of a trade
 * he is in or took, or of an account that did not take it, are his trade's; every way he says he let
 * one go is not. Made-up words and synthetic fills only.
 */
import { describe, expect, it } from 'vitest'
import { dayTradesFor, planDay, readDay, type DayContext } from '@shared/trades/dayreader'
import { defaultJournalConfig } from '@shared/trades/defaults'
import { planImport } from '@shared/trades/import/plan'
import type { FileFill, ParsedFile, PlanOptions } from '@shared/trades/import/types'
import { newEntryData, setByHand } from '@shared/trades/reader/apply'
import { readerContext } from '@shared/trades/reader/context'
import { MISSED_KEY, readEntry } from '@shared/trades/reader/read'
import { isSaidOnly, outcomeOf } from '@shared/trades/math'
import type { Entry, EntryData, JournalConfig } from '@shared/trades/types'
import { planQuickReading, planReading, takenAfterAll, tookIt } from '../../../src/renderer/src/trades/box/reading'
import { AFTER_A_LOSS, BESIDE, CUES, IN_THE_TRADE, NO_PASS, STILL_HIS } from '../reading/passes'
import { CORPUS, SAMPLE_NOTE } from './corpus'
import { journal } from './fixtures'
import { PLAIN, speller } from './harness'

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
  'missed the judas swing',
  // Skipped, said as he says it: the skip is his.
  'skipped the short off the eqh sweep',
  'saw the short but skipped it',
  'skipped the 9:50 short',
  'skipped it',
  // Every other way he says he let it go.
  'skipped the short at 7412',
  'skipped that one',
  'skipped the setup',
  'never took the short',
  'did not enter the long at 7412',
  'did not get in the short',
  'never got in',
  'never got in on the short at 7412',
  'sat that one out',
  'passed on that',
  'passed on that one',
  'saw a short at 7412 and didnt pull the trigger',
  'wanted to short 7412 but didnt',
  'wanted to short 7412 but chickened out',
  'wanted to long the fvg but hesitated',
  'wanted to short but was scared'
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
    // The corpus paragraphs that are all about a trade not taken ("didnt trade today", "saw a short on es at 6120 at
    // 10:05 but passed on it"), named here: what the reader decides is never what decides which are left out.
    const KEPT = ['T7', 'T14', 'T16', 'T24', 'T44', 'T48', 'H3', 'V13', 'V17', 'V19', 'N4', 'N12', 'M10', 'Q16', 'F5', 'F6', 'F7', 'F8']
    const texts = [...TRADE_LINES.map((text) => ({ id: null, text })), { id: null, text: SAMPLE_NOTE }, ...CORPUS.map((item) => ({ id: item.name.split(' ')[0]!, text: item.text }))]
    const kept: string[] = []
    let compared = 0
    for (const { id, text } of texts) {
      const entry = typed(text)
      const plan = quick(entry)
      const before = elsewhere(entry)
      if (id !== null && KEPT.includes(id)) {
        // A paragraph that is all about a trade not taken: kept so, and nothing else differs.
        expect(plan.data.missed, text).toBe(true)
        const { [MISSED_KEY]: _spans, ...spans } = plan.data.reader.spans
        const { missed: _origin, ...origins } = plan.data.origins
        expect({ ...plan.data, missed: false, origins, reader: { ...plan.data.reader, applied: plan.data.reader.applied.filter((key) => key !== MISSED_KEY), spans } }, text).toEqual(before.data)
        kept.push(id)
        continue
      }
      expect(plan.data, text).toEqual(before.data)
      expect(plan.offers, text).toEqual(before.offers)
      expect(plan.filled, text).toEqual(before.filled)
      compared++
    }
    expect(kept).toEqual(KEPT)
    expect(compared).toBe(TRADE_LINES.length + 1 + CORPUS.length - KEPT.length)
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
    // How he felt stays; the words are not read as not taken again, however often they are read. Read again, they
    // are his trade's: the short off the eqh sweep is filled, and read once more, nothing changes.
    expect(took.states.map((state) => state.id)).toEqual(['fearful'])
    const again = quick({ id: 'box-1', data: took })
    expect(again.data).toMatchObject({ missed: false, direction: 'short' })
    expect(again.data.confluences.map((item) => item.id)).toEqual(['eqh', 'sweep'])
    expect(again.data.reader.dismissed).toEqual([MISSED_KEY])
    expect(again.offers.map((offer) => offer.key)).not.toContain(MISSED_KEY)
    expect(quick({ id: 'box-1', data: again.data }).fills).toBe(false)
    expect(elsewhere({ id: 'box-1', data: took }).offers.map((offer) => offer.key)).not.toContain(MISSED_KEY)
  })

  it('changes nothing on a trade, and turns down a "did not take it" set by hand too', () => {
    const trade = typed('short 6890 stop 6895').data
    expect(takenAfterAll(trade, config)).toBe(trade)
    const byHand: EntryData = { ...trade, missed: true }
    expect(takenAfterAll(byHand, config)).toMatchObject({ missed: false, reader: { dismissed: [MISSED_KEY] } })
  })
})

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

describe('an import never gives a setup he did not take the numbers of a trade that was open', () => {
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

  it('someone else’s trade, a tool’s, or one he only asks about, typed while his was open, is not his: the trade comes in new, the words stay', () => {
    for (const text of ['my cousin is short on this one haha', 'the indicator just shorted', 'our mentor sold it', 'did i even short this morning', 'on replay rn, short']) {
      const entry = onDay(boxed(text))
      expect(entry.data.entryPrice, text).toBe(null)
      expect(actions([entry]), text).toEqual([['new', null]])
    }
    // The same minute, words that are nobody else's: the trade he is in.
    for (const text of ['calm so far', 'short rn, feels fine', 'my cousin just called, back at the desk']) expect(actions([onDay(boxed(text))]), text).toEqual([['fills', 'box-1']])
  })
})

describe('the day reader makes no trade of a setup he did not take', () => {
  const context: DayContext = { day: DAY, zone: 'America/New_York', offsets: [-300, -360], instrument: 'MES', config: journal() }
  const made = (text: string) => readDay(text, [], context).made.map((trade) => [trade.direction, trade.entry, trade.exit])

  /** Of NOT_TAKEN, the lines that say no side, no level and nothing he saw: there is no setup to keep. */
  const SAYS_NOTHING = ['didnt take the trade bc of news', 'missed the judas swing', 'skipped it', 'skipped that one', 'skipped the setup', 'never got in', 'sat that one out', 'passed on that', 'passed on that one']

  it('passed on, sat out, skipped, and a "didnt take it" that points back: no trade, kept as a setup let go when it says which, else the words go to the day', () => {
    for (const text of SAYS_NOTHING) expect(NOT_TAKEN).toContain(text)
    for (const text of ['passed on the long at 7400', 'sat out the london long at 7390', 'skipped the short at 6890', 'saw a long at 7390 but passed on it', 'the judas short at 6890, didnt take it', 'short at 6890 on the 5m, didnt take that one', 'saw a long at 7390 and sat it out', ...NOT_TAKEN]) {
      const reading = readDay(text, [], context)
      expect(reading.made, text).toEqual([])
      const kept = !SAYS_NOTHING.includes(text)
      expect(reading.pieces.map((piece) => piece.to.type), text).toEqual([kept ? 'passed' : 'day'])
      const plan = planDay(reading, text, { entries: [], dayRecord: null, config: journal(), context }, { now: NOW, newId: counter().newId, speller })
      expect(plan.counts, text).toMatchObject({ made: 0, onTrades: 0, passed: kept ? 1 : 0 })
      expect(plan.create.map((data) => [data.kind, data.missed]), text).toEqual(kept ? [['trade', true], ['day', false]] : [['day', false]])
      // A setup let go is no trade: no Out, no result, no size, no account, no rule.
      if (kept) expect(plan.create[0], text).toMatchObject({ exitPrice: null, resultPoints: null, outcome: null, contracts: null, legs: [], rules: [], rawText: text })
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

describe('the review of this fix: words of a trade he is in, or of someone else, are his trade', () => {
  /** Thoughts in the MES short he is in, typed at 10:12 beside a not-taken cue: the cue is about that trade. */
  const IN_TRADE = [
    'missed the first entry, in on the retest',
    'missed the entry by a tick, got in on the next candle',
    'didnt take the first entry, waited for the retest and got in',
    'missed the add at 7415, still holding',
    'sat out the first leg, in now',
    'im in, missed the retest entry',
    'took partials, missed the runner',
    'out too early, missed the rest of the move',
    'got filled late, missed the 7410 entry by 2 ticks',
    'missed the fill, entered on the next candle',
    'didnt get in on the first push, got the second',
    'in it now, missed the first entry but got the second',
    'missed the better fill by 2 ticks'
  ]
  /** Who did not take it, missed or skipped is an account, the copier, price or the market: not he. */
  const NOT_HIS = [
    'PA2 didnt take it', 'pa 2 didnt take it', 'eval 2 didnt take it', 'my apex didnt take it', 'one account didnt take it', 'the copier skipped it', 'skipped it on PA2',
    'price skipped the fvg', 'the market skipped the fvg', 'es skipped the fvg and ran', 'skipped over the fvg', 'price missed my tp by 2 ticks', 'price missed the fvg', 'es missed the pdh by a tick',
    'skipped the be move, letting it run', 'skipped the first fvg and took the second'
  ]
  /** A regret is as often about the trade he is in: a thought, as before (no "should have shorted" cue). */
  const REGRETS = ['should have shorted higher', 'shouldve shorted the eqh sweep instead of chasing', 'should have shorted the first push, oh well', 'wouldve shorted at 7415 if i was patient', 'would have shorted 7412', 'wouldve shorted the eqh sweep', 'should have shorted 7412', 'should have shorted the eqh sweep']

  it('is never kept as a missed setup, and the import gives it the trade he was in', () => {
    for (const text of [...IN_TRADE, ...NOT_HIS, ...REGRETS]) {
      expect(boxed(text).data.missed, text).toBe(false)
      expect(actions([onDay(boxed(text))]), text).toEqual([['fills', 'box-1']])
    }
  })

  it('the trade told before "PA2 didnt take it" is read in the quick box, as the day reader reads it', () => {
    for (const text of ['short 7412 out 7400, PA2 didnt take it', 'short 7412 out 7400 but PA2 didnt take it', 'short 7412 out 7400, one account passed on it lol', 'short 7412 out 7400, the copier skipped it']) {
      expect(boxed(text).data, text).toMatchObject({ missed: false, direction: 'short', entryPrice: 741200, exitPrice: 740000 })
    }
  })

  it('an account on his list that did not take it, by name, number or firm, is no setup he let go', () => {
    const own = journal()
    for (const text of ['PA 1 didnt take it', 'pa1 didnt take it', 'eval 2 didnt take it', 'topstep didnt take it', 'skipped PA 1']) {
      const entry: Entry = { ...typed(text), data: { ...newEntryData(DURING, own, null, counter('new')), draft: false, rawText: text } }
      expect(planQuickReading(entry, own, [], speller, counter()).data.missed, text).toBe(false)
    }
  })

  it('a setup he really did not take stays one beside words that only look like a trade of his', () => {
    for (const text of ['missed the short, got the sweep but no mss', 'passed on the long, in on the next one if it sets up', 'didnt take the short, holding off till ny', 'sat out, holding cash till cpi', 'missed the long, never got in', 'missed the stop hunt long at 7400']) {
      expect(boxed(text).data.missed, text).toBe(true)
      expect(actions([onDay(boxed(text))]), text).toEqual([['new', null]])
    }
  })

  it('a trade the day box made of such words before this fix is not filled; the same numbers in words of a trade are', () => {
    const made = (text: string, entryMin: number | null = null): Entry => onDay({ ...typed(text), data: { ...elsewhere(typed(text)).data, instrument: 'MES', direction: 'short', entryPrice: 741200, entryMin } })
    for (const entry of [made('skipped the short at 7412'), made('skipped the 10:10 short at 7412', 610), made('did not enter the short at 7412'), made('never got in on the short at 7412')]) {
      expect(actions([entry]), entry.data.rawText).toEqual([['new', null]])
    }
    expect(actions([made('shorted 7412')])).toEqual([['fills', 'box-1']])
    expect(actions([made('shorted 7412 at 10:10', 610)])).toEqual([['fills', 'box-1']])
  })
})

describe('the review of this fix: the day reader, both ways', () => {
  const context: DayContext = { day: DAY, zone: 'America/New_York', offsets: [-300, -360], instrument: 'MES', config: journal() }
  const made = (text: string) => readDay(text, [], context).made.map((trade) => [trade.direction, trade.entry, trade.exit])

  it('an account, a firm or the copier that did not take it leaves his trade, with its numbers', () => {
    const TOLD: Array<[string, unknown[]]> = [
      ['short 7412 out 7400, PA2 didnt take it', ['short', 741200, 740000]],
      ['short 7412 out 7400 but PA2 didnt take it', ['short', 741200, 740000]],
      ['short 7412 out 7400 and PA2 didnt take it', ['short', 741200, 740000]],
      ['long 6884.50 out 6889.25, eval 2 didnt take it', ['long', 688450, 688925]],
      ['short 7412 out 7400, my second account didnt take it', ['short', 741200, 740000]],
      ['short 7412 out 7400, apex didnt take it tho', ['short', 741200, 740000]],
      ['short 7412 out 7400, PA2 skipped it', ['short', 741200, 740000]],
      ['short 7412 out 7400, one account passed on it lol', ['short', 741200, 740000]],
      ['short 7412 out 7400, the eval didnt take it', ['short', 741200, 740000]],
      ['short 7412 out 7400, tradesyncer didnt take it', ['short', 741200, 740000]],
      ['short 7412 out 7400, didnt take it on PA2', ['short', 741200, 740000]],
      ['short 7412 for +40, PA2 didnt take it', ['short', 741200, null]],
      ['PA2 skipped the short at 7412, out 7400', ['short', 741200, 740000]]
    ]
    for (const [text, trade] of TOLD) expect(made(text), text).toEqual([trade])
  })

  it('a setup let go before "and" and a trade he took after it: the trade is his, with its In', () => {
    const TOLD: Array<[string, unknown[]]> = [
      ['passed on the first and took the second at 7412, out 7400', [null, 741200, 740000]],
      ['skipped breakfast and shorted 7412, covered 7400', ['short', 741200, 740000]],
      ['skipped the first one and shorted the second at 7412, covered 7400', ['short', 741200, 740000]],
      ['sat out the open and shorted 7412 at 10:10, covered 7400', ['short', 741200, 740000]],
      ['stayed out of the open and took a short at 7412, out 7400', ['short', 741200, 740000]],
      ['skipped the first short and took the second at 7412, out 7400', [null, 741200, 740000]],
      ['missed the first and shorted 7412, covered 7400', ['short', 741200, 740000]]
    ]
    for (const [text, trade] of TOLD) expect(made(text), text).toEqual([trade])
  })

  it('a "passed" after a trade, its result, an account or a time lets nothing go', () => {
    expect(made('long 6884.50 out 6889.25 +$500, passed!!')).toEqual([['long', 688450, 688925]])
    expect(made('long 6884.50 out 6889.25 for +500 and passed')).toEqual([['long', 688450, 688925]])
    expect(made('long 6884.50 out 6889.25, i passed')).toEqual([['long', 688450, 688925]])
    expect(made('short 7412 out 7400, eval passed')).toEqual([['short', 741200, 740000]])
    expect(made('short 7412 out 7400, 30 min passed')).toEqual([['short', 741200, 740000]])
  })

  it('makes no trade of a setup let go, a wish or a regret, however it is joined', () => {
    for (const text of [
      'saw a short at 6890, got scared and didnt take it', 'the judas short at 6890, hesitated and passed on it', 'saw a short at 6890, chickened out and didnt take it',
      'short setup at 6890, too far from my entry and passed on it', 'short at 6890 on the 5m, wasnt sure and skipped it', 'saw a long at 7390, felt off and passed on it',
      'never got in on the short at 7412', 'saw a short at 7412, passed', 'b signal fired at 7412 but i passed', 'saw a short at 7412 and didnt pull the trigger',
      'should have shorted 7412 and covered at 7390', 'wouldve shorted the eqh sweep at 7412 and covered 7390, easy 22 pts', 'if i shorted 7412 and covered 7390 it would be +22',
      'was going to short 7412 and covered 7390 on sim', 'thought about shorting 7412 and covered 7390 on replay', 'passed on the long at 7390 and the short at 7412',
      'skipped the long at 7390 and went to lunch'
    ]) expect(made(text), text).toEqual([])
  })
})

describe('the review of this fix: a setup let go after a trade is no part of it, a word on the trade stays on it', () => {
  const own = importing()
  const context: DayContext = { day: DAY, zone: 'America/New_York', offsets: [-300, -360], instrument: 'MES', config: own }
  /** The file's MES short, imported: on the day before he writes it up. */
  const imported: Entry = { id: 'imp', revision: 1, createdAt: NOW, updatedAt: NOW, deletedAt: null, data: planImport([short()], { entries: [], config: own }, options()).entries[0]!.data }
  const read = (text: string) => readDay(text, dayTradesFor([imported], DAY, own), context)

  it('the sentence of a setup let go is kept apart from the trade, with how he felt about it', () => {
    const text = 'shorted 7412 at 10:10, stopped at 7421.25. skipped the long at 7400 after, was scared'
    const reading = read(text)
    expect(reading.pieces.map((piece) => [piece.to.type, piece.text.trim()])).toEqual([['trade', 'shorted 7412 at 10:10, stopped at 7421.25.'], ['passed', 'skipped the long at 7400 after, was scared']])
    const plan = planDay(reading, text, { entries: [imported], dayRecord: null, config: own, context }, { now: NOW, newId: counter('p').newId, speller })
    expect(plan.update.find((item) => item.id === 'imp')?.data.states).toEqual([])
    expect(plan.create.filter((data) => data.kind === 'trade').map((data) => [data.missed, data.direction, data.entryPrice, data.states.map((state) => state.id)])).toEqual([[true, 'long', 740_000, ['fearful']]])
    for (const other of ['shorted 7412 at 10:10, covered 7400. missed the long after, was scared to take it', 'shorted 7412 at 10:10, covered 7400. passed on the long at 7395']) {
      expect(read(other).pieces.at(-1)?.to.type, other).toBe('passed')
    }
  })

  it('a word on the trade he just told stays with it', () => {
    for (const text of ['missed the runner, was mad', 'missed my target by 2 ticks', 'didnt take partials, gave it all back', 'missed the rest of the move, exited too early', 'skipped my checklist on that one, felt rushed']) {
      const told = `shorted 7412 at 10:10, covered 7400. ${text}`
      expect(read(told).pieces.map((piece) => piece.to.type), told).not.toContain('day')
    }
  })
})

describe('the review of this fix: "I took it" on the trade page, and what the import says', () => {
  /** Saved before the quick box kept such words: a trade, its words offering "Did not take it" on its page. */
  const before = (text: string): Entry => onDay({ ...typed(text), data: elsewhere(typed(text)).data })
  const plan = (entries: Entry[]) => planImport([short()], { entries, config: importing() }, options())

  it('says why the trade was not given to his line, and "I took it" gives it, though the flag was off', () => {
    const text = 'missed the short off the eqh sweep, didnt take it'
    const old = before(text)
    expect(old.data.missed).toBe(false)
    const first = plan([old])
    expect(first.entries.map((item) => [item.action, item.entryId])).toEqual([['new', null]])
    expect(first.warnings).toContain(`Your line '${text}' (10:12) reads as a setup you did not take, so the 10:10 MES short was not given to it. If you took it, open it and choose I took it.`)
    // The trade page's "I took it" (the "Taken or not" menu, the bar's "Didn’t take it" turned off).
    const took = tookIt(old.data, config)
    expect(took).toMatchObject({ missed: false, reader: { dismissed: [MISSED_KEY] } })
    expect(actions([{ ...old, data: took }])).toEqual([['fills', 'box-1']])
    expect(plan([{ ...old, data: took }]).warnings.filter((warning) => warning.startsWith('Your line'))).toEqual([])
    // Chosen again, nothing changes.
    expect(tookIt(took, config)).toBe(took)
    // Kept as missed by the quick box, or set by hand: the reading is turned down all the same.
    expect(tookIt(boxed(text).data, config)).toMatchObject({ missed: false, reader: { dismissed: [MISSED_KEY] } })
    expect(tookIt(setByHand(old.data, 'missed', true, config), config)).toMatchObject({ missed: false, reader: { dismissed: [MISSED_KEY] } })
  })

  it('says nothing when the line was kept as missed (the box said so), or reads as his trade', () => {
    const quiet = (entry: Entry) => plan([entry]).warnings.filter((warning) => warning.startsWith('Your line'))
    expect(quiet(onDay(boxed(NOT_TAKEN[0]!)))).toEqual([])
    expect(quiet(before('took partials, missed the runner'))).toEqual([])
    expect(quiet(before('missed my alarm'))).toEqual([])
  })

  it('a trade an import gave such words before this fix: said once, and nothing is changed', () => {
    for (const text of ['missed the short off the eqh sweep, didnt take it', 'sat out the london long']) {
      const old = before(text)
      // What an import did before this fix: the open trade's numbers came to his words.
      const filled = plan([{ ...old, data: { ...old.data, rawText: '' } }]).entries[0]!
      expect(filled.action, text).toBe('fills')
      const bugged: Entry = { ...old, data: { ...filled.data, rawText: text } }
      const again = plan([bugged])
      expect(again.entries.map((item) => [item.action, item.entryId]), text).toEqual([['same', 'box-1']])
      expect(again.entries[0]!.data, text).toBe(bugged.data)
      expect(again.warnings.filter((warning) => warning.startsWith('Your words')), text).toEqual(['Your words on the 10:10 MES short read as a setup you did not take. The trade stays as it is. If they are about another setup, move them to an entry of their own.'])
      // Once he said he took it, or for a thought in the trade, nothing is said.
      expect(plan([{ ...bugged, data: tookIt(bugged.data, config) }]).warnings.filter((warning) => warning.startsWith('Your words')), text).toEqual([])
    }
    const thought = before('took partials, missed the runner')
    const kept = plan([{ ...thought, data: { ...plan([thought]).entries[0]!.data } }])
    expect(kept.warnings.filter((warning) => warning.startsWith('Your words'))).toEqual([])
  })
})

describe('the review of this fix: words that name only another market', () => {
  it('are not about the MES trade, look-alikes too (decided: Astra’s rule over the review’s "as before")', () => {
    // The review asked that "missed my alarm, nq gapped down" get the open MES short's numbers as it used to (a look-alike,
    // no setup). Astra's rule decides: words that name only another market are not about this trade, whatever they say of
    // it, so it stays unmatched, as "nq gapped down" and "watching MNQ" do (import/plan.ts nameIt).
    for (const text of ['missed my alarm, nq gapped down', 'missed lunch, mnq ripping', 'nq gapped down']) expect(actions([onDay(boxed(text))]), text).toEqual([['new', null]])
    for (const text of ['missed my alarm, es gapped down', 'missed my alarm', 'es gapped down']) expect(actions([onDay(boxed(text))]), text).toEqual([['fills', 'box-1']])
    // A setup not taken in another market is not the MES short, not even after "I took it".
    const mnq = onDay(boxed(MNQ_LINE))
    expect(actions([{ ...mnq, data: takenAfterAll(mnq.data, config) }])).toEqual([['new', null]])
  })
})

/** Q reads every way he says he let a setup go (tests/unit/reading/passes.ts): the quick box, the day box and the import, each cue. */
describe('every way he says he let one go, and the same words in a trade he took', () => {
  const context: DayContext = { day: DAY, zone: 'America/New_York', offsets: [-300, -360], instrument: 'MES', config: journal(), speller }
  const planOf = (text: string, entries: Entry[] = [], own = journal()) => {
    const reading = readDay(text, dayTradesFor(entries, DAY, own), { ...context, config: own })
    return { reading, plan: planDay(reading, text, { entries, dayRecord: null, config: own, context: { ...context, config: own } }, { now: NOW, newId: counter('d').newId, speller }) }
  }

  it.each(CUES.map((cue) => [cue.cue, cue] as const))('%s: kept as a missed setup by the quick box, with nothing of a trade on it', (_, cue) => {
    for (const { text } of cue.passed) {
      const plan = quick(typed(text))
      expect(plan.data, text).toMatchObject({ rawText: text, kind: 'trade', missed: true, direction: null, instrument: null, entryPrice: null, exitPrice: null, resultPoints: null, outcome: null, r: null, entryMin: null, legs: [], contracts: null })
      expect(plan.offers, text).toEqual([])
      expect(actions([onDay(boxed(text))]), text).toEqual([['new', null]])
    }
  })

  it.each(CUES.map((cue) => [cue.cue, cue] as const))('%s: in a trade he took it stays his trade, in both boxes', (_, cue) => {
    for (const text of cue.trades) {
      const side = /\blong\b/.test(text) ? 'long' : 'short'
      expect(notTakenOf(text)?.setup ?? false, text).toBe(false)
      const { missed, direction } = boxed(text).data
      expect([missed, direction], text).toEqual([false, side])
      const { reading, plan } = planOf(text)
      expect(reading.passed, text).toEqual([])
      expect(plan.create.filter((data) => data.kind === 'trade').map((data) => [data.missed, data.direction]), text).toEqual([[false, side]])
    }
  })

  it('his state of mind stays on the trade he took', () => {
    for (const { text, side, in: entered, out, felt } of IN_THE_TRADE) {
      const { data } = boxed(text)
      expect(data, text).toMatchObject({ missed: false, direction: side })
      if (entered !== undefined) expect(data.entryPrice, text).toBe(entered * 100)
      if (out !== undefined) expect(data.exitPrice, text).toBe(out * 100)
      if (felt !== undefined) expect(data.states.map((state) => state.id), text).toContain(felt)
    }
  })

  it('a trade told in the same breath keeps its numbers and its mistake, and the setup let go keeps its level', () => {
    for (const { text, passed, took, mistake } of BESIDE) {
      const [side, entered, out] = took
      const { data } = boxed(text)
      expect([data.missed, data.direction, data.entryPrice, data.exitPrice], text).toEqual([false, side, entered * 100, out === null ? null : out * 100])
      const { reading, plan } = planOf(text)
      expect(reading.passed.map((pass) => [pass.side, pass.price]), text).toEqual([[passed[0], passed[1] * 100]])
      const trades = plan.create.filter((made) => made.kind === 'trade')
      expect(trades.filter((made) => !made.missed).map((made) => [made.direction, made.entryPrice, made.exitPrice, made.mistakes.map((item) => item.id)]), text).toEqual([[side, entered * 100, out === null ? null : out * 100, mistake ? [mistake] : []]])
      expect(trades.filter((made) => made.missed).map((made) => made.mistakes), text).toEqual([[]])
    }
  })

  it('a loss before it is no result of it: "froze on the long after the last loss" is no losing trade', () => {
    for (const { text, side, price } of AFTER_A_LOSS) {
      expect(boxed(text).data, text).toMatchObject({ missed: true, outcome: null, direction: null, entryPrice: null, losers: null })
      const { reading } = planOf(text)
      expect([reading.made, reading.passed.map((pass) => [pass.side, pass.price])], text).toEqual([[], [[side, price! * 100]]])
    }
    // His own loss, with the loss before it told too, is his.
    expect(boxed('long 7303 out 7298 after the last loss, froze and let it hit').data).toMatchObject({ missed: false, outcome: 'loss', entryPrice: 730_300 })
  })

  it('a friend’s pass, or a limit he would have left by, leaves his trade as he told it', () => {
    for (const { text, side, in: entered, out } of STILL_HIS) {
      const own = [side, entered * 100, out === null ? null : out * 100]
      const { data } = boxed(text)
      expect([data.missed, data.direction, data.entryPrice, data.exitPrice], text).toEqual([false, ...own])
      const { reading } = planOf(text)
      expect([reading.passed, reading.made.map((made) => [made.direction, made.entry, made.exit])], text).toEqual([[], [own]])
    }
  })

  it('a limit with no side is of the setup he named with one, once', () => {
    for (const text of ['wanted the 7290 long, limit at 7290 never filled', 'liked the long at 7290 off the ob. had a limit at 7290.5, never filled']) {
      const { reading } = planOf(text)
      expect([reading.made, reading.passed.map((pass) => [pass.side, pass.price])], text).toEqual([[], [['long', 729_000]]])
    }
  })

  it('words that only hold a cue make no setup and no trade', () => {
    for (const text of NO_PASS) {
      expect(boxed(text).data.missed, text).toBe(false)
      expect(planOf(text).plan.create.map((data) => data.kind), text).toEqual(['day'])
    }
  })

  it.each(CUES.map((cue) => [cue.cue, cue] as const))('%s: kept by the day box as a missed setup, with only what he said', (_, cue) => {
    for (const { text, side, price } of cue.passed) {
      const { reading, plan } = planOf(text)
      expect(reading.made, text).toEqual([])
      expect(plan.counts, text).toMatchObject({ made: 0, onTrades: 0, passed: 1 })
      const [kept, day, ...more] = plan.create
      expect(more, text).toEqual([])
      expect(day!.kind, text).toBe('day')
      expect(kept, text).toMatchObject({ kind: 'trade', missed: true, draft: false, day: DAY, direction: side, entryPrice: price === undefined ? null : price * 100, exitPrice: null, stopPrice: null, targetPrice: null, resultPoints: null, outcome: null, r: null, exitMin: null, contracts: null, legs: [], rules: [] })
      expect(kept!.rawText, text).toBe(text)
    }
  })
})

describe('the day box keeps a setup he passed on beside his trades', () => {
  const own = importing()
  const context: DayContext = { day: DAY, zone: 'America/New_York', offsets: [-300, -360], instrument: 'MES', config: own, speller }
  const imported: Entry = { id: 'imp', revision: 1, createdAt: NOW, updatedAt: NOW, deletedAt: null, data: planImport([short()], { entries: [], config: own }, options()).entries[0]!.data }
  const passed = (id: string, patch: Partial<EntryData>): Entry => ({ id, revision: 1, createdAt: NOW, updatedAt: NOW, deletedAt: null, data: { ...newEntryData(NOW, own, null, counter('pass')), draft: false, day: DAY, instrument: 'MES', missed: true, legs: [], contracts: null, origins: {}, rawText: 'froze on it', ...patch } })
  const plan = (text: string, entries: Entry[]) => {
    const reading = readDay(text, dayTradesFor(entries, DAY, own), context)
    return { reading, plan: planDay(reading, text, { entries, dayRecord: null, config: own, context }, { now: NOW, newId: counter('b').newId, speller }) }
  }

  it('its words leave the trade told before it, and the trade told after keeps its own', () => {
    const text = 'shorted 7412 at 10:10, stopped at 7421.25. then froze on a long at 7418, it went 15 without me. long 7430 at 10:40 out 7436'
    const { reading, plan: result } = plan(text, [imported])
    expect(reading.pieces.map((piece) => [piece.to.type, piece.text])).toEqual([
      ['trade', 'shorted 7412 at 10:10, stopped at 7421.25.'], ['passed', 'then froze on a long at 7418, it went 15 without me.'], ['new', 'long 7430 at 10:40 out 7436']
    ])
    expect(result.counts).toMatchObject({ onTrades: 1, made: 1, passed: 1, toDay: false })
    expect(result.create.filter((data) => data.kind === 'trade').map((data) => [data.missed, data.direction, data.entryPrice, data.exitPrice])).toEqual([[true, 'long', 741_800, null], [false, 'long', 743_000, 743_600]])
    expect(result.update.find((item) => item.id === 'imp')!.data.states).toEqual([])
  })

  it('a pass and a later trade at nearly its price stay two', () => {
    const { reading } = plan('passed on the 7331 short this morning. short mes 7330.25 at 1006 out 7322', [])
    expect(reading.passed.map((pass) => [pass.side, pass.price])).toEqual([['short', 733_100]])
    expect(reading.made.map((made) => [made.direction, made.entry, made.exit])).toEqual([['short', 733_025, 732_200]])
  })

  it('a setup he passed on that is already on the day is no trade to the reader: it takes no In, no Out and no result', () => {
    const waiting = passed('p1', { direction: 'short', entryPrice: 730_200 })
    for (const text of ['short 7302.25 at 940 out 7295, 2 mes', 'took the short finally, 7303 to 7296']) {
      const { reading, plan: result } = plan(text, [waiting])
      expect(reading.pieces.map((piece) => piece.to.type), text).toEqual(['new'])
      expect(result.update, text).toEqual([])
      expect(result.create[0], text).toMatchObject({ missed: false, direction: 'short' })
      expect(reading.silent, text).toEqual([])
    }
  })

  it('told again, it takes the words and stays one', () => {
    const waiting = passed('p1', { direction: 'short', entryPrice: 730_200 })
    const { reading, plan: result } = plan('still mad i skipped that short at 7302', [waiting])
    expect(reading.pieces.map((piece) => piece.to)).toEqual([{ type: 'trade', id: 'p1' }])
    expect(result.create.map((data) => data.kind)).toEqual(['day'])
    expect(result.update.map((item) => [item.id, item.data.missed, item.data.exitPrice])).toEqual([['p1', true, null]])
    expect(result.counts).toMatchObject({ onTrades: 0, made: 0, passed: 1 })
    // Another level is another setup.
    expect(plan('froze on that short at 7340', [waiting]).plan.create.filter((data) => data.kind === 'trade').map((data) => data.entryPrice)).toEqual([734_000])
  })

  it('counts in no figure, and carries no result however well it went', () => {
    const { plan: result } = plan('froze on that short at 7340, it ran 20 and hit my target', [])
    const [kept] = result.create
    expect(kept).toMatchObject({ missed: true, outcome: null, resultPoints: null, exitPrice: null, targetPrice: null, r: null, legs: [] })
    expect(outcomeOf(kept!, PLAIN)).toBeNull()
    expect(isSaidOnly(kept!)).toBe(false)
  })

  it('knows nothing of later trades: a write-up read before and after more trades came in keeps the same pass', () => {
    const text = 'froze on the long at 7418 at 10:20'
    const first = plan(text, []).reading.passed
    expect(first.map((pass) => [pass.side, pass.price, pass.minute])).toEqual([['long', 741_800, 620]])
    expect(plan(text, [imported]).reading.passed).toEqual(first)
  })
})
