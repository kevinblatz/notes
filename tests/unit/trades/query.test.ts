import { describe, expect, it } from 'vitest'
import { DEFAULT_LENS } from '@shared/trades/defaults'
import {
  ALL_DIMENSIONS,
  compareWhen,
  dayLabel,
  facetCounts,
  filterEntries,
  groupContext,
  groupEntries,
  groupKeysOf,
  hasTradeFacts,
  headlineOf,
  labelOf,
  matchesLens,
  mondayOfWeek,
  queryContext,
  realStartMin,
  searchEntries,
  sizeOf,
  sortEntries,
  summarize,
  tallyOf,
  tellsOf
} from '@shared/trades/query'
import type { Dimension, Entry, EntryData, Lens } from '@shared/trades/types'
import { banded, leg, PLAIN } from './harness'
import { LOGGED, NY, TODAY, contextFor, entry, filed, generated, journal, money, rules, trade } from './fixtures'
import { within } from '../pace'

const config = journal()
const keys = (item: Entry, dim: Dimension, all: Entry[] = [item]): string[] => groupKeysOf(item, dim, contextFor(all, config))
const ids = (list: readonly Entry[]): string[] => list.map((item) => item.id)
const lens = (patch: Partial<Lens> = {}): Lens => ({ ...DEFAULT_LENS, ...patch })
const at = (hours: number, minutes = 0): number => hours * 60 + minutes

describe('group keys', () => {
  it('gives the day, the ISO week, the month and the weekday', () => {
    const item = entry('a', { day: '2026-11-19' })
    expect(keys(item, 'day')).toEqual(['2026-11-19'])
    expect(keys(item, 'week')).toEqual(['2026-W47'])
    expect(keys(item, 'month')).toEqual(['2026-11'])
    expect(keys(item, 'weekday')).toEqual(['thu'])
    expect(keys(entry('b', { day: '2026-11-23' }), 'weekday')).toEqual(['mon'])
    expect(keys(entry('c', { day: '2026-11-27' }), 'weekday')).toEqual(['fri'])
    // 1 January 2027 is a Friday of the last week of 2026.
    expect(keys(entry('d', { day: '2027-01-01' }), 'week')).toEqual(['2026-W53'])
  })

  it('gives the hour only for a time he gave', () => {
    expect(keys(entry('a', { entryMin: at(9, 42) }), 'hour')).toEqual(['09'])
    expect(keys(entry('b', { entryMin: at(14, 5) }), 'hour')).toEqual(['14'])
    expect(keys(entry('c'), 'hour')).toEqual(['none'])
    // A time the app put in was never confirmed.
    expect(keys(entry('d', { entryMin: at(9, 42), origins: { entryMin: { from: 'default' } } }), 'hour')).toEqual(['none'])
    expect(keys(entry('e', { entryMin: at(9, 42), origins: { entryMin: { from: 'words', key: 'entryTime:09:42' } } }), 'hour')).toEqual(['09'])
    // A run is placed by the start of its window.
    expect(keys(entry('f', { kind: 'run', windowStartMin: at(10, 15), windowEndMin: at(11) }), 'hour')).toEqual(['10'])
  })

  it('gives list ids, and none when the list is empty', () => {
    const full = entry('a', {
      setup: 'silver-bullet',
      confluences: [{ id: 'fvg', tf: '5m' }, { id: 'sweep', tf: null }, { id: 'fvg', tf: '15m' }],
      states: [{ id: 'calm', phase: 'before' }, { id: 'calm', phase: 'after' }],
      mistakes: [{ id: 'moved-stop' }],
      timeframes: [{ id: '5m' }, { id: '1h' }]
    })
    expect(keys(full, 'setup')).toEqual(['silver-bullet'])
    expect(keys(full, 'confluence')).toEqual(['fvg', 'sweep'])
    expect(keys(full, 'state')).toEqual(['calm'])
    expect(keys(full, 'mistake')).toEqual(['moved-stop'])
    expect(keys(full, 'timeframe')).toEqual(['5m', '1h'])
    const bare = entry('b')
    for (const dim of ['setup', 'confluence', 'state', 'mistake', 'timeframe'] as const) expect(keys(bare, dim)).toEqual(['none'])
  })

  it('gives the session said in words, else the one holding a real time', () => {
    expect(keys(entry('a', { session: 'london', entryMin: at(9, 42) }), 'session')).toEqual(['london'])
    expect(keys(entry('b', { entryMin: at(9, 42) }), 'session')).toEqual(['ny-am'])
    expect(keys(entry('c', { entryMin: at(19) }), 'session')).toEqual(['asia'])
    expect(keys(entry('d'), 'session')).toEqual(['none'])
    expect(keys(entry('e', { entryMin: at(9, 42), origins: { entryMin: { from: 'default' } } }), 'session')).toEqual(['none'])
    // 17:00 to 18:00 is the daily break: in no session.
    expect(keys(entry('f', { entryMin: at(17, 30) }), 'session')).toEqual(['none'])
    expect(keys(entry('g', { kind: 'run', windowStartMin: at(13, 5) }), 'session')).toEqual(['ny-pm'])
  })

  it('gives the killzones a time is in, outside between them, none without a time', () => {
    // 10:15 is in the NY AM killzone (macros are another kind and never keys here).
    expect(keys(entry('a', { entryMin: at(10, 15) }), 'killzone')).toEqual(['kz-ny-am'])
    expect(keys(entry('b', { entryMin: at(12, 10) }), 'killzone')).toEqual(['outside'])
    expect(keys(entry('c'), 'killzone')).toEqual(['none'])
    // The end is exclusive.
    expect(keys(entry('d', { entryMin: at(11) }), 'killzone')).toEqual(['outside'])
    expect(keys(entry('e', { entryMin: at(8, 30) }), 'killzone')).toEqual(['kz-ny-am'])
  })

  it('gives the accounts taken, unnamed for counted ones, inside the scope only', () => {
    const item = entry('a', {
      legs: [leg('l1', 'acct-eval-1'), leg('l2', 'acct-pa-1'), leg('l3', null, { unnamed: { count: 3, kind: 'evaluation', firm: null } }), leg('l4', 'acct-own', { status: 'skipped' })]
    })
    expect(keys(item, 'account')).toEqual(['acct-eval-1', 'acct-pa-1', 'unnamed'])
    expect(groupKeysOf(item, 'account', contextFor([item], config, { type: 'kind', kind: 'funded' }))).toEqual(['acct-pa-1'])
    expect(groupKeysOf(item, 'account', contextFor([item], config, { type: 'kind', kind: 'evaluation' }))).toEqual(['acct-eval-1', 'unnamed'])
    expect(groupKeysOf(item, 'account', contextFor([item], config, { type: 'group', groupId: 'group-copy' }))).toEqual(['acct-eval-1', 'acct-pa-1'])
    expect(keys(entry('b'), 'account')).toEqual(['none'])
  })

  it('gives the market of the contract', () => {
    expect(keys(entry('a', { instrument: 'ES' }), 'market')).toEqual(['sp'])
    expect(keys(entry('b', { instrument: 'MES' }), 'market')).toEqual(['sp'])
    expect(keys(entry('c', { instrument: 'NQ' }), 'market')).toEqual(['nq'])
    expect(keys(entry('d', { instrument: 'MNQ' }), 'market')).toEqual(['nq'])
    expect(keys(entry('e'), 'market')).toEqual(['none'])
    expect(keys(entry('f', { instrument: 'MNQ', direction: 'short', bias: 'bearish' }), 'instrument')).toEqual(['MNQ'])
    expect(keys(entry('g', { direction: 'short', bias: 'bearish' }), 'direction')).toEqual(['short'])
    expect(keys(entry('h', { bias: 'bearish' }), 'bias')).toEqual(['bearish'])
    expect([keys(entry('i'), 'instrument'), keys(entry('i'), 'direction'), keys(entry('i'), 'bias')]).toEqual([['none'], ['none'], ['none']])
  })

  it('gives the outcome of a trade, run for a run, none without a result', () => {
    expect(keys(trade('a', 200), 'outcome')).toEqual(['win'])
    expect(keys(trade('b', -100), 'outcome')).toEqual(['loss'])
    // Inside the breakeven band (0.10R), edge included.
    expect(keys(trade('c', 10), 'outcome')).toEqual(['breakeven'])
    expect(keys(trade('d', 11), 'outcome')).toEqual(['win'])
    expect(keys(filed(entry('e', { kind: 'run', legs: [money(40000)] })), 'outcome')).toEqual(['run'])
    expect(keys(entry('f'), 'outcome')).toEqual(['none'])
    // What a trade he did not take would have done is not his result.
    expect(keys(entry('g', { missed: true, outcome: 'win' }), 'outcome')).toEqual(['none'])
  })

  it('gives the mark, up, down or flat, as the tape and the Process boxes have it (a run too)', () => {
    expect(keys(trade('a', 200), 'mark')).toEqual(['up'])
    expect(keys(trade('b', -100), 'mark')).toEqual(['down'])
    expect(keys(trade('c', 10), 'mark')).toEqual(['flat'])
    // A run has no outcome key of its own; its mark is the sign of its money, else of its R.
    expect(keys(filed(entry('d', { kind: 'run', legs: [money(40000)] })), 'mark')).toEqual(['up'])
    expect(keys(filed(entry('e', { kind: 'run', legs: [money(-12500)] })), 'mark')).toEqual(['down'])
    expect(keys(filed(entry('f', { kind: 'run', r: -50 })), 'mark')).toEqual(['down'])
    expect(keys(filed(entry('g', { kind: 'run' })), 'mark')).toEqual(['none'])
    expect(keys(entry('h'), 'mark')).toEqual(['none'])
    expect(keys(entry('i', { missed: true, outcome: 'win' }), 'mark')).toEqual(['none'])
  })

  it('lets a mark filter find exactly what the Process box counted, a run included', () => {
    const won = filed(entry('won', { rules: rules('followed'), outcome: 'win' }))
    const run = filed(entry('run', { kind: 'run', rules: rules('followed'), legs: [money(40000)] }))
    const lost = filed(entry('lost', { rules: rules('followed'), outcome: 'loss' }))
    const all = [won, run, lost]
    const filters = [{ dim: 'plan' as const, values: ['followed'], not: false }, { dim: 'mark' as const, values: ['up'], not: false }]
    expect(ids(filterEntries(all, lens({ filters }), contextFor(all, config)))).toEqual(['won', 'run'])
    expect(groupEntries(all, 'mark', contextFor(all, config)).groups.map((group) => [group.key, group.entries.length])).toEqual([['up', 2], ['down', 1]])
  })

  it('gives the plan and each answered rule', () => {
    const followed = entry('a', { rules: rules('followed', 'followed', 'na', null) })
    const broke = entry('b', { rules: rules('followed', 'broken') })
    const unanswered = entry('c', { rules: rules(null, 'na') })
    expect(keys(followed, 'plan')).toEqual(['followed'])
    expect(keys(broke, 'plan')).toEqual(['broke'])
    expect(keys(unanswered, 'plan')).toEqual(['unanswered'])
    expect(keys(entry('d'), 'plan')).toEqual(['unanswered'])
    expect(keys(followed, 'rule')).toEqual(['rule-1:followed', 'rule-2:followed'])
    expect(keys(broke, 'rule')).toEqual(['rule-1:followed', 'rule-2:broken'])
    expect(keys(unanswered, 'rule')).toEqual(['none'])
  })

  it('gives the kind, looked at and pictures', () => {
    // The kind of what a file brought; what no file brought is said only, or a note.
    expect(keys(filed(entry('a')), 'kind')).toEqual(['trade'])
    expect(keys(filed(entry('b', { kind: 'run' })), 'kind')).toEqual(['run'])
    expect(keys(entry('c', { missed: true }), 'kind')).toEqual(['missed'])
    expect(keys(entry('d', { kind: 'run', missed: true }), 'kind')).toEqual(['missed'])
    expect(keys(entry('typed', { direction: 'long', entryPrice: 691_500 }), 'kind')).toEqual(['said'])
    expect(keys(entry('typed-run', { kind: 'run' }), 'kind')).toEqual(['said'])
    expect(keys(entry('words', { rawText: 'felt tired today' }), 'kind')).toEqual(['note'])
    expect(keys(entry('e'), 'reviewed')).toEqual(['no'])
    expect(keys(entry('f', { review: { lookedAt: 5, takeAgain: null, model: false, lesson: '' } }), 'reviewed')).toEqual(['yes'])
    expect(keys(entry('g'), 'pictures')).toEqual(['no'])
    expect(keys(entry('h', { shots: [{ id: 'shot-1', attachmentId: 'att-00000001', role: 'entry', caption: '', width: null, height: null }] }), 'pictures')).toEqual(['yes'])
  })

  it('always gives at least one key, for every dimension', () => {
    const bare = entry('bare')
    for (const dim of ALL_DIMENSIONS) expect(keys(bare, dim).length, dim).toBeGreaterThan(0)
  })
})

describe('tells', () => {
  const profile = { ...config, profile: { ...config.profile, tradingWindow: { startMin: at(9, 30), endMin: at(11) } } }

  it('numbers the day’s trades in time order and marks the one after a loss', () => {
    const first = trade('first', -100, null, { entryMin: at(9, 35) })
    const second = trade('second', 200, null, { entryMin: at(10, 20) })
    const third = trade('third', 100, null, { entryMin: at(10, 50) })
    const fourth = trade('fourth', null, null, { entryMin: at(10, 58) })
    const day = [fourth, second, third, first]
    expect(tellsOf(first, day, day, profile)).toEqual(['first'])
    expect(tellsOf(second, day, day, profile)).toEqual(['second', 'after-loss'])
    expect(tellsOf(third, day, day, profile)).toEqual(['third-plus'])
    expect(tellsOf(fourth, day, day, profile)).toEqual(['third-plus', 'quick-reentry'])
    // The same through the context, which works them all out in one pass.
    const ctx = queryContext(profile, day, TODAY)
    expect(day.map((item) => groupKeysOf(item, 'tell', ctx))).toEqual([['third-plus', 'quick-reentry'], ['second', 'after-loss'], ['third-plus'], ['first']])
  })

  it('calls it a quick re-entry under 15 minutes after the last one, on real times only', () => {
    const last = trade('last', 100, null, { entryMin: at(9, 40), exitMin: at(10) })
    const tells = (patch: Partial<EntryData>): string[] => {
      const next = trade('next', 100, null, patch)
      return tellsOf(next, [last, next], [last, next], config)
    }
    expect(tells({ entryMin: at(10, 14) })).toContain('quick-reentry')
    expect(tells({ entryMin: at(10, 15) })).not.toContain('quick-reentry')
    expect(tells({ entryMin: at(10) })).toContain('quick-reentry')
    // No time, or a time he never confirmed: nothing to measure.
    expect(tells({})).not.toContain('quick-reentry')
    expect(tells({ entryMin: at(10, 5), origins: { entryMin: { from: 'default' } } })).not.toContain('quick-reentry')
    // Without an Out time on the last one, its In time is the last thing known.
    const open = trade('open', 100, null, { entryMin: at(9, 40) })
    const soon = trade('soon', 100, null, { entryMin: at(9, 54) })
    const later = trade('later', 100, null, { entryMin: at(9, 55) })
    expect(tellsOf(soon, [open, soon], [], config)).toContain('quick-reentry')
    expect(tellsOf(later, [open, later], [], config)).not.toContain('quick-reentry')
  })

  it('measures across midnight inside one trading day (the day starts at 18:00)', () => {
    const evening = trade('evening', -100, null, { entryMin: at(23, 50), exitMin: at(23, 55) })
    const night = trade('night', 100, null, { entryMin: at(0, 5) })
    expect(tellsOf(night, [night, evening], [], config)).toEqual(['second', 'after-loss', 'quick-reentry'])
    expect(tellsOf(evening, [night, evening], [], config)).toEqual(['first'])
  })

  it('calls a size big at 1.5 times the median of the 20 before it, once 5 have a size', () => {
    const sized = (id: string, contracts: number | null, day = '2026-11-20'): Entry => trade(id, 100, null, { day, contracts, instrument: 'MES' })
    const four = [1, 2, 3, 4].map((n) => sized(`h${n}`, 2))
    const five = [...four, sized('h5', 2)]
    const tells = (contracts: number, history: Entry[]): boolean => {
      const item = sized('now', contracts, TODAY)
      return tellsOf(item, [item], [...history, item], config).includes('big-size')
    }
    expect(tells(3, five)).toBe(true)
    expect(tells(2, five)).toBe(false)
    // Four known sizes are too few to call anything usual.
    expect(tells(10, four)).toBe(false)
    // An unknown size among the 20 neither helps nor counts.
    expect(tells(10, [...four, sized('h5', null)])).toBe(false)
    // An even count: the median of 2, 2, 2, 4, 4, 4 is 3, so 4 is under 4.5 and 5 is over.
    const six = [2, 2, 2, 4, 4, 4].map((n, index) => sized(`s${index}`, n))
    expect(tells(4, six)).toBe(false)
    expect(tells(5, six)).toBe(true)
    // Only the 20 before it count: 20 recent entries of 4 push the early 1s out.
    const old = Array.from({ length: 10 }, (_, index) => sized(`old${index}`, 1, '2026-11-02'))
    const recent = Array.from({ length: 20 }, (_, index) => sized(`recent${index}`, 4, '2026-11-20'))
    expect(tells(5, [...old, ...recent])).toBe(false)
    expect(tells(6, [...old, ...recent])).toBe(true)
  })

  it('counts size in micros over every account taken', () => {
    expect(sizeOf(entry('a', { contracts: 2, instrument: 'MES' }).data)).toBe(2)
    expect(sizeOf(entry('b', { contracts: 2, instrument: 'ES' }).data)).toBe(20)
    expect(sizeOf(entry('c', { contracts: 2, instrument: 'MNQ', legs: [leg('l1', 'acct-eval-1'), leg('l2', null, { unnamed: { count: 3, kind: null, firm: null }, contracts: 1 }), leg('l3', 'acct-own', { status: 'skipped' })] }).data)).toBe(5)
    expect(sizeOf(entry('d', { legs: [leg('l1', 'acct-eval-1')] }).data)).toBeNull()
    expect(sizeOf(entry('e').data)).toBeNull()
  })

  it('marks a real time outside "my time window", and nothing while no window is set', () => {
    const inside = trade('inside', 100, null, { entryMin: at(9, 30) })
    const outside = trade('outside', 100, null, { entryMin: at(11) })
    const untimed = trade('untimed', 100)
    expect(tellsOf(inside, [inside], [], profile)).toEqual(['first'])
    expect(tellsOf(outside, [outside], [], profile)).toEqual(['first', 'outside-window'])
    // No time: no place in the day can be known either.
    expect(tellsOf(untimed, [untimed], [], profile)).toEqual([])
    expect(tellsOf(outside, [outside], [], config)).toEqual(['first'])
  })

  it('places only trades with a time he gave, among the ones that have one (an untimed run after a loss is not "after a loss")', () => {
    // The tester's day: a timed loss at 10:40, then a run "around the open" with no time, logged at 10:44.
    const loss = trade('loss', -100, null, { entryMin: at(9, 50), exitMin: at(10, 40) })
    const early = trade('early', 50, null, { entryMin: at(9, 35), exitMin: at(9, 40) })
    const run = filed(entry('run', { kind: 'run', legs: [money(30000)], loggedAt: Date.UTC(2026, 10, 27, 15, 44) }))
    const later = trade('later', 100, null, { entryMin: at(10, 50) })
    const day = [early, loss, run, later]
    const ctx = queryContext(config, day, TODAY)
    expect(tellsOf(run, day, day, config)).toEqual([])
    expect(groupKeysOf(run, 'tell', ctx)).toEqual(['none'])
    expect(labelOf('tell', 'none', ctx)).toBe('No tell')
    // The timed ones are numbered among themselves; the run takes no place between them.
    expect(tellsOf(later, day, day, config)).toEqual(['third-plus', 'after-loss', 'quick-reentry'])
    expect(groupKeysOf(later, 'tell', ctx)).toEqual(['third-plus', 'after-loss', 'quick-reentry'])
    expect(groupKeysOf(loss, 'tell', ctx)).toEqual(['second', 'quick-reentry'])
    // A time the app filled in (the log time) is not his: no place either.
    const guessed = trade('guessed', 100, null, { entryMin: at(10, 52), origins: { entryMin: { from: 'default' } } })
    expect(tellsOf(guessed, [...day, guessed], [], config)).toEqual([])
    // A run with its window said is placed by the window's start.
    const windowed = filed(entry('windowed', { kind: 'run', legs: [money(-5000)], windowStartMin: at(11, 30), windowEndMin: at(11, 45) }))
    expect(tellsOf(windowed, [...day, windowed], [], config)).toEqual(['third-plus'])
  })

  it('gives no place and no tell to an entry with no trade in it', () => {
    const feeling = entry('feeling', { rawText: 'tired today, didnt sleep, staying patient', entryMin: null })
    // What the app carries over by default (last time's contract and accounts, statuses reset) is not a trade fact.
    const carried = entry('carried', {
      rawText: 'just watching',
      instrument: 'MES',
      contracts: 2,
      legs: [leg('l1', 'acct-eval-1')],
      origins: { instrument: { from: 'default' }, contracts: { from: 'default' } }
    })
    const first = trade('first', 100, null, { entryMin: at(9, 40) })
    const day = [feeling, carried, first]
    expect(hasTradeFacts(feeling.data)).toBe(false)
    expect(hasTradeFacts(carried.data)).toBe(false)
    expect(tellsOf(feeling, day, day, config)).toEqual([])
    expect(tellsOf(carried, day, day, config)).toEqual([])
    expect(tellsOf(first, day, day, config)).toEqual(['first'])
    expect(groupKeysOf(feeling, 'tell', contextFor(day, config))).toEqual(['none'])
    // Each of these is enough to be about a trade.
    const facts: Array<Partial<EntryData>> = [
      { instrument: 'MES' }, { direction: 'long' }, { entryPrice: 610425 }, { stopDistance: 1000 }, { entryMin: at(9, 30) }, { windowStartMin: at(9, 30) },
      { outcome: 'win' }, { r: -100 }, { resultPoints: 2200 }, { setup: 'silver-bullet' }, { confluences: [{ id: 'fvg', tf: null }] }, { winners: 2 },
      { legs: [leg('l1', 'acct-eval-1', { status: 'copier-missed' })] }, { legs: [money(40000)] }
    ]
    for (const patch of facts) expect(hasTradeFacts(entry('x', patch).data), JSON.stringify(patch)).toBe(true)
  })

  it('gives none to something he did not take, a draft or a trashed entry, and does not count them in the day', () => {
    const missed = trade('missed', -100, null, { missed: true, entryMin: at(9, 31) })
    const draft = trade('draft', -100, null, { draft: true, entryMin: at(9, 32) })
    const trashed = entry('trashed', { r: -100, entryMin: at(9, 33) }, { deletedAt: 1 })
    const taken = trade('taken', 100, null, { entryMin: at(9, 40) })
    const day = [missed, draft, trashed, taken]
    expect(tellsOf(missed, day, day, config)).toEqual([])
    expect(tellsOf(draft, day, day, config)).toEqual([])
    expect(tellsOf(taken, day, day, config)).toEqual(['first'])
    expect(groupKeysOf(missed, 'tell', contextFor(day, config))).toEqual(['none'])
  })
})

describe('labels', () => {
  const ctx = contextFor([], config)
  it('names days, weeks, months, weekdays and hours', () => {
    expect(labelOf('day', '2026-11-19', ctx)).toBe('Thu Nov 19')
    expect(labelOf('day', '2025-11-19', ctx)).toBe('Wed Nov 19, 2025')
    expect(labelOf('week', '2026-W47', ctx)).toBe('Week of Nov 16')
    expect(labelOf('week', '2026-W01', ctx)).toBe('Week of Dec 29, 2025')
    expect(labelOf('month', '2026-11', ctx)).toBe('November 2026')
    expect(labelOf('weekday', 'thu', ctx)).toBe('Thursday')
    expect(labelOf('hour', '09', ctx)).toBe('09:00')
    expect(dayLabel('2026-11-19')).toBe('Thu Nov 19')
    expect(mondayOfWeek('2026-W48')).toBe('2026-11-23')
    expect(mondayOfWeek('soon')).toBeNull()
  })

  it('names his own lists, and shows an unknown key as it is', () => {
    expect(labelOf('setup', 'silver-bullet', ctx)).toBe('Silver Bullet')
    expect(labelOf('confluence', 'fvg', ctx)).toBe('FVG')
    expect(labelOf('session', 'ny-am', ctx)).toBe('NY AM')
    expect(labelOf('killzone', 'kz-ny-am', ctx)).toBe('NY AM killzone')
    expect(labelOf('killzone', 'outside', ctx)).toBe('Outside the killzones')
    expect(labelOf('account', 'acct-pa-1', ctx)).toBe('PA 1')
    expect(labelOf('account', 'unnamed', ctx)).toBe('Not named yet')
    expect(labelOf('setup', 'gone-setup', ctx)).toBe('gone-setup')
    expect(labelOf('setup', 'none', ctx)).toBe('No setup')
    expect(labelOf('rule', `${config.rules[0]!.id}:followed`, ctx)).toBe(`${config.rules[0]!.text}: followed`)
    expect(labelOf('rule', `${config.rules[0]!.id}:broken`, ctx)).toBe(`${config.rules[0]!.text}: not this time`)
  })

  it('has calm words for every fixed key, never a judging one', () => {
    const fixed: Array<[Dimension, string[]]> = [
      ['outcome', ['win', 'loss', 'breakeven', 'run', 'none']],
      ['mark', ['up', 'down', 'flat', 'none']],
      ['plan', ['followed', 'broke', 'unanswered']],
      ['kind', ['trade', 'run', 'missed']],
      ['tell', ['first', 'second', 'third-plus', 'after-loss', 'quick-reentry', 'big-size', 'outside-window', 'none']],
      ['market', ['sp', 'nq', 'none']],
      ['reviewed', ['yes', 'no']],
      ['pictures', ['yes', 'no']],
      ['noted', ['yes', 'no']]
    ]
    for (const [dim, list] of fixed) {
      for (const key of list) {
        const label = labelOf(dim, key, ctx)
        expect(label, `${dim} ${key}`).not.toBe(key)
        expect(label).not.toMatch(/bad|fail|wrong|revenge|incomplete|missing|warning|!/i)
      }
    }
    expect(labelOf('kind', 'missed', ctx)).toBe('Didn’t take it')
    expect(labelOf('plan', 'unanswered', ctx)).toBe('Not answered')
  })
})

describe('the lens', () => {
  const eval1 = entry('eval1', { day: '2026-11-27', setup: 'silver-bullet', legs: [money(10000, 'acct-eval-1')] })
  const funded = entry('funded', { day: '2026-11-24', setup: 'unicorn', mistakes: [{ id: 'moved-stop' }], legs: [money(-5000, 'acct-pa-1')] })
  const noLegs = entry('nolegs', { day: '2026-10-30', r: 150 })
  const counted = entry('counted', { day: '2026-11-02', legs: [leg('lc', null, { unnamed: { count: 2, kind: 'evaluation', firm: 'Topstep' }, netCents: 2000 })] })
  const skipped = entry('skipped', { day: '2026-11-27', legs: [leg('ls', 'acct-pa-1', { status: 'skipped' })] })
  const draft = entry('draft', { draft: true, legs: [money(100, 'acct-eval-1')] })
  const trashed = entry('trashed', { legs: [money(100, 'acct-eval-1')] }, { deletedAt: 5 })
  const all = [eval1, funded, noLegs, counted, skipped, draft, trashed]
  const ctx = contextFor(all, config)
  const through = (patch: Partial<Lens>): string[] => ids(filterEntries(all, lens(patch), ctx))

  it('never lets a draft or a trashed entry through', () => {
    expect(through({})).toEqual(['eval1', 'funded', 'nolegs', 'counted', 'skipped'])
    expect(matchesLens(draft, lens(), ctx)).toBe(false)
    expect(matchesLens(trashed, lens(), ctx)).toBe(false)
  })

  it('keeps the entries with a taken leg in scope; all accounts also keeps the ones without legs', () => {
    expect(through({ scope: { type: 'kind', kind: 'funded' } })).toEqual(['funded'])
    expect(through({ scope: { type: 'kind', kind: 'evaluation' } })).toEqual(['eval1', 'counted'])
    expect(through({ scope: { type: 'firm', firm: 'topstep' } })).toEqual(['counted'])
    expect(through({ scope: { type: 'group', groupId: 'group-copy' } })).toEqual(['eval1', 'funded'])
    expect(through({ scope: { type: 'accounts', accountIds: ['acct-eval-1'] } })).toEqual(['eval1'])
    expect(through({ scope: { type: 'accounts', accountIds: [] } })).toEqual([])
  })

  it('keeps the days of the period, counted from today', () => {
    expect(through({ period: { type: 'today' } })).toEqual(['eval1', 'skipped'])
    expect(through({ period: { type: 'week' } })).toEqual(['eval1', 'funded', 'skipped'])
    expect(through({ period: { type: 'month' } })).toEqual(['eval1', 'funded', 'counted', 'skipped'])
    expect(through({ period: { type: 'last-month' } })).toEqual(['nolegs'])
    expect(through({ period: { type: 'range', from: '2026-10-30', to: '2026-11-02' } })).toEqual(['nolegs', 'counted'])
  })

  it('applies every filter: any of the values, or none of them', () => {
    expect(through({ filters: [{ dim: 'setup', values: ['silver-bullet', 'unicorn'], not: false }] })).toEqual(['eval1', 'funded'])
    expect(through({ filters: [{ dim: 'setup', values: ['silver-bullet'], not: true }] })).toEqual(['funded', 'nolegs', 'counted', 'skipped'])
    expect(through({ filters: [{ dim: 'mistake', values: ['none'], not: true }] })).toEqual(['funded'])
    expect(through({ filters: [{ dim: 'setup', values: ['silver-bullet', 'unicorn'], not: false }, { dim: 'account', values: ['acct-pa-1'], not: false }] })).toEqual(['funded'])
    // A filter with nothing chosen yet filters nothing.
    expect(through({ filters: [{ dim: 'setup', values: [], not: false }] })).toEqual(through({}))
    // An account filter looks at the lens's accounts only.
    const both = entry('both', { legs: [money(1, 'acct-eval-1'), money(2, 'acct-pa-1')] })
    const filter = [{ dim: 'account' as const, values: ['acct-eval-1'], not: false }]
    expect(filterEntries([both], lens({ filters: filter }), contextFor([both], config))).toHaveLength(1)
    expect(filterEntries([both], lens({ scope: { type: 'kind', kind: 'funded' }, filters: filter }), contextFor([both], config))).toHaveLength(0)
  })
})

describe('the summary line', () => {
  it('adds entries, account results, the tally, R and money', () => {
    const list = [
      trade('w1', 200, null, { legs: [money(30000, 'acct-eval-1'), money(30000, 'acct-eval-2'), money(48000, null, { unnamed: { count: 3, kind: 'evaluation', firm: null } })] }),
      trade('l1', -100, -12000),
      trade('be', 5, 0),
      trade('no-result', null),
      filed(entry('run', { kind: 'run', winners: 3, losers: 1, breakevens: 1, r: 250, legs: [money(140000, 'acct-pa-1')] })),
      filed(entry('run-bare', { kind: 'run', legs: [money(-5000)] }))
    ]
    expect(summarize(list, contextFor(list, config))).toEqual({
      entries: 6, trades: 4 + 5 + 1, missed: 0, said: 0, wordsOnly: 0, accountResults: 5 + 1 + 1 + 1 + 1, wins: 4, losses: 2, breakevens: 2, r: 105, rTrades: 3, net: 108000 - 12000 + 0 + 140000 - 5000, netEntries: 5, partial: false, beforeFees: false, afterFees: true
    })
  })

  it('lists what he did not take and keeps it out of every sum', () => {
    const list = [trade('taken', 200, 10000), trade('missed', 300, 90000, { missed: true, outcome: 'win' })]
    const sum = summarize(list, contextFor(list, config))
    expect(sum).toMatchObject({ entries: 2, missed: 1, wins: 1, losses: 0, r: 200, rTrades: 1, net: 10000, netEntries: 1, accountResults: 1 })
  })

  it('leaves drafts and trashed entries out altogether', () => {
    const list = [trade('draft', 200, 10000, { draft: true }), entry('trashed', { r: 200, legs: [money(100)] }, { deletedAt: 9 })]
    expect(summarize(list, contextFor(list, config))).toMatchObject({ entries: 0, net: 0, r: 0, wins: 0 })
  })

  it('adds money over the scope’s accounts, and says when it is partial or before fees', () => {
    const item = filed(entry('a', { instrument: 'MES', direction: 'long', entryPrice: 610000, exitPrice: 611000, contracts: 2, legs: [leg('l1', 'acct-eval-1'), money(7000, 'acct-pa-1'), leg('l3', 'acct-own', { contracts: null })] }))
    // 10 points × $5 × 2 contracts on each priced leg, the funded leg as typed.
    expect(summarize([item], contextFor([item], config))).toMatchObject({ net: 10000 + 7000 + 10000, accountResults: 3, beforeFees: true, partial: false })
    expect(summarize([item], contextFor([item], config, { type: 'kind', kind: 'funded' }))).toMatchObject({ net: 7000, accountResults: 1, beforeFees: false })
    const half = filed(entry('b', { kind: 'run', legs: [money(5000, 'acct-eval-1'), leg('l2', 'acct-eval-2')] }))
    expect(summarize([half], contextFor([half], config))).toMatchObject({ net: 5000, accountResults: 1, partial: true })
  })

  it('tallies a run by the winners and losers he stated, never from its money', () => {
    expect(tallyOf(filed(entry('a', { kind: 'run', losers: 2 })), PLAIN)).toEqual({ wins: 0, losses: 2, breakevens: 0, counted: true })
    expect(tallyOf(filed(entry('b', { kind: 'run', legs: [money(50000)] })), PLAIN)).toEqual({ wins: 0, losses: 0, breakevens: 0, counted: false })
    expect(tallyOf(trade('c', null), PLAIN).counted).toBe(false)
    expect(tallyOf(trade('d', 20), banded(25))).toMatchObject({ breakevens: 1, counted: true })
  })
})

describe('sorting', () => {
  const a = trade('a', 100, 5000, { day: '2026-11-25', entryMin: at(10), setup: 'unicorn', instrument: 'MES' })
  const b = trade('b', 300, null, { day: '2026-11-25', entryMin: at(9, 35), setup: 'silver-bullet', instrument: 'NQ' })
  const c = trade('c', null, -2000, { day: '2026-11-24', setup: 'unicorn', instrument: 'MES' })
  const d = trade('d', 100, 5000, { day: '2026-11-26', instrument: 'ES' })
  const list = [a, b, c, d]
  const ctx = contextFor(list, config)

  it('orders by time: the day, the time in it, then the order logged', () => {
    expect(ids(sortEntries(list, [{ by: 'when', dir: 'asc' }], ctx))).toEqual(['c', 'b', 'a', 'd'])
    expect(ids(sortEntries(list, [{ by: 'when', dir: 'desc' }], ctx))).toEqual(['d', 'a', 'b', 'c'])
  })

  it('places an entry without a time by the moment he logged it that day', () => {
    // Logged at 09:50 and 09:20 New York on Wednesday 25 November (14:50 and 14:20 UTC).
    const logged950 = entry('logged950', { day: '2026-11-25', loggedAt: Date.UTC(2026, 10, 25, 14, 50) })
    const logged920 = entry('logged920', { day: '2026-11-25', loggedAt: Date.UTC(2026, 10, 25, 14, 20) })
    // Written up days later: nothing places it, so it goes to the end of its day.
    const late = entry('late', { day: '2026-11-25', loggedAt: Date.UTC(2026, 10, 28, 14, 0) })
    const evening = trade('evening', 100, null, { day: '2026-11-25', entryMin: at(19, 5) })
    expect(ids(sortEntries([late, a, logged950, b, logged920, evening], [{ by: 'when', dir: 'asc' }], ctx))).toEqual(['evening', 'logged920', 'b', 'logged950', 'a', 'late'])
    expect(compareWhen(logged920, b, NY)).toBeLessThan(0)
  })

  it('puts entries with nothing to sort by last, whichever way the column points', () => {
    expect(ids(sortEntries(list, [{ by: 'r', dir: 'desc' }], ctx))).toEqual(['b', 'a', 'd', 'c'])
    expect(ids(sortEntries(list, [{ by: 'r', dir: 'asc' }], ctx))).toEqual(['a', 'd', 'b', 'c'])
    expect(ids(sortEntries(list, [{ by: 'net', dir: 'asc' }], ctx))).toEqual(['c', 'a', 'd', 'b'])
    expect(ids(sortEntries(list, [{ by: 'setup', dir: 'asc' }], ctx))).toEqual(['b', 'a', 'c', 'd'])
  })

  it('is stable, and a second key breaks the ties of the first', () => {
    expect(ids(sortEntries([d, a, b, c], [{ by: 'r', dir: 'asc' }], ctx))).toEqual(['d', 'a', 'b', 'c'])
    expect(ids(sortEntries(list, [{ by: 'market', dir: 'asc' }, { by: 'when', dir: 'desc' }], ctx))).toEqual(['d', 'a', 'c', 'b'])
    expect(ids(sortEntries(list, [{ by: 'net', dir: 'desc' }, { by: 'when', dir: 'desc' }], ctx))).toEqual(['d', 'a', 'c', 'b'])
    expect(ids(sortEntries(list, [{ by: 'net', dir: 'desc' }, { by: 'when', dir: 'asc' }], ctx))).toEqual(['a', 'd', 'c', 'b'])
    expect(ids(sortEntries(list, [], ctx))).toEqual(['a', 'b', 'c', 'd'])
    // Sorting never changes the list it was given.
    expect(ids(list)).toEqual(['a', 'b', 'c', 'd'])
  })

  it('sorts by plan, accounts and the time logged', () => {
    const p1 = entry('p1', { rules: rules('followed', 'broken'), legs: [money(1, 'acct-eval-1'), money(1, 'acct-eval-2')], loggedAt: LOGGED + 30 })
    const p2 = entry('p2', { rules: rules('followed', 'followed'), legs: [leg('lx', null, { unnamed: { count: 3, kind: null, firm: null } })], loggedAt: LOGGED + 10 })
    const p3 = entry('p3', { rules: rules(null), loggedAt: LOGGED + 20 })
    const three = [p1, p2, p3]
    const c3 = contextFor(three, config)
    expect(ids(sortEntries(three, [{ by: 'plan', dir: 'desc' }], c3))).toEqual(['p2', 'p1', 'p3'])
    expect(ids(sortEntries(three, [{ by: 'accounts', dir: 'desc' }], c3))).toEqual(['p2', 'p1', 'p3'])
    expect(ids(sortEntries(three, [{ by: 'logged', dir: 'asc' }], c3))).toEqual(['p2', 'p3', 'p1'])
  })

  it('drops drafts and trashed entries', () => {
    expect(ids(sortEntries([trade('x', 1, null, { draft: true }), a], [{ by: 'when', dir: 'asc' }], ctx))).toEqual(['a'])
  })
})

describe('grouping', () => {
  it('keeps days in the order of the rows', () => {
    const list = [trade('a', 100, 1000, { day: '2026-11-25' }), trade('b', 100, 2000, { day: '2026-11-27' }), trade('c', -100, -500, { day: '2026-11-25' })]
    const ctx = contextFor(list, config)
    const down = groupEntries(sortEntries(list, [{ by: 'when', dir: 'desc' }], ctx), 'day', ctx)
    expect(down.groups.map((group) => [group.key, group.label, ids(group.entries)])).toEqual([['2026-11-27', 'Fri Nov 27', ['b']], ['2026-11-25', 'Wed Nov 25', ['c', 'a']]])
    expect(down.groups[1]!.summary).toMatchObject({ entries: 2, wins: 1, losses: 1, net: 500, r: 0 })
    expect([down.multi, down.overlapping]).toEqual([false, false])
    const up = groupEntries(sortEntries(list, [{ by: 'when', dir: 'asc' }], ctx), 'day', ctx)
    expect(up.groups.map((group) => group.key)).toEqual(['2026-11-25', '2026-11-27'])
  })

  it('orders his own lists by how many entries each holds, none last', () => {
    const list = [entry('a', { setup: 'unicorn' }), entry('b'), entry('c'), entry('d'), entry('e', { setup: 'unicorn' }), entry('f', { setup: 'silver-bullet' }), entry('g', { setup: 'judas' })]
    const grouping = groupEntries(list, 'setup', contextFor(list, config))
    // Silver Bullet comes before Judas Swing in his list, so it wins their tie.
    expect(grouping.groups.map((group) => [group.key, group.entries.length])).toEqual([['unicorn', 2], ['silver-bullet', 1], ['judas', 1], ['none', 3]])
  })

  it('keeps a natural order where there is one', () => {
    const list = [entry('a', { day: '2026-11-27' }), entry('b', { day: '2026-11-23' }), entry('c', { day: '2026-11-25' }), entry('d', { day: '2026-11-27' })]
    const ctx = contextFor(list, config)
    expect(groupEntries(list, 'weekday', ctx).groups.map((group) => group.key)).toEqual(['mon', 'wed', 'fri'])
    const timed = [entry('x', { entryMin: at(14) }), entry('y'), entry('z', { entryMin: at(3) }), entry('w', { entryMin: at(17, 30) })]
    expect(groupEntries(timed, 'session', contextFor(timed, config)).groups.map((group) => group.label)).toEqual(['London', 'NY PM', 'No session'])
    expect(groupEntries(timed, 'killzone', contextFor(timed, config)).groups.map((group) => group.key)).toEqual(['kz-london', 'kz-ny-pm', 'outside', 'none'])
    const results = [trade('l', -100), trade('n', null), trade('w', 100), filed(entry('r', { kind: 'run' }))]
    expect(groupEntries(results, 'outcome', contextFor(results, config)).groups.map((group) => group.key)).toEqual(['win', 'loss', 'run', 'none'])
  })

  it('flags a grouping where rows repeat', () => {
    const one = [entry('a', { confluences: [{ id: 'fvg', tf: null }] }), entry('b', { confluences: [{ id: 'ob', tf: null }] })]
    const apart = groupEntries(one, 'confluence', contextFor(one, config))
    expect([apart.multi, apart.overlapping]).toEqual([true, false])
    const two = [...one, entry('c', { confluences: [{ id: 'fvg', tf: null }, { id: 'ob', tf: null }] })]
    const repeat = groupEntries(two, 'confluence', contextFor(two, config))
    expect([repeat.multi, repeat.overlapping]).toEqual([true, true])
    expect(repeat.groups.map((group) => [group.key, ids(group.entries)])).toEqual([['fvg', ['a', 'c']], ['ob', ['b', 'c']]])
  })

  it('gives an account’s group that account’s money alone', () => {
    const both = filed(entry('both', { r: 200, legs: [money(10000, 'acct-eval-1'), money(30000, 'acct-pa-1')] }))
    const pa = filed(entry('pa', { r: -100, legs: [money(-4000, 'acct-pa-1')] }))
    const counted = filed(entry('counted', { legs: [leg('lu', null, { unnamed: { count: 2, kind: null, firm: null }, netCents: 600 })] }))
    const list = [both, pa, counted, filed(entry('bare'))]
    const ctx = contextFor(list, config)
    const grouping = groupEntries(list, 'account', ctx)
    expect(grouping.overlapping).toBe(true)
    expect(grouping.groups.map((group) => [group.key, group.label, group.summary.net, group.summary.accountResults, group.summary.entries])).toEqual([
      ['acct-pa-1', 'PA 1', 26000, 2, 2],
      ['acct-eval-1', 'Eval 1', 10000, 1, 1],
      ['unnamed', 'Not named yet', 600, 2, 1],
      ['none', 'No account', 0, 0, 1]
    ])
    // The win and its R belong to the idea, so they show in both of its groups.
    expect(grouping.groups[1]!.summary).toMatchObject({ wins: 1, r: 200 })
    expect(summarize(grouping.groups[0]!.entries, groupContext(grouping.groups[0]!, ctx)).net).toBe(26000)
    expect(groupContext(grouping.groups[3]!, ctx)).toBe(ctx)
  })

  it('leaves drafts and trashed entries out of every group', () => {
    const list = [entry('a'), entry('draft', { draft: true }), entry('trashed', {}, { deletedAt: 3 })]
    expect(groupEntries(list, 'kind', contextFor(list, config)).groups.map((group) => ids(group.entries))).toEqual([['a']])
  })
})

describe('facets', () => {
  it('counts every value, the most common first in each dimension', () => {
    const list = [
      entry('a', { setup: 'unicorn', confluences: [{ id: 'fvg', tf: null }, { id: 'ob', tf: null }] }),
      entry('b', { setup: 'unicorn', confluences: [{ id: 'fvg', tf: null }] }),
      entry('c', { setup: 'judas' }),
      entry('draft', { draft: true, setup: 'judas' })
    ]
    const facets = facetCounts(list, contextFor(list, config), ['setup', 'confluence'])
    expect(facets).toEqual([
      { dim: 'setup', key: 'unicorn', label: 'Unicorn', count: 2 },
      { dim: 'setup', key: 'judas', label: 'Judas Swing', count: 1 },
      { dim: 'confluence', key: 'fvg', label: 'FVG', count: 2 },
      { dim: 'confluence', key: 'ob', label: 'Order block', count: 1 },
      { dim: 'confluence', key: 'none', label: 'No confluence', count: 1 }
    ])
    const every = facetCounts(list, contextFor(list, config))
    expect(new Set(every.map((facet) => facet.dim)).size).toBe(ALL_DIMENSIONS.length)
  })
})

describe('search', () => {
  const sweep = entry('sweep', { day: '2026-11-19', instrument: 'MES', direction: 'long', setup: 'silver-bullet', rawText: 'Took the long after the Asia low got swept, textbook entry off the gap.', confluences: [{ id: 'fvg', tf: '5m' }] })
  const chase = entry('chase', { day: '2026-11-24', rawText: 'chased it, no plan, café was loud', mistakes: [{ id: 'moved-stop' }] })
  const picture = entry('picture', { day: '2026-11-25', shots: [{ id: 'shot-1', attachmentId: 'att-00000001', role: 'entry', caption: 'the sweep on the 1m', width: null, height: null }] })
  const list = [sweep, chase, picture, entry('draft', { draft: true, rawText: 'swept' }), entry('trashed', { rawText: 'swept' }, { deletedAt: 2 })]
  const ctx = contextFor(list, config)
  const text = (segments: Array<{ text: string }>): string => segments.map((segment) => segment.text).join('')

  it('finds words in the paragraph and marks them', () => {
    const results = searchEntries(list, 'swept gap', ctx)
    expect(results.map((result) => result.id)).toEqual(['sweep'])
    expect(results[0]!.source).toBe('paragraph')
    expect(results[0]!.snippet.filter((segment) => segment.match).map((segment) => segment.text)).toEqual(['swept', 'gap'])
    expect(text(results[0]!.label)).toBe('Thu Nov 19 · MES long · Silver Bullet')
  })

  it('finds setups, days and facts, the headline first', () => {
    expect(searchEntries(list, 'silver', ctx).map((result) => result.id)).toEqual(['sweep'])
    expect(searchEntries(list, 'nov 24', ctx).map((result) => result.id)).toEqual(['chase'])
    expect(searchEntries(list, '2026-11-25', ctx).map((result) => result.id)).toEqual(['picture'])
    const fact = searchEntries(list, 'fvg', ctx)
    expect([fact[0]!.id, fact[0]!.source, text(fact[0]!.snippet)]).toEqual(['sweep', 'facts', '5m FVG'])
    // "sweep" is in one caption only; accents and case do not matter.
    expect(searchEntries(list, 'SWEEP', ctx).map((result) => [result.id, result.source])).toEqual([['picture', 'caption']])
    expect(searchEntries(list, 'cafe', ctx).map((result) => result.id)).toEqual(['chase'])
    expect(searchEntries(list, 'swept unicorn', ctx)).toEqual([])
  })

  it('lists every entry, the most recent first, with no query, and never a draft or a trashed one', () => {
    expect(searchEntries(list, '  ', ctx).map((result) => result.id)).toEqual(['picture', 'chase', 'sweep'])
    expect(searchEntries(list, '', ctx, { limit: 2 })).toHaveLength(2)
    expect(headlineOf(picture, ctx)).toBe('Wed Nov 25')
  })
})

describe('a real time', () => {
  it('is the In time of a trade and the window of a run, when he gave it', () => {
    expect(realStartMin(entry('a', { entryMin: 600 }).data)).toBe(600)
    expect(realStartMin(entry('b', { kind: 'run', entryMin: 600, windowStartMin: 570 }).data)).toBe(570)
    expect(realStartMin(entry('c', { kind: 'run', windowStartMin: 570, origins: { window: { from: 'default' } } }).data)).toBeNull()
  })
})

describe('speed', () => {
  it('filters, sorts, groups and sums 2,000 entries well inside a frame budget', () => {
    const many = generated(2000, config)
    const started = performance.now()
    const ctx = queryContext(config, many, TODAY)
    const shown = filterEntries(many, lens({ filters: [{ dim: 'mistake', values: ['none'], not: true }, { dim: 'kind', values: ['missed'], not: true }] }), ctx)
    const sorted = sortEntries(shown, [{ by: 'when', dir: 'desc' }, { by: 'net', dir: 'desc' }], ctx)
    const grouping = groupEntries(sorted, 'day', ctx)
    const total = summarize(sorted, ctx)
    const bySetup = groupEntries(sorted, 'confluence', ctx)
    const elapsed = performance.now() - started
    expect(shown.length).toBeGreaterThan(200)
    expect(grouping.groups.reduce((count, group) => count + group.entries.length, 0)).toBe(shown.length)
    expect(grouping.groups.reduce((net, group) => net + group.summary.net, 0)).toBe(total.net)
    expect(bySetup.overlapping).toBe(true)
    expect(elapsed).toBeLessThan(within(250))
  })
})
