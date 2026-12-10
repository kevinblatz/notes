import { describe, expect, it } from 'vitest'
import { tokenize } from '@shared/spelling'
import { CORPUS, REAL_NOTE } from './corpus'
import { context, speller } from './harness'
import { readEntry } from '@shared/trades/reader/read'
import { HEADINGS, organizeWriteUp, voteFromFields, writeUpDoc, type SentenceVote } from '@shared/trades/reader/writeUp'

const vote: SentenceVote = (sentence) => voteFromFields(readEntry(sentence, context()).suggestions.map((suggestion) => suggestion.field))
const organized = (raw: string): ReturnType<typeof organizeWriteUp> => organizeWriteUp(raw, speller, vote)
const outline = (raw: string): string[] => organized(raw).sections.flatMap((section) => [`# ${section.heading ? HEADINGS[section.heading] : ''}`, ...section.sentences])
const wordsOf = (text: string): string[] => tokenize(text).map((token) => token.text.toLowerCase()).sort()

describe('the organized write-up', () => {
  it('sorts the real note under headings, in his words', () => {
    const body = REAL_NOTE.split('\n').slice(1).join('\n')
    expect(outline(body)).toEqual([
      '# Why I took it',
      'Also unmitigated 5 min FVG kept edging that it was gonna go touch it but price kept moving upward towards nothingness, I knew price would wanna sweep and mitigate that 5 min FVG, so instead of waiting for it to do that and wait for an entry, my entry IS the way down to that 5 min FVG unmitigated.',
      'BIG HELP.',
      '# What happened',
      'Missed dump to NWOG taking shit, got back and took 4-5 trades in the hour of 845-930.',
      'All scalps.',
      '10 contracts a pull.',
      "Hit a few lost a few, I'm understanding the market a little more on the micros, it's just the god candles fuck me sometimes.",
      'Not the greatest feeling day but up 1400 PnL across 3 accounts.',
      'All evals so hopefully Friday or next week can get these funded.',
      '# Lesson',
      'Biggest headache today is missing that new week opening gap while shitting, I know my rule is not to trade first 15 min but granted the conditions of overnight dump.'
    ])
  })

  it('sorts a dump of the day told in order', () => {
    expect(
      outline(
        'nwog at 6120 was the draw, asia made eql at 6098 and london swept them then displacment up leaving a fvg on 5m. i was bullish bias from premarket bc pdh 6135 unswept. took long at 6104 in the ifvg stop 6096 tp 6130 got stopped out first time lol felt fomo and re entered to early. second entry worked +2r. lesson dont chase the first push wait for mss. felt calm after tho. ny am killzone was clean, silver bullet 10-11 gave the move'
      )
    ).toEqual([
      '# What I saw',
      'NWOG at 6120 was the draw, Asia made EQL at 6098 and London swept them then displacement up leaving a FVG on 5m.',
      'NY AM killzone was clean, silver bullet 10-11 gave the move.',
      '# Why I took it',
      'I was bullish bias from premarket because PDH 6135 unswept.',
      '# What happened',
      'Took long at 6104 in the IFVG, stop 6096, TP 6130, got stopped out first time lol.',
      'Second entry worked +2R.',
      '# How I felt',
      'Felt FOMO and re-entered too early.',
      'Felt calm after tho.',
      '# Lesson',
      "Lesson: don't chase the first push, wait for MSS."
    ])
  })

  it('puts no headings on a paragraph about one thing, or a short one', () => {
    expect(organized('today i felt imapatient from the open and i know thats when i make my worst trades. need to trust the process and let the setup come to me, the market will always be there tommorow').sections.map((section) => section.heading)).toEqual([null])
    expect(organized('long es 6104 stop 96 tp 30, 3 cons, closed it +450 on the eval').sections.map((section) => section.heading)).toEqual([null])
    expect(organized('').sections).toEqual([{ heading: null, sentences: [] }])
  })

  it('never drops, adds or changes a word beyond what Organize itself fixes, for every corpus paragraph', () => {
    for (const item of CORPUS) {
      const result = organized(item.text)
      const under = result.sections.flatMap((section) => section.sentences).join(' ')
      expect(wordsOf(under), item.name).toEqual(wordsOf(result.tidy))
      // Each heading at most once, in the fixed order; sentences keep their order inside a section.
      const headings = result.sections.map((section) => section.heading)
      expect(new Set(headings).size, item.name).toBe(headings.length)
      for (const section of result.sections) {
        let cursor = -1
        for (const sentence of section.sentences) {
          const at = result.tidy.indexOf(sentence, cursor + 1)
          expect(at, `${item.name}: ${sentence}`).toBeGreaterThan(cursor)
          cursor = at
        }
      }
      // Made from the raw text each time: the same raw text gives the same write-up.
      expect(organized(item.text)).toEqual(result)
    }
  })

  it('becomes a note document: a small heading and a paragraph per section', () => {
    const doc = writeUpDoc(organized(CORPUS.find((item) => item.name.startsWith('T23'))!.text))
    expect(doc.content!.map((node) => node.type)).toEqual(['heading', 'paragraph', 'heading', 'paragraph'])
    expect(doc.content![0]!.content![0]!.text).toBe('What I saw')
  })
})
