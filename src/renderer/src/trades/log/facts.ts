/**
 * What one row of the Log says about an entry: each cell as plain text or a number, worked out
 * from the entry by the pure modules. Nothing is invented: a cell with nothing to say is '' (or
 * null) and is not drawn. Only the rows near the viewport ask for this, so it never runs over
 * the whole journal.
 */
import { asSaid, inNoFigure, isSaidOnly, markOf, outcomeOf, planOf, pointsOf, type EntryNet, type Mark } from '@shared/trades/math'
import { inScope, legAccounts } from '@shared/trades/math'
import { JOINED_MINUS, MINUS } from '@shared/trades/minus'
import { labelOf, netOf, realStartMin, tradeR, type QueryContext, type Summary } from '@shared/trades/query'
import type { AccountColor, Direction, Entry, EntryData, Hundredths, Outcome, R100, Shot } from '@shared/trades/types'
import { clock, count, day, money, price, r as rText, shortTally, toneOf, tradesParts, type Tone, type Unit } from '../format'
import { openRules } from '../facts/model'

/** One dot of ui/AccountDots (its `AccountDot`, restated so this file stays free of React). */
export interface RowDot {
  id: string
  /** Null: counted but not named yet. */
  color: AccountColor | null
}

export interface RowFacts {
  mark: Mark
  /** Win, loss or flat, when the trade says; null for a run, a trade not taken, or no result yet. */
  outcome: Outcome | null
  /** The colour of the row's left edge: how it went; null when nothing says. */
  tone: Tone | null
  /** He starred it to come back to. */
  starred: boolean
  /** His own name for the trade; '' when he gave none. */
  name: string
  /** "2 MES", "MES", "2"; for a run "×4–5 MES"; '' when neither the size nor the market is known. */
  size: string
  /** The prices in and out as he types them; '' when not known. */
  priceIn: string
  priceOut: string
  run: boolean
  /** He watched it and did not take it. */
  missed: boolean
  /** Only said (typed, or told to Q): no file has confirmed it yet, so it carries no result (math.ts `isSaidOnly`). */
  saidOnly: boolean
  /** He told it to Q ("Log a trade. Long MES after the sweep"), rather than typed it in the journal: its said mark. */
  toldQ: boolean
  /** "Thu Nov 19". */
  date: string
  /** "9:42", or '' when he gave no time. */
  time: string
  /** "MNQ"; '' when not said. */
  instrument: string
  direction: Direction | null
  /** A run: "×4–5", "×3". */
  trades: string
  setup: string
  /** "FVG 5m, Sweep, MSS 1m". */
  confluences: string
  mind: string
  mistakes: string
  /** One dot per account that took it (in the lens's accounts), and how many that is. */
  dots: RowDot[]
  accounts: number
  /** "Apex Eval 1, Apex Eval 2, 3 not named yet". */
  accountsSaid: string
  /** "5/5"; '' when no rule was answered. */
  plan: string
  /** "Plan: 5 of 5 followed", and the rules left open: "Plan: 1 of 1 followed · 4 open". */
  planSaid: string
  /** Rules on the entry not answered yet (shown as a quiet marker beside `plan`, never coloured). */
  planOpen: number
  r: R100 | null
  /** What it made in points; null when a price is not known, and for a trade in no figure. */
  points: Hundredths | null
  net: EntryNet
  /** The first line of the paragraph, cut to a length a row can hold. */
  words: string
  /** No words at all, only pictures. */
  pictureOnly: boolean
  /** Market, direction or setup is known: the row has facts to show where the words would go. */
  hasFacts: boolean
}

const WORDS_KEPT = 180
/** Dots drawn for a row's accounts; the count beside them is always the whole number. */
export const MAX_DOTS = 4

/** The first line he typed, without the rest of a 20,000 character paragraph behind it. */
export function firstWords(rawText: string): string {
  const start = rawText.search(/\S/)
  if (start === -1) return ''
  const end = rawText.indexOf('\n', start)
  const line = (end === -1 ? rawText.slice(start, start + WORDS_KEPT + 1) : rawText.slice(start, Math.min(end, start + WORDS_KEPT + 1))).trimEnd()
  return line.length > WORDS_KEPT ? `${line.slice(0, WORDS_KEPT).trimEnd()}…` : line
}

/** "×4–5" for a run of four or five trades (an en dash, as ranges are written); '' when he gave no count. */
export function tradesText(data: Pick<EntryData, 'kind' | 'tradeCountMin' | 'tradeCountMax'>): string {
  if (data.kind !== 'run') return ''
  const low = data.tradeCountMin ?? data.tradeCountMax
  const high = data.tradeCountMax ?? data.tradeCountMin
  if (low === null || high === null) return ''
  return low === high ? `×${low}` : `×${Math.min(low, high)}–${Math.max(low, high)}`
}

/** Names of list items, each once, in the order he gave them. */
function names(ids: readonly string[], dim: 'state' | 'mistake', ctx: QueryContext): string {
  return [...new Set(ids)].map((id) => labelOf(dim, id, ctx)).join(', ')
}

/** The picture a tile leads with: the entry picture when there is one, else the first. */
export function coverShot(data: Pick<EntryData, 'shots'>): Shot | null {
  return data.shots.find((shot) => shot.role === 'entry') ?? data.shots[0] ?? null
}

/**
 * `ctx` is the context of the heading the row stands under: inside one account's group the
 * money and the dot are that account's alone.
 */
export function rowFacts(entry: Entry, ctx: QueryContext): RowFacts {
  const data = asSaid(entry.data)
  const start = realStartMin(data)
  const plan = planOf(data)
  const open = openRules(data)
  const dots: RowDot[] = []
  const accountNames: string[] = []
  let accounts = 0
  for (const leg of data.legs) {
    if (leg.status !== 'taken' || !inScope(leg, ctx.scope, ctx.config)) continue
    if (ctx.account !== null && (leg.accountId ?? 'unnamed') !== ctx.account) continue
    const many = legAccounts(leg)
    accounts += many
    const account = leg.accountId === null ? null : ctx.config.accounts.find((each) => each.id === leg.accountId)
    const color = leg.accountId === null ? null : (account?.color ?? 'gray')
    accountNames.push(leg.accountId === null ? `${many} not named yet` : (account?.name ?? 'An account since removed'))
    // A counted group ("3 evals, not named") is one hollow dot per account. Four dots at most:
    // the number beside them says how many accounts there are.
    for (let index = 0; index < many && dots.length < MAX_DOTS; index++) dots.push({ id: leg.id, color })
  }
  const words = firstWords(data.rawText)
  const mark = markOf(entry, ctx)
  const outcome = inNoFigure(data) || data.kind !== 'trade' ? null : outcomeOf(data, ctx)
  const net = netOf(entry, ctx)
  const trades = tradesText(data)
  return {
    mark,
    outcome,
    // The edge follows the mark; a run has no mark of its own, so its money says.
    tone: inNoFigure(data) ? null : mark === 'up' ? 'gain' : mark === 'down' ? 'loss' : mark === 'flat' ? 'flat' : net.known ? toneOf(net.cents) : null,
    starred: data.starredAt != null,
    name: data.label ?? '',
    size: [trades || (data.contracts === null ? '' : String(data.contracts)), data.instrument ?? ''].filter(Boolean).join(' '),
    priceIn: data.entryPrice === null ? '' : price(data.entryPrice),
    priceOut: data.exitPrice === null ? '' : price(data.exitPrice),
    run: data.kind === 'run',
    missed: data.missed,
    saidOnly: isSaidOnly(data),
    toldQ: !!data.said,
    date: day(data.day, ctx.today),
    time: start === null ? '' : clock(start),
    instrument: data.instrument ?? '',
    direction: data.direction,
    trades,
    setup: data.setup === null ? '' : labelOf('setup', data.setup, ctx),
    confluences: data.confluences.map((item) => `${labelOf('confluence', item.id, ctx)}${item.tf ? ` ${item.tf}` : ''}`).join(', '),
    mind: names(data.states.map((item) => item.id), 'state', ctx),
    mistakes: names(data.mistakes.map((item) => item.id), 'mistake', ctx),
    dots,
    accounts,
    accountsSaid: accountNames.join(', '),
    plan: plan.answered === 0 ? '' : `${plan.followed}/${plan.answered}`,
    planSaid: plan.answered === 0 ? '' : `Plan: ${plan.followed} of ${plan.answered} followed${open > 0 ? ` · ${open} open` : ''}`,
    planOpen: open,
    r: tradeR(entry, ctx),
    points: inNoFigure(data) ? null : pointsOf(data),
    net,
    words,
    pictureOnly: words === '' && data.shots.length > 0,
    hasFacts: data.instrument !== null || data.direction !== null || data.setup !== null || data.kind === 'run' || data.entryPrice !== null || data.exitPrice !== null
  }
}

/** "9:52 · NQ short · Judas": a tile's one line of facts (with the day when no heading says it). */
export function tileLine(facts: RowFacts, withDate: boolean): string {
  const market = [facts.instrument, facts.trades || facts.direction || ''].filter(Boolean).join(' ')
  return [withDate ? facts.date : '', facts.time, market, facts.setup].filter(Boolean).join(' · ')
}

/** How a row is read out: "Fri Nov 27, 9:52, NQ short, Judas, win, +$240". */
export function rowSaid(facts: RowFacts, resultText: string | null, markSaid: string): string {
  const market = [facts.instrument, facts.trades ? `${facts.trades.replace('×', '').replace('–', ' to ')} trades` : (facts.direction ?? '')].filter(Boolean).join(' ')
  const what = facts.hasFacts ? [market, facts.setup] : [facts.pictureOnly ? 'Picture only' : facts.words.slice(0, 80)]
  const result = facts.missed ? 'not taken' : facts.saidOnly ? 'said only' : [markSaid.toLowerCase(), resultText?.replace(JOINED_MINUS, 'minus ').replace(MINUS, 'minus ') ?? ''].filter(Boolean).join(', ')
  return [facts.date, facts.time, ...what, facts.accounts > 0 ? count(facts.accounts, 'account', 'accounts') : '', facts.planSaid, result].filter(Boolean).join(', ')
}

// ---------------------------------------------------------------- what a list holds

/** What a set of trades holds and what it made: the list's one line, a heading, a tag's figures. */
export interface Holds {
  /** "38 trades · 23 W 13 L 2 BE": how many, and how they went when any has a result. With the lens on R and only a part of them having one: "30 of 38 trades have R · 23 W 13 L 2 BE". */
  text: string
  /** What they made, with dollars showing and at least one result; null otherwise. */
  cents: number | null
  /** With dollars hidden: their R added up ("+6.5R"); null when no trade has one. */
  r: string | null
}

/**
 * The figures of query.ts `summarize`, worded once for every place that says what trades made.
 * "3 trades · 2 W 1 L · 1 not taken · 1 said only": the tally is about the trades he took (a file
 * confirmed them); a setup he did not take and a trade only said (typed, or told to Q) come after
 * it, and a list of only those says just that ("1 said only"), as the day's line does. Words with
 * no trade in them are counted nowhere.
 */
export function holds(summary: Summary, unit: Unit): Holds {
  const tally = shortTally(summary)
  const { trades, beside } = tradesParts(summary, unit)
  return {
    text: [trades, tally, ...beside].filter(Boolean).join(' · '),
    cents: unit === 'money' && summary.netEntries > 0 ? summary.net : null,
    r: unit === 'r' && summary.rTrades > 0 ? rText(summary.r) : null
  }
}

/** The same in one line, as it is read out and as the tests compare it: "38 trades · 23 W 13 L · +$4,210". */
export function holdsSaid(summary: Summary, unit: Unit): string {
  const held = holds(summary, unit)
  return [held.text, held.cents !== null ? money(held.cents) : held.r].filter(Boolean).join(' · ')
}
