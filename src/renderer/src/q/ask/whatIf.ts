/**
 * "What if I …": the same trades again under one rule, on the days that are over. Today is never in it, and
 * the latest days are told by themselves (scenarios/holdout.ts), since a rule that only fits what is behind
 * him is worth nothing. It says what would have been, and never that he should do it.
 */
import { BOOK_NAME } from '@shared/trades/book'
import type { DayKey } from '@shared/trades/types'
import { valueText } from '../insights/model'
import { heldOutFrom } from '../scenarios/holdout'
import { none, record } from './figures'
import { chosen, count, leftOpen, made, moneyIn, notYet, outside, say, scopeFor, type Of } from './say'
import { lasting, scopeOf } from './scope'
import { pick, type Taken } from './trades'
import { EMPTY, FILTER_SLOTS, isSet, type Answer, type Ask, type Filters, type Rule } from './types'

/** Rules that stop a day: the ones that need its trades one after the other. */
const STOPS: ReadonlySet<Rule['kind']> = new Set<Rule['kind']>(['losses', 'wins', 'trades', 'up', 'down', 'wait'])
/** The trades of one day the rule leaves out. */
function skipped(rule: Rule, rows: readonly Taken[], valueOf: (row: Taken) => number | null): Taken[] | null {
  const out: Taken[] = []
  let [sum, run, taken] = [0, 0, 0]
  let [last, until] = [-Infinity, -Infinity]
  for (const row of rows) {
    const value = valueOf(row)
    const { start, end } = row.seen
    // Whether one was over before the next went in decides who was skipped: a day that does not say is left out.
    if (value === null || start === null || end === null || end < start || start < last) return null
    const done = rule.kind === 'trades' ? taken >= rule.n : rule.kind === 'losses' || rule.kind === 'wins' ? run >= rule.n : rule.kind === 'up' ? sum >= rule.cents : rule.kind === 'down' ? sum <= -rule.cents : rule.kind === 'wait' && start < until
    last = end
    if (done) {
      out.push(row)
      continue
    }
    taken++
    sum += value
    run = (rule.kind === 'wins' ? value > 0 : value < 0) ? run + 1 : 0
    if (rule.kind === 'wait' && value < 0) until = end + rule.minutes * 60_000
  }
  return out
}
/** "Stopping after 2 losses in a row", "No trades after 10": the rule as it was read. */
function ruleWords(ask: Ask, of: Of, filters: Partial<Filters>): string {
  const rule = ask.rule!
  const flat = 'cents' in rule ? valueText(rule.cents, 'net').replace(/^\+/, '') : ''
  switch (rule.kind) {
    case 'losses':
    case 'wins':
      return rule.n === 1 ? `Stopping after the first ${rule.kind === 'wins' ? 'win' : 'loss'}` : `Stopping after ${rule.n} ${rule.kind} in a row`
    case 'trades':
      return rule.n === 1 ? 'One trade a day' : `${rule.n} trades a day at most`
    case 'up':
      return `Stopping once up ${flat}`
    case 'down':
      return `Stopping once down ${flat}`
    case 'wait':
      return `Waiting ${lasting(rule.minutes)} after a loss`
    case 'only':
      return `Only ${scopeFor({ ...ask, ...filters }, of, filters)}`
    default:
      return `Without ${scopeFor({ ...ask, ...filters }, of, filters).replace(/^(?=after|before|between|from|on |around|in |over )/, 'the ones ')}`
  }
}

/** The What if page, set to the same rule: it can run these two. */
const onPage = (rule: Rule): Partial<Answer> => (rule.kind === 'losses' || rule.kind === 'trades' ? { research: 'scenarios', researchQuery: `What if I stopped after ${rule.n} ${rule.kind}` } : {})

export function whatIfOf(ask: Ask, of: Of): Answer {
  const { rule } = ask
  if (ask.book && !of.book) return none(ask, of)
  // A rule about prices or his setups may be one What if can run; else he is told what Q can run.
  if (!rule) return { text: 'I can’t run that one. Tell me when you’d stop, or which trades you’d leave out.', lost: true }
  if (rule.kind === 'target') {
    // What the ones he tagged with it made is all there is to say.
    const those = ask.mistake ? record({ ...ask, want: 'record', rule: null }, of) : null
    return { text: say('I can’t tell. I don’t have the prices after you got out.', !!those?.counted?.length && those.text) }
  }
  if (!of.taken.length) return { text: notYet(of) }
  const away = outside(ask.days, of)
  if (away) return { text: away }
  const stops = STOPS.has(rule.kind)
  // What the rule keeps or drops, and the days it is asked of.
  const filters = Object.fromEntries(FILTER_SLOTS.filter((slot) => slot !== 'days' && slot !== 'book' && isSet(ask[slot])).map((slot) => [slot, ask[slot]])) as Partial<Filters>
  // A rule that stops the day cannot be told on some of its trades: "after two losses, only on shorts".
  if ((stops && Object.keys(filters).length) || ask.last !== null) return { text: say(`I can only run “${ruleWords(ask, of, {}).toLowerCase()}” on whole days, with every trade in them.`, 'Ask it without the rest.'), ...onPage(rule) }
  if (!stops && !Object.keys(filters).length) return { text: 'Eval and Funded are never added up, so leaving one out changes nothing on the other.' }
  const within: Ask = { ...ask, ...EMPTY, days: ask.days, last: null }
  const over = chosen(within, of).rows.filter((row) => row.day < of.today)
  if (!over.length) return of.taken.some((row) => row.day < of.today) ? none(within, of) : { text: 'I need a day that’s over for that one.' }
  const money = moneyIn(of, over)
  const valueOf = (row: Taken): number | null => made(row, money)
  const days = new Map<DayKey, Taken[]>()
  for (const row of over) days.set(row.day, [...(days.get(row.day) ?? []), row])

  let dropped: Taken[] = []
  let open: ReturnType<typeof pick>['open'] = []
  const gone: DayKey[] = []
  if (stops) {
    for (const [day, rows] of days) {
      const out = of.journal.runs.has(day) ? null : skipped(rule, rows, valueOf)
      if (out) dropped.push(...out)
      else {
        gone.push(day)
        days.delete(day)
      }
    }
    for (const day of of.journal.runs) if (day < of.today && !gone.includes(day) && !days.has(day) && (!ask.days || (day >= ask.days.from && day <= ask.days.to))) gone.push(day)
  } else {
    const fits = pick(over, filters, of.usual)
    open = fits.open
    const hits = new Set(fits.rows.map((row) => row.id))
    dropped = rule.kind === 'only' ? over.filter((row) => !hits.has(row.id)) : fits.rows
  }
  const own = ruleWords({ ...ask, book: null }, of, filters)
  const name = (ask.book ? `On ${BOOK_NAME[ask.book]}: ${own[0]!.toLowerCase()}${own.slice(1)}` : own) + (ask.days ? `, ${scopeOf({ days: ask.days }, of.config)}` : '')
  const kept = [...days.keys()].sort()
  if (!kept.length) return { text: say(`${name}: I can’t tell.`, 'None of those days has every trade with its time and its result.') }
  if (!dropped.length) return { text: say(`${name}: nothing changes.`, `No trade of yours on ${count(kept.length, 'day')} goes against it.`) }
  const better = (some: readonly Taken[]): number => 0 - some.reduce((sum, row) => sum + (valueOf(row) ?? 0), 0)
  const all = better(dropped)
  const amount = (cents: number): string => valueText(cents, money.basis)
  const head = all === 0 ? `the same over ${count(kept.length, 'day')}` : `${amount(Math.abs(all)).replace(/^\+/, '')} ${all > 0 ? 'better' : 'worse'}${money.book ? ` in ${BOOK_NAME[money.book]}` : ''} over ${count(kept.length, 'day')}`
  const from = kept.length >= MIN_DAYS ? heldOutFrom(kept) : null
  const [early, late] = from ? [better(dropped.filter((row) => row.day < from)), better(dropped.filter((row) => row.day >= from))] : [0, 0]
  const n = from ? kept.indexOf(from) : 0
  const turned = all > 0 && late <= 0 ? (late === 0 ? '' : ', so it hasn’t held up') : ''
  const parts = from ? `${amount(early)} on the first ${n}, ${amount(late)} on the last ${kept.length - n}${turned}.` : ''
  const his = rule.kind === 'never' && of.limits.cutoff !== undefined && filters.clock?.from === of.limits.cutoff && filters.clock.to === 1440 ? 'It’s already your cutoff.' : ''
  return {
    text: say(
      `${name}: ${head}, ${count(dropped.length, 'trade')} skipped.`, parts, his, leftOpen(open),
      gone.length > 0 && `I left out ${count(gone.length, 'day')} I can’t put in order.`,
      !from && `Only ${count(kept.length, 'day')}, so it says little.`
    ),
    ...(ask.days || ask.book ? {} : onPage(rule))
  }
}
/** Fewer days than this are not split: a day or two at the end say nothing by themselves. */
const MIN_DAYS = 10
