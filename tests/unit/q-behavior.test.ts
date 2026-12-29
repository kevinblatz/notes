import { describe, it, expect } from 'vitest'
import { defaultJournalConfig } from '@shared/trades/defaults'
import { newEntryData } from '@shared/trades/reader/apply'
import type { Entry, EntryData } from '@shared/trades/types'
import { addDays, momentOf } from '@shared/trades/time'
import { CT } from '@shared/bias/clock'
import { displayTime, entryClock } from '../../src/renderer/src/q/behavior/time'
import { indexJournal } from '../../src/renderer/src/q/insights/model'
import { brief, filters, isBehaviorQuestion, topicOf } from '../../src/renderer/src/q/behavior/questions'
import { report, directionStats, limitedComparison, profitLine, ratingOf, type Inputs, type MomentHint } from '../../src/renderer/src/q/behavior/report'
import {
  changeCheckins,
  checkinText,
  dayKey,
  decodeCheckins,
  emptyCheckins,
  mergeBackup,
  readCheckins,
  setCheckin,
  tradeKey
} from '../../src/renderer/src/q/behavior/checkins'
import { pathAfter, type Bars } from '../../src/renderer/src/q/behavior/path'
import { LIVE_GRACE_MS, MINUTE_MS } from '../../src/renderer/src/q/research/decisions'
import { MIN_DAYS, MIN_SAMPLE } from '../../src/renderer/src/q/sample'

const zone = CT
const day = '2026-11-16'
const today = '2026-11-30'
const now = momentOf(today, 900, zone)
const t0 = momentOf(day, 570, zone)
const step = 60_000
const config = defaultJournalConfig(zone, t0)
/**
 * A trade his copier's file brought, at its own minutes on the journal's clock: only an import
 * makes a trade (math.ts `isSaidOnly`), so Behavior reads it. A setup he did not take, an entry
 * with no time of its own (his words only) and a patch that names `imported` have no such mark.
 */
function make(id: string, minute: number, r: number | null, extra: Partial<EntryData> = {}): Entry {
  const time = momentOf(extra.day ?? day, minute, zone)
  const data: EntryData = {
    ...newEntryData(time, config),
    day,
    entryMin: minute,
    exitMin: minute + 2,
    instrument: 'MES',
    direction: 'long',
    r,
    draft: false,
    ...extra
  }
  if (!('imported' in extra) && !data.missed && data.entryMin !== null) {
    const tIn = momentOf(data.day, data.entryMin, zone)
    data.imported = { source: 'tradesyncer', at: tIn, contract: 'MESZ6', trades: [{ account: 'Sample-1', key: id }], tIn, tOut: data.exitMin === null ? null : momentOf(data.day, data.exitMin, zone) }
  }
  return { id, revision: 1, createdAt: time, updatedAt: time, deletedAt: null, data }
}
const series = (n = 90): Bars => ({
  symbol: 'MES',
  intervalMs: step,
  bars: Array.from({ length: n }, (_, i) => ({ time: t0 + i * step, open: 100 + i, high: 103 + i, low: 99 + i, close: 101 + i }))
})
// Moments here were written live, at their moment, unless a test says otherwise.
function source(entries: Entry[], moments: MomentHint[] = [], data = series()): Inputs {
  const live = moments.map((m) => ({ writtenAt: m.at, ...m }))
  return { config, journal: indexJournal(entries, config, today, now, CT), entries, moments: live, notes: emptyCheckins(), data, now }
}
const moment = (entryId?: string): MomentHint => ({
  id: 'book',
  kind: 'idea',
  symbol: 'MES',
  at: t0,
  text: 'Considering long MES',
  direction: 'long',
  entryId
})

describe('direction checks use full candles and no inferred executions', () => {
  it('skips the partial entry bar and includes exactly the requested period', () => {
    const bars = series()
    expect(pathAfter(bars, 'MES', t0 + 5000, 'long', 15, now)).toMatchObject({
      at: t0 + step,
      until: t0 + step * 16,
      open: 101,
      close: 116,
      move: 15,
      adverse: 1,
      favorable: 17,
      aligned: true
    })
    expect(pathAfter(bars, 'MES', t0, 'short', 30, now)).toMatchObject({ move: -30, adverse: 32, favorable: 1, aligned: false })
  })
  it('rejects missing, partial and corrupt windows', () => {
    const bars = series()
    expect(pathAfter(undefined, 'MES', t0, 'long', 30, now)).toBe('missing')
    expect(pathAfter(bars, 'ES', t0, 'long', 30, now)).toBe('market')
    expect(pathAfter(bars, 'MES', null, 'long', 30, now)).toBe('time')
    expect(pathAfter(bars, 'MES', t0 - step, 'long', 30, now)).toBe('outside')
    expect(pathAfter(bars, 'MES', t0, 'long', 30, t0 + step * 29)).toBe('future')
    expect(pathAfter({ ...bars, intervalMs: 4 * step }, 'MES', t0, 'long', 30, now)).toBe('interval')
    expect(pathAfter({ ...bars, bars: bars.bars.filter((_, i) => i !== 6) }, 'MES', t0, 'long', 30, now)).toBe('gap')
    expect(
      pathAfter({ ...bars, bars: bars.bars.map((b, i) => (i === 1 ? { ...b, close: NaN } : b)) }, 'MES', t0, 'long', 30, now)
    ).toBe('bad prices')
  })
  it('includes flat moves in the denominator without counting them as correct calls', () => {
    const bars = series()
    const flat = { ...bars, bars: bars.bars.map((b, i) => (i === 29 ? { ...b, close: 100, low: 99 } : b)) }
    const result = report(source([make('1', 570, 100), make('2', 580, 100)], [], flat))
    // Counts with their n; the rate itself waits for the shared minimum.
    expect(directionStats(result.paths)).toMatchObject({ count: 2, aligned: 1, flat: 1, pct: 'not enough yet: 2 of 30' })
  })
  it('keeps pre-entry calls distinct from backfilled bias and losing executions', () => {
    const rows = [
      make('a', 575, -100, { bias: 'bearish' }),
      make('b', 585, 100, { bias: 'bullish', direction: 'short' }),
      make('c', 600, -100)
    ]
    const m = [moment('a'), { ...moment('b'), at: t0 + 16 * step }, { ...moment('c'), symbol: 'NQ' }]
    const r = report(source(rows, m))
    expect(r.groups.bias.map((g) => g.items.map((d) => d.id))).toEqual([['a'], ['b']])
    expect(r.correctLost.map((d) => d.id)).toEqual(['a'])
    expect(r.groups.calls[1]!.items[0]!.id).toBe('b')
    expect(r.alignedLoss.map((d) => d.id)).toEqual(['c', 'a'])
  })
  it('does not grade execution against a window that ended before entry', () => {
    const r = report(source([make('a', 605, -100)], [moment('a')]))
    expect(r.reads).toHaveLength(1)
    expect(r.correctLost).toEqual([])
  })
  it('separates marked stop-outs from exit prices that just match the stop', () => {
    const a = make('a', 570, -100, { stopPrice: 630000, exitPrice: 630000 })
    const b = make('b', 575, -100)
    const c = make('c', 580, -100, { exitMin: 611 })
    const doc = source([a, b, c])
    doc.notes.trades[tradeKey(b)] = { at: now, exit: 'stopped' }
    doc.notes.trades[tradeKey(c)] = { at: now, exit: 'stopped' }
    const r = report(doc)
    expect(r.groups.stopped.map((g) => g.items.map((d) => d.id))).toEqual([['b'], ['a']])
  })
  it('counts a pass or a linked idea as said at the time only when its written time proves it', () => {
    const rows = [make('a', 580, 100)]
    expect(report(source(rows, [{ ...moment(), kind: 'pass', id: 'live' }])).passes.map((d) => d.id)).toEqual(['pass-live'])
    const late = report(source(rows, [{ ...moment(), kind: 'pass', id: 'replay', writtenAt: t0 + 10 * step }]))
    expect(late.passes).toEqual([])
    expect(late.unproven).toBe(1)
    const linked = (writtenAt: number | undefined) =>
      report(source(rows, [{ ...moment('a'), writtenAt }])).reads.filter((d) => d.read.source === 'Linked idea').length
    expect(linked(t0)).toBe(1)
    expect(linked(t0 + 20 * step)).toBe(0)
  })
  it('keeps counting his 0.8.1 passes and pre-entry ideas, which have no written time, after he upgrades', () => {
    // 0.8.1 saved every pass and idea as he said it (coach.ts, `logDecision(kind, body, appNow())`),
    // so each was written at its moment: research/decisions.ts writtenTime.
    const rows = [make('a', 580, 100)]
    const old = report(source(rows, [{ ...moment(), kind: 'pass', id: 'old', writtenAt: undefined }]))
    expect(old.passes.map((d) => d.id)).toEqual(['pass-old'])
    expect(old.unproven).toBe(0)
    expect(old.groups.taken[1]!.items.map((d) => d.id)).toEqual(['pass-old'])
    const idea = report(source(rows, [{ ...moment('a'), writtenAt: undefined }]))
    expect(idea.reads.filter((d) => d.read.source === 'Linked idea').map((d) => d.id)).toEqual(['a'])
    expect(idea.groups.bias[0]!.items.map((d) => d.id)).toEqual(['a'])
    // Said after the fill it is no pre-entry idea, written time or not.
    expect(report(source(rows, [{ ...moment('a'), at: t0 + 11 * step, writtenAt: undefined }])).reads.filter((d) => d.read.source === 'Linked idea')).toEqual([])
    // A note proves no pass or idea in either version: Behavior reads none.
    const note = report(source(rows, [{ ...moment('a'), kind: 'note', writtenAt: undefined }, { ...moment(), kind: 'note', id: 'n', writtenAt: undefined }]))
    expect(note.passes).toEqual([])
    expect(note.reads.filter((d) => d.read.source === 'Linked idea')).toEqual([])
  })
  it('counts a missed setup as a pass only when it was logged at the moment it names', () => {
    const late = momentOf(day, 16 * 60 + 12, zone) // 4:12 PM, long after the morning's move
    const rows = [
      make('a', 570, 100),
      // Logged at 9:35, the minute it names: said at the time.
      make('live', 575, null, { missed: true, rawText: 'passed on the MES long' }),
      // "passed on the MES long at 9:40", typed at 4:12 PM: hindsight, as in Q's "I passed on…" or the quick box.
      make('later', 580, null, { missed: true, loggedAt: late, rawText: 'passed on the MES long at 9:40' }),
      // No time named: nothing shows when the pass was.
      make('untimed', 585, null, { missed: true, loggedAt: late, entryMin: null, rawText: 'passed on a long' }),
      // Typed later, but a pass bookmark made live at 9:45 and linked to it is the proof.
      make('bookmarked', 590, null, { missed: true, loggedAt: late })
    ]
    const live = (id: string, at: number, entryId?: string): MomentHint => ({ ...moment(entryId), id, kind: 'pass', at })
    const r = report(
      source(rows, [
        live('book', t0 + 15 * step, 'bookmarked'),
        // A replay bookmark written at 4:12 PM about 9:50 does not count. A 0.8.1 pass with no
        // written time does: 0.8.1 saved every pass as he said it (research/decisions.ts writtenTime).
        { ...live('replay', t0 + 20 * step), writtenAt: late },
        { ...live('old', t0 + 21 * step), writtenAt: undefined }
      ])
    )
    expect(r.passes.map((d) => d.id).sort()).toEqual(['bookmarked', 'live', 'pass-old'])
    const passed = r.groups.taken[1]!
    expect(passed.label).toBe('Passed')
    expect(passed.items.map((d) => d.id).sort()).toEqual(['bookmarked', 'live', 'pass-old'])
    // What is left out is said, with its count, in the panel and in chat; filters apply to it too.
    expect(r.unproven).toBe(3)
    expect(brief(r, 'what about trades i passed on')).toContain('3 passes not counted: not written at the time.')
    expect(report(source(rows), { symbol: 'MNQ' }).unproven).toBe(0)
    // "9:35" names the whole minute: logged by its end (and the grace), the pass was said at the time;
    // a moment later, it was not.
    const at = momentOf(day, 575, zone)
    const pass = (loggedAt: number) => report(source([make('a', 570, 100), make('m', 575, null, { missed: true, loggedAt })])).passes
    expect(pass(at + 40_000)).toHaveLength(1)
    expect(pass(at + MINUTE_MS + LIVE_GRACE_MS)).toHaveLength(1)
    expect(pass(at + MINUTE_MS + LIVE_GRACE_MS + 1)).toHaveLength(0)
    expect(pass(at - 60_000)).toHaveLength(1)
    // It keeps the time he named, and the move after it starts at the first full bar after he wrote it:
    // logged at 9:35:40, the 9:35 bar he was already watching is not counted as following his pass.
    const started = (loggedAt: number) => {
      const [d] = pass(loggedAt)
      expect(d!.at).toBe(at)
      return d!.path && typeof d!.path === 'object' ? d!.path.at : d!.path
    }
    expect(started(at + 40_000)).toBe(at + step)
    expect(started(at)).toBe(at)
    expect(started(at - 60_000)).toBe(at)
    // Told to Q ("I’m passing on it"), the same: from the first full bar after he said it; and said long
    // after the time he names ("skipped the 9:35 long") it is hindsight, however live his telling was.
    const told = (sayAt: number, patch: Partial<EntryData> = {}) => report(source([make('a', 570, 100), make('m', 575, null, { missed: true, loggedAt: sayAt, ...patch })], [live('p', sayAt, 'm')]))
    const [soon] = told(at + 40_000).passes
    expect(soon).toMatchObject({ id: 'm', at })
    expect(soon!.path).toMatchObject({ at: at + step })
    expect(told(late)).toMatchObject({ passes: [], unproven: 1 })
    // With no time named, when he told Q is when it was.
    expect(told(at + 3 * step, { entryMin: null }).passes).toMatchObject([{ id: 'm', at: at + 3 * step }])
  })
  it('counts linked skipped ideas once and never sends them into results', () => {
    const rows = [make('a', 570, 100), make('b', 580, -500, { missed: true }), make('c', 590, 10_000, { draft: true })]
    const r = report(
      source(rows, [
        { ...moment('b'), kind: 'pass' },
        { ...moment(), kind: 'pass', id: 'other' },
        { ...moment(), kind: 'pass', at: now + 1 }
      ])
    )
    expect(r.summary.n).toBe(1)
    expect(r.summary.total).toBe(100)
    expect(r.groups.taken.map((g) => g.items.length)).toEqual([1, 2])
    expect(r.passes.every((d) => d.row === undefined)).toBe(true)
  })
})

describe('behavior statistics use full unfiltered sequence then select the current decision', () => {
  it('uses the immediately preceding result and checks re-entry from the exit timestamp', () => {
    const rows = [
      make('a', 570, -100, { contracts: 1 }),
      make('b', 577, -100, { contracts: 2 }),
      make('c', 586, 200, { mistakes: [{ id: 'cut-early' }] }),
      make('d', 620, -50)
    ]
    const r = report(source(rows))
    expect(r.fast.map((d) => d.id)).toEqual(['b'])
    expect(r.afterLosses.map((d) => d.id)).toEqual(['c'])
    expect(r.groups.cutAfterLoss[0]!.items[0]?.earlyExit).toBe(true)
    expect(r.groups.upsize[0]!.items.map((d) => d.id)).toEqual(['b'])
    expect(r.groups.frequency[0]!.items.map((d) => d.following)).toEqual([0, 1, 2])
    expect(r.groups.revenge[0]!.items).toEqual([])
  })
  it('never connects two MES trades across an intervening NQ trade', () => {
    const rows = [make('a', 570, -100), make('b', 575, 100, { instrument: 'NQ' }), make('c', 580, 200)]
    const r = report(source(rows), { symbol: 'MES' })
    expect(r.fast).toEqual([])
    expect(r.groups.streak[2]!.items[0]!.id).toBe('c')
    expect(r.groups.frequency[0]!.items[0]!.following).toBe(2)
  })
  it('blocks overlap, unknown times, runs, open positions and the active day', () => {
    const a = make('a', 570, -100)
    for (const extra of [{ exitMin: null }, { exitMin: 577 }, { kind: 'run' as const }, { entryMin: null }]) {
      const r = report(source([make('a', 570, -100, extra), make('b', 577, 100)]))
      expect(r.seq.ordered.size).toBe(0)
    }
    const pending = make('open', 590, 200, {
      imported: { at: t0, tIn: t0, tOut: null, source: 'tradesyncer', contract: 'MESZ6', trades: [] }
    })
    const r = report(
      source([a, make('b', 577, 100), pending, make('c', 570, -100, { day: today }), make('d', 575, -100, { day: today })])
    )
    expect(r.seq.ordered.size).toBe(0)
    expect(r.taken).toHaveLength(4)
  })
  it('leaves a trade he only typed out of the taken trades: it is said only until a file confirms it', () => {
    // "long MES 9:35 off the sweep", typed in the journal with no file behind it.
    const typed = make('typed', 575, 100, { imported: null, rawText: 'long MES 9:35 off the sweep' })
    const r = report(source([make('a', 570, -100), typed]))
    expect(r.taken.map((d) => d.id)).toEqual(['a'])
    // The file brings it: the same trade, now taken.
    expect(report(source([make('a', 570, -100), make('typed', 575, 100)])).taken.map((d) => d.id).sort()).toEqual(['a', 'typed'])
  })
  it('uses prior active days for streaks and applies a payout to the next session only', () => {
    const doc = source([
      make('a', 570, 100),
      make('b', 570, 100, { day: '2026-11-17' }),
      make('c', 570, -50, { day: '2026-11-18' }),
      make('d', 570, 120, { day: '2026-11-19' })
    ])
    doc.notes.days[dayKey(zone, '2026-11-17')] = { payout: true, at: now }
    const r = report(doc)
    expect(r.groups.afterWins[0]!.items.map((d) => d.id)).toEqual(['c'])
    expect(r.groups.payout[0]!.items.map((d) => d.id)).toEqual(['c'])
    expect(r.groups.trend.map((g) => g.items.map((d) => d.id))).toEqual([
      ['b', 'a'],
      ['d', 'c']
    ])
    // Four trades: the amounts with their n, the share held back.
    expect(r.concentration).toBeUndefined()
    expect(r.profit).toEqual({ top: 1, topGains: 120, gains: 320, measured: 4 })
    expect(profitLine(r)).toBe('The top 1 of 4 trades made +1.2R of the +3.2R in positive results (share: not enough yet: 4 of 30).')
    expect(brief(r, 'How much came from my top trades?')).toContain('The top 1 of 4 trades made +1.2R')
    // Thirty trades over thirty days: now the share shows.
    const month = Array.from({ length: 30 }, (_, i) =>
      make('m' + i, 570, i < 3 ? 1000 : 100, { day: '2026-10-' + String(i + 1).padStart(2, '0') })
    )
    const wide = report(source(month))
    expect(wide.concentration).toBe('53%')
    expect(profitLine(wide)).toBe('The top 3 of 30 trades made +30R of the +57R in positive results (53%).')
  })
  it('never treats a paid copy as a separate decision or blends before-fee and net results', () => {
    const leg = {
      id: 'id',
      accountId: '1',
      unnamed: null,
      contracts: 2,
      instrument: null,
      status: 'taken' as const,
      netCents: 200,
      netFrom: 'file' as const,
      feesCents: 5
    }
    const doc = source([
      make('a', 570, 100, { legs: [leg, { ...leg, id: 'id2', accountId: '2' }] }),
      make('b', 580, 50, { legs: [{ ...leg, feesCents: null }] })
    ])
    expect(report(doc).summary).toMatchObject({ n: 2, measured: 1, total: 400 })
    expect(report(doc, { basis: 'gross' }).summary).toMatchObject({ n: 2, measured: 1, total: 200 })
    doc.journal.unit = 'r'
    expect(report(doc, { basis: 'net' }).summary).toMatchObject({ n: 2, measured: 2, total: 150 })
  })
  it('compares contracts on one instrument and one account with equal sample sizes', () => {
    const leg = {
      id: 'leg',
      accountId: '1',
      unnamed: null,
      contracts: 2,
      instrument: null,
      status: 'taken' as const,
      netCents: 200,
      netFrom: 'file' as const,
      feesCents: 5
    }
    const r = report(
      source([make('a', 570, 100, { legs: [leg] }), make('b', 580, 50, { legs: [{ ...leg, contracts: 4, netCents: 400 }] })])
    )
    expect(r.sizeTrend?.groups.map((g) => [g.size, g.perContract])).toEqual([
      [2, 100],
      [4, 100]
    ])
  })
})

describe('journal tags, voice markers and quick ratings', () => {
  it.each([
    ['confidence 9/10', 4.5],
    ['confidence level was five out of five', 5],
    ['Confidence 5/5, confidence 3/5', undefined],
    ['not confidence 4/5', undefined],
    ['confidence 11/10', undefined],
    ['I was confident', undefined]
  ])('extracts only explicit confidence ratings in %s', (text, expected) => {
    expect(ratingOf(text)).toBe(expected)
  })
  it('recognizes a linked self-report without guessing from profit direction and ignores negation', () => {
    const entries = [make('a', 570, 100), make('b', 575, 100)]
    const event = {
      ...moment('a'),
      kind: 'exit' as const,
      at: t0 + 2 * step,
      text: "I'm out. Took profit early because I got nervous."
    }
    const r = report(
      source(entries, [
        event,
        { ...event, id: 'event2', entryId: 'b', at: t0 + 7 * step, text: 'I never took profit early, I was not nervous.' }
      ])
    )
    expect(r.nervous.map((d) => d.id)).toEqual(['a'])
    expect(r.groups.exits[0]!.items.map((d) => d.id)).toEqual(['a'])
  })
  it('reads a matching entry confidence rating and avoids notes made after exit', () => {
    const a = make('a', 570, 100)
    const b = make('b', 575, -100)
    const m = { ...moment('a'), kind: 'entry' as const, text: "I'm in. Confidence eight out of ten." }
    const r = report(source([a, b], [m, { ...m, id: 'other', entryId: 'b', at: t0 + 7 * step }]))
    expect(r.groups.confidence[0]!.items.map((d) => d.id)).toEqual(['a'])
  })
  it('a check-in he saved after the trade last changed corrects its tags and words without changing the journal; one saved before a later change gives way to the page', () => {
    // Q asks for no check-in now, but one he saved stays his word: saved after the trade last
    // changed, it counts where it and the page differ, as it always did (confidence 2, entry late,
    // no revenge). The trade changed after it: the page counts. Both ways the difference is listed.
    const e = make('a', 570, -100, {
      rawText: 'Confidence 5/5',
      states: [{ id: 'fearful', phase: 'after' }],
      mistakes: [{ id: 'early-entry' }, { id: 'revenge' }]
    })
    const doc = source([e])
    doc.notes.trades[tradeKey(e)] = { at: now, confidence: 2, timing: 'late', revenge: 'no' }
    doc.notes.days[dayKey(zone, day)] = { at: now, sleep: 6.5 }
    const d = report(doc).taken[0]!
    expect(d).toMatchObject({ confidence: 2, confidenceFrom: 'check-in', timing: 'late', nervous: false, revenge: false, sleep: 6.5 })
    expect(d.flags).toContain('No revenge')
    expect(e.data.rawText).toBe('Confidence 5/5')
    expect(e.data.mistakes.length).toBe(2)
    const edited = { ...e, updatedAt: now + 1 }
    const after = report({ ...source([edited]), notes: doc.notes }).taken[0]!
    // The day's page in Trades says nothing about sleep: the earlier day check-in fills it in.
    expect(after).toMatchObject({ confidence: 5, confidenceFrom: 'words', timing: 'early', nervous: false, revenge: true, sleep: 6.5 })
    expect(after.flags).not.toContain('No revenge')
  })
  it('persists, merges, clears and rejects malformed input without overwriting existing settings', () => {
    let raw: string | null = null
    const storage = {
      getItem: () => raw,
      setItem: (_: string, v: string) => {
        raw = v
      }
    }
    const id = dayKey(zone, day)
    changeCheckins(storage, (notes) => setCheckin(notes.days, id, { at: now, sleep: 5 }))
    const before = readCheckins(storage)
    const extra = emptyCheckins()
    extra.days[id] = { at: now, sleep: 8 }
    expect(mergeBackup(before, extra).days[id]?.sleep).toBe(5)
    expect(() => decodeCheckins(JSON.stringify({ ...before, days: { [id]: { at: now, sleep: 50 } } }))).toThrow()
    expect(() => changeCheckins(storage, (n) => setCheckin(n.trades, 'one|123', { at: now, confidence: 12 }))).toThrow()
    expect(readCheckins(storage)).toEqual(before)
    changeCheckins(storage, (n) => setCheckin(n.days, id, { at: now }))
    expect(readCheckins(storage).days).toEqual({})
    raw = 'corrupt'
    expect(() => changeCheckins(storage, () => {})).toThrow()
    expect(raw).toBe('corrupt')
  })
})

describe('local questions', () => {
  it('reads a comparison as limited while a group comes from too few trading days, however many trades it has', () => {
    // Trades tagged revenge on the first `days` days from Nov 2, the rest on as many days from Nov 9.
    const spread = (days: number) =>
      Array.from({ length: MIN_SAMPLE + 1 }, (_, i) => [
        make('r' + i, 570 + 2 * Math.floor(i / days), -100, { day: addDays('2026-11-02', i % days), mistakes: [{ id: 'revenge' }] }),
        make('o' + i, 570 + 2 * Math.floor(i / days), 50, { day: addDays('2026-11-09', i % days) })
      ]).flat()
    // 31 revenge trades on one tilt day against 31 others on another day: 31 a side, still no comparison.
    const tilt = report(source(spread(1)))
    expect(tilt.groups.revenge.map((g) => [g.label, g.items.length, new Set(g.items.map((d) => d.day)).size])).toEqual([
      ['Tagged revenge', MIN_SAMPLE + 1, 1],
      ['Other trades', MIN_SAMPLE + 1, 1]
    ])
    expect(limitedComparison(tilt.groups.revenge)).toBe(true)
    expect(brief(tilt, 'revenge trades')).toContain('Limited comparison')
    expect(limitedComparison(report(source(spread(MIN_DAYS - 1))).groups.revenge)).toBe(true)
    // Spread over the minimum of days on each side, the same counts compare.
    const wide = report(source(spread(MIN_DAYS)))
    expect(limitedComparison(wide.groups.revenge)).toBe(false)
    expect(brief(wide, 'revenge trades')).not.toContain('Limited comparison')
    // One trade under the minimum on a side (29 of 30) is limited again, days or not.
    const short = report(source(spread(MIN_DAYS).filter((e) => e.id !== 'r0' && e.id !== 'r1')))
    expect(short.groups.revenge[0]!.items).toHaveLength(MIN_SAMPLE - 1)
    expect(limitedComparison(short.groups.revenge)).toBe(true)
  })
  it.each([
    ['Show me where I was right on direction but got stopped out', 'stopped'],
    ['When did I close early while nervous?', 'exits'],
    ['What is my directional accuracy?', 'bias'],
    ['Am I better at predicting direction than executing entries?', 'calls'],
    ['How many times was I right but got stopped out?', 'stopped'],
    ['Do I trade better with more sleep?', 'sleep'],
    ['Did I cut winners after losses?', 'cutAfterLoss'],
    ['How did I do after a payout?', 'payout'],
    ['How does my trade frequency change after a loss?', 'frequency'],
    ['What share of my profit came from my best 10 percent?', 'profit'],
    ['Am I improving or just risking more?', 'trend']
  ])('answers %s without a model', (text, topic) => {
    expect(isBehaviorQuestion(text)).toBe(true)
    expect(topicOf(text)).toBe(topic)
  })
  it.each([
    'What if I stopped after two losses?',
    'Teach me how to handle revenge',
    'Should I exit early?',
    'What is a directional bias?',
    'How can I gain confidence?',
    'I was nervous when entering that trade',
    'Log me as stopped out',
    'I passed on MES'
  ])('leaves %s to another tool', (text) => {
    expect(isBehaviorQuestion(text)).toBe(false)
  })
  it('avoids substituting unrelated moods and reports a missing nervous exit', () => {
    const r = report(
      source([make('a', 570, 100, { states: [{ id: 'calm', phase: 'before' }], mistakes: [{ id: 'cut-early' }] })])
    )
    expect(brief(r, 'When did I trade scared?')).toContain('No matching observations')
    expect(brief(r, 'When did I close early while nervous?')).toContain('0 of 1 early exits')
    expect(brief(r, 'When did I close early?')).toContain('1 trade over 1 day.')
  })
  it('preserves scope and gives sample sizes for local questions', () => {
    const text = 'Show me my directional bias accuracy in MES this month'
    const scope = filters(text)
    expect(scope).toMatchObject({ symbol: 'MES', period: 'month' })
    const r = report(source([make('a', 570, 100, { bias: 'bullish' })]), scope)
    expect(brief(r, text)).toContain('1 of 1')
    expect(brief(r, text)).toContain('Limited comparison')
  })
})

describe('Chicago session labels and diary keys', () => {
  it.each([
    ['2026-01-12', '2026-01-12T14:30:00.000Z'],
    ['2026-07-13', '2026-07-13T13:30:00.000Z'],
    ['2026-03-09', '2026-03-09T13:30:00.000Z'],
    ['2026-11-02', '2026-11-02T14:30:00.000Z']
  ])('converts original New York times once on %s', (day, utc) => {
    // The time he typed (no file's moments): read once on the journal's New York clock.
    const e = make('a', 570, 100, { day, imported: null })
    const time = entryClock(e, 'America/New_York')
    expect(time).toEqual({ at: Date.parse(utc), day })
    expect(displayTime(time)).toBe(day + ' · 8:30 AM CT')
    const imported = make('b', 420, 100, {
      day,
      imported: {
        at: t0,
        tIn: Date.parse(utc),
        tOut: Date.parse(utc) + 180000,
        source: 'tradesyncer',
        contract: 'MESZ6',
        trades: []
      }
    })
    expect(entryClock(imported, CT)).toEqual(time)
  })
  it('keeps CT daily ratings and payout dates independent of other zones', () => {
    const doc = source([make('a', 575, 100), make('b', 580, 100, { day: '2026-11-17' })])
    doc.notes.days[dayKey('America/New_York', day)] = { at: now, sleep: 9, payout: true }
    doc.notes.days[dayKey(CT, day)] = { at: now, sleep: 4 }
    const r = report(doc)
    expect(r.groups.sleep[0]!.items.map((d) => d.id)).toEqual(['a'])
    expect(r.groups.sleep[1]!.items).toEqual([])
    expect(r.seq.payoutDays).toEqual([])
    expect(brief(r, 'Show my sleep results')).toContain('Chicago time (CT)')
  })
  it('uses the trading date for streaks and the calendar date for evening examples', () => {
    const e = make('a', 1085, -100, { mistakes: [{ id: 'revenge' }] })
    const r = report(source([e, make('b', 575, 100)]))
    expect(r.groups.streak[0]!.items.map((d) => d.id)).toEqual(['b'])
    expect(brief(r, 'Show my revenge trades')).toContain('2026-11-15 · 6:05 PM CT · 2026-11-16 session')
  })
})

describe('Chicago futures reopen at 5 PM', () => {
  it.each([
    ['2026-01-12', '2026-01-11T23:00:00.000Z', '2026-01-09'],
    ['2026-07-13', '2026-07-12T22:00:00.000Z', '2026-07-10'],
    ['2026-03-09', '2026-03-08T22:00:00.000Z', '2026-03-06'],
    ['2026-11-02', '2026-11-01T23:00:00.000Z', '2026-10-30']
  ])('keeps Sunday CT opens with the next Monday after DST changes on %s', (day, utc, prior) => {
    const open = Date.parse(utc)
    const data = { ...series(), bars: series().bars.map((b, i) => ({ ...b, time: open + i * step })) }
    const entry = make('a', 17 * 60 + 3, -100, { day })
    const skipped = make('b', 17 * 60 + 8, null, { day, missed: true })
    const doc = source(
      [entry, skipped],
      [
        { ...moment('a'), at: open },
        { ...moment(), id: 'before', kind: 'pass', at: open - 1 },
        { ...moment(), id: 'after', kind: 'pass', at: open }
      ],
      data
    )
    doc.notes.days[dayKey(CT, day)] = { at: now, sleep: 6 }
    doc.notes.days[dayKey(CT, prior)] = { at: now, payout: true }
    const r = report(doc)
    expect(r.passes.map((d) => [d.id, d.day, d.at])).toEqual([
      ['b', day, open + 8 * step],
      ['pass-after', day, open],
      ['pass-before', prior, open - 1]
    ])
    expect(r.correctLost[0]).toMatchObject({ day, at: open + 3 * step, sleep: 6 })
    expect(r.groups.payout[0]!.items).toHaveLength(1)
    expect(r.reads[0]!.read.path.at).toBe(open)
    expect(displayTime(r.correctLost[0]!)).toBe(utc.slice(0, 10) + ' · 5:03 PM CT · ' + day + ' session')
  })
  it('ties New York input, Chicago check-ins and imported candle UTC to one decision', () => {
    const eastern = defaultJournalConfig('America/New_York', now)
    // His copier's file brought it, at the minute he typed on the journal's New York clock.
    const tIn = momentOf(day, 18 * 60 + 2, 'America/New_York')
    const a = make('a', 18 * 60 + 2, 100, { imported: { source: 'tradesyncer', at: tIn, contract: 'MESZ6', trades: [{ account: 'Sample-1', key: 'a' }], tIn, tOut: tIn + 2 * step } })
    // Logged at the moment it names, on the journal's New York clock: a pass made at the time.
    const b = make('b', 18 * 60 + 12, null, { missed: true, loggedAt: momentOf(day, 18 * 60 + 12, 'America/New_York') })
    const open = Date.parse('2026-11-15T23:00:00.000Z')
    const data = { ...series(), bars: series().bars.map((b, i) => ({ ...b, time: open + i * step })) }
    const doc = source([a, b], [{ ...moment('a'), at: open }], data)
    doc.config = eastern
    doc.journal = indexJournal(doc.entries, eastern, today, now, CT)
    doc.notes.days[dayKey(CT, day)] = { at: now, sleep: 8 }
    const r = report(doc)
    expect(r.agreed[0]).toMatchObject({ day, at: open + 2 * step, sleep: 8 })
    expect(r.passes[0]).toMatchObject({ day, at: open + 12 * step })
    expect(a.data.entryMin).toBe(18 * 60 + 2)
  })
})

describe('trade check-ins he saved before Q stopped asking', () => {
  it('reads existing check-ins, preserves unrelated records, and counts them as his later word where the trade’s page differs', () => {
    const a = make('first', 570, 100, { mistakes: [{ id: 'revenge' }, { id: 'cut-early' }] })
    const b = make('second', 590, 150)
    const id = tradeKey(a)
    const before = emptyCheckins()
    before.days[dayKey(CT, day)] = { sleep: 7, at: now }
    before.trades[id] = { confidence: 4, feeling: 'Focused', at: now }
    before.trades[tradeKey(b)] = { confidence: 3, at: now }
    let raw = JSON.stringify(before)
    const storage = {
      getItem: () => raw,
      setItem: (key: string, value: string) => {
        expect(key).toBe('tn.q.behavior.1')
        raw = value
      }
    }
    changeCheckins(storage, (notes) =>
      setCheckin(notes.trades, id, { ...notes.trades[id]!, at: now + 1, timing: 'early', exit: 'on plan', revenge: 'no' })
    )
    const doc = source([a, b])
    doc.notes = readCheckins(storage)
    expect(doc.notes.days).toEqual(before.days)
    expect(doc.notes.trades[tradeKey(b)]).toEqual(before.trades[tradeKey(b)])
    expect(checkinText(doc.notes.trades[id]!)).toBe('Confidence 4/5 · Focused · Entry early · Exit on plan · No revenge')
    const d = report(doc).taken.find((x) => x.id === a.id)!
    // Saved after the trade last changed, its "no revenge" and "exit on plan" correct the trade's
    // Revenge and Cut winner early tags, as they always did; timing, confidence, feeling and sleep,
    // which the pages leave unsaid, come from it too.
    expect(d).toMatchObject({ earlyExit: false, revenge: false, exit: 'on plan', timing: 'early', confidence: 4, confidenceFrom: 'check-in', sleep: 7 })
    expect(d.mood).toEqual(['Focused'])
    expect(d.flags).toEqual(expect.arrayContaining(['No revenge', 'Exit on plan', 'Entry early', 'Confidence 4/5']))
    // He changed the trade after it: its tags are his later word.
    const changed = report({ ...source([{ ...a, updatedAt: now + 2 }, b]), notes: doc.notes }).taken.find((x) => x.id === a.id)!
    expect(changed).toMatchObject({ earlyExit: true, revenge: true, exit: 'cut early', timing: 'early', confidence: 4, confidenceFrom: 'check-in', sleep: 7 })
    expect(changed.flags).toEqual(expect.arrayContaining(['Cut early', 'Revenge', 'Entry early', 'Confidence 4/5']))
    expect(changed.flags).not.toContain('No revenge')
    expect(changed.flags).not.toContain('Exit on plan')
    expect(a.data.mistakes.map((m) => m.id)).toEqual(['revenge', 'cut-early'])
  })
  it('does not transfer a prior rating to a replacement entry with a reused ID', () => {
    const a = make('same', 570, 100)
    const b = { ...a, createdAt: a.createdAt + 1 }
    const doc = source([b])
    doc.notes.trades[tradeKey(a)] = { confidence: 1, at: now }
    expect(report(doc).taken[0]?.confidence).toBeUndefined()
  })
})
