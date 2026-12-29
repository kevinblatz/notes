/**
 * The slots of a question in words: "5m 0.79 longs on Fridays after 10, this week". It stands at the head of
 * every answer with a figure in it, so he sees at once what was counted, and what it took over from the
 * question before. Every slot has its words here; a slot without them does not compile.
 *
 *   scopeOf(filters, names)   what is left in, as it stands inside a sentence; '' when nothing is left out
 *   thingsOf(n, filters, names)  the same with its number: "5 trades tagged Chased this month", "1 long after 10"
 *   sideOf(filters, names)    one side of a comparison, named as findings/level.ts wants it: "longs", "after 10"
 *   slotName(slot)            the slot itself, for the line that says an answer cannot go by it
 */
import { BOOK_NAME } from '@shared/trades/book'
import type { JournalConfig } from '@shared/trades/types'
import { SHORT_SLEEP } from '../findings/cuts'
import { isSet, type Filters, type Slot } from './types'

export type NamesOf = Pick<JournalConfig, 'setups' | 'confluences' | 'states' | 'mistakes'>

const FIBS: Readonly<Record<string, string>> = { ote79: '0.79', ote705: '0.705', ote62: '0.62' }
const WEEKDAYS = ['Sundays', 'Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays'] as const
const NTH = ['', 'first', 'second', 'third', 'fourth', 'fifth', 'sixth'] as const
export const nthWord = (nth: number): string => NTH[nth] ?? `${nth}th`
/** Levels a sweep is of: "a PDH sweep". */
const SWEPT = /^(?:pdh|pdl|pwh|pwl|onh|onl|hod|lod|eqh|eql|session-hl(?::.*)?)$/

const one = (word: string): string => (/^(?:[aeioAEIO]|[FHLMNRSX][A-Z])/.test(word) && !/^(?:one|uni|eu)/i.test(word) ? 'an ' : 'a ') + word

/** What his lists call it; the fibs and the levels of one session have names of their own. */
export function tagName(id: string, names: NamesOf): string {
  if (FIBS[id]) return FIBS[id]
  const level = /^session-hl:(asia|london|ny)-(high|low)$/.exec(id)
  if (level) return `${level[1] === 'ny' ? 'NY' : level[1]![0]!.toUpperCase() + level[1]!.slice(1)} ${level[2]}`
  return [...names.confluences, ...names.setups].find((item) => item.id === id)?.name.trim() ?? id
}
/** "the PDH", "an IFVG", "the 0.79": a tag as it stands behind "without". */
export function aTag(id: string, names: NamesOf): string {
  if (id === 'sweep') return 'a sweep'
  const name = tagName(id, names)
  return FIBS[id] || SWEPT.test(id) ? `the ${name}` : COUNTABLE.test(name) ? one(name) : name
}
/** "An IFVG", "a breaker"; VWAP, SMT, "HTF aligned" and the like take no "a", and neither does a name of his own. */
const COUNTABLE = /(?:\b(?:i?fvg|bpr|ob|mss|bos|choch|cisd|nwog|ndog|po3)|\b(?:block|breaker|sweep|gap|shift|swing|bullet|unicorn|soup|top|bottom|pattern|model|retest|void|pool|breakout|killzone|macro|reversal|continuation|flip|setup|wick|range|zone|leg|trendline))$/i
const nameIn = (list: NamesOf['states'], id: string): string => list.find((item) => item.id === id)?.name.trim() ?? id

/** "2:00" is two hours: "5 minutes", "an hour", "2 hours". */
export function lasting(minutes: number): string {
  if (minutes >= 60 && minutes % 60 === 0) return minutes === 60 ? 'an hour' : `${minutes / 60} hours`
  return `${minutes} minute${minutes === 1 ? '' : 's'}`
}

/** Each slot as a piece of the sentence, with the place it stands in; '' for one that is told with another. */
const SAID: { readonly [S in keyof Filters]: (want: NonNullable<Filters[S]>, all: Filters, names: NamesOf) => string } = {
  days: ({ label }) => (label === 'the weekend' ? `over ${label}` : /^(?:today|tonight|yesterday|tomorrow|this|last|next|since|the|in)\b/.test(label) ? label : /^\d{4}$/.test(label) ? `in ${label}` : /^[A-Z][a-z]{2} [A-Z]/.test(label) ? `on ${label}` : /^[A-Z][a-z]+$/.test(label) && !/day$/.test(label) ? `in ${label}` : `on ${label}`),
  // "This morning" is told with its day.
  clock: ({ label }) => (label === 'lunch' ? 'over lunch' : /^(?:London|Asia|New York|premarket|the )/.test(label) ? `in ${label}` : /^(?:early |late )?(?:morning|afternoon|evening)$/.test(label) ? `in the ${label}` : label),
  weekday: (weekday) => `on ${WEEKDAYS[weekday]}`,
  market: () => '',
  side: () => '',
  tags: () => '',
  without: (tags, _all, names) => (tags.includes('*') ? 'with no setup written' : `without ${tags.map((id) => aTag(id, names)).join(' or ')}`),
  tf: () => '',
  state: (id, { mistake }, names) => (mistake ? '' : `tagged ${nameIn(names.states, id)}`),
  mistake: (id, { state }, names) => `tagged ${nameIn(names.mistakes, id)}${state ? ` and ${nameIn(names.states, state)}` : ''}`,
  taken: () => '',
  order: (order, { nth, onward }) => {
    if (order === 'afterLoss') return nth ? `after ${nth} losses in a row` : 'right after a loss'
    if (order === 'afterWin') return 'right after a win'
    if (order === 'whenUp' || order === 'whenDown') return `while ${order === 'whenUp' ? 'up' : 'down'} on the day`
    if (order === 'first') return 'first of the day'
    if (nth === null) return 'after the first of the day'
    return onward ? `from the ${nthWord(nth)} trade of the day on` : `${nthWord(nth)} of the day`
  },
  nth: () => '',
  onward: () => '',
  outcome: (outcome) => (outcome === 'win' ? 'that won' : outcome === 'loss' ? 'that lost' : 'at breakeven'),
  size: ({ min, max, than }) => {
    if (than) return than === 'more' ? 'at a bigger size than usual' : 'at a smaller size than usual'
    const many = (n: number): string => `${n} contract${n === 1 ? '' : 's'}`
    return max === null ? `at ${min} contracts or more` : max === min ? `at ${many(min)}` : `at ${many(max)} or less`
  },
  book: (book) => `on ${BOOK_NAME[book]}`,
  sleep: ({ how, hours }) => (how === 'any' ? 'by how you slept' : `on ${hours ?? SHORT_SLEEP} hours of sleep${how === 'less' ? ' or less' : how === 'more' ? (hours === null ? ' or better' : ' or more') : ''}`),
  ended: (ended) => (ended === 'stop' ? 'that hit your stop' : 'that hit your target'),
  held: ({ min, max }) => (max === null ? `held ${lasting(min)} or longer` : `held under ${lasting(max)}`),
  but: (but, _all, names) => `leaving out ${sideOf(but, names)}`
}
/** In the order he would say them. */
const PLACES: ReadonlyArray<keyof Filters> = ['without', 'mistake', 'state', 'outcome', 'ended', 'held', 'size', 'order', 'weekday', 'clock', 'sleep', 'book', 'days', 'but']

const EMPTY_SCOPE = { tags: [], without: [], tf: null, nth: null, onward: null, side: null, market: null, state: null, mistake: null } as unknown as Filters

/** "MES 5m 0.79 longs", "shorts after a PDH sweep": the thing itself. */
function thing(filters: Filters, names: NamesOf): string {
  const { tags, tf, side, market } = filters
  const swept = tags.includes('sweep') ? tags.filter((id) => SWEPT.test(id)) : []
  const on = tags.filter((id) => id !== 'sweep' && !swept.includes(id)).map((id) => tagName(id, names))
  const chart = tf ? `${tf} ` : ''
  const noun = side ? `${side}s` : 'trades'
  const sweep = tags.includes('sweep') ? ` after ${swept.length ? one(`${swept.map((id) => tagName(id, names)).join(' + ')} sweep`) : 'a sweep'}` : ''
  return [market, chart + on.join(' + '), noun].map((word) => word?.trim()).filter(Boolean).join(' ') + sweep
}

/** `noun`: with "trades" in it whatever he named: "trades after 10". */
export function scopeOf(filters: Partial<Filters>, names: NamesOf, noun = false): string {
  const all = { ...EMPTY_SCOPE, ...filters }
  const pieces = PLACES.flatMap((slot) => {
    const want = all[slot]
    return isSet(want) ? (SAID[slot] as (want: unknown, all: Filters, names: NamesOf) => string)(want, all, names) : []
  }).filter(Boolean)
  const named = all.tags.length > 0 || all.side !== null || all.market !== null || all.tf !== null
  if (!named && !pieces.length) return noun ? 'trades' : ''
  // "This week", "after 10": what is asked of all his trades needs no "trades" before it.
  const alone = !noun && !named && pieces.length === 1 && [all.days, all.clock, all.weekday, all.book].some(isSet)
  return alone ? pieces[0]! : [thing(all, names), ...pieces].join(' ')
}
export const thingsOf = (n: number, filters: Partial<Filters>, names: NamesOf): string => {
  const things = scopeOf(filters, names, true)
  return `${n} ${n === 1 ? things.replace(/\b(trade|long|short)s\b/, '$1') : things}`
}

/** One side of a comparison, or what is left out: one slot, named by itself. */
export function sideOf(side: Partial<Filters>, names: NamesOf): string {
  const slots = (Object.keys(side) as Array<keyof Filters>).filter((slot) => isSet(side[slot]) && slot !== 'nth' && slot !== 'onward')
  if (slots.length === 1) {
    if (side.side) return `${side.side}s`
    if (isSet(side.weekday)) return WEEKDAYS[side.weekday!]!
    if (side.clock) return side.clock.label
    if (side.days) return side.days.label
    if (side.market) return side.market
    if (side.book) return BOOK_NAME[side.book]
    if (side.outcome) return side.outcome === 'win' ? 'winners' : side.outcome === 'loss' ? 'losers' : 'breakevens'
    if (side.order === 'first') return 'the first trade of the day'
    if (side.order === 'later') return side.nth ? (side.onward ? `trades from the ${nthWord(side.nth)} on` : `the ${nthWord(side.nth)} trade of the day`) : 'later ones'
    if (side.order === 'whenUp' || side.order === 'whenDown') return `while ${side.order === 'whenUp' ? 'up' : 'down'} on the day`
    if (side.order) return side.order === 'afterWin' ? 'after a win' : side.nth ? `after ${side.nth} losses in a row` : 'after a loss'
    if (side.tf) return `the ${side.tf}`
    if (side.state) return nameIn(names.states, side.state)
    if (side.mistake) return nameIn(names.mistakes, side.mistake)
    if (side.taken) return side.taken === 'taken' ? 'the ones you took' : 'the ones you passed on'
    if (side.tags?.length === 1 && side.tags[0] === 'sweep') return 'with a sweep'
    if (side.tags) return side.tags.map((id) => tagName(id, names)).join(' + ')
    if (side.sleep) return SAID.sleep(side.sleep, EMPTY_SCOPE, names)
  }
  return scopeOf(side, names)
}

const SLOT_NAMES: Readonly<Record<Slot, string>> = {
  days: 'the days', clock: 'the time', weekday: 'the weekday', market: 'the market', side: 'long or short', tags: 'the setup', without: 'a setup left out', tf: 'the chart',
  state: 'how you felt', mistake: 'a mistake', taken: 'taken or passed on', order: 'its place in the day', nth: 'its place in the day', onward: 'its place in the day', outcome: 'won or lost',
  size: 'the size', book: 'Eval or Funded', sleep: 'your sleep', ended: 'how it ended', held: 'how long you held', but: 'what to leave out', trade: 'one trade', last: 'the last ones', measure: 'that figure',
  versus: 'the two sides', rule: 'that rule', axis: 'what to sort by', unit: 'whole days', on: 'one day', about: 'those words'
}
export const slotName = (slot: Slot): string => SLOT_NAMES[slot]
