/**
 * "What am I doing good?": up to three true things that speak for him, and never his total or a pat on the back.
 * First what beats luck (findings/level.ts), then plain counts of what he did and wrote himself, each with its
 * span. With nothing of either, that is the answer, and what it takes.
 */
import { CT } from '@shared/bias/clock'
import { addDays, journalClock } from '@shared/trades/time'
import type { DayKey } from '@shared/trades/types'
import { MIN_SAMPLE } from '../sample'
import { none, spanOf } from './figures'
import { capital, chosen, count, dateOf, dayWords, figuresOf, moneyIn, outside, say, type Of } from './say'
import { kindsOf, someOf } from './setupName'
import type { Taken } from './trades'
import type { Answer, Ask } from './types'
import { strongest } from './why'

const MOST = 3
/** This many in a row, or more than half of the last ten: fewer says nothing. */
const IN_A_ROW = 3
const LAST_DAYS = 10
/** Ticked kept at least this often, and broken at most once in six. */
const KEPT = 5
/** Tagged this often before, and never on at least this many trades he wrote up since. */
const TAGGED = 3
const CLEAN = 5

function greenDays(rows: readonly Taken[], of: Of): string {
  const money = moneyIn(of, rows)
  const byDay = new Map<DayKey, Taken[]>()
  for (const row of rows) byDay.set(row.day, [...(byDay.get(row.day) ?? []), row])
  // A day whose money is not known is no green one, and breaks a row.
  const made = [...byDay].sort(([a], [b]) => (a < b ? -1 : 1)).map(([, some]) => figuresOf(of, some, money).t.total ?? 0)
  const row = made.length - 1 - made.findLastIndex((cents) => cents <= 0)
  if (row >= IN_A_ROW) return `You made money on each of your last ${row} trading days.`
  const last = made.slice(-LAST_DAYS)
  const green = last.filter((cents) => cents > 0).length
  return last.length === LAST_DAYS && green * 2 > LAST_DAYS ? `${green} of your last ${LAST_DAYS} trading days made money.` : ''
}

function rulesKept(rows: readonly Taken[], { config, today }: Of): string {
  if (!config.profile.trackRules) return ''
  const ticks = new Map<string, { kept: number; broken: number; since: DayKey }>()
  for (const { day, entry } of rows)
    for (const { ruleId, answer } of entry?.data.rules ?? []) {
      if (answer !== 'followed' && answer !== 'broken') continue
      const rule = ticks.get(ruleId) ?? { kept: 0, broken: 0, since: day }
      ticks.set(ruleId, rule)
      rule[answer === 'followed' ? 'kept' : 'broken']++
    }
  const [top] = [...ticks]
    .filter(([id, { kept, broken }]) => kept >= KEPT && broken * 6 <= kept + broken && config.rules.some((rule) => rule.id === id))
    .sort(([, a], [, b]) => a.broken / (a.kept + a.broken) - b.broken / (b.kept + b.broken) || b.kept - a.kept)
  if (!top) return ''
  const [id, { kept, broken, since }] = top
  return `You marked “${config.rules.find((rule) => rule.id === id)!.text.trim()}” kept ${broken ? `${kept} of ${kept + broken} times` : `all ${kept} times`} since ${dateOf(since, today)}.`
}

/** A mistake he tagged again and again, and on none of the trades he wrote up since. */
function mistakeGone(rows: readonly Taken[], { config, today }: Of): string {
  const seen = new Map<string, { n: number; at: number }>()
  rows.forEach((row, at) => row.mistakes.forEach((id) => seen.set(id, { n: (seen.get(id)?.n ?? 0) + 1, at })))
  const gone = [...seen]
    // Only trades he wrote something on can lack the tag.
    .map(([id, { n, at }]) => ({ id, n, last: rows[at]!.day, since: rows.slice(at + 1).filter(({ day, tags, states, mistakes }) => day > rows[at]!.day && tags.length + states.length + mistakes.length > 0).length }))
    .filter(({ n, since }) => n >= TAGGED && since >= CLEAN)
    .sort((a, b) => b.since - a.since)[0]
  const name = gone && config.mistakes.find((item) => item.id === gone.id)?.name.trim()
  return name ? `You tagged ${name} ${gone.n} times up to ${dateOf(gone.last, today)}, and on none of the ${gone.since} trades you wrote up since.` : ''
}

/** A setup he let go again and again, and takes since. */
function nowTaken(rows: readonly Taken[], { passed, config, today }: Of): string {
  for (const kind of kindsOf(passed, config)) {
    if (!kind.telling || kind.rows.length < 2) continue
    const last = kind.rows.at(-1)!.day
    const since = kindsOf(rows.filter(({ day }) => day > last), config).find(({ id }) => id === kind.id)
    if (since && since.rows.length >= 2) return `You took ${someOf(kind.name, since.rows.length)} since ${dateOf(last, today)}. Before that you let go ${kind.rows.length}.`
  }
  return ''
}

function fewerLetGo({ passed, today, lines, now: at }: Of): string {
  const [from, before] = [addDays(today, -13), addDays(today, -27)]
  const now = passed.filter(({ day }) => day >= from).length
  const then = passed.filter(({ day }) => day >= before && day < from).length
  if (then - now < 2) return ''
  // Two weeks in which he wrote nothing down tell of none, and say nothing: he has to have written on about as many days as before.
  const wrote = new Set([...passed.map(({ day }) => day), ...lines(spanOf(before)[0], at + 1).map((line) => journalClock(line.at, CT).date)])
  const [lately, earlier] = [[...wrote].filter((day) => day >= from), [...wrote].filter((day) => day >= before && day < from)].map((some) => some.length) as [number, number]
  return lately >= 3 && lately * 4 >= earlier * 3 ? `You let go ${count(now, 'setup')} in the last 2 weeks, and ${then} in the 2 weeks before.` : ''
}

export function goodOf(ask: Ask, of: Of): Answer {
  const { rows } = chosen(ask, of)
  // His notes can speak for him before there is a trade.
  const less = ask.days ? '' : fewerLetGo(of)
  if (!of.taken.length && !of.told.length && !less) return { text: `Nothing I can say and mean yet. There’s no trade in your journal, and from ${MIN_SAMPLE} with a setup on them I can compare.` }
  if (!rows.length) return less ? { text: less } : { text: outside(ask.days, of) || none(ask, of).text }
  const said = [ask.days || ask.book ? '' : strongest(of), greenDays(rows, of), rulesKept(rows, of), mistakeGone(rows, of), ask.days ? '' : nowTaken(rows, of), less].filter(Boolean).slice(0, MOST)
  if (said.length) return { text: say(ask.days && `${capital(ask.days.from === ask.days.to ? dayWords(ask.days.from, of) : ask.days.label)}:`, ...said) }
  const tagged = rows.filter((row) => row.tags.length > 0).length
  if (tagged >= MIN_SAMPLE) return { text: `Nothing I can say and mean yet. ${tagged} of your trades have a setup on them, and none of it stands out from luck.` }
  return { text: `Nothing I can say and mean yet. ${tagged === 1 ? '1 of your trades has' : `${tagged || 'None'} of your trades have`} a setup on ${tagged === 1 ? 'it' : 'them'}; from ${MIN_SAMPLE} I can compare.` }
}
