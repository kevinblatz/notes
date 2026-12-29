/**
 * Q's luck gate (q/findings): when a cut of his trades may be called anything but a count.
 *
 * Every journal here is made up from a fixed seed. Most of them have nothing in them, and the tests hold
 * how seldom Q says otherwise; the rest have one thing planted, and the tests hold how soon Q sees it.
 */
import { describe, expect, it } from 'vitest'
import { ownCuts, searchCuts, sidesOf, type Limits } from '../../src/renderer/src/q/findings/cuts'
import { GATE, findingsOf, leader, looksAt, soFar, verdict, type Findings } from '../../src/renderer/src/q/findings/level'
import { lookAt, scoresOf } from '../../src/renderer/src/q/findings/luck'
import { tableOf, type Table } from '../../src/renderer/src/q/findings/table'
import { journalOf, madeTrades, numbers, weekdays, type MadeTrade } from './findings-made'

/** His own limits, set before the first trade: three a day, done at 10. */
const LIMITS: Limits = { max: 3, cutoff: 600, since: { max: '2026-01-01', cutoff: '2026-01-01' } }
const tableFor = (trades: readonly MadeTrade[], options?: Parameters<typeof journalOf>[1]): Table => {
  const { journal, source } = journalOf(trades, options)
  return tableOf(journal, source)
}
const read = (trades: readonly MadeTrade[], options?: Parameters<typeof journalOf>[1]): Findings => findingsOf(tableFor(trades, options), LIMITS)

/** What the two lists find in one look at all of the trades. */
function oneLook(trades: readonly MadeTrade[]): string[] {
  const { rows, names } = tableFor(trades)
  const look = lookAt(rows, 7)
  return [ownCuts(LIMITS), searchCuts(rows, names)].flatMap((cuts) => {
    const { scores } = scoresOf(look, cuts.map((cut) => ({ sides: sidesOf(cut, rows), across: cut.across })))
    return cuts.filter((_, i) => scores[i] && scores[i].luck <= GATE).map((cut) => cut.id)
  })
}
const share = (n: number, of: number): number => Math.round((1000 * n) / of) / 10
/** The levels a cut has had, in the order it reached them. */
const had = (findings: Findings, level: string): string[] => [...findings.steps].filter(([, steps]) => steps.some((step) => step.level === level)).map(([id]) => id)

/** A sweep wins four in five, everything else about one in three. */
const sweepWorks = (trade: MadeTrade): number => (trade.tags.includes('sweep') ? 0.8 : 0.35)

describe('nothing comes from nothing', () => {
  it('one look at 300 journals with nothing in them: at most 3 in 100 give a pattern', () => {
    let named = 0
    for (let seed = 1; seed <= 300; seed++) if (oneLook(madeTrades(seed, { days: [25, 60, 120][seed % 3]! })).length > 0) named++
    console.info(`one look, nothing real: ${named} of 300 (${share(named, 300)}%)`)
    expect(named).toBeLessThanOrEqual(9)
  }, 240_000)

  it('a year of looking at 300 of them: at most 3 in 100 ever give one that holds', () => {
    let held = 0
    let early = 0
    for (let seed = 1; seed <= 300; seed++) {
      const findings = read(madeTrades(5000 + seed, { days: 250 }))
      if (had(findings, 'early').length > 0) early++
      if (had(findings, 'holds').length > 0) held++
    }
    console.info(`a year, nothing real: holds in ${held} of 300 (${share(held, 300)}%), early in ${early} (${share(early, 300)}%)`)
    expect(held).toBeLessThanOrEqual(9)
  }, 240_000)

  it('one day of money times 100 makes no pattern', () => {
    let made = 0
    for (let seed = 1; seed <= 120; seed++) {
      const trades = madeTrades(900 + seed, { days: 60 })
      if (oneLook(trades).length > 0) continue
      const day = trades[Math.floor(trades.length / 2)]!.day
      if (oneLook(trades.map((trade) => (trade.day === day ? { ...trade, dollars: trade.dollars * 100 } : trade))).length > 0) made++
    }
    expect(made).toBeLessThanOrEqual(1)
  }, 120_000)

  it('31 trades of one day never pass, however they went', () => {
    const others = madeTrades(11, { days: 60, wins: () => 0.9 })
    const day = weekdays(61)[60]!
    const bad = Array.from({ length: 31 }, (_, i): MadeTrade => ({ day, minute: 510 + i * 6, market: 'MES', side: 'short', tags: ['ob'], nth: i + 1, after: i ? 'loss' : null, win: false, dollars: -9, size: 1 }))
    const trades = [...others.map((trade) => ({ ...trade, tags: trade.tags.filter((tag) => tag !== 'ob') })), ...bad]
    expect(oneLook(trades).filter((id) => id.includes('ob'))).toEqual([])
    const findings = read(trades)
    const rows = tableFor(trades).rows
    const asked = findings.weigh(rows.filter((row) => row.tags.includes('ob')).map((row) => row.id), rows.filter((row) => !row.tags.includes('ob')).map((row) => row.id), ['order blocks', 'the rest'])
    expect(asked).toMatchObject({ level: 'count', leads: null })
    expect(verdict(asked)).toBe('')
  })
})

describe('what is there is found', () => {
  it('a strong pattern is Early in at least 9 of 10 journals by 200 trades', () => {
    let by90 = 0
    let by200 = 0
    for (let seed = 1; seed <= 300; seed++) {
      const trades = madeTrades(700 + seed, { days: 110, wins: sweepWorks }).slice(0, 220)
      const steps = read(trades).steps.get('tag:sweep') ?? []
      const first = steps.find((step) => step.level === 'early')
      if (!first) continue
      if (trades.filter((trade) => trade.day <= first.day).length <= 100) by90++
      if (trades.filter((trade) => trade.day <= first.day).length <= 210) by200++
    }
    console.info(`a strong pattern: early by 90 trades in ${share(by90, 300)}%, by 200 in ${share(by200, 300)}%`)
    expect(by200).toBeGreaterThanOrEqual(270)
  }, 240_000)

  it('it holds once the trades since say the same, and only then may it be called his best', () => {
    const table = tableFor(madeTrades(41, { days: 250, wins: sweepWorks }))
    const reached = (level: string) => findingsOf(table, LIMITS).steps.get('tag:sweep')!.find((step) => step.level === level)!.day
    const upTo = (day: string) => findingsOf(table, LIMITS, { upTo: day })
    const early = upTo(reached('early')).rank('setup')
    expect(early.best).toMatchObject({ id: 'tag:sweep', level: 'early', leads: 'a', own: false })
    expect(leader(early.best!)).toBe('So far, Liquidity sweep.')
    expect(soFar(early.best!)).toBe(' so far')
    const later = upTo(reached('holds')).rank('setup')
    expect(later.best).toMatchObject({ id: 'tag:sweep', level: 'holds', leads: 'a' })
    expect(leader(later.best!)).toBe('Your best is Liquidity sweep.')
    expect(soFar(later.best!)).toBe('')
  }, 60_000)

  it('his own cutoff is told once, not beside the hours that are the same trades', () => {
    const trades = madeTrades(77, { days: 200, wins: (trade) => (trade.minute >= 600 ? 0.2 : 0.62) })
    const { list } = read(trades)
    expect(list[0]).toMatchObject({ id: 'after:600', own: true, level: 'holds', leads: 'b' })
    expect(list.map((finding) => finding.id).filter((id) => /^(?:after|clock|nth|first|second|third)/.test(id))).toEqual(['after:600'])
    expect(verdict(list[0]!)).toBe('Before 10 works better.')
  }, 60_000)

  it('fades when the newer trades point the other way', () => {
    const days = weekdays(400)
    const trades = madeTrades(5, { days: 400, wins: (trade) => (trade.day <= days[60]! ? sweepWorks(trade) : trade.tags.includes('sweep') ? 0.25 : 0.65) })
    const findings = read(trades)
    expect((findings.steps.get('tag:sweep') ?? []).map((step) => step.level)).toEqual(expect.arrayContaining(['early', 'faded']))
  }, 60_000)
})

describe('the same trades, however they come', () => {
  const trades = madeTrades(314, { days: 120, wins: sweepWorks })
  const plain = (findings: Findings) => ({ list: findings.list, steps: [...findings.steps] })

  it('more accounts change nothing', () => {
    expect(plain(read(trades, { accounts: 5 }))).toEqual(plain(read(trades)))
  })

  it('later days cut away give the same result at any day', () => {
    const whole = tableFor(trades)
    for (const day of [trades[44]!.day, trades[100]!.day, trades[200]!.day]) {
      const cut = read(trades.filter((trade) => trade.day <= day))
      expect(plain(findingsOf(whole, LIMITS, { upTo: day }))).toEqual(plain(cut))
    }
  })

  it('the order the trades come in changes nothing', () => {
    const { journal, source } = journalOf(trades)
    const draw = numbers(3)
    const mixed = { ...journal, rows: journal.rows.map((row) => ({ row, at: draw() })).sort((a, b) => a.at - b.at).map(({ row }) => row) }
    expect(plain(findingsOf(tableOf(mixed, source), LIMITS))).toEqual(plain(read(trades)))
  })

  it('the same journal twice gives the same answer', () => {
    expect(plain(read(trades))).toEqual(plain(read(trades)))
  })
})

describe('when Q looks', () => {
  it('only at set sizes: 40, 60, 90, 135, 200, 300, 450, 675, then half as many again', () => {
    expect(looksAt(39)).toEqual([])
    expect(looksAt(1600)).toEqual([40, 60, 90, 135, 200, 300, 450, 675, 1013, 1520])
  })
})
