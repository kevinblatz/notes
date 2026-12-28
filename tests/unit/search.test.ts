/** Find reads what he types the way he types it: no apostrophes, trading words written either way, days, one letter wrong. */
import { describe, expect, it } from 'vitest'
import { extractCaptions, extractPlainText, WRITTEN_AT } from '@shared/content'
import { highlight, pictureMatch, placeOf, searchNotes, termsOf } from '@shared/search'
import type { Note, RichNode } from '@shared/types'
import { within } from './pace'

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

describe('found under a picture', () => {
  const p = (text: string, at?: number): RichNode => ({ type: 'paragraph', ...(at === undefined ? {} : { attrs: { [WRITTEN_AT]: at } }), ...(text ? { content: [{ type: 'text', text }] } : {}) })
  const chart = (id: number, caption = '', at?: number): RichNode => ({ type: 'noteImage', attrs: { attachmentId: `chart-${id}`.padEnd(10, '0'), caption, naturalWidth: 1600, naturalHeight: 860, ...(at === undefined ? {} : { [WRITTEN_AT]: at }) } })
  const withCharts = (over: Partial<Note>, ...content: RichNode[]): Note => ({ ...note([], over), content: { type: 'doc', content }, plainText: extractPlainText({ type: 'doc', content }), captions: extractCaptions({ type: 'doc', content }) })
  /** The chart of the row and what the row says, the words found in [ ]. */
  const row = (one: Note, query: string): string | null => {
    const match = pictureMatch(one, termsOf(query, NOW))
    return match && `${match.attachmentId.replace(/0+$/, '')} ${match.source}: ${match.snippet.map((part) => (part.match ? `[${part.text}]` : part.text)).join('')}`
  }
  const day = withCharts(
    { title: 'Thursday' },
    p('plan: wait for the retest'),
    chart(1), p('swept the low, waiting on the retest'), p('long off the gap'),
    chart(2), p('stop under the wick'),
    chart(3), chart(4, 'the bigger one'), p('same idea on both'),
    p(''), p('water, phone away'),
    chart(5), p('')
  )

  it('the row says the words of that chart alone, and which chart', () => {
    expect(row(day, 'gap')).toBe('chart-1 body: swept the low, waiting on the retest long off the [gap]')
    expect(row(day, 'wick')).toBe('chart-2 body: stop under the [wick]')
    // As it was, the piece ran on into the words of the next chart.
    expect(searchNotes([day], 'wick', { now: NOW })[0]!.snippet.map((part) => part.text).join('')).toContain('stop under the wick same idea on both')
    expect(pictureMatch(day, termsOf('wick', NOW))).toMatchObject({ width: 1600, height: 860 })
  })

  it('of two charts that share the words, the one right above them; in a caption, the chart that has it', () => {
    expect(row(day, 'same idea')).toBe('chart-4 body: [same] [idea] on both')
    expect(row(day, 'bigger')).toBe('chart-4 caption: the [bigger] one')
  })

  it('words that stand with no chart have none beside them', () => {
    expect(row(day, 'plan')).toBeNull()
    expect(row(day, 'phone')).toBeNull()
    // Only the title has it.
    expect(row(day, 'thursday')).toBeNull()
    expect(pictureMatch(day, [])).toBeNull()
  })

  it('the place is the one Enter goes to: where most of it stands', () => {
    expect(row(day, 'waiting retest')).toBe('chart-1 body: swept the low, [waiting] on the [retest] long off the gap')
  })

  it('a day: the first chart of it with its words, none when it says nothing', () => {
    const written = withCharts({ title: 'the week' }, p('old', OLD), chart(1, '', NOW), p('took the first one', NOW + 60_000))
    expect(row(written, 'today')).toBe('chart-1 body: took the first one')
    expect(row(withCharts({ title: 'the week' }, p('old', OLD), chart(1, 'the open', NOW), p('')), 'today')).toBe('chart-1 caption: the open')
    expect(row(withCharts({ title: 'the week' }, p('old', OLD), chart(1, '', NOW), p('')), 'today')).toBeNull()
  })

  it('a note called by those words does not say them twice, and still shows the chart', () => {
    expect(row(withCharts({}, chart(1), p('swept the low')), 'swept')).toBe('chart-1 body: ')
    expect(row(withCharts({}, chart(1), p('swept the low'), p('and held')), 'held')).toBe('chart-1 body: swept the low and [held]')
  })

  it('a long text is cut around the words found', () => {
    const long = withCharts({ title: 'Thursday' }, chart(1), ...Array.from({ length: 40 }, (_, i) => p(`made-up line ${i}`)), p('then it held'), chart(2), p('next'))
    const said = row(long, 'held')!
    expect(said).toMatch(/^chart-1 body: ….*then it \[held\]$/)
    expect(said.length).toBeLessThan(180)
  })

  it('a screen of rows of very long notes is worked out within a keystroke', () => {
    const long = Array.from({ length: 12 }, (_, n) => withCharts({ title: `day ${n}` }, ...Array.from({ length: 100 }, (_v, c) => [chart(c), ...Array.from({ length: 20 }, (_w, l) => p(`made-up line ${c}.${l} about the retest`)), p('')]).flat(), p('the very last held')))
    // The quickest of several goes: what it costs, whatever else the computer is doing.
    const goes = Array.from({ length: 5 }, () => ['h', 'he', 'held', 'held last']).flat().map((query) => {
      const started = performance.now()
      for (const one of long) pictureMatch(one, termsOf(query, NOW))
      return performance.now() - started
    })
    expect(Math.min(...goes)).toBeLessThan(within(40))
  })
})

it('a big board answers within a keystroke', () => {
  const words = 'swept the low then displaced through the fair value gap and held the order block into lunch no trade after that patience paid '.repeat(12)
  const many = Array.from({ length: 1500 }, (_, i) => note([`${i} ${words}`]))
  searchNotes(many, 'warm', { now: NOW })
  const started = performance.now()
  for (const query of ['didnt', 'fair value gap', 'dec 21', '4hr fvg']) searchNotes(many, query, { now: NOW, limit: 60 })
  expect((performance.now() - started) / 4).toBeLessThan(within(120))
})
