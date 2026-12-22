/** Find reads what he types the way he types it: no apostrophes, trading words written either way, days, one letter wrong. */
import { describe, expect, it } from 'vitest'
import { WRITTEN_AT } from '@shared/content'
import { highlight, placeOf, searchNotes, termsOf } from '@shared/search'
import type { Note, RichNode } from '@shared/types'

/** Thursday 17 December 2026, 9:41 AM in Chicago. */
const NOW = Date.UTC(2026, 11, 17, 15, 41)
const DAY = 86_400_000
/** A note from long before, so that no day named here is its own. */
const OLD = Date.UTC(2025, 5, 3, 15, 0)

let n = 0
const note = (lines: string[], over: Partial<Note> & { times?: Array<number | undefined> } = {}): Note => {
  const { times, ...rest } = over
  const content: RichNode[] = lines.map((text, index) => ({ type: 'paragraph', ...(times?.[index] ? { attrs: { [WRITTEN_AT]: times[index] } } : {}), content: text ? [{ type: 'text', text }] : [] }))
  return {
    id: `note-${String(++n).padStart(8, '0')}`,
    kind: 'note',
    title: null,
    content: { type: 'doc', content },
    plainText: lines.join('\n'),
    captions: '',
    tags: [],
    collapsed: false,
    createdAt: OLD,
    updatedAt: OLD + n,
    deletedAt: null,
    revision: 1,
    extra: {},
    ...rest
  }
}
const found = (notes: Note[], query: string): string[] => searchNotes(notes, query, { now: NOW }).map((result) => result.label.map((part) => part.text).join(''))
const marked = (text: string, query: string): string[] => highlight(text, termsOf(query, NOW)).filter((part) => part.match).map((part) => part.text)

describe('his own words', () => {
  const notes = [note(["didn't wait for the retest"]), note(['cant focus after the first loss']), note(['the FVG held']), note(['clean order-block at 7410']), note(['4H displacement up']), note(['long from the London low']), note(['stop loss under the wick'])]

  it('are found without their apostrophe, and with it when the note has none', () => {
    expect(found(notes, 'didnt')).toEqual(["didn't wait for the retest"])
    expect(found([note(['didn’t wait'])], 'didnt wait')).toEqual(['didn’t wait'])
    expect(found(notes, "can't focus")).toEqual(['cant focus after the first loss'])
    expect(marked("I didn't, didnt", 'didnt')).toEqual(["didn't", 'didnt'])
  })

  it('a short word with an apostrophe is only that whole word', () => {
    expect(marked("I'm in, swim", 'im')).toEqual(["I'm", 'im'])
    expect(found([note(["he's early"])], 'es')).toEqual([])
  })

  it('a trading term is found by its code and by its words, joined any way', () => {
    expect(found(notes, 'fair value gap')).toEqual(['the FVG held'])
    expect(found([note(['price left a fair value gap'])], 'fvg')).toEqual(['price left a fair value gap'])
    expect(found([note(['two fair-value gaps'])], 'fvgs')).toEqual(['two fair-value gaps'])
    expect(found(notes, 'orderblock')).toEqual(['clean order-block at 7410'])
    expect(found([note(['short off the OB'])], 'order block')).toEqual(['short off the OB'])
    expect(found([note(['swept buyside liquidity'])], 'bsl')).toEqual(['swept buyside liquidity'])
    expect(marked('FVG inside a fair value gap', 'fvg')).toEqual(['FVG', 'fair value gap'])
  })

  it('a timeframe is found however it is written', () => {
    for (const query of ['4hr', '4h', '4 hour', 'h4']) expect(found(notes, query)).toEqual(['4H displacement up'])
    expect(found([note(['the 14h candle']), note(['on the 5 min'])], '5m')).toEqual(['on the 5 min'])
  })

  it('one word or two', () => {
    expect(found(notes, 'stoploss')).toEqual(['stop loss under the wick'])
    expect(found([note(['killzone chop'])], 'kill zone')).toEqual(['killzone chop'])
    expect(found([note(['to get her out'])], 'together')).toEqual([])
  })

  it('the words of a term still may stand apart, and every word has to be there', () => {
    expect(found([note(['fair price, no gap, value area'])], 'fair value gap')).toEqual(['fair price, no gap, value area'])
    expect(found(notes, 'fvg loss')).toEqual([])
  })

  it('one letter wrong only when nothing has the word', () => {
    expect(found(notes, 'londn')).toEqual(['long from the London low'])
    expect(found(notes, 'dispalcement')).toEqual(['4H displacement up'])
    // Still being typed.
    expect(found(notes, 'displacmen')).toEqual(['4H displacement up'])
    expect(marked('the London low', 'londn')).toEqual([])
    expect(searchNotes(notes, 'londn', { now: NOW })[0]!.label.filter((part) => part.match).map((part) => part.text)).toEqual(['London'])
    // A word some note has is what he meant, whatever is near it.
    expect(found([...notes, note(['the last one'])], 'last')).toEqual(['the last one'])
    expect(found(notes, 'zebra')).toEqual([])
  })
})

describe('days', () => {
  const today = note(['no trades yet'], { createdAt: NOW })
  const monday = note(['three losses'], { createdAt: NOW - 3 * DAY })
  const long = note(['rules', 'wait for the sweep', 'added on tuesday morning'], { times: [undefined, undefined, NOW - 2 * DAY] })
  const dated = note(['trades of the day'], { title: '12/21 trades' })
  const notes = [today, monday, long, dated]

  it('a day is every note started or written on it, and every note that says it', () => {
    expect(found(notes, 'today')).toEqual(['no trades yet'])
    expect(found(notes, 'monday')).toEqual(['three losses'])
    expect(found(notes, 'yesterday')).toEqual([])
    expect(found(notes, 'tuesday')).toEqual(['rules'])
    expect(found(notes, '12/14')).toEqual(['three losses'])
    expect(found(notes, 'dec 14')).toEqual(['three losses'])
    expect(found(notes, 'dec 21')).toEqual(['12/21 trades'])
    expect(found(notes, '12/21')).toEqual(['12/21 trades'])
    expect(found(notes, 'monday losses')).toEqual(['three losses'])
    expect(found(notes, 'today losses')).toEqual([])
  })

  it('goes by the Chicago day', () => {
    const late = note(['asia open'], { createdAt: Date.UTC(2026, 11, 18, 4, 30) })
    expect(found([late], 'today')).toEqual(['asia open'])
  })
})

describe('where the match stands', () => {
  it('is the block that holds the most of it, a caption, or the first line of the day', () => {
    const lines = note(['the plan', 'fvg held, long', 'stopped at the FVG low'])
    expect(placeOf(lines, termsOf('fvg low', NOW))).toEqual({ blockIndex: 2, textOffset: 15, length: 7 })
    expect(placeOf(lines, termsOf('fair value gap', NOW))).toEqual({ blockIndex: 1, textOffset: 0, length: 3 })
    const day = note(['old', 'new'], { times: [OLD, NOW] })
    expect(placeOf(day, termsOf('today', NOW))).toEqual({ blockIndex: 1, textOffset: 0, length: 0 })
    const chart = note(['x'])
    chart.content.content!.push({ type: 'noteImage', attrs: { attachmentId: 'a'.repeat(12), caption: 'London sweep' } })
    expect(placeOf(chart, termsOf('sweep', NOW))).toEqual({ blockIndex: 1, textOffset: 0, length: 0 })
    expect(placeOf(lines, termsOf('elsewhere', NOW))).toBeNull()
    // A letter wrong: where the word it stands for is.
    const [slip] = searchNotes([note(['calm', 'the London low'])], 'londn', { now: NOW })
    expect(placeOf(note(['calm', 'the London low']), slip!.terms)).toEqual({ blockIndex: 1, textOffset: 4, length: 6 })
  })
})

it('a big board answers within a keystroke', () => {
  const words = 'swept the low then displaced through the fair value gap and held the order block into lunch no trade after that patience paid '.repeat(12)
  const many = Array.from({ length: 1500 }, (_, i) => note([`${i} ${words}`]))
  searchNotes(many, 'warm', { now: NOW })
  const started = performance.now()
  for (const query of ['didnt', 'fair value gap', 'dec 21', '4hr fvg']) searchNotes(many, query, { now: NOW, limit: 60 })
  expect((performance.now() - started) / 4).toBeLessThan(120)
})
