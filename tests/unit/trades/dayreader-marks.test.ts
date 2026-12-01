import { describe, expect, it } from 'vitest'
import { defaultJournalConfig } from '@shared/trades/defaults'
import { marksOf, type TextMark } from '@shared/trades/dayreader'
import { CORPUS } from './dayreader-corpus'
import { speller } from './harness'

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
    expect(why('went long after seeing a reaction at 7109. thought it would run, i knew we were chasing')).toEqual(['after seeing a reaction at', 'thought it would run', 'i knew we were'])
    expect(why('took it cause i was bored, wanted a quick one since we were ranging')).toEqual(['cause i was', 'wanted a quick one', 'since we were ranging'])
    expect(why('reacting out of the same level i sold in, anticipated a bounce but nothing')).toEqual(['reacting out of the same level i', 'anticipated a bounce'])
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

  it('finds a setup and a state he added to his own lists', () => {
    const own = structuredClone(config)
    own.setups.push({ id: 'pm-raid', name: 'PM raid', aliases: ['premarket raid'], archived: false })
    own.confluences.push({ id: 'gone', name: 'Trendline', aliases: [], archived: true })
    const text = 'classic premarket raid, was hesitant on the trendline'
    expect(shown(text, marksOf(text, own, speller)).filter((line) => !line.startsWith('why'))).toEqual(['setup:pm-raid «premarket raid»', 'state:hesitant «hesitant»'])
  })
})
