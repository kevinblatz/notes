/**
 * What Q answers from in its tests (q/ask): entries made up by hand, asked as its chat asks them, with no
 * window and no stores. Nobody's trades: every price, dollar and word here is invented.
 */
import { CT } from '../../src/shared/bias/clock'
import { defaultJournalConfig } from '../../src/shared/trades/defaults'
import { sessionsOf } from '../../src/shared/timeWindow'
import { Speller } from '../../src/shared/spelling'
import { momentOf, tradingDayAt } from '../../src/shared/trades/time'
import type { DayKey, Entry, JournalConfig } from '../../src/shared/trades/types'
import { answerTo } from '../../src/renderer/src/q/ask/answer'
import { ofParts, type Of, type Parts } from '../../src/renderer/src/q/ask/of'
import { readAsk } from '../../src/renderer/src/q/ask/read'
import type { Answer, Ask, Filters } from '../../src/renderer/src/q/ask/types'
import { factsIn, tableOf, type DayOf } from '../../src/renderer/src/q/findings/table'
import { indexJournal, type Journal } from '../../src/renderer/src/q/insights/model'
import { numbers, on, took } from './findings-made'
import { account, entry } from './trades/fixtures'
import { appDictionary } from './wordLists'

export const speller = new Speller(appDictionary())
/** A moment on the Chicago clock: "2026-12-10", "9:42". */
export function at(day: DayKey, clock: string): number {
  const [hour, minute] = clock.split(':').map(Number)
  return momentOf(day, hour! * 60 + minute!, CT)
}
/** "9:42" in minutes of the day. */
export const min = (clock: string): number => clock.split(':').map(Number).reduce((sum, part) => sum * 60 + part)

export const chicago = (): JournalConfig => defaultJournalConfig(CT, 0)
export const journalFrom = (entries: readonly Entry[], config: JournalConfig, now: number): Journal => indexJournal([...entries], config, tradingDayAt(now, CT), now, CT)

export interface World extends Partial<Omit<Parts, 'table' | 'entries' | 'now' | 'config'>> {
  now: number
  config?: JournalConfig
  /** What he wrote of a day before it: his sleep, his plan. */
  days?: (day: DayKey) => DayOf
}
/** All an answer is made from, out of these entries. */
export function ofMade(entries: readonly Entry[], { now, config = chicago(), days, ...rest }: World): Of {
  const journal = journalFrom(entries, config, now)
  return ofParts({ table: tableOf(journal, factsIn(entries, config), days), entries, config, now, ...rest })
}

export const reads = (question: string, { now, config = chicago(), it }: Pick<World, 'now' | 'config' | 'it'>, previous: string | Ask | null = null): Ask =>
  readAsk(question, { now, config, speller, previous, it, sessions: sessionsOf(config.windows, config.profile.timeZone, now) })
/** What Q says to it, and how it was read; `previous`: the question it may follow. */
export async function asks(question: string, entries: readonly Entry[], world: World, previous?: string): Promise<Answer & { ask: Ask }> {
  // The trade its answer before this one named is what "it" stands for.
  const told = previous ? await asks(previous, entries, world) : null
  const it = told ? (told.entry ?? null) : (world.it ?? null)
  const ask = reads(question, { ...world, it }, previous ?? null)
  return { ...(await answerTo(ask, () => ofMade(entries, { ...world, asked: question, before: previous, it, named: told?.names ?? null }))), ask }
}

const WEEKDAYS = ['Sundays', 'Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays']
const clockOf = (minute: number): string => `${Math.floor(minute / 60)}:${String(minute % 60).padStart(2, '0')}`
const range = ({ min, max }: { min: number; max: number | null }): string => (max === null ? `${min}+` : min === max ? `${min}` : `${min}-${max}`)
/** The slots that leave trades out, each as one short word: "long", "+ifvg", "-sweep", "after 10 AM". */
function filtersOf(f: Partial<Filters>): string[] {
  const out: string[] = []
  if (f.days) out.push(f.days.label)
  if (f.clock) out.push(f.clock.label || `${clockOf(f.clock.from)}-${clockOf(f.clock.to)}`)
  if (f.weekday !== null && f.weekday !== undefined) out.push(WEEKDAYS[f.weekday]!)
  if (f.market) out.push(f.market)
  if (f.tf) out.push(f.tf)
  if (f.side) out.push(f.side)
  for (const tag of f.tags ?? []) out.push(`+${tag}`)
  for (const tag of f.without ?? []) out.push(`-${tag}`)
  if (f.state) out.push(`felt ${f.state}`)
  if (f.mistake) out.push(`did ${f.mistake}`)
  if (f.taken) out.push(f.taken)
  if (f.order) out.push(f.order + (f.nth ? ` ${f.nth}${f.onward ? '+' : ''}` : ''))
  if (f.outcome) out.push(f.outcome)
  if (f.ended) out.push(`hit ${f.ended}`)
  if (f.held) out.push(`held ${range(f.held)}`)
  if (f.size) out.push(f.size.than ? `${f.size.than} size` : `size ${range({ min: f.size.min ?? 0, max: f.size.max })}`)
  if (f.sleep) out.push(`slept ${f.sleep.how}${f.sleep.hours === null ? '' : ` ${f.sleep.hours}`}`)
  if (f.book) out.push(f.book)
  if (f.but) out.push(`but ${filtersOf(f.but).join(' ')}`)
  return out
}
/** How a question was read, on one line: "record · long · +ifvg · after 10 AM"; a missed word as "?word". */
export function slotsOf(ask: Ask): string {
  const out = [ask.want, ...filtersOf({ ...ask, but: null })]
  if (ask.but) out.push(...filtersOf({ but: ask.but }))
  if (ask.back) out.push(ask.back === 'it' ? 'the one it named' : `that ${ask.back}`)
  if (ask.its) out.push('it')
  else if (ask.trade) out.push(['the', ask.trade.minute === undefined ? '' : clockOf(ask.trade.minute), ask.trade.side ?? '', ask.trade.when ?? ''].filter(Boolean).join(' '))
  if (ask.last !== null) out.push(ask.among ? `out of ${['the last', ask.last, ...filtersOf(ask.among)].join(' ')}` : `last ${ask.last}`)
  if (ask.versus) out.push(ask.versus.map((side) => filtersOf(side).join(' ')).join(' vs '))
  if (ask.axis) out.push(`by ${ask.axis}`)
  if (ask.unit !== 'trade') out.push(`whole ${ask.unit}s`)
  if (ask.measure) out.push(`#${ask.measure}`)
  if (ask.on) out.push(`its ${ask.on} day`)
  if (ask.rule) out.push(`rule ${Object.values(ask.rule).join(' ')}`)
  if (ask.also) out.push(`and ${ask.also}`)
  if (ask.lists) out.push('each one')
  if (ask.doubts) out.push('doubts it')
  for (const words of ask.about) out.push(`“${words}”`)
  for (const word of ask.missed) out.push(`?${word}`)
  if (ask.stops) out.push('stops')
  if (ask.lost) out.push('lost')
  return out.join(' · ') + (ask.then ? ` || ${slotsOf(ask.then)}` : '')
}

// ---------------------------------------------------------------- three weeks of trades

/** The trading days of the made-up journal. */
const DAYS = ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17']
/** Five trades a day over three weeks, with something of every kind on each: chart, setup, feeling, mistake, size, exit. */
function trades(): Entry[] {
  const draw = numbers(11)
  const cycle = <T,>(list: readonly T[], n: number): T => list[n % list.length]!
  return DAYS.flatMap((day, d) =>
    [515, 550, 590, 640, 740].map((minute, i): Entry => {
      const k = d * 5 + i
      const side = draw() < 0.5 ? 'long' : 'short'
      const way = side === 'long' ? 1 : -1
      const won = draw() < 0.45
      const size = 1 + Math.floor(draw() * 3)
      const points = (won ? cycle([20, 8, 5], k) : -cycle([10, 4], k)) * 100
      const state = cycle([null, 'calm', 'fearful', 'angry'], i + 2 * d)
      const mistake = cycle([null, null, 'chased', 'revenge'], i + 3 * d)
      const price = (4000 + k) * 100
      return took(`t${k}`, day, minute, [on(draw() < 0.6 ? 'one' : 'two', points * 5 * size)], {
        held: cycle([2, 4, 9, 25], k + d),
        instrument: draw() < 0.25 ? 'MNQ' : 'MES',
        direction: side,
        contracts: size,
        entryPrice: price,
        exitPrice: price + way * points,
        stopPrice: price - way * 1000,
        targetPrice: price + way * 2000,
        confluences: cycle([['ifvg'], ['sweep', 'pdh'], ['fvg'], ['breaker'], ['ote', 'sweep']], i + d).map((id) => ({ id, tf: cycle(['1m', '5m'], k >> 1) })),
        states: state ? [{ id: state }] : [],
        mistakes: mistake ? [{ id: mistake }] : []
      } as never)
    })
  )
}
const passes = (): Entry[] =>
  [2, 5, 8, 9, 10, 11, 12].map((d, i) => entry(`p${d}`, { day: DAYS[d]!, missed: true, entryMin: [525, 555, 600, 660, 535, 570, 610][i]!, instrument: i % 3 ? 'MES' : 'MNQ', direction: i % 2 ? 'long' : 'short', rawText: i % 2 ? 'scared, went 9 points' : 'hesitated', confluences: [{ id: ['ifvg', 'pdh', 'breaker'][i % 3]!, tf: i % 2 ? '1m' : '5m' }], states: [{ id: i % 2 ? 'fearful' : 'hesitant', phase: 'before' }] }))
/** A journal of three weeks for questions about anything: 65 trades on two accounts, and seven setups he passed on. */
export function threeWeeks(): { entries: Entry[]; world: World; today: DayKey } {
  const today = DAYS.at(-1)!
  const config = { ...chicago(), accounts: [account('one', { name: 'One' }), account('two', { name: 'Two', kind: 'funded' })] }
  return { entries: [...trades(), ...passes()], today, world: { now: at(today, '15:00'), config, days: (day) => ({ sleep: [5, 7, 8, 6][DAYS.indexOf(day) % 4]!, plan: null }) as never } }
}
/** What Q answers to a question read already; one calendar's question gets that calendar's trades. */
export const answered = (ask: Ask, entries: readonly Entry[], world: World, more: Partial<World> = {}): Promise<Answer> =>
  answerTo(ask, (one) => ofMade(entries.filter((made) => !one.book || made.data.missed || made.data.legs.some((part) => part.accountId === (one.book === 'funded' ? 'two' : 'one'))), { ...world, book: one.book, asked: 'x', ...more }))
