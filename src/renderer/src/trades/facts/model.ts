/**
 * What the fact sheet draws, worked out from one entry as plain data (no React, no store):
 * the rows, the chips in each row with where their value came from, the one-line summaries of
 * Accounts and Plan, the arithmetic behind the net, and what "Add" can still offer.
 *
 * Nothing is worked out twice: points, R, money and the plan come from math.ts, sessions and
 * killzones from time.ts, and every number is written by format.ts. A value that is not there
 * gives no chip, so an empty row is simply absent.
 */
import { INSTRUMENTS } from '@shared/risk'
import { entryNet, inNoFigure, isSaidOnly, legAccounts, legContracts, legNet, legSize, outcomeOf, planOf, plannedRR, pointsOf, realizedR } from '@shared/trades/math'
import { realStartMin } from '@shared/trades/query'
import { sessionOf, windowsAt } from '@shared/trades/time'
import type { AccountKind, DayKey, EntryData, EntryRule, JournalConfig, Origin, R100, RuleAnswer, ScalarField } from '@shared/trades/types'
import { amount, clock, clockRange, count, day, distance, kindWord, money, points, price, r, rGiven, rr, type Unit } from '../format'

export type RowId = 'trade' | 'prices' | 'result' | 'accounts' | 'plan' | 'mind' | 'mistakes' | 'worked'

/** Everything that has an editor. */
export type FieldId =
  | 'instrument' | 'direction' | 'bias' | 'session' | 'setup' | 'timeframes' | 'confluences' | 'missed' | 'kind'
  | 'day' | 'entryPrice' | 'entryMin' | 'stopPrice' | 'stopDistance' | 'targetPrice' | 'exitPrice' | 'exitMin' | 'resultPoints'
  | 'window' | 'tradeCount' | 'winners' | 'losers' | 'breakevens'
  | 'outcome' | 'r' | 'risk' | 'contracts' | 'legs' | 'states' | 'mistakes'

/** plain: set by hand. words: read from his words. dim: a default, or worked out. */
export type FactState = 'plain' | 'words' | 'dim'

export interface Fact {
  /** Stable within the entry: 'instrument', 'confluence:fvg', 'state:calm@before', 'rule:sweep-first'. */
  id: string
  /** The editor a click opens; null: worked out, never editable. */
  field: FieldId | null
  /** The list item this chip is (a confluence, a state as `id@phase`, a mistake, a timeframe, a rule). */
  item?: string
  text: string
  state: FactState
  /** The reading that put it there, when it came from his words: its words can be lit, and it can be taken back. */
  key: string | null
  /** A figure: drawn in tabular numerals. */
  figure?: boolean
}

export interface FactRow {
  id: RowId
  label: string
  facts: Fact[]
}

export interface FactExtras {
  today: DayKey
  unit: Unit
  /** The receipt: the rules his words answered are chips of their own (they light their words and can be taken back). */
  ruleChips?: boolean
  /** The entry's tells, already in words ("Second of the day"). */
  tells: readonly string[]
}

const DIRECTION = { long: 'Long', short: 'Short' } as const
const BIAS = { bullish: 'Bullish bias', bearish: 'Bearish bias', neutral: 'Neutral bias' } as const
const OUTCOME = { win: 'Win', loss: 'Loss', breakeven: 'Breakeven' } as const
export const ANSWER_WORDS: Record<RuleAnswer, string> = { followed: 'followed', broken: 'not this time', na: 'did not apply' }
export const PHASE_WORDS = { before: 'before', during: 'during', after: 'after' } as const

const stateOf = (origin: Origin | undefined): FactState => (origin?.from === 'words' ? 'words' : origin?.from === 'default' ? 'dim' : 'plain')
const keyOf = (origin: Origin | undefined): string | null => (origin?.from === 'words' ? origin.key : null)
const nameIn = (list: ReadonlyArray<{ id: string; name: string }>, id: string): string => list.find((item) => item.id === id)?.name ?? id

/** The money reading on the legs, while one is: its words are behind the net. */
export function moneyKeyOf(data: Pick<EntryData, 'reader'>): string | null {
  return data.reader.applied.find((key) => key.startsWith('pnl:')) ?? null
}

/** A single-valued field's chip. */
function scalar(data: EntryData, origin: ScalarField, field: FieldId, text: string, figure = false): Fact {
  return { id: field, field, text, state: stateOf(data.origins[origin]), key: keyOf(data.origins[origin]), figure }
}

function tradeFacts(data: EntryData, config: JournalConfig): Fact[] {
  const facts: Fact[] = []
  if (data.missed) facts.push(scalar(data, 'missed', 'missed', 'Did not take it'))
  if (data.instrument !== null) facts.push(scalar(data, 'instrument', 'instrument', data.instrument))
  if (data.direction !== null) facts.push(scalar(data, 'direction', 'direction', DIRECTION[data.direction]))
  for (const timeframe of data.timeframes) facts.push({ id: `timeframe:${timeframe.id}`, field: 'timeframes', item: timeframe.id, text: timeframe.id, state: stateOf(timeframe.origin), key: keyOf(timeframe.origin) })
  if (data.setup !== null) facts.push(scalar(data, 'setup', 'setup', nameIn(config.setups, data.setup)))
  for (const confluence of data.confluences) {
    const name = nameIn(config.confluences, confluence.id)
    facts.push({ id: `confluence:${confluence.id}`, field: 'confluences', item: confluence.id, text: confluence.tf ? `${name} ${confluence.tf}` : name, state: stateOf(confluence.origin), key: keyOf(confluence.origin) })
  }
  if (data.bias !== null) facts.push(scalar(data, 'bias', 'bias', BIAS[data.bias]))
  if (data.session !== null) facts.push(scalar(data, 'session', 'session', nameIn(config.windows, data.session)))
  return facts
}

function priceFacts(data: EntryData, extras: FactExtras): Fact[] {
  const facts: Fact[] = []
  // The day is in the box's quiet line and the page's heading; it is a chip here only when his words said it.
  if (data.origins.day?.from === 'words') facts.push(scalar(data, 'day', 'day', day(data.day, extras.today)))
  if (data.kind === 'run') {
    if (data.windowStartMin !== null && data.windowEndMin !== null) facts.push(scalar(data, 'window', 'window', clockRange(data.windowStartMin, data.windowEndMin), true))
    if (data.tradeCountMin !== null && data.tradeCountMax !== null) {
      const trades = data.tradeCountMin === data.tradeCountMax ? count(data.tradeCountMin, 'trade', 'trades') : `${data.tradeCountMin}–${data.tradeCountMax} trades`
      facts.push(scalar(data, 'tradeCount', 'tradeCount', trades, true))
    }
    if (data.winners !== null) facts.push(scalar(data, 'winners', 'winners', count(data.winners, 'winner', 'winners'), true))
    if (data.losers !== null) facts.push(scalar(data, 'losers', 'losers', count(data.losers, 'loser', 'losers'), true))
    if (data.breakevens !== null) facts.push(scalar(data, 'breakevens', 'breakevens', `${data.breakevens} breakeven`, true))
    return facts
  }
  if (data.entryPrice !== null) facts.push(scalar(data, 'entryPrice', 'entryPrice', `In ${price(data.entryPrice)}`, true))
  if (data.entryMin !== null) facts.push(scalar(data, 'entryMin', 'entryMin', clock(data.entryMin), true))
  if (data.stopPrice !== null) facts.push(scalar(data, 'stopPrice', 'stopPrice', `Stop ${price(data.stopPrice)}`, true))
  else if (data.stopDistance !== null) facts.push(scalar(data, 'stopDistance', 'stopDistance', `Stop ${distance(data.stopDistance)} pts`, true))
  if (data.targetPrice !== null) facts.push(scalar(data, 'targetPrice', 'targetPrice', `Target ${price(data.targetPrice)}`, true))
  if (data.exitPrice !== null) facts.push(scalar(data, 'exitPrice', 'exitPrice', `Out ${price(data.exitPrice)}`, true))
  if (data.exitMin !== null) facts.push(scalar(data, 'exitMin', 'exitMin', `out at ${clock(data.exitMin)}`, true))
  if (data.resultPoints !== null && (data.entryPrice === null || data.exitPrice === null)) facts.push(scalar(data, 'resultPoints', 'resultPoints', `${points(data.resultPoints)} pts`, true))
  return facts
}

/** What the money of a trade is worked out with: his accounts and groups, and his profile (the fee and the usual stop he set). */
type MoneyConfig = Pick<JournalConfig, 'accounts' | 'groups' | 'profile'>

/** The trade's in-and-out row is named for what it holds: "Prices" for prices alone, "Entry & exit" once a time is in it. */
function pricesLabel(facts: readonly Fact[]): string {
  if (facts.some((fact) => fact.id === 'entryMin' || fact.id === 'exitMin')) return 'Entry & exit'
  return facts.some((fact) => fact.id !== 'day') ? 'Prices' : 'Day'
}

/** "3 evals", "3 Apex evals", "3 accounts". */
function unnamedWords(count: number, kind: AccountKind | null, firm: string | null): string {
  const what = kind ? kindWord(kind, count) : count === 1 ? 'account' : 'accounts'
  return `${count} ${firm ? `${firm} ` : ''}${what}`
}

/**
 * The Accounts row's one line: "3 evals × 2 MES, +$160 each", "Apex Eval 1, Apex Eval 2 × 2 MES",
 * "8 accounts × 2 MNQ, +$960 in total". '' when the entry has no legs.
 */
export function accountsLine(data: EntryData, config: MoneyConfig, unit: Unit): string {
  if (data.legs.length === 0) return ''
  const taken = data.legs.filter((leg) => leg.status === 'taken')
  const named = taken.filter((leg) => leg.accountId !== null)
  const unnamed = taken.filter((leg) => leg.accountId === null && leg.unnamed)
  const accounts = taken.reduce((sum, leg) => sum + legAccounts(leg), 0)
  let who: string
  if (taken.length === 0) who = 'No account took it'
  else if (named.length > 0 && unnamed.length === 0 && named.length <= 3) who = named.map((leg) => nameIn(config.accounts, leg.accountId!)).join(', ')
  else if (named.length === 0 && unnamed.length === 1) who = unnamedWords(unnamed[0]!.unnamed!.count, unnamed[0]!.unnamed!.kind, unnamed[0]!.unnamed!.firm)
  else who = count(accounts, 'account', 'accounts')

  const sizes = new Set(taken.map((leg) => legContracts(leg, data)))
  const markets = new Set(taken.map((leg) => leg.instrument ?? data.instrument))
  const size = sizes.size === 1 ? [...sizes][0] : null
  const market = markets.size === 1 ? [...markets][0] : null
  let line = who
  if (taken.length > 0 && size !== null && size !== undefined) line += ` × ${size}${market ? ` ${market}` : ''}`

  const net = entryNet(data, { config })
  if (net.known && !net.partial) {
    const nets = taken.map((leg) => {
      const result = legNet(leg, data, config.profile)
      const many = legAccounts(leg)
      return result && many > 0 && result.cents % many === 0 ? result.cents / many : null
    })
    const each = nets.every((value) => value !== null && value === nets[0]) ? nets[0]! : null
    const written = accounts > 1 && each !== null ? money(each, unit) : money(net.cents, unit)
    if (written) line += accounts > 1 ? (each !== null ? `, ${written} each` : `, ${written} in total`) : `, ${written}`
  }
  const left = data.legs.length - taken.length
  if (left > 0 && taken.length > 0) line += `, ${left} not taken`
  return line
}

/** True when the accounts line itself states the size: every account that took it trades the entry's own size. */
function lineSaysSize(data: EntryData): boolean {
  const taken = data.legs.filter((leg) => leg.status === 'taken')
  return taken.length > 0 && data.contracts !== null && taken.every((leg) => legContracts(leg, data) === data.contracts)
}

/** Where the legs came from, for the Accounts chips: by hand as soon as one leg is his. */
/** A status read from his words onto last time's accounts ("copier didnt fire on the PA"): the leg stays a default, the key says so. */
const STATUS_KEY = /^leg:(skipped|copier-missed):/

function legsOrigin(data: EntryData): { state: FactState; key: string | null } {
  const hand = data.legs.some((leg) => !leg.origin)
  const words = data.legs.find((leg) => leg.origin?.from === 'words')?.origin
  // Only a status was read onto default legs: the line still says what his words said, and ✕ takes that back.
  const status = words ? null : (data.reader.applied.find((key) => STATUS_KEY.test(key)) ?? null)
  return { state: hand ? 'plain' : words || status ? 'words' : 'dim', key: hand ? null : (keyOf(words) ?? status) }
}

export function legsFact(data: EntryData, config: MoneyConfig, unit: Unit): Fact | null {
  if (data.legs.length === 0) return null
  return { id: 'legs', field: 'legs', text: accountsLine(data, config, unit), ...legsOrigin(data), figure: true }
}

/**
 * The sizes when the accounts that took it trade different sizes (the line cannot say "× 2"):
 * "2 · 2 · 1 contracts" beside named accounts in the line's order, otherwise "5 contracts on 3
 * accounts". '' when the sizes are the same, or when one of them is not known.
 */
export function legSizesLine(data: EntryData): string {
  const taken = data.legs.filter((leg) => leg.status === 'taken')
  const sizes = taken.map((leg) => legContracts(leg, data))
  if (taken.length === 0 || sizes.some((size) => size === null) || new Set(sizes).size === 1) return ''
  const each = data.kind === 'run' ? ' a trade' : ''
  const named = taken.every((leg) => leg.accountId !== null) && taken.length <= 3
  if (named) return `${sizes.join(' · ')} contracts${each}`
  const accounts = taken.reduce((sum, leg) => sum + legAccounts(leg), 0)
  const total = taken.reduce((sum, leg) => sum + legSize(leg, data), 0)
  return `${count(total, 'contract', 'contracts')}${each} on ${count(accounts, 'account', 'accounts')}`
}

/** The entry's own size is a chip only while no leg carries a size of its own and the accounts line does not say it. */
function entrySizeShows(data: EntryData): boolean {
  return data.contracts !== null && !lineSaysSize(data) && data.legs.every((leg) => leg.contracts === null)
}

/** The dots of the Accounts row: one per account, hollow when not named yet. */
export function legDots(data: EntryData, config: Pick<JournalConfig, 'accounts'>): Array<{ id: string; color: JournalConfig['accounts'][number]['color'] | null }> {
  const dots: Array<{ id: string; color: JournalConfig['accounts'][number]['color'] | null }> = []
  for (const leg of data.legs) {
    if (leg.status !== 'taken') continue
    if (leg.accountId !== null) dots.push({ id: leg.accountId, color: config.accounts.find((account) => account.id === leg.accountId)?.color ?? 'gray' })
    else for (let index = 0; index < Math.min(legAccounts(leg), 12); index++) dots.push({ id: `${leg.id}:${index}`, color: null })
  }
  return dots
}

/**
 * The net of the whole entry as the Result row shows it; null when unknown or when the lens hides
 * dollars. Always in ink, also when it is worked out from the prices: its arithmetic is one click away.
 */
export function netFact(data: EntryData, config: MoneyConfig, unit: Unit): Fact | null {
  const net = entryNet(data, { config })
  const written = net.known ? money(net.cents, unit) : null
  if (!written) return null
  const key = moneyKeyOf(data)
  const notes = [net.accountResults > 1 ? `across ${net.accountResults} accounts` : '', net.beforeFees ? 'before fees' : '', net.partial ? 'so far' : ''].filter(Boolean)
  return { id: 'net', field: 'legs', text: notes.length > 0 ? `${written} ${notes.join(', ')}` : written, state: key ? 'words' : 'plain', key, figure: true }
}

/**
 * The Result row: what he said or set of how it went, and what its numbers work out to (dim). A
 * word or a hand-set result that the file's money contradicts is not repeated: what the trade is
 * counted as shows instead (dim), so a Win never stands beside a minus. A
 * trade only said (math.ts `isSaidOnly`: typed, or told to Q) has no result until a file confirms
 * it, so nothing is worked out for it: "long MES 6915.50 at 9:42 stop 6910.50, out 6925.50" shows
 * no Win and no +2R of the app's. A setup he did not take has no outcome of his own either.
 */
function resultFacts(data: EntryData, config: JournalConfig): Fact[] {
  const facts: Fact[] = []
  const said = isSaidOnly(data)
  if (data.kind === 'trade') {
    const worked = data.missed || said ? null : outcomeOf(data, { config })
    if (data.outcome !== null && (worked === null || worked === data.outcome)) facts.push(scalar(data, 'outcome', 'outcome', OUTCOME[data.outcome]))
    else {
      if (worked) facts.push({ id: 'outcome', field: 'outcome', text: OUTCOME[worked], state: 'dim', key: null })
    }
  }
  const worked = said ? null : realizedR(data, { config })
  if (data.r !== null && (worked === null || worked === data.r)) facts.push(scalar(data, 'r', 'r', rGiven(data.r), true))
  else {
    if (worked !== null) facts.push({ id: 'r', field: 'r', text: r(worked), state: 'dim', key: null, figure: true })
  }
  if (data.riskCents !== null) facts.push(scalar(data, 'risk', 'risk', `Risked ${amount(data.riskCents)}`, true))
  return facts
}

/**
 * "3 of 3 followed", and the rules not answered yet beside it: "1 of 1 followed · 4 open".
 * '' while no rule is answered. Ordinary words: no percent, no grade.
 */
export function planLine(data: Pick<EntryData, 'rules'>): string {
  const plan = planOf(data)
  const open = openRules(data)
  return plan.answered === 0 ? '' : `${plan.followed} of ${plan.answered} followed${open > 0 ? ` · ${open} open` : ''}`
}

/** Rules on the entry with no answer yet ("did not apply" is an answer). */
export function openRules(data: Pick<EntryData, 'rules'>): number {
  return data.rules.filter((rule) => rule.answer === null).length
}

function ruleFact(rule: EntryRule): Fact {
  return { id: `rule:${rule.ruleId}`, field: null, item: rule.ruleId, text: `${rule.text}: ${ANSWER_WORDS[rule.answer!]}`, state: stateOf(rule.origin), key: keyOf(rule.origin) }
}

function mindFacts(data: EntryData, config: JournalConfig): Fact[] {
  return data.states.map((state) => {
    const item = `${state.id}@${state.phase ?? ''}`
    const name = nameIn(config.states, state.id)
    return { id: `state:${item}`, field: 'states', item, text: state.phase ? `${name} · ${PHASE_WORDS[state.phase]}` : name, state: stateOf(state.origin), key: keyOf(state.origin) }
  })
}

function workedFacts(data: EntryData, config: JournalConfig, extras: FactExtras): Fact[] {
  const facts: Fact[] = []
  const worked = (id: string, text: string): void => void facts.push({ id: `worked:${id}`, field: null, text, state: 'dim', key: null })
  const start = realStartMin(data)
  if (data.session === null && start !== null) {
    const session = sessionOf({ session: null, kind: 'trade', entryMin: start, windowStartMin: null }, config.windows)
    if (session) worked('session', `${nameIn(config.windows, session)} (from ${clock(start)})`)
  }
  for (const killzone of windowsAt(start, config.windows, 'killzone')) worked(`killzone:${killzone.id}`, killzone.name)
  const planned: R100 | null = data.kind === 'trade' ? plannedRR(data) : null
  if (planned !== null) worked('rr', `Planned ${rr(planned)}`)
  extras.tells.forEach((tell, index) => worked(`tell:${index}`, tell))
  return facts
}

/**
 * The rows of the sheet, in order, each only when it holds something. The Result row's net and
 * the Accounts row's line are separate (`netFact`, `legsFact`): they are drawn with their own
 * controls.
 */
export function factRows(data: EntryData, config: JournalConfig, extras: FactExtras): FactRow[] {
  const net = netFact(data, config, extras.unit)
  const legs = legsFact(data, config, extras.unit)
  const sizes = legSizesLine(data)
  const prices = priceFacts(data, extras)
  const rows: FactRow[] = [
    { id: 'trade', label: 'Trade', facts: tradeFacts(data, config) },
    { id: 'prices', label: data.kind === 'run' ? 'Run' : pricesLabel(prices), facts: prices },
    { id: 'result', label: 'Result', facts: [...resultFacts(data, config), ...(net ? [net] : [])] },
    // The size is part of the accounts line ("× 2 MES") when that line can say it; otherwise it is a chip of its own.
    // Legs of different sizes say their sizes; the entry's own size is a chip only while no leg has one of its own.
    { id: 'accounts', label: 'Accounts', facts: [...(legs ? [legs] : []), ...(sizes ? [{ id: 'legSizes', field: 'legs' as const, text: sizes, ...legsOrigin(data), figure: true }] : []), ...(entrySizeShows(data) ? [scalar(data, 'contracts', 'contracts', data.kind === 'run' ? `${data.contracts} a trade` : count(data.contracts!, 'contract', 'contracts'), true)] : [])] },
    { id: 'plan', label: 'Plan', facts: extras.ruleChips ? data.rules.filter((rule) => rule.answer !== null && rule.origin?.from === 'words').map(ruleFact) : [] },
    { id: 'mind', label: 'Mind', facts: mindFacts(data, config) },
    { id: 'mistakes', label: 'Mistakes', facts: data.mistakes.map((mistake) => ({ id: `mistake:${mistake.id}`, field: 'mistakes' as const, item: mistake.id, text: nameIn(config.mistakes, mistake.id), state: stateOf(mistake.origin), key: keyOf(mistake.origin) })) },
    { id: 'worked', label: 'Worked out', facts: workedFacts(data, config, extras) }
  ]
  return rows.filter((row) => row.facts.length > 0 || (row.id === 'plan' && planLine(data) !== ''))
}

// ---------------------------------------------------------------- what can still be added

export interface AddChoice {
  field: FieldId
  label: string
}

/** What each row can still take: its empty single values, and its lists (which always take one more). */
export function addChoices(data: EntryData): Array<{ row: RowId; label: string; choices: AddChoice[] }> {
  const run = data.kind === 'run'
  const choice = (empty: boolean, field: FieldId, label: string): AddChoice[] => (empty ? [{ field, label }] : [])
  const groups: Array<{ row: RowId; label: string; choices: AddChoice[] }> = [
    {
      row: 'trade',
      label: 'Trade',
      choices: [
        ...choice(data.instrument === null, 'instrument', 'Market'),
        ...choice(data.direction === null, 'direction', 'Direction'),
        { field: 'timeframes', label: 'Timeframe' },
        ...choice(data.setup === null, 'setup', 'Setup'),
        { field: 'confluences', label: 'Confluence' },
        ...choice(data.bias === null, 'bias', 'Bias'),
        ...choice(data.session === null, 'session', 'Session'),
        ...choice(!data.missed, 'missed', 'Did not take it')
      ]
    },
    {
      row: 'prices',
      label: run ? 'Run' : 'Entry & exit',
      choices: run
        ? [
            ...choice(data.windowStartMin === null || data.windowEndMin === null, 'window', 'Time window'),
            ...choice(data.tradeCountMin === null, 'tradeCount', 'Trades'),
            ...choice(data.winners === null, 'winners', 'Winners'),
            ...choice(data.losers === null, 'losers', 'Losers'),
            ...choice(data.breakevens === null, 'breakevens', 'Breakeven'),
            ...choice(data.origins.day?.from !== 'words', 'day', 'Day')
          ]
        : [
            ...choice(data.entryPrice === null, 'entryPrice', 'In'),
            ...choice(data.entryMin === null, 'entryMin', 'Time in'),
            ...choice(data.stopPrice === null, 'stopPrice', 'Stop'),
            ...choice(data.stopPrice === null && data.stopDistance === null, 'stopDistance', 'Stop in points'),
            ...choice(data.targetPrice === null, 'targetPrice', 'Target'),
            ...choice(data.exitPrice === null, 'exitPrice', 'Out'),
            ...choice(data.exitMin === null, 'exitMin', 'Time out'),
            ...choice(data.resultPoints === null && (data.entryPrice === null || data.exitPrice === null), 'resultPoints', 'Points'),
            ...choice(data.origins.day?.from !== 'words', 'day', 'Day')
          ]
    },
    {
      row: 'result',
      label: 'Result',
      choices: [...choice(!run && data.outcome === null, 'outcome', 'Outcome'), ...choice(data.r === null, 'r', 'R'), ...choice(data.riskCents === null, 'risk', 'Risk')]
    },
    { row: 'accounts', label: 'Accounts', choices: [...choice(data.legs.length === 0, 'legs', 'Accounts'), ...choice(data.contracts === null, 'contracts', 'Contracts')] },
    { row: 'mind', label: 'Mind', choices: [{ field: 'states', label: 'State of mind' }] },
    { row: 'mistakes', label: 'Mistakes', choices: [{ field: 'mistakes', label: 'Mistake' }] }
  ]
  return groups.filter((group) => group.choices.length > 0)
}

// ---------------------------------------------------------------- the arithmetic behind the net

/**
 * How the net came about, one line for each way: "16 pts × $5 × 2 × 3 accounts = +$480" for
 * legs worked out from the prices (legs of one size and contract share a line), what a file's
 * fills add up to less the fee ("+$250 in your file − $3.72 fees = +$246.28"), and what was typed
 * or shared out of a total for the others. Every figure is math.ts's. Nothing for an entry
 * with no money of its own (math.ts `inNoFigure`): a trade no file brought yet ("long MES 6915.50
 * at 9:42, out 6920, 2 contracts on eval 1" is his words, not +$45) and a setup he did not take.
 */
export function netArithmetic(data: EntryData, config: MoneyConfig): string[] {
  if (inNoFigure(data)) return []
  const lines: string[] = []
  const pts = pointsOf(data)
  const worked = new Map<string, { contracts: number; pointValue: number; accounts: number; cents: number; fees: number; beforeFees: boolean }>()
  const file = { gross: 0, cents: 0, fees: 0, accounts: 0, beforeFees: false }
  let typed = 0
  let typedAccounts = 0
  let split = false
  for (const leg of data.legs) {
    const result = legNet(leg, data, config.profile)
    if (!result) continue
    const instrument = leg.instrument ?? data.instrument
    const contracts = legContracts(leg, data)
    if (result.basis === 'worked-out' && instrument !== null && contracts !== null) {
      const id = `${instrument}:${contracts}`
      const group = worked.get(id) ?? { contracts, pointValue: INSTRUMENTS[instrument].pointValueCents, accounts: 0, cents: 0, fees: 0, beforeFees: false }
      group.accounts += legAccounts(leg)
      group.cents += result.cents
      group.fees += result.fees ?? 0
      group.beforeFees ||= result.beforeFees
      worked.set(id, group)
    } else if (leg.netFrom === 'file') {
      file.gross += result.cents + (result.fees ?? 0)
      file.cents += result.cents
      file.fees += result.fees ?? 0
      file.accounts += legAccounts(leg)
      file.beforeFees ||= result.beforeFees
    } else {
      typed += result.cents
      typedAccounts += legAccounts(leg)
      split ||= leg.netFrom === 'split'
    }
  }
  for (const group of worked.values()) {
    if (pts === null) continue
    const sum = `${points(pts).replace(/^\+/, '')} pts × ${amount(group.pointValue)} × ${group.contracts} × ${count(group.accounts, 'account', 'accounts')}`
    lines.push(`${sum}${group.fees !== 0 ? ` − ${amount(group.fees)} fees` : ''} = ${money(group.cents)}${group.beforeFees ? ', before fees' : ''}`)
  }
  if (file.accounts > 0) {
    const across = file.accounts > 1 ? ` across ${file.accounts} accounts` : ''
    lines.push(`${money(file.gross)} in your file${across}${file.fees !== 0 ? ` − ${amount(file.fees)} fees = ${money(file.cents)}` : ''}${file.beforeFees ? ', before fees' : ''}`)
  }
  if (typedAccounts > 0) {
    const how = moneyKeyOf(data) ? 'from your words' : 'as typed'
    lines.push(`${money(typed)} ${how}${typedAccounts > 1 ? ` across ${typedAccounts} accounts` : ''}${split ? ', split by size' : ''}`)
  }
  const net = entryNet(data, { config })
  if (net.partial) lines.push('Some accounts have no result yet.')
  return lines
}

// ---------------------------------------------------------------- typed values the shared fields do not read

/** R as he types it: "2", "+2.3", "-1", "−0.5", "1.5r". In hundredths; null when it is not an R. */
export function parseR(text: string): R100 | null {
  const match = /^([+\-−])?\s*(\d{1,3})(?:[.,](\d{1,2}))?\s*r?$/i.exec(text.trim())
  if (!match) return null
  const value = Number(match[2]) * 100 + Number((match[3] ?? '').padEnd(2, '0') || '0')
  return match[1] === '-' || match[1] === '−' ? (value === 0 ? 0 : -value) : value
}

/** Points made or lost, signed: "22", "+22.5", "-4.25". In hundredths. */
export function parsePoints(text: string): number | null {
  const match = /^([+\-−])?\s*(\d{1,5})(?:[.,](\d{1,2}))?\s*(?:pts?|points?)?$/i.exec(text.trim())
  if (!match) return null
  const value = Number(match[2]) * 100 + Number((match[3] ?? '').padEnd(2, '0') || '0')
  return match[1] === '-' || match[1] === '−' ? (value === 0 ? 0 : -value) : value
}

/** A fresh id for a list item he adds from a picker: the name as a short word, made unique. */
export function listIdFor(name: string, taken: ReadonlyArray<{ id: string }>): string {
  const base = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'item'
  let id = base
  for (let n = 2; taken.some((item) => item.id === id); n++) id = `${base}-${n}`
  return id
}
