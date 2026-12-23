/**
 * The setups he saw and did not take: how many, why, and how far they went, all in his own words. Never a
 * dollar and never a win rate: he was not in them, and he may write down only the ones that ran.
 */
import { mondayOf } from '@shared/trades/time'
import type { DayKey } from '@shared/trades/types'
import { capital, chosen, clockWords, count, lastOf, dayWords, didWords, letGo, listed, moneyIn, onDay, outside, partly, say, scopeFor, spelled, times, tradeWords, type Of } from './say'
import { named } from './days'
import { ruleFor } from './kept'
import { groupsBy } from './groups'
import { sideOf, thingsOf } from './scope'
import type { Passed } from './trades'
import { spanOf } from './figures'
import type { Answer, Ask, Axis } from './types'

const WHY: Readonly<Record<NonNullable<Passed['why']>, string>> = { fear: 'scared', froze: 'hesitated', doubt: 'not sure of it', choice: 'on purpose', noFill: 'never filled', neverCame: 'price never came', away: 'away from the screen' }
const isDay = (ask: Ask): boolean => !!ask.days && ask.days.from === ask.days.to
const points = (hundredths: number): string => String(hundredths / 100)
/** "the 9:33 short (on purpose)", "Wednesday’s 9:36 long (scared, went 12 points)". */
const told = (pass: Passed, of: Of, withDay: boolean): string => {
  const notes = [pass.why && WHY[pass.why], pass.ran !== null && `went ${points(pass.ran)} points`].filter(Boolean).join(', ')
  const name = pass.minute === null && withDay ? `${pass.side ? `the ${pass.side}` : 'a setup'} ${/\d/.test(dayWords(pass.day, of.today)) ? 'on ' : 'from '}${dayWords(pass.day, of.today)}` : tradeWords(pass, of, withDay)
  return name + (notes ? ` (${notes})` : '')
}
const SHOWN = 4
/** A pass this many minutes off may be the one he means. */
const NEAR = 20
const often = (n: number): string => (n ? times(n) : 'never')

/** "Why did I let the 9:24 short go", "how far did the 8:44 I skipped run": that one, in his own words. */
export function onePass(ask: Ask, of: Of): Answer {
  const { passed, taken: other, told: only } = named({ ...ask, taken: 'passed' }, of)
  const day = ask.trade?.day ?? (isDay(ask) ? ask.days!.from : null)
  // He did take it: only when it is of the day he means, never one of weeks ago at the same minute.
  const taken = other && (day !== null || ask.trade?.id !== undefined || other.day === of.today || other.day === of.taken.at(-1)!.day) ? other : undefined
  if (taken) return { text: say(`You took ${tradeWords(taken, of)}.`, `It ${didWords(taken, moneyIn(of, [taken])) || 'has no result yet'}.`), entry: taken.id }
  if (only) return { text: `You told me you took ${tradeWords({ day: only.data.day, minute: only.data.entryMin, side: only.data.direction, symbol: only.data.instrument }, of)}. It isn’t in your file, so I don’t count it.`, entry: only.id }
  if (!passed) {
    const apart = (pass: Passed): number => Math.abs((pass.minute! % 720) - (ask.trade!.minute! % 720))
    const near = of.passed.filter((pass) => pass.minute !== null && (day === null || pass.day === day) && (ask.trade!.minute === undefined || apart(pass) <= NEAR)).sort((a, b) => apart(a) - apart(b) || (a.day < b.day ? 1 : -1))[0]
    const asked = ask.trade!.minute === undefined ? 'one like that' : clockWords(ask.trade!.minute)
    return { text: say(`I have no ${asked} you passed on${day ? ` ${onDay(day, of.today)}` : ''}.`, near && `There’s ${tradeWords(near, of, near.day !== day)}.`) }
  }
  const reason = /\b(?:why|reason|stopped|kept|keep)\b/.test(ask.said)
  const after = passed.ran !== null ? `You wrote it went ${points(passed.ran)} points.` : reason ? '' : 'You didn’t write what it did after.'
  return { text: say(`You passed on ${tradeWords(passed, of)}${passed.why ? `, ${WHY[passed.why]}` : ''}.`, !passed.why && reason && 'You didn’t write why.', after, ask.measure === 'cost' && 'No dollars on trades you weren’t in.'), entry: passed.id }
}

export function passesOf(ask: Ask, of: Of): Answer {
  const away = outside(ask.days, of)
  if (away) return { text: away }
  // "The last 3 I passed on": those, and nothing before them.
  const all = lastOf(letGo(ask, of), ask.last)
  const theLast = ask.last !== null && Math.abs(ask.last) > 1 ? `the ${ask.last < 0 ? 'first' : 'last'} ` : ''
  const scope = { ...ask, taken: null, outcome: null, size: null, sleep: null, ended: null, held: null, order: null, nth: null, onward: null }
  // Not taken, so no trades: "0.79 setups", "setups after 10".
  const name = scopeFor({ ...ask, last: null }, of, scope).replace(/\btrades\b/, 'setups')
  if (ask.versus?.some((side) => side.taken)) {
    const took = chosen({ ...ask, versus: null }, of, { taken: null }).rows.length
    return { text: say(name && `${capital(name)}:`, `${name ? 'you' : 'You'} took ${took} and passed on ${all.length}.`, partly(ask.days, of)) }
  }
  if (ask.versus && all.length) {
    // "Do I skip more longs or shorts".
    const sides = ask.versus.map((side) => `${sideOf(side, of.config)} ${often(letGo({ ...ask, ...side, versus: null }, of).filter((pass) => all.includes(pass)).length)}`)
    return { text: say(`${capital(listed(sides))}, of ${theLast}${count(all.length, 'setup')} you passed on${name ? `, ${name}` : ''}.`, partly(ask.days, of)) }
  }
  // Words he looks for on them: "was it right to sit out CPI".
  const words = ask.about.map((word) => word.toLowerCase()).filter((word) => word.length > 1)
  const says = (pass: Passed): boolean => words.some((word) => new RegExp(String.raw`(?<![\w'])${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'i').test(pass.entry?.data.rawText ?? ''))
  let about = words.length ? all.filter(says) : all
  if (words.length) {
    // "Was it right to sit out CPI": the rule he goes by, and the ones of the days he wrote about it.
    const rule = ruleFor(words, of)
    if (!about.length) about = all.filter((pass) => of.lines(...spanOf(pass.day)).some((line) => words.some((word) => new RegExp(String.raw`(?<![\w'])${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'i').test(line.text))))
    if (rule) return { text: say(`Your rule says “${rule}”.`, about.length > 0 && about.length < 4 && `You passed on ${listed(about.map((pass) => told(pass, of, !isDay(ask))))}.`, about.length > 0 && about.every((pass) => pass.ran === null) && 'You didn’t write what it did after.') }
    if (!about.length && all.length) return { text: `I don’t see ${listed(words.map((word) => `“${word}”`))} on a setup you passed on.` }
  }
  const feared = ask.fear === 'fear' ? about.filter((pass) => pass.why === 'fear') : about
  if (!feared.length) {
    // "Was I scared today": neither on what he let go nor, by his own tag, on what he took.
    const day = isDay(ask) && name === ask.days!.label ? ` ${name}` : ''
    const tagged = ask.fear === 'fear' ? chosen({ ...ask, taken: null, last: null, state: 'fearful' }, of).rows.length : 0
    const onTaken = tagged > 0 && `You tagged ${tagged} of the trades you took ${of.config.states.find((state) => state.id === 'fearful')?.name.trim() ?? 'Fearful'}.`
    if (ask.fear === 'fear' && about.length) return { text: say(about.length === 1 ? `The one setup you passed on${day} doesn’t say you were scared.` : `None of the ${theLast ? 'last ' : ''}${about.length} setups you passed on${day} says you were scared.`, onTaken) }
    if (tagged > 0) return { text: say(onTaken, `You wrote down no setup you passed on${name ? `, ${name}` : ''}.`) }
  }
  if (!feared.length) return { text: say(`None that you wrote down${name ? `, ${name}` : ''}.`, took(ask, of), partly(ask.days, of)) }
  if (ask.axis && feared.length > 1) return byAxis(ask.axis, feared, name, of, theLast)

  const known = feared.filter((pass) => pass.ran !== null)
  const far = known.length ? `You wrote how far ${known.length === feared.length ? (known.length === 1 ? 'it' : 'they all') : `${known.length} of them`} went: ${listed(known.map((pass) => points(pass.ran!)))} points.` : `You didn’t write how far ${feared.length === 1 ? 'it' : 'any of them'} went.`
  const rest = feared.length - known.length
  if (ask.measure === 'cost') return { text: say(`${theLast ? `${capital(theLast)}${feared.length}` : spelled(feared.length)} ${feared.length === 1 ? 'setup' : 'setups'}${ask.fear === 'fear' ? ' you were scared of' : ''}${name ? `, ${name}` : ''}.`, far, 'No dollars on trades you weren’t in.') }
  if (ask.measure === 'ended' && feared.length > 1) return { text: say(name && `${capital(name)}:`, known.length ? `${known.length} of ${feared.length} ran, going by your own words: ${listed(known.map((pass) => points(pass.ran!)))} points.` : 'You didn’t write what any of them did after.', known.length > 0 && rest > 0 && `The other ${rest} you never said, so I don’t know.`) }
  // "What was the best setup I didn't take": the one that went the farthest, by his own words.
  if (/\b(?:best|biggest|farthest|furthest|most)\b/.test(ask.said) && !ask.axis && known.length > 1) {
    const most = Math.max(...known.map((pass) => pass.ran!))
    const farthest = known.filter((pass) => pass.ran === most).at(-1)!
    return { text: say(`The one that went the farthest${name ? `, ${name}` : ''}: ${tradeWords(farthest, of, !isDay(ask))}, ${points(most)} points by your own words.`, rest > 0 && `On ${rest} you didn’t say.`), entry: farthest.id }
  }
  if (feared.length === 1) return { text: say(`One${name ? `, ${name}` : ''}: ${told(feared[0]!, of, !isDay(ask))}.`, noWhy(ask, feared), known.length === 0 && 'You didn’t write what it did after.'), entry: feared[0]!.id }
  if (feared.length <= SHOWN) return { text: say(`${theLast ? `${capital(theLast)}${feared.length}` : spelled(feared.length)}${name ? (/^\S*\d|setups/.test(name) && !ask.days ? ` ${name}` : `, ${name}`) : ''}: ${listed(feared.map((pass) => told(pass, of, !isDay(ask))))}.`, noWhy(ask, feared), took(ask, of)) }
  const fear = feared.filter((pass) => pass.why === 'fear' || pass.why === 'froze')
  const week: DayKey = mondayOf(of.today)
  const lately = fear.filter((pass) => pass.day >= week).length
  const things = thingsOf(feared.length, scope, of.config).replace(/\btrade(s?)\b/, 'setup$1')
  return { text: say(theLast ? `${capital(theLast)}${things} you didn’t take:` : `You wrote down ${things} you didn’t take.`, fear.length > 0 && `${fear.length} ${fear.length === 1 ? 'was' : 'were'} scared or hesitating${lately > 0 && !ask.days ? `, ${lately} of them this week` : ''}.`, known.length > 0 && far, partly(ask.days, of)) }
}
/** "What did I skip and why": told beside each, or that he wrote none down. */
const noWhy = (ask: Ask, passes: readonly Passed[]): string => (/\b(?:why|reason|how come)\b/.test(ask.said) && passes.every((pass) => pass.why === null) ? 'You didn’t write why.' : '')
/** How many of that very setup he did take; '' when he named none. */
function took(ask: Ask, of: Of): string {
  if (!ask.tags.length) return ''
  const n = chosen(ask, of, { taken: null, outcome: null }).rows.length
  return n > 0 ? `You took ${n}.` : ''
}
/** What each has to say of it, for the line that says none of them does. */
const LACKS: Partial<Record<Axis, string>> = { setup: 'You named no setup on the ones you passed on.', side: 'You didn’t write long or short on the ones you passed on.', clock: 'You wrote no time on the ones you passed on.', market: 'You named no market on the ones you passed on.' }
/** "Which setups do I pass on most", "which side do I skip more", "when do I skip": counted by it. */
function byAxis(axis: Axis, passes: readonly Passed[], name: string, of: Of, theLast: string): Answer {
  const top = [...groupsBy(axis, passes, of)].sort((a, b) => b.rows.length - a.rows.length).slice(0, 3)
  if (!top.length) return { text: LACKS[axis] ?? 'Nothing you wrote on them tells.' }
  return { text: say(`${capital(listed(top.map((group) => `${group.name} ${often(group.rows.length)}`)))}, of ${theLast}${count(passes.length, 'setup')} you passed on${name ? `, ${name}` : ''}.`) }
}
