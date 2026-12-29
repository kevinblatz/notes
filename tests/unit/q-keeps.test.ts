/**
 * What he keeps letting go (q/ask/keeps.ts) and what q says of it by itself: the morning reminder (q/watch.ts) with its
 * switch (q/keeping.ts), the line under the week, and the line in a note (q/notes/SeenBefore.tsx). Counts of what he
 * wrote, each setup once under each of its names, the same on both computers. Every setup here is made up.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { addDays } from '@shared/trades/time'
import type { DayKey, Entry, EntryData, JournalConfig } from '@shared/trades/types'
import { dueNow, lately, nthOf, ranWords, repeated, stepOf, weekWords, type SaidOf } from '../../src/renderer/src/q/ask/keeps'
import { byItself } from '../../src/renderer/src/q/ask/say'
import { kindsOf, someOf } from '../../src/renderer/src/q/ask/setupName'
import { passedOf, type Passed } from '../../src/renderer/src/q/ask/trades'
import { keep, keeping } from '../../src/renderer/src/q/keeping'
import { nothingSaved, writtenOut } from '../../src/renderer/src/q/saved'
import { isMorning, letGoNotice } from '../../src/renderer/src/q/watch'
import type { Told } from '../../src/renderer/src/q/notes/told'
import { at, chicago } from './ask-made'
import { entry } from './trades/fixtures'

const disk = vi.hoisted(() => new Map<string, string>())
vi.stubGlobal('localStorage', {
  getItem: (key: string) => disk.get(key) ?? null,
  setItem: (key: string, value: string) => void disk.set(key, value),
  removeItem: (key: string) => void disk.delete(key)
})
vi.mock('../../src/renderer/src/lib/api', () => ({ api: {} }))
vi.mock('../../src/renderer/src/state/actions', () => ({ toast: vi.fn() }))
vi.mock('../../src/renderer/src/trades/actions', () => ({ ensureJournalLoaded: async () => true }))

const config = chicago()
/** Wednesday. */
const TODAY: DayKey = '2026-12-16'
const tag = (id: string, tf: EntryData['confluences'][number]['tf'] = null): EntryData['confluences'][number] => ({ id, tf })

let serial = 0
const missed = (day: DayKey, rawText: string, confluences: EntryData['confluences'] = [], patch: Partial<EntryData> = {}): Entry =>
  entry(`m-${++serial}`, { missed: true, day, rawText, confluences, direction: 'long', ...patch })
const letGo = (entries: readonly Entry[], until: DayKey = TODAY): Passed[] => passedOf(entries, config, until)
const plain = (rows: readonly Passed[]): Array<[string, number]> => kindsOf(rows, config).map(({ name, rows: of }) => [name, of.length])
const london = (day: DayKey, more = ''): Entry => missed(day, `sweep of the London low, didn't take it${more}`, [tag('sweep'), tag('session-hl')])
const days = (n: number, last: DayKey = TODAY): DayKey[] => Array.from({ length: n }, (_, i) => addDays(last, i - n + 1))

beforeEach(() => {
  serial = 0
  disk.clear()
})

describe('what kind of setup it is', () => {
  it('a sweep has its level in its name, and neither stands there a second time', () => {
    expect(plain(letGo([london(TODAY)]))).toEqual([['London low sweep', 1]])
    expect(plain(letGo([missed(TODAY, 'PDL swept', [tag('sweep'), tag('pdl')])]))).toEqual([['PDL sweep', 1]])
    // With no level he named it is a sweep, in small letters inside a sentence.
    expect(plain(letGo([missed(TODAY, 'nice sweep there', [tag('sweep')])]))).toEqual([['liquidity sweep', 1]])
  })

  it('a long comes off the low that was swept: the high he wanted it to reach is no part of the name', () => {
    const both = 'London low got swept, wanted the Asia high next'
    expect(plain(letGo([missed(TODAY, both, [tag('sweep'), tag('session-hl')])]))).toEqual([['London low sweep', 1]])
    expect(plain(letGo([missed(TODAY, 'Asia high got swept, London low was the target', [tag('sweep'), tag('session-hl')], { direction: 'short' })]))).toEqual([['Asia high sweep', 1]])
    // Only the level it was going to: a sweep, of a level he did not say.
    expect(plain(letGo([missed(TODAY, 'swept it, wanted the Asia high next', [tag('sweep'), tag('session-hl')])]))).toEqual([['liquidity sweep', 1]])
  })

  it('a level without a sweep is that level, and "OTE" with its fib is the fib', () => {
    expect(plain(letGo([missed(TODAY, 'bounce off the London low', [tag('session-hl')])]))).toEqual([['London low', 1]])
    expect(plain(letGo([missed(TODAY, 'tapped the .79', [tag('ote')])]))).toEqual([['0.79', 1]])
  })

  it('the chart is part of the name when at least half of them are on it', () => {
    const fvg = (tf: EntryData['confluences'][number]['tf']): Entry => missed(TODAY, 'left it', [tag('fvg', tf)])
    expect(plain(letGo([fvg('5m')]))).toEqual([['5m FVG', 1]])
    expect(plain(letGo([fvg('5m'), fvg('5m'), fvg('5m')]))).toEqual([['5m FVG', 3]])
    expect(plain(letGo([fvg('5m'), fvg('5m'), fvg('5m'), fvg('15m'), fvg(null)]))).toEqual([
      ['5m FVG', 3],
      ['other FVG', 2]
    ])
    expect(plain(letGo([fvg('5m'), fvg('15m'), fvg('4h'), fvg(null)]))).toEqual([['FVG', 4]])
    expect(plain(letGo([fvg('4h')]))).toEqual([['4H FVG', 1]])
  })

  it('the most telling one he repeats: the one there most, then the one that says most; what every setup has is never it', () => {
    const aligned = [tag('htf-aligned'), tag('fvg')]
    const rows = letGo([missed(TODAY, 'x', aligned), missed(TODAY, 'y', aligned), london(TODAY), london(TODAY)])
    expect(repeated(rows, config)?.name).toBe('London low sweep')
    expect(repeated(letGo([missed(TODAY, 'x', [tag('htf-aligned')]), missed(TODAY, 'y', [tag('htf-aligned')])]), config)).toBeNull()
    expect(repeated(letGo([london(TODAY)]), config)).toBeNull()
  })

  it('his own setup and his own names are said as he wrote them', () => {
    const own: JournalConfig = { ...config, confluences: [...config.confluences, { ...config.confluences[0]!, id: 'own-1', name: 'Kiss of the box' }] }
    const rows = passedOf([missed(TODAY, 'x', [tag('own-1')]), missed(TODAY, 'y', [], { setup: 'silver-bullet' })], own, TODAY)
    expect(kindsOf(rows, own).map((kind) => someOf(kind.name, 2))).toEqual(['2 Kiss of the box setups', '2 Silver Bullets'])
  })

  it('how many of them, as he would say it', () => {
    expect([someOf('London low sweep', 5), someOf('5m FVG', 1), someOf('0.79', 3), someOf('0.79', 1), someOf('order block', 2)]).toEqual(['5 London low sweeps', '1 5m FVG', '3 0.79 setups', '1 0.79 setup', '2 order blocks'])
  })
})

it('words cut out of a sentence stand by themselves', () => {
  const cut = (words: string): string => byItself(words)
  expect(['passed on the long at 9:31 and', 'and let the short at 9:48 go too', 'the short at 10:05,', 'then the next one, but', 'so it goes.', 'android down.'].map(cut)).toEqual(['passed on the long at 9:31', 'let the short at 9:48 go too', 'the short at 10:05', 'the next one', 'it goes.', 'android down.'])
})

describe('the last 30 days', () => {
  it('are today and the 29 before it', () => {
    const rows = letGo([london('2026-11-16'), london('2026-11-17'), london(TODAY)])
    expect(lately(rows, TODAY).map(({ day }) => day)).toEqual(['2026-11-17', TODAY])
  })

  it('which one of its kind a setup was, on its own day: from the third on, and never by one that came later', () => {
    const rows = letGo(days(5).map((day) => london(day)))
    expect(rows.map(({ id }) => nthOf(id, rows, config))).toEqual(['', '', '3rd London low sweep you let go in 30 days', '4th London low sweep you let go in 30 days', '5th London low sweep you let go in 30 days'])
    expect(nthOf('not-there', rows, config)).toBe('')
    const old = letGo([...days(2, '2026-10-01').map((day) => london(day)), london(TODAY)])
    expect(nthOf(old.at(-1)!.id, old, config)).toBe('')
  })

  it('how far they ran is his own words, the farthest first, and never made up', () => {
    const rows = letGo([london(TODAY, ', ran 25 points'), london(TODAY), london(TODAY, ', ran 50 points'), london(TODAY, ', went 40 points without me')])
    expect(ranWords(rows)).toBe('50, 40 and 25')
    expect(ranWords(letGo([london(TODAY)]))).toBe('')
    expect(ranWords(letGo([10, 20, 30, 40, 50, 60].map((n) => london(TODAY, `, ran ${n} points`))))).toBe('10 to 60')
  })
})

describe('the line under the week', () => {
  const fvg = (day: DayKey): Entry => missed(day, 'left it', [tag('fvg')])
  it('says how many and the one he repeats; one alone is no line, and neither is last week', () => {
    expect(weekWords(letGo([london('2026-12-14'), london('2026-12-15'), london(TODAY), fvg(TODAY)]), TODAY, config)).toBe('You let go 4 setups this week, 3 of them London low sweeps.')
    expect(weekWords(letGo([london('2026-12-14'), london('2026-12-15')]), TODAY, config)).toBe('You let go 2 London low sweeps this week.')
    expect(weekWords(letGo([london('2026-12-14'), fvg(TODAY)]), TODAY, config)).toBe('You let go 2 setups this week.')
    expect(weekWords(letGo([london(TODAY)]), TODAY, config)).toBe('')
    expect(weekWords(letGo([london('2026-12-10'), london('2026-12-11'), london(TODAY)]), TODAY, config)).toBe('')
    expect(weekWords([], TODAY, config)).toBe('')
  })
})

describe('the morning reminder', () => {
  const five = (): Passed[] => letGo([', ran 50 points', '', ', ran 25 points', ', ran 40 points', ''].map((more, i) => london(addDays('2026-12-07', i), more)))
  const notice = (day: DayKey, clock: string, rows = five(), said: SaidOf = {}) => letGoNotice(at(day, clock), rows, config, said)

  it('says the count, how far they ran in his words, and to keep his eye open', () => {
    expect(notice(TODAY, '7:30')).toMatchObject({
      key: '2026-12-16-let-go',
      to: 'letGo',
      text: 'You let go 5 London low sweeps in the last 30 days. By your own words 3 of them ran 50, 40 and 25 points. Keep your eye open.'
    })
    expect(notice(TODAY, '7:30', letGo(days(3).map((day) => london(day))))?.text).toBe('You let go 3 London low sweeps in the last 30 days. Keep your eye open.')
    expect(notice(TODAY, '7:30', letGo(days(3).map((day) => london(day, ', ran 20 points'))))?.text).toContain('By your own words all of them ran 20, 20 and 20 points.')
  })

  it('from 6 to 10 on Chicago’s clock, on a day the market trades', () => {
    expect(['5:59', '6:00', '9:59', '10:00', '16:05'].map((clock) => notice(TODAY, clock) !== null)).toEqual([false, true, true, false, false])
    // A Saturday, and Christmas; Christmas Eve is a trading day.
    expect(['2026-12-19', '2026-12-25', '2026-12-24'].map((day) => notice(day, '7:30') !== null)).toEqual([false, false, true])
    // 6:30 in New York is 5:30 in Chicago, in summer too.
    expect([isMorning(Date.parse('2026-12-16T06:30:00-05:00')), isMorning(Date.parse('2026-07-15T07:00:00-04:00'))]).toEqual([false, true])
  })

  it('at 3, 5, 8, 12 and 20 times, then every 10, and at no number between', () => {
    expect([0, 2, 3, 4, 5, 7, 8, 11, 12, 19, 20, 29, 30, 39, 40, 57].map(stepOf)).toEqual([0, 0, 3, 3, 5, 5, 8, 8, 12, 12, 20, 20, 30, 30, 40, 50])
    let said: SaidOf = {}
    const heard: number[] = []
    // One more every day: it is said on the days the count comes to one of them.
    for (let n = 1; n <= 21; n++) {
      const day = addDays('2026-12-01', n - 1)
      const due = dueNow(letGo(days(n, day).map((one) => london(one)), day), day, config, said)
      if (due) [heard.push(n), (said = due.said)]
    }
    expect(heard).toEqual([3, 5, 8, 12, 20])
  })

  it('once a day at most, and the same count is not said again until 30 days have gone by', () => {
    const rows = [...five(), ...letGo(days(3, '2026-12-11').map((day) => missed(day, 'left it', [tag('ifvg', '5m')])))]
    const first = notice(TODAY, '7:30', rows)!
    expect(first.text).toContain('5 London low sweeps')
    expect(notice(TODAY, '8:30', rows, first.said)).toBeNull()
    // The next morning the other one; the morning after nothing.
    const second = notice('2026-12-17', '7:30', rows, first.said)!
    expect(second.text).toContain('3 5m IFVGs')
    expect(notice('2026-12-18', '7:30', rows, second.said)).toBeNull()
    // More than 30 days on, three new ones: a count of its own.
    expect(notice('2027-01-20', '7:30', letGo(days(3, '2027-01-20').map((day) => london(day)), '2027-01-20'), second.said)?.text).toContain('3 London low sweeps')
  })

  it('the same setups under another name are not said the next morning', () => {
    const rows = letGo(days(5).map((day) => missed(day, 'sweep of the London low into the .79', [tag('sweep'), tag('session-hl'), tag('ote')])))
    const first = notice(TODAY, '7:30', rows)!
    expect(first.text).toContain('5 London low sweeps')
    expect(notice('2026-12-17', '7:30', rows, first.said)).toBeNull()
  })

  it('nothing for what he let go once or twice, or what every setup has', () => {
    expect(notice(TODAY, '7:30', letGo(days(2).map((day) => london(day))))).toBeNull()
    expect(notice(TODAY, '7:30', letGo(days(6).map((day) => missed(day, 'x', [tag('htf-aligned')]))))).toBeNull()
    expect(notice(TODAY, '7:30', [])).toBeNull()
  })

  it('both computers come to the same words, in whatever order the entries came to them', () => {
    const entries = [...days(4).map((day) => london(day, ', ran 30 points')), ...days(4).map((day) => missed(day, 'left it', [tag('fvg', '5m')])), ...days(4).map((day) => missed(day, 'nah', [tag('breaker')]))]
    const one = letGo(entries)
    const other = letGo([...entries].reverse())
    expect(notice(TODAY, '7:30', other)?.text).toBe(notice(TODAY, '7:30', one)?.text)
    expect(weekWords(other, TODAY, config)).toBe(weekWords(one, TODAY, config))
    expect(plain(other)).toEqual(plain(one))
  })
})

describe('"Tell me what I keep missing"', () => {
  it('is on until he switches it off, and what he was told stays with it', () => {
    expect(keeping()).toEqual({ on: true, said: {} })
    keep({ said: { 'sweep:pdl': { day: TODAY, at: 5 } } })
    keep({ on: false })
    expect(keeping()).toEqual({ on: false, said: { 'sweep:pdl': { day: TODAY, at: 5 } } })
    keep({ on: true })
    expect(keeping().said).toEqual({ 'sweep:pdl': { day: TODAY, at: 5 } })
  })

  it('a damaged part drops only itself', () => {
    disk.set('tn.q.keeps.1', '{"on":false,"said":{"a":{"day":"soon","at":3},"b":{"day":"2026-12-16","at":3},"c":7}}')
    expect(keeping()).toEqual({ on: false, said: { b: { day: TODAY, at: 3 } } })
    disk.set('tn.q.keeps.1', '{"on":')
    expect(keeping()).toEqual({ on: true, said: {} })
  })

  it('is no part of Q’s memory, which goes to a computer that may be on an older version', () => {
    keep({ on: false })
    const { prefs } = JSON.parse(writtenOut(nothingSaved())) as { prefs: object }
    expect(Object.keys(prefs).sort()).toEqual(['activatedAt', 'active', 'clock', 'cloudMemory', 'cloudStats', 'coach', 'daily', 'events', 'limit', 'plan', 'spoken', 'streak', 'watchTime'])
    expect([...disk.keys()]).toEqual(['tn.q.keeps.1'])
  })
})

describe('the line in the note', async () => {
  // Through vi.importActual: the node project has no JSX, so its type check does not follow the view.
  const { toldLine, whenWords, setupWords } = await vi.importActual<{ toldLine: (told: readonly Told[]) => string; whenWords: (told: Told) => string; setupWords: (told: Told, config: JournalConfig) => string }>('../../src/renderer/src/q/notes/SeenBefore')
  const told = (kind: Told['kind'], patch: Partial<EntryData> = {}, timeFrom: Told['timeFrom'] = null, clock = '9:34'): Told => {
    const made = missed(TODAY, 'made up', [], { missed: kind === 'missed', ...patch })
    return { id: `note:${made.id}`, kind, known: null, entry: made, timeFrom, why: null, ran: null, at: [{ noteId: 'n', ref: { kind: 'text', at: at(TODAY, clock) }, words: 'made up' }] }
  }

  it('says what it counted, with the time only when he named one', () => {
    const nine = told('missed', { entryMin: 540 }, 'said')
    const took = told('taken')
    expect(toldLine([nine])).toBe('q counted 1 missed long here, 9:00 AM')
    expect(toldLine([told('missed', { direction: 'short' }, 'written')])).toBe('q counted 1 missed short here')
    expect(toldLine([told('missed', { direction: null })])).toBe('q counted 1 setup you let go here')
    expect(toldLine([nine, told('missed')])).toBe('q counted 2 missed longs here')
    expect(toldLine([nine, told('missed', { direction: 'short' })])).toBe('q counted 2 setups you let go here')
    expect(toldLine([told('missed'), took])).toBe('q counted 1 missed long here, and 1 trade you took')
    expect(toldLine([took, took])).toBe('q read 2 trades you took here')
    expect(toldLine([took])).toBe('q read 1 trade you took here')
    expect(toldLine([])).toBe('')
  })

  it('tells when he wrote it apart from when it was, whether or not the entry carries that time', () => {
    expect(whenWords(told('missed', { entryMin: 540 }, 'said'))).toBe('9:00 AM')
    expect(whenWords(told('missed', {}, 'written'))).toBe('written 9:34 AM')
    expect(whenWords(told('missed', { entryMin: 574 }, 'written'))).toBe('written 9:34 AM')
    expect(whenWords(told('missed'))).toBe('')
  })

  it('names the setup as the page does', () => {
    expect(setupWords(told('missed', { rawText: 'swept the London low', confluences: [tag('sweep'), tag('session-hl'), tag('fvg', '5m')] }), config)).toBe('London low sweep, 5m FVG')
    expect(setupWords(told('taken', { confluences: [tag('ifvg')] }), config)).toBe('IFVG')
    expect(setupWords(told('missed'), config)).toBe('')
  })
})
