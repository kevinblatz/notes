/**
 * Days as a trader tells them, whole (told-days.json, all of them made up): which trades he took and which setups he let go, with the
 * side, the time, how far it went and the level where he says them. A day may have a second reading that is as good ("alternatives").
 * The days that are read right stay right; the ones that are not yet stand in NOT_YET, each with what is hard about it, and leave that
 * list as soon as they are read right.
 */
import { describe, expect, it } from 'vitest'
import { defaultJournalConfig } from '@shared/trades/defaults'
import { dayContextFor, dayTradesFor, planDay, readDay } from '@shared/trades/dayreader'
import { speller } from './doors'
import DAYS from './told-days.json'

type Side = 'long' | 'short' | null
interface LetGo { side: Side; at?: string | null; ran?: number; price?: number }
interface Truth { taken: Side[]; missed: LetGo[] }
interface Day extends Truth { id: string; text: string; alternatives?: Truth[] }

/** What it is about each that is not read yet. */
const NOT_YET: Record<string, string> = {
  'three-10': '"the short did not care about my list and went 41 points": that he was not in it is only to be guessed',
  'three-15': 'the level it went to is taken for the level of his bid, which stands two sentences before',
  'three-50': 'two trades told in brackets by their side alone, "after my two stops (short, short)"',
  'four-05': '"5037 it went to from 5066", the far end first; and a sweep of both sides before it',
  'four-30': '"i nearly shorted 5110 but the candle closed ugly": read as a level of the plan',
  'four-39': 'the same short named a second time, with a later time, when it has gone',
  'four-41': 'a loss and a win told in jokes, and the second trade reads as the way out of the first',
  'four-46': 'the time he sat down is taken for the time of the drop he slept through',
  'five-10': 'where he got in and out stands in a clause of its own, and is read as one more trade',
  'five-12': 'the time stands before the setup, with a colon and a comma around it',
  'five-13': '"third short was the good one and by then i had my two": not in it, by the count alone',
  'five-38': '"two of them": the losses are named in the sentence before',
  'five-39': 'the rule that kept him out stands before the setup, and is no word of not taking it'
}

const DAY = '2026-11-05'
const NOW = Date.UTC(2026, 10, 6)
const config = defaultJournalConfig('America/Chicago', 0)
const context = dayContextFor(DAY, [], config, { computerZone: 'America/Chicago', speller })
const minuteOf = (clock: string): number => Number(clock.split(':')[0]) * 60 + Number(clock.split(':')[1])

interface Read { side: Side; at: number | null; ran: number | null; price: number | null }
/** What the day's box keeps of it: the trades he took, by side, and the setups he let go. */
function read(text: string): { taken: Side[]; missed: Read[] } {
  const reading = readDay(text, dayTradesFor([], DAY, config), context)
  let n = 0
  const plan = planDay(reading, text, { entries: [], dayRecord: null, config, context }, { now: NOW, newId: () => `n${++n}`, speller })
  const missed = reading.pieces.flatMap((piece) => (piece.to.type === 'passed' ? [reading.passed[piece.to.index]!] : []))
  expect(plan.create.filter((data) => data.kind !== 'day' && data.missed), text).toHaveLength(missed.length)
  return {
    taken: plan.create.filter((data) => data.kind !== 'day' && !data.missed).map((data) => data.direction),
    missed: missed.map((pass) => ({ side: pass.side, at: pass.minute, ran: pass.after ?? null, price: pass.price === null ? null : pass.price / 100 }))
  }
}

const sorted = (sides: readonly Side[]): string => sides.map(String).sort().join()
/** `at` null: he names none, and none may be read. Left out: nothing is held against it. */
const same = (want: LetGo, got: Read): boolean => got.side === want.side
  && (want.at === undefined || got.at === (want.at === null ? null : minuteOf(want.at)))
  && (want.ran === undefined || got.ran === want.ran) && (want.price === undefined || got.price === want.price)
/** Each true one with one of its own that was read, in any order. */
const pairs = (want: readonly LetGo[], got: readonly Read[]): boolean => (want.length === 0
  ? got.length === 0
  : got.some((one, i) => same(want[0]!, one) && pairs(want.slice(1), got.filter((_, k) => k !== i))))
const right = (day: Day, got: ReturnType<typeof read>): boolean =>
  [day, ...(day.alternatives ?? [])].some((truth) => sorted(truth.taken) === sorted(got.taken) && pairs(truth.missed, got.missed))

describe('whole days as he tells them', () => {
  const days = DAYS as Day[]
  it.each(days.filter((day) => !(day.id in NOT_YET)).map((day) => [day.id, day] as const))('%s', (_, day) => {
    const got = read(day.text)
    if (!right(day, got)) expect({ text: day.text, ...got }).toEqual({ text: day.text, taken: day.taken, missed: day.missed })
  })
  it('the days not read right yet are still not: one that is leaves the list', () => {
    expect(Object.keys(NOT_YET).filter((id) => !days.some((day) => day.id === id))).toEqual([])
    expect(days.filter((day) => day.id in NOT_YET && right(day, read(day.text))).map((day) => day.id)).toEqual([])
  })
})
