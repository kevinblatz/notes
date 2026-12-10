import { describe, expect, it } from 'vitest'
import { defaultJournalConfig } from '@shared/trades/defaults'
import { marksOf, type TextMark } from '@shared/trades/dayreader'
import { readEntry } from '@shared/trades/reader/read'
import { CORPUS as TRADES } from './corpus'
import { CORPUS } from './dayreader-corpus'
import { journalContext, speller } from './harness'

const config = defaultJournalConfig()
const shown = (text: string, marks: TextMark[]): string[] => marks.map((mark) => `${mark.kind}${mark.id ? `:${mark.id}` : ''} «${text.slice(mark.start, mark.end)}»`)

describe('marksOf', () => {
  it('marks his list items where the one-trade reader finds them, and the clause that says why', () => {
    const text = 'price displaced hard through the 5m fvg so i went long 6 at 6940.25 at 10:12. felt anxious and chased the entry bc i had fomo, classic silver bullet'
    expect(shown(text, marksOf(text, config, speller))).toEqual([
      'why «price»',
      'confluence:displacement «displaced»',
      'why «hard through the»',
      'confluence:fvg «5m fvg»',
      'state:anxious «anxious»',
      'mistake:chased «chased»',
      'why «bc i had»',
      'state:fomo «fomo»',
      'setup:silver-bullet «silver bullet»'
    ])
  })

  it('reads the words of a reason: because, bc, since, after seeing, reacting out of, anticipated, thought, i knew, wanted, out of anger', () => {
    const why = (text: string): string[] => marksOf(text, config).filter((mark) => mark.kind === 'why').map((mark) => text.slice(mark.start, mark.end))
    expect(why('went short bc price kept rejecting the level 6 contracts out of angr at myself selling at 6933.00')).toEqual(['bc price kept rejecting the level', 'out of angr at myself'])
    expect(why('went long after seeing a reaction at 7109. thought it would run, i knew we were chasing')).toEqual(['after seeing a reaction', 'thought it would run', 'i knew we were'])
    expect(why('took it cause i was bored, wanted a quick one since we were ranging')).toEqual(['cause i was', 'wanted a quick one', 'since we were ranging'])
    expect(why('reacting out of the same level i sold in, anticipated a bounce but nothing')).toEqual(['reacting out of the same level', 'anticipated a bounce'])
    expect(why('sold 8 at 7101.25 and bought at 7103.50. rushed')).toEqual([])
    expect(why('been flat since then')).toEqual([])
  })

  it('never overlaps, stays inside the text, and marks nothing in nothing', () => {
    expect(marksOf('', config)).toEqual([])
    expect(marksOf(' \n ', config)).toEqual([])
    expect(marksOf('6921 6924.25 10:41', config)).toEqual([])
    for (const day of CORPUS) {
      for (const use of [null, speller]) {
        const marks = marksOf(day.text, config, use)
        marks.forEach((mark, index) => {
          expect(mark.start).toBeGreaterThanOrEqual(0)
          expect(mark.end).toBeLessThanOrEqual(day.text.length)
          expect(mark.end).toBeGreaterThan(mark.start)
          expect(/^\S.*\S$|^\S$/s.test(day.text.slice(mark.start, mark.end))).toBe(true)
          if (index > 0) expect(mark.start).toBeGreaterThanOrEqual(marks[index - 1]!.end)
          expect(mark.kind === 'why' ? mark.id === null : typeof mark.id === 'string').toBe(true)
        })
      }
    }
  })

  it('a reason is one clause: a list item inside keeps its own mark, the reason is marked around it in whole words', () => {
    const text = 'shorted again 6 contracts out of angr and frustraton, got out from i impluse and adrenaline rsh at 7118.50'
    expect(shown(text, marksOf(text, config, speller))).toEqual([
      'why «out of»',
      'state:angry «angr»',
      'why «and»',
      'state:frustrated «frustraton»',
      'why «from i»',
      'state:impulsive «impluse»',
      'why «and»',
      'state:impulsive «adrenaline rsh»'
    ])
    // A lone letter between an item and the cut is no piece.
    const cut = 'long again reacting out of that 5m fvg i bought from earlier'
    expect(shown(cut, marksOf(cut, config, speller))).toEqual(['why «reacting out of that»', 'confluence:fvg «5m fvg»'])
  })

  it('the end of a reason is not left hanging on a small word', () => {
    const why = (text: string): string[] => marksOf(text, config, speller).filter((mark) => mark.kind === 'why').map((mark) => text.slice(mark.start, mark.end))
    expect(why('went long after seeing a reaction at 7109')).toEqual(['after seeing a reaction'])
    expect(why('got in bc it held the level and i entered at 7101')).toEqual(['bc it held the level'])
    expect(why('thought we would go to the 7120.50 area')).toEqual(['thought we would go'])
  })

  it('a number that belongs to the words stays in the reason; a price or a time of the trade ends it', () => {
    const why = (text: string): string[] => marksOf(text, config, speller).filter((mark) => mark.kind === 'why').map((mark) => text.slice(mark.start, mark.end))
    expect(why('should have stayed in bc it went 40 ticks without me')).toEqual(['bc it went 40 ticks without me'])
    expect(why('i want a 5 min close above the level before i add')).toEqual(['want a 5 min close above the level before i add'])
    expect(why('stayed out bc the 9:30 open was messy')).toEqual(['bc the 9:30 open was messy'])
    expect(why('took it bc price held 7101.25')).toEqual(['bc price held'])
    expect(why('went again bc i was flat at 10:15')).toEqual(['bc i was flat'])
    const text = 'i knew we were going for 10am highs'
    expect(shown(text, marksOf(text, config, speller))).toEqual(['why «i knew we were going for»', 'confluence:session-hl «10am highs»'])
    const chart = 'long bc we bounced off a 45s fvg.then i knew we had it'
    expect(shown(chart, marksOf(chart, config, speller))).toEqual(['why «bc we bounced off a»', 'confluence:fvg «45s fvg»', 'why «i knew we had»'])
  })

  it('a mark starts and ends on a word, and a piece of a reason is never shorter than three characters', () => {
    const texts = [...CORPUS.map((day) => day.text), ...TRADES.map((item) => item.text)]
    for (const text of texts) {
      for (const mark of marksOf(text, config, speller)) {
        const words = text.slice(mark.start, mark.end)
        expect(/^[\p{L}\p{N}]/u.test(words) && /[\p{L}\p{N}]$/u.test(words), `«${words}»`).toBe(true)
        const cuts = (at: number): boolean => at > 0 && at < text.length && /[\p{L}\p{N}]/u.test(text[at - 1]!) && /[\p{L}\p{N}]/u.test(text[at]!)
        expect(cuts(mark.start) || cuts(mark.end), `«${words}» cuts a word`).toBe(false)
        if (mark.kind === 'why') expect(words.length, `«${words}»`).toBeGreaterThanOrEqual(3)
      }
    }
  })

  it('one matcher, two uses: a state or a mistake is marked exactly when the one-trade reader fills it', () => {
    const texts = [...CORPUS.map((day) => day.text), ...TRADES.map((item) => item.text)]
    let states = 0
    for (const text of texts) {
      const filled = (field: string): string[] => [...new Set(readEntry(text, journalContext(config)).suggestions.filter((suggestion) => suggestion.field === field && suggestion.confidence === 'high').map((suggestion) => (field === 'mindset' ? (suggestion.value as { id: string }).id : (suggestion.value as string))))].sort()
      const marked = (kind: string): string[] => [...new Set(marksOf(text, config, speller).filter((mark) => mark.kind === kind).map((mark) => mark.id!))].sort()
      expect(marked('state'), text.slice(0, 40)).toEqual(filled('mindset'))
      expect(marked('mistake'), text.slice(0, 40)).toEqual(filled('mistake'))
      states += filled('mindset').length
    }
    expect(states).toBeGreaterThan(20)
  })

  it('the same words give the same marks, alone or after other words, on any copy of his lists', () => {
    const sentences = ['wasnt confident was second guessing it.', 'went long after seeing a reaction off the 5m fvg.', 'shorted out of anger, total revenge trade.', 'thought it would run bc the lows were swept.']
    for (const sentence of sentences) {
      const alone = marksOf(sentence, config, speller)
      expect(alone.length).toBeGreaterThan(0)
      expect(marksOf(sentence, structuredClone(config), speller)).toEqual(alone)
      for (const other of sentences) {
        const lead = `${other} `
        const within = marksOf(lead + sentence, config, speller).filter((mark) => mark.start >= lead.length).map((mark) => ({ ...mark, start: mark.start - lead.length, end: mark.end - lead.length }))
        expect(within, `${other} | ${sentence}`).toEqual(alone)
      }
    }
  })

  it('finds a setup and a state he added to his own lists', () => {
    const own = structuredClone(config)
    own.setups.push({ id: 'pm-raid', name: 'PM raid', aliases: ['premarket raid'], archived: false })
    own.confluences.push({ id: 'gone', name: 'Trendline', aliases: [], archived: true })
    const text = 'classic premarket raid, was hesitant on the trendline'
    expect(shown(text, marksOf(text, own, speller)).filter((line) => !line.startsWith('why'))).toEqual(['setup:pm-raid «premarket raid»', 'state:hesitant «hesitant»'])
  })
})
