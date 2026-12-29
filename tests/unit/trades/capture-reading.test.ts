import { describe, expect, it } from 'vitest'
import { defaultJournalConfig } from '@shared/trades/defaults'
import { hasTradeFacts, newEntryData, ruleFromWords, setByHand, takeBack } from '@shared/trades/reader/apply'
import type { Entry, EntryData, JournalConfig } from '@shared/trades/types'
import {
  dropOffer,
  filledLabel,
  LOGGED_TIME_KEY,
  offersOf,
  planReading,
  quoteOf,
  receiptLine,
  setKindByHand,
  takeOffer,
  withoutLastAccounts,
  wordPieces
} from '../../../src/renderer/src/trades/box/reading'
import { SAMPLE_NOTE } from './corpus'
import { speller } from './harness'

/** Friday 27 November 2026, 10:30 in New York. */
const NOW = Date.UTC(2026, 10, 27, 15, 30)
const config = defaultJournalConfig()

function counter(prefix = 'made'): { newId: () => string } {
  let next = 0
  return { newId: () => `${prefix}-${++next}` }
}

/** An entry as it is the moment after Enter: his words saved, nothing read yet. */
function saved(rawText: string, patch: Partial<EntryData> = {}, cfg: JournalConfig = config, id = 'entry-1'): Entry {
  return { id, revision: 1, createdAt: NOW, updatedAt: NOW, deletedAt: null, data: { ...newEntryData(NOW, cfg, null, counter('new')), draft: false, rawText, ...patch } }
}
const read = (entry: Entry, entries: Entry[] = [], cfg: JournalConfig = config) => planReading(entry, cfg, entries, speller, counter())
const after = (entry: Entry, data: EntryData): Entry => ({ ...entry, data })

const SINGLE = 'took a long on mes at 6104 got in at 942 after ssl got swept, 5 min fvg + mss, stop 96 tp 20. 2 cons on all 3 evals. hit tp +2r. felt calm didnt move my stop, think it was a silver bullet idk'

describe('reading the sample day note', () => {
  const entry = saved(SAMPLE_NOTE)
  const plan = read(entry)

  it('fills what is plainly said, as a run, and counts it', () => {
    expect(plan.filled.map((suggestion) => suggestion.key)).toEqual([
      'kind:run',
      'date:2026-11-24',
      'timeframe:5m',
      'setup:continuation',
      'confluence:fvg',
      'window:09:35-10:20',
      'contracts:5/trade',
      'accounts:count:3:evaluation',
      'tradeCount:6-7',
      'pnl:127500/total'
    ])
    expect(filledLabel(plan.filled.length)).toBe('Filled 10 from your words')
    expect(plan.data).toMatchObject({ kind: 'run', day: '2026-11-24', setup: 'continuation', windowStartMin: 575, windowEndMin: 620, tradeCountMin: 6, tradeCountMax: 7, contracts: 5 })
    expect(plan.data.legs).toMatchObject([{ unnamed: { count: 3, kind: 'evaluation' }, netCents: 127500 }])
    // Nothing invented: no price, no direction, no time in, no outcome.
    expect(plan.data).toMatchObject({ entryPrice: null, stopPrice: null, targetPrice: null, exitPrice: null, direction: null, entryMin: null, outcome: null, instrument: null })
  })

  it('keeps his words exactly and builds the write-up from them', () => {
    expect(plan.data.rawText).toBe(SAMPLE_NOTE)
    expect(plan.data.writeUp).not.toBeNull()
    expect(plan.data.writeUp!.sections.length).toBeGreaterThan(0)
  })

  it('offers what it is not sure about, and never a logged time for a run', () => {
    expect(plan.offers.map((offer) => [offer.kind, offer.text])).toEqual([
      ['reading', 'MES or MNQ?'],
      ['rule', 'Add to your rules: “no trading the first 15 min”?']
    ])
    expect(plan.offers[0]!.choices).toEqual([
      { key: 'instrument:MES', label: 'MES' },
      { key: 'instrument:MNQ', label: 'MNQ' }
    ])
  })

  it('saves the words first and fills in a second step, so undoing the fill leaves his words', () => {
    expect(plan.saved).toMatchObject({ rawText: SAMPLE_NOTE, kind: 'trade', setup: null, legs: [], reader: { applied: [], dismissed: [] } })
    expect(plan.saved.writeUp).toEqual(plan.data.writeUp)
    expect(plan.fills).toBe(true)
    expect(plan.saveRecipe(entry.data)).toBe(plan.saved)
    expect(plan.fillRecipe(plan.saved)).toBe(plan.data)
    // The entry moved on meanwhile (a picture arrived): it is read as it is then.
    const withPicture: EntryData = { ...entry.data, shots: [{ id: 's1', attachmentId: 'a1', role: 'entry', caption: '', width: 10, height: 10 }] }
    expect(plan.saveRecipe(withPicture)).toMatchObject({ kind: 'trade', shots: [{ id: 's1' }] })
    expect(plan.fillRecipe(plan.saveRecipe(withPicture))).toMatchObject({ kind: 'run', shots: [{ id: 's1' }] })
  })

  it('choosing between two readings fills that one; the row is then worked out from the entry alone', () => {
    const offer = plan.offers[0]!
    expect(takeOffer(plan.data, offer, null, config, counter())).toBe(plan.data)
    const taken = takeOffer(plan.data, offer, 'instrument:MNQ', config, counter())
    expect(taken.instrument).toBe('MNQ')
    expect(taken.origins.instrument).toEqual({ from: 'words', key: 'instrument:MNQ' })
    expect(offersOf(after(entry, taken), config, [], speller).map((item) => item.kind)).toEqual(['rule'])
  })

  it('a dropped offer is not asked again', () => {
    const dropped = dropOffer(plan.data, plan.offers[0]!)
    expect(dropped.instrument).toBeNull()
    expect(offersOf(after(entry, dropped), config, [], speller).map((item) => item.text)).toEqual(['Add to your rules: “no trading the first 15 min”?'])
    // Reading again with more words does not bring it back.
    const again = read(after(entry, { ...dropped, rawText: `${SAMPLE_NOTE} felt calm` }))
    expect(again.offers.some((item) => item.key.startsWith('instrument:'))).toBe(false)
    expect(again.filled.map((suggestion) => suggestion.key)).toEqual(['mindset:calm'])
  })

  it('a rule offer goes onto the entry once the rule is on his list', () => {
    const offer = plan.offers[1]!
    const withRule = ruleFromWords(config, offer.suggestion, counter('rule'))
    expect(withRule.rules.at(-1)).toMatchObject({ text: 'No trading the first 15 min', active: true })
    const taken = takeOffer(plan.data, offer, null, withRule, counter())
    expect(taken.rules.at(-1)).toMatchObject({ text: 'No trading the first 15 min', answer: null })
  })
})

describe('reading one trade', () => {
  const entry = saved(SINGLE)
  const plan = read(entry)

  it('stores prices in hundredths, the market, the direction and R', () => {
    expect(plan.data).toMatchObject({ kind: 'trade', instrument: 'MES', direction: 'long', entryPrice: 610400, stopPrice: 609600, targetPrice: 612000, entryMin: 582, r: 200, outcome: 'win', contracts: 2, setup: null })
    expect(plan.filled).toHaveLength(18)
    // "after ssl got swept": the sweep, and the level it was of.
    expect(plan.data.confluences.map(({ id }) => id)).toEqual(expect.arrayContaining(['sweep', 'ssl']))
    // "think it was a silver bullet idk": a setup he is not sure of is asked, never filled.
    expect(plan.offers.map((offer) => [offer.kind, offer.text])).toEqual([['reading', 'Silver Bullet?']])
  })

  it('offers the moment of logging only when no time was read, and taking it is by hand', () => {
    const bare = saved('long es from the fvg, stopped out')
    const offers = read(bare).offers
    expect(offers.map((offer) => [offer.kind, offer.text])).toEqual([['logged-time', 'Around 10:30, when you logged it?']])
    const data = read(bare).data
    const taken = takeOffer(data, offers[0]!, null, config)
    expect(taken.entryMin).toBe(630)
    expect(taken.origins.entryMin).toBeUndefined()
    expect(offersOf(after(bare, taken), config, [], speller)).toEqual([])
    const dropped = dropOffer(data, offers[0]!)
    expect(dropped.entryMin).toBeNull()
    expect(dropped.reader.dismissed).toContain(LOGGED_TIME_KEY)
    expect(offersOf(after(bare, dropped), config, [], speller)).toEqual([])
  })

  it('offers no time for words with no trade in them, even with last time\'s market and accounts on the entry', () => {
    const mindset = saved('honestly idk whats wrong with me today, felt anxous all morning. tired, didnt sleep good')
    const defaulted = { ...mindset, data: { ...mindset.data, instrument: 'MES' as const, origins: { ...mindset.data.origins, instrument: { from: 'default' as const } } } }
    expect(hasTradeFacts(defaulted.data)).toBe(false)
    expect(read(defaulted).offers.filter((offer) => offer.kind === 'logged-time')).toEqual([])
    expect(offersOf(defaulted, config, [], speller).filter((offer) => offer.kind === 'logged-time')).toEqual([])
    // Words that hold a trade offer it already before the fill lands (the row does not grow after).
    const trade = saved('long es from the fvg, stopped out')
    expect(offersOf(trade, config, [], speller).map((offer) => offer.kind)).toContain('logged-time')
    // The same market said in his words is a trade.
    expect(hasTradeFacts({ ...defaulted.data, origins: { ...defaulted.data.origins, instrument: { from: 'words', key: 'instrument:MES' } } })).toBe(true)
  })

  it('reading again keeps what he took back and what he set by hand', () => {
    let data = takeBack(plan.data, 'setup:silver-bullet', config)
    data = setByHand(data, 'stopPrice', 609500, config)
    expect(data.setup).toBeNull()
    const again = read(after(entry, { ...data, rawText: `${SINGLE} out at 6120` }))
    expect(again.data.setup).toBeNull()
    expect(again.data.stopPrice).toBe(609500)
    expect(again.data.origins.stopPrice).toBeUndefined()
    // An Out at the target's price is offered, not filled; taking it fills it from his words.
    expect(again.filled).toEqual([])
    expect(again.offers.map((offer) => offer.text)).toEqual(['Out 6120.00?'])
    expect(receiptLine(again.filled.length, again.withdrawn.length, true)).toBe('Read again. Nothing new to fill in.')
    const taken = takeOffer(again.data, again.offers[0]!, null, config)
    expect(taken.exitPrice).toBe(612000)
    expect(taken.origins.exitPrice).toEqual({ from: 'words', key: again.offers[0]!.key })
    expect(receiptLine(1, 0, true)).toBe('Filled 1 more from your words')
  })

  it('a value whose words are gone is withdrawn', () => {
    const again = read(after(entry, { ...plan.data, rawText: SINGLE.replace('felt calm ', '') }))
    expect(again.withdrawn).toEqual(['mindset:calm'])
    expect(again.data.states).toEqual([])
    // The words step already takes it out and keeps the rest, where its words are now.
    expect(again.saved.states).toEqual([])
    expect(again.saved.entryPrice).toBe(610400)
    expect(again.saved.reader.applied).toHaveLength(17)
    expect(again.fills).toBe(false)
    expect(receiptLine(0, 1, true)).toBe('Read again. Took back 1 no longer in your words.')
  })

  it('reading the same words again changes nothing', () => {
    const again = read(after(entry, plan.data))
    expect(again.fills).toBe(false)
    expect(again.filled).toEqual([])
    expect(again.saved).toEqual(plan.data)
  })

  it('goes by the entries logged before it for the last instrument, never by later ones', () => {
    const earlier = saved('x', { instrument: 'MNQ', loggedAt: NOW - 1000 }, config, 'earlier')
    const later = saved('x', { instrument: 'ES', loggedAt: NOW + 1000 }, config, 'later')
    const bare = saved('long from the fvg, 2 micros')
    expect(read(bare, [earlier, later, bare]).offers[0]!.text).toBe('MNQ or MES?')
    expect(read(bare, [later, bare]).offers[0]!.text).toBe('MES or MNQ?')
  })
})

describe('words alone', () => {
  it('says so when nothing can be filled, and waits for the word list with the write-up', () => {
    const entry = saved('not much today')
    const plan = read(entry)
    expect(plan.filled).toEqual([])
    expect(receiptLine(0, 0, false)).toBe('Saved your words. Nothing to fill in from them yet.')
    expect(planReading(entry, config, [], null, counter()).data.writeUp).toBeNull()
    expect(plan.data.writeUp).not.toBeNull()
  })

  it('a paragraph that may be a run asks first', () => {
    const plan = read(saved('long es, think i took 2 trades maybe'))
    const run = plan.offers.find((offer) => offer.kind === 'run')
    if (run) {
      expect(plan.offers[0]).toBe(run)
      expect(run.text).toMatch(/^Looks like .+ trades\. Log as a run\?$/)
    } else expect(plan.data.kind).toBe('run')
  })
})

describe('the switches of the quiet line', () => {
  it('Several is set by hand; One trade also turns the run reading down for good', () => {
    const entry = saved('took 2 longs both stopped')
    const run = setKindByHand(entry.data, 'run', config)
    expect(run.kind).toBe('run')
    expect(run.origins.kind).toBeUndefined()

    const plan = read(entry)
    expect(plan.data.kind).toBe('run')
    const one = setKindByHand(plan.data, 'trade', config)
    expect(one.kind).toBe('trade')
    expect(one.reader.dismissed).toContain('kind:run')
    expect(read(after(entry, one)).data.kind).toBe('trade')

    // Chosen before anything was read: the reading leaves it alone.
    const chosen = setKindByHand(entry.data, 'trade', config)
    expect(read(after(entry, chosen)).data.kind).toBe('trade')
  })

  it('last time’s accounts can be left off this entry, and stay off', () => {
    const cfg: JournalConfig = { ...config, accounts: [{ id: 'a1', name: 'Eval 1', firm: '', kind: 'evaluation', sizeCents: null, color: 'blue', archived: false }] }
    const last = saved('x', { legs: [{ id: 'l1', accountId: 'a1', unnamed: null, contracts: null, instrument: null, status: 'taken', netCents: 5000, netFrom: 'typed', feesCents: null }], contracts: 2 }, cfg, 'last')
    const fresh: EntryData = { ...newEntryData(NOW, cfg, last, counter('new')), draft: false, rawText: 'long es from the fvg' }
    expect(fresh.legs).toHaveLength(1)
    expect(fresh.contracts).toBe(2)
    const off = withoutLastAccounts(fresh, cfg)
    expect(off.legs).toEqual([])
    expect(off.contracts).toBeNull()
    const plan = planReading({ id: 'now', data: off }, cfg, [last], speller, counter())
    expect(plan.data.legs).toEqual([])
    expect(plan.data.contracts).toBeNull()
    expect(withoutLastAccounts(off, cfg)).toBe(off)
  })
})

describe('the words behind the values', () => {
  it('cuts the paragraph at every edge and shares overlapping words', () => {
    const text = 'long es after the 5 min fvg'
    const pieces = wordPieces(text, { 'direction:long': [{ from: 0, to: 4 }], 'timeframe:5m': [{ from: 18, to: 23 }], 'confluence:fvg': [{ from: 18, to: 27 }] })
    expect(pieces.map((piece) => [text.slice(piece.from, piece.to), piece.keys])).toEqual([
      ['long', ['direction:long']],
      ['5 min', ['timeframe:5m', 'confluence:fvg']],
      [' fvg', ['confluence:fvg']]
    ])
  })

  it('leaves out spans that no longer fit the text, and touching spans do not overlap', () => {
    expect(wordPieces('short', { a: [{ from: 2, to: 99 }], b: [{ from: 3, to: 3 }], c: [{ from: -1, to: 2 }] })).toEqual([])
    expect(wordPieces('abcdef', { a: [{ from: 0, to: 3 }], b: [{ from: 3, to: 6 }] })).toEqual([
      { from: 0, to: 3, keys: ['a'] },
      { from: 3, to: 6, keys: ['b'] }
    ])
  })

  it('every span of the sample day note lies on its words', () => {
    const plan = read(saved(SAMPLE_NOTE))
    const pieces = wordPieces(SAMPLE_NOTE, plan.data.reader.spans)
    expect(pieces.length).toBeGreaterThan(5)
    for (let index = 1; index < pieces.length; index++) expect(pieces[index]!.from).toBeGreaterThanOrEqual(pieces[index - 1]!.to)
    expect(quoteOf(SAMPLE_NOTE, plan.data.reader.spans['pnl:127500/total'])).toBe('up 1275 pnl')
    expect(quoteOf(SAMPLE_NOTE, plan.data.reader.spans['confluence:fvg'])).toBe('5 min fvg … 5 min fvg')
    expect(quoteOf(SAMPLE_NOTE, undefined)).toBe('')
  })
})
