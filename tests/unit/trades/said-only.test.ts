/**
 * The rule for Q (docs/Q.md, "Log a trade"): a trade he tells Q about, by voice or typed, is kept
 * as said only. It is visible, editable and linkable in Trades, and in no count, money, win-rate
 * or R figure until his copier's file confirms the fill; then that same entry is the trade, counted
 * once. A setup he says he did not take stays a missed setup. Made-up words and synthetic fills only.
 */
import { describe, expect, it } from 'vitest'
import { entriesToCsv } from '@shared/trades/csv'
import { defaultJournalConfig } from '@shared/trades/defaults'
import { planImport } from '@shared/trades/import/plan'
import type { FileFill, ParsedFile, PlanOptions } from '@shared/trades/import/types'
import { entryNet, inNoFigure, isSaidOnly, markOf } from '@shared/trades/math'
import { isCounted, summarize, tallyOf, tradeR } from '@shared/trades/query'
import { sanitizeEntryData } from '@shared/trades/sanitize'
import { computeOverview } from '@shared/trades/stats'
import type { Entry, EntryData, JournalConfig, SaidMark } from '@shared/trades/types'
import { receipt, thought } from '../../../src/renderer/src/q/capture/thought'
import { cardOf } from '../../../src/renderer/src/trades/day/model'
import { dayLine, tallyOf as dayTally, tradesLine, tradesShort } from '../../../src/renderer/src/trades/format'
import { holdsSaid, rowFacts } from '../../../src/renderer/src/trades/log/facts'
import { linkCandidates, linkedData } from '../../../src/renderer/src/trades/said/model'
import { contextFor, entry, journal, money, TODAY } from './fixtures'

const A1 = 'DEMO-000000-01'
/** Tuesday 1 December 2026, 09:30 in New York, the journal's clock. */
const T0 = Date.UTC(2026, 11, 1, 14, 30, 0)
const DAY = '2026-12-01'
const NOW = Date.UTC(2026, 11, 1, 22, 0, 0)
const at = (minutes: number, seconds = 0): number => T0 + minutes * 60_000 + seconds * 1000
const config = defaultJournalConfig()
const voice: SaidMark = { at: at(45), via: 'voice' }

function counter(prefix = 'made'): { newId: () => string } {
  let next = 0
  return { newId: () => `${prefix}-${++next}` }
}

/** What Q's "Log a trade" saves (q/capture/log.ts): his words read as a new entry, with Q's mark. */
function told(words: string, id = 'said-1', loggedAt = at(45), via: SaidMark['via'] = 'voice'): Entry {
  const data = sanitizeEntryData({ ...thought(words, loggedAt, config, null), said: { at: loggedAt, via } }, loggedAt)
  return { id, revision: 1, createdAt: loggedAt, updatedAt: loggedAt, deletedAt: null, data }
}

describe('a trade only said to Q', () => {
  it('is said only while no file has confirmed it, and not when it is a missed setup', () => {
    const base = told('Long MES after the London low sweep, entered at 10:10').data
    expect(isSaidOnly(base)).toBe(true)
    expect(inNoFigure(base)).toBe(true)
    expect(isSaidOnly({ ...base, imported: { source: 'tradesyncer', at: NOW, contract: 'MESZ6', trades: [], tIn: at(40), tOut: at(44) } })).toBe(false)
    expect(isSaidOnly({ ...base, missed: true })).toBe(false)
    expect(inNoFigure({ ...base, missed: true })).toBe(true)
    expect(isSaidOnly({ ...base, said: null })).toBe(false)
  })

  it('keeps its mark through storage, drops a broken one, and leaves an entry of before exactly as it was', () => {
    const kept = sanitizeEntryData({ ...told('Long MES').data }, NOW)
    expect(kept.said).toEqual({ at: at(45), via: 'voice' })
    for (const broken of [{ at: at(45), via: 'email' }, { at: -1, via: 'typed' }, { via: 'typed' }, 'yes', 7]) {
      const data = sanitizeEntryData({ ...told('Long MES').data, said: broken }, NOW)
      expect('said' in data, JSON.stringify(broken)).toBe(false)
    }
    const before = sanitizeEntryData({ kind: 'trade', day: DAY, loggedAt: NOW, rawText: 'Long MES' }, NOW)
    expect('said' in before).toBe(false)
    expect(sanitizeEntryData(before, NOW)).toEqual(before)
  })

  it('Q saves a trade report as said only and says so', () => {
    const note = told('Log this trade. Long MES after the London sweep. I felt rushed.')
    expect(note.data).toMatchObject({ instrument: 'MES', direction: 'long', missed: false, said: { via: 'voice' } })
    // Q reads no price, size, result or account from his words: the file brings them.
    expect(note.data).toMatchObject({ entryPrice: null, exitPrice: null, outcome: null, r: null, legs: [] })
    const said = receipt(note.data, config, false)
    expect(said).toContain('Saved in Trades as said only')
    expect(said).toContain('until your Tradesyncer import confirms the fill')
    expect(receipt(note.data, config, true)).toContain('stays said only until your import confirms the fill')
  })

  it('a setup he says he did not take, logged through Q, stays a missed setup and is never said only', () => {
    for (const words of [
      'missed the short off the eqh sweep, didnt take it',
      'wanted to short 6890 but didnt take it',
      'sat out the london long',
      'passed on the long at 7400',
      'saw a long at 7390 but passed on it',
      'I saw a long setup on MES, but I stayed out.'
    ]) {
      const data = told(words).data
      expect(data.missed, words).toBe(true)
      expect(isSaidOnly(data), words).toBe(false)
      expect(receipt(data, config, false), words).toContain('Didn’t take it')
    }
  })
})

describe('said only is in no figure', () => {
  const ctxConfig = journal()
  /** One trade from the file, and one trade only said to Q with numbers he put in by hand. */
  const onFile = (): Entry =>
    entry('file-1', {
      instrument: 'MES',
      direction: 'long',
      entryMin: 610,
      entryPrice: 741_200,
      exitPrice: 742_200,
      stopPrice: 740_700,
      legs: [money(5_000, 'acct-eval-1', { netFrom: 'file' })],
      imported: { source: 'tradesyncer', at: NOW, contract: 'MESZ6', trades: [{ account: A1, key: 'k1' }], tIn: at(40), tOut: at(44) }
    })
  const saidOnly = (): Entry =>
    entry('said-1', {
      instrument: 'MES',
      direction: 'long',
      entryMin: 650,
      entryPrice: 741_000,
      exitPrice: 743_000,
      stopPrice: 740_000,
      outcome: 'win',
      r: 200,
      legs: [money(10_000, 'acct-eval-1')],
      said: voice
    })

  it('counts nowhere: not in the summary, the tally, R, the money or the overview', () => {
    const entries = [onFile(), saidOnly()]
    const ctx = contextFor(entries, ctxConfig)
    expect(isCounted(entries[0]!)).toBe(true)
    expect(isCounted(entries[1]!)).toBe(false)
    expect(markOf(entries[1]!)).toBe('none')
    expect(tradeR(entries[1]!)).toBeNull()
    expect(tallyOf(entries[1]!, 10)).toEqual({ wins: 0, losses: 0, breakevens: 0, counted: false })
    expect(entryNet(entries[1]!.data, { type: 'all' }, ctxConfig).known).toBe(false)
    const sum = summarize(entries, ctx)
    expect(sum).toMatchObject({ entries: 2, said: 1, missed: 0, wins: 1, losses: 0, net: 5_000, netEntries: 1, rTrades: 1 })
    expect(dayLine(dayTally(sum))).toBe('1 trade · 1 win · 1 said only')
    expect(tradesLine(sum)).toBe('1 trade · 1 said only')
    expect(tradesShort(sum)).toBe('1 trade')
    expect(holdsSaid(sum, 'money')).toBe('1 trade · 1 W 0 L · 1 said only · +$50')
    // A day with nothing but a trade said to Q says just that.
    const alone = summarize([saidOnly()], contextFor([saidOnly()], ctxConfig))
    expect(dayLine(dayTally(alone))).toBe('1 said only')
    expect(tradesShort(alone)).toBe('1 said only')
    expect(tradesLine({ entries: 3, said: 0 })).toBe('3 trades')
    const overview = computeOverview(entries, ctx)
    expect(overview).toMatchObject({ entries: 1, said: 1, wins: 1 })
    expect(overview.net.value).toBe(5_000)
    expect(overview.winRate.n).toBe(1)
  })

  it('shows as said only on the day page and in the list, with no result', () => {
    const entries = [onFile(), saidOnly()]
    const ctx = contextFor(entries, ctxConfig)
    expect(cardOf(entries[1]!, 2, ctx)).toMatchObject({ saidOnly: true, missed: false, cents: null, outcome: null, tone: null, points: null, r: null })
    expect(cardOf(entries[0]!, 1, ctx)).toMatchObject({ saidOnly: false, cents: 5_000, outcome: 'win' })
    expect(rowFacts(entries[1]!, ctx)).toMatchObject({ saidOnly: true, outcome: null, tone: null, mark: 'none', r: null })
    expect(rowFacts(entries[1]!, ctx).net.known).toBe(false)
  })

  it('the export leaves its result out and says why', () => {
    const csv = entriesToCsv([saidOnly()], ctxConfig)
    expect(csv).toContain('said only')
    expect(csv).not.toContain('100.00')
  })
})

describe('the copier’s file confirms it, and it is counted once', () => {
  let fillId = 0
  const fill = (t: number, side: 'buy' | 'sell', qty: number, price: number): FileFill => ({ t, account: A1, contract: 'MESZ6', side, qty, price: Math.round(price * 10_000), fillId: String(++fillId), orderId: null, feeCents: null })
  const file = (fills: FileFill[]): ParsedFile => ({ kind: 'fills', name: 'fills.csv', accounts: [A1], fills, orders: [], pairs: [], rows: fills.length, skipped: 0, warnings: [], zoned: false, completeFrom: null })
  const options = (): PlanOptions => ({ now: NOW, newId: counter('leg').newId })
  const importing = (): JournalConfig => {
    const made = journal()
    made.accounts[0]!.platformIds = [A1]
    return made
  }
  /** The file holds one MES long, in at 10:10 and out at 10:14. */
  const long = (): ParsedFile => file([fill(at(40), 'buy', 1, 7412), fill(at(44), 'sell', 1, 7421.25)])
  const onDay = (made: Entry): Entry => ({ ...made, data: { ...made.data, day: DAY } })

  it('the import fills the said-only entry itself: one trade, his words kept, the moment he told Q kept', () => {
    const said = onDay(told('Long MES after the London low sweep, entered at 10:10'))
    const plan = planImport([long()], { entries: [said], config: importing() }, options())
    expect(plan.entries.map((item) => [item.action, item.entryId])).toEqual([['fills', 'said-1']])
    expect(plan.entries[0]!.line.note).toBe('Confirms what you told Q: your 10:10 MES long')
    const confirmed: Entry = { ...said, data: sanitizeEntryData(plan.entries[0]!.data, NOW) }
    expect(isSaidOnly(confirmed.data)).toBe(false)
    expect(confirmed.data.said).toEqual(said.data.said)
    expect(confirmed.data.rawText).toBe(said.data.rawText)
    expect(confirmed.data.imported?.tIn).toBe(at(40))
    expect(isCounted(confirmed)).toBe(true)
    const sum = summarize([confirmed], contextFor([confirmed], importing()))
    expect(sum).toMatchObject({ entries: 1, said: 0 })
    expect(sum.netEntries).toBe(1)
  })

  it('a said-only entry with no time is filled when it is the only one that fits, and the same file again changes nothing', () => {
    const said = onDay(told('Long MES after the London low sweep', 'said-1', at(43)))
    const plan = planImport([long()], { entries: [said], config: importing() }, options())
    expect(plan.entries.map((item) => [item.action, item.entryId])).toEqual([['fills', 'said-1']])
    const confirmed: Entry = { ...said, data: sanitizeEntryData(plan.entries[0]!.data, NOW) }
    const again = planImport([long()], { entries: [confirmed], config: importing() }, options())
    expect(again.entries.map((item) => item.action)).toEqual(['same'])
  })

  it('a missed setup logged through Q is never filled: the trade comes in as its own entry', () => {
    const missed = onDay(told('missed the long off the london low sweep, didnt take it'))
    const plan = planImport([long()], { entries: [missed], config: importing() }, options())
    expect(plan.entries.map((item) => [item.action, item.entryId])).toEqual([['new', null]])
  })
})

describe('linking a said-only entry to the trade on file by hand', () => {
  const imported = (id: string, patch: Partial<EntryData>, tIn: number): Entry =>
    entry(id, { imported: { source: 'tradesyncer', at: NOW, contract: 'MESZ6', trades: [{ account: A1, key: id }], tIn, tOut: tIn + 240_000 }, legs: [money(4_625, 'acct-eval-1', { netFrom: 'file' })], ...patch })
  const said = (): Entry => entry('said-1', { instrument: 'MES', direction: 'long', entryMin: 612, said: voice, rawText: 'Long MES off the 5m FVG, entered at 10:12. I felt rushed.' })

  it('offers that day’s trades from the file of the same market family and side, nearest first', () => {
    const base = Date.UTC(2026, 10, 27, 15, 0)
    const entries = [
      said(),
      imported('far', { instrument: 'MES', direction: 'long', entryMin: 640 }, base + 30 * 60_000),
      imported('near', { instrument: 'MES', direction: 'long', entryMin: 610 }, base),
      imported('es', { instrument: 'ES', direction: 'long', entryMin: 620 }, base + 10 * 60_000),
      imported('short', { instrument: 'MES', direction: 'short', entryMin: 611 }, base + 60_000),
      imported('mnq', { instrument: 'MNQ', direction: 'long', entryMin: 611 }, base + 60_000),
      imported('yesterday', { instrument: 'MES', direction: 'long', entryMin: 611, day: '2026-11-26' }, base - 86_400_000),
      imported('gone', { instrument: 'MES', direction: 'long', entryMin: 611 }, base + 60_000),
      entry('typed', { instrument: 'MES', direction: 'long', entryMin: 611 })
    ]
    entries[7] = { ...entries[7]!, deletedAt: NOW }
    const zone = journal().profile.timeZone
    // The said-only entry places itself at its own time (10:12 on the journal's clock).
    const ids = linkCandidates(entries[0]!, entries, zone).map((item) => item.id)
    expect(ids).toEqual(expect.arrayContaining(['near', 'far', 'es']))
    expect(ids).toHaveLength(3)
    expect(linkCandidates(entries[1]!, entries, zone)).toEqual([])
    // With no market and no side in his words, every trade the file brought that day is offered.
    const bare = entry('bare', { said: voice, rawText: 'took one off the open' })
    expect(linkCandidates(bare, entries, zone).map((item) => item.id).sort()).toEqual(['es', 'far', 'mnq', 'near', 'short'])
  })

  it('puts his words, pictures and tags on the trade and never changes a number from the file', () => {
    const cfg = journal()
    const onFile = imported('near', { instrument: 'MES', direction: 'long', entryMin: 610, entryPrice: 741_200, exitPrice: 742_125, rawText: '' }, Date.UTC(2026, 10, 27, 15, 0))
    const mine = said()
    mine.data.shots = [{ id: 'shot-1', attachmentId: 'att-1', width: 10, height: 10, role: 'before', caption: '' }]
    mine.data.mistakes = [{ id: cfg.mistakes[0]!.id }]
    mine.data.label = 'The rushed one'
    const result = linkedData(mine.data, onFile.data, NOW, cfg, null)
    if (!('data' in result)) throw new Error(result.warning)
    const linked = result.data
    expect(linked.rawText).toBe(mine.data.rawText)
    for (const field of ['instrument', 'direction', 'entryMin', 'exitMin', 'entryPrice', 'exitPrice', 'legs', 'imported', 'outcome', 'r'] as const) {
      expect(linked[field], field).toEqual(onFile.data[field])
    }
    expect(linked.shots.map((shot) => shot.id)).toEqual(['shot-1'])
    expect(linked.mistakes.map((item) => item.id)).toContain(cfg.mistakes[0]!.id)
    expect(linked.label).toBe('The rushed one')
    expect(linked.said).toEqual(voice)
    expect(isSaidOnly(linked)).toBe(false)
    // A time in his words a minute off the file's is no reason to refuse: he picked the trade.
    expect(linked.entryMin).toBe(610)
    // His words were read for what the trade was about.
    expect(linked.reader.applied.length).toBeGreaterThan(0)
    for (const spans of Object.values(linked.reader.spans)) for (const span of spans) expect(linked.rawText.slice(span.from, span.to).trim()).not.toBe('')
    // Counted once: the trade on file, with his words; the said-only entry goes to the Trash with the link.
    const after = [{ ...onFile, data: linked }, { ...mine, deletedAt: NOW }]
    expect(summarize(after, contextFor(after, cfg))).toMatchObject({ entries: 1, said: 0, netEntries: 1 })
  })

  it('carries a rule he answered by hand onto the trade’s own open copy of it, and keeps the file’s answers', () => {
    const cfg = journal()
    const onFile = imported('near', { instrument: 'MES', direction: 'long', entryMin: 610, rules: [{ ruleId: 'r1', text: 'Wait for the sweep', answer: null }, { ruleId: 'r2', text: 'One trade a day', answer: 'broken' }] }, Date.UTC(2026, 10, 27, 15, 0))
    const mine = said()
    mine.data.rules = [{ ruleId: 'r1', text: 'Wait for the sweep', answer: 'followed' }, { ruleId: 'r2', text: 'One trade a day', answer: 'followed' }, { ruleId: 'r3', text: 'Size down after a loss', answer: 'followed' }]
    const result = linkedData(mine.data, onFile.data, NOW, cfg, null)
    if (!('data' in result)) throw new Error(result.warning)
    expect(result.data.rules.map((rule) => [rule.ruleId, rule.answer])).toEqual([['r1', 'followed'], ['r2', 'broken'], ['r3', 'followed']])
  })

  it('appends to words already on the trade, once, and refuses what does not fit in one entry', () => {
    const cfg = journal()
    const onFile = imported('near', { instrument: 'MES', direction: 'long', entryMin: 610, rawText: 'Clean fill.' }, Date.UTC(2026, 10, 27, 15, 0))
    const first = linkedData(said().data, onFile.data, NOW, cfg, null)
    if (!('data' in first)) throw new Error(first.warning)
    expect(first.data.rawText).toBe(`Clean fill.\n${said().data.rawText}`)
    const twice = linkedData(said().data, first.data, NOW, cfg, null)
    if (!('data' in twice)) throw new Error(twice.warning)
    expect(twice.data.rawText).toBe(first.data.rawText)
    const long = linkedData({ ...said().data, rawText: 'x'.repeat(20_000) }, onFile.data, NOW, cfg, null)
    expect('warning' in long).toBe(true)
  })

  it('a missed setup and a trade already on file offer nothing to link', () => {
    const entries = [entry('m', { missed: true, said: voice, instrument: 'MES', day: TODAY }), imported('near', { instrument: 'MES', direction: 'long' }, NOW)]
    expect(linkCandidates(entries[0]!, entries, 'America/New_York')).toEqual([])
    expect(linkCandidates(entries[1]!, entries, 'America/New_York')).toEqual([])
  })
})
