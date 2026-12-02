/**
 * The import, from the files he gave to what the journal stores (IMPORT.md 5.1 as changed by
 * DAY.md 5.10). No React here: the review sheet draws what `reviewOf` returns and calls
 * `applyImport` with the journal's own doors.
 *
 *   readFiles     each file read by the engine; one it cannot read is told in plain words and
 *                 changes nothing.
 *   reviewOf      what Import would do, against the journal as it would be: the accounts the
 *                 files name and the journal does not know are added (a short name each, one
 *                 kind and one firm for all), and a file of one account can also be put on his
 *                 other accounts ("Also on": boxes he ticks, remembered as a copy group).
 *   stepsOf       the config to store, the entries to make and to change, the words of the toast.
 *   applyImport   the config first, then ONE batch (one Undo), the toast, the day's page.
 *
 * Every number comes from the files through src/shared/trades/import: nothing is worked out here
 * but sums of what the engine gave.
 */
import { accountIdOf, fileNet, joinPages, leadOf, newAccountsFor, parseFile, planImport, platformName, TRADESYNCER_PAGE } from '@shared/trades/import'
import type { ImportAction, ImportPlan, ParsedFile, ParseFailure, PlannedEntry } from '@shared/trades/import'
import { journalClock } from '@shared/trades/time'
import type { Account, AccountGroup, AccountKind, Cents, ClockMinutes, DayKey, Direction, EntryData, Hundredths, ImportPrefs, JournalConfig, Entry } from '@shared/trades/types'
import { clock, count, day as dayLabel } from '../format'
import { namesFor, oneLine } from '../setup/model'

// ---------------------------------------------------------------- reading

/** A file as it was given: its name and its text. */
export interface GivenFile {
  name: string
  text: string
  /** Too large to be an export: it was not read (its text is empty). */
  oversize?: boolean
}

/** A file the engine could not read, in his words. */
export interface FileProblem {
  name: string
  message: string
}

export interface ReadResult {
  files: ParsedFile[]
  problems: FileProblem[]
}

/** The most text a file may hold to be read at all (the Downloads scan uses the same limit). */
export const MAX_FILE_BYTES = 20 * 1024 * 1024

const quoted = (line: string): string => (line.trim() === '' ? 'nothing' : `“${line.length > 120 ? `${line.slice(0, 120)}…` : line}”`)

const listed = (items: readonly string[]): string => (items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`)

/** Why a file was not read, in plain words. */
export function failureText(failure: ParseFailure): string {
  if (failure.error === 'empty') return 'This file is empty.'
  if (failure.error === 'too-large') return 'This file is too large to be an export of orders.'
  const missing = failure.missing ?? []
  // A few columns short of Tradesyncer's export: it is that export, cut down. Anything else is another kind of file.
  if (failure.error === 'unknown-columns' && missing.length > 0 && missing.length <= 4) {
    return `This looks like Tradesyncer’s orders history without the ${missing.length === 1 ? 'column' : 'columns'} ${listed(missing)}. Export it again with every column.`
  }
  return `This is not an export I know. Its first line is: ${quoted(failure.header)}`
}

/** Every file read on the journal's clock. The same file given twice is read once. */
export function readFiles(given: readonly GivenFile[], zone: string): ReadResult {
  const files: ParsedFile[] = []
  const problems: FileProblem[] = []
  const seen = new Set<string>()
  for (const file of given) {
    const mark = `${file.name}\u0000${file.text}`
    if (seen.has(mark)) continue
    seen.add(mark)
    if (file.oversize === true || file.text.length > MAX_FILE_BYTES) {
      problems.push({ name: file.name, message: failureText({ error: 'too-large', header: '' }) })
      continue
    }
    const read = parseFile(file.text, { name: file.name, zone })
    if ('error' in read) problems.push({ name: file.name, message: failureText(read) })
    else files.push(read)
  }
  return { files, problems }
}

// ---------------------------------------------------------------- what he chose on the sheet

export interface Choices {
  /** The names he typed for new accounts, by the platform's name (as `platformName` compares it). None: the prefilled one. */
  names: Readonly<Record<string, string>>
  /** The kind and the firm of every new account. */
  kind: AccountKind
  firm: string
  /** "Also on", for a file of one account: the accounts ticked. null: as last time. */
  alsoOn: readonly string[] | null
  /** Trades he left out, by their line's key. */
  leftOut: ReadonlySet<string>
}

export const startingChoices = (): Choices => ({ names: {}, kind: 'evaluation', firm: '', alsoOn: null, leftOut: new Set() })

/** Ids that stay the same while the sheet is open: the same account keeps its id from one review to the next. */
export interface IdBook {
  of: (what: string) => string
}

export function idBook(newId: () => string): IdBook {
  const held = new Map<string, string>()
  return {
    of: (what) => {
      let id = held.get(what)
      if (id === undefined) {
        id = newId()
        held.set(what, id)
      }
      return id
    }
  }
}

// ---------------------------------------------------------------- the review

export interface ReviewLine {
  key: string
  action: ImportAction
  day: DayKey
  minutes: ClockMinutes
  market: string
  direction: Direction
  qty: number
  entry: Hundredths
  exit: Hundredths | null
  /** What the trade made over the accounts in the files, after fees when they are known; null: no result yet. */
  cents: Cents | null
  /** What happens to it: "New", "Already here", "Adds numbers to your 9:42 MES long". */
  note: string
  /** False: he left it out, or it is here already. */
  included: boolean
  planned: PlannedEntry
}

export interface NewAccount {
  /** As the file names it. */
  platform: string
  id: string
  /** The name it will have. */
  name: string
  /** The name it gets when he types none. */
  prefilled: string
  trades: number
}

export interface AlsoOn {
  /** The file's own account, by its journal name. */
  lead: string
  options: Array<{ id: string; name: string; ticked: boolean }>
  /** What the boxes mean now: "Only this account", "Eval 2 and Eval 3 get the same trades, worked out by size". */
  line: string
}

export interface ReviewTotal {
  platform: string
  /** The journal's name for it. */
  name: string
  trades: number
  wins: number
  losses: number
  cents: Cents | null
}

export interface Review {
  plan: ImportPlan
  /** The journal's config as Import will leave it: new accounts, the copy group, what importing remembers. */
  config: JournalConfig
  /** "Tradesyncer orders · 4 accounts · Wed Nov 18" */
  source: string
  newAccounts: NewAccount[]
  alsoOn: AlsoOn | null
  /** The trades in time order, by trading day. */
  days: Array<{ day: DayKey; label: string; lines: ReviewLine[] }>
  totals: ReviewTotal[]
  /** Every account together, as the files have it. */
  sum: Cents | null
  /** Whether the money is before fees (the file has none and no fee per side is set), or after. */
  fees: 'before' | 'after'
  tally: { trades: number; wins: number; losses: number; flats: number }
  /** In his words, the one that matters most first. */
  warnings: string[]
  /** How many trades Import would write. */
  count: number
}

export interface ReviewOptions {
  now: number
  newId: () => string
  ids: IdBook
  /** For day labels: the year is said only when it is not today's. */
  today?: DayKey
}

/** The name of the group "Also on" keeps its boxes in. */
export const COPY_GROUP_NAME = 'Copied together'

const lineKey = (planned: PlannedEntry): string => {
  const lead = leadOf(planned.trades)
  return `${platformName(lead.account)}|${lead.key}`
}

const sameMembers = (group: AccountGroup, ids: readonly string[]): boolean => group.members.length === ids.length && ids.every((id) => group.members.some((member) => member.accountId === id))

/**
 * The config with "Also on" as ticked: no box, no copying; otherwise a group of the file's
 * account and the ticked ones (one he already has when it is exactly those; else the journal's
 * own "Copied together", made or changed) that importing copies to.
 */
function withAlsoOn(config: JournalConfig, leadId: string, ticked: readonly string[], ids: IdBook): JournalConfig {
  const prefs: ImportPrefs = config.importing ?? { copyTo: null, zone: null, chartOffsets: [], dismissed: [] }
  if (ticked.length === 0) return prefs.copyTo === null ? config : { ...config, importing: { ...prefs, copyTo: null } }
  const wanted = [leadId, ...ticked]
  const exact = config.groups.find((group) => sameMembers(group, wanted))
  if (exact) return prefs.copyTo === exact.id ? config : { ...config, importing: { ...prefs, copyTo: exact.id } }
  const own = config.groups.find((group) => group.name === COPY_GROUP_NAME)
  const members = wanted.map((accountId) => ({ accountId, contracts: own?.members.find((member) => member.accountId === accountId)?.contracts ?? null }))
  const group: AccountGroup = own ? { ...own, members } : { id: ids.of('copy-group'), name: COPY_GROUP_NAME, members }
  return { ...config, groups: own ? config.groups.map((each) => (each.id === own.id ? group : each)) : [...config.groups, group], importing: { ...prefs, copyTo: group.id } }
}

/**
 * Platform accounts in the order of their names, numbers by value ("…-02" before "…-10"). The
 * file itself lists them as its newest rows happen to fall, which says nothing: by name,
 * "Eval 1" is his first account every time.
 */
const byPlatformName = (a: string, b: string): number => platformName(a).localeCompare(platformName(b), 'en', { numeric: true })

/** "Tradesyncer orders", "Tradovate fills": whose export and which report. */
function sourceName(files: readonly ParsedFile[]): string {
  const names = new Set(files.map((file) => (file.source === 'tradesyncer' ? 'Tradesyncer orders' : `Tradovate ${file.kind}`)))
  return listed([...names])
}

/**
 * The warning that matters most, in his words: the files start inside a trade. With the page
 * that holds the oldest orders full (Tradesyncer exports 100 at a time), the day had more.
 */
function cutOffWarning(files: readonly ParsedFile[], completeFrom: number, zone: string): string {
  let oldest: { at: number; rows: number } | null = null
  for (const file of files) {
    if (file.source !== 'tradesyncer') continue
    for (const order of file.orders) {
      const at = order.placedAt ?? order.filledAt
      if (at !== null && (oldest === null || at < oldest.at)) oldest = { at, rows: file.rows }
    }
  }
  const starts = `This file starts at ${clock(journalClock(completeFrom, zone).minutes)}.`
  if (oldest?.rows === TRADESYNCER_PAGE) return `${starts} Tradesyncer exports ${TRADESYNCER_PAGE} orders at a time and the day had more: export the next page too and drop it here.`
  return `${starts} The orders before that are missing, so the trade it starts inside is left out. Export the earlier orders too and drop them here.`
}

/** What Import would do with these files, with what he chose on the sheet. Changes nothing. */
export function reviewOf(files: readonly ParsedFile[], journal: { entries: readonly Entry[]; config: JournalConfig }, choices: Choices, options: ReviewOptions): Review {
  const first = planImport(files, journal, { now: options.now, newId: options.newId })

  // The accounts the files name and the journal does not know: added, one by one so each keeps its id and its colour.
  const unknown = first.accounts.filter((account) => account.accountId === null && platformName(account.name) !== '').sort((a, b) => byPlatformName(a.name, b.name))
  const prefilled = namesFor(choices.firm, choices.kind, unknown.length, journal.config.accounts)
  const made: Account[] = []
  const newAccounts: NewAccount[] = []
  unknown.forEach((account, index) => {
    const [fresh] = newAccountsFor([account.name], { accounts: [...journal.config.accounts, ...made] }, { newId: () => options.ids.of(`account:${platformName(account.name)}`), kind: choices.kind, firm: oneLine(choices.firm) })
    if (!fresh) return
    const typed = oneLine(choices.names[platformName(account.name)] ?? '')
    const name = typed !== '' ? typed : prefilled[index] ?? fresh.name
    made.push({ ...fresh, name })
    newAccounts.push({ platform: account.name, id: fresh.id, name, prefilled: prefilled[index] ?? fresh.name, trades: account.trades })
  })
  let config: JournalConfig = made.length === 0 ? journal.config : { ...journal.config, accounts: [...journal.config.accounts, ...made] }

  // A file of one account: his other accounts as boxes.
  let alsoOn: AlsoOn | null = null
  const only = first.accounts.length === 1 ? first.accounts[0]! : null
  const leadId = only ? accountIdOf(only.name, config) : null
  if (only && leadId !== null) {
    const others = config.accounts.filter((account) => !account.archived && account.id !== leadId)
    if (others.length > 0) {
      const remembered = journal.config.groups.find((group) => group.id === (journal.config.importing?.copyTo ?? null))
      const before = remembered?.members.some((member) => member.accountId === leadId) ? remembered.members.map((member) => member.accountId) : []
      const ticked = (choices.alsoOn ?? before).filter((id) => others.some((account) => account.id === id))
      config = withAlsoOn(config, leadId, ticked, options.ids)
      const names = others.filter((account) => ticked.includes(account.id)).map((account) => account.name)
      alsoOn = {
        lead: config.accounts.find((account) => account.id === leadId)?.name ?? only.name,
        options: others.map((account) => ({ id: account.id, name: account.name, ticked: ticked.includes(account.id) })),
        line: names.length === 0 ? 'Only this account' : `${listed(names)} ${names.length === 1 ? 'gets' : 'get'} the same trades, worked out by size`
      }
    }
  }

  const plan = config === journal.config ? first : planImport(files, { entries: journal.entries, config }, { now: options.now, newId: options.newId })
  const zone = config.profile.timeZone

  const lines: ReviewLine[] = plan.entries.map((planned) => {
    const key = lineKey(planned)
    const nets = planned.trades.map((trade) => fileNet(trade, config.profile))
    return {
      key,
      action: planned.action,
      day: planned.day,
      minutes: planned.line.minutes,
      market: planned.line.market,
      direction: planned.line.direction,
      qty: planned.line.qty,
      entry: planned.line.entry,
      exit: planned.line.exit,
      cents: nets.every((net) => net !== null) ? nets.reduce<number>((sum, net) => sum + net!, 0) : null,
      note: planned.line.note,
      included: planned.action !== 'same' && !choices.leftOut.has(key),
      planned
    }
  })
  const days = plan.days.map((day) => ({ day, label: dayLabel(day, options.today), lines: lines.filter((line) => line.day === day) }))

  const totals: ReviewTotal[] = [...plan.totals].sort((a, b) => byPlatformName(a.account, b.account)).map((total) => {
    const id = accountIdOf(total.account, config)
    return {
      platform: total.account,
      name: config.accounts.find((account) => account.id === id)?.name ?? total.account,
      trades: total.trades,
      wins: total.wins,
      losses: total.losses,
      cents: total.grossCents === null ? null : total.grossCents - (total.feesCents ?? 0)
    }
  })
  const withMoney = totals.filter((total) => total.cents !== null)
  const scored = lines.filter((line) => line.cents !== null)

  // The cut-off first and in his words; the engine's own sentence about it is left out, the rest follows.
  const joined = joinPages(files)
  const engineCut = joined.map((file) => file.cut?.warning ?? '').filter(Boolean)
  const prefixes = joined.map((file) => `${file.name}: `).filter((prefix) => prefix !== ': ')
  const rest = plan.warnings
    .filter((warning) => !engineCut.some((cut) => warning.endsWith(cut)))
    // One file: its name before each sentence says nothing.
    .map((warning) => (joined.length === 1 && prefixes[0] && warning.startsWith(prefixes[0]) ? warning.slice(prefixes[0].length) : warning))
  const warnings = plan.completeFrom === null ? rest : [cutOffWarning(files, plan.completeFrom, zone), ...rest]

  const accountCount = plan.accounts.length
  const where = accountCount === 1 ? plan.accounts[0]!.name || 'one account' : count(accountCount, 'account', 'accounts')
  const when = days.length === 0 ? null : days.length === 1 ? days[0]!.label : `${days[0]!.label} to ${days[days.length - 1]!.label}`
  return {
    plan,
    config,
    source: [sourceName(files), where, when].filter(Boolean).join(' · '),
    newAccounts,
    alsoOn,
    days,
    totals,
    sum: withMoney.length === 0 ? null : withMoney.reduce((sum, total) => sum + total.cents!, 0),
    fees: plan.totals.length > 0 && plan.totals.every((total) => total.grossCents === null || total.feesFrom !== null) ? 'after' : 'before',
    tally: { trades: lines.length, wins: scored.filter((line) => line.cents! > 0).length, losses: scored.filter((line) => line.cents! < 0).length, flats: scored.filter((line) => line.cents === 0).length },
    warnings,
    count: lines.filter((line) => line.included).length
  }
}

// ---------------------------------------------------------------- applying

export interface ImportSteps {
  /** How many trades are written. 0: nothing to do, no step. */
  count: number
  /** The journal's config with what the import adds: accounts with their platform names, the copy group, what importing remembers. */
  config: (config: JournalConfig) => JournalConfig
  create: EntryData[]
  update: Array<{ id: string; data: EntryData }>
  /** The undo step's name, and the key its own Undo finds it by. */
  label: string
  /** "11 trades imported for Tue Dec 1" */
  toast: string
  /** The day whose page opens after: the one that got the most trades, the latest of equals. */
  day: DayKey | null
}

const MAX_DISMISSED = 40

/** The config with these Downloads files remembered as dealt with ("name|size|mtime"), the newest 40 kept. */
export function withDismissed(config: JournalConfig, keys: readonly string[]): JournalConfig {
  const prefs: ImportPrefs = config.importing ?? { copyTo: null, zone: null, chartOffsets: [], dismissed: [] }
  const fresh = keys.filter((key) => key !== '' && !prefs.dismissed.includes(key))
  if (fresh.length === 0) return config
  return { ...config, importing: { ...prefs, dismissed: [...prefs.dismissed, ...fresh].slice(-MAX_DISMISSED) } }
}

/** What Import does, from a review. `dismiss`: the keys of the files that came from Downloads. */
export function stepsOf(review: Review, dismiss: readonly string[] = [], today?: DayKey): ImportSteps {
  const taken = review.days.flatMap((day) => day.lines).filter((line) => line.included)
  const create = taken.filter((line) => line.planned.entryId === null).map((line) => line.planned.data)
  const update = taken.filter((line) => line.planned.entryId !== null).map((line) => ({ id: line.planned.entryId!, data: line.planned.data }))
  const perDay = new Map<DayKey, number>()
  for (const line of taken) perDay.set(line.day, (perDay.get(line.day) ?? 0) + 1)
  const dayKeys = [...perDay.keys()].sort()
  const day = dayKeys.reduce<DayKey | null>((best, key) => (best === null || perDay.get(key)! >= perDay.get(best)! ? key : best), null)
  const label = (key: DayKey): string => dayLabel(key, today)
  const when = dayKeys.length === 0 ? '' : dayKeys.length === 1 ? label(dayKeys[0]!) : dayKeys.length === 2 ? `${label(dayKeys[0]!)} and ${label(dayKeys[1]!)}` : `${label(dayKeys[0]!)} to ${label(dayKeys[dayKeys.length - 1]!)}`
  const trades = count(taken.length, 'trade', 'trades')
  const added = review.config
  return {
    count: taken.length,
    config: (config) => {
      const fresh = added.accounts.filter((account) => !config.accounts.some((own) => own.id === account.id))
      const next: JournalConfig = {
        ...config,
        ...(fresh.length > 0 ? { accounts: [...config.accounts, ...fresh] } : {}),
        ...(added.groups !== config.groups ? { groups: added.groups } : {}),
        ...(added.importing && added.importing.copyTo !== (config.importing?.copyTo ?? null) ? { importing: { ...(config.importing ?? added.importing), copyTo: added.importing.copyTo } } : {})
      }
      const kept = withDismissed(next, dismiss)
      // Nothing to add: the same object, so nothing is written.
      return fresh.length === 0 && added.groups === config.groups && kept.importing === config.importing ? config : kept
    },
    create,
    update,
    label: `Import ${trades} for ${when}`,
    toast: `${trades} imported for ${when}`,
    day
  }
}

/** The journal's doors the import goes through (trades/actions.ts and the app's toast), so this file can be tested without a window. */
export interface Doors {
  saveConfig: (recipe: (config: JournalConfig) => JournalConfig) => Promise<boolean>
  applyBatch: (batch: { create?: readonly EntryData[]; update?: ReadonlyArray<{ id: string; recipe: (data: EntryData) => EntryData }> }, undoLabel: string) => Promise<{ ok: boolean; made: string[] }>
  undoBatchStep: (label: string) => Promise<boolean>
  toast: (message: string, options: { action: { label: string; run: () => void } }) => unknown
  openDay: (day: DayKey) => void
}

/**
 * 'done'      stored: one undo step, the toast with Undo, the day's page.
 * 'nothing'   there was nothing to write; no step was made.
 * 'config'    the accounts could not be stored: nothing was imported (the journal said why).
 * 'partly'    a trade could not be stored (the journal said which write failed); what was stored
 *             is one undo step, and the same file again brings the rest.
 */
export type ImportOutcome = 'done' | 'nothing' | 'config' | 'partly'

export async function applyImport(steps: ImportSteps, doors: Doors): Promise<ImportOutcome> {
  if (steps.count === 0) return 'nothing'
  // The accounts first: an entry's leg names its account.
  if (!(await doors.saveConfig(steps.config))) return 'config'
  const result = await doors.applyBatch({ create: steps.create, update: steps.update.map((item) => ({ id: item.id, recipe: () => item.data })) }, steps.label)
  if (!result.ok) return 'partly'
  doors.toast(steps.toast, { action: { label: 'Undo', run: () => void doors.undoBatchStep(steps.label) } })
  if (steps.day !== null) doors.openDay(steps.day)
  return 'done'
}
