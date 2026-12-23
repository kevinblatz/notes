import { describe, expect, it } from 'vitest'
import { tokenize } from '@shared/spelling'
import { CORPUS, SAMPLE_NOTE } from './corpus'
import { context, speller } from './harness'
import { readEntry } from '@shared/trades/reader/read'
import { HEADINGS, organizeWriteUp, voteFromFields, writeUpDoc, type SentenceVote } from '@shared/trades/reader/writeUp'

const vote: SentenceVote = (sentence) => voteFromFields(readEntry(sentence, context()).suggestions.map((suggestion) => suggestion.field))
const organized = (raw: string): ReturnType<typeof organizeWriteUp> => organizeWriteUp(raw, speller, vote)
const outline = (raw: string): string[] => organized(raw).sections.flatMap((section) => [`# ${section.heading ? HEADINGS[section.heading] : ''}`, ...section.sentences])
const wordsOf = (text: string): string[] => tokenize(text).map((token) => token.text.toLowerCase()).sort()

describe('the organized write-up', () => {
  it('sorts the sample day note under headings, in its own words', () => {
    const body = SAMPLE_NOTE.split('\n').slice(1).join('\n')
    expect(outline(body)).toEqual([
      '# What I saw',
      'What worked was an unmitigated 5 min FVG left under price as it climbed towards the highs.',
      'Missing the new week opening gap hurt the most, I was stuck on a call and never saw it.',
      '# Why I took it',
      'Expecting it would wanna sweep lower and tag the 5 min FVG first, so rather than wait for a reaction, the entry became the drop into the 5 min FVG unmitigated.',
      'GAME CHANGER.',
      '# What happened',
      'Rough feeling day, still up 1275 PnL across all 3 accounts and every one of them is an eval, hopefully Thursday or next week they get funded.',
      'Started slow and missed the NWOG flush while I was away, then 6-7 trades in the window of 935-1020.',
      'It was all scalps.',
      '5 contracts a pull.',
      'Won some lost some.',
      '# How I felt',
      "I'm getting a feel for how the micros move, it's the sudden wicks that still shake me out.",
      '# Lesson',
      'My rule is no trading the first 15 min, even if the overnight selloff made that one look easy.'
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
