/**
 * Every reading of the app's own corpora, as it stood before Q's upgrade (frozen.json, saved from
 * fc6c5bd): the paragraphs of trades/corpus.ts in the quick box, the days of
 * trades/dayreader-corpus.ts as the day reader cuts them and as the day box keeps them with nothing
 * on file, and the sentences of marketRead-lines.ts in a note.
 *
 * A change to the reader shows here in every line it touches, also where no other test looks. The
 * frozen file is never edited. A reading that changes for the better goes into changed.ts, with what
 * it is now and why.
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { readDay } from '@shared/trades/dayreader'
import { TABLE } from '../marketRead-lines'
import { CORPUS } from '../trades/corpus'
import { CORPUS as DAYS, contextOf } from '../trades/dayreader-corpus'
import { CHANGED } from './changed'
import { linesOf, read } from './doors'

const FROZEN = JSON.parse(readFileSync(resolve(import.meta.dirname, 'frozen.json'), 'utf8')) as Record<string, string[]>

const cents = (value: number | null): string => (value === null ? '?' : String(value / 100))
const READERS: Record<string, () => string[]> = Object.fromEntries([
  ...CORPUS.map((item) => [`quick box: ${item.name}`, () => linesOf(read(item.text, 'quick'))] as const),
  ...DAYS.map((day) => [
    `day reader: ${day.name}`,
    () => {
      const reading = readDay(day.text, day.trades, contextOf(day))
      return [
        `clock ${reading.clock}, silent ${reading.silent.join(', ') || 'none'}`,
        ...reading.pieces.map((piece) => `${piece.to.type === 'trade' ? piece.to.id : piece.to.type === 'new' ? `made ${piece.to.index}` : piece.to.type}${piece.sure ? '' : ' (not sure)'}: ${piece.text}`),
        ...reading.made.map((made) => `made ${made.index}: ${made.direction} x${made.contracts} in ${cents(made.entry)} out ${cents(made.exit)} from ${made.entryMin} to ${made.exitMin} ${made.outcome}`)
      ]
    }
  ] as const),
  ...DAYS.map((day) => [`day box: ${day.name}`, () => linesOf(read(day.text, 'day'))] as const),
  ...TABLE.map(([text]) => [`note: ${text}`, () => linesOf(read(text, 'note'))] as const)
])

describe('readings of the app’s own corpora', () => {
  it('every frozen line is still there to read, and every change belongs to one', () => {
    expect(Object.keys(FROZEN).filter((name) => !READERS[name])).toEqual([])
    expect(Object.keys(CHANGED).filter((name) => !FROZEN[name])).toEqual([])
    expect(Object.entries(CHANGED).filter(([name, change]) => change.why.trim().length < 12 || JSON.stringify(change.now) === JSON.stringify(FROZEN[name])).map(([name]) => name), 'changes with no reason, or that change nothing').toEqual([])
  })

  it('reads each of them as it did, but for the changes written down in changed.ts', () => {
    const moved = Object.entries(FROZEN).flatMap(([name, was]) => {
      const now = READERS[name]?.() ?? []
      const wanted = CHANGED[name]?.now ?? was
      return JSON.stringify(now) === JSON.stringify(wanted) ? [] : [{ name, was: wanted, now }]
    })
    expect(moved).toEqual([])
  }, 120_000)
})
