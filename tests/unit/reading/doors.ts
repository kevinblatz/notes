/**
 * What the app keeps of words he types, through the same code the app runs, as one short line a
 * trade, so a test can say it the way he would read it: "took MES long x2 in 7304 out 7311.25 won".
 *
 *   quick   the hotkey's box (box/reading.ts)
 *   day     the day page's box: his words cut into trades and the day (dayreader)
 *   plan    Before the open (behavior/calendar.ts)
 *   note    a note Q may read (notes/reads.ts)
 *
 * Only what his words gave is listed: a default the app filled in by itself ("the last market he
 * traded") is marked with a "?" ("MES?"), so a test can tell a value read from one guessed.
 */
import type { NoteEntry } from '@shared/noteEntries'
import { Speller } from '@shared/spelling'
import { passFacts, type PassValue } from '@shared/reading/pass'
import { defaultJournalConfig } from '@shared/trades/defaults'
import { dayContextFor, dayTradesFor, planDay, readDay } from '@shared/trades/dayreader'
import { planImport } from '@shared/trades/import/plan'
import type { FileFill, ParsedFile } from '@shared/trades/import/types'
import { isSaidOnly, outcomeOf, tellsATrade } from '@shared/trades/math'
import { newEntryData } from '@shared/trades/reader/apply'
import { wordsKept } from '@shared/trades/tally'
import { journalClock } from '@shared/trades/time'
import type { Entry, EntryData, JournalConfig } from '@shared/trades/types'
import { dayFacts } from '../../../src/renderer/src/q/behavior/calendar'
import { pageSays } from '../../../src/renderer/src/q/behavior/report'
import { readsOf } from '../../../src/renderer/src/q/notes/reads'
import { planQuickReading, type Offer } from '../../../src/renderer/src/trades/box/reading'
import { appDictionary } from '../wordLists'

export type Door = 'quick' | 'day' | 'plan' | 'note'

/** One trade, or one setup he passed on, as the app kept it. */
export interface Kept {
  /** took: his trade, said only. passed: "Didn't take it". words: kept as words, no trade in them. */
  as: 'took' | 'passed' | 'words'
  /** The values his words gave, by name: { market: 'MES', side: 'long', in: 7304 }. */
  values: Record<string, string | number>
  /** Filled in by the app itself, not from his words. */
  guessed: Record<string, string | number>
  /**
   * Of a setup he passed on in the quick box: the market, the side, the level and the time in his words, read when
   * asked for (reading/pass.ts). The entry itself carries none of them; the day box's does, so there they are values.
   */
  pass?: Record<string, string | number>
  tags: string[]
  states: string[]
  mistakes: string[]
  /** What the app would only ask about, in the Not sure row. */
  offered: string[]
  data: EntryData
}
export interface Reading {
  kept: Kept[]
  /** What a note says of the market: "fvg@4h", and "expect:up (expects)" for what he only expects. */
  market: string[]
  /** What the day's page gives Behavior: "slept 7", "payout", "feels Calm". */
  day: string[]
}

export const CT = 'America/Chicago'
/** Friday 4 December 2026, 14:10 in Chicago: every line is typed then unless it says otherwise. */
export const DAY = '2026-12-04'
export const NOW = Date.UTC(2026, 11, 4, 20, 10)
const DEMO = 'DEMO-000000-01'
export const speller = new Speller(appDictionary())

export function journalConfig(now = NOW): JournalConfig {
  const config = defaultJournalConfig(CT, now)
  config.profile.timeZone = CT
  config.accounts = [{ id: 'sample', name: 'Sample 1', firm: '', kind: 'evaluation', sizeCents: 5_000_000, color: 'blue', archived: false }]
  config.accounts[0]!.platformIds = [DEMO]
  return config
}

let serial = 0
const newId = (): string => `made-${++serial}`

/** The trade he made a week before, from a file: a journal with some history, where "the last market" is MES. */
function weekBefore(config: JournalConfig): Entry {
  const tIn = NOW - 7 * 86_400_000
  const clock = journalClock(tIn, CT)
  const data: EntryData = {
    ...newEntryData(tIn, config), draft: false, day: clock.date, entryMin: clock.minutes, exitMin: clock.minutes + 9, instrument: 'MES', direction: 'long', entryPrice: 731_000, exitPrice: 731_600, contracts: 1, origins: {},
    imported: { source: 'tradesyncer', at: tIn + 3_600_000, contract: 'MESZ6', trades: [{ account: DEMO, key: 'week-before' }], tIn, tOut: tIn + 540_000 }
  }
  return { id: 'week-before', revision: 1, createdAt: tIn, updatedAt: tIn, deletedAt: null, data }
}

const clockText = (minutes: number): string => `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}`
const price = (hundredths: number | null): number | null => (hundredths === null ? null : hundredths / 100)
const RESULT = { win: 'won', loss: 'lost', breakeven: 'even', mixed: 'mixed' } as const

function keptOf(data: EntryData, config: JournalConfig, offers: readonly Offer[] = []): Kept {
  const values: Kept['values'] = {}
  const guessed: Kept['guessed'] = {}
  const put = (name: string, value: string | number | null | undefined, field?: keyof EntryData['origins']): void => {
    if (value === null || value === undefined) return
    ;(field && data.origins[field]?.from === 'default' ? guessed : values)[name] = value
  }
  put('market', data.instrument, 'instrument')
  put('side', data.direction, 'direction')
  put('size', data.contracts, 'contracts')
  put('in', price(data.entryPrice), 'entryPrice')
  put('out', price(data.exitPrice), 'exitPrice')
  put('stop', price(data.stopPrice), 'stopPrice')
  put('target', price(data.targetPrice), 'targetPrice')
  if (data.kind === 'run') {
    put('trades', data.tradeCountMin, 'tradeCount')
    put('wins', data.winners, 'winners')
    put('losses', data.losers, 'losers')
    put('from', data.windowStartMin === null ? null : clockText(data.windowStartMin), 'window')
    put('to', data.windowEndMin === null ? null : clockText(data.windowEndMin), 'window')
  } else {
    put('from', data.entryMin === null ? null : clockText(data.entryMin), 'entryMin')
    put('to', data.exitMin === null ? null : clockText(data.exitMin), 'exitMin')
  }
  const outcome = data.missed ? null : data.kind === 'run' ? data.outcome : outcomeOf(data, { config })
  if (outcome) values.result = RESULT[outcome as keyof typeof RESULT] ?? outcome
  put('points', price(data.resultPoints), 'resultPoints')
  put('r', price(data.r), 'r')
  const said = /^pnl:(-?\d+)/.exec(data.reader.applied.find((key) => key.startsWith('pnl:')) ?? '')
  if (said) values.dollars = Number(said[1]) / 100
  if (data.day !== DAY) put('date', data.day, 'day')
  put('bias', data.bias, 'bias')
  const confidence = pageSays(data).confidence
  if (confidence !== undefined) values.confidence = confidence
  return {
    as: data.missed ? 'passed' : isSaidOnly(data) || tellsATrade(data) ? 'took' : 'words',
    values,
    guessed,
    tags: data.confluences.map((tag) => (tag.tf ? `${tag.id}@${tag.tf}` : tag.id)),
    states: data.states.map((state) => state.id),
    mistakes: data.mistakes.map((mistake) => mistake.id),
    offered: offers.flatMap((offer) => (offer.kind === 'logged-time' ? [] : [offer.suggestion.key])),
    data
  }
}

const dayPage = (config: JournalConfig, now: number, patch: Partial<EntryData>): Entry => ({
  id: 'page', revision: 1, createdAt: now, updatedAt: now, deletedAt: null, data: { ...newEntryData(now, config), draft: false, kind: 'day', day: DAY, legs: [], contracts: null, rules: [], origins: {}, ...patch }
})
function factsOf(page: Entry, config: JournalConfig): string[] {
  const facts = dayFacts(page, config)
  return [...(facts.sleep === undefined ? [] : [`slept ${facts.sleep}`]), ...(facts.payout ? ['payout'] : []), ...facts.feelings.map((name) => `feels ${name}`)]
}

/** The same words through one door. A note is given as its lines, each written a minute after the one before. */
/** What the first setup he let go is, as a fact in his words. */
function passOf(text: string): Record<string, string | number> {
  const fact = passFacts(text, { shelf: 'trade', id: 'typed', day: DAY }, { speller, instrument: 'MES' }).find((one) => one.type === 'pass')
  if (!fact) return {}
  const { price: level, minute } = fact.value as PassValue
  return { ...(fact.market ? { market: fact.market } : {}), ...(fact.side ? { side: fact.side } : {}), ...(level === null ? {} : { in: level / 100 }), ...(minute === null ? {} : { from: clockText(minute) }) }
}
/** One kept thing with what his words say of a setup he passed on put beside it: what a line and its twins are held to. */
export const withPass = <T extends Pick<Kept, 'values' | 'pass'>>(kept: T): T => (kept.pass ? { ...kept, values: { ...kept.values, ...kept.pass } } : kept)

export function read(text: string, door: Door, now = NOW): Reading {
  const config = journalConfig(now)
  const before = [weekBefore(config)]
  if (door === 'quick') {
    const data: EntryData = { ...newEntryData(now, config, before[0]!, { newId }), draft: false, rawText: text }
    const plan = planQuickReading({ id: 'typed', data }, config, before, speller, { newId })
    const kept = keptOf(plan.data, config, plan.offers)
    return { kept: [kept.as === 'passed' ? { ...kept, pass: passOf(text) } : kept], market: [], day: [] }
  }
  if (door === 'day') {
    const context = dayContextFor(DAY, before, config, { computerZone: CT, speller })
    const reading = readDay(text, dayTradesFor(before, DAY, config), context)
    const plan = planDay(reading, text, { entries: before, dayRecord: null, config, context }, { now, newId, speller })
    const page = dayPage(config, now, plan.dayRecord.data)
    return { kept: plan.create.filter((data) => data.kind !== 'day').map((data) => keptOf(data, config)), market: [], day: factsOf(page, config) }
  }
  if (door === 'plan') return { kept: [], market: [], day: factsOf(dayPage(config, now, { rawText: '', dayNotes: { morning: text, writeUps: [] } }), config) }
  const entries = text.split('\n').map((line, index) => ({ index, kind: 'text', at: now + index * 60_000, atSource: 'written', end: 0, text: line }) as NoteEntry)
  const market = readsOf('note', entries, now).flatMap((found) => found.features.map((feature) => (feature.mode === 'seen' ? feature.key : `${feature.key} (${feature.mode === 'expect' ? 'expects' : feature.mode})`)))
  return { kept: [], market: [...new Set(market)], day: [] }
}

/** One trade of an orders file, as a test writes it: "L 7304 7311 8:42 8:48". */
function fileOf(trades: string): ParsedFile {
  const midnight = NOW - journalClock(NOW, CT).minutes * 60_000 - (NOW % 60_000)
  const at = (clock: string): number => midnight + (Number(clock.split(':')[0]) * 60 + Number(clock.split(':')[1])) * 60_000 + 7_000
  const fills = trades.split(';').flatMap((trade): FileFill[] => {
    const [side, entry, exit, from, to] = trade.trim().split(/\s+/)
    const fill = (t: number, way: 'buy' | 'sell', value: string): FileFill => ({ t, account: DEMO, contract: `${Number(value) > 15_000 ? 'MNQ' : 'MES'}Z6`, side: way, qty: 1, price: Math.round(Number(value) * 10_000), fillId: `fill-${++serial}`, orderId: null, feeCents: null })
    return [fill(at(from!), side === 'L' ? 'buy' : 'sell', entry!), fill(at(to!), side === 'L' ? 'sell' : 'buy', exit!)]
  })
  return { kind: 'fills', name: 'orders_history.csv', accounts: [DEMO], fills, orders: [], pairs: [], rows: fills.length, skipped: 0, warnings: [], zoned: false, completeFrom: null }
}
export interface DayKept {
  /** Every entry of the day but the page itself, as lineOf writes it with no "?", in the order they were made. */
  kept: string[]
  /** The words on each of them, and on the day's own page. */
  words: string[]
  page: string
  entries: Entry[]
}
/**
 * A day as he goes on writing it: each step is what he types in the day page's box, or a file ("file: L 7304 7311 8:42 8:48;
 * S 7326 7319 9:02 9:10"), or the hotkey's box ("quick: long 7304 out 7311"), one after another on the same day.
 */
export function boxes(steps: readonly string[], had: readonly Entry[] = []): DayKept {
  const config = journalConfig()
  const before = weekBefore(config)
  let entries: Entry[] = [...had]
  let page = null as Entry | null
  let now = NOW - 3_600_000
  const row = (id: string, data: EntryData): Entry => ({ id, revision: 1, createdAt: now, updatedAt: now, deletedAt: null, data })
  const put = (id: string, data: EntryData): void => void (entries = entries.map((entry) => (entry.id === id ? { ...entry, data } : entry)))
  for (const step of steps) {
    now += 60_000
    const all = (): Entry[] => [before, ...entries]
    if (step.startsWith('file:')) {
      const plan = planImport([fileOf(step.slice(5))], { entries: [...all(), ...(page ? [page] : [])], config }, { now, newId })
      for (const item of plan.entries) if (item.entryId) put(item.entryId, item.data); else entries.push(row(newId(), item.data))
      for (const item of plan.alongside) put(item.entryId, item.data)
      for (const item of plan.lifted) {
        entries = entries.filter((entry) => entry.id !== item.entryId)
        const held = page
        if (held) page = { ...held, data: { ...held.data, rawText: wordsKept(held.data.rawText, item.words) } }
      }
    } else if (step.startsWith('quick:')) {
      const id = newId()
      const data: EntryData = { ...newEntryData(now, config, all().at(-1)!, { newId }), draft: false, rawText: step.slice(6).trim() }
      entries.push(row(id, planQuickReading({ id, data }, config, all(), speller, { newId }).data))
    } else {
      const context = dayContextFor(DAY, all(), config, { computerZone: CT, speller })
      const plan = planDay(readDay(step, dayTradesFor(all(), DAY, config), context), step, { entries: all(), dayRecord: page, config, context }, { now, newId, speller })
      for (const item of plan.update) if (page && item.id === page.id) page = { ...page, data: item.data }; else put(item.id, item.data)
      for (const data of plan.create) if (data.kind === 'day') page = row('page', data); else entries.push(row(newId(), data))
      entries = entries.filter((entry) => !plan.lift?.includes(entry.id))
      if (!page && plan.dayRecord) page = row('page', plan.dayRecord.data)
    }
  }
  return { kept: entries.map((entry) => lineOf(keptOf(entry.data, config)).replaceAll('?', '')), words: entries.map((entry) => entry.data.rawText), page: page?.data.rawText ?? '', entries }
}

const amount = (value: string | number): string => (Number(value) > 0 ? `+${value}` : String(value).replace('-', '−'))
/** "took MES long x2 in 7304 out 7311.25 from 9:42 won". The order never changes. */
export function lineOf({ as, values: v, guessed: g }: Pick<Kept, 'as' | 'values' | 'guessed'>): string {
  const either = (name: string, before = ''): string[] => (v[name] !== undefined ? [`${before}${v[name]}`] : g[name] !== undefined ? [`${before}${g[name]}?`] : [])
  return [
    as, ...either('market'), ...either('side'), ...(v.trades === undefined ? [] : [`${v.trades} trades`]), ...(v.wins === undefined ? [] : [`${v.wins} won`]), ...(v.losses === undefined ? [] : [`${v.losses} lost`]), ...(v.size === undefined ? [] : [`x${v.size}`]),
    ...either('in', 'in '), ...either('out', 'out '), ...either('stop', 'stop '), ...either('target', 'target '), ...either('from', 'from '), ...either('to', 'to '), ...either('result'),
    ...(v.points === undefined ? [] : [`${amount(v.points)} pts`]), ...(v.r === undefined ? [] : [`${amount(v.r)}R`]), ...(v.dollars === undefined ? [] : [`${amount(v.dollars)} dollars`]),
    ...(v.date === undefined ? [] : [`on ${v.date}`]), ...(v.bias === undefined ? [] : [`bias ${v.bias}`]), ...(v.confidence === undefined ? [] : [`confidence ${v.confidence}`])
  ].join(' ')
}
/** All of it on one line, for the frozen readings: what it kept, its tags, his states and mistakes, and what is only offered. */
export function fullLineOf(kept: Kept): string {
  const part = (name: string, list: readonly string[]): string[] => (list.length ? [`${name} ${[...list].sort().join(', ')}`] : [])
  return [lineOf(kept), ...part('tags', kept.tags), ...part('felt', kept.states), ...part('mistakes', kept.mistakes), ...part('rules', kept.data.rules.filter((r) => r.answer === 'followed' || r.answer === 'broken').map((r) => `${r.ruleId} ${r.answer}`)), ...part('asks', kept.offered)].join(' | ')
}
/** "took … out 7301 …" fits when its pieces stand there in that order, the first at the start and the last at the end. */
export function fits(pattern: string, line: string): boolean {
  const parts = pattern.split('…').map((part) => part.trim())
  const words = ` ${line} `
  let from = 0
  return parts.every((part, index) => {
    if (part === '') return true
    const at = words.indexOf(` ${part} `, from)
    if (at < 0 || (index === 0 && at !== 0)) return false
    from = at + part.length + 1
    return index < parts.length - 1 || from === words.length - 1
  })
}
export const linesOf = (reading: Reading): string[] => [...reading.kept.map(fullLineOf), ...(reading.market.length ? [`reads ${reading.market.join(', ')}`] : []), ...(reading.day.length ? [`day ${reading.day.join(', ')}`] : [])]

/**
 * Would the next import give this entry a real fill? The file holds one trade of that day on the
 * market, the side and the time the app put on the entry: some other trade he did take.
 */
export function importFills(kept: Kept, now = NOW): boolean {
  const config = journalConfig(now)
  const { data } = kept
  const side = data.direction ?? 'long'
  const market = data.instrument ?? 'MES'
  const midnight = NOW - journalClock(NOW, CT).minutes * 60_000 - (NOW % 60_000)
  const opened = midnight + (data.entryMin ?? 570) * 60_000
  const at = data.entryPrice === null ? (/NQ/.test(market) ? 26_310 : 7_318) : data.entryPrice / 100
  let n = 0
  const fill = (t: number, way: 'buy' | 'sell', value: number): FileFill => ({ t, account: DEMO, contract: `${market}Z6`, side: way, qty: 1, price: Math.round(value * 10_000), fillId: String(++n), orderId: null, feeCents: null })
  const file: ParsedFile = { kind: 'fills', name: 'orders_history.csv', accounts: [DEMO], fills: [fill(opened, side === 'long' ? 'buy' : 'sell', at), fill(opened + 180_000, side === 'long' ? 'sell' : 'buy', at + 4)], orders: [], pairs: [], rows: 2, skipped: 0, warnings: [], zoned: false, completeFrom: null }
  const entry: Entry = { id: 'said', revision: 1, createdAt: now, updatedAt: now, deletedAt: null, data }
  return planImport([file], { entries: [weekBefore(config), entry], config }, { now: now + 3_600_000, newId }).entries.some((item) => item.entryId === 'said' && item.action === 'fills')
}
