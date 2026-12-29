/**
 * How a day, a week or one trade of his went; what he gave back; how much he trades.
 *
 *   recapped   "how was today", "recap my week", "my last 5"      gaveBack  "how much did I give back"
 *   oneTrade   "how did the 9:21 long go", "my last loss"         habits    "am I overtrading"
 *   endings    "did that short get to target"                          clocked   "when did I stop today"
 *   between    "what happened between 9 and 10": his notes, trades and decisions in that stretch (notes/answers.ts)
 */
import { CT, ctParts } from '@shared/bias/clock'
import { pointsOf } from '@shared/trades/math'
import { journalClock, weekdayOf } from '@shared/trades/time'
import type { DayKey, Entry } from '@shared/trades/types'
import { price } from '../../trades/format'
import { valueText } from '../insights/model'
import { enough, rate } from '../sample'
import { wroteWords } from './byNotes'
import { bestAndWorst, bySleep, none, onDate, record, spanOf } from './figures'
import { amountWords, capital, chosen, clockWords, count, dayWords, didWords, figuresOf, inOne, leftOpen, letGo, listed, made, moneyIn, onDay, outside, partly, resultWords, say, scopeFor, spelled, sumOnTrades, sumWords, toldWords, tradeWords, under, wonWords, writtenOn, type Money, type Of } from './say'
import { limitRule } from './limits'
import { nthWord, scopeOf, thingsOf } from './scope'
import { minuteOf, writtenAt, pick, type Passed, type Taken, type Wrote } from './trades'
import type { Answer, Ask } from './types'
import { dayName, parseTimeWindow, sessionsOf } from '@shared/timeWindow'
import type { Told } from '../notes/told'
import { lastSession } from './when'

const isDay = (ask: Ask): boolean => !!ask.days && ask.days.from === ask.days.to
const daysOf = (rows: readonly Taken[]): number => new Set(rows.map((row) => row.day)).size
function byDays(rows: readonly Taken[]): Map<DayKey, Taken[]> {
  const days = new Map<DayKey, Taken[]>()
  for (const row of rows) days.set(row.day, [...(days.get(row.day) ?? []), row])
  return days
}
/** "The 8:39 short lost $55, the 8:53 short made $48." */
const each = (rows: readonly Taken[], of: Of, money: Money, withDay: boolean): string => `${capital(rows.map((row) => `${tradeWords(row, of, withDay)} ${didWords(row, money)}`.trim()).join(', '))}.`
/** "Passed on the 9:33 short.", "Passed on 4." */
const passedOn = (passes: readonly Passed[], of: Of, withDay: boolean): string => (passes.length === 0 ? '' : `Passed on ${passes.length > 2 ? passes.length : listed(inOne(passes.map((pass) => tradeWords(pass, of, withDay))))}.`)

/** "My last red day": which one it was, and how it went. */
export function lastDay(ask: Ask, of: Of): Answer {
  const { rows } = chosen({ ...ask, last: null, outcome: null }, of)
  const money = moneyIn(of, rows)
  const day = [...byDays(rows)].filter(([, some]) => {
    const sum = figuresOf(of, some, money).t.total ?? 0
    return ask.outcome === 'win' ? sum > 0 : sum < 0
  }).at(-1)?.[0]
  if (!day) return { text: `No ${ask.outcome === 'win' ? 'green' : 'red'} day ${scopeFor({ ...ask, last: null }, of, { ...ask, outcome: null }) || 'yet'}.` }
  const days = { from: day, to: day, label: dayName(day) }
  return { ...recapped({ ...ask, last: null, outcome: null, unit: 'trade', days }, of), names: { days } }
}
export function recapped(ask: Ask, of: Of): Answer {
  const away = outside(ask.days, of)
  if (away) return { text: away }
  const { rows } = chosen(ask, of)
  if (!rows.length) return none(ask, of)
  const figures = figuresOf(of, rows)
  const { t, money } = figures
  const day = isDay(ask) || daysOf(rows) === 1
  const won = rows.length > 3 ? `, ${t.wins} won${enough(t.decided) ? ` (${rate(t.wins, t.decided)})${t.flats > 0 ? `, ${t.flats} BE` : ''}` : ''}` : ''
  const head = under(scopeFor(ask, of), `${sumOnTrades(figures, rows.length)}${won}.`)
  const passes = ask.last === null ? passedOn(letGo(ask, of), of, !isDay(ask)) : ''
  if (rows.length < 4) return { text: say(head, each(rows, of, money, !isDay(ask)), passes, partly(ask.days, of)), ...(rows.length === 1 ? { entry: rows[0]!.id } : {}) }
  const [best, worst] = bestAndWorst(rows, of, money, day || ask.last !== null ? 'trade' : 'day')
  // One trade made it, and the rest gave it back.
  const top = [...rows].sort((a, b) => (made(b, money) ?? 0) - (made(a, money) ?? 0))[0]!
  const others = rows.filter((row) => row !== top)
  const alone = day && (made(top, money) ?? 0) > 0 && others.every((row) => (made(row, money) ?? 1) < 0)
  const rest = alone ? `The other ${others.length} lost ${amountWords(Math.abs(figuresOf(of, others, money).t.total ?? 0), money).replace(/^\+/, '')}.` : worst
  return { text: say(head, best, rest, passes, partly(ask.days, of)) }
}
/** At most this many trades are named one by one. */
const NAMED = 5
/** "Show me my losers this month", "which trades did I take today": which ones they are, the last three when there are many. */
export function listedOf(ask: Ask, of: Of): Answer {
  const away = outside(ask.days, of)
  if (away) return { text: away }
  const { rows, open } = chosen(ask, of)
  if (!rows.length) return none(ask, of)
  const figures = figuresOf(of, rows)
  // One of them is told as what he took then, so that he sees there was no other.
  if (rows.length === 1) return record(ask, of)
  const head = `${capital(ask.last === null ? thingsOf(rows.length, ask, of.config) : scopeFor(ask, of))}${sumWords(figures) ? `, ${sumWords(figures)} in all` : ''}.`
  const shown = rows.length > NAMED ? rows.slice(-3) : rows
  const names = each(shown, of, figures.money, !isDay(ask))
  return { text: say(head, rows.length > NAMED ? `The last three: ${names.replace(/^(?:The|Today|Yesterday)\b/, (word) => word.toLowerCase())}` : names, partly(ask.days, of), leftOpen(open)), counted: rows.map((row) => row.id) }
}

// ---------------------------------------------------------------- one trade

const sameClock = (minute: number | null, asked: number): boolean => minute !== null && minute % 720 === asked % 720
/** The trade he names by its time: on the day he names, else the last day he had one then. */
export function named(ask: Ask, of: Of): { taken?: Taken; passed?: Passed; told?: Entry; wrote?: Wrote; near?: Taken } {
  const { minute, side = ask.side ?? undefined, day, id } = ask.trade ?? {}
  if (id !== undefined) return { taken: of.taken.find((row) => row.id === id), passed: of.passed.find((pass) => pass.id === id), told: of.told.find((entry) => entry.id === id), wrote: of.wrote.find((row) => row.id === id) }
  const on = (one: { day: DayKey }): boolean => (day ? one.day === day : !ask.days || (one.day >= ask.days.from && one.day <= ask.days.to))
  // On Chicago's clock; of one he typed or wrote in a journal kept on another, the time as he wrote it finds it too.
  const typed = (one: { entry?: Entry | null; note?: Told | null }): number | null => (('seen' in one ? null : (one.entry ?? one.note?.entry))?.data.entryMin ?? null)
  const fits = (one: { day: DayKey; minute: number | null; side: string | null; entry?: Entry | null; note?: Told | null }): boolean => on(one) && (minute === undefined || sameClock(one.minute, minute) || sameClock(typed(one), minute)) && (side === undefined || one.side === side)
  if (minute === undefined) return { taken: chosen(ask, of).rows.filter(fits).at(-1) }
  const taken = of.taken.filter(fits).at(-1)
  // One his note tells of has the time he wrote it.
  const passed = of.passed.filter((pass) => fits({ ...pass, minute: pass.minute ?? writtenAt(pass) })).at(-1)
  if (passed && ask.taken === 'passed') return { passed }
  if (taken || passed) return !passed || (taken && taken.day >= passed.day) ? { taken } : { passed }
  const told = of.told.filter(({ data }) => fits({ day: data.day, minute: minuteOf(data, of.config.profile.timeZone), side: data.direction })).at(-1)
  if (told) return { told }
  // One he took that only a note tells of.
  const wrote = of.wrote.filter((row) => fits({ ...row, minute: row.minute ?? writtenAt(row) })).at(-1)
  if (wrote) return { wrote }
  const asked = day ?? (ask.days ? ask.days.to : of.today)
  const near = of.taken.filter((row) => row.day === asked && row.minute !== null).sort((a, b) => Math.abs((a.minute! % 720) - (minute % 720)) - Math.abs((b.minute! % 720) - (minute % 720)))[0]
  return { near }
}
/** "I have no 9:21 today. There’s the 9:24 long." */
export const noSuch = (ask: Ask, of: Of, near?: Taken | Passed): string => {
  const day = ask.trade?.day ?? (isDay(ask) ? ask.days!.from : null)
  return say(`I have no ${ask.trade?.minute === undefined ? 'such' : clockWords(ask.trade.minute)} ${ask.trade?.side ?? 'trade'}${day ? ` ${onDay(day, of)}` : ''}.`, near && `There’s ${tradeWords(near, of, near.day !== day)}.`)
}
const ENDED = { stop: 'It hit your stop.', target: 'It hit your target.', self: 'You closed it yourself.' } as const

/** "How many points was it", "where was my stop", "was it my first": that, or that the trade has no word of it. */
function asideOf(also: Ask['also'], row: Taken): string {
  const data = row.entry?.data
  if (also === 'points') {
    const went = data ? pointsOf(data) : null
    return went === null ? 'I don’t have its prices.' : `${went < 0 ? '−' : went > 0 ? '+' : ''}${String(Math.abs(went) / 100)} points.`
  }
  if (also === 'fees') return typeof row.seen.fees === 'number' ? `${valueText(-Math.abs(row.seen.fees), 'net')} in fees.` : 'I don’t have its fees.'
  if (also === 'order') return row.nth === null ? 'I can’t tell its place in the day.' : `It was your ${nthWord(row.nth)} trade that day.`
  if (also !== 'stop') return ''
  const [stop, target] = [data?.stopPrice ?? null, data?.targetPrice ?? null]
  return stop === null && target === null ? 'You gave me no stop or target on it.' : `${stop === null ? 'You gave me no stop' : `Your stop was ${price(stop)}`}${target === null ? '' : `, your target ${stop === null ? 'was ' : ''}${price(target)}`}.`
}

export function oneTrade(ask: Ask, of: Of): Answer {
  const { taken, passed, told, wrote, near } = named(ask, of)
  if (wrote) return { text: wroteWords(wrote, of), entry: wrote.id }
  if (passed) return { text: say(`You passed on ${tradeWords(passed, of)}.`, passed.ran !== null ? `You wrote it went ${passed.ran / 100} points.` : passed.against !== null && `You wrote it went ${passed.against / 100} points the other way.`), entry: passed.id }
  if (told) return { text: `You told me about ${toldWords(told, of)}, but it isn’t in your file, so I don’t count it.`, entry: told.id }
  if (!taken) return { text: ask.trade?.minute === undefined ? none(ask, of).text : noSuch(ask, of, near) }
  const money = moneyIn(of, [taken])
  const data = taken.entry?.data
  const it = capital(tradeWords(taken, of))
  // "How long was I in the 9:26", "what size was the 9:28": that, and nothing else of it.
  if (ask.want === 'hold') return { text: taken.held === null ? `${it}: I don’t have the time you got out.` : `${it}: ${Math.round(taken.held) < 1 ? 'under a minute' : count(Math.round(taken.held), 'minute')}, out at ${clockWords(outAt(taken))}.`, entry: taken.id }
  if (ask.want === 'size') return { text: taken.contracts === null ? `${it}: I don’t have its size.` : `${it}: ${taken.contracts}${taken.symbol ? ` ${taken.symbol}` : count(taken.contracts, 'contract').replace(/^\d+/, '')}.`, entry: taken.id }
  const prices = data && data.entryPrice !== null && data.exitPrice !== null ? `in ${price(data.entryPrice)}, out ${price(data.exitPrice)}, ` : ''
  const held = taken.held === null ? '' : ` in ${Math.round(taken.held) < 1 ? 'under a minute' : count(Math.round(taken.held), 'minute')}`
  // "When was I last stopped out": the last one that lost, and named so.
  const last = ask.last === 1 && ask.outcome ? `Your last ${ask.outcome === 'win' ? 'win' : ask.outcome === 'loss' ? 'loss' : 'breakeven'}, ` : ''
  // "Why was it a loser": what it did, and what he tagged on it himself. Q has no reason of its own.
  const why = (ask.want === 'why' || ask.also) && writtenOn([taken], ask.also ?? 'why', of)
  const ended = taken.ended ? ENDED[taken.ended] : ask.also === 'ended' && 'You gave me no stop or target on it, so I can’t say how it ended.'
  return { text: say(`${last}${last ? tradeWords(taken, of) : it}: ${prices}${didWords(taken, money) || 'no result yet'}${held}.`, asideOf(ask.also ?? (ask.measure === 'points' || ask.measure === 'fees' ? ask.measure : null), taken), ended, why), entry: taken.id }
}

/** "Did that short get to target": how each one ended, as far as the stop and the target he gave tell. */
export function endings(ask: Ask, of: Of): Answer {
  const away = outside(ask.days, of)
  if (away) return { text: away }
  const rows = ask.trade ? [named(ask, of).taken].filter((row) => !!row) : chosen(ask, of).rows
  if (!rows.length) return ask.trade ? { text: noSuch(ask, of, named(ask, of).near) } : none(ask, of)
  const target = rows.filter((row) => row.entry?.data.targetPrice != null).length
  const noTarget = target === 0 && `You gave me no target, so I can’t say ${rows.length === 1 ? 'it' : 'they'} hit one.`
  if (rows.length < 4) {
    const how = (row: Taken): string => {
      const out = row.entry?.data.exitPrice
      return `${capital(tradeWords(row, of, !isDay(ask)))} ${row.ended === 'stop' ? 'hit your stop' : row.ended === 'target' ? 'hit your target' : `you closed yourself${out ? ` at ${price(out)}` : ''}`}.`
    }
    return { text: say(rows.length > 1 && `${spelled(rows.length)} ${thingsOf(rows.length, ask, of.config).replace(/^\d+ /, '')}.`, ...rows.map(how), noTarget), ...(rows.length === 1 ? { entry: rows[0]!.id } : {}) }
  }
  const by = (ended: Taken['ended']): number => rows.filter((row) => row.ended === ended).length
  if (by(null) === rows.length) return { text: under(scopeFor(ask, of), 'you gave me no stop and no target on these, so I can’t say.') }
  const parts = [by('target') > 0 && `${by('target')} hit your target`, by('stop') > 0 && `${by('stop')} hit your stop`, by('self') > 0 && `${by('self')} you closed yourself`].filter((part): part is string => !!part)
  return { text: say(under(scopeFor(ask, of), `${listed(parts) || 'I have no stop or target for these'}.`), parts.length > 0 && by(null) > 0 && `${by(null)} have no stop or target written.`, noTarget) }
}

/** The minute on the Chicago clock a trade went out. */
const outAt = (row: Taken): number | null => (row.seen.end === null ? null : journalClock(row.seen.end, CT).minutes)
/** When he began and when he stopped. */
export function clocked(ask: Ask, of: Of): Answer {
  const away = outside(ask.days, of)
  if (away) return { text: away }
  const { rows } = chosen(ask, of)
  if (!rows.length) return none(ask, of)
  const byDay = byDays(rows)
  const middle = (values: number[]): number | null => (values.length ? values.sort((a, b) => a - b)[Math.floor((values.length - 1) / 2)]! : null)
  const firsts = [...byDay.values()].flatMap((day) => day.map((row) => row.minute).filter((minute) => minute !== null).slice(0, 1))
  const lasts = [...byDay.values()].flatMap((day) => day.map(outAt).filter((minute) => minute !== null).slice(-1))
  if (!firsts.length) return { text: under(scopeFor(ask, of), 'I don’t have the times of these.') }
  const [first, last] = [clockWords(middle(firsts)), clockWords(middle(lasts))]
  if (byDay.size === 1) return { text: under(scopeFor(ask, of), `first in at ${first}${last ? `, last out at ${last}` : ''}.`) }
  return { text: under(scopeFor(ask, of), `usually first in by ${first}${last ? ` and last out by ${last}` : ''}, over ${count(byDay.size, 'day')}.`) }
}

// ---------------------------------------------------------------- given back

interface Fall {
  day: DayKey
  peak: number
  at: number | null
  end: number
  after: Taken[]
}
/** His closed trades of one day: the highest they stood, and where they ended. */
function fallOf(day: DayKey, rows: readonly Taken[], money: Money): Fall {
  const ordered = [...rows].sort((a, b) => (a.seen.end ?? 0) - (b.seen.end ?? 0))
  let [sum, peak, at] = [0, 0, -1]
  ordered.forEach((row, n) => {
    sum += made(row, money) ?? 0
    if (sum > peak) [peak, at] = [sum, n]
  })
  return { day, peak, at: at < 0 ? null : outAt(ordered[at]!), end: sum, after: ordered.slice(at + 1).filter((row) => (made(row, money) ?? 0) < 0) }
}
/** He asks what he gave back, and not how high he stood. */
const GAVE = /\b(?:g[ai]ve|gives?|given|giving|keep|kept|round ?tripp?\w*|leave|left|leaving|table|off (?:my|the) high)\b/
export function gaveBack(ask: Ask, of: Of): Answer {
  const away = outside(ask.days, of)
  if (away) return { text: away }
  const { rows } = chosen(ask, of)
  if (!rows.length) return none(ask, of)
  const money = moneyIn(of, rows)
  const flat = (cents: number): string => valueText(cents, money.basis).replace(/^\+/, '')
  const falls = [...byDays(rows)].map(([day, own]) => fallOf(day, own, money))
  if (falls.length === 1) {
    const { peak, at, end, after, day } = falls[0]!
    // "Was I up at any point today": the high of his day, before what came of it.
    if (!GAVE.test(ask.said)) {
      const on = capital(isDay(ask) ? scopeFor({ ...ask, clock: null }, of) : onDay(day, of).replace(/^on /, ''))
      if (peak <= 0) return { text: `${on}: never up on closed trades, ${valueText(end, money.basis)} at the end.` }
      return { text: `${on}: up ${flat(peak)} at the most${at === null ? '' : `, at ${clockWords(at)}`}, on closed trades. ${end >= peak ? 'You ended there.' : `You ended ${valueText(end, money.basis)}.`}` }
    }
    const when = isDay(ask) ? '' : `${capital(dayWords(day, of))}: `
    if (peak <= 0) return { text: `${when}Nothing: you were never up on closed trades.`.replace(/: N/, ': n') }
    if (end >= peak) return { text: `${when}Nothing. You ended at your high, ${valueText(end, money.basis)}.`.replace(/: N/, ': n') }
    const by = after.length === 0 ? '' : `${capital(listed(after.slice(0, 3).map((row) => tradeWords(row, of, false))))} did it.`
    return { text: `${when}${flat(peak - end)}. You were up ${flat(peak)}${at === null ? '' : ` at ${clockWords(at)}`} and ended ${valueText(end, money.basis)}. ${after.length > 3 ? '' : by}`.trim() }
  }
  if (!GAVE.test(ask.said)) {
    const up = falls.filter((fall) => fall.peak > 0)
    if (!up.length) return { text: under(scopeOf(ask, of.config), 'never up on closed trades.') }
    const high = [...up].sort((a, b) => b.peak - a.peak)[0]!
    return { text: under(scopeOf(ask, of.config), `up at some point on ${up.length} of ${falls.length} days, on closed trades. The most was ${flat(high.peak)} ${onDay(high.day, of)}.`) }
  }
  const gave = falls.filter((fall) => fall.peak > fall.end && fall.peak > 0).sort((a, b) => b.peak - b.end - (a.peak - a.end))
  const scope = scopeOf(ask, of.config)
  if (!gave.length) return { text: under(scope, 'nothing, on closed trades.') }
  const most = gave[0]!
  return { text: under(scope, `${flat(gave.reduce((sum, fall) => sum + fall.peak - fall.end, 0))} given back on ${gave.length} of ${falls.length} days, from each day’s high on closed trades. The most was ${flat(most.peak - most.end)} ${onDay(most.day, of)}.`) }
}

// ---------------------------------------------------------------- habits

const round = (n: number): string => (n >= 10 ? String(Math.round(n)) : String(Math.round(n * 2) / 2))
const NTH = ['', 'first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth']
const PLURAL = ['Sundays', 'Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays']

export function habits(ask: Ask, of: Of): Answer {
  const away = outside(ask.days, of)
  if (away) return { text: away }
  if (ask.sleep) return bySleep(ask, of)
  if ((ask.mistake && ask.mistake !== 'overtraded') || ask.state) return tagged(ask, of)
  const own = { ...ask, mistake: null }
  const { rows } = chosen(own, of)
  if (!rows.length) return none(own, of)
  const days = daysOf(rows)
  const scope = scopeFor(own, of)
  const { max } = of.limits
  if (isDay(ask)) {
    // One day beside the others: "did I overtrade today".
    const others = chosen(own, of, { days: null }).rows.filter((row) => row.day !== rows[0]!.day)
    const past = max ? (rows.length > max ? `, past your max of ${max}` : `, your max is ${max}`) : ''
    const rule = max ? '' : limitRule('trades', of)
    return { text: say(`${count(rows.length, 'trade')} ${onDay(rows[0]!.day, of)}${past}.`, others.length > 0 && `Other days about ${round(others.length / daysOf(others))}.`, rule && `Your rule says “${rule}”.`) }
  }
  const perDay = [...byDays(rows).values()].map((day) => day.length)
  // Past his own limit: of every trade that day, not only of the ones he asks about.
  const over = max ? [...new Set(rows.map((row) => row.day))].filter((day) => of.taken.filter((row) => row.day === day).length > max).length : 0
  const head = under(scope, `${count(rows.length, 'trade')} on ${count(days, 'day')}, about ${round(rows.length / days)} a day.`)
  const rest = ask.weekday === null ? '' : besideDays(ask, of)
  if (!max) {
    const rule = limitRule('trades', of)
    return { text: say(head, rest || (days > 1 && `The most was ${Math.max(...perDay)} in a day.`), rule && `Your rule says “${rule}”.`) }
  }
  const past = pick(of.taken, { ...own, order: 'later', nth: max + 1, onward: true }, of.usual).rows
  return { text: say(`${scope ? `${capital(scope)}: past` : 'Past'} your max of ${max} on ${over} of ${count(days, 'day')}.`, scope ? `${count(rows.length, 'trade')}, about ${round(rows.length / days)} a day.` : '', rest, past.length > 0 && `From the ${NTH[max + 1] ?? `${max + 1}th`} trade on: ${resultWords(figuresOf(of, past))}.`) }
}
/** The other days of the week, beside the one he asks about. */
function besideDays(ask: Ask, of: Of): string {
  const mine = chosen(ask, of, { mistake: null }).rows
  const other = chosen(ask, of, { mistake: null, weekday: null }).rows.filter((row) => weekdayOf(row.day) !== ask.weekday)
  if (!other.length) return ''
  const money = moneyIn(of, [...other, ...mine])
  return `Other days about ${round(other.length / daysOf(other))}. ${PLURAL[ask.weekday!]} ${sumWords(figuresOf(of, mine, money))}, the rest ${sumWords(figuresOf(of, other, money))}.`
}
/** "Am I cutting winners", "do I chase": as often as he tagged it. */
function tagged(ask: Ask, of: Of): Answer {
  const list = ask.mistake ? of.config.mistakes : of.config.states
  const id = ask.mistake ?? ask.state!
  const name = list.find((item) => item.id === id)?.name.trim() ?? id
  // "Do I chase when I'm scared": out of the ones he tagged so.
  const all = ask.mistake ? { mistake: null } : { state: null }
  const over = chosen(ask, of, all).rows
  const { rows } = chosen(ask, of)
  const scope = scopeFor({ ...ask, ...all }, of)
  if (!over.length) return none({ ...ask, ...all }, of)
  // Only a winner can be cut early.
  const winners = id === 'cut-early'
  const some = winners ? over.filter((row) => row.outcome === 'win') : over
  const what = `${some.length} ${winners ? 'winners' : 'trades'}`
  if (!rows.length) return { text: some.length < 2 ? under(scope, 'not that you tagged.') : under(scope || 'Not that you tagged', `none of your ${what} is marked ${name}.`) }
  const mine = rows.filter((row) => some.includes(row))
  return { text: say(under(scope, `${mine.length < 13 ? spelled(mine.length).toLowerCase() : mine.length} of your ${what} ${mine.length === 1 ? 'is' : 'are'} tagged ${name}, the last ${onDay(rows.at(-1)!.day, of)}.`), !winners && `${capital(resultWords(figuresOf(of, rows)))}.`) }
}

// ---------------------------------------------------------------- a stretch of the clock

/** What he wrote, traded and decided between two times of one day: the card lists it (notes/answers.ts). */
export async function between(ask: Ask, of: Of): Promise<Answer> {
  // What he wrote stands on the date he wrote it; what he traded on a day with no market, on the last one with it.
  const date = ctParts(of.now).day
  const wrote = ask.want === 'quote' && ask.days?.written
  const day = wrote && of.lines(...spanOf(wrote)).length ? wrote : (ask.days?.from ?? (ask.want === 'quote' ? date : lastSession(date)))
  const { from, to, label } = ask.clock!
  const { timelineAnswer } = await import('../notes/answers')
  const [start, end] = [onDate(day, from), onDate(day, to)]
  // "Between 9:30 and 10:15", read the same by the words themselves: named as every stretch of a day is.
  const said = parseTimeWindow(of.asked, of.now, CT, sessionsOf(of.config.windows, of.config.profile.timeZone, of.now))
  const name = said && !('problem' in said) && said.from === start && said.to === end ? said.label : ask.days?.part ? capital(ask.days.label) : `${capital(dayWords(day, of))}${label ? `, ${label}` : ''}`
  const { text, timeline } = await timelineAnswer({ from: start, to: end, day, zone: CT, label: name, asked: '' })
  return { text, timeline }
}
