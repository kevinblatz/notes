/**
 * What nobody writes on purpose, and a stuck key, a paste or chance does: no reader may fall over it or stay at it, for
 * Q would read nothing more that day.
 */
import { describe, expect, it } from 'vitest'
import { classifyStatement } from '@shared/organize'
import { everydayEnd } from '@shared/reading/everydayEnd'
import { defaultJournalConfig } from '@shared/trades/defaults'
import { dayContextFor, readDay } from '@shared/trades/dayreader'
import { readerContext } from '@shared/trades/reader/context'
import { readEntry } from '@shared/trades/reader/read'
import { at, reads, slotsOf, speller } from '../ask-made'
import { within } from '../pace'

const config = defaultJournalConfig('America/Chicago', 0)
const context = { ...dayContextFor('2026-11-05', [], config, { computerZone: 'America/Chicago' }), speller }
const now = at('2026-11-05', '10:00')
/** Each of them as it reads a text, its own words of it written out as X. */
const readers: Readonly<Record<string, (text: string) => unknown>> = {
  day: (text) => readDay(text, [], context),
  box: (text) => readEntry(text, readerContext(config, [], now, speller)),
  organize: classifyStatement,
  question: (text) => slotsOf(reads(text, { now }))
}

describe('a word every table knows without having it', () => {
  // ("constructor" stands on each plain object of JavaScript.)
  const lines = ['X', 'X trades', 'bought 2 X at 6910', 'was X so i skipped the 9:05 long', 'long 9:05 X, +10', 'how many X did i take', 'last X', 'the first X short at 9:05 was good', '9 X long']
  for (const [name, read] of Object.entries(readers)) {
    it(`reads like any other: ${name}`, () => {
      const said = (line: string, word: string): string => JSON.stringify(read(line.replaceAll('X', word))).replaceAll(new RegExp(word, 'gi'), 'X')
      for (const line of lines) expect(said(line, 'constructor'), line).toBe(said(line, 'contractors'))
    })
  }
})

describe('the same words again and again', () => {
  const rows = ['and', 'of that', 'like this', 'one trade', 'and then', 'easy', 'a long off b one long', 'missed it', 'long 9:05', 'no,', '-', '?', '9:05', 'aaaaaaaaaaaaaaaaaaaa']
  it('are read in no time', () => {
    for (const row of rows) {
      const text = Array<string>(Math.ceil(400 / row.split(' ').length)).fill(row).join(' ')
      const from = performance.now()
      readDay(text, [], context)
      everydayEnd(text)
      classifyStatement(text)
      expect(performance.now() - from, row).toBeLessThan(within(1200))
    }
  })
})
