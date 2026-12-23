import { describe, expect, it } from 'vitest'
import { LOOK_ALIKE_CONFLUENCES, LOOK_ALIKE_SCORE, LOOK_ALIKE_SHARED_WEIGHT, featuresOf, findLookAlikes, isLookAlike, lookAlikeLine, moneyText, rText, similarity, type LookAlike } from '@shared/trades/similar'
import type { Entry, EntryData, JournalConfig } from '@shared/trades/types'
import { leg } from './harness'
import { entry, filed, journal, money, rules } from './fixtures'

const config = journal()
const named = { ...config, profile: { ...config.profile, name: 'Sam' } }
const EARLIER = '2026-11-19'
const before = (id: string, patch: Partial<EntryData> = {}): Entry => filed(entry(id, { day: EARLIER, ...patch }))
const now = (patch: Partial<EntryData> = {}): Entry => filed(entry('now', patch))
const compare = (a: Partial<EntryData>, b: Partial<EntryData>): ReturnType<typeof similarity> => similarity(now(a), before('then', b), config)
const looksLike = (a: Partial<EntryData>, b: Partial<EntryData>): boolean => findLookAlikes(now(a), [before('then', b)], config).length === 1
const mistakes = (...ids: string[]): Array<{ id: string }> => ids.map((id) => ({ id }))

describe('features', () => {
  it('weighs the facts of an entry, each counted once', () => {
    const features = featuresOf(
      now({
        setup: 'silver-bullet',
        confluences: [{ id: 'fvg', tf: '5m' }, { id: 'fvg', tf: '15m' }, { id: 'sweep', tf: null }],
        entryMin: 9 * 60 + 42,
        mistakes: mistakes('chased'),
        instrument: 'MES',
        direction: 'long',
        timeframes: [{ id: '5m' }, { id: '1h' }],
        states: [{ id: 'calm', phase: 'before' }, { id: 'calm', phase: 'after' }]
      }),
      config
    )
    expect(features.map((feature) => [feature.kind, feature.id, feature.weight])).toEqual([
      ['setup', 'silver-bullet', 3],
      ['confluence', 'fvg', 2],
      ['confluence', 'sweep', 2],
      ['session', 'ny-am', 2],
      ['mistake', 'chased', 2],
      ['market', 'sp', 1],
      ['direction', 'long', 1],
      ['timeframe', '5m', 1],
      ['timeframe', '1h', 1],
      ['state', 'calm', 1]
    ])
    expect(features[1]!.tfs).toEqual(['5m', '15m'])
    expect(featuresOf(now(), config)).toEqual([])
  })

  it('takes the session said in words, else from a time he gave; ES and MES are one market', () => {
    expect(featuresOf(now({ session: 'london', entryMin: 600 }), config).map((feature) => feature.id)).toEqual(['london'])
    expect(featuresOf(now({ entryMin: 600, origins: { entryMin: { from: 'default' } } }), config)).toEqual([])
    expect(compare({ instrument: 'ES' }, { instrument: 'MES' }).shared).toEqual([{ kind: 'market', id: 'sp', weight: 1, tf: null }])
    expect(compare({ instrument: 'ES' }, { instrument: 'NQ' }).sharedWeight).toBe(0)
  })
})

describe('similarity', () => {
  it('is the shared weight over the weight of everything either has', () => {
    const result = compare(
      { setup: 'unicorn', confluences: [{ id: 'fvg', tf: null }], direction: 'long', mistakes: mistakes('chased') },
      { setup: 'unicorn', confluences: [{ id: 'fvg', tf: null }, { id: 'ob', tf: null }], direction: 'short', states: [{ id: 'calm', phase: null }] }
    )
    // Shared: setup 3 + FVG 2. Only one side: chased 2, long 1, order block 2, short 1, calm 1.
    expect([result.sharedWeight, result.totalWeight, result.score]).toEqual([5, 12, 5 / 12])
    expect(result.shared.map((item) => item.id)).toEqual(['unicorn', 'fvg'])
  })

  it('counts a confluence 3 when both have it on the same timeframe, 2 otherwise', () => {
    expect(compare({ confluences: [{ id: 'fvg', tf: '5m' }] }, { confluences: [{ id: 'fvg', tf: '5m' }] })).toMatchObject({ sharedWeight: 3, totalWeight: 3, shared: [{ id: 'fvg', weight: 3, tf: '5m' }] })
    expect(compare({ confluences: [{ id: 'fvg', tf: '5m' }] }, { confluences: [{ id: 'fvg', tf: '15m' }] })).toMatchObject({ sharedWeight: 2, totalWeight: 2, shared: [{ id: 'fvg', weight: 2, tf: null }] })
    expect(compare({ confluences: [{ id: 'fvg', tf: '5m' }] }, { confluences: [{ id: 'fvg', tf: null }] })).toMatchObject({ sharedWeight: 2 })
    expect(compare({ confluences: [{ id: 'fvg', tf: '1m' }, { id: 'fvg', tf: '15m' }] }, { confluences: [{ id: 'fvg', tf: '15m' }] })).toMatchObject({ sharedWeight: 3, shared: [{ tf: '15m' }] })
  })

  it('ignores the phase of a state, and is the same both ways round', () => {
    const a = { setup: 'unicorn', states: [{ id: 'fomo', phase: 'before' as const }], mistakes: mistakes('chased') }
    const b = { setup: 'unicorn', states: [{ id: 'fomo', phase: 'after' as const }], direction: 'long' as const }
    expect(compare(a, b)).toMatchObject({ sharedWeight: 4, totalWeight: 7 })
    expect(compare(b, a).score).toBe(compare(a, b).score)
  })

  it('is zero between entries with nothing on them', () => {
    expect(compare({}, {})).toEqual({ score: 0, sharedWeight: 0, totalWeight: 0, shared: [] })
  })
})

describe('look-alikes', () => {
  const base = { setup: 'silver-bullet', confluences: [{ id: 'fvg', tf: null }], instrument: 'MES' as const }

  it('needs a score of 0.60: at it, and just under', () => {
    expect([LOOK_ALIKE_SCORE, LOOK_ALIKE_SHARED_WEIGHT, LOOK_ALIKE_CONFLUENCES]).toEqual([0.6, 6, 2])
    // Shared 6 of 10 is exactly 0.60.
    const at = { ...base, mistakes: mistakes('chased', 'moved-stop') }
    expect(compare(base, at)).toMatchObject({ sharedWeight: 6, totalWeight: 10, score: 0.6 })
    expect(looksLike(base, at)).toBe(true)
    // One more thing on the other side: 6 of 11.
    const under = { ...at, direction: 'long' as const }
    expect(compare(base, under)).toMatchObject({ sharedWeight: 6, totalWeight: 11 })
    expect(looksLike(base, under)).toBe(false)
  })

  it('needs a shared weight of 6: at it, and just under', () => {
    const five = { setup: 'silver-bullet', session: 'ny-am' }
    expect(compare(five, five)).toMatchObject({ sharedWeight: 5, score: 1 })
    expect(looksLike(five, five)).toBe(false)
    const six = { ...five, direction: 'long' as const }
    expect(compare(six, six)).toMatchObject({ sharedWeight: 6, score: 1 })
    expect(looksLike(six, six)).toBe(true)
  })

  it('needs the same setup, or two confluences', () => {
    // Weight 6 and a perfect score, but neither the setup nor a confluence.
    const loose = { session: 'ny-am', mistakes: mistakes('chased', 'moved-stop') }
    expect(compare(loose, loose)).toMatchObject({ sharedWeight: 6, score: 1 })
    expect(looksLike(loose, loose)).toBe(false)
    const one = { session: 'ny-am', mistakes: mistakes('chased'), confluences: [{ id: 'fvg', tf: null }] }
    expect(compare(one, one)).toMatchObject({ sharedWeight: 6, score: 1 })
    expect(looksLike(one, one)).toBe(false)
    const two = { session: 'ny-am', confluences: [{ id: 'fvg', tf: null }, { id: 'sweep', tf: null }] }
    expect(compare(two, two)).toMatchObject({ sharedWeight: 6, score: 1 })
    expect(looksLike(two, two)).toBe(true)
    // A different setup on each side is not "the same setup".
    expect(looksLike({ ...one, setup: 'unicorn' }, { ...one, setup: 'judas' })).toBe(false)
  })

  it('lets the same timeframe carry a pair over the line', () => {
    const on5m = { setup: 'unicorn', confluences: [{ id: 'fvg', tf: '5m' as const }] }
    expect(looksLike(on5m, on5m)).toBe(true)
    expect(looksLike(on5m, { setup: 'unicorn', confluences: [{ id: 'fvg', tf: '15m' as const }] })).toBe(false)
    expect(isLookAlike(compare(on5m, on5m))).toBe(true)
  })

  it('only looks at earlier trading days, and never at a draft, a trashed entry or itself', () => {
    const same = { setup: 'unicorn', confluences: [{ id: 'fvg', tf: '5m' as const }], direction: 'long' as const }
    const item = filed(entry('now', { day: '2026-11-25', ...same }))
    const pool = [
      filed(entry('earlier', { day: '2026-11-24', ...same })),
      filed(entry('same-day', { day: '2026-11-25', ...same })),
      filed(entry('later', { day: '2026-11-26', ...same })),
      filed(entry('draft', { day: '2026-11-20', draft: true, ...same })),
      filed(entry('trashed', { day: '2026-11-20', ...same }, { deletedAt: 7 })),
      filed(entry('seen', { day: '2026-11-20', missed: true, ...same })),
      item
    ]
    // Something he watched and did not take is studied like the rest.
    expect(findLookAlikes(item, pool, config).map((match) => match.entry.id)).toEqual(['earlier', 'seen'])
  })

  it('puts the best score first, and the more recent on a tie', () => {
    const same = { setup: 'unicorn', confluences: [{ id: 'fvg', tf: '5m' as const }], direction: 'long' as const }
    const pool = [
      before('old-exact', { ...same, day: '2026-11-10' }),
      before('close', { ...same, mistakes: mistakes('chased'), day: '2026-11-24' }),
      before('new-exact', { ...same, day: '2026-11-18' }),
      before('morning', { ...same, day: '2026-11-18', entryMin: 9 * 60 + 35, session: null }),
      before('unlike', { setup: 'judas', day: '2026-11-25' })
    ]
    const found = findLookAlikes(now(same), pool, config)
    // 'morning' also has a session (2 more on its side only): 7 of 9.
    expect(found.map((match) => [match.entry.id, match.sharedWeight, match.totalWeight])).toEqual([['new-exact', 7, 7], ['old-exact', 7, 7], ['close', 7, 9], ['morning', 7, 9]])
  })
})

describe('the line', () => {
  const shared = { session: 'ny-am', confluences: [{ id: 'fvg', tf: '5m' as const }, { id: 'sweep', tf: null }] }
  const current = now(shared)
  const match = (patch: Partial<EntryData>, source: Entry = current): LookAlike => {
    const other = before('then', { ...shared, ...patch })
    return { ...similarity(source, other, config), entry: other }
  }
  const answered = rules('followed', 'followed', 'followed', 'followed', 'followed', 'broken', 'na', null)
  /** The plan is said only when he tracks his rules (Profile.trackRules). */
  const tracking = (base: JournalConfig): JournalConfig => ({ ...base, profile: { ...base.profile, trackRules: true } })

  it('names what is shared and how that one went', () => {
    expect(lookAlikeLine(current, match({ legs: [money(48000)], rules: answered }), tracking(named), 'money')).toBe('Sam, this looks like your trade from Thu Nov 19: NY AM, 5m FVG after a sweep. That one: +$480, plan followed 5 of 6.')
  })

  it('starts "This looks like" without a name', () => {
    expect(lookAlikeLine(current, match({ legs: [money(48000)], rules: answered }), tracking(config), 'money')).toBe('This looks like your trade from Thu Nov 19: NY AM, 5m FVG after a sweep. That one: +$480, plan followed 5 of 6.')
    expect(lookAlikeLine(current, match({ legs: [money(48000)] }), { ...config, profile: { ...config.profile, name: '  ' } }, 'money')).toMatch(/^This looks like/)
  })

  it('gives the result in R in R mode, never in dollars', () => {
    const both = match({ r: 230, legs: [money(48000)], rules: answered })
    expect(lookAlikeLine(current, both, tracking(named), 'r')).toBe('Sam, this looks like your trade from Thu Nov 19: NY AM, 5m FVG after a sweep. That one: +2.3R, plan followed 5 of 6.')
    expect(lookAlikeLine(current, both, tracking(named), 'money')).toContain('That one: +$480,')
    // Money only: R mode says which way it went, in a word.
    expect(lookAlikeLine(current, match({ legs: [money(-12050)] }), named, 'r')).toMatch(/That one: a loss\.$/)
    expect(lookAlikeLine(current, match({ legs: [money(-12050)] }), named, 'money')).toMatch(/That one: −\u2060\$120\.50\.$/)
    // R only: money mode falls back to it.
    expect(lookAlikeLine(current, match({ r: -100 }), named, 'money')).toMatch(/That one: −1R\.$/)
  })

  it('never says the plan when he does not track his rules', () => {
    expect(lookAlikeLine(current, match({ legs: [money(48000)], rules: answered }), named, 'money')).toBe('Sam, this looks like your trade from Thu Nov 19: NY AM, 5m FVG after a sweep. That one: +$480.')
    expect(lookAlikeLine(current, match({ outcome: 'win', rules: rules('broken') }), { ...named, profile: { ...named.profile, trackRules: false } }, 'money')).toMatch(/That one: a win\.$/)
  })

  it('says "no result logged" with no result, and the plan only when a rule was answered', () => {
    expect(lookAlikeLine(current, match({}), named, 'money')).toBe('Sam, this looks like your trade from Thu Nov 19: NY AM, 5m FVG after a sweep. That one: no result logged.')
    expect(lookAlikeLine(current, match({}), named, 'r')).toMatch(/That one: no result logged\.$/)
    expect(lookAlikeLine(current, match({ rules: rules(null, 'na') }), named, 'money')).toMatch(/That one: no result logged\.$/)
    expect(lookAlikeLine(current, match({ rules: rules('followed', 'followed') }), tracking(named), 'money')).toMatch(/That one: no result logged, plan followed 2 of 2\.$/)
    expect(lookAlikeLine(current, match({ outcome: 'win', rules: rules('broken') }), tracking(named), 'money')).toMatch(/That one: a win, plan followed 0 of 1\.$/)
  })

  it('works the money out from the prices when none was typed, over every account', () => {
    const priced = match({ instrument: 'MES', direction: 'long', entryPrice: 610000, stopPrice: 609000, exitPrice: 611600, contracts: 2, legs: [leg('l1', 'acct-eval-1'), leg('l2', 'acct-eval-2'), leg('l3', 'acct-pa-1')] })
    // 16 points × $5 × 2 contracts × 3 accounts, with no fees known: said "before fees", as everywhere else.
    expect(lookAlikeLine(current, priced, named, 'money')).toMatch(/That one: \+\$480 before fees\.$/)
    expect(lookAlikeLine(current, priced, named, 'r')).toMatch(/That one: \+1\.6R\.$/)
    const feesKnown = match({ ...priced.entry.data, legs: priced.entry.data.legs.map((one) => ({ ...one, feesCents: 0 })) })
    expect(lookAlikeLine(current, feesKnown, named, 'money')).toMatch(/That one: \+\$480\.$/)
  })

  it('says when not every account of that one has a result yet', () => {
    const someIn = match({ legs: [money(48000, 'acct-eval-1'), leg('l-open', 'acct-eval-2')] })
    expect(lookAlikeLine(current, someIn, named, 'money')).toMatch(/That one: \+\$480 so far\.$/)
  })

  it('names the setup, and the timeframe only when both had the confluence on it', () => {
    const source = now({ setup: 'silver-bullet', confluences: [{ id: 'fvg', tf: '5m' }, { id: 'ob', tf: null }], direction: 'long' })
    const line = lookAlikeLine(source, match({ session: null, setup: 'silver-bullet', confluences: [{ id: 'fvg', tf: '15m' }, { id: 'ob', tf: null }], direction: 'long' }, source), config, 'money')
    expect(line).toBe('This looks like your trade from Thu Nov 19: Silver Bullet, FVG, Order block. That one: no result logged.')
  })

  it('words a run and something he did not take differently, and adds the year when it differs', () => {
    expect(lookAlikeLine(current, match({ kind: 'run', legs: [money(140000)] }), named, 'money')).toBe('Sam, this looks like your run from Thu Nov 19: NY AM, 5m FVG after a sweep. That one: +$1,400.')
    // No result of his to report: the line stops at what is shared.
    expect(lookAlikeLine(current, match({ missed: true, outcome: 'win', rules: answered }), named, 'money')).toBe('Sam, this looks like one you didn’t take on Thu Nov 19: NY AM, 5m FVG after a sweep.')
    expect(lookAlikeLine(current, match({ day: '2025-11-19' }), named, 'money')).toContain('your trade from Wed Nov 19, 2025:')
  })

  it('still reads as a sentence when only light things, or nothing, are shared', () => {
    const light = now({ instrument: 'NQ', direction: 'short', mistakes: [{ id: 'chased' }] })
    const other = before('then', { instrument: 'MNQ', direction: 'short', mistakes: [{ id: 'chased' }] })
    expect(lookAlikeLine(light, { ...similarity(light, other, config), entry: other }, config, 'money')).toBe('This looks like your trade from Thu Nov 19: Chased, Nasdaq, short. That one: no result logged.')
    const bare = before('bare')
    expect(lookAlikeLine(light, { ...similarity(light, bare, config), entry: bare }, config, 'money')).toBe('This looks like your trade from Thu Nov 19. That one: no result logged.')
    const sweepOnly = now({ confluences: [{ id: 'sweep', tf: null }] })
    const swept = before('swept', { confluences: [{ id: 'sweep', tf: null }] })
    expect(lookAlikeLine(sweepOnly, { ...similarity(sweepOnly, swept, config), entry: swept }, config, 'money')).toMatch(/Thu Nov 19: a sweep first\. That one/)
  })

  it('never says how this one will go', () => {
    const line = lookAlikeLine(current, match({ r: -100, legs: [money(-48000)], rules: answered }), named, 'money')
    expect(line).not.toMatch(/will|should|expect|likely|careful|warning|again|!/i)
  })
})

describe('money and R as text', () => {
  it('always carries a sign, with the true minus', () => {
    expect([48000, -48000, 0, 140000, 12050, -5, 123456789].map(moneyText)).toEqual(['+$480', '−\u2060$480', '$0', '+$1,400', '+$120.50', '−\u2060$0.05', '+$1,234,567.89'])
    expect([230, -100, 0, 225, 5, -1050].map(rText)).toEqual(['+2.3R', '−1R', '0R', '+2.3R', '+0.1R', '−10.5R'])
  })
})
