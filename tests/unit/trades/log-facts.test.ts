/**
 * What a row of the Log says (trades/log/facts.ts), what "+ Filter" offers (filters.ts) and the
 * saved-view changes (views.ts).
 */
import { describe, expect, it } from 'vitest'
import { DEFAULT_ARRANGEMENT, DEFAULT_LENS } from '@shared/trades/defaults'
import { facetCounts, groupContext } from '@shared/trades/query'
import type { Filter, SavedView } from '@shared/trades/types'
import { dimensionName } from '../../../src/renderer/src/trades/format'
import { coverShot, firstWords, rowFacts, rowSaid, tileLine, tradesText } from '../../../src/renderer/src/trades/log/facts'
import { filterChoices, hasFilterValue, pickedFilters, pickFilterValue, UNTYPED_PER_DIMENSION } from '../../../src/renderer/src/trades/log/filters'
import { viewName, withoutView, withRenamedView, withRestoredView, withSavedView } from '../../../src/renderer/src/trades/log/views'
import { contextFor, entry, filed, journal, money, rules, trade } from './fixtures'

describe('row facts', () => {
  const config = journal()

  it('the day rebuild: the star, his name for the trade, the size, In and Out, and the colour of how it went', () => {
    const one = filed(entry('rebuilt', { instrument: 'MES', direction: 'short', contracts: 2, entryPrice: 681_225, exitPrice: 680_400, r: 150, starredAt: 1_700_000_000_000, label: 'the clean sweep', legs: [money(8_250)] }))
    expect(rowFacts(one, contextFor([one], config))).toMatchObject({ starred: true, name: 'the clean sweep', size: '2 MES', priceIn: '6812.25', priceOut: '6804.00', outcome: 'win', tone: 'gain', hasFacts: true })
    const bare = entry('bare', { rawText: 'felt rushed all morning' })
    expect(rowFacts(bare, contextFor([bare], config))).toMatchObject({ starred: false, name: '', size: '', priceIn: '', priceOut: '', outcome: null, tone: null, hasFacts: false })
    // A size without a market, a market without a size, and a run's count of trades.
    expect(rowFacts(entry('s', { contracts: 3 }), contextFor([], config)).size).toBe('3')
    expect(rowFacts(entry('m', { instrument: 'NQ' }), contextFor([], config)).size).toBe('NQ')
    expect(rowFacts(entry('run', { kind: 'run', instrument: 'MNQ', tradeCountMin: 4, tradeCountMax: 5, contracts: 1 }), contextFor([], config)).size).toBe('×4–5 MNQ')
    // A loss, a flat one, a trade he did not take (no colour, no mark), and a run told by its money.
    const loss = filed(entry('loss', { r: -100, legs: [money(-5_000)] }))
    expect(rowFacts(loss, contextFor([loss], config))).toMatchObject({ outcome: 'loss', tone: 'loss' })
    const missed = entry('missed', { r: 200, missed: true })
    expect(rowFacts(missed, contextFor([missed], config))).toMatchObject({ outcome: null, tone: null })
    const run = filed(entry('run2', { kind: 'run', legs: [money(-12_000)] }))
    expect(rowFacts(run, contextFor([run], config))).toMatchObject({ outcome: null, tone: 'loss' })
    // Prices alone make it a trade with facts: its words no longer lie over the row.
    expect(rowFacts(entry('p', { entryPrice: 600_000 }), contextFor([], config)).hasFacts).toBe(true)
  })

  it('a trade: market, direction, setup, confluences with their timeframe, plan, R and money', () => {
    const one = filed(entry('one', {
      instrument: 'MES',
      direction: 'long',
      entryMin: 9 * 60 + 42,
      setup: 'silver-bullet',
      confluences: [{ id: 'fvg', tf: '5m' }, { id: 'sweep', tf: null }],
      states: [{ id: 'calm', phase: 'before' }, { id: 'calm', phase: 'during' }],
      mistakes: [{ id: 'cut-early' }],
      rules: rules('followed', 'followed', 'broken', 'na', null),
      r: 200,
      legs: [money(16_000, 'acct-eval-1'), money(16_000, 'acct-eval-2'), money(8_000, null, { unnamed: { count: 3, kind: 'evaluation', firm: null } })],
      rawText: '  \n sb long after the sweep\nsecond line'
    }))
    const facts = rowFacts(one, contextFor([one], config))
    expect(facts).toMatchObject({
      mark: 'up',
      run: false,
      missed: false,
      date: 'Fri Nov 27',
      time: '9:42',
      instrument: 'MES',
      direction: 'long',
      trades: '',
      plan: '2/3',
      // The rule with no answer is open: said beside the count, so "2/3" never looks like the whole plan.
      planSaid: 'Plan: 2 of 3 followed · 1 open',
      planOpen: 1,
      r: 200,
      accounts: 5,
      accountsSaid: 'Eval 1, Eval 2, 3 not named yet',
      words: 'sb long after the sweep',
      pictureOnly: false,
      hasFacts: true
    })
    expect(facts.net).toMatchObject({ cents: 40_000, known: true, accountResults: 5 })
    expect(facts.setup).toBe(config.setups.find((item) => item.id === 'silver-bullet')!.name)
    expect(facts.confluences.endsWith(' 5m, ' + config.confluences.find((item) => item.id === 'sweep')!.name)).toBe(true)
    // A state felt twice is named once.
    expect(facts.mind).toBe(config.states.find((item) => item.id === 'calm')!.name)
    // Four dots at most (two named, two hollow); the count beside them says five.
    expect(facts.dots.map((dot) => dot.color)).toEqual(['blue', 'blue', null, null])
    expect(tileLine(facts, false)).toBe(`9:42 · MES long · ${facts.setup}`)
    expect(tileLine(facts, true).startsWith('Fri Nov 27 · 9:42')).toBe(true)
    expect(rowSaid(facts, '+$400', 'Win')).toBe(`Fri Nov 27, 9:42, MES long, ${facts.setup}, 5 accounts, Plan: 2 of 3 followed · 1 open, win, +$400`)
  })

  it('200 legs: four dots, the whole count, and every name still said', () => {
    const legs = Array.from({ length: 200 }, (_, index) => money(100, index % 2 === 0 ? 'acct-eval-1' : null))
    const facts = rowFacts(filed(entry('many', { legs })), contextFor([], config))
    expect(facts.dots).toHaveLength(4)
    expect(facts.accounts).toBe(200)
    expect(facts.net).toMatchObject({ cents: 20_000, accountResults: 200 })
  })

  it('a default time does not exist; a time he gave does', () => {
    const dim = entry('dim', { entryMin: 600, origins: { entryMin: { from: 'default' } } })
    expect(rowFacts(dim, contextFor([dim], config)).time).toBe('')
  })

  it('a run reads "×4–5" (or "×3"), has no R, and its mark follows its money', () => {
    expect(tradesText({ kind: 'run', tradeCountMin: 4, tradeCountMax: 5 })).toBe('×4–5')
    expect(tradesText({ kind: 'run', tradeCountMin: 3, tradeCountMax: 3 })).toBe('×3')
    expect(tradesText({ kind: 'run', tradeCountMin: null, tradeCountMax: 6 })).toBe('×6')
    expect(tradesText({ kind: 'run', tradeCountMin: null, tradeCountMax: null })).toBe('')
    expect(tradesText({ kind: 'trade', tradeCountMin: 4, tradeCountMax: 5 })).toBe('')
    const run = filed(entry('run', { kind: 'run', instrument: 'MNQ', tradeCountMin: 4, tradeCountMax: 5, legs: [money(140_000)] }))
    const facts = rowFacts(run, contextFor([run], config))
    expect(facts).toMatchObject({ run: true, trades: '×4–5', r: null, mark: 'up', hasFacts: true })
    expect(tileLine(facts, false)).toBe('MNQ ×4–5')
    expect(rowSaid(facts, '+$1,400', 'Win')).toContain('MNQ 4 to 5 trades')
  })

  it('something not taken has no money and no R, and says so', () => {
    const missed = entry('missed', { missed: true, instrument: 'ES', direction: 'short', r: 300, legs: [money(30_000)] })
    const facts = rowFacts(missed, contextFor([missed], config))
    expect(facts).toMatchObject({ missed: true, r: null })
    expect(facts.net.known).toBe(false)
    expect(rowSaid(facts, null, 'No result yet').endsWith('not taken')).toBe(true)
  })

  it('only words: the first line; only a picture: says so; neither is "facts"', () => {
    const words = entry('words', { rawText: 'slept 4 hours and it showed' })
    expect(rowFacts(words, contextFor([words], config))).toMatchObject({ words: 'slept 4 hours and it showed', hasFacts: false, pictureOnly: false, mark: 'none' })
    const picture = entry('picture', { shots: [{ id: 's1', attachmentId: 'a1', role: 'before', caption: '', width: 10, height: 10 }] })
    expect(rowFacts(picture, contextFor([picture], config))).toMatchObject({ words: '', hasFacts: false, pictureOnly: true })
    expect(rowSaid(rowFacts(picture, contextFor([picture], config)), null, 'No result yet')).toContain('Picture only')
  })

  it('a 20,000 character paragraph leaves 180 characters in the row', () => {
    const long = firstWords('x'.repeat(20_000))
    expect(long.length).toBe(181)
    expect(long.endsWith('…')).toBe(true)
    expect(firstWords('')).toBe('')
    expect(firstWords('   \n\t ')).toBe('')
    expect(firstWords('\n\n  first  \nsecond')).toBe('first')
  })

  it('inside one account’s group the money and the dot are that account’s alone', () => {
    const both = filed(entry('both', { r: 100, legs: [money(10_000, 'acct-eval-1'), money(-2_500, 'acct-pa-1')] }))
    const ctx = contextFor([both], config)
    expect(rowFacts(both, ctx).net.cents).toBe(7_500)
    const inside = rowFacts(both, groupContext({ account: 'acct-pa-1' }, ctx))
    expect(inside.net.cents).toBe(-2_500)
    expect(inside.accounts).toBe(1)
    expect(inside.accountsSaid).toBe('PA 1')
  })

  it('accounts outside the lens are not counted or dotted', () => {
    const both = filed(entry('both', { legs: [money(10_000, 'acct-eval-1'), money(5_000, 'acct-own')] }))
    const facts = rowFacts(both, contextFor([both], config, { type: 'kind', kind: 'personal' }))
    expect(facts.accounts).toBe(1)
    expect(facts.net.cents).toBe(5_000)
  })

  it('the cover is the entry picture when there is one, else the first', () => {
    const shot = (id: string, role: 'before' | 'entry' | 'after') => ({ id, attachmentId: id, role, caption: '', width: null, height: null })
    expect(coverShot({ shots: [shot('a', 'before'), shot('b', 'entry'), shot('c', 'after')] })?.id).toBe('b')
    expect(coverShot({ shots: [shot('a', 'before'), shot('c', 'after')] })?.id).toBe('a')
    expect(coverShot({ shots: [] })).toBeNull()
  })
})

describe('+ Filter', () => {
  const config = journal()
  const entries = [
    trade('a', 100, null, { setup: 'silver-bullet', instrument: 'MES', direction: 'long' }),
    trade('b', -100, null, { setup: 'silver-bullet', instrument: 'MNQ', direction: 'short' }),
    trade('c', 200, null, { setup: 'judas', day: '2026-11-19' })
  ]
  const facets = facetCounts(entries, contextFor(entries, config))
  const silver = config.setups.find((item) => item.id === 'silver-bullet')!.name

  it('untyped: every dimension that has values, the idea first, without the day-by-day ones', () => {
    const sections = filterChoices(facets, '', dimensionName)
    expect(sections[0]).toMatchObject({ dim: 'setup', name: 'Setup' })
    expect(sections[0]!.choices[0]).toMatchObject({ label: silver, count: 2 })
    expect(sections.map((section) => section.dim)).not.toContain('day')
    expect(sections.map((section) => section.dim)).not.toContain('week')
    for (const section of sections) expect(section.choices.length).toBeLessThanOrEqual(UNTYPED_PER_DIMENSION)
  })

  it('typing narrows over "dimension value": any order, any case; days appear once typed', () => {
    expect(filterChoices(facets, 'SILVER', dimensionName).flatMap((section) => section.choices.map((facet) => `${facet.dim}:${facet.key}`))).toContain('setup:silver-bullet')
    const setups = filterChoices(facets, 'setup', dimensionName)
    expect(setups.map((section) => section.dim)).toEqual(['setup'])
    expect(setups[0]!.choices).toHaveLength(2)
    expect(filterChoices(facets, 'bullet setup', dimensionName)[0]!.choices.map((facet) => facet.key)).toEqual(['silver-bullet'])
    expect(filterChoices(facets, 'nov 19', dimensionName).map((section) => section.dim)).toContain('day')
    expect(filterChoices(facets, 'zzzz', dimensionName)).toEqual([])
    expect(filterChoices([], '', dimensionName)).toEqual([])
  })

  it('picking adds to the values of that dimension and sense; picking again takes it out', () => {
    const none: Filter[] = []
    const first = pickFilterValue(none, 'setup', 'silver-bullet', false)
    expect(first).toEqual({ dim: 'setup', values: ['silver-bullet'], not: false })
    const second = pickFilterValue([first], 'setup', 'judas', false)
    expect(second.values).toEqual(['silver-bullet', 'judas'])
    expect(pickFilterValue([second], 'setup', 'silver-bullet', false).values).toEqual(['judas'])
    expect(pickFilterValue([first], 'setup', 'silver-bullet', false).values).toEqual([])
    // "Not" is a filter of its own beside "is".
    expect(pickFilterValue([first], 'setup', 'judas', true)).toEqual({ dim: 'setup', values: ['judas'], not: true })
    expect(hasFilterValue([first], 'setup', 'silver-bullet', false)).toBe(true)
    expect(hasFilterValue([first], 'setup', 'silver-bullet', true)).toBe(false)
  })

  it('the row of chips keeps its order: a picked filter stays in place, a new one goes last, an emptied one leaves', () => {
    const setup: Filter = { dim: 'setup', values: ['silver-bullet'], not: false }
    const result: Filter = { dim: 'outcome', values: ['loss'], not: true }
    const both = [setup, result]
    expect(pickedFilters(both, 'setup', 'judas', false)).toEqual([{ dim: 'setup', values: ['silver-bullet', 'judas'], not: false }, result])
    expect(pickedFilters(both, 'kind', 'missed', true)).toEqual([setup, result, { dim: 'kind', values: ['missed'], not: true }])
    expect(pickedFilters(both, 'setup', 'silver-bullet', false)).toEqual([result])
    // The same dimension in the other sense is a filter of its own.
    expect(pickedFilters(both, 'outcome', 'loss', false)).toEqual([setup, result, { dim: 'outcome', values: ['loss'], not: false }])
  })

  it('values with nothing to say ("No setup") are offered after the others', () => {
    const none = trade('none', 100)
    const some = [...entries, none, trade('none-2', 100), trade('none-3', 100)]
    const section = filterChoices(facetCounts(some, contextFor(some, config)), '', dimensionName).find((each) => each.dim === 'setup')!
    expect(section.choices.map((facet) => facet.key)).toEqual(['silver-bullet', 'judas', 'none'])
  })
})

describe('saved views', () => {
  const base = journal()
  const lens = { ...DEFAULT_LENS, filters: [{ dim: 'setup' as const, values: ['judas'], not: false }] }
  const config = { ...base, ui: { ...base.ui, lens, arrangement: { ...DEFAULT_ARRANGEMENT, group: 'session' as const }, activeViewId: null } }

  it('"Save this view" keeps the lens and arrangement showing and makes it the view showing', () => {
    const saved = withSavedView(config, '  London   longs ', 'view-1')
    const view = saved.views[saved.views.length - 1]!
    expect(view).toEqual({ id: 'view-1', name: 'London longs', lens, arrangement: config.ui.arrangement, builtIn: false })
    expect(saved.ui.activeViewId).toBe('view-1')
    expect(saved.views.length).toBe(config.views.length + 1)
    // No name: nothing happens.
    expect(withSavedView(config, '   ', 'view-2')).toBe(config)
  })

  it('saving under the name of one of his own views brings that view up to date', () => {
    const saved = withSavedView(config, 'Mine', 'view-1')
    const changed = { ...saved, ui: { ...saved.ui, lens: DEFAULT_LENS, activeViewId: null } }
    const again = withSavedView(changed, 'mine', 'view-2')
    expect(again.views.filter((view) => !view.builtIn)).toEqual([{ id: 'view-1', name: 'mine', lens: DEFAULT_LENS, arrangement: config.ui.arrangement, builtIn: false }])
    expect(again.ui.activeViewId).toBe('view-1')
    // A built-in view's name is not taken over: his own view is added beside it.
    const builtIn = config.views.find((view) => view.builtIn)!
    expect(withSavedView(config, builtIn.name, 'view-3').views.filter((view) => view.name === builtIn.name)).toHaveLength(2)
  })

  it('rename and remove touch only his own views; Undo puts a removed one back in its place', () => {
    const saved = withSavedView(withSavedView(config, 'First', 'view-1'), 'Second', 'view-2')
    expect(withRenamedView(saved, 'view-1', ' Better ').views.find((view) => view.id === 'view-1')!.name).toBe('Better')
    expect(withRenamedView(saved, 'view-1', '')).toBe(saved)
    expect(withRenamedView(saved, 'view-1', 'First')).toBe(saved)
    const builtIn = saved.views.find((view) => view.builtIn)!
    expect(withRenamedView(saved, builtIn.id, 'Mine now')).toBe(saved)
    expect(withoutView(saved, builtIn.id)).toBe(saved)

    const at = saved.views.findIndex((view) => view.id === 'view-1')
    const removed = withoutView(saved, 'view-1')
    expect(removed.views.map((view) => view.id)).not.toContain('view-1')
    // "Second" is still the view showing; removing the one showing leaves the screen as it is, unnamed.
    expect(removed.ui.activeViewId).toBe('view-2')
    expect(withoutView(saved, 'view-2').ui.activeViewId).toBeNull()
    const view: SavedView = saved.views[at]!
    expect(withRestoredView(removed, view, at).views.map((each) => each.id)).toEqual(saved.views.map((each) => each.id))
    expect(withRestoredView(saved, view, at)).toBe(saved)
  })

  it('a name is one line of at most 80 characters', () => {
    expect(viewName(' a\n b\t c ')).toBe('a b c')
    expect(viewName('x'.repeat(200))).toHaveLength(80)
  })
})
