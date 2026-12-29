/**
 * The owner's decision (Dec 15, "said only until import"): a trade he TYPED himself in the journal, with
 * no broker or copier file behind it, is said only until an import confirms its fill, exactly like
 * a trade he tells Q. Only a broker or copier import makes a trade; an observation or a word is
 * never counted as an execution; counts always carry their n.
 *
 * The rule at the root (math.ts `isSaidOnly`), every way his words make a trade, every figure that
 * leaves such a trade out, a run he typed, and the import that confirms one. Every word, price and
 * account here is made up.
 */
import { describe, expect, it } from 'vitest'
import { entriesToCsv } from '@shared/trades/csv'
import { defaultJournalConfig } from '@shared/trades/defaults'
import { dayContextFor, dayTradesFor, planDay, readDay } from '@shared/trades/dayreader'
import { parseCsv } from '@shared/trades/import/csv'
import { planImport } from '@shared/trades/import/plan'
import type { FileFill, ParsedFile } from '@shared/trades/import/types'
import { asSaid, entryNet, inNoFigure, isSaidOnly, isTypedSaidOnly, markOf, ONE_TRADE_KEY, outcomeOf, tellsATrade, TOOK_IT_KEY } from '@shared/trades/math'
import { entryFromNote } from '@shared/trades/noteToEntry'
import { isCounted, summarize, tellsOf, tradeNumbers } from '@shared/trades/query'
import { newEntryData, setByHand } from '@shared/trades/reader/apply'
import { readerContext } from '@shared/trades/reader/context'
import { MISSED_KEY, readEntry } from '@shared/trades/reader/read'
import { sanitizeEntryData } from '@shared/trades/sanitize'
import { accountCards, breakdown, computeOverview, dailySeries, equitySeries, processMatrix } from '@shared/trades/stats'
import { journalClock } from '@shared/trades/time'
import type { Entry, EntryData, JournalConfig, Origin } from '@shared/trades/types'
import type { Note } from '@shared/types'
import { receipt } from '../../../src/renderer/src/q/capture/thought'
import { indexJournal } from '../../../src/renderer/src/q/insights/model'
import { planQuickReading, planReading, setKindByHand, takenAndRead, tookIt } from '../../../src/renderer/src/trades/box/reading'
import { dayOf } from '../../../src/renderer/src/trades/calendar/month'
import { drawable } from '../../../src/renderer/src/trades/chart/marks'
import { accountFigures, accountsOfDay, cardOf } from '../../../src/renderer/src/trades/day/model'
import { arrivalRole, headlineOfEntry, placeInDay } from '../../../src/renderer/src/trades/entry/model'
import { markStats } from '../../../src/renderer/src/trades/entry/tradeview'
import { accountsLine, factRows, netArithmetic, netFact } from '../../../src/renderer/src/trades/facts/model'
import { dayLine, tallyOf, tradesLine, tradesShort } from '../../../src/renderer/src/trades/format'
import { totalLine, workedNet } from '../../../src/renderer/src/trades/legs/model'
import { holdsSaid, rowFacts } from '../../../src/renderer/src/trades/log/facts'
import { linkable, linkCandidates, SAID_ONLY_HELP, saidHead, saidTitle, saidWait, savedSaidLine } from '../../../src/renderer/src/trades/said/model'
import { contextOf, howItWent, shelfPoints, titleOf } from '../../../src/renderer/src/trades/study/model'
import { lookAlikeLine } from '../../../src/shared/trades/similar'
import { contextFor, entry, fileMark, filed, journal, money, rules, TODAY } from './fixtures'
import { PLAIN, speller } from './harness'

/** Friday 27 November 2026, 10:30 in New York, the journal's clock. */
const NOW = Date.UTC(2026, 10, 27, 15, 30)
const config = journal()
const words = (key: string): Origin => ({ from: 'words', key })

function counter(prefix = 'made'): { newId: () => string } {
  let next = 0
  return { newId: () => `${prefix}-${++next}` }
}

/** What the quick box keeps for a line he types and presses Enter on (box/reading.ts `planQuickReading`). */
function typedInBox(rawText: string, id = 'box-1', cfg: JournalConfig = config): Entry {
  const data = planQuickReading({ id, data: { ...newEntryData(NOW, cfg, null, counter('new')), draft: false, rawText } }, cfg, [], speller, counter()).data
  return { id, revision: 1, createdAt: NOW, updatedAt: NOW, deletedAt: null, data }
}

describe('the rule at the root: only an import makes a trade', () => {
  it('a trade he typed is said only; a thought with no trade in it is neither; a trade from the file counts; a setup not taken is missed', () => {
    const typed = typedInBox('long MES 6915.50 at 9:42, out 6920')
    expect(typed.data).toMatchObject({ instrument: 'MES', direction: 'long', entryPrice: 691_550, exitPrice: 692_000, missed: false })
    expect([tellsATrade(typed.data), isSaidOnly(typed.data), isTypedSaidOnly(typed.data), inNoFigure(typed.data), isCounted(typed)]).toEqual([true, true, true, true, false])

    for (const line of ['felt tired today', 'watching for the sweep']) {
      const thought = typedInBox(line)
      // Words with no trade in them stay what they are: no badge, and no figure either.
      expect([tellsATrade(thought.data), isSaidOnly(thought.data), inNoFigure(thought.data), isCounted(thought)], line).toEqual([false, false, true, false])
    }

    const fromFile = filed(typed)
    expect([isSaidOnly(fromFile.data), inNoFigure(fromFile.data), isCounted(fromFile)]).toEqual([false, false, true])

    const missed = typedInBox('missed the short off the eqh sweep, didnt take it')
    expect([missed.data.missed, isSaidOnly(missed.data), inNoFigure(missed.data), isCounted(missed)]).toEqual([true, false, true, false])
  })

  it('a run he typed is said only too', () => {
    const run = typedInBox('took 4-5 trades in the hour')
    expect(run.data).toMatchObject({ kind: 'run', tradeCountMin: 4, tradeCountMax: 5 })
    expect([isSaidOnly(run.data), inNoFigure(run.data), markOf(run.data, PLAIN)]).toEqual([true, true, 'none'])
  })

  it('Q’s mark is the record of how he told it: said only on his say-so, counted once the file confirms it', () => {
    const told = entry('told', { rawText: 'Log a trade. I took one off the open.', said: { at: NOW, via: 'voice' } })
    expect([tellsATrade(told.data), isSaidOnly(told.data), isTypedSaidOnly(told.data)]).toEqual([false, true, false])
    expect(isSaidOnly(filed(told).data)).toBe(false)
  })

  it('what the app puts in by default is no trade fact; anything of his that only a trade has is one', () => {
    // A new entry starts with last time's accounts and size, dim: words with no trade in them keep it a thought.
    const last = entry('last', { legs: [money(1, 'acct-eval-1')], contracts: 2 })
    const blank: EntryData = { ...newEntryData(NOW, config, last, counter('d')), draft: false, rawText: 'slept badly', instrument: 'MES', origins: { day: { from: 'default' }, instrument: { from: 'default' }, contracts: { from: 'default' } } }
    expect(blank.legs.every((leg) => leg.origin?.from === 'default')).toBe(true)
    expect([tellsATrade(blank), isSaidOnly(blank)]).toEqual([false, false])
    // Each one of his facts alone makes it a trade: read from his words or set by hand.
    const facts: Array<[string, Partial<EntryData>]> = [
      ['side', { direction: 'short' }],
      ['In', { entryPrice: 691_500 }],
      ['stop', { stopPrice: 690_500 }],
      ['target', { targetPrice: 693_500 }],
      ['Out', { exitPrice: 692_000 }],
      ['stop distance', { stopDistance: 1_000 }],
      ['points', { resultPoints: -400 }],
      ['time in', { entryMin: 9 * 60 + 42 }],
      ['time out', { exitMin: 9 * 60 + 50 }],
      ['window', { windowStartMin: 9 * 60 + 30 }],
      ['count of trades', { tradeCountMin: 3 }],
      ['winners', { winners: 2 }],
      ['losers', { losers: 1 }],
      ['breakevens', { breakevens: 1 }],
      ['outcome', { outcome: 'loss', origins: { outcome: words('outcome:loss') } }],
      ['R', { r: 200 }],
      ['risk', { riskCents: 15_000 }],
      ['size', { contracts: 3, origins: { contracts: words('contracts:3') } }],
      ['an account of his', { legs: [money(4_500, 'acct-pa-1')] }],
      ['an account that skipped it', { legs: [{ ...money(0, 'acct-pa-1'), netCents: null, status: 'skipped', origin: { from: 'default' } }] }],
      // Said outright: "I took it", "One trade" chosen by hand, "Log as a trade" from a note.
      ['I took it', { reader: { applied: [], dismissed: ['missed:true'], spans: {} } }],
      ['One trade by hand', { reader: { applied: [], dismissed: ['kind:run'], spans: {} } }],
      ['made from a note', { noteIds: ['note-1'] }]
    ]
    for (const [name, patch] of facts) {
      const data: EntryData = { ...blank, ...patch, origins: { ...blank.origins, ...(patch.origins ?? {}) } }
      expect(tellsATrade(data), name).toBe(true)
      expect(isSaidOnly(data), name).toBe(true)
    }
    // A market, a setup or a confluence is what he saw, an observation has them too: alone, or together, a note.
    const seen: Array<[string, Partial<EntryData>]> = [
      ['market', { instrument: 'NQ', origins: { instrument: words('instrument:NQ') } }],
      ['market by hand', { instrument: 'NQ' }],
      ['setup', { setup: 'silver-bullet' }],
      ['confluence', { confluences: [{ id: 'fvg', tf: '5m', origin: words('confluence:fvg') }] }],
      ['all three', { instrument: 'NQ', setup: 'silver-bullet', confluences: [{ id: 'fvg', tf: '5m' }], origins: { instrument: words('instrument:NQ') } }]
    ]
    for (const [name, patch] of seen) {
      const data: EntryData = { ...blank, ...patch, origins: { ...blank.origins, ...(patch.origins ?? {}) } }
      expect([tellsATrade(data), isSaidOnly(data), inNoFigure(data)], name).toEqual([false, false, true])
    }
    // A day's own record is never a trade, and never said only.
    expect(isSaidOnly(sanitizeEntryData({ kind: 'day', day: TODAY, loggedAt: NOW, rawText: 'slow open, long MES 6915' }, NOW))).toBe(false)
  })

  it('nothing is stored for the rule: the same entry reads the same after storage, and with a file mark it counts', () => {
    const typed = typedInBox('short NQ 21450 stop 21470, out 21420')
    const stored = sanitizeEntryData(typed.data, NOW)
    expect('said' in stored).toBe(false)
    expect(isSaidOnly(stored)).toBe(true)
    expect(isSaidOnly({ ...stored, imported: fileMark('box-1', stored) })).toBe(false)
  })
})

describe('said only is a trade he says he took; an observation or a thought is a note', () => {
  it('a market, a setup or a confluence he only saw tells no trade: no badge, no "said only", in no figure', () => {
    for (const line of ['asia high swept overnight', 'nice fvg on the 1m', 'smt divergence between es and nq', 'the 5m fvg held', 'price swept the eqh', 'silver bullet window opens at 10', 'nq 15m fvg']) {
      const seen = typedInBox(line)
      expect([seen.data.missed, tellsATrade(seen.data), isSaidOnly(seen.data), isCounted(seen)], line).toEqual([false, false, false, false])
      expect(summarize([seen], contextFor([seen], config)).said, line).toBe(0)
    }
    // A trade he took off it is one: a side, a result, a price or a time of his.
    for (const line of ['asia high swept, took the long off it', 'nice fvg on the 1m, stopped out', 'smt on es vs nq, in at 9:42']) expect(isSaidOnly(typedInBox(line).data), line).toBe(true)
  })

  it('"I took it" makes a setup kept as not taken a trade he typed, said only, also when its words tell nothing more', () => {
    // On the trade page ("Taken or not" menu, the bar's "Didn’t take it" turned off): his words are not read again.
    const kept = typedInBox('missed the short off the eqh sweep, didnt take it', 'kept-1')
    expect([kept.data.missed, kept.data.direction, kept.data.legs]).toEqual([true, null, []])
    const took = tookIt(kept.data, config, counter())
    expect([took.missed, took.reader.dismissed.includes(TOOK_IT_KEY), isSaidOnly(took), isTypedSaidOnly(took)]).toEqual([false, true, true, true])
    // On the quick box's line: read again at once, and said only even when nothing is read.
    const move = typedInBox('missed the move, didnt take it', 'kept-2')
    const box = takenAndRead(move, config, [], speller, counter())
    expect([move.data.missed, box.missed, tellsATrade(box), isSaidOnly(box)]).toEqual([true, false, true, true])
    const line = tradesLine(summarize([{ ...move, data: box }], contextFor([{ ...move, data: box }], config)))
    expect(line).toBe('1 said only')
  })

  it('"Log as a trade" from a note is a trade he typed, words or only a picture', () => {
    const made = (rawText: string, shots: EntryData['shots']): EntryData => {
      const base: EntryData = { ...newEntryData(NOW, config, null, counter('n')), draft: false, rawText, shots, noteIds: ['note-1'] }
      return rawText === '' ? base : planReading({ id: 'from-note', data: base }, config, [], speller, counter()).data
    }
    const words = made('followed my plan, took one trade and stopped', [])
    const picture = made('', [{ id: 's1', attachmentId: 'att-00000001', role: 'entry', caption: '', width: null, height: null }])
    for (const data of [words, picture]) expect([data.missed, isSaidOnly(data), isTypedSaidOnly(data), inNoFigure(data)]).toEqual([false, true, true, true])
    // The same words with no note behind them are a thought.
    expect(isSaidOnly({ ...words, noteIds: [] })).toBe(false)
  })

  it('"One trade" chosen by hand on its page makes a thought a trade he typed', () => {
    const thought = typedInBox('felt rushed, moved my stop')
    expect(isSaidOnly(thought.data)).toBe(false)
    const one = setKindByHand(thought.data, 'trade', config)
    expect([one.kind, one.reader.dismissed.includes(ONE_TRADE_KEY), isSaidOnly(one)]).toEqual(['trade', true, true])
  })

  it('the keys it reads are the reader’s own', () => {
    expect(TOOK_IT_KEY).toBe(MISSED_KEY)
    const run = readEntry('took 2 longs, both stopped', readerContext(config, [], NOW, speller)).suggestions.find((suggestion) => suggestion.field === 'kind')
    expect(run?.key).toBe(ONE_TRADE_KEY)
  })
})

describe('every way his own words make a trade, each said only', () => {
  it('the quick box, and "I took it" on a line kept as a missed setup', () => {
    expect(isSaidOnly(typedInBox('mes long 6915, stopped out').data)).toBe(true)
    const kept = typedInBox('missed the MES long at 6915.50, didnt take it')
    expect(kept.data.missed).toBe(true)
    const took = takenAndRead(kept, config, [], speller, counter())
    expect(took).toMatchObject({ missed: false, instrument: 'MES', direction: 'long', entryPrice: 691_550 })
    expect(isSaidOnly(took)).toBe(true)
  })

  it('"Log as a trade" from a note, and a trade entered by hand on the trade page', () => {
    const note: Note = { id: 'note-1', kind: 'note', title: 'MES long', content: { type: 'doc', content: [] }, plainText: 'swept the low, took the 5m fvg at 6912, out 6921', captions: '', tags: [], collapsed: false, createdAt: NOW, updatedAt: NOW, deletedAt: null, revision: 1, extra: {} }
    const seed = entryFromNote(note, { zone: config.profile.timeZone })
    const fromNote = planReading({ id: 'from-note', data: { ...newEntryData(NOW, config, null, counter('n')), draft: false, rawText: seed.rawText, noteIds: [note.id] } }, config, [], speller, counter()).data
    expect(fromNote).toMatchObject({ instrument: 'MES', direction: 'long' })
    expect(isSaidOnly(fromNote)).toBe(true)
    // By hand: a blank new trade is no trade yet; its In price set by hand makes it one, said only.
    const blank: EntryData = { ...newEntryData(NOW, config, null, counter('h')), draft: false }
    expect(isSaidOnly(blank)).toBe(false)
    expect(isSaidOnly(setByHand(blank, 'entryPrice', 691_500, config))).toBe(true)
  })

  it('the day’s box: a trade the day reader makes from his write-up is said only', () => {
    const day = '2026-11-25'
    const cfg: JournalConfig = { ...defaultJournalConfig('America/New_York', NOW), accounts: config.accounts }
    const text = 'shorted mes 6890 at 9:40, out 6885 at 9:52. felt calm.'
    const context = dayContextFor(day, [], cfg, { speller })
    const reading = readDay(text, dayTradesFor([], day, cfg), context)
    const plan = planDay(reading, text, { entries: [], dayRecord: null, config: cfg, context }, { now: NOW, newId: counter('day').newId, speller })
    const made = plan.create.filter((data) => data.kind === 'trade')
    expect(made.length).toBeGreaterThan(0)
    for (const data of made) expect(isSaidOnly(data)).toBe(true)
  })
})

describe('every figure leaves a trade he only typed out, and says so with its count', () => {
  const cfg = journal()
  /** His copier's file brought this one: a win, $50 on one account, +2R, the plan followed. */
  const fromFile = filed(entry('file-1', { day: TODAY, instrument: 'MES', direction: 'long', entryMin: 9 * 60 + 35, exitMin: 9 * 60 + 41, entryPrice: 691_200, exitPrice: 691_300, stopPrice: 691_150, r: 200, legs: [money(5_000, 'acct-eval-1', { netFrom: 'file' })], rules: rules('followed'), confluences: [{ id: 'fvg', tf: null }] }))
  /** He typed this one: prices, money on two accounts, an R, the plan followed and the same confluence. */
  const typed = entry('typed-1', { day: TODAY, instrument: 'MES', direction: 'short', entryMin: 10 * 60 + 5, exitMin: 10 * 60 + 12, entryPrice: 691_800, exitPrice: 691_400, stopPrice: 692_000, r: 200, outcome: 'win', legs: [money(9_000, 'acct-eval-2'), money(9_000, 'acct-pa-1')], rules: rules('followed'), confluences: [{ id: 'fvg', tf: null }], rawText: 'short MES 6918 out 6914, +2r, 90 each on eval 2 and the pa' })
  /** And a thought with no trade in it. */
  const thought = entry('thought-1', { day: TODAY, rawText: 'felt tired today' })
  const all = [fromFile, typed, thought]
  const ctx = contextFor(all, cfg)

  it('the counts: one trade, one said only, and the thought counted nowhere; the money, the win and the R are the file’s alone', () => {
    const sum = summarize(all, ctx)
    expect(sum).toMatchObject({ entries: 3, said: 1, wordsOnly: 1, missed: 0, wins: 1, losses: 0, net: 5_000, netEntries: 1, accountResults: 1, r: 200, rTrades: 1 })
    expect(tradesLine(sum)).toBe('1 trade · 1 said only')
    expect(dayLine(tallyOf(sum))).toBe('1 trade · 1 W · 1 said only')
    expect(tradesShort(sum)).toBe('1 trade')
    expect(holdsSaid(sum, 'money')).toBe('1 trade · 1 W · 1 said only · +$50')
    // A day of only what he typed says just that; a day of only a thought has no trade at all.
    const alone = summarize([typed, thought], contextFor([typed, thought], cfg))
    expect(tradesShort(alone)).toBe('1 said only')
    expect(dayLine(tallyOf(alone))).toBe('1 said only')
    const thoughtOnly = summarize([thought], ctx)
    expect([tradesLine(thoughtOnly), tradesShort(thoughtOnly), dayLine(tallyOf(thoughtOnly)), holdsSaid(thoughtOnly, 'money')]).toEqual(['0 trades', '0 trades', '0 trades', '0 trades'])
  })

  it('Stats: the overview, the win rate, R, the plan, the Process boxes, each day, the running total, the breakdown and the accounts', () => {
    const overview = computeOverview(all, ctx)
    expect(overview).toMatchObject({ entries: 1, said: 1, wordsOnly: 1, wins: 1 })
    expect([overview.net.value, overview.net.n, overview.winRate.n, overview.averageR.n, overview.plan.n]).toEqual([5_000, 1, 1, 1, 1])
    expect(processMatrix(all, ctx).boxes.flatMap((box) => box.ids)).toEqual(['file-1'])
    expect(dailySeries(all, ctx)).toEqual([{ day: TODAY, entries: 1, trades: 1, net: 5_000, moneyEntries: 1, r: 200, rTrades: 1 }])
    expect(equitySeries(all, ctx).points.map((point) => point.id)).toEqual(['file-1'])
    expect(breakdown(all, 'confluence', ctx).rows.map((row) => [row.key, row.entries, row.net.value])).toEqual([['fvg', 1, 5_000]])
    expect(accountCards(all, ctx).accounts.map((card) => card.key)).toEqual(['acct-eval-1'])
    expect(markStats({ kind: 'confluence', id: 'fvg' }, all, { scope: { type: 'all' }, period: { type: 'all' } }, ctx)).toMatchObject({ trades: 1, wins: 1, netCents: 5_000 })
    expect(tellsOf(typed, all, all, cfg)).toEqual([])
  })

  it('the calendar, the day page, the trade page, the Log and the legs: "Said only", and no result', () => {
    const cell = dayOf(TODAY, all, ctx)
    expect(Object.fromEntries(cell.marks.map((mark) => [mark.id, mark.mark]))).toEqual({ 'file-1': 'up', 'typed-1': 'none', 'thought-1': 'none' })
    expect(cell.plan).toEqual(['followed'])
    expect(cardOf(typed, 2, ctx)).toMatchObject({ saidOnly: true, cents: null, points: null, r: null, outcome: null, tone: null })
    expect(cardOf(thought, 3, ctx)).toMatchObject({ saidOnly: false, cents: null, outcome: null, tone: null })
    expect(accountsOfDay(all, ctx)).toBe(1)
    expect(accountFigures(all, ctx).map((figure) => [figure.key, figure.cents])).toEqual([['acct-eval-1', 5_000]])
    expect(headlineOfEntry(typed, ctx, 'money')).toMatchObject({ saidOnly: true, mark: 'none', net: null, r: null, noResult: null })
    expect(headlineOfEntry(thought, ctx, 'money')).toMatchObject({ saidOnly: false, noResult: 'no-trade' })
    expect(rowFacts(typed, ctx)).toMatchObject({ saidOnly: true, toldQ: false, mark: 'none', outcome: null, tone: null, r: null })
    expect(rowFacts({ ...typed, data: { ...typed.data, said: { at: NOW, via: 'typed' } } }, ctx).toldQ).toBe(true)
    expect(totalLine(typed.data, cfg, 'money')).toBe('2 accounts · said only, no result until your file confirms it')
    // His typed money is his words: the accounts line names the accounts, not a figure.
    expect(accountsLine(typed.data, cfg, 'money')).toBe('Eval 2, PA 1')
    expect(netFact(typed.data, cfg, 'money')).toBeNull()
    expect(entryNet(typed.data, { config: cfg }).known).toBe(false)
    expect(drawable(typed.data)).toBe(false)
  })

  it('the size, the market and the accounts carried over from his last trade are kept for the file and never told as his', () => {
    const last = filed(entry('last', { instrument: 'MES', legs: [money(5_000, 'acct-eval-1'), money(5_000, 'acct-eval-2')], contracts: 2 }))
    const after = (rawText: string): Entry => ({ id: 'box-2', revision: 1, createdAt: NOW, updatedAt: NOW, deletedAt: null, data: planQuickReading({ id: 'box-2', data: { ...newEntryData(NOW, config, last, counter('new')), draft: false, rawText } }, config, [last], speller, counter()).data })
    const shown = (one: Entry): unknown[] => {
      const card = cardOf(one, null, ctx)
      const row = rowFacts(one, ctx)
      return [card.contracts, card.instrument, row.size, row.accounts, accountsLine(asSaid(one.data), config, 'money')]
    }
    const plain = after('long mes 6999 stop 6995 off .79 5m, stopped 9:46')
    expect(plain.data).toMatchObject({ contracts: 2, instrument: 'MES', origins: { contracts: { from: 'default' } } })
    expect(plain.data.legs.map((leg) => leg.origin?.from)).toEqual(['default', 'default'])
    expect(shown(plain)).toEqual([null, 'MES', 'MES', 0, ''])
    // No market in his words: the last one is a guess, and the page asks for it.
    const bare = after('long 6999 stop 6995, stopped 9:46')
    expect(shown({ ...bare, data: { ...bare.data, instrument: 'MES', origins: { ...bare.data.origins, instrument: { from: 'default' } } } })).toEqual([null, null, '', 0, ''])
    // What he said, he is told: a size, and an account he named.
    expect(shown(after('long 3 mes 6999 stop 6995, stopped 9:46')).slice(0, 3)).toEqual([3, 'MES', '3 MES'])
    const oneLess = after('long mes 6999 stop 6995, stopped 9:46. copier missed Eval 2')
    expect(shown(oneLess)).toEqual([null, 'MES', 'MES', 1, 'Eval 1, 1 not taken'])
    // The file's own size and accounts, and a trade that is not only said, are as they were.
    expect(asSaid(filed(plain).data)).toEqual(filed(plain).data)
    expect(shown(filed(plain)).slice(0, 4)).toEqual([2, 'MES', '2 MES', 2])
  })

  it('Study, the export, the look-alike line and Q’s receipt', () => {
    expect(howItWent(typed.data, cfg, { type: 'all' }, 'money')).toMatchObject({ mark: 'none', figure: null, r: null, words: 'Said only: no result until your file confirms it' })
    expect(contextOf(typed.data, cfg, TODAY)).toContain('Said only')
    expect(titleOf(typed.data, cfg, TODAY)).toMatch(/ · said only$/)
    const [header, ...rows] = parseCsv(entriesToCsv([typed], cfg))
    const column = (name: string): string[] => rows.map((row) => row[header!.indexOf(name)]!)
    expect(column('R')).toEqual(['', ''])
    expect(column('outcome')).toEqual(['', ''])
    expect(column('net')).toEqual(['', ''])
    expect(column('net basis')).toEqual(['said only', 'said only'])
    const later = filed(entry('later', { day: '2026-11-30', confluences: [{ id: 'fvg', tf: null }] }))
    expect(lookAlikeLine(later, { entry: typed, score: 1, sharedWeight: 1, totalWeight: 1, shared: [] }, cfg, 'money')).toBe('This looks like one you typed on Fri Nov 27 (said only).')
    // Q adds his words to a trade he typed: it says it stays said only.
    expect(receipt(typed.data, cfg, true)).toContain('It stays said only until your import confirms the fill.')
  })
})

describe('nothing of his words is worked into a result while it is said only', () => {
  const cfg = journal()

  it('the Accounts line opens to no money sum, and the Net field has no worked hint', () => {
    const typed = typedInBox('long MES 6915.50 at 9:42, out 6920, 2 contracts on eval 1', 'box-1', cfg)
    expect([isSaidOnly(typed.data), typed.data.legs.length]).toEqual([true, 1])
    expect(netArithmetic(typed.data, cfg)).toEqual([])
    expect(workedNet(typed.data.legs[0]!, typed.data, cfg.profile)).toBeNull()
    const typedMoney = typedInBox('long MES 6915.50 at 9:42, out 6920, +$90 on pa 1', 'box-2', cfg)
    expect([isSaidOnly(typedMoney.data), netArithmetic(typedMoney.data, cfg)]).toEqual([true, []])
    // The same trade from the file: its sum and its hint, as before.
    const fromFile = filed(typed)
    expect(netArithmetic(fromFile.data, cfg)).toEqual(['4.5 pts × $5 × 2 × 1 account = +$45, before fees'])
    expect(workedNet(fromFile.data.legs[0]!, fromFile.data, cfg.profile)?.cents).toBe(4_500)
  })

  it('the Result row (Study after the reveal, Side by side) works out no Win and no R', () => {
    const typed = typedInBox('long MES 6915.50 at 9:42 stop 6910.50, out 6925.50, 2 contracts', 'box-3', cfg)
    const result = (data: EntryData): Array<[string, string, string]> => (factRows(data, cfg, { today: TODAY, unit: 'money', tells: [] }).find((row) => row.id === 'result')?.facts ?? []).map((fact) => [fact.id, fact.text, fact.state])
    expect(isSaidOnly(typed.data)).toBe(true)
    expect(result(typed.data)).toEqual([])
    expect(howItWent(typed.data, cfg, { type: 'all' }, 'money').words).toBe('Said only: no result until your file confirms it')
    // His own words of how it went stay his ("hit my target": from his words), never worked out.
    const told = typedInBox('long MES 6915.50 at 9:42, hit my target', 'box-4', cfg)
    expect(result(told.data)).toEqual([['outcome', 'Win', 'words']])
    // From the file the numbers tell it, dim.
    expect(result(filed(typed).data)).toEqual([['outcome', 'Win', 'dim'], ['r', '+2R', 'dim']])
  })

  it('the export and the day card carry no points and no winners or losers for it; a setup not taken keeps its points', () => {
    const typed = typedInBox('long MES 6915.50 at 9:42 stop 6910.50, out 6925.50, 2 contracts', 'box-5', cfg)
    const run = typedInBox('took 4-5 trades in the hour, 3 winners 1 loser', 'run-1', cfg)
    const missed = entry('missed-1', { missed: true, instrument: 'MES', direction: 'long', entryPrice: 610_400, exitPrice: 612_000, rawText: 'watched the long off the 5m fvg, didnt take it' })
    expect([run.data.kind, isSaidOnly(run.data), run.data.winners, run.data.losers]).toEqual(['run', true, 3, 1])
    const [header, ...rows] = parseCsv(entriesToCsv([typed, run, missed], cfg))
    const cells = (id: number, names: string[]): string[] => names.map((name) => rows[id]![header!.indexOf(name)]!)
    expect(cells(0, ['points', 'R', 'outcome'])).toEqual(['', '', ''])
    expect(cells(1, ['trades in run', 'winners', 'losers'])).toEqual(['4 to 5', '', ''])
    expect(cells(2, ['points', 'R', 'outcome'])).toEqual(['16', '', ''])
    const card = cardOf(run, 1, contextFor([run], cfg))
    expect([card.saidOnly, card.runCount, card.runTally]).toEqual([true, '4 to 5 trades', null])
  })
})

describe('the day’s numbers go by the trades that count', () => {
  it('a trade typed before the one from the file and a note leave it Trade 1 of 1, as the day’s count and its tell say', () => {
    const cfg = journal()
    const typed = entry('typed-1', { instrument: 'MES', direction: 'short', entryMin: 9 * 60 + 35, entryPrice: 691_800, rawText: 'short MES 6918 at 9:35' })
    const note = entry('note-1', { rawText: 'felt tired today' })
    const missed = entry('missed-1', { missed: true, instrument: 'MES', direction: 'long', entryMin: 9 * 60 + 50, rawText: 'sat out the 9:50 long' })
    const fromFile = filed(entry('file-1', { instrument: 'MES', direction: 'long', entryMin: 10 * 60 + 5, exitMin: 10 * 60 + 9, entryPrice: 691_200, exitPrice: 691_300, r: 100 }))
    const day = [note, typed, missed, fromFile]
    const numbers = tradeNumbers(day)
    expect([...numbers]).toEqual([['file-1', 1]])
    expect(dayLine(tallyOf(summarize(day, contextFor(day, cfg))))).toMatch(/^1 trade · 1 W/)
    expect(tellsOf(fromFile, day, day, cfg)).toEqual(['first'])
    expect(placeInDay(fromFile.data, numbers.get('file-1') ?? null, numbers.size)).toEqual({ label: null, index: 0, total: 1 })
    expect([typed, missed, note].map((item) => placeInDay(item.data, numbers.get(item.id) ?? null, numbers.size).label)).toEqual(['Said only', 'Not taken', 'Note'])
    expect(cardOf(typed, numbers.get('typed-1') ?? null, contextFor(day, cfg)).number).toBeNull()
  })
})

describe('the Starred shelf’s tile of numbers', () => {
  it('a setup not taken keeps its points; a trade only said has none; one from the file has them', () => {
    const prices = { instrument: 'MES' as const, direction: 'long' as const, entryPrice: 610_400, exitPrice: 612_000 }
    const missed = entry('missed-1', { ...prices, missed: true, rawText: 'watched the long off the 5m fvg, didnt take it' })
    const typed = entry('typed-1', { ...prices, rawText: 'long MES 6104 out 6120' })
    const fromFile = filed(entry('file-1', { ...prices, r: 200 }))
    expect([shelfPoints(missed.data), shelfPoints(typed.data), shelfPoints(fromFile.data)]).toEqual([1_600, null, 1_600])
  })
})

describe('a picture that arrives on a trade only said', () => {
  it('comes after the result his words tell, as on a trade from the file; before it while none is told', () => {
    const role = (line: string): string => arrivalRole(typedInBox(line).data, config)
    expect(role('long mes off the asia low, hit my target')).toBe('after')
    expect(role('took the long, +2r')).toBe('after')
    expect(role('long MES 6915.50, out 6920')).toBe('after')
    expect(role('short nq from the 15m ob')).toBe('entry')
    // Told to Q: the same.
    const told = typedInBox('long mes off the asia low, hit my target', 'told-1')
    expect(arrivalRole({ ...told.data, said: { at: NOW, via: 'voice' } }, config)).toBe('after')
    // A setup he did not take goes by its Out price alone, as before.
    const missed = entry('missed-1', { missed: true, outcome: 'win', direction: 'long', entryPrice: 610_400 })
    expect([arrivalRole(missed.data, config), arrivalRole({ ...missed.data, exitPrice: 612_000 }, config)]).toEqual(['entry', 'after'])
  })
})

describe('what a said-only entry waits for, said where he looks: never a promise no import keeps', () => {
  const cfg = journal()
  const zone = cfg.profile.timeZone
  const tIn = Date.UTC(2026, 10, 27, 14, 42)
  const onFile = (id: string, patch: Partial<EntryData> = {}): Entry =>
    entry(id, { instrument: 'MES', direction: 'long', entryMin: 9 * 60 + 42, exitMin: 9 * 60 + 47, imported: { source: 'tradesyncer', at: tIn, contract: 'MESZ6', trades: [{ account: 'Sample-1', key: id }], tIn, tOut: tIn + 300_000 }, ...patch })

  it('a trade typed before its day’s file: the import confirms it', () => {
    const typed = typedInBox('long MES 6915.50 at 9:42, out 6920', 'box-1', cfg)
    expect(saidWait(typed.data, [typed], zone)).toBe('import')
    expect(`Saved: ${savedSaidLine('import')}`).toBe('Saved: said only until your copier file confirms it')
    expect(saidHead('import')).toBe('Said only · counts once your Tradesyncer import confirms the fill')
  })

  it('a trade typed once its day’s file holds a trade like it: no import fills it now, so it says to link it', () => {
    const typed = typedInBox('long MES 6915.50 at 9:42, out 6920, textbook', 'box-1', cfg)
    const file = onFile('file-1')
    expect(saidWait(typed.data, [file, typed], zone)).toBe('link')
    expect(linkCandidates(typed, [file, typed], zone).map((item) => item.id)).toEqual(['file-1'])
    expect(`Saved: ${savedSaidLine('link')}`).toBe('Saved: said only. Your file for that day is in: open it and choose Link')
    expect(saidHead('link')).toBe('Said only · your file for that day is in: link it to its trade below')
    // The file's only trade that day is an NQ short: nothing like his MES long, whose own file may still come.
    const other = onFile('file-2', { instrument: 'NQ', direction: 'short' })
    expect(saidWait(typed.data, [other, typed], zone)).toBe('import')
  })

  it('a run: no file fills it, the file’s trades of those minutes count; one he typed has no Link, one told to Q keeps it', () => {
    const run = typedInBox('took 4-5 trades in the hour, 3 winners', 'run-1', cfg)
    const file = onFile('file-1')
    expect(saidWait(run.data, [file, run], zone)).toBe('run')
    expect(`Saved: ${savedSaidLine('run')}`).toBe('Saved: said only. The trades in your copier file are the ones counted')
    expect(saidHead('run')).toBe('Said only · the trades in your Tradesyncer file for those minutes are the ones counted')
    expect([linkable(run.data), linkCandidates(run, [file, run], zone)]).toEqual([false, []])
    // Told to Q as a trade, "Several" chosen after: Link as before.
    const told = entry('told-run', { kind: 'run', instrument: 'MES', direction: 'long', rawText: 'Log a trade. Scalped MES longs off the open', said: { at: NOW, via: 'voice' } })
    expect([isSaidOnly(told.data), linkable(told.data)]).toEqual([true, true])
    expect(linkCandidates(told, [told, file], zone).map((item) => item.id)).toEqual(['file-1'])
  })

  it('the tag’s title and the one-time help say only what is true for a trade and a run alike', () => {
    expect(saidTitle(false, false)).toBe('You typed it. It counts once your Tradesyncer import confirms the fill, or once you link it to the trade your file brought.')
    expect(saidTitle(true, true)).toBe('You told Q. Your words, not fills: the trades your Tradesyncer import brings for those minutes are the ones counted.')
    expect(SAID_ONLY_HELP).toBe('Said only: a trade you type is your words, not a fill. It counts in no total, win rate or R: only the trades in your copier file do. Import the day’s file, and link any it does not match on its page.')
  })
})

describe('a run he typed, and the trades the file brings for those minutes', () => {
  it('the run is said only and never doubles them: the file’s trades are the ones counted, and no file trade fills the run', () => {
    const cfg = journal()
    const run = entry('run-1', { day: TODAY, kind: 'run', windowStartMin: 9 * 60 + 30, windowEndMin: 10 * 60 + 30, tradeCountMin: 4, tradeCountMax: 5, winners: 3, losers: 1, legs: [money(30_000, 'acct-eval-1')], origins: { window: words('window:09:30-10:30') }, rawText: 'took 4-5 trades in the hour, 3 winners' })
    const trades = [0, 10, 20, 30].map((at, n) => filed(entry(`t${n}`, { day: TODAY, instrument: 'MES', direction: 'long', entryMin: 9 * 60 + 35 + at, exitMin: 9 * 60 + 38 + at, r: n === 3 ? -100 : 100, legs: [money(n === 3 ? -2_500 : 7_500, 'acct-eval-1', { netFrom: 'file' })] })))
    const sum = summarize([run, ...trades], contextFor([run, ...trades], cfg))
    expect(sum).toMatchObject({ entries: 5, said: 1, wins: 3, losses: 1, net: 20_000, netEntries: 4 })
    expect(tradesLine(sum)).toBe('4 trades · 1 said only')
  })
})

describe('the import confirms a trade he typed: it gets the fill and counts, once', () => {
  const A1 = 'DEMO-000000-01'
  const T_IN = Date.UTC(2026, 10, 27, 14, 42)
  let fillId = 0
  const fill = (t: number, side: 'buy' | 'sell', price: number): FileFill => ({ t, account: A1, contract: 'MESZ6', side, qty: 1, price: Math.round(price * 10_000), fillId: String(++fillId), orderId: null, feeCents: null })
  const file: ParsedFile = { kind: 'fills', name: 'fills.csv', accounts: [A1], fills: [fill(T_IN, 'buy', 6915.5), fill(T_IN + 5 * 60_000, 'sell', 6920)], orders: [], pairs: [], rows: 2, skipped: 0, warnings: [], zoned: false, completeFrom: null }
  const importing = (): JournalConfig => {
    const made = journal()
    made.accounts[0]!.platformIds = [A1]
    return made
  }

  it('the typed entry is filled: the file’s numbers and mark on his words, counted once', () => {
    const cfg = importing()
    const typed = typedInBox('long MES 6915.50 at 9:42, out 6920', 'box-1', cfg)
    expect(journalClock(T_IN, cfg.profile.timeZone).minutes).toBe(9 * 60 + 42)
    const plan = planImport([file], { entries: [typed], config: cfg }, { now: NOW, newId: counter('leg').newId })
    expect(plan.entries.map((item) => [item.action, item.entryId])).toEqual([['fills', 'box-1']])
    expect(plan.entries[0]!.line.note).toBe('Adds numbers to your 9:42 MES long')
    const confirmed: Entry = { ...typed, data: sanitizeEntryData(plan.entries[0]!.data, NOW) }
    expect(confirmed.data.imported?.tIn).toBe(T_IN)
    expect(confirmed.data.rawText).toBe(typed.data.rawText)
    expect([isSaidOnly(confirmed.data), isCounted(confirmed)]).toEqual([false, true])
    const sum = summarize([confirmed], contextFor([confirmed], cfg))
    expect(sum).toMatchObject({ entries: 1, said: 0, netEntries: 1 })
    expect(tradesLine(sum)).toBe('1 trade')
  })

  it('his "+2r" never turns the file’s loss into a win: typed before the import, or added to his words after it', () => {
    const cfg = importing()
    const lost: ParsedFile = { ...file, fills: [fill(T_IN, 'buy', 6915.5), fill(T_IN + 5 * 60_000, 'sell', 6910)] }
    const confirm = (typed: Entry): Entry => {
      const plan = planImport([lost], { entries: [typed], config: cfg }, { now: NOW, newId: counter('leg').newId })
      expect(plan.entries.map((item) => [item.action, item.entryId])).toEqual([['fills', typed.id]])
      return { ...typed, data: sanitizeEntryData(plan.entries[0]!.data, NOW) }
    }
    const before = confirm(typedInBox('long MES 6915.50 at 9:42, +2r', 'box-1', cfg))
    expect([before.data.r, before.data.origins.r?.from, before.data.exitPrice, before.data.stopPrice]).toEqual([200, 'words', 691_000, null])
    const plain = confirm(typedInBox('long MES 6915.50 at 9:42', 'box-2', cfg))
    const after: Entry = { ...plain, data: planReading({ id: plain.id, data: { ...plain.data, rawText: `${plain.data.rawText}\n+2r` } }, cfg, [], speller, counter('again')).data }
    expect([after.data.r, after.data.origins.r?.from]).toEqual([200, 'words'])
    for (const confirmed of [before, after]) {
      expect([isCounted(confirmed), outcomeOf(confirmed.data, PLAIN), markOf(confirmed.data, PLAIN)]).toEqual([true, 'loss', 'down'])
      expect(summarize([confirmed], contextFor([confirmed], cfg))).toMatchObject({ wins: 0, losses: 1, r: 0, rTrades: 0, net: -2_750, netEntries: 1 })
      // Q reads the same: a loss with no R, the file's money.
      expect(indexJournal([confirmed], cfg, '2026-11-30').rows[0]).toMatchObject({ outcome: 'loss', r: null, gross: -2_750 })
    }
  })

  it('a typed one and one told to Q both fit the trade by its time: the typed one is filled, the told one waits for Link, and it counts once', () => {
    const cfg = importing()
    const typed = typedInBox('long MES at 9:42, felt rushed', 'box-1', cfg)
    const told: Entry = { ...typedInBox('Long MES at 9:42 after the sweep', 'told-1', cfg), id: 'told-1' }
    told.data = { ...told.data, said: { at: NOW, via: 'voice' } }
    const plan = planImport([file], { entries: [told, typed], config: cfg }, { now: NOW, newId: counter('leg').newId })
    expect(plan.entries.map((item) => [item.action, item.entryId])).toEqual([['fills', 'box-1']])
    expect(plan.warnings.some((line) => line.includes('you also told Q about it') && line.includes('That entry stays said only, so the trade counts once.'))).toBe(true)
    const after = [{ ...typed, data: sanitizeEntryData(plan.entries[0]!.data, NOW) }, told]
    expect(summarize(after, contextFor(after, cfg))).toMatchObject({ entries: 2, said: 1, netEntries: 1 })
  })
})
