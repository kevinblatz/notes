/**
 * Whole days in his own way of writing (paragraphs.ts), read as the day's box and his notes read them: the
 * trades he took, the setups he let go, each once however often he comes back to it, and nothing out of a
 * plan, a rule or another man's trade.
 */
import { describe, expect, it } from 'vitest'
import { passesIn, readPasses } from '@shared/reading/pass'
import { defaultJournalConfig } from '@shared/trades/defaults'
import { planDay, readDay, type DayContext, type DayTrade } from '@shared/trades/dayreader'
import { outcomeOf } from '@shared/trades/math'
import { within } from '../pace'
import { speller } from './doors'
import { PARAGRAPHS, type LetGo, type Took } from './paragraphs'

const DAY = '2026-12-04'
const NOW = Date.UTC(2026, 11, 4, 20)
const config = defaultJournalConfig('America/Chicago', NOW)
const context: DayContext = { day: DAY, zone: 'America/Chicago', offsets: [-360], instrument: 'MES', usual: {}, config: { states: [] }, speller }
const clock = (minute: number | null): string | undefined => (minute === null ? undefined : `${Math.floor(minute / 60)}:${String(minute % 60).padStart(2, '0')}`)
const minuteOf = (said: string): number => Number(said.split(':')[0]) * 60 + Number(said.split(':')[1])
/** Each paragraph with when it was written. */
const writtenAt = (text: string, times: readonly string[] | undefined): DayContext['written'] => {
  let at = 0
  return times && text.split('\n\n').map((paragraph, i) => {
    const from = at
    at += paragraph.length + 2
    return { from, to: from + paragraph.length, minute: minuteOf(times[i]!) }
  })
}
function dayOf(text: string, written?: readonly string[], given: DayTrade[] = []): { took: Took[]; passed: LetGo[]; reading: ReturnType<typeof readDay> } {
  let n = 0
  const own = { ...context, ...(written ? { written: writtenAt(text, written) } : {}) }
  const reading = readDay(text, given, own)
  const { create } = planDay(reading, text, { entries: [], dayRecord: null, config, context: own }, { now: NOW, newId: () => `n${++n}`, speller })
  /** Only what is there. */
  const some = <T extends object>(one: T): T => Object.fromEntries(Object.entries(one).filter(([, value]) => value !== undefined)) as T
  return {
    reading,
    took: create.filter((entry) => entry.kind !== 'day' && !entry.missed).map((entry) => ({ ...some({ how: outcomeOf(entry, { config }) ?? undefined, at: clock(entry.entryMin ?? entry.exitMin), in: entry.entryPrice === null ? undefined : entry.entryPrice / 100 }), side: entry.direction })),
    passed: reading.passed.map((pass) => ({ ...some({ at: clock(pass.minute), ran: pass.after, in: pass.price === null ? undefined : pass.price / 100 }), side: pass.side }))
  }
}

describe('his days, paragraph by paragraph', () => {
  it.each(PARAGRAPHS.map((one) => [one.name, one] as const))('%s', (_, { text, took = [], passed = [], written }) => {
    const read = dayOf(text, written)
    expect(read.took.map(({ side }) => side)).toEqual(took.map(({ side }) => side))
    took.forEach((want, i) => expect(read.took[i]).toMatchObject(want))
    expect(read.passed).toEqual(passed)
    // One setup is one piece, however many times he tells it, and its words say the same when they are read again.
    const pieces = read.reading.pieces.filter(({ to }) => to.type === 'passed')
    expect(pieces).toHaveLength(passed.length)
  })

  it('has at least a third with none or only one of the two', () => {
    expect(PARAGRAPHS.length).toBeGreaterThanOrEqual(60)
    expect(PARAGRAPHS.filter(({ took = [], passed = [] }) => took.length === 0 || passed.length === 0).length).toBeGreaterThanOrEqual(PARAGRAPHS.length / 3)
  })

  it('one setup told three times is one piece with a stretch for each, and its entry keeps every word', () => {
    const text = 'missed the long at 9:06, pdl got swept\n\nchop now. nothing to do\n\nthat long i missed went 48 points\n\nlunch\n\nthe one i let go was textbook'
    const { reading } = dayOf(text)
    const [piece, ...more] = reading.pieces.filter(({ to }) => to.type === 'passed')
    expect(more).toEqual([])
    expect(piece!.spans).toHaveLength(3)
    expect(reading.passed).toMatchObject([{ side: 'long', minute: 546, after: 48 }])
    const [again, ...others] = passesIn(piece!.text, { speller, instrument: 'MES' })
    expect(others).toEqual([])
    expect(again).toMatchObject({ side: 'long', minute: 546, after: 48 })
  })
})

describe('one the day has already', () => {
  const had = (said: string, minute: number | null, direction: 'long' | 'short' = 'long'): DayTrade => ({
    id: 'had', tIn: minute === null ? null : Date.parse(`${DAY}T06:00:00Z`) + minute * 60_000, tOut: null, direction, contracts: null, entry: null, exit: null, outcome: null, hasWords: true, missed: true,
    keys: passesIn(said, { speller })[0]?.keys ?? [], said
  })
  const first = had('missed long 8:41, sweep of london low', 521)
  const placed = (text: string, given = first): Array<string | undefined> => readDay(text, [given], context).pieces.flatMap(({ to }) => (to.type === 'passed' ? ['another'] : to.type === 'trade' ? [to.id] : []))
  it.each(['that long i missed ran 60', 'the long i missed at 8:41 was perfect', 'still mad i missed that long off london low', 'the one i let go went 45 points'])('told again: %s', (text) => {
    expect(placed(text)).toEqual(['had'])
  })
  it.each(['missed another long at 9:12, swept asia low', 'missed a long at 9:12, swept asia low', 'missed the long at 10:30, sweep of london low', 'missed the short at 8:43', 'also missed a long off the 1h breaker'])('one of its own: %s', (text) => {
    expect(placed(text)).toEqual(['another'])
  })
  it('one told with neither a time nor a level, and nothing that says it is another: not sure is one', () => {
    expect(placed('missed the long today')).toEqual(['had'])
  })
})

describe('when it was written', () => {
  const text = 'missed a long, wasnt at the desk\n\nmissed a long, hesitated'
  it('hours apart and each told as new are two; minutes apart, or not known, are one', () => {
    expect(dayOf(text, ['8:40', '11:55']).passed).toEqual([{ side: 'long' }, { side: 'long' }])
    expect(dayOf(text, ['8:40', '8:52']).passed).toEqual([{ side: 'long' }])
    expect(dayOf(text).passed).toEqual([{ side: 'long' }])
  })
  it('never parts one he comes back to, and is never its time', () => {
    expect(dayOf('missed a long, wasnt at the desk\n\nthat long i missed ran 50', ['8:40', '13:10']).passed).toEqual([{ side: 'long', ran: 50 }])
  })
})

describe('how long it takes', () => {
  /** A long day of some 3,000 words: a dozen paragraphs with trades and setups let go in them, and talk between. */
  const long = (): string => {
    const talk = PARAGRAPHS.filter(({ took = [], passed = [] }) => took.length + passed.length === 0)
    const out: string[] = []
    for (let i = 0; out.join(' ').split(/\s+/).length < 3000; i++) out.push(i % 7 === 3 ? PARAGRAPHS[(i * 7) % PARAGRAPHS.length]!.text : talk[i % talk.length]!.text)
    return out.join('\n\n')
  }
  it('a day of 3,000 words is read well inside a tenth of a second', () => {
    const text = long()
    readDay(text, [], context)
    const took = [1, 2, 3, 4, 5].map(() => {
      const from = performance.now()
      readDay(text, [], context)
      return performance.now() - from
    })
    expect(Math.min(...took)).toBeLessThan(within(100))
    expect(readPasses(text, { speller }).passes.length).toBeGreaterThan(0)
  })
})
