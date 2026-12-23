/**
 * Q's decision table, its fixed list of cuts, its words and what it keeps (q/findings): one row an
 * idea, however many accounts or calendars it was on; what is not known stays not known; and no
 * word like "best" that the level under it does not allow. Every trade here is made up.
 */
import { describe, expect, it } from 'vitest'
import { CT } from '@shared/bias/clock'
import { defaultJournalConfig } from '@shared/trades/defaults'
import { QUICK_REENTRY_MIN } from '@shared/trades/query'
import { addDays, momentOf } from '@shared/trades/time'
import type { Book, Entry, EntryData, JournalConfig, Leg } from '@shared/trades/types'
import { LIST_MAX, ownCuts, searchCuts, type Cut } from '../../src/renderer/src/q/findings/cuts'
import { emptyLedger, heldFrom, noted, readLedger, toTell, told, writeLedger, type Ledger } from '../../src/renderer/src/q/findings/ledger'
import { bestWas, callsAt, faded, findingsOf, leader, one, onlySoFar, soFar, verdict, worstWas, type Finding, type Findings, type Level, type Side } from '../../src/renderer/src/q/findings/level'
import { factsIn, tableOf, type DayOf, type Row, type Table } from '../../src/renderer/src/q/findings/table'
import { indexJournal } from '../../src/renderer/src/q/insights/model'
import { entriesOf, journalOf, madeTrades, numbers, on, took, weekdays, type MadeTrade } from './findings-made'
import { entry } from './trades/fixtures'

const NOW = Date.UTC(2026, 10, 28, 1, 0)
const TODAY = '2026-11-27'
const config = defaultJournalConfig(CT, NOW)
const showing = (book: Book): JournalConfig => (book === 'funded' ? { ...config, ui: { ...config.ui, book } } : config)

const tableFor = (entries: Entry[], book: Book = 'eval', days?: (day: string) => DayOf): Table => tableOf(indexJournal(entries, showing(book), TODAY, NOW, CT), factsIn(entries, showing(book)), days)
const rowOf = (table: Table, id: string): Row => table.rows.find((row) => row.id === id)!

describe('the table: one row an idea', () => {
  it('a trade copied to three accounts is one row, with one contract’s result and no bigger size', () => {
    const alone = rowOf(tableFor([took('a', TODAY, 520, [on('x', 2500)])]), 'a')
    const copied = rowOf(tableFor([took('a', TODAY, 520, [on('x', 2500), on('y', 2500), on('z', 2500)])]), 'a')
    expect(alone).toMatchObject({ unit: 2500, sizeEach: 1, market: 'sp', side: 'long', outcome: 'win' })
    expect(copied).toMatchObject({ unit: 2500, sizeEach: 1 })
    // Ten micros are one mini: the same points give the same result for one micro, and the same market.
    expect(rowOf(tableFor([took('a', TODAY, 520, [on('x', 25000)], { instrument: 'ES', contract: 'ESZ6' })]), 'a')).toMatchObject({ unit: 2500, sizeEach: 10, market: 'sp' })
    // Two contracts, and the file's fees: still what one contract moved.
    expect(rowOf(tableFor([took('a', TODAY, 520, [on('x', 4800, { feesCents: 200, contracts: 2 })], { contracts: 2 })]), 'a')).toMatchObject({ unit: 2500, sizeEach: 2 })
  })

  it('the same trade in both calendars is one row, and the same one whichever is showing', () => {
    const entries = [took('e', TODAY, 520, [on('x', 2500), on('y', 2300)]), took('f', TODAY, 520, [on('pa', 2100)], { book: 'funded', late: 2 }), took('g', TODAY, 560, [on('x', -900)])]
    const [inEval, inFunded] = [tableFor(entries), tableFor(entries, 'funded')]
    expect(inEval.rows.map((row) => row.id)).toEqual(['e', 'g'])
    expect(inFunded.rows.map((row) => row.id)).toEqual(['f', 'g'])
    for (const table of [inEval, inFunded]) expect(table.rows.map((row) => [row.unit, row.sizeEach, row.books, row.nth])).toEqual([[2300, 1, 'both', 1], [-900, 1, 'eval', 2]])
    // Two contracts on one calendar's account and one on the other's: no one size.
    const uneven = [took('e', TODAY, 520, [on('x', 5000)], { contracts: 2 }), took('f', TODAY, 520, [on('pa', 2500)], { book: 'funded', late: 2 })]
    expect(rowOf(tableFor(uneven), 'e')).toMatchObject({ unit: 2500, sizeEach: null })
  })

  it('a setup he passed on, a trade only said and a run are in no row, and make their day open', () => {
    const base = [took('a', TODAY, 520, [on('x', 2500)]), took('b', TODAY, 560, [on('x', -900)])]
    const closed = tableFor(base)
    expect(closed.rows.map((row) => [row.id, row.nth])).toEqual([['a', 1], ['b', 2]])
    // One he passed on leaves the day as it was.
    const passed = entry('p', { day: TODAY, entryMin: 540, instrument: 'MES', direction: 'short', missed: true })
    expect(tableFor([...base, passed]).rows.map((row) => [row.id, row.nth])).toEqual([['a', 1], ['b', 2]])
    const saidOnly = entry('s', { day: TODAY, entryMin: 540, instrument: 'MES', direction: 'short', outcome: 'win' })
    const run = entry('r', { ...took('r', TODAY, 540, [on('x', 100)]).data, kind: 'run', windowStartMin: 540 })
    for (const other of [saidOnly, run]) {
      const open = tableFor([...base, other])
      expect(open.rows.map((row) => row.id), other.id).toEqual(['a', 'b'])
      // Nothing about order on such a day: a trade may be missing between them.
      for (const row of open.rows) expect([row.nth, row.prev, row.gapMin, row.lost], other.id).toEqual([null, null, null, null])
    }
  })

  it('order: the first, the one before it and the wait; two at once, one inside the other or one with no time are not known', () => {
    const table = tableFor([took('a', TODAY, 520, [on('x', -900)]), took('b', TODAY, 534, [on('x', -700)]), took('c', TODAY, 560, [on('x', 2500)])])
    expect(table.rows.map((row) => [row.nth, row.prev?.id ?? null, row.gapMin, row.lost])).toEqual([[1, null, null, 0], [2, 'a', 10, 1], [3, 'b', 22, 2]])
    // Two at the same moment: neither has a place; the one after them is still the third, behind no one trade.
    const tied = tableFor([took('a', TODAY, 520, [on('x', -900)]), took('b', TODAY, 520, [on('x', 700)], { direction: 'short' }), took('c', TODAY, 560, [on('x', 2500)])])
    expect(tied.rows.map((row) => row.nth)).toEqual([null, null, 3])
    expect(rowOf(tied, 'c').prev).toBeNull()
    // One still open when the next went in: that one follows nothing.
    const inside = tableFor([took('a', TODAY, 520, [on('x', -900)], { held: 60 }), took('b', TODAY, 534, [on('x', -700)])])
    expect(rowOf(inside, 'b')).toMatchObject({ nth: 2, prev: null, gapMin: null, lost: null })
    // No time on one: no place for any of that day.
    const untimed = tableFor([took('a', TODAY, 520, [on('x', -900)]), { ...took('b', TODAY, 534, [on('x', -700)]), data: { ...took('b', TODAY, 534, [on('x', -700)]).data, imported: { ...took('b', TODAY, 534, [on('x', -700)]).data.imported!, tIn: Number.NaN } } }])
    for (const row of untimed.rows) expect(row.nth).toBeNull()
  })

  it('his setups and confluences, by their ids; one the app filled in is not his; mistakes and moods are not in the table', () => {
    const table = tableFor([
      took('a', TODAY, 520, [on('x', 2500)], { setup: 'judas', confluences: [{ id: 'sweep', tf: null }, { id: 'fvg', tf: '5m' }], mistakes: [{ id: 'chasing' }], states: [{ id: 'fomo', phase: null }] }),
      took('b', TODAY, 560, [on('x', 2500)], { setup: 'judas', confluences: [{ id: 'sweep', tf: null, origin: { from: 'default' } }], origins: { setup: { from: 'default' } } })
    ])
    expect(rowOf(table, 'a').tags).toEqual(['judas', 'sweep', 'fvg'])
    expect(rowOf(table, 'b').tags).toEqual([])
    expect(table.names.get('sweep')).toBe('Liquidity sweep')
    expect(JSON.stringify(table.rows.map(({ prev: _prev, seen: _seen, ...row }) => row))).not.toMatch(/chasing|fomo/i)
  })

  it('sleep and a plan come from the day’s page, and missing is missing', () => {
    const entries = [took('a', TODAY, 520, [on('x', 2500)]), took('b', '2026-11-25', 520, [on('x', 2500)])]
    const table = tableFor(entries, 'eval', (day) => (day === TODAY ? { sleep: 5, plan: true } : {}))
    expect([rowOf(table, 'a').sleep, rowOf(table, 'a').plan]).toEqual([5, true])
    expect([rowOf(table, 'b').sleep, rowOf(table, 'b').plan]).toEqual([null, null])
    expect(tableFor(entries).rows.map((row) => row.sleep)).toEqual([null, null])
  })
})

describe('the fixed list of cuts', () => {
  const { journal, facts, source } = journalOf(madeTrades(21, { days: 200 }))
  const table = tableOf(journal, source)
  const list = searchCuts(table.rows, table.names)
  const row = (patch: Partial<Row>): Row => ({ ...table.rows[0]!, prev: null, ...patch })
  const cut = (id: string, from: readonly Cut[] = list): Cut => from.find((item) => item.id === id)!

  it('is 60 at most, each cut once, and has none that would lie', () => {
    expect(list.length).toBeGreaterThan(40)
    expect(list.length).toBeLessThanOrEqual(LIST_MAX)
    expect(LIST_MAX).toBe(60)
    expect(new Set(list.map((item) => item.id)).size).toBe(list.length)
    // The last trade of the day, busy days, time held, a mistake or a mood he tagged knowing how it went.
    expect(list.map((item) => `${item.id} ${item.a} ${item.b}`).join('\n')).not.toMatch(/last trade|busy|quiet|held|minutes in|mistake|chas|revenge|fomo|calm/i)
  })

  it('takes the setups he writes most, by how often and never by how they went', () => {
    const count = (id: string) => table.rows.filter((item) => item.tags.includes(id)).length
    const tags = list.filter((item) => /^tag:[a-z]+$/.test(item.id)).map((item) => item.id.slice(4))
    expect(tags).toEqual([...tags].sort((a, b) => count(b) - count(a) || a.localeCompare(b)))
    const turned = tableOf({ ...journal, rows: journal.rows.map((item) => ({ ...item, outcome: item.outcome === 'win' ? 'loss' as const : 'win' as const, net: -item.net! })) }, { ...source, of: (item) => ({ ...facts.get(item.id)!, unit: -facts.get(item.id)!.unit! }) })
    expect(searchCuts(turned.rows, turned.names).map((item) => item.id)).toEqual(list.map((item) => item.id))
  })

  it('a setup is weighed only against the trades he wrote one on', () => {
    const sweep = cut('tag:sweep')
    expect(sweep.side(row({ tags: ['sweep', 'fvg'] }))).toBe(true)
    expect(sweep.side(row({ tags: ['fvg'] }))).toBe(false)
    expect(sweep.side(row({ tags: [] }))).toBeNull()
  })

  it('back in quickly is 15 minutes, the one Stats has', () => {
    expect(QUICK_REENTRY_MIN).toBe(15)
    const quick = cut('back:15', ownCuts({}))
    const lost = row({ outcome: 'loss' })
    expect(quick.side(row({ nth: 2, prev: lost, gapMin: 14 }))).toBe(true)
    expect(quick.side(row({ nth: 2, prev: lost, gapMin: 15 }))).toBe(false)
    expect(quick.side(row({ nth: 2, prev: row({ outcome: 'win' }), gapMin: 3 }))).toBeNull()
    expect(quick.side(row({ nth: 1 }))).toBeNull()
  })

  it('his own limits, only those he has set; the evening session is not past a morning cutoff', () => {
    expect(ownCuts({}).map((item) => item.id)).toEqual(['back:15', 'bigger:1'])
    const own = ownCuts({ max: 3, cutoff: 600, start: 510, losses: 2 })
    expect(own.map((item) => item.id)).toEqual(['past:3', 'after:600', 'before:510', 'losses:2', 'back:15', 'bigger:1'])
    expect(own.every((item) => item.own)).toBe(true)
    const after = cut('after:600', own)
    expect([after.a, after.b]).toEqual(['after 10', 'before 10'])
    expect([after.side(row({ minute: 600 })), after.side(row({ minute: 599 })), after.side(row({ minute: 1090 })), after.side(row({ minute: null }))]).toEqual([true, false, null, null])
    const early = cut('before:510', own)
    expect([early.side(row({ minute: 509 })), early.side(row({ minute: 510 })), early.side(row({ minute: 1090 })), early.side(row({ minute: null }))]).toEqual([true, false, null, null])
    // Nor is it "before 9" or "after 11".
    for (const id of ['clock:0-540', 'clock:540-600', 'clock:600-660', 'clock:660-1020']) expect(cut(id).side(row({ minute: 1090 })), id).toBeNull()
    const past = cut('past:3', own)
    expect([past.side(row({ nth: 4 })), past.side(row({ nth: 3 })), past.side(row({ nth: null }))]).toEqual([true, false, null])
    const losses = cut('losses:2', own)
    expect([losses.side(row({ nth: 3, lost: 2 })), losses.side(row({ nth: 3, lost: 1 })), losses.side(row({ nth: 2, lost: 1 })), losses.side(row({ nth: 3, lost: null }))]).toEqual([true, false, null, null])
    const bigger = cut('bigger:1', own)
    const before = row({ outcome: 'loss', sizeEach: 2, market: 'sp' })
    expect([bigger.side(row({ prev: before, sizeEach: 3, market: 'sp' })), bigger.side(row({ prev: before, sizeEach: 2, market: 'sp' })), bigger.side(row({ prev: before, sizeEach: 9, market: 'nq' })), bigger.side(row({ prev: before, sizeEach: null, market: 'sp' }))]).toEqual([true, false, null, null])
  })
})

describe('how long it takes', () => {
  it('2,000 trades and 60 cuts, every look of them, in under 400 ms', () => {
    const { journal, source } = journalOf(madeTrades(8, { days: 900, wins: (trade) => (trade.tags.includes('sweep') ? 0.8 : 0.35) }).slice(0, 2000))
    const table = tableOf(journal, source)
    expect([table.rows.length, searchCuts(table.rows, table.names).length]).toEqual([2000, 60])
    // The processor's time, so the programs beside the test are not counted.
    let best = Infinity
    for (let i = 0; i < 5; i++) {
      const before = process.cpuUsage()
      findingsOf(table, { max: 3, cutoff: 600 })
      const { user, system } = process.cpuUsage(before)
      best = Math.min(best, (user + system) / 1000)
    }
    console.info(`2,000 trades, every look: ${Math.round(best)} ms`)
    expect(best).toBeLessThan(400)
  }, 60_000)
})

/** His trades up to the end of the day a cut reached a level. */
function upTo(trades: readonly MadeTrade[], cut: string, level: Level): MadeTrade[] {
  const { journal, source } = journalOf(trades)
  const { day } = findingsOf(tableOf(journal, source)).steps.get(cut)!.find((step) => step.level === level)!
  return trades.filter((trade) => trade.day <= day)
}

describe('the words, and what each level allows', () => {
  const LIMITS = { cutoff: 600, since: { cutoff: '2026-01-01' } }
  const read = (trades: readonly MadeTrade[]) => {
    const { journal, source } = journalOf(trades)
    return findingsOf(tableOf(journal, source), LIMITS)
  }
  const side = (trades: readonly MadeTrade[], which: 'long' | 'short'): string[] => {
    const { journal } = journalOf(trades)
    return journal.rows.filter((row) => row.cues.includes(which)).map((row) => row.id)
  }
  const sides = (trades: readonly MadeTrade[]): Finding => read(trades).weigh(side(trades, 'long'), side(trades, 'short'), ['longs', 'shorts'])

  it('too few to look at: the counts and not a word more', () => {
    const f = sides(madeTrades(3, { days: 8 }))
    expect(f).toMatchObject({ level: 'count', leads: null, why: 'few' })
    expect([verdict(f), leader(f), soFar(f), faded(f)]).toEqual(['', '', '', ''])
  })

  it('looked, and nothing stood out: too close to call', () => {
    const f = sides(madeTrades(4, { days: 120 }))
    expect(f).toMatchObject({ level: 'count', leads: null, why: 'close' })
    expect(verdict(f)).toBe('Too close to call.')
    expect(leader(f)).toBe('')
  })

  it('"so far" at Early, "works better" and "best" only once it holds', () => {
    const trades = madeTrades(9, { days: 260, wins: (trade) => (trade.side === 'short' ? 0.72 : 0.33) })
    const early = sides(upTo(trades, 'side:long', 'early'))
    expect(early).toMatchObject({ level: 'early', leads: 'b', why: null })
    expect(verdict(early)).toBe('Shorts, so far.')
    const later = upTo(trades, 'side:long', 'holds')
    const held = sides(later)
    expect(held).toMatchObject({ level: 'holds', leads: 'b' })
    expect(verdict(held)).toBe('Shorts work better.')
    const { best, worst } = read(later).rank('side')
    expect([best!.a.name, leader(best!)]).toEqual(['shorts', 'Your best is shorts.'])
    // Longs lost money here, so they may be called the worst; both are the one pattern, seen from either side.
    expect([worst!.a.name, leader(worst!)]).toEqual(['longs', 'Your worst is longs.'])
  })

  it('a worst must have lost money', () => {
    const trades = madeTrades(9, { days: 260, wins: (trade) => (trade.side === 'short' ? 0.9 : 0.55) }).map((trade) => ({ ...trade, dollars: trade.win ? 30 : -10 }))
    const { best, worst } = read(trades).rank('side')
    expect(best!.a.name).toBe('shorts')
    expect(worst).toBeNull()
  })

  it('and a best must have made some: the side that lost less is not his best', () => {
    const trades = madeTrades(9, { days: 260, wins: (trade) => (trade.side === 'short' ? 0.6 : 0.2) }).map((trade) => ({ ...trade, dollars: trade.win ? 10 : -30 }))
    const { best, worst } = read(trades).rank('side')
    expect(best).toBeNull()
    expect(leader(worst!)).toBe('Your worst is longs.')
    // Asked which of the two, he is still told.
    expect(verdict(sides(trades))).toBe('Shorts work better.')
  })

  it('his size is his call: a bigger one after a loss is told as counts, and only when it went worse', () => {
    const base = { id: 'bigger:1', version: 1, level: 'holds' as const, own: true, apart: null, why: null, side: null, late: false, seen: null, newer: null }
    const side = (name: string): Side => ({ name, ids: ['x'], days: 5 })
    for (const [leads, lost] of [['a', false], ['b', true]] as const) {
      const f: Finding = { ...base, a: side('sizing up after a loss'), b: side('not sizing up after a loss'), leads, lost }
      expect([verdict(f), leader(f)]).toEqual(['', ''])
    }
    // The first trade of each day loses and the second is bigger or not, by turns.
    const planted = (days: number, wins: (day: number) => [big: number, even: number]): Table => {
      const draw = numbers(17)
      const trades = weekdays(days).flatMap((day, i): MadeTrade[] => {
        const big = i % 2 === 0
        const win = draw() < wins(i)[big ? 0 : 1]
        const base = { day, market: 'MES' as const, side: 'long' as const, tags: [], size: 1 }
        return [{ ...base, minute: 520, nth: 1, after: null, win: false, dollars: -8 - draw() }, { ...base, minute: 560, nth: 2, after: 'loss', win, dollars: (win ? 18 : -9) + draw(), size: big ? 3 : 1 }]
      })
      const { journal, source } = journalOf(trades)
      return tableOf(journal, source)
    }
    const size = (findings: Findings) => findings.list.find((f) => f.id === 'bigger:1')
    expect(size(findingsOf(planted(160, () => [0.1, 0.8])))).toMatchObject({ level: 'holds', leads: 'b' })
    expect(size(findingsOf(planted(160, () => [0.8, 0.1])))).toBeUndefined()
    // Taken back, it would say "size up". Then nothing is said.
    const turns = planted(400, (day) => (day < 60 ? [0.1, 0.8] : [0.8, 0.1]))
    const { day } = findingsOf(turns).steps.get('bigger:1')!.find((step) => step.level === 'faded')!
    const held = { ran: null, rows: new Map([['bigger:1@1', { firstSeen: '2026-01-05', told: true }]]) }
    expect(size(findingsOf(turns, {}, { upTo: day, held }))).toBeUndefined()
  })

  it('every cut reads as he would say it, in every sentence', () => {
    const say = (name: string): string[] => {
      const side = (of: string): Side => ({ name: of, ids: Array(14).fill('x'), days: 5 })
      const f = (more: Partial<Finding>): Finding => ({ id: 'x', version: 1, level: 'holds', own: false, a: side(name), b: side('the rest'), apart: null, leads: null, why: null, side: null, lost: false, late: false, seen: null, newer: { a: side(name), b: side('the rest') }, ...more })
      return [verdict(f({ leads: 'a' })), verdict(f({ why: 'split', side: 'a' })), leader(f({ leads: 'a' })), faded(f({ level: 'faded', side: 'b' }))]
    }
    const said: Record<string, string[]> = {
      'after 10': ['After 10 works better.', 'Fewer wins after 10, but more money.', 'Your best is after 10.', 'I told you after 10 looked bad. The last 14 say no.'],
      'your first 3': ['Your first 3 work better.', 'Fewer wins on your first 3, but more money.', 'Your best is your first 3.', 'I told you your first 3 looked bad. The last 14 say no.'],
      'going back in within 15 minutes of a loss': ['Going back in within 15 minutes of a loss works better.', 'Fewer wins going back in within 15 minutes of a loss, but more money.', 'Your best is going back in within 15 minutes of a loss.', 'I told you going back in within 15 minutes of a loss looked bad. The last 14 say no.'],
      '9 to 10': ['9 to 10 works better.', 'Fewer wins from 9 to 10, but more money.', 'Your best is 9 to 10.', 'I told you 9 to 10 looked bad. The last 14 say no.'],
      'other hours': ['Other hours work better.', 'Fewer wins in other hours, but more money.', 'Your best is other hours.', 'I told you other hours looked bad. The last 14 say no.'],
      Fridays: ['Fridays work better.', 'Fewer wins on Fridays, but more money.', 'Your best is Friday.', 'I told you Fridays looked bad. The last 14 say no.'],
      'the first trade of the day': ['The first trade of the day works better.', 'Fewer wins on the first trade of the day, but more money.', 'Your best is the first trade of the day.', 'I told you the first trade of the day looked bad. The last 14 say no.'],
      'later ones': ['Later ones work better.', 'Fewer wins on later ones, but more money.', 'Your best is later ones.', 'I told you later ones looked bad. The last 14 say no.'],
      '5 hours of sleep or less': ['5 hours of sleep or less works better.', 'Fewer wins with 5 hours of sleep or less, but more money.', 'Your best is 5 hours of sleep or less.', 'I told you 5 hours of sleep or less looked bad. The last 14 say no.'],
      'a plan before the open': ['A plan before the open works better.', 'Fewer wins with a plan before the open, but more money.', 'Your best is a plan before the open.', 'I told you a plan before the open looked bad. The last 14 say no.'],
      Funded: ['Funded works better.', 'Fewer wins in Funded, but more money.', 'Your best is Funded.', 'I told you Funded looked bad. The last 14 say no.'],
      'FVG + Liquidity sweep': ['FVG + Liquidity sweep works better.', 'Fewer wins with FVG + Liquidity sweep, but more money.', 'Your best is FVG + Liquidity sweep.', 'I told you FVG + Liquidity sweep looked bad. The last 14 say no.']
    }
    for (const [name, sentences] of Object.entries(said)) expect(say(name)).toEqual(sentences)
    const { journal, source } = journalOf(madeTrades(41, { days: 60 }).map((trade, i) => ({ ...trade, market: i % 5 ? 'MES' : i % 2 ? 'ES' : 'MNQ' })))
    const { rows, names } = tableOf(journal, source)
    const list = [...ownCuts({ max: 1, cutoff: 600, start: 510, losses: 2 }), ...searchCuts(rows, names)]
    expect(list.map((cut) => cut.a)).toEqual(expect.arrayContaining([...Object.keys(said).filter((name) => !['your first 3', 'other hours', 'later ones', 'Funded'].includes(name)), 'past your first trade', 'MES/ES']))
    const twoLittleWords = /\b(?:with|on|in|from) (?:with|on|in|from|after|before|past|going|not|later on)\b/
    for (const name of list.flatMap((cut) => [cut.a, cut.b])) for (const words of say(name)) expect(words).not.toMatch(twoLittleWords)
  })

  it('money and wins that point opposite ways are said just so, and nothing is called better', () => {
    // Longs win less often, but their wins are big and their losses small.
    const trades = madeTrades(6, { days: 200, wins: (trade) => (trade.side === 'long' ? 0.45 : 0.62) }).map((trade) => ({ ...trade, dollars: trade.side === 'long' ? (trade.win ? 60 : -4) : trade.win ? 6 : -40 }))
    const f = sides(trades)
    expect(f).toMatchObject({ leads: null, why: 'split' })
    expect(f.level).not.toBe('count')
    expect(verdict(f)).toBe('Fewer wins with longs, but more money.')
    expect(leader(f)).toBe('')
    expect(read(trades).rank('side')).toMatchObject({ best: null, worst: null })
  })

  it('a pattern that turned is taken back in its own words', () => {
    const days = weekdays(400)
    const trades = madeTrades(5, { days: 400, wins: (trade) => (trade.day <= days[60]! ? (trade.side === 'short' ? 0.8 : 0.3) : trade.side === 'short' ? 0.25 : 0.7) })
    const { journal, source } = journalOf(trades)
    const table = tableOf(journal, source)
    const turned = findingsOf(table, {}).steps.get('side:long')!.find((step) => step.level === 'faded')!
    const f = findingsOf(table, {}, { upTo: turned.day, held: { ran: null, rows: new Map([['side:long@1', { firstSeen: '2026-01-05', told: true }]]) } }).list.find((item) => item.id === 'side:long')!
    expect(f).toMatchObject({ level: 'faded', leads: null })
    expect(faded(f)).toBe(`I told you longs looked bad. The last ${f.newer!.a.ids.length} say no.`)
    expect(verdict(f)).toBe('')
  })

  it('the setups he wrote nothing on are counted apart, never as "without"', () => {
    const trades = madeTrades(41, { days: 250, wins: (trade) => (trade.tags.includes('sweep') ? 0.8 : 0.35) })
    const { best } = read(trades).rank('setup')
    const none = journalOf(trades).journal.rows.filter((row) => row.setups.length === 0).map((row) => row.id)
    expect(best!.apart!.ids).toEqual(none)
    expect(best!.b.ids.some((id) => none.includes(id))).toBe(false)
    expect(best!.a.ids.length + best!.b.ids.length + none.length).toBe(trades.length)
    // Nothing shows they were written before the trades; unless his notes do, for at least half of them.
    expect(best!.late).toBe(true)
    const said = (share: number) => read(trades).knowing((row) => new Set(Number(row.id.slice(-2)) < share ? ['Liquidity sweep'] : [])).rank('setup').best!.late
    expect([said(100), said(70), said(30), said(0)]).toEqual([false, false, true, true])
    // Asked about that setup against all the rest, those with nothing written still count for neither side.
    const asked = read(trades).weigh(best!.a.ids, [...best!.b.ids, ...none], ['sweeps', 'the rest'])
    expect(asked).toMatchObject({ id: best!.id, level: best!.level, leads: 'a', a: { name: 'sweeps', ids: best!.a.ids }, b: { name: 'the rest', ids: best!.b.ids }, apart: { ids: none } })
  })

  it('asked about some trades, the answer is about those: never that of a cut which covers only a few of them', () => {
    // Two trades a day. The ones he asks about win and the others lose. Now and then he is back in with one of
    // them minutes after a loss, and now and then he wrote a setup on one.
    const trades = weekdays(60).flatMap((day, i): MadeTrade[] => {
      const base = { day, market: 'MES' as const, side: 'long' as const, size: 1 }
      const asked = { ...base, win: true, dollars: 20, tags: i % 10 ? [] : ['sweep'] }
      const other = { ...base, win: false, dollars: -10, tags: i % 12 ? [] : ['fvg'] }
      if (i % 5) return [{ ...asked, minute: 540, nth: 1, after: null }, { ...other, minute: 575, nth: 2, after: 'win' }]
      return [{ ...other, minute: 540, nth: 1, after: null }, { ...asked, minute: 546, nth: 2, after: 'loss' }]
    })
    for (const some of [trades, trades.map((trade) => ({ ...trade, tags: [] })), trades.map((trade) => (trade.minute === 546 ? { ...trade, minute: 600 } : trade))]) {
      const { rows } = journalOf(some).journal
      const [won, lost] = (['win', 'loss'] as const).map((outcome) => rows.filter((row) => row.outcome === outcome).map((row) => row.id)) as [string[], string[]]
      const f = read(some).weigh(won, lost, ['the ones he marked', 'the rest'])
      expect([f.a.name, f.a.ids.length, f.b.ids.length, f.leads]).toEqual(['the ones he marked', 60, 60, 'a'])
    }
  })

  it('and his own cutoff answers for "after 10", a stray evening trade or not', () => {
    const trades = madeTrades(12, { days: 160, wins: (trade) => (trade.minute >= 600 ? 0.2 : 0.7) }).map((trade, i) => (i % 40 ? trade : { ...trade, minute: 1090 }))
    const { rows } = journalOf(trades).journal
    const [after, before] = [rows.filter((row) => row.minute! >= 600), rows.filter((row) => row.minute! < 600)].map((some) => some.map((row) => row.id)) as [string[], string[]]
    const [mine] = read(trades).list
    const f = read(trades).weigh(after, before, ['after 10', 'before 10'])
    expect(mine).toMatchObject({ id: 'after:600', own: true })
    expect(f).toEqual(mine)
    expect(f.a.ids.length).toBeLessThan(after.length)
  })

  it('one trade or one day may be the best or the worst of a few: that is a fact, not a pattern', () => {
    const rows = [{ id: 'a', net: 4000 }, { id: 'b', net: -900 }, { id: 'c', net: 10300 }]
    expect(one(rows, (row) => row.net)).toEqual({ best: rows[2], worst: rows[1] })
    // A best that lost, a worst that made money, or two alike: neither.
    expect(one([rows[1]!, { id: 'd', net: -100 }], (row) => row.net)).toEqual({ best: null, worst: rows[1] })
    expect(one([rows[0]!, rows[2]!], (row) => row.net)).toEqual({ best: rows[2], worst: null })
    expect(one([rows[2]!, { id: 'e', net: 10300 }, rows[1]!], (row) => row.net)).toEqual({ best: null, worst: rows[1] })
    expect(one([{ id: 'f', net: null as number | null }], (row) => row.net)).toEqual({ best: null, worst: null })
    expect([bestWas, worstWas]).toEqual(['Best was', 'Worst was'])
  })

  it('the one caution about few trades, and what a best needs', () => {
    expect([onlySoFar(10), onlySoFar(1), callsAt('best'), callsAt('worst')]).toEqual(['Only 10 so far.', 'Only 1 so far.', 'I call a best at 30 trades.', 'I call a worst at 30 trades.'])
  })
})

describe('what Q keeps of a pattern', () => {
  const trades = madeTrades(41, { days: 250, wins: (trade) => (trade.tags.includes('sweep') ? 0.8 : 0.35) })
  const [atEarly, atHolds] = [upTo(trades, 'tag:sweep', 'early'), upTo(trades, 'tag:sweep', 'holds')]
  const read = (some: readonly MadeTrade[], ledger?: Ledger) => {
    const { journal, source } = journalOf(some)
    return findingsOf(tableOf(journal, source), {}, { held: ledger && heldFrom(ledger) })
  }
  const box = () => {
    const kept = new Map<string, string>()
    return { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => void kept.set(key, value) }
  }

  it('is its cut, its version, days and a level: no words, no prices, no trades', () => {
    const storage = box()
    const findings = read(atEarly)
    const ledger = noted(emptyLedger(), findings)
    writeLedger(storage, ledger)
    expect(readLedger(storage)).toEqual(ledger)
    const row = ledger.rows.find((item) => item.id === 'tag:sweep')!
    expect(row).toEqual({ id: 'tag:sweep', version: 1, firstSeen: findings.list.find((item) => item.id === 'tag:sweep')!.seen, level: 'early', lastTold: {} })
    const text = JSON.stringify(ledger)
    for (const trade of findings.list.flatMap((item) => item.a.ids).slice(0, 20)) expect(text).not.toContain(trade)
    expect(text).not.toMatch(/liquidity|dollars|net/i)
  })

  it('a pattern is told once at each level, in the week it got there', () => {
    let ledger = noted(emptyLedger(), read(atEarly))
    const early = toTell(read(atEarly, ledger), ledger, '2026-03-06')!
    expect(early).toMatchObject({ id: 'tag:sweep', level: 'early' })
    ledger = told(ledger, early, '2026-03-06')
    expect(toTell(read(atEarly, ledger), ledger, '2026-03-13')).toBeNull()
    // The page of the day it was told still says it.
    expect(toTell(read(atEarly, ledger), ledger, '2026-03-06')).toMatchObject({ id: 'tag:sweep', level: 'early' })
    const later = read(atHolds, ledger)
    ledger = noted(ledger, later)
    const holds = toTell(later, ledger, '2026-03-20')!
    expect(holds).toMatchObject({ id: 'tag:sweep', level: 'holds' })
    ledger = told(ledger, holds, '2026-03-20')
    expect(toTell(later, ledger, '2026-03-27')).toBeNull()
  })

  it('words he added later cannot make Q have known it sooner', () => {
    // Q read these trades while the sweeps stood on none of them.
    const bare = atEarly.map((trade) => ({ ...trade, tags: trade.tags.filter((tag) => tag !== 'sweep') }))
    const ledger = noted(emptyLedger(), read(bare))
    expect(ledger.rows.some((row) => row.id === 'tag:sweep')).toBe(false)
    // He writes them all up one evening: found now, so only trades from now on can confirm it.
    const after = read(atEarly, ledger).list.find((item) => item.id === 'tag:sweep')!
    expect(after).toMatchObject({ level: 'early', seen: atEarly.at(-1)!.day })
    expect(after.newer!.a.ids).toEqual([])
  })

  it('reading every other week with the ledger comes to the same as reading it all at once', () => {
    let patterns = 0
    for (let seed = 1; seed <= 12; seed++) {
      const days = weekdays(260)
      const turns = seed % 3 === 0
      const all = madeTrades(400 + seed, { days: 260, wins: (trade) => (trade.tags.includes('sweep') === (turns && trade.day > days[80]!) ? 0.35 : 0.75) })
      let ledger = emptyLedger()
      for (let at = 9; at < 260; at += 10) ledger = noted(ledger, read(all.filter((trade) => trade.day <= days[at]!), ledger))
      const [again, once] = [read(all, ledger), read(all)]
      expect([...again.steps], `seed ${seed}`).toEqual([...once.steps])
      const plain = (f: Findings) => f.list.map(({ id, level, leads, seen }) => [id, level, leads, seen])
      // One that faded is only taken back when he was told of it, which nobody was here.
      expect(plain(again)).toEqual(plain(once))
      patterns += again.steps.size
    }
    expect(patterns).toBeGreaterThan(20)
  }, 60_000)

  it('a day in the past does not know what was found after it', () => {
    const ledger = noted(emptyLedger(), read(atEarly))
    const { journal, source } = journalOf(trades)
    const at = (day: string) => findingsOf(tableOf(journal, source), {}, { held: heldFrom(ledger), upTo: day })
    const found = atEarly.at(-1)!.day
    expect(at(found).list.map((item) => item.id)).toEqual(['tag:sweep'])
    expect(at(addDays(found, -1)).list).toEqual([])
    // Words he wrote on old trades since then make a pattern of today, not of that day.
    const late = heldFrom({ ...emptyLedger(), ran: trades.at(-1)!.day })
    expect(findingsOf(tableOf(journal, source), {}, { held: late, upTo: found }).list).toEqual([])
  })

  it('lost, broken or from another program: patterns start again as new, and nothing breaks', () => {
    for (const raw of ['', '{', '[]', '{"version":9}', JSON.stringify({ version: 1, ran: 'x', rows: [{ id: 5 }] })]) {
      const storage = box()
      storage.setItem('tn.q.found.1', raw)
      expect(readLedger(storage), raw).toEqual(emptyLedger())
    }
    const many = { version: 1 as const, ran: TODAY, rows: Array.from({ length: 400 }, (_, i) => ({ id: `tag:t${i}`, version: 1, firstSeen: TODAY, level: 'early' as const, lastTold: {} })) }
    expect(noted(many, read(atEarly)).rows.length).toBeLessThanOrEqual(200)
  })
})
