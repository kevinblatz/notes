/**
 * A small, fixed set of questions, always in the same order: putting the widest gap first would put
 * luck first. Only what beat luck (findings/level.ts) goes before them and may be called better.
 * Rows arrive newest first. Days stay intact when splitting history, and a wait starts
 * at the previous exit. For session questions a missing fill invalidates the whole day.
 */
import { dayLabel, QUICK_REENTRY_MIN } from '@shared/trades/query'
import { capital, caution, faded, rowsOf, verdict, type Finding, type Findings } from '../findings/level'
import {
  basisText,
  chooseBasis,
  findMatches,
  minimum,
  moneyOf,
  rangeOf,
  ranges,
  selectPeriod,
  tally,
  totals,
  valueText,
  type Basis,
  type Journal,
  type Observation
} from './model'
import { enough, notYet } from '../sample'

const topics = {
  focus: { label: 'Biggest day', ask: /\b(best day|best session|one day|concentration|outsized|biggest day)\b/i },
  split: {
    label: 'Consistency',
    ask: /\b(consistency|consistent|improving|improved|halves|first half|second half|getting better|getting worse)\b/i
  },
  fade: {
    label: 'Gains given back',
    ask: /\b(give ?back|give .*back|gave .*back|giving .*back|giving back|session high|peak profit)\b/i
  },
  pace: {
    label: 'After a loss',
    ask: /\b(after (a |my )?(losing|loss|losses)|revenge|quick reentry|re-enter|reentry|re-entry|pace)\b/i
  },
  size: { label: 'Size per account', ask: /\b(sizing|size|sizes|bigger|larger|oversized|contract count)\b/i },
  fees: { label: 'Fees', ask: /\b(fee|fees|commissions?|transaction cost[s]?)\b/i },
  hold: { label: 'Time in a trade', ask: /\b(holding|hold|held|duration|how long|time in (a |my )?trades?)\b/i },
  side: { label: 'Long or short', ask: /\b(direction|long vs short|long or short|longs vs shorts|longs or shorts)\b/i }
}
type Topic = keyof typeof topics
/** How long a thing lasts: no side of a trade. */
const LASTING = /\b(?:how|too|so|as|very) (?:long|short)\b|\b(?:long|short) enough\b/gi
const list = Object.keys(topics) as Topic[]
const broad =
  /\b(unusual|uncommon|surprising|what stands out|overlooked|deep(er)? (dive|stats|statistics)|hidden (stats|patterns|trends)|patterns?|blind spots?|what am i missing|leaks?)\b/i
/** "What is holding me back" asks for a cause, not how long he holds. */
const HELD_BACK = /\b(?:hold(?:s|ing)?|held) (?:me|us|my \w+) back\b/gi
export function patternIntent(said: string): Topic | 'all' | null {
  const text = said.replace(HELD_BACK, '')
  if (/\breview my .* on \d{4}-\d{2}-\d{2}|\bwhat if\b|\bstop(?:ped)? after\b|\bteach me\b|\bchart pattern\b/i.test(text))
    return null
  return list.find((key) => topics[key].ask.test(text)) ?? (broad.test(text) ? 'all' : null)
}

interface Group {
  name: string
  items: Observation[]
}
export interface Pattern {
  /** A topic, or the cut of what beat luck (findings/cuts.ts). */
  id: string
  title: string
  line: string
  detail: string
  groups: Group[]
  limited: boolean
}

const total = (rows: Observation[], basis: Basis) => totals(rows, basis).total

const denominator = (n: number) => (n === 1 ? '1 trade' : n + ' trades')
const dayCount = (n: number) => (n === 1 ? '1 day' : n + ' days')
const min = 60000
const sortedMedian = (sorted: number[]) => {
  if (!sorted.length) return null
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2
}

function groupDays(rows: Observation[]) {
  const days = new Map<string, Observation[]>()
  for (let i = rows.length - 1; i >= 0; i--) {
    const t = rows[i]!
    let items = days.get(t.day)
    if (!items) {
      items = []
      days.set(t.day, items)
    }
    items.push(t)
  }
  return days
}

function fullTime(t: Observation) {
  return t.start !== null && t.end !== null && t.start <= t.end && Number.isFinite(t.end - t.start)
}

/** Q's cuts (findings/cuts.ts) that ask what a question here asks: told as a pattern, the question is answered. */
const ASKS: Record<string, Topic> = { 'side:long': 'side', [`back:${QUICK_REENTRY_MIN}`]: 'pace' }

/** What beat luck: what may be said of it, then the counts of both sides, the one that did better first. */
function beatLuck(f: Finding, rows: Observation[], basis: Basis, today?: string): Pattern {
  const of = moneyOf(rows, basis)
  const groups = (f.leads === 'b' ? [f.b, f.a] : [f.a, f.b]).map((side): Group => ({ name: capital(side.name), items: rowsOf(side, rows) }))
  return {
    id: ASKS[f.id] ?? f.id,
    title: verdict(f) || faded(f) || capital(f.a.name) + '.',
    line: groups.map((g) => `${g.name} · ${tally(totals(g.items, basis, of), basis)}.`).join(' '),
    detail: [f.seen && `Seen since ${dayLabel(f.seen, today)}${f.level === 'holds' ? ', and the trades since say the same' : ''}.`, caution(f)].filter(Boolean).join(' '),
    groups: f.apart && f.apart.ids.length > 0 ? [...groups, { name: capital(f.apart.name), items: rowsOf(f.apart, rows) }] : groups,
    limited: false
  }
}

/** `found`: what beat luck among these same rows. */
export function buildPatterns(rows: Observation[], blocked: Set<string>, basis: Basis, today?: string, found: readonly Finding[] = []): Pattern[] {
  const ready = rows.filter((t) => t[basis] !== null)
  const data: Pattern[] = []
  const show = (n: number) => valueText(n, basis)
  const add = (id: Topic, line: string, detail: string, groups: Group[], limited = false) => {
    data.push({ id, title: topics[id].label, line, detail, groups, limited })
  }
  function contrast(id: Topic, a: Group, b: Group, hint: string) {
    const left = totals(a.items, basis),
      right = totals(b.items, basis)
    if (left.mean === null || right.mean === null) return
    const small = Math.min(left.measured, right.measured) < minimum
    const summary = `${a.name} · ${show(left.mean)} on ${denominator(left.measured)}. ${b.name} · ${show(right.mean)} on ${denominator(right.measured)}.`
    add(id, summary, `Averages per trade. ${hint}`, [a, b], small)
  }
  const complete = Array.from(groupDays(rows), ([day, items]) => ({ day, items, sum: total(items, basis) })).filter(
    (d): d is { day: string; items: Observation[]; sum: number } =>
      d.day !== today && !blocked.has(d.day) && d.sum !== null && d.items.every((t) => t[basis] !== null)
  )
  const gains = complete.filter((d) => d.sum > 0)
  const days = complete.length
  const good = gains.reduce((top, d) => (!top || top.sum < d.sum ? d : top), gains[0])
  const positive = gains.reduce((v, d) => v + d.sum, 0)
  const all = complete.reduce((v, d) => v + d.sum, 0)
  if (good && days >= 2 && [all, positive, all - good.sum].every(Number.isSafeInteger)) {
    const rest = complete.filter((d) => d.day !== good.day)
    // Amounts with their n always; the share of the whole only from the shared minimum of days.
    const share = enough(days) ? ` That is ${Math.round((100 * good.sum) / positive)}% of it.` : ` Share: ${notYet(days)} days.`
    add(
      'focus',
      `${dayLabel(good.day, today)} made ${show(good.sum)} of the ${show(positive)} your ${dayCount(gains.length)} in profit made.${share} Without that day, ${show(all - good.sum)}.`,
      `${gains.length} of ${days} days finished positive. The full total was ${show(all)}, including ${show(good.sum)} on that day. I counted past days with complete results.`,
      [
        { name: dayLabel(good.day, today), items: good.items },
        { name: 'All other days', items: rest.flatMap((d) => d.items) }
      ],
      days < minimum
    )
  }
  if (days >= 2) {
    const half = Math.floor(days / 2)
    const first = complete.slice(0, half),
      second = complete.slice(half)
    const left = first.reduce((s, d) => s + d.sum, 0),
      right = second.reduce((s, d) => s + d.sum, 0)
    if ([left, right].every(Number.isSafeInteger)) {
      add(
        'split',
        `First ${dayCount(half)} · ${show(left / first.length)} per day. Last ${dayCount(second.length)} · ${show(right / second.length)} per day.`,
        'I split past days with complete results in date order. Changes in size, trading frequency or copied accounts can shift this average.',
        [
          { name: 'Earlier days', items: first.flatMap((d) => d.items) },
          { name: 'Later days', items: second.flatMap((d) => d.items) }
        ],
        half < minimum
      )
    }
  }
  const giveback: Observation[] = []
  let greenDays = 0,
    retreated = 0,
    surrendered = 0,
    redDays = 0
  const fast: Observation[] = [],
    slow: Observation[] = []
  for (const { items } of complete) {
    if (items.some((t, i) => !fullTime(t) || (i > 0 && items[i - 1]!.end! >= t.start!))) continue
    let pnl = 0,
      peak = 0
    for (const [i, t] of items.entries()) {
      pnl += t[basis]!
      peak = Math.max(peak, pnl)
      const last = items[i - 1]
      if (last && last[basis]! < 0) {
        const wait = t.start! - last.end!
        ;(wait < QUICK_REENTRY_MIN * min ? fast : slow).push(t)
      }
    }
    if (peak <= 0) continue
    greenDays++
    if (peak > pnl) {
      retreated++
      if (pnl < 0) redDays++
      surrendered += peak - pnl
      giveback.push(...items)
    }
  }
  if (greenDays && Number.isSafeInteger(surrendered)) {
    add(
      'fade',
      `You finished below your peak on ${retreated} of ${dayCount(greenDays)} that went positive. ${redDays} ended red.`,
      `The combined drop from those peaks was ${show(-surrendered)}. I used closed trades from past days and skipped days with missing or overlapping times. The peak is only visible afterward.`,
      [{ name: 'Days that slipped', items: giveback }],
      greenDays < minimum
    )
  }
  contrast(
    'pace',
    { name: `Back in within ${QUICK_REENTRY_MIN} min`, items: fast },
    { name: 'Waited longer', items: slow },
    'The clock runs from a losing exit to the next entry that day. Only past days with clear timing count. Speed alone can’t tell us why you traded.'
  )
  const sized = new Map<string, Observation[]>()
  for (const t of ready) {
    if (!t.symbol || !t.size) continue
    const batch = sized.get(t.symbol)
    if (batch) batch.push(t)
    else sized.set(t.symbol, [t])
  }
  const most = Array.from(sized).sort((a, b) => b[1].length - a[1].length)[0]
  if (most) {
    const [symbol, items] = most
    const mid = sortedMedian(items.map((i) => i.size!).sort((a, b) => a - b))!
    contrast(
      'size',
      { name: `${symbol} · up to ${mid}`, items: items.filter((i) => i.size! <= mid) },
      { name: `${symbol} · over ${mid}`, items: items.filter((i) => i.size! > mid) },
      `I used your most logged symbol with a known size. Your median was ${mid} ${mid === 1 ? 'contract' : 'contracts'} per account. I skipped unequal copies. P/L combines all copies, so size and account count both matter.`
    )
  }
  if (basis === 'net') {
    const paid = ready.filter((t) => t.fees != null)
    const net = total(paid, basis)
    const costs = paid.reduce((s, t) => s + t.fees!, 0)
    if (net !== null && Number.isSafeInteger(costs) && Number.isSafeInteger(net + costs)) {
      add(
        'fees',
        `${show(-costs)} in fees on ${paid.length} of ${rows.length} trades. Before fees · ${show(net + costs)}. Net · ${show(net)}.`,
        'I counted trades with fees on every copy, including any fees from your settings. Fees are already in net P/L. I added them back once to show the difference.',
        [{ name: 'Trades with fees recorded', items: paid }],
        paid.length < minimum
      )
    }
  }
  // How long each kind ran, and never how each holding time did: the stop ends a loser fast.
  const held = rows.filter((t) => fullTime(t) && t.end! > t.start!)
  const [winners, losers] = (['win', 'loss'] as const).map((outcome) => held.filter((t) => t.outcome === outcome)) as [Observation[], Observation[]]
  if (winners.length > 0 && losers.length > 0) {
    const ran = (items: Observation[]) => items.reduce((sum, t) => sum + (t.end! - t.start!), 0) / items.length / min
    const said = (minutes: number) => (minutes < 1 ? 'under a minute' : Math.round(minutes) === 1 ? '1 minute' : Math.round(minutes) + ' minutes')
    add(
      'hold',
      `Winners ran ${said(ran(winners))}, losers ${said(ran(losers))}.`,
      `The average from entry to exit, on ${winners.length} ${winners.length === 1 ? 'winner' : 'winners'} and ${losers.length} ${losers.length === 1 ? 'loser' : 'losers'}. A stop ends a loser fast, so this says nothing of how long to hold.`,
      [
        { name: 'Winners', items: winners },
        { name: 'Losers', items: losers }
      ],
      Math.min(winners.length, losers.length) < minimum
    )
  }
  const buys: Observation[] = [],
    sells: Observation[] = []
  for (const t of ready) {
    if (t.cues.includes('long')) buys.push(t)
    else if (t.cues.includes('short')) sells.push(t)
  }
  contrast(
    'side',
    { name: 'Long', items: buys },
    { name: 'Short', items: sells },
    'I used trades with a recorded direction. Size and market conditions can differ.'
  )
  const first = found.map((f) => beatLuck(f, rows, basis, today))
  return [...first, ...data.filter((p) => !first.some((f) => f.id === p.id)).sort((a, b) => Number(a.limited) - Number(b.limited))]
}

const needs: Record<Topic, string> = {
  focus: 'I need two past days with complete results, including one winning day.',
  split: 'I need at least two full days to compare earlier and later results.',
  fade: 'I need a past day when you were up, with complete results and no overlapping trades.',
  pace: `I need examples of entering again within ${QUICK_REENTRY_MIN} minutes of a loss and after a longer pause on the same day.`,
  fees: 'Choose Net and make sure each account has fees recorded. Tradesyncer files may need your fee settings.',
  hold: 'I need trades that won and trades that lost, with entry and exit times.',
  side: 'I need results on both long and short trades.',
  size: 'I need examples above and below your usual size on the same symbol, with equal size across copies.'
}
/** `found`: what beat luck in this whole journal (findings/now.ts). */
export function patternBrief(j: Journal, text: string, found?: Findings): string {
  const intent = patternIntent(text)
  if (!intent) return ''
  const period = rangeOf(text)
  const all = selectPeriod(j, period)
  // A side comparison needs both directions.
  const filter = text.replace(intent === 'side' ? /\b(longs?|shorts?)\b/gi : LASTING, '')
  const match = findMatches(j, all, filter)
  const scoped = match.cues.length > 0
  const rows = scoped ? match.items : all
  if (scoped && !rows.length) return ranges[period] + ' · ' + match.title
  // A filtered subset cannot reconstruct intervening losses or the full daily P/L.
  if (scoped && ['focus', 'split', 'fade', 'pace', 'all'].includes(intent))
    return 'This comparison needs the full trading day. Ask without setup, side or instrument filters.'
  const basis = intent === 'fees' && j.unit === 'money' ? 'net' : chooseBasis(j, rows)
  // A pattern is of all his trades: a week or one setup has none of its own.
  const patterns = buildPatterns(rows, j.runs, basis, j.today, period === 'all' && !scoped ? found?.list : [])
  const selected = intent === 'all' ? patterns.slice(0, 3) : patterns.filter((p) => p.id === intent)
  const scope = `${ranges[period]} · All accounts · ${scoped ? match.cues.join(' + ') + ' · ' : ''}${basisText(basis)}`
  if (!selected.length)
    return (
      scope +
      '\n' +
      (intent === 'all' ? 'Import more completed trades with entry times, exits and results to compare patterns.' : needs[intent])
    )
  return (
    scope +
    '\n' +
    selected
      .map(
        (p) =>
          p.title +
          (p.title.endsWith('.') ? ' ' : ' · ') +
          p.line +
          (p.limited ? ' Too few examples to rely on this.' : '') +
          (intent === 'all' ? '' : ' ' + p.detail)
      )
      .join('\n')
  )
}
