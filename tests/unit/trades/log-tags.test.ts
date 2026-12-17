/**
 * His tags over the list (trades/log/tags.ts): which confluences and setups are offered and in
 * what order, what each one's trades made, what picking does to the lens, and that several picked
 * keep the trades that have ALL of them. And the one line that says what a list holds (facts.ts).
 */
import { describe, expect, it } from 'vitest'
import { DEFAULT_LENS } from '@shared/trades/defaults'
import { filterEntries, summarize } from '@shared/trades/query'
import type { Filter, Lens } from '@shared/trades/types'
import { holds, holdsSaid } from '../../../src/renderer/src/trades/log/facts'
import { isPicked, isTagFilter, leadingTags, lensWithoutTags, tagsOf, tagsShown, toggledTag } from '../../../src/renderer/src/trades/log/tags'
import { contextFor, entry, filed, journal, trade } from './fixtures'

const fvg = { id: 'fvg', tf: null }
const sweep = { id: 'sweep', tf: null }
const mss = { id: 'mss', tf: null }

const a = trade('a', 200, 20_000, { confluences: [fvg, sweep], setup: 'silver-bullet' })
const b = trade('b', -100, -10_000, { confluences: [fvg] })
const c = trade('c', 100, 10_000, { confluences: [fvg, sweep, mss], setup: 'silver-bullet' })
const d = trade('d', -100, -5_000, { confluences: [mss], setup: 'judas' })
const e = trade('e', 300, 30_000)
const all = [a, b, c, d, e]
const config = journal()
const ctx = contextFor(all, config)
const lens = (filters: Filter[]): Lens => ({ ...DEFAULT_LENS, filters })
const keys = (list: ReturnType<typeof tagsOf>): string[] => list.map((tag) => `${tag.dim}:${tag.key}`)

describe('his tags', () => {
  it('are the confluences and setups on at least one trade, most used first, each with what its trades made', () => {
    const tags = tagsOf(all, lens([]), ctx)
    expect(keys(tags)).toEqual(['confluence:fvg', 'confluence:sweep', 'confluence:mss', 'setup:silver-bullet', 'setup:judas'])
    const byKey = Object.fromEntries(tags.map((tag) => [tag.key, tag]))
    // A tag's figures are query.ts's own, over the trades that carry it.
    expect(byKey.fvg!.summary).toEqual(summarize([a, b, c], ctx))
    expect(byKey['silver-bullet']!.summary).toEqual(summarize([a, c], ctx))
    expect(holdsSaid(byKey.fvg!.summary, 'money')).toBe('3 trades · 2 W 1 L · +$200')
    expect(tags.every((tag) => !tag.picked && !tag.none)).toBe(true)
    // "No setup" and "no confluence" are not tags.
    expect(tags.some((tag) => tag.key === 'none')).toBe(false)
  })

  it('picking one adds a filter of its own; picking it again takes it off', () => {
    const one = toggledTag([], 'confluence', 'fvg')
    expect(one).toEqual([{ dim: 'confluence', values: ['fvg'], not: false }])
    const two = toggledTag(one, 'confluence', 'sweep')
    expect(two).toEqual([{ dim: 'confluence', values: ['fvg'], not: false }, { dim: 'confluence', values: ['sweep'], not: false }])
    expect(isPicked(two, 'confluence', 'sweep')).toBe(true)
    expect(toggledTag(two, 'confluence', 'fvg')).toEqual([{ dim: 'confluence', values: ['sweep'], not: false }])
  })

  it('several picked keep the trades that have ALL of them', () => {
    const both = lens(toggledTag(toggledTag([], 'confluence', 'fvg'), 'confluence', 'sweep'))
    expect(filterEntries(all, both, ctx).map((each) => each.id)).toEqual(['a', 'c'])
    const three = lens(toggledTag(both.filters, 'setup', 'silver-bullet'))
    expect(filterEntries(all, three, ctx).map((each) => each.id)).toEqual(['a', 'c'])
    const withMss = lens(toggledTag(both.filters, 'confluence', 'mss'))
    expect(filterEntries(all, withMss, ctx).map((each) => each.id)).toEqual(['c'])
    expect(holdsSaid(summarize(filterEntries(all, both, ctx), ctx), 'money')).toBe('2 trades · 2 W 0 L · +$300')
  })

  it('a picked tag stays in its place with the same figures; one that never stands with it is dimmed', () => {
    const picked = lens(toggledTag([], 'confluence', 'sweep'))
    const tags = tagsOf(all, picked, ctx)
    // The order and the figures are those of the list with no tag picked: nothing jumps on a click.
    expect(keys(tags)).toEqual(keys(tagsOf(all, lens([]), ctx)))
    const byKey = Object.fromEntries(tags.map((tag) => [tag.key, tag]))
    expect(byKey.sweep).toMatchObject({ picked: true, none: false })
    expect(byKey.fvg!.summary).toEqual(summarize([a, b, c], ctx))
    // Judas is on no trade that has the sweep.
    expect(byKey.judas).toMatchObject({ picked: false, none: true })
    expect(byKey.mss).toMatchObject({ picked: false, none: false })
  })

  it('other filters narrow what the tags are counted over; only a single kept value is a tag', () => {
    const losses: Filter = { dim: 'outcome', values: ['loss'], not: false }
    const tags = tagsOf(all, lens([losses]), ctx)
    expect(keys(tags)).toEqual(['confluence:fvg', 'confluence:mss', 'setup:judas'])
    expect(isTagFilter({ dim: 'confluence', values: ['fvg'], not: false })).toBe(true)
    expect(isTagFilter({ dim: 'confluence', values: ['fvg', 'sweep'], not: false })).toBe(false)
    expect(isTagFilter({ dim: 'confluence', values: ['fvg'], not: true })).toBe(false)
    expect(isTagFilter({ dim: 'setup', values: ['none'], not: false })).toBe(false)
    expect(isTagFilter(losses)).toBe(false)
    const mixed = lens([losses, { dim: 'setup', values: ['judas'], not: false }, { dim: 'confluence', values: ['fvg', 'sweep'], not: false }])
    expect(lensWithoutTags(mixed).filters).toEqual([losses, { dim: 'confluence', values: ['fvg', 'sweep'], not: false }])
  })

  it('a day record and a trade in Trash carry no tag', () => {
    const record = entry('day-1', { kind: 'day', confluences: [mss] })
    const gone = entry('gone', { confluences: [{ id: 'order-block', tf: null }] }, { deletedAt: 5 })
    expect(keys(tagsOf([...all, record, gone], lens([]), ctx))).toEqual(keys(tagsOf(all, lens([]), ctx)))
  })

  it('a narrow row starts with fewer; "More" holds the rest, and a picked one always shows', () => {
    expect([tagsShown(410), tagsShown(700), tagsShown(1400)]).toEqual([4, 7, 10])
    const tags = tagsOf(all, lens(toggledTag([], 'setup', 'judas')), ctx)
    expect(keys(leadingTags(tags, 2))).toEqual(['confluence:fvg', 'confluence:sweep', 'setup:judas'])
    expect(leadingTags(tags, 10)).toHaveLength(5)
  })
})

describe('what a list holds', () => {
  it('says how many trades, how they went and what they made, each part only when there is something to say', () => {
    const sum = summarize(all, ctx)
    expect(holds(sum, 'money')).toEqual({ text: '5 trades · 3 W 2 L', cents: 45_000, r: null })
    expect(holdsSaid(sum, 'money')).toBe('5 trades · 3 W 2 L · +$450')
    // With dollars hidden the figure is R.
    expect(holds(sum, 'r')).toEqual({ text: '5 trades · 3 W 2 L', cents: null, r: '+4R' })
    expect(holdsSaid(sum, 'r')).toBe('5 trades · 3 W 2 L · +4R')
    const words = summarize([filed(entry('w', { rawText: 'just words' }))], ctx)
    expect(holds(words, 'money')).toEqual({ text: '1 trade', cents: null, r: null })
    expect(holdsSaid(summarize([], ctx), 'money')).toBe('0 trades')
  })
})
