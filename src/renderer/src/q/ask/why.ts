/**
 * Why he loses, what to work on, what his winners share, what Q knows of him. One thing at a time, and only
 * what findings/level.ts says may be told: with nothing that stands out, that is the answer.
 */
import { BOOK_NAME } from '@shared/trades/book'
import { faded, soFar, caution, type Finding } from '../findings/level'
import { groupsBy } from './groups'
import { none } from './figures'
import { capital, chosen, count, dateOf, figuresOf, listed, moneyIn, outside, partly, resultWords, say, scopeFor, sumWords, tradeWords, under, wonWords, amountWords, type Money, type Of } from './say'
import { letGoAgain } from './passes'
import { aTag, tagName } from './scope'
import type { Taken } from './trades'
import { filled, type Answer, type Ask } from './types'

const rowsAt = (ids: readonly string[], of: Of): Taken[] => {
  const has = new Set(ids)
  return of.taken.filter((row) => has.has(row.id))
}
/** One side of a pattern: "After 10: 2 of 13 won so far, −$387." */
function sideOf(f: Finding, side: 'a' | 'b', of: Of, money: Money, mark = false): string {
  const figures = figuresOf(of, rowsAt(f[side].ids, of), money)
  // "The others you wrote up" says nothing before the setup itself is named.
  const tags = /^tags?:/.test(f.id) ? f.id.slice(f.id.indexOf(':') + 1).split('+') : []
  const name = side === 'b' && tags.length ? `Written up without ${tags.map((tag) => aTag(tag, of.config)).join(' + ')}` : f[side].name
  return `${capital(name)}: ${wonWords(figures)}${mark ? soFar(f) : ''}${sumWords(figures) ? `, ${sumWords(figures)}` : ''}.`
}
/** The side of a pattern that does worse, when it lost money. */
function leaks(f: Finding, of: Of, money: Money): 'a' | 'b' | null {
  const side = f.leads === 'a' ? 'b' : f.leads === 'b' ? 'a' : null
  return side && (figuresOf(of, rowsAt(f[side].ids, of), money).t.total ?? 0) < 0 ? side : null
}
const other = (side: 'a' | 'b'): 'a' | 'b' => (side === 'a' ? 'b' : 'a')

function total(of: Of): string {
  const figures = figuresOf(of, of.taken)
  const { total: sum } = figures.t
  if (sum === null) return `${capital(wonWords(figures))}.`
  const amount = amountWords(Math.abs(sum), figures.money).replace(/^\+/, '')
  return sum === 0 ? 'You’re flat overall.' : `You’re ${sum > 0 ? 'up' : 'down'} ${amount} since ${dateOf(of.starts!, of.today)}.`
}

/** He asks what to do about it, with nothing else named. */
const plain = (ask: Ask): boolean => !ask.days && !ask.axis && !ask.outcome && !filled(ask).length
export function whyOf(ask: Ask, of: Of): Answer {
  const again = plain(ask) ? letGoAgain(of) : null
  // Before there is a trade, what he keeps letting go is known from his notes.
  if (again && !of.taken.length) return again
  const away = outside(ask.days, of)
  if (away) return { text: away }
  const { rows } = chosen(ask, of, { outcome: null })
  if (!rows.length) return none({ ...ask, outcome: null }, of)
  if (ask.axis === 'mistake') return mistakes(ask, rows, of)
  if (ask.outcome === 'win' || (ask.outcome === 'loss' && !ask.days)) return shared(ask, rows, of)
  if (ask.days) return wentWrong(ask, rows, of)
  const money = moneyIn(of, rows)
  const all = rows.length === of.taken.length
  if (all) {
    const { list } = of.findings()
    const worst = list.find((f) => leaks(f, of, money))
    if (worst) {
      const side = leaks(worst, of, money)!
      return { text: say(total(of), sideOf(worst, side, of, money, true), sideOf(worst, other(side), of, money), caution(worst)) }
    }
    if (again) return { ...again, text: say('Nothing in your trades stands out yet that costs you more than luck would.', again.text) }
    const back = list.map(faded).find(Boolean)
    return { text: say(total(of), 'Nothing stands out yet that costs you more than luck would.', back) }
  }
  return { text: say(under(scopeFor(ask, of), `${resultWords(figuresOf(of, rows))}.`), 'I can’t tell you why from the numbers alone.') }
}

/** "What went wrong today": the ones that lost, with what he tagged on them. */
function wentWrong(ask: Ask, rows: Taken[], of: Of): Answer {
  const lost = rows.filter((row) => row.outcome === 'loss')
  const money = moneyIn(of, rows)
  const scope = scopeFor({ ...ask, outcome: null }, of)
  const one = ask.days!.from === ask.days!.to
  if (!lost.length) return { text: under(scope, 'none lost.') }
  const marks = (row: Taken): string => [...row.mistakes.map((id) => of.config.mistakes.find((item) => item.id === id)?.name.trim()), ...row.states.map((id) => of.config.states.find((item) => item.id === id)?.name.trim())].filter(Boolean).join(', ')
  if (lost.length <= 4 && one) return { text: say(under(scope, `${lost.length} of ${rows.length} lost, ${sumWords(figuresOf(of, lost, money))}.`), `${capital(lost.map((row) => tradeWords(row, of, false) + (marks(row) ? ` (${marks(row)})` : ' (nothing tagged)')).join(', '))}.`) }
  const top = [...groupsBy('mistake', lost, of), ...groupsBy('state', lost, of)].sort((a, b) => b.rows.length - a.rows.length).slice(0, 3)
  return { text: say(under(scope, `${lost.length} of ${rows.length} lost, ${sumWords(figuresOf(of, lost, money))}.`), top.length > 0 ? `By your own tags: ${listed(top.map((group) => `${group.name} ${group.rows.length}`))}.` : 'You tagged nothing on them.') }
}
/** The mistakes he tagged, the dearest first. */
function mistakes(ask: Ask, rows: Taken[], of: Of): Answer {
  const money = moneyIn(of, rows)
  const groups = groupsBy('mistake', rows, of).map((group) => ({ ...group, figures: figuresOf(of, group.rows, money) })).sort((a, b) => (a.figures.t.total ?? 0) - (b.figures.t.total ?? 0)).slice(0, 3)
  if (!groups.length) return { text: under(scopeFor(ask, of), 'you tagged no mistake.') }
  return { text: say(under(scopeFor(ask, of), groups.map(({ name, figures }) => `${name}, ${resultWords(figures)}`).join('. ') + '.'), 'By your own tags.') }
}
/** What his winners have that his losers do not: the setup the patterns name, never one looked up for the answer. */
function shared(ask: Ask, rows: Taken[], of: Of): Answer {
  const [won, lost] = [rows.filter((row) => row.outcome === 'win'), rows.filter((row) => row.outcome === 'loss')]
  if (!won.length || !lost.length) return none(ask, of)
  const f = rows.length === of.taken.length ? of.findings().list.find((one) => one.leads === 'a' && /^tags?:/.test(one.id) && one.id.split(':').length === 2) : undefined
  if (!f) return { text: `Nothing stands out yet, in ${count(won.length, 'winner')} and ${count(lost.length, 'loser')}.` }
  const tags = f.id.slice(f.id.indexOf(':') + 1).split('+')
  const has = (some: readonly Taken[]): number => some.filter((row) => tags.every((tag) => row.tags.includes(tag))).length
  const name = tags.map((tag) => tagName(tag, of.config)).join(' + ')
  const [w, l] = [`${has(won)} of your ${won.length} winners`, `${has(lost)} of ${lost.length} losers`]
  return { text: say(ask.outcome === 'win' ? `${capital(name)}. ${w} had it in your words, and ${l}.` : `Mostly no ${name}. ${l[0]!.toUpperCase() + l.slice(1)} had it in your words, and ${w}.`, caution(f)) }
}

/** The pattern he does best in, in one line; '' while nothing stands out. */
export function strongest(of: Of): string {
  const money = moneyIn(of, of.taken)
  const f = of.findings().list.find((one) => one.leads && (figuresOf(of, rowsAt(one[one.leads].ids, of), money).t.total ?? 0) > 0)
  return f ? sideOf(f, f.leads!, of, money, true) : ''
}

/** "What do you know about me": three things at most, each with its count. */
export function aboutHim(ask: Ask, of: Of): Answer {
  if (!of.taken.some((row) => !ask.book || row.books === 'both' || row.books === ask.book)) return none(ask, of)
  const money = moneyIn(of, of.taken)
  const { list } = of.findings()
  const strong = list.find((f) => f.leads && (figuresOf(of, rowsAt(f[f.leads].ids, of), money).t.total ?? 0) > 0)
  const leak = list.find((f) => leaks(f, of, money) && f !== strong)
  const all = figuresOf(of, of.taken, money)
  const passes = of.passed.length ? `You passed on ${count(of.passed.length, 'setup')}.` : ''
  const where = of.book ? `On ${BOOK_NAME[of.book]}: ` : ''
  if (!strong && !leak) return { text: say(`${where}${count(all.n, 'trade')} since ${dateOf(of.starts!, of.today)}, ${resultWords(all)}.`, 'Nothing stands out yet.', passes, partly(null, of)) }
  return { text: where + say(strong && sideOf(strong, strong.leads!, of, money, true), leak && sideOf(leak, leaks(leak, of, money)!, of, money, true), passes) }
}
