/**
 * The setups he saw and did not take, his journal's and his notes': how many, which ones again and again, why, and
 * how far they went, all in his own words. Never a dollar and never a win rate: he was not in them, and he may write
 * down only the ones that ran.
 */
import { CT } from '@shared/bias/clock'
import { BOOK_NAME } from '@shared/trades/book'
import { addDays, momentOf } from '@shared/trades/time'
import type { DayKey } from '@shared/trades/types'
import { capital, chosen, clockWords, count, dateOf, inOne, lastOf, dayWords, didWords, letGo, listed, moneyIn, onDay, outside, partly as partlyOf, say, scopeFor, spelled, times, toldWords, tradeWords, WHY_WORDS, type Of } from './say'
import { gaveBack, named } from './days'
import { ruleFor } from './kept'
import { groupsBy } from './groups'
import { scopeOf, sideOf, thingsOf } from './scope'
import { kindsOf, someOf, type Kind } from './setupName'
import { saysWhy, writtenAt, type Passed } from './trades'
import { howMany, takenByNotes } from './byNotes'
import { spanOf } from './figures'
import type { Answer, Ask, Axis, Filters } from './types'
import { lastSession } from './when'

const isDay = (ask: Ask): boolean => !!ask.days && ask.days.from === ask.days.to
const points = (hundredths: number): string => String(hundredths / 100)
/** "the 9:33 short (on purpose)", "Wednesday’s 9:36 long (London low sweep, scared, went 12 points)". */
const told = (pass: Passed, of: Of, withDay: boolean): string => {
  const wrote = writtenAt(pass)
  const kind = kindsOf([pass], of.config).find(({ telling }) => telling > 0)
  const notes = [pass.minute === null && wrote !== null && `written ${clockWords(wrote)}`, kind?.name, pass.why && WHY_WORDS[pass.why], pass.ran !== null ? `went ${points(pass.ran)} points` : pass.against !== null && `went ${points(pass.against)} points the other way`].filter(Boolean).join(', ')
  const name = pass.minute === null && withDay ? `${pass.side ? `the ${pass.side}` : 'a setup'} ${/\d/.test(dayWords(pass.day, of)) ? 'on ' : 'from '}${dayWords(pass.day, of)}` : tradeWords(pass, of, withDay)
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
  if (only) return { text: `You told me you took ${toldWords(only, of)}. It isn’t in your file, so I don’t count it.`, entry: only.id }
  if (!passed) {
    const apart = (pass: Passed): number => Math.abs((pass.minute! % 720) - (ask.trade!.minute! % 720))
    const near = of.passed.filter((pass) => pass.minute !== null && (day === null || pass.day === day) && (ask.trade!.minute === undefined || apart(pass) <= NEAR)).sort((a, b) => apart(a) - apart(b) || (a.day < b.day ? 1 : -1))[0]
    const asked = ask.trade!.minute === undefined ? 'one like that' : clockWords(ask.trade!.minute)
    return { text: say(`I have no ${asked} you passed on${day ? ` ${onDay(day, of)}` : ''}.`, near && `There’s ${tradeWords(near, of, near.day !== day)}.`) }
  }
  const reason = /\b(?:why|reason|stopped|kept|keep)\b/.test(ask.said)
  const after = passed.ran !== null ? `You wrote it went ${points(passed.ran)} points.` : passed.against !== null ? `You wrote it went ${points(passed.against)} points the other way.` : reason ? '' : 'You didn’t write what it did after.'
  return { text: say(`You passed on ${tradeWords(passed, of)}${passed.why ? `, ${WHY_WORDS[passed.why]}` : ''}.`, !passed.why && reason && 'I found no reason in your words.', after, ask.measure === 'cost' && 'No dollars on trades you weren’t in.'), entry: passed.id }
}

/** With no days named he means lately, when there is enough of it. */
const LATELY = 30
const ENOUGH = 3
/** "7 setups in the last 30 days": Q's own span, said as one. */
const within = (name: string): string => name.replace(/(?<!in )(?=the last \d+ days\b)/, 'in ')
const lately = (today: DayKey): NonNullable<Ask['days']> => ({ from: addDays(today, 1 - LATELY), to: today, label: `the last ${LATELY} days` })

export function passesOf(asked: Ask, of: Of): Answer {
  // His notes may tell of one before his journal's first day, and with no trade in it at all.
  const starts = [of.starts, of.passed[0]?.day].filter((day): day is DayKey => !!day).sort()[0]
  const away = starts ? outside(asked.days, { ...of, starts, wrote: [] }) : ''
  if (away) return { text: starts === of.starts ? away : away.replace(/Your journal starts/, 'The first one you wrote down is from') }
  if (asked.versus?.[0].days) return spansBeside(asked, of, starts ?? null)
  const recent = !asked.days && !asked.allTime && asked.last === null && !asked.about.length && !asked.versus?.some((side) => side.taken) ? { ...asked, days: lately(of.today) } : null
  const ask = recent && letGo(recent, of).length >= ENOUGH ? recent : asked
  // "The last 30 days" is Q's own span: that his journal is younger is no news then.
  const partly = ask === asked ? partlyOf(ask.days, { ...of, starts: starts ?? null }) : ''
  // Scared is one thing and hesitating another: each by his own word for it. "Why do I hesitate" is about all of them.
  const askedWhy = /\b(?:why|reasons?|how come)\b/.test(ask.said)
  const fear = ask.fear === 'froze' && askedWhy ? null : ask.fear
  // "The last 3 I passed on": those, and nothing before them. "The last time I froze": the last of those he froze on.
  const all = lastOf(letGo(ask, of).filter((pass) => ask.last !== 1 || !fear || saysWhy(pass, fear)), ask.last)
  const theLast = ask.last !== null && Math.abs(ask.last) > 1 ? `the ${ask.last < 0 ? 'first' : 'last'} ` : ''
  const scope = { ...ask, taken: null, outcome: null, size: null, sleep: null, ended: null, held: null, order: null, nth: null, onward: null }
  // Not taken, so no trades: "0.79 setups", "setups after 10".
  let name = within(scopeFor({ ...ask, last: null }, of, scope).replace(/\btrades\b/, 'setups'))
  if (ask.versus?.some((side) => side.taken)) {
    const either = { ...ask, versus: null }
    const mine = chosen(either, of, { taken: null }).rows.length
    const told = howMany(takenByNotes({ ...either, taken: null }, of))
    if (of.starts === null && told) return { text: say(name && `${capital(name)}:`, `${name ? 'by' : 'By'} your notes you took ${told} and passed on ${all.length}.`) }
    if (mine || told || all.length || of.starts !== null) return { text: say(name && `${capital(name)}:`, `${name ? 'you' : 'You'} took ${mine} and passed on ${all.length}.`, told > 0 && `Your notes tell of ${told} more you took.`, partly) }
  }
  const both = fear ? all.filter((pass) => saysWhy(pass, fear)) : all
  if (ask.versus && both.length) {
    // "Do I skip more longs or shorts"; "do I hesitate more on longs or shorts": of the ones he hesitated on.
    const sides = ask.versus.map((side) => `${sideOf(side, of.config)} ${often(letGo({ ...ask, ...side, versus: null }, of).filter((pass) => both.includes(pass)).length)}`)
    return { text: say(`${capital(listed(sides))}, of ${theLast}${count(both.length, 'setup')} you ${fear === 'froze' ? 'hesitated on' : fear ? 'were scared of' : 'passed on'}${name ? `, ${name}` : ''}.`, partly) }
  }
  // Words he looks for on them: "was it right to sit out CPI".
  const words = ask.about.map((word) => word.toLowerCase()).filter((word) => word.length > 1)
  const says = (pass: Passed): boolean => words.some((word) => new RegExp(String.raw`(?<![\w'])${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'i').test(pass.entry?.data.rawText ?? ''))
  let about = words.length ? all.filter(says) : all
  if (words.length) {
    // "Was it right to sit out CPI": the rule he goes by, and the ones of the days he wrote about it.
    const rule = ruleFor(words, of)
    if (!about.length) about = all.filter((pass) => of.lines(...spanOf(pass.day)).some((line) => words.some((word) => new RegExp(String.raw`(?<![\w'])${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'i').test(line.text))))
    if (rule) return { text: say(`Your rule says “${rule}”.`, about.length > 0 && about.length < 4 && `You passed on ${listed(eachOf(about, of, ask))}.`, about.length > 0 && about.every(untold) && 'You didn’t write what it did after.') }
    if (!about.length && all.length) return { text: `I don’t see ${listed(words.map((word) => `“${word}”`))} on a setup you passed on.` }
  }
  const feared = fear ? about.filter((pass) => saysWhy(pass, fear)) : about
  if (!feared.length) {
    // "Was I scared today": neither on what he let go nor, by his own tag, on what he took.
    const among = !name ? '' : ask.days && name.replace(/^(?:in|on) /, '') === ask.days.label ? ` ${name}` : `, ${name},`
    const state = fear === 'froze' ? 'hesitant' : 'fearful'
    const tagged = fear ? chosen({ ...ask, taken: null, last: null, state }, of).rows.length : 0
    const onTaken = tagged > 0 && `You tagged ${tagged} of the trades you took ${of.config.states.find(({ id }) => id === state)?.name.trim() ?? capital(state)}.`
    const others = ask.last === 1 ? letGo({ ...ask, last: null }, of).length : about.length
    const were = fear === 'froze' ? 'you hesitated' : 'you were scared'
    if (fear && others) return { text: say(others === 1 ? `The one setup you passed on${among} doesn’t say ${were}.` : `None of the ${theLast ? 'last ' : ''}${others} setups you passed on${among} says ${were}.`, onTaken) }
    if (tagged > 0) return { text: say(onTaken, `You wrote down no setup you passed on${name ? `, ${name}` : ''}.`) }
  }
  if (!feared.length) {
    // Nothing anywhere yet: where Q would have it from.
    if (LEFT_MONEY.test(ask.said) && of.taken.length) return gaveBack({ ...asked, want: 'giveback', taken: null, measure: null }, of)
    if (!of.passed.length) return { text: say(noneOf(scope, name, of), took(ask, of), 'I count them from your journal, and from your notes with the q on.') }
    return { text: say(noneOf(scope, name, of), took(ask, of), partly) }
  }
  const shown = cardOf(feared, of)
  // One of his notes is on neither calendar: counted whichever he names, and said so.
  const noted = ask.book ? feared.filter(({ note }) => note).length : 0
  const logged = feared.length - noted
  const books = noted > 0 && ask.book ? `${logged ? `${logged} logged on ${BOOK_NAME[ask.book]}` : `None logged on ${BOOK_NAME[ask.book]}`}, ${noted} in your notes, on neither calendar.` : ''
  if (books) name = within(scopeFor({ ...ask, last: null }, of, { ...scope, book: null }).replace(/\btrades\b/, 'setups'))
  if (ask.axis && feared.length > 1) return { ...byAxis(ask.axis, feared, name, of, theLast), ...shown }

  const known = feared.filter((pass) => pass.ran !== null)
  const far = farWords(feared)
  const rest = feared.filter(untold).length
  if (fear && theLast) return { text: say(`You ${fear === 'froze' ? 'hesitated' : 'were scared'} on ${feared.length} of ${theLast}${count(about.length, 'setup')} you passed on${name ? `, ${name}` : ''}.`, far, ask.measure === 'cost' && 'No dollars on trades you weren’t in.'), ...shown }
  if (MAIN_REASON.test(ask.said) && feared.length > 1) return { text: say(mainReason(feared), books), ...shown }
  // "How much money did I leave on the table": no dollars on what he wasn't in; how many ran, and how far, by his own words.
  if (ask.measure === 'cost' && LEFT_MONEY.test(ask.said)) {
    const them = within(thingsOf(feared.length, books ? { ...scope, book: null } : scope, of.config).replace(/\btrade(s?)\b/, 'setup$1'))
    return { text: say('You weren’t in them, so no dollars.', known.length ? `By your own words ${known.length} of ${them} ran ${ranWords(known)} points.` : rest === feared.length ? `You let go ${them} and didn’t write how far ${feared.length === 1 ? 'it' : 'any of them'} went.` : `You let go ${them}.`, !known.length && rest < feared.length ? far : otherWay(feared), books), ...shown }
  }
  // "What have I been leaving on the table" asks which ones; only "what did it cost me" asks for money.
  if (ask.measure === 'cost' && (!/\bon the table\b/.test(ask.said) || /\bcost|\bhow much\b/.test(ask.said))) return { text: say(`${theLast ? `${capital(theLast)}${feared.length}` : spelled(feared.length)} ${feared.length === 1 ? 'setup' : 'setups'}${fear === 'fear' ? ' you were scared of' : fear ? ' you hesitated on' : ''}${name ? `, ${name}` : ''}.`, far, 'No dollars on trades you weren’t in.'), ...shown }
  const farthest = FARTHEST.test(ask.said)
  if (farthest && !known.length && feared.length > 1) return { text: say(far, books), ...shown }
  if (ask.measure === 'ended' && feared.length > 1 && !(farthest && known.length)) return { text: say(name && `${capital(name)}:`, known.length ? `${known.length} of ${feared.length} ran, going by your own words: ${ranWords(known)} points.` : rest === feared.length ? 'You didn’t write what any of them did after.' : far, known.length > 0 && otherWay(feared), rest > 0 && rest < feared.length && `The other ${rest} you never said, so I don’t know.`), ...shown }
  // "What was the best setup I didn't take": the one that went the farthest, by his own words.
  if ((farthest ? feared.length > 1 : known.length > 1 && /\b(?:best|most)\b/.test(ask.said)) && !ask.axis) {
    const most = Math.max(...known.map((pass) => pass.ran!))
    const one = known.filter((pass) => pass.ran === most).at(-1)!
    return { text: say(`The one that went the farthest${name ? `, ${name}` : ''}: ${tradeWords(one, of, !isDay(ask))}, ${points(most)} points by your own words.`, rest > 0 && `On ${rest} you didn’t say.`), entry: one.id }
  }
  // "How many times did I hesitate this month": how many, first of all.
  if (HOW_OFTEN.test(ask.said)) {
    const head = `${capital(times(feared.length))}${name ? ` ${/^(?:\S*\d|\S.*\b(?:setups|longs|shorts)\b|longs|shorts|setups)/.test(name) ? 'on ' : ''}${name}` : ''}`
    if (feared.length >= ENOUGH) return { text: say(`${head}.`, setupsOf(feared, of, ask), books, partly), ...shown }
    return { text: say(`${head}: ${listed(eachOf(feared, of, ask))}.`, books, partly), ...shown, ...(feared.length === 1 ? { entry: feared[0]!.id } : {}) }
  }
  // "When did I last miss a long": that one, by its day.
  const which = ask.last === 1 && feared.length === 1 && capital(told(feared[0]!, of, !isDay(ask)))
  if (feared.length === 1) return { text: say(`${which || `One${name ? (/\b(?:setups|longs|shorts)\b/.test(name) ? ` ${name.replace(/\b(setup|long|short)s\b/, '$1')}` : `, ${placed(name)}`) : ''}: ${told(feared[0]!, of, !isDay(ask))}`}.`, books, noWhy(ask, feared), rest > 0 && 'You didn’t write what it did after.'), entry: feared[0]!.id }
  // A few of the days he names are told by name; else what they have in common is what he wants to know.
  if (feared.length <= SHOWN && (feared.length < ENOUGH || ask === asked)) {
    const kind = repeated(feared, of)
    const head = `${theLast ? `${capital(theLast)}${feared.length}` : spelled(feared.length)}${name ? (/^\S*\d|\b(?:setups|longs|shorts)\b/.test(name) && !/^\w+ the last/.test(name) ? ` ${name}` : `, ${placed(name)}`) : ''}`
    const only = howManyOnly(feared, of, ask, kind)
    if (only) return { text: say(`${head}${only}`, books, noWhy(ask, feared), took(ask, of)), ...shown }
    return { text: say(`${head}: ${listed(eachOf(feared, of, ask))}.`, kind && `${spelled(kind.rows.length)} were ${someOf(kind.name, kind.rows.length).replace(/^\d+ /, '')}.`, books, noWhy(ask, feared), took(ask, of)), ...shown }
  }
  const things = within(thingsOf(feared.length, books ? { ...scope, book: null } : scope, of.config).replace(/\btrade(s?)\b/, 'setup$1'))
  const since = ask.days || theLast ? '' : ` since ${dateOf(feared[0]!.day, of.today)}`
  const head = theLast ? `${capital(theLast)}${things} you let go${hoursOf(feared)}.` : `You let go ${things}${since}${hoursOf(feared)}.`
  const why = whyWords(feared, askedWhy) || noWhy(ask, feared)
  // "Why do I keep missing them": why, first of all.
  const [first, second] = askedWhy ? [why, setupsOf(feared, of, ask)] : [setupsOf(feared, of, ask), why]
  return { text: [head, books, first, second, rest < feared.length && farWords(feared, second), partly].filter(Boolean).slice(0, SENTENCES).join(' '), ...shown }
}
const SENTENCES = 4
const eachOf = (passes: readonly Passed[], of: Of, ask: Ask): string[] => inOne(passes.map((pass) => told(pass, of, !isDay(ask))))
/** "Two, on Tue Dec 15: both longs. You hesitated. You didn’t write which ones.": he says how many, and it is all he says; '' where he tells one from the other. */
function howManyOnly(passes: readonly Passed[], of: Of, ask: Ask, kind: Kind<Passed> | undefined): string {
  const [one] = passes as [Passed]
  if (new Set(passes.map((pass) => told(pass, of, true))).size > 1 || one.minute !== null || writtenAt(one) !== null) return ''
  const words = [one.side && `${passes.length === 2 ? 'both' : 'all'} ${one.side}s`, kind?.name, !isDay(ask) && onDay(one.day, of)].filter(Boolean).join(', ')
  return say(`${words && `: ${words}`}.`, one.why && `${capital(REASONS[one.why])}.`, !kind && 'You didn’t write which ones.')
}
const OWN_WORDS = 'By your own words'
const LEFT_MONEY = /\b(?:money|dollars|cash)\b.*\bon the table\b/
const HOW_OFTEN = /\bhow (?:many times|often)\b/
/** "The most I missed", "the most points", "the biggest runner", "which one ran the most": the one that went the farthest. */
const FARTHEST = /\b(?:biggest|farthest|furthest|longest|the most (?:i|points?|pts|handles?|ticks?)|(?:ran|run|went|moved) (?:the )?most)\b/
const MAIN_REASON = /\b(?:main|biggest|most common|usual|number one|top) reasons?\b|\breasons?\b.*\bmost\b|\bmostly\b.*\bwhy\b|\bwhy\b.*\bmostly\b/
/** "13 this month, 15 last month.": two stretches of days side by side, each of them whole. */
function spansBeside(ask: Ask, of: Of, starts: DayKey | null): Answer {
  const fear = ask.fear
  const thing = { ...ask, days: null, taken: null, outcome: null, size: null, sleep: null, ended: null, held: null, order: null, nth: null, onward: null }
  const parts = ask.versus!.map(({ days }) => {
    const n = letGo({ ...ask, versus: null, last: null, days: days! }, of).filter((pass) => !fear || saysWhy(pass, fear)).length
    const things = scopeOf(thing, of.config) ? thingsOf(n, thing, of.config).replace(/\btrade(s?)\b/, 'setup$1').replace(/^0 /, 'no ') : n ? String(n) : 'none'
    // A Saturday and a Sunday before his first day leave nothing out.
    const begins = starts && lastSession(addDays(starts, -1)) < days!.from ? days!.from : starts
    return { words: `${things} ${scopeOf({ days: days! }, of.config)}`, cut: !!partlyOf(days!, { ...of, starts: begins }), before: !n && !!starts && days!.to < starts }
  })
  return { text: say(`${capital(parts.map(({ words }) => words).join(', '))}.`, parts.some(({ cut }) => cut) ? `I only have it from ${dateOf(starts!, of.today)}.` : parts.some(({ before }) => before) && `The first one you wrote down is from ${dateOf(starts!, of.today)}.`) }
}
/** "No missed longs written down.", "No London low sweep that you wrote down as missed last week.": what he asked for, and that there is none. */
function noneOf(scope: Partial<Filters>, name: string, of: Of): string {
  const { tags, tf, side, market, ...rest } = scope as Filters
  if (!tags.length && !tf && !side && !market) return `None that you wrote down${name ? `, ${name}` : ''}.`
  const thing = scopeOf({ tags, tf, side, market }, of.config, true).replace(/^trades after an? /, '').replace(/\btrades\b/, 'setups')
  const when = scopeOf(rest, of.config).replace(/^trades /, '')
  return `${/ sweep$/.test(thing) ? `No ${thing} that you wrote down as missed` : `No missed ${thing} written down`}${when ? ` ${when}` : ''}.`
}
/** "One of them ran 25 points, by your own words.": how far they went, as far as he wrote it. */
function farWords(passes: readonly Passed[], after = ''): string {
  const known = passes.filter((pass) => pass.ran !== null)
  const other = otherWay(passes, true)
  if (!known.length) return other || `You didn’t write how far ${passes.length === 1 ? 'it' : 'any of them'} went.`
  const who = known.length < passes.length ? `${spelled(known.length)} of them` : passes.length === 1 ? 'It' : 'They'
  return `${who} ran ${ranWords(known)} points${after.startsWith(OWN_WORDS) ? '' : ', by your own words'}.${other && ` ${otherWay(passes)}`}`
}
/** He wrote nothing of where it went. */
const untold = (pass: Passed): boolean => pass.ran === null && pass.against === null
/** "Two went the other way.": what he was right to leave, so it is in no count of what ran; '' when there is none. */
function otherWay(passes: readonly Passed[], alone = false): string {
  const other = passes.filter((pass) => pass.against !== null)
  if (!other.length) return ''
  if (passes.length === 1) return `It went ${points(other[0]!.against!)} points the other way, by your own words.`
  return `${other.length === passes.length ? 'They all' : spelled(other.length)} went the other way${alone ? ', by your own words' : ''}.`
}
const repeated = (passes: readonly Passed[], of: Of): Kind<Passed> | undefined => kindsOf(passes, of.config).find(({ telling, rows }) => telling > 0 && rows.length > 1)
/** "London low sweep 4 times, 5m FVG twice.": what he let go again and again; of one setup, one name. */
function setupsOf(passes: readonly Passed[], of: Of, ask: Ask): string {
  // The setup he asked of is on every one of them, which he knows.
  const kinds = kindsOf(passes, of.config).filter(({ telling, rows }) => telling > 0 && !(ask.tags.length && rows.length === passes.length))
  if (!kinds.length && ask.tags.length) return ''
  if (!kinds.length) return 'You named no setup on them.'
  const again = kinds.filter(({ rows }) => rows.length > 1).slice(0, 3)
  if (!again.length && ask.tags.length) return ''
  if (again.length) return `${capital(listed(again.map(({ name, rows }) => `${name} ${times(rows.length)}`)))}.`
  const said = new Set(kinds.flatMap(({ rows }) => rows)).size
  return said === 1 ? `You named a setup on only one of them: ${kinds[0]!.name}.` : `You named a setup on ${said === passes.length ? 'all' : said} of them, no two the same.`
}
/** ": of the 5 with a time, 4 were between 9 and 10": only of those he named a time on. */
function hoursOf(passes: readonly Passed[]): string {
  const timed = passes.filter(({ minute }) => minute !== null)
  const hours = new Map<number, number>()
  for (const { minute } of timed) hours.set(Math.floor(minute! / 60), (hours.get(Math.floor(minute! / 60)) ?? 0) + 1)
  const [hour, n] = [...hours].sort((a, b) => b[1] - a[1])[0] ?? [0, 0]
  if (n < ENOUGH || n * 2 <= timed.length) return ''
  const between = `between ${hour % 12 || 12} and ${(hour + 1) % 12 || 12}`
  return timed.length < passes.length ? `: of the ${timed.length} with a time, ${n === timed.length ? 'all' : n} were ${between}` : `, ${n === passes.length ? 'all' : n} of them ${between}`
}
/**
 * "By your own words: scared 3 times, on purpose once." Reasons that are each there once are no pattern: they are
 * named when he asks why ("You wrote why on 3 of them: ..."), and left out else.
 */
function whyWords(passes: readonly Passed[], asked = false): string {
  const whys = new Map<NonNullable<Passed['why']>, number>()
  for (const { why } of passes) if (why) whys.set(why, (whys.get(why) ?? 0) + 1)
  const most = [...whys].sort((a, b) => b[1] - a[1])
  if (!most.length) return ''
  if (most[0]![1] > 1) return `${OWN_WORDS}: ${listed(most.slice(0, 3).map(([why, n]) => `${WHY_WORDS[why]} ${times(n)}`))}.`
  return asked ? `You wrote why on ${most.length === 1 ? 'only one' : most.length} of them: ${listed(most.map(([why]) => WHY_WORDS[why]))}.` : ''
}
const REASONS: Readonly<Record<NonNullable<Passed['why']>, string>> = { fear: 'you were scared', froze: 'you hesitated', doubt: 'you weren’t sure of it', choice: 'on purpose', noFill: 'it never filled', neverCame: 'price never came', away: 'you were too late or away' }
/** "Mostly you hesitated: 4 of the 6 where you wrote why.", "Most often on purpose: 2 of the 5"; two that are there as often are no main one. */
function mainReason(passes: readonly Passed[]): string {
  const whys = new Map<NonNullable<Passed['why']>, number>()
  for (const { why } of passes) if (why) whys.set(why, (whys.get(why) ?? 0) + 1)
  const [first, second] = [...whys].sort((a, b) => b[1] - a[1])
  if (!first) return 'I found no reason in your words on any of them.'
  const all = [...whys.values()].reduce((a, b) => a + b, 0)
  if (all === 1) return `You wrote why on only one of them: ${WHY_WORDS[first[0]]}.`
  if (!second) return `${capital(REASONS[first[0]])}, all ${all} times you wrote why.`
  if (first[1] === second[1]) return `No main one. ${whyWords(passes, true)}`
  return `${first[1] * 2 > all ? 'Mostly' : 'Most often'} ${REASONS[first[0]]}: ${first[1]} of the ${all} where you wrote why.`
}
/** The farthest first; of many, from where to where. */
function ranWords(passes: readonly Passed[]): string {
  const far = passes.map((pass) => pass.ran!).sort((a, b) => b - a)
  if (far[0] === far.at(-1)) return points(far[0]!)
  return far.length > 5 ? `${points(far.at(-1)!)} to ${points(far[0]!)}` : listed(far.map(points))
}
/** At most this many rows on a card (saved.ts). */
const MOST = 100
/** Each of them, the newest first, to look at and to open: what is counted can be checked. A line of a note is read again whenever it is shown; one that tells of two is there once. */
export function cardOf(passes: readonly Passed[], of: Of): Pick<Answer, 'timeline'> {
  type Item = NonNullable<Answer['timeline']>['items'][number]
  const lines = new Set<string>()
  const items = passes
    .flatMap((pass): Item[] => {
      if (!pass.note) return [{ kind: 'trade', at: momentOf(pass.day, pass.minute ?? 0, CT), entryId: pass.id }]
      const { noteId, ref } = pass.note.at[0]!
      const line = `${noteId} ${ref.at} ${ref.n ?? 0}`
      // A line with no time of its own has no place on a card by the clock.
      if (ref.at <= 0 || lines.has(line)) return []
      lines.add(line)
      return [{ kind: 'entry', at: ref.at, noteId, ...(ref.n ? { n: ref.n } : {}) }]
    })
    .sort((a, b) => b.at - a.at)
    .slice(0, MOST)
  return items.length > 1 ? { timeline: { from: items.at(-1)!.at, to: items[0]!.at + 1, label: 'Setups you let go', items } } : {}
}
/** What he lets go again and again, as counts, for "what should I work on" (why.ts); null when he does not. */
export function letGoAgain(of: Of): Answer | null {
  const recent = of.passed.filter(({ day }) => day >= lately(of.today).from)
  const [passes, span] = recent.length >= ENOUGH ? [recent, `in the last ${LATELY} days`] : [of.passed, of.passed[0] ? `since ${dateOf(of.passed[0].day, of.today)}` : '']
  if (passes.length < ENOUGH) return null
  const kind = kindsOf(passes, of.config).find(({ telling, rows }) => telling > 0 && rows.length >= ENOUGH)
  const rows = kind?.rows ?? passes
  const known = rows.filter((pass) => pass.ran !== null)
  return {
    text: say(`You let go ${kind ? someOf(kind.name, rows.length) : count(rows.length, 'setup')} ${span}.`, whyWords(rows), (known.length > 0 || otherWay(rows) !== '') && farWords(rows, whyWords(rows))),
    ...cardOf(rows, of)
  }
}
/** "What did I skip and why": told beside each, or that he wrote none down. */
const noWhy = (ask: Ask, passes: readonly Passed[]): string => (/\b(?:why|reason|how come)\b/.test(ask.said) && passes.every((pass) => pass.why === null) ? 'I found no reason in your words.' : '')
/** How many of that very setup he did take; '' when he named none. */
/** "Three, in November", "two, on Mondays": what stands bare at the head of a line needs its small word inside one. */
const placed = (name: string): string => name.replace(/^(?=(?:January|February|March|April|May|June|July|August|September|October|November|December)\b)/, 'in ').replace(/^(?=(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)(?:[a-z]*days)?\b(?! the))/, 'on ')

function took(ask: Ask, of: Of): string {
  if (!ask.tags.length) return ''
  const n = chosen(ask, of, { taken: null, outcome: null }).rows.length
  return n > 0 ? `You took ${n}.` : ''
}
/** What each has to say of it, for the line that says none of them does. */
const LACKS: Partial<Record<Axis, string>> = { setup: 'You named no setup on the ones you passed on.', side: 'You didn’t write long or short on the ones you passed on.', clock: 'You wrote no time on the ones you passed on.', market: 'You named no market on the ones you passed on.' }
/** "Which setups do I pass on most", "which side do I skip more", "when do I skip": counted by it. */
function byAxis(axis: Axis, passes: readonly Passed[], name: string, of: Of, theLast: string): Answer {
  const groups = axis === 'setup' ? kindsOf(passes, of.config).filter(({ telling }) => telling > 0) : [...groupsBy(axis, axis === 'book' ? passes.filter(({ note }) => !note) : passes, of)]
  const top = groups.sort((a, b) => b.rows.length - a.rows.length).slice(0, 3)
  if (!top.length) return { text: LACKS[axis] ?? 'Nothing you wrote on them tells.' }
  // Each kind once is no kind he passes on most.
  if (axis === 'setup' && groups.length > 1 && top[0]!.rows.length === 1) return { text: `None twice yet. You named a setup on ${new Set(groups.flatMap(({ rows }) => rows)).size} of ${passes.length}${name ? `, ${name}` : ''}.` }
  // One of his notes is on neither calendar, and one with no time is in no hour.
  const noted = axis === 'book' ? passes.filter(({ note }) => note).length : 0
  const untimed = axis === 'clock' ? passes.filter(({ minute }) => minute === null).length : 0
  return { text: say(`${capital(listed(top.map((group) => `${group.name} ${often(group.rows.length)}`)))}, of ${theLast}${count(passes.length, 'setup')} you passed on${name ? `, ${name}` : ''}.`, noted > 0 && `${spelled(noted)} ${noted === 1 ? 'is' : 'are'} in your notes, on neither.`, untimed > 0 && `On ${untimed} you named no time.`) }
}
