/**
 * What his words are about, and so what an import may give them (Astra's review of Q 0.8.1). A line
 * is a trade of his only when its words tell his own execution: took, entered, shorted, longed,
 * bought, sold, filled, got in, or the position he is in. A setup he saw and did not take stays a
 * missed setup ("skipped MNQ long", "MES short 6915.5. I didn’t take it."), an observation stays one
 * ("watching MNQ", "eyeing the NQ short"), and managing the trade he was in is that trade ("missed my
 * exit on the MES short"). An import gives his words a trade only when they can be about it: a
 * market they name is of its family, a side they name is its side, whatever is said of them. Both
 * readers (the quick box's and the day's) read the same not-taken words. Made-up words; the file is
 * the synthetic four-account Tradesyncer day of the acceptance tests, with an MES short open from
 * 8:44 to 8:47 CT (in at 6915.50), and his lines are logged at 8:45 CT.
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { dayTradesFor, readDay } from '@shared/trades/dayreader'
import { defaultJournalConfig } from '@shared/trades/defaults'
import { newAccountsFor, parseFile, planImport } from '@shared/trades/import'
import { newEntryData, setByHand } from '@shared/trades/reader/apply'
import { readerContext } from '@shared/trades/reader/context'
import * as LX from '@shared/trades/reader/lexicon'
import { MISSED_KEY, readEntry } from '@shared/trades/reader/read'
import type { Entry, EntryData } from '@shared/trades/types'
import { planQuickReading, planReading, takenAfterAll, takenAndRead, tookIt } from '../../../src/renderer/src/trades/box/reading'
import { CUES } from '../reading/passes'
import { speller } from './harness'

const ZONE = 'America/Chicago'
const NOW = Date.parse('2026-11-18T20:00:00Z')
/** 8:45 CT, while the file's MES short (8:44 to 8:47, in at 6915.50) is open. */
const AT = Date.parse('2026-11-18T14:45:00Z')
/** 8:44 CT, the short's In. */
const SHORT_IN = 524
const config = defaultJournalConfig(ZONE, NOW)
let serial = 0
const newId = (): string => `made-${++serial}`
const parsed = parseFile(readFileSync(resolve(__dirname, '../../fixtures/tradesyncer/day-four-accounts.csv'), 'utf8'), { name: 'orders_history_1.csv', zone: ZONE })
if ('error' in parsed) throw new Error(parsed.error)
const file = parsed
config.accounts = newAccountsFor(file.accounts, config, { newId })

/** His words the moment after Enter in the quick box: saved as today's entry, nothing read yet (at 8:45 CT, or `at`). */
function typed(rawText: string, at = AT): Entry {
  return { id: `box-${++serial}`, revision: 1, createdAt: at, updatedAt: at, deletedAt: null, data: { ...newEntryData(at, config, null, { newId }), draft: false, rawText } }
}
/** The entry as the quick box leaves it once his words are read (with the journal before it: `history`). */
function box(rawText: string, at = AT, history: Entry[] = []): Entry {
  const entry = typed(rawText, at)
  return { ...entry, data: planQuickReading(entry, config, history, speller, { newId }).data }
}
/** What an import of the file makes of this one entry of his: the trade it fills, if any. */
const match = (entry: Entry) => planImport([file], { entries: [entry], config }, { newId, now: NOW }).entries.find((item) => item.entryId === entry.id)
/** The trades the day reader makes of a write-up. */
const day = (text: string) => readDay(text, [], { day: '2026-11-18', zone: ZONE, offsets: [-300, -360], instrument: 'MES', config }).made.map((trade) => [trade.direction, trade.entry, trade.exit])
/** Nothing of a trade filled. */
const NO_TRADE: Partial<EntryData> = { instrument: null, direction: null, entryPrice: null, entryMin: null }

describe('a setup he saw and did not take, however he says it, is kept as one and given no trade', () => {
  it.each([
    'skipped MNQ long', 'skipped the NQ long', 'Skipped the MES long at 6920', 'skipped the es long',
    'Never took the MNQ long', 'never took the nq long', 'never entered the MES long', 'never got in on the ES long',
    'did not take the MNQ long', "didn't take the NQ long", 'didn’t take the MES long', 'didnt take the es long'
  ])('%s', (text) => {
    const entry = box(text)
    expect(entry.data).toMatchObject({ missed: true, ...NO_TRADE })
    expect(match(entry)).toBeUndefined()
    expect(day(text)).toEqual([])
  })

  it('a bare skip says what was skipped: "skipped breakfast" is no setup, and a skip that is not his is none of his', () => {
    for (const text of ['skipped breakfast', 'skipped breakfast lol', 'price skipped the fvg', 'es skipped the fvg and ran', 'skipped over the fvg', 'the copier skipped it']) {
      const entry = box(text)
      expect(entry.data.missed, text).toBe(false)
      expect(match(entry)?.data, text).toMatchObject({ instrument: 'MES', direction: 'short' })
    }
  })

  it('the copier skipped one account: the trade is his all the same', () => {
    for (const text of ['the copier skipped the short on PA2', 'The copier skipped the MES short on PA2', 'copier skipped pa2 on the mes short']) {
      const entry = box(text)
      expect(entry.data.missed, text).toBe(false)
      expect(match(entry)?.data, text).toMatchObject({ instrument: 'MES', direction: 'short', entryMin: SHORT_IN })
    }
    expect(day('the copier skipped the short at 6915.50 on PA2')).toEqual([['short', 691550, null]])
  })
})

describe('"I didn’t take it" in the next sentence points back at the setup told just before', () => {
  it.each([
    'MES short 6915.5. I didn’t take it.', "MES short 6915.5. I didn't take it.", 'mes short 6915.5. i didnt take it', 'MES short 6915.5. Didnt take it',
    'MNQ long 21450. Didn’t take it.', 'NQ long 21450. Never took it.', 'ES short 6915.5. Skipped it.', 'Saw MES short 6915.5. Passed on that one.', 'saw es short 6915.5. passed on it'
  ])('%s: a missed setup, no fill, no trade in the day', (text) => {
    const entry = box(text)
    expect(entry.data).toMatchObject({ missed: true, ...NO_TRADE })
    expect(match(entry)).toBeUndefined()
    expect(day(text)).toEqual([])
  })

  it('never past a trade he took: "Took the MES short at 6915.50. Didn\'t take the NQ one." is his short', () => {
    for (const text of ["Took the MES short at 6915.50. Didn't take the NQ one.", 'Took the MES short at 6915.50. Didn’t take it.', 'shorted mes 6915.5. didnt take the nq long', 'Shorted MES 6915.5. Never took the MNQ long.']) {
      const entry = box(text)
      expect(entry.data, text).toMatchObject({ missed: false, instrument: 'MES', direction: 'short', entryPrice: 691550 })
      expect(match(entry)?.data, text).toMatchObject({ instrument: 'MES', direction: 'short', entryMin: SHORT_IN })
      expect(day(text), text).toEqual([['short', 691550, null]])
    }
  })

  it('"took a look" is no trade he took: it points back past it', () => {
    for (const text of ['I took a look at the MES short at 6915.5. Didn’t take it.', 'took a quick look at the mes short 6915.5, didnt take it']) {
      expect(box(text).data, text).toMatchObject({ missed: true, ...NO_TRADE })
      expect(day(text), text).toEqual([])
    }
  })

  it('only one sentence back: a sentence between keeps the trade told before it', () => {
    expect(box('MES short 6915.5. Lunch was good. Didnt take it.').data).toMatchObject({ missed: false, instrument: 'MES', direction: 'short', entryPrice: 691550 })
    expect(day('MES short 6915.5. Lunch was good. Didnt take it.')).toEqual([['short', 691550, null]])
  })

  it('but where that sentence says he was scared, it is one breath, and he was not in it', () => {
    for (const text of ['MES short 6915.5. Was scared. Didnt take it.', 'mes short 6915.5 too scared', 'mes short 6915.5, froze']) {
      expect(box(text).data, text).toMatchObject({ missed: true, ...NO_TRADE })
      expect(day(text), text).toEqual([])
    }
    for (const text of ['MES short 6915.5, scared, out 6912', 'mes short 6915.5, chickened out at 6912']) {
      expect(box(text).data, text).toMatchObject({ missed: false, direction: 'short', entryPrice: 691550, exitPrice: 691200 })
      expect(day(text), text).toEqual([['short', 691550, 691200]])
    }
  })
})

describe('a line with a trade he took and a setup he passed on: the trade is his, the other market and side are not', () => {
  it.each([
    'I took the MES short at 6915.50, then saw a MNQ long but passed on it',
    'i took the mes short at 6915.50 then saw an nq long but passed on it',
    'took the ES short at 6915.5, saw a MNQ long after but didnt take it',
    'shorted MES 6915.5 and saw a NQ long, passed on it'
  ])('%s', (text) => {
    const quick = planQuickReading(typed(text), config, [], speller, { newId })
    expect(quick.data).toMatchObject({ missed: false, direction: 'short', entryPrice: 691550 })
    expect(['MES', 'ES']).toContain(quick.data.instrument)
    // No "MES or MNQ?" and no "long or short?" left to ask, in the box or on the trade page.
    const page = planReading(typed(text), config, [], speller, { newId })
    for (const offers of [quick.offers, page.offers]) expect(offers.filter((offer) => offer.suggestion.field === 'instrument' || offer.suggestion.field === 'direction')).toEqual([])
    expect(match({ ...typed(text), data: quick.data })?.data).toMatchObject({ instrument: 'MES', direction: 'short', entryMin: SHORT_IN })
    expect(day(text)).toEqual([['short', 691550, null]])
  })
})

describe('managing the trade he was in is that trade, never a setup he missed', () => {
  it.each(['missed my exit on the MES short', 'Missed my TP on the MES short', 'missing the target on the mes short', 'missed my target by 2 ticks on the ES short', 'missed the be stop on the MES short', 'missed my partials on the MES short'])('%s', (text) => {
    const entry = box(text)
    expect(entry.data).toMatchObject({ missed: false, direction: 'short' })
    expect(match(entry)?.data).toMatchObject({ instrument: 'MES', direction: 'short', entryMin: SHORT_IN })
  })

  it('a missed entry, fill, move or setup is still one not taken', () => {
    for (const text of ['missed my entry on the MES long', 'missed the entry on the mes long', 'missed the fill on the MNQ long', 'missed the move', 'missed the stop hunt long at 6900']) {
      expect(box(text).data.missed, text).toBe(true)
    }
  })

  it('the day reader keeps the trade it was, with its numbers', () => {
    expect(day('missed my exit on the short at 6915.50, out 6920')).toEqual([['short', 691550, 692000]])
    expect(day('missed the tp on the mes short at 6915.50, out at 6912')).toEqual([['short', 691550, 691200]])
  })
})

describe('an observation is no trade of his, and never another market’s', () => {
  it.each(['MNQ chart looking bullish at 8:45', 'watching MNQ', 'eyeing the NQ short', 'waiting for MNQ to sweep', 'MNQ looks heavy', 'watching nq for a long', 'Eyeing the MNQ long at 21450'])('%s: nothing of a trade, and not the MES short', (text) => {
    const entry = box(text)
    expect(entry.data).toMatchObject({ missed: false, ...NO_TRADE })
    expect(match(entry)).toBeUndefined()
  })

  it('a trade he tells after watching is read as before, in both boxes', () => {
    for (const text of ['was watching the screen when i shorted MES at 6915.50', 'stalking the MES short at 6915.50 and got filled', 'eyeing the MES short, got in at 6915.50', 'watching nq and es, shorted es at 6915.5']) {
      expect(box(text).data, text).toMatchObject({ direction: 'short', entryPrice: 691550 })
      expect(day(text), text).toEqual([['short', 691550, null]])
    }
  })

  it('the day reader makes no trade of what he only watched', () => {
    for (const text of ['eyeing the MES short at 6915.50', 'watching for a long at 6900', 'stalking the nq long at 21450']) expect(day(text), text).toEqual([])
  })
})

describe('what his words name decides which trade an import may give them', () => {
  const named = (text: string) => readEntry(text, readerContext(config, [], AT, speller)).named

  it('names every market and every side, whatever is said of them; bias words, "bought", "sold" and "long day" name no side', () => {
    expect(named('watching MNQ')).toEqual({ markets: ['MNQ'], sides: [] })
    expect(named('missed the MES long at 6915.50')).toEqual({ markets: ['MES'], sides: ['long'] })
    expect(named('I took the MES short at 6915.50, then saw a MNQ long but passed on it')).toEqual({ markets: ['MES', 'MNQ'], sides: ['short', 'long'] })
    expect(named('long day, bullish on nq, sold 3 at the high')).toEqual({ markets: ['NQ'], sides: [] })
    expect(named('holding, stop at be')).toEqual({ markets: [], sides: [] })
  })

  it('his real fills are found as before', () => {
    for (const text of ['I shorted MES at 6915.50', 'took the MES short off the 15m fvg, +2R', 'short MES 6915.5 stopped out', 'sold 3 MES at 6915.5']) {
      const entry = box(text)
      expect(entry.data.missed, text).toBe(false)
      expect(match(entry)?.data, text).toMatchObject({ instrument: 'MES', direction: 'short', entryMin: SHORT_IN })
    }
  })

  it('a thought in the trade with no market named is that trade’s (DAY.md 5.6)', () => {
    for (const text of ['holding, stop at be', 'feeling calm, letting it work', 'moved my stop to be']) expect(match(box(text))?.data, text).toMatchObject({ instrument: 'MES', direction: 'short', entryMin: SHORT_IN })
  })

  it('words that name both families can be about the trade he is in (decided: they are)', () => {
    // "MES short going well, MNQ lagging", typed in the MES short, is his thought in that trade: one market named is the
    // trade's (import/plan.ts nameIt). Words that name only another market never are.
    for (const text of ['MES short going well, MNQ lagging', 'mnq lagging, mes short going well', 'ES holding up better than NQ, short is fine']) expect(match(box(text))?.data, text).toMatchObject({ instrument: 'MES', direction: 'short' })
  })

  it('a long, after "I took it", is never the open short', () => {
    for (const text of ['missed the MES long at 6915.50', 'skipped the mes long', 'Never took the ES long at 6915.5']) {
      const entry = box(text)
      expect(entry.data.missed, text).toBe(true)
      entry.data = takenAfterAll(entry.data, config, { newId })
      expect(match(entry)?.data.direction, text).not.toBe('short')
    }
  })

  it('a price or a time typed with no side: a side his words name must be the trade’s', () => {
    const own = (rawText: string, patch: Partial<EntryData>): Entry => {
      const entry = typed(rawText)
      return { ...entry, data: { ...entry.data, instrument: 'MES', ...patch } }
    }
    expect(match(own('the long at 6915.50', { entryPrice: 691550 }))).toBeUndefined()
    expect(match(own('the short at 6915.50', { entryPrice: 691550 }))?.data).toMatchObject({ direction: 'short', entryMin: SHORT_IN })
    expect(match(own('the long at 8:44', { entryMin: SHORT_IN }))).toBeUndefined()
    expect(match(own('the short at 8:44', { entryMin: SHORT_IN }))?.data).toMatchObject({ direction: 'short', entryMin: SHORT_IN })
  })
})

describe('"I took it": the next reading reads his words as the trade he took', () => {
  it.each([
    ['missed the MES long at 6915.50', { instrument: 'MES', direction: 'long', entryPrice: 691550 }],
    ['MES short 6915.5. I didn’t take it.', { instrument: 'MES', direction: 'short', entryPrice: 691550 }],
    ['skipped MNQ long', { instrument: 'MNQ', direction: 'long' }]
  ] as const)('%s', (text, trade) => {
    const kept = box(text)
    const took = takenAfterAll(kept.data, config, { newId })
    expect(took).toMatchObject({ missed: false, ...NO_TRADE, reader: { dismissed: [MISSED_KEY] } })
    // Enter again (or the trade page, or the day) reads it as his trade, and never as one not taken again.
    const again = planQuickReading({ id: kept.id, data: took }, config, [], speller, { newId })
    expect(again.data).toMatchObject({ missed: false, ...trade })
    expect(again.offers.map((offer) => offer.key)).not.toContain(MISSED_KEY)
    expect(planQuickReading({ id: kept.id, data: again.data }, config, [], speller, { newId }).fills).toBe(false)
    // The quick box's "I took it" does it in the same step.
    expect(takenAndRead({ id: kept.id, data: kept.data }, config, [], speller, { newId })).toMatchObject({ missed: false, ...trade, reader: { dismissed: [MISSED_KEY] } })
  })

  it('then it is his trade: the MES long is never the open MES short', () => {
    const kept = box('missed the MES long at 6915.50')
    const read = takenAndRead({ id: kept.id, data: kept.data }, config, [], speller, { newId })
    expect(match({ ...kept, data: read })).toBeUndefined()
  })

  it('"Did not take it" set by hand afterwards is his last word: read again, the words are not his trade’s', () => {
    const kept = box('missed the MES long at 6915.50')
    const read = takenAndRead({ id: kept.id, data: kept.data }, config, [], speller, { newId })
    const again = planReading({ id: kept.id, data: setByHand(read, 'missed', true, config, { newId }) }, config, [], speller, { newId })
    expect(again.data).toMatchObject({ missed: true, direction: null, entryPrice: null })
    expect(match({ ...kept, data: again.data })).toBeUndefined()
  })
})

describe('one list of not-taken words, read the same by both readers (LX.LET_GO)', () => {
  /** As typed: with its apostrophe, without it, and with a curly one. */
  const spellings = (phrase: string): string[] => [...new Set([phrase, phrase.replace(/'/g, ''), phrase.replace(/'/g, '’')])]

  it('a phrase that reaches ahead: the quick box keeps a missed setup, the day reader makes no trade', () => {
    for (const phrase of [...LX.LET_GO.ahead.split('|'), ...LX.LET_GO.aheadOf.split('|')]) {
      for (const said of spellings(phrase)) {
        const text = `${said} the short at 6915.50`
        expect(box(text).data.missed, text).toBe(true)
        expect(day(text), text).toEqual([])
      }
    }
  })

  it('a phrase that points back: both read the setup told before it as not taken', () => {
    for (const phrase of LX.LET_GO_BACK) {
      for (const said of spellings(phrase)) {
        const text = `saw a short at 6915.50 but ${said}`
        expect(box(text).data, text).toMatchObject({ missed: true, ...NO_TRADE })
        expect(day(text), text).toEqual([])
      }
    }
  })
})

// ---- The review of this scope fix: what two adversarial probes found, pinned both ways.

/** 8:37 CT, while the file's MES long (8:35 to 8:41, in at 6902) is open. */
const AT_LONG = Date.parse('2026-11-18T14:37:00Z')
/** The day before: an MES short, so the quick box puts MES in by default, as it does for him. */
const HISTORY: Entry = (() => {
  const entry = typed('short MES 6800', Date.parse('2026-11-17T14:45:00Z'))
  return { ...entry, data: { ...entry.data, instrument: 'MES', direction: 'short' } }
})()
/** The day's eight trades, imported: the day reader puts his words on them. */
const IMPORTED: Entry[] = planImport([file], { entries: [], config }, { newId, now: NOW }).entries.map((item, index) => ({ id: `imported-${index}`, revision: 1, createdAt: NOW, updatedAt: NOW, deletedAt: null, data: item.data }))
const KNOWN = dayTradesFor(IMPORTED, '2026-11-18', config)
/** The 8:44 MES short among them. */
const SHORT_ID = IMPORTED.find((entry) => entry.data.direction === 'short' && entry.data.entryMin === SHORT_IN)!.id
/** Where the day reader puts each piece of a write-up, with the day's trades known. */
const pieces = (text: string) => readDay(text, KNOWN, { day: '2026-11-18', zone: ZONE, offsets: [-300, -360], instrument: 'MES', config }).pieces.map((piece) => (piece.to.type === 'trade' ? piece.to.id : piece.to.type))
/** Kept as a missed setup, no trade of the file given to it, and no trade in the day. */
const letGo = (text: string, at = AT): void => {
  const entry = box(text, at)
  expect(entry.data, text).toMatchObject({ missed: true, ...NO_TRADE })
  expect(match(entry), text).toBeUndefined()
  expect(day(text), text).toEqual([])
}

describe('the scope fix reviewed: a market told with his setup is his setup, not who let it go', () => {
  it.each([
    "short MES didn't take it", 'SHORT MES DIDNT TAKE IT', 'short mes didn’t take it', "Short ES didn't take it", 'saw a short on MES didnt take it', 'short es passed on it',
    'short at 6915.5 on MES did not take it', 'saw the MES short at 6915.5 es didnt take it', 'short MES 6915.5 didnt take it', 'short mes 6915.5 skipped it', 'short MES 6915.5 never took it', 'the short on MES didnt take it'
  ])('%s', (text) => letGo(text))

  it('price or a market that opens its clause misses a level; an order of his it missed is a trade he did not get', () => {
    for (const text of ['es skipped the fvg and ran', 'es missed the pdh by a tick', 'price skipped the fvg', 'price missed my tp by 2 ticks', 'price missed the fvg']) {
      const entry = box(text)
      expect(entry.data.missed, text).toBe(false)
      expect(match(entry)?.data, text).toMatchObject({ instrument: 'MES', direction: 'short', entryMin: SHORT_IN })
    }
    for (const text of ['price missed my entry on the MES short by a tick', 'market missed my short entry by a tick', 'the market missed my entry on the es short', 'price just missed my limit on the MES short, never filled']) letGo(text)
  })
})

describe('the scope fix reviewed: only his own trade stops a "didnt take it" pointing back', () => {
  it.each([
    'my buddy took the MES short at 6915.5 but i didnt take it', 'the room took the ES short at 6915.5, i passed on it', 'he took the MES short at 6915.5, i didnt take it', 'everyone shorted MES at 6915.5, i didnt take it',
    'the bot sold MES at 6915.5 but i didnt take it', 'took a peek at the MES short at 6915.5 but didnt take it', 'the MES short at 6915.5 took forever to set up, didnt take it', 'saw the MES short at 6915.5 but it took too long, passed on it',
    "the 5m closed below 6920 and i saw a short at 6915.5, didn't take it", 'longs got stopped out and the MES short at 6915.5 showed up, i passed on it', 'es took the highs and i saw a short at 6915.5 but passed on it',
    'we took out the asia high and i saw the MES short at 6915.5 but didnt take it', 'the gap filled and i saw a short at 6915.5 but passed on it', 'MES short 6915.5... didnt take it'
  ])('%s', (text) => letGo(text))

  it('a bare "passed" after his trade reaches no further than the clause before it', () => {
    for (const text of ['short 6915.5, saw it work, passed', 'short 6915.5 at 8:44, saw the flush, passed!']) expect(day(text), text).toEqual([['short', 691550, null]])
    expect(day('saw a short at 6915.5 for the retest, passed')).toEqual([])
  })

  it('his own, however he starts it, still stops it', () => {
    for (const text of ['at 8:44 took the MES short at 6915.5, then saw a long but passed on it', 'so i shorted MES at 6915.5, then saw a long but passed on it', 'my order got filled on the MES short at 6915.5, then saw a long but passed on it']) {
      expect(box(text).data, text).toMatchObject({ missed: false, direction: 'short', entryPrice: 691550 })
      expect(day(text), text).toEqual([['short', 691550, null]])
    }
  })
})

describe('the scope fix reviewed: "didnt take it" in the next sentence, after a trade he took', () => {
  it.each([
    ['MES short 6915.5 out 6913. Didnt take it again.', 691300],
    ["MES short 6915.5, out 6913 +$10. Didn't take it again.", 691300],
    ['8:44 short MES 6915.5 out 6913. Never took it again.', 691300],
    ["MES short at 6915.5, got out at 6913. Didn't take it again.", 691300],
    ["MES short at 6915.5, tp hit. Didn't take it again.", null],
    ['MES short 6915.5 for a loss. Didnt take it again.', null],
    ["MES short 6915.5 worked. Didn't take it again.", null],
    ["MES short 6915.5, hit 6913. Didn't take it though.", null],
    ["MES short 6915.5 hit tp 6905. Didn't take it though, held.", null],
    ['Short MES 6915.50 out 6913, then saw a long at 6908. Didnt take it.', 691300]
  ] as const)('%s: his trade, as it was', (text, exitPrice) => {
    const entry = box(text)
    expect(entry.data, text).toMatchObject({ missed: false, instrument: 'MES', direction: 'short', entryPrice: 691550, ...(exitPrice === null ? {} : { exitPrice }) })
    expect(match(entry)?.data, text).toMatchObject({ instrument: 'MES', direction: 'short', entryMin: SHORT_IN })
    expect(day(text)[0]?.slice(0, 2), text).toEqual(['short', 691550])
  })

  it('a level told last is what "it" is when he says so: the trade he managed', () => {
    expect(box('short 6915.5 sl 6920 tp 6905. didnt take it tho, moved tp lower').data).toMatchObject({ missed: false, direction: 'short', entryPrice: 691550, stopPrice: 692000, targetPrice: 690500 })
    expect(box('MES short 6915.5, tp 6905. didnt take it tho').data).toMatchObject({ missed: false, instrument: 'MES', direction: 'short', entryPrice: 691550, targetPrice: 690500 })
    expect(box("MES short 6915.5, price tagged my tp at 6905. Didn't take it, held for more.").data).toMatchObject({ missed: false, instrument: 'MES', direction: 'short', entryPrice: 691550 })
    expect(box('Long MES 6902, price tagged 6910. Didnt take it, greedy.').data).toMatchObject({ missed: false, instrument: 'MES', direction: 'long', entryPrice: 690200 })
    for (const text of ['short 6915.5, tp at 6905, missed', 'short 6915.5, tp 6905 missed it']) expect(box(text).data, text).toMatchObject({ missed: false, direction: 'short', entryPrice: 691550, targetPrice: 690500 })
    expect(day('MES short 6915.5, out 6913 +$10. Didn\'t take it again.')).toEqual([['short', 691550, 691300]])
    // Where price went and he took nothing off: his trade, and no way out of it.
    expect(day('Long MES 6902, price tagged 6910. Didnt take it, greedy.')).toEqual([['long', 690200, null]])
    expect(pieces('8:44 short 6915.5 hit tp 6913. Didnt take it tho, held.')).toEqual([SHORT_ID])
    // Not said so: the setup told with its stop or its target is the one he let go.
    for (const text of ["MES short 6915.5, stop 6920. Didn't take it.", 'MES short 6915.5 sl 6920 tp 6905. Didnt take it.', 'saw a short at 6915.5 with tp at 6905, didnt take it']) letGo(text)
    // Only what came after his own trade and its end: "Long 6902 to 6910 for 8 pts" is his.
    expect(box('Long MES 6902 to 6910 for 8 pts, short setup at 6915.5 after. didnt take it').data).toMatchObject({ missed: false, instrument: 'MES', direction: 'long', entryPrice: 690200 })
    expect(day('Long MES 6902 to 6910 for 8 pts, short setup at 6915.5 after. didnt take it')).toEqual([['long', 690200, 691000]])
  })
})

describe('the scope fix reviewed: watched, then in it, or watching the trade he is in', () => {
  it.each([
    'eyeing the MES short at 6915.5, im in', 'stalking the MES short at 6915.5, got the fill', 'watching the MES short at 6915.5 and in it now', "watching the MES short at 6915.5 I'm in",
    'watching my MES short from 6915.5', 'watching the 5m and short from 6915.5 MES', 'eyeing the MES short at 6915.5 and hit it', 'stalking the short at 6915.5 on MES, got it',
    'watching the open and in short at 6915.5 on MES', 'watching price and short MES 6915.5 at 8:44'
  ])('%s: his MES short at 6915.50', (text) => {
    const entry = box(text)
    expect(entry.data, text).toMatchObject({ missed: false, instrument: 'MES', direction: 'short', entryPrice: 691550 })
    expect(match(entry)?.data, text).toMatchObject({ instrument: 'MES', direction: 'short', entryMin: SHORT_IN })
    expect(day(text), text).toEqual([['short', 691550, null]])
  })

  it('what he watches in the trade he is in keeps its side, its stop and its target', () => {
    for (const text of ['watching my MES short play out', 'eyeing my tp on the MES short']) expect(box(text).data, text).toMatchObject({ instrument: 'MES', direction: 'short' })
    for (const text of ['watching my short work', 'watching for the target on the short']) expect(box(text).data, text).toMatchObject({ direction: 'short' })
    expect(box('short MES 6915.5, eyeing 6913 for tp').data).toMatchObject({ direction: 'short', entryPrice: 691550, targetPrice: 691300 })
    expect(box('watching 6920 as my stop on the MES short from 6915.5').data).toMatchObject({ direction: 'short', entryPrice: 691550, stopPrice: 692000 })
    expect(day('watching the 1m and got short at 6915.5')).toEqual([['short', 691550, null]])
  })
})

describe('the scope fix reviewed: managing the trade he was in, said with "never took", "skipped" or "missed"', () => {
  it.each([
    'never took partials on the MES short', 'never took a partial on the MES short', 'never took the tp on the MES short, held to be', 'Never took the first tp on the short at 6915.5',
    'never took my eyes off the MES short at 6915.5', 'skipped my rules on the MES short', 'skipped my checklist on this short', 'skipped the 1m confirmation on the short at 6915.5',
    'skipped half my size on the MES short at 6915.5', 'never took the full target on the short, covered 6913', 'did not take partials on the MES short', 'missed a partial fill on the MES short'
  ])('%s: a note on the MES short', (text) => {
    // As the quick box reads it for him: with his journal, so a price he typed is in MES by default.
    const entry = box(text, AT, [HISTORY])
    expect(entry.data.missed, text).toBe(false)
    expect(match(entry)?.data, text).toMatchObject({ instrument: 'MES', direction: 'short', entryMin: SHORT_IN })
  })

  it('reads nothing he did not do: no win from "never took profit", no rule broken, the price where he typed it', () => {
    const plain = (text: string) => readEntry(text, readerContext(config, [], AT, speller)).suggestions.map((suggestion) => suggestion.key)
    for (const text of ['never took profit on the short, gave it all back', 'never took profits on the MES short at 6915.5', 'never took profit on the MES short at 6915.5, round tripped to be']) expect(plain(text).filter((key) => key.startsWith('outcome')), text).toEqual([])
    expect(plain('never took my stop off the MES short').filter((key) => key.startsWith('rule'))).toEqual([])
    for (const text of ['never took profits on the MES short at 6915.5', 'Never took the first tp on the short at 6915.5', 'skipped the 1m confirmation on the short at 6915.5']) expect(box(text).data.entryPrice, text).toBe(691550)
  })

  it('what was managed is no fill: the exit he got stays his exit', () => {
    for (const [text, exitPrice] of [['Short 6915.5 out 6905 +2R. Missed my exit at 6900, was greedy.', 690500], ['Long 6902 out 6910. Missed my exit at 6915, greedy.', 691000], ['Short 6915.5, covered 6905, missed the exit at 6900 by a tick', 690500], ['missed my exit at 6900 by a tick, out 6905', 690500], ['Short 6915.5. Out 6905. Missed my exit at 6900.', 690500]] as const) {
      const quick = planQuickReading(typed(text), config, [], speller, { newId })
      expect(quick.data.exitPrice, text).toBe(exitPrice)
      expect(quick.data.entryPrice, text).not.toBe(690000)
      expect(day(text)[0]?.[2], text).toBe(exitPrice)
    }
    for (const text of ['8:44 short 6915.5 out 6913. Missed my exit at 6910, was greedy.', '8:44 short 6915.5 out 6913, skipped the be move at 6914']) expect(pieces(text), text).toEqual([SHORT_ID])
  })

  it('a setup named with one of those words is one he let go', () => {
    for (const text of ['missed the stop sweep short', 'missed the sl sweep short at 6915.5', 'missed the stops sweep short at 6915.5', 'skipped the stop sweep short at 6915.5', 'missed the target retest short at 6915.5', 'missed the add short at 6915.5', 'missed the stop order short at 6915.5', 'missed the stop entry on the MES short at 6915.5']) letGo(text)
  })

  it('a word on the trade told before it stays on that trade in the day', () => {
    for (const text of ['Short 6915.5, out 6905. Missed the runner to 6890.', 'Long 6902 out 6912. Never took partials at 6908 though.', "Short 6915.5. Didn't take the first tp at 6913, held to 6910."]) expect(pieces(text), text).not.toContain('day')
  })
})

describe('the scope fix reviewed: words beside a setup let go that only look like a trade he is in', () => {
  it.each([
    'passed on the MES short, price is still in the range', 'didnt take the MES short, market still in a downtrend', 'passed on the es short, still in the asia range', 'passed on the MES short, news in now',
    'passed on the MES short, got in late to the desk', 'passed on the MES short, got in on nothing', "didn't take the MES short. still holding cash", 'passed on the MES short, still in my coffee break',
    'we entered the fvg and i saw the MES short at 6915.5 but passed on it'
  ])('%s', (text) => letGo(text))
})

describe('the scope fix reviewed: what a setup let go reaches, and who let it go', () => {
  it('ends before "after", "since", "because": the trade he took there is his', () => {
    for (const [text, instrument] of [['skipped the MES short after I exited my MNQ long', 'MNQ'], ['never took the es short since I exited my nq long', 'NQ'], ['skipped the es short after I entered my nq long', 'NQ']] as const) {
      const entry = box(text, AT_LONG)
      expect(entry.data, text).toMatchObject({ missed: false, instrument, direction: 'long' })
      expect(match(entry), text).toBeUndefined()
    }
  })

  it('an account he names as where he saw it is no account that let it go', () => {
    for (const text of ['on my eval i passed on the short at 6915.5', 'saw a short at 6915.5 on my eval and passed on it', 'for practice i skipped the short at 6915.5', 'on the funded account i passed on the short at 6915.5', 'with my pa i sat out the short at 6915.5', 'saw the short at 6915.5 on my eval and didnt take it', 'saw the short at 6915.5 in sim and passed on it', 'saw the short at 6915.5 on eval didnt take it']) {
      expect(box(text).data.missed, text).toBe(true)
      expect(day(text), text).toEqual([])
    }
  })

  it('the copier and his accounts keep his trade, however it is joined', () => {
    expect(box('short 7412 out 7400 and PA2 didnt take it').data).toMatchObject({ missed: false, direction: 'short', entryPrice: 741200, exitPrice: 740000 })
    for (const text of ['short MES 6915.5 personal didnt take it', 'short MES 6915.5 sim didnt take it']) expect(box(text).data, text).toMatchObject({ missed: false, instrument: 'MES', direction: 'short', entryPrice: 691550 })
  })
})

describe('the scope fix reviewed: every other way he says he let it go', () => {
  it.each([
    "didn't pull the trigger on the MES short", 'hesitated on the MES short and never got in', 'saw the MES short at 6915.5 but skipped it completely', 'MES short 6915.5, skipped it due to news',
    'saw the es short at 6915.5 and skipped it out of fear', 'saw the MES short at 6915.5 but skipped it on purpose', 'wanted to short MES at 6915.5, chickened out', 'wanted to short MES at 6915.5 and chickened out',
    'was gonna short mes at 6915.5. didnt', 'MES short 6915.5, didnt take', 'MES short 6915.5 not taken', 'MES short 6915.5. Not taken.', 'MES short 6915.5, skipped', 'MES short 6915.5. Skipped.',
    'MES short 6915.5 missed it', 'MES short 6915.5 (missed)', 'MES short 6915.5, stayed out', 'sat that one out, MES short 6915.5', 'Missed: MES short 6915.5', 'Not taken: MES short 6915.5',
    'Skipped: MES short 6915.5', 'no entry, MES short 6915.5', 'MES short 6915.5. Unfortunately didnt take it.', "MES short 6915.5. Sadly I didn't take it.", "MES short 6915.5. I really didn't take it.",
    "MES short 6915.5. In the end I didn't take it.", "MES short 6915.5. Of course I didn't take it.", 'MES short 6915.5. Nope, didnt take it.', 'MES short 6915.5. Scared, didnt take it.',
    'MES short 6915.5. Decided not to take it.', 'MES short 6915.5. Ended up not taking it.', 'didnt short MES at 6915.5', 'never shorted MES today', 'did not short the es',
    'my limit didnt fill on the MES short at 6915.50', 'no fill on the MES short at 6915.5', 'order never filled, MES short 6915.5', 'cancelled my MES short order at 6915.5',
    'the MES short at 6915.5 would have worked', 'MES short at 6915.5 would have been +2R'
  ])('%s', (text) => letGo(text))

  it('nearly, or in the end: a trade he took', () => {
    for (const text of ["almost didn't take the MES short at 6915.5", 'almost passed on the MES short at 6915.5, glad i took it', 'almost skipped the MES short at 6915.5', 'almost sat out the MES short at 6915.5', "almost didn't pull the trigger on the MES short at 6915.5", "nearly didn't pull the trigger on the MES short at 6915.5", "didn't pull the trigger right away on the MES short at 6915.5, got in late"]) {
      const entry = box(text)
      expect(entry.data, text).toMatchObject({ missed: false, instrument: 'MES', direction: 'short', entryPrice: 691550 })
      expect(match(entry)?.data, text).toMatchObject({ instrument: 'MES', direction: 'short', entryMin: SHORT_IN })
      expect(day(text), text).toEqual([['short', 691550, null]])
    }
    const later = box("hesitated, didn't pull the trigger until 6915.5 on the MES short")
    expect(later.data.missed).toBe(false)
    expect(match(later)?.data).toMatchObject({ instrument: 'MES', direction: 'short', entryMin: SHORT_IN })
  })
})

describe('the scope fix reviewed: what he only sees, plans or nearly did is no trade of his, and no thought in the one he is in', () => {
  it.each([
    'saw a MES short at 6915.5', 'spotted a MES short setup at 6915.5', 'noticed the es short at 6915.50', 'watched the MES short at 6915.5 play out', 'looking at the MES short at 6915.5', 'eyed the MES short at 6915.5',
    'stalked the es short at 6915.5', 'potential MES short at 6915.5', 'possible short MES 6915.5', 'idea: short MES at 6915.5', 'on watch: MES short 6915.5', 'alert set for MES short at 6915.5',
    'keep an eye on the MES short at 6915.5', 'waiting on the MES short at 6915.5', 'plan: short MES at 6915.5 if it sweeps', 'eyeing the MES short', 'watching for the MES short',
    'eyeing the short at 6915.5 but price went higher', 'stalking the short at 6915.5 until the candle closed', 'almost shorted MES at 6915.5', 'nearly took the MES short', "if MES gets to 6915.5 I'll short"
  ])('%s', (text) => {
    const entry = box(text)
    expect(entry.data, text).toMatchObject({ missed: false, ...NO_TRADE })
    expect(match(entry), text).toBeUndefined()
    expect(day(text), text).toEqual([])
  })

  it('a trade he tells after seeing it reads as before', () => {
    for (const text of ['saw the sweep and shorted MES at 6915.50', 'saw a MES short at 6915.50. Took it.', 'saw two setups but only took one, MES short 6915.5']) {
      expect(box(text).data, text).toMatchObject({ direction: 'short', entryPrice: 691550 })
      expect(day(text), text).toEqual([['short', 691550, null]])
    }
  })

  it('a buy, calls or puts name a side', () => {
    const named = (text: string) => readEntry(text, readerContext(config, [], AT, speller)).named.sides
    expect(named('skipped the buy at 6915.5')).toEqual(['long'])
    expect(named('missed the MES buy')).toEqual(['long'])
    expect(named('passed on buying MES')).toEqual(['long'])
    expect(named('want calls here')).toEqual(['long'])
    expect(named('puts printing')).toEqual(['short'])
    // An exit is as often a buy or a sell, and the crowd is no side of his.
    expect(named('bought back at 6905, moved my buy stop')).toEqual([])
    expect(named('MES 6915.5 at 8:44, faded the longs')).toEqual([])
    for (const text of ['looking to buy the dip', 'would buy here', 'want calls here']) expect(match(box(text)), text).toBeUndefined()
    expect(match(box('MES 6915.5 at 8:44, faded the longs'))?.data).toMatchObject({ instrument: 'MES', direction: 'short', entryMin: SHORT_IN })
  })
})

describe('the scope fix reviewed: the market his words name, whatever market he traded last', () => {
  it('a market put in by default is no word of his', () => {
    for (const text of ['watching MNQ, short looks good', 'eyeing NQ, short from here', 'skipped the MNQ long, short looks better', 'passed on the NQ long, shorting now', 'waiting for MNQ to sweep, then short', 'watching MNQ at 8:45, short looks heavy']) {
      expect(match(box(text, AT, [HISTORY])), text).toBeUndefined()
    }
    // With MES named, or no market named, the default stays and the trade is his.
    expect(match(box('short looks good, holding', AT, [HISTORY]))?.data).toMatchObject({ instrument: 'MES', direction: 'short', entryMin: SHORT_IN })
  })

  it('contracts by their month, and markets that are none of his four, are named', () => {
    const named = (text: string) => readEntry(text, readerContext(config, [], AT, speller)).named.markets
    expect(named('MNQZ6 chart looking bullish')).toEqual(['MNQ'])
    expect(named('watching ESH27')).toEqual(['ES'])
    expect(named('YM looking heavy, gold ripping')).toEqual(['YM', 'GOLD'])
    expect(named('tech looking heavy')).toEqual(['NQ'])
    expect(named('silver bullet after the sweep')).toEqual([])
    for (const text of ['MNQZ6 chart looking bullish', 'watching NQZ6', 'tech looking heavy', 'YM looking heavy', 'RTY dumping', 'watching MYM', 'M2K looks weak', 'qqq looking heavy', 'watching gold']) expect(match(box(text)), text).toBeUndefined()
    for (const text of ['watching MESZ6', 'spy looking heavy', 'silver bullet after the sweep, holding']) expect(match(box(text))?.data, text).toMatchObject({ instrument: 'MES', direction: 'short', entryMin: SHORT_IN })
  })

  it('"I took it" on words of another market, or of a buy, is never the open MES short', () => {
    for (const text of ['MES weak too, passed on the NQ short', 'es heavy, didnt take the nq short', 'watching MES, skipped the MNQ short', 'skipped the buy at 6915.5', 'passed on buying MES', 'missed the MES buy']) {
      const entry = box(text)
      expect(entry.data.missed, text).toBe(true)
      for (const took of [tookIt(entry.data, config, { newId }), takenAfterAll(entry.data, config, { newId }), takenAndRead(entry, config, [], speller, { newId })]) expect(match({ ...entry, data: took }), text).toBeUndefined()
    }
  })

  it('decided, as before: words that name only another market are not about this trade, and a side they name must be its side', () => {
    // The probes asked that "nq smt, holding the short" and "if it reclaims I'll flip long" be held for the MES short as thoughts in it.
    // Astra's rule and the brief's side rule decide: words that name only NQ are not about an MES trade, and a long named, even as a
    // plan, is not the open short (import/plan.ts nameIt).
    for (const text of ['nq smt, holding the short', 'MNQ ripping but holding my short', 'if it reclaims I\'ll flip long', 'not looking for longs, holding']) {
      expect(match(box(text)), text).toBeUndefined()
      expect(match(box(text, AT, [HISTORY])), text).toBeUndefined()
    }
  })
})

describe('the scope fix reviewed: "I took it" on an entry that is a trade already changes nothing it read', () => {
  it('the setup he passed on beside his trade stays out of it, read again and edited', () => {
    for (const text of ['took the MES short at 6915.50, passed on the MNQ long at 21450 after', 'shorted MES 6915.50, saw a long at 6900 but passed on it']) {
      const entry = box(text)
      const took = tookIt(entry.data, config, { newId })
      const again = planReading({ id: entry.id, data: took }, config, [], speller, { newId })
      expect(again.data, text).toMatchObject({ instrument: 'MES', direction: 'short', entryPrice: 691550 })
      expect(again.offers.map((offer) => offer.suggestion.field), text).not.toContain('kind')
      const edited = planReading({ id: entry.id, data: { ...again.data, rawText: `${text}, stop 6920` } }, config, [], speller, { newId })
      expect(edited.data, text).toMatchObject({ instrument: 'MES', direction: 'short', entryPrice: 691550, stopPrice: 692000 })
      expect(match({ ...entry, data: edited.data })?.data, text).toMatchObject({ instrument: 'MES', direction: 'short', entryMin: SHORT_IN })
    }
  })
})

describe('every way he says he let a setup go (tests/unit/reading/passes.ts), logged while a trade of the file is open', () => {
  // The file's MES short is open at 8:45. The words below name an MES level or none of the file's: what decides is what he says he did.
  it.each(CUES.map((cue) => [cue.cue, cue] as const))('%s: never the open trade, and no trade in the day', (_, cue) => {
    for (const { text } of cue.passed) {
      const entry = box(text)
      expect(entry.data, text).toMatchObject({ missed: true, ...NO_TRADE })
      expect(match(entry), text).toBeUndefined()
      expect(day(text), text).toEqual([])
    }
  })

  it.each(CUES.map((cue) => [cue.cue, cue] as const))('%s: said of a trade he took, it is his trade, and one trade in the day', (_, cue) => {
    for (const text of cue.trades) {
      const side = /\blong\b/.test(text) ? 'long' : 'short'
      expect(box(text).data, text).toMatchObject({ missed: false, direction: side })
      expect(day(text).map(([direction]) => direction), text).toEqual([side])
    }
  })

  it('"I took it" after all: the entry is his trade again, with the side he names', () => {
    const entry = box('froze on the MES short at 6915.50')
    expect(entry.data.missed).toBe(true)
    const took = takenAndRead(entry, config, [], speller, { newId })
    expect(took).toMatchObject({ missed: false, instrument: 'MES', direction: 'short', entryPrice: 691550 })
    expect(match({ ...entry, data: took })?.data).toMatchObject({ instrument: 'MES', direction: 'short', entryMin: SHORT_IN })
  })
})
