/**
 * The import, from the files he gave to what the journal stores (IMPORT.md 5.1 as changed by
 * DAY.md 5.10). No React here: the review sheet draws what `reviewOf` returns and calls
 * `applyImport` with the journal's own doors.
 *
 *   readFiles     each file read by the engine; one it cannot read is told in plain words and
 *                 changes nothing.
 *   reviewOf      what Import would do, against the journal as it would be: the accounts the
 *                 files name and the journal does not know are added (a short name and a kind
 *                 each, one firm for all), and a file of one account can also be put on his
 *                 other accounts ("Also on": boxes he ticks, remembered as a copy group).
 *   stepsOf       the config to store, the entries to make and to change, the words of the toast.
 *   applyImport   the config first, then ONE batch (one Undo), the toast, the day's page.
 *
 * Every number comes from the files through src/shared/trades/import. What the sheet says a trade
 * or the whole import made is asked of the entries as Import would leave them, through the same sums
 * the day's page uses (query.ts `summarize`, math.ts `entryNet`): the sheet never says one thing and
 * the day another.
 *
 * Eval | Funded (book.ts): each account's part of a trade goes to the calendar of that account's kind,
 * whichever calendar is showing. So trades of a file can go to both, and what they make is said for
 * each calendar by itself, never added.
 */
import { BOOKS, calendarsOf, entriesIn, legBook, otherBook, seenIn, shownIn, standsIn } from '@shared/trades/book'
import { accountIdOf, fileNet, joinPages, kindInName, leadOf, newAccountsFor, parseFile, planImport, platformName, TRADESYNCER_PAGE } from '@shared/trades/import'
import { entryNet, legAccounts } from '@shared/trades/math'
import { isCounted, queryContext, summarize } from '@shared/trades/query'
import type { FileTrade, ImportAction, ImportPlan, ParsedFile, ParseFailure, PlannedEntry } from '@shared/trades/import'
import { wordsKept } from '@shared/trades/tally'
import { journalClock } from '@shared/trades/time'
import type { Account, AccountGroup, AccountKind, Book, Cents, ClockMinutes, DayKey, Direction, EntryData, Hundredths, ImportPrefs, JournalConfig, Entry } from '@shared/trades/types'
import { clock, count, day as dayLabel, tallyOf } from '../format'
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
  // The quote ends with a full stop: "Nothing was changed." may follow it on the sheet.
  return `This is not an export I know. Its first line is: ${quoted(failure.header)}.`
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
  /**
   * Which of his own accounts a file's account is ("This is my Eval 1"), by the platform's name:
   * an account's id, or NEW_ACCOUNT for a new one. None: as the names make obvious (`tieOffers`).
   */
  ties: Readonly<Record<string, string>>
  /** The kinds he chose for new accounts, the same way. None: what the platform's name plainly says, else the calendar showing. */
  kinds: Readonly<Record<string, AccountKind>>
  /** The firm of every new account. */
  firm: string
  /** "Also on", for a file of one account: the accounts ticked. null: as last time. */
  alsoOn: readonly string[] | null
  /** Trades he left out, by the keys of their line (`ReviewLine.keys`). */
  leftOut: ReadonlySet<string>
  /** Trades in Trash he ticked, the same way: they start left out, because he threw them away. */
  brought: ReadonlySet<string>
  /** The file's accounts he left out (the boxes on their totals), by the platform's name: none of their trades is imported. */
  skipped: ReadonlySet<string>
}

export const startingChoices = (): Choices => ({ names: {}, ties: {}, kinds: {}, firm: '', alsoOn: null, leftOut: new Set(), brought: new Set(), skipped: new Set() })

/** A trade in Trash starts left out: he threw it away. One his own Undo of an import put there he did not. */
const startsOut = (planned: Pick<PlannedEntry, 'action' | 'before'>): boolean => planned.action === 'back' && !planned.before?.imported?.undone

/** The choices after he ticked or unticked a line. */
export function withLine(choices: Choices, line: Pick<ReviewLine, 'keys' | 'planned'>, included: boolean): Partial<Choices> {
  const back = startsOut(line.planned)
  const set = new Set(back ? choices.brought : choices.leftOut)
  for (const key of line.keys) {
    if (included === back) set.add(key)
    else set.delete(key)
  }
  return back ? { brought: set } : { leftOut: set }
}

/** In `Choices.ties`: the file's account is a new one. */
export const NEW_ACCOUNT = ''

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
  /** The keys of every account's trade on the line: left out by all of them, so it stays out whichever accounts he unticks after. */
  keys: string[]
  action: ImportAction
  day: DayKey
  minutes: ClockMinutes
  market: string
  direction: Direction
  qty: number
  entry: Hundredths
  exit: Hundredths | null
  /** What the trade makes in `book` once it is in the journal, over every account it has there; null: no result yet. */
  cents: Cents | null
  /** What happens to it: "New", "Already here", "Adds numbers to your 9:42 MES long". */
  note: string
  /** The calendars it stands in once it is in the journal, and the one its line is about: the calendar showing when it is one of them. */
  books: readonly Book[]
  book: Book
  /** The calendars an account's part of it comes into now; none when it only gets better numbers, or is here already. */
  comesTo: readonly Book[]
  /** False: he left it out, it is here already, or it is in Trash and he did not tick it. */
  included: boolean
  planned: PlannedEntry
}

export interface NewAccount {
  /** As the file names it. */
  platform: string
  /** The journal account it goes on: a new one's id, or his own when tied. */
  id: string
  /** The name it will have (his own account's name when tied). */
  name: string
  /** His own account this one is ("This is my …"); null: a new account. */
  tie: string | null
  /** His accounts it can be: the ones with no platform name yet that no other of the file's accounts is. */
  offers: Array<{ id: string; name: string }>
  /** The name it gets when he types none. */
  prefilled: string
  /** Its kind: chosen, or set beforehand. His own account's when tied. */
  kind: AccountKind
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
  /** False: he left this account out. Its row stays, with the file's figures, to be ticked again. */
  ticked: boolean
  /** The journal's name for it. */
  name: string
  trades: number
  cents: Cents | null
}

/** What the trades above make in one calendar once Import is done: the ticked ones and the ones here already, on every account they have there. Its day's page says the same. */
export interface Figures {
  /** Which calendar. */
  of: Book
  sum: Cents | null
  /** Set when some of that money is on accounts no file is from: how many accounts it is on, and how many of them are worked out by size. */
  copies: { accounts: number; worked: number } | null
  /** Whether the money is before fees (none known and no fee per side is set), only 'some' of it is, or after. */
  fees: 'before' | 'some' | 'after'
  /** The same trades by how they went, counted as the day counts them. */
  tally: { trades: number; wins: number; losses: number; flats: number }
  /** How many accounts they are on. */
  accounts: number
}

/** Its own figures are of the calendar showing, or of the other one when none of the trades is there. */
export interface Review extends Figures {
  plan: ImportPlan
  /** The journal's config as Import will leave it: new accounts, the copy group, what importing remembers. */
  config: JournalConfig
  /** "Tradesyncer orders · 4 accounts · Wed Nov 18"; one account by his name for it: "Tradesyncer orders · Eval 1 · Wed Nov 18" */
  source: string
  /** The same in parts, so the platform's name of a one-account file can sit dim beside his. */
  sourceParts: { files: string; account: { name: string; platform: string | null } | null; accounts: string | null; when: string | null }
  newAccounts: NewAccount[]
  alsoOn: AlsoOn | null
  /** The trades in time order, by trading day. */
  days: Array<{ day: DayKey; label: string; lines: ReviewLine[] }>
  totals: ReviewTotal[]
  /** The same figures in the other calendar, when some of the trades stand there too. The money of the two is never added. */
  also: Figures | null
  /** How many of the files' accounts he left out. */
  skipped: number
  /** The calendar showing. */
  book: Book
  /** Where the trades go, Eval first, when that is not simply the calendar showing: "8 trades to Eval, 8 to Funded". */
  goes: Array<{ book: Book; trades: number }> | null
  /** How many of the trades were in the journal before and are in the other calendar only. */
  elsewhere: number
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
  /** The calendar showing (Eval | Funded). Missing: Eval. */
  book?: Book
}

/** The name of the group "Also on" keeps its boxes in. */
export const COPY_GROUP_NAME = 'Copied together'

const tradeKey = (trade: FileTrade): string => `${platformName(trade.account)}|${trade.key}`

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
 * `on`: the accounts it is about, when it is not all of them.
 */
function cutOffWarning(files: readonly ParsedFile[], completeFrom: number, zone: string, on: readonly string[]): string {
  let oldest: { at: number; rows: number } | null = null
  for (const file of files) {
    if (file.source !== 'tradesyncer') continue
    for (const order of file.orders) {
      // The export is sorted by when each order was done with.
      const at = order.doneAt ?? order.placedAt ?? order.filledAt
      if (at !== null && (oldest === null || at < oldest.at)) oldest = { at, rows: file.rows }
    }
  }
  const starts = `This file starts at ${clock(journalClock(completeFrom, zone).minutes)}${on.length > 0 ? ` on ${listed(on)}` : ''}.`
  if (oldest?.rows === TRADESYNCER_PAGE) return `${starts} Tradesyncer exports ${TRADESYNCER_PAGE} orders at a time and the day had more: export the next page too and drop it here.`
  return `${starts} The orders before that are missing, so the trade it starts inside is left out. Export the earlier orders too and drop them here.`
}

/** Every platform account his accounts are known by. */
const platformNames = (accounts: readonly Account[]): string[] => accounts.flatMap((account) => account.platformIds ?? [])

/**
 * Which of his accounts each of the file's unknown accounts is, as chosen or as the names make
 * obvious. His accounts that can be one: not archived and with no platform name yet; each is
 * one file account's at most. Obvious: an account he named as the platform does, or his single
 * such account for a file of one account, unless the platform's name says it is of another kind.
 * Otherwise none: a new account.
 */
export function tieOffers(unknown: readonly string[], fileAccounts: number, accounts: readonly Account[], ties: Choices['ties']): Array<{ platform: string; tie: string | null; offers: Array<{ id: string; name: string }> }> {
  const free = accounts.filter((account) => !account.archived && (account.platformIds ?? []).every((id) => platformName(id) === ''))
  const chosen = new Map<string, string | null>()
  const taken = new Set<string>()
  // What he chose first, in the file's order; then what the names make obvious, for the rest.
  for (const platform of unknown) {
    const choice = ties[platformName(platform)]
    if (choice === undefined) continue
    const id = choice !== NEW_ACCOUNT && free.some((account) => account.id === choice) && !taken.has(choice) ? choice : null
    chosen.set(platform, id)
    if (id !== null) taken.add(id)
  }
  for (const platform of unknown) {
    if (chosen.has(platform)) continue
    const named = free.find((account) => !taken.has(account.id) && platformName(account.name) === platformName(platform))
    const only = fileAccounts === 1 && unknown.length === 1 && free.length === 1 && !taken.has(free[0]!.id) ? free[0]! : null
    const says = kindInName(platform, platformNames(accounts))
    const id = (named ?? (says === null || says === only?.kind ? only : null))?.id ?? null
    chosen.set(platform, id)
    if (id !== null) taken.add(id)
  }
  return unknown.map((platform) => {
    const tie = chosen.get(platform) ?? null
    return { platform, tie, offers: free.filter((account) => account.id === tie || !taken.has(account.id)).map((account) => ({ id: account.id, name: account.name })) }
  })
}

/**
 * What Import would do with these files, with what he chose on the sheet. Changes nothing.
 * `journal.entries`: every entry, the ones in Trash too, so that a trade he threw away is not offered as new.
 */
export function reviewOf(files: readonly ParsedFile[], journal: { entries: readonly Entry[]; config: JournalConfig }, choices: Choices, options: ReviewOptions): Review {
  const showing: Book = options.book ?? 'eval'
  const skipped = (platform: string): boolean => choices.skipped.has(platformName(platform))
  const planning = { now: options.now, newId: options.newId, book: showing, without: choices.skipped }
  const first = planImport(files, journal, planning)

  // The accounts the files name and the journal does not know: his own when he says so (the
  // platform's name stored on it), else added, one by one so each keeps its id and its colour.
  const unknown = first.accounts.filter((account) => account.accountId === null && platformName(account.name) !== '' && !skipped(account.name)).sort((a, b) => byPlatformName(a.name, b.name))
  const tied = tieOffers(
    unknown.map((account) => account.name),
    first.accounts.length,
    journal.config.accounts,
    choices.ties
  )
  const others = [...platformNames(journal.config.accounts), ...first.accounts.map((account) => account.name)]
  const kindOf = (platform: string): AccountKind => choices.kinds[platformName(platform)] ?? kindInName(platform, others) ?? (showing === 'funded' ? 'funded' : 'evaluation')
  const made: Account[] = []
  const newAccounts: NewAccount[] = []
  /** "Eval 1", "Eval 2", "Funded 1": numbered by kind, past the names his accounts have. */
  const prefilled: Array<{ name: string }> = []
  let own = journal.config.accounts
  unknown.forEach((account, index) => {
    const { tie, offers } = tied[index]!
    const mine = tie === null ? null : own.find((item) => item.id === tie)
    if (mine) {
      own = own.map((item) => (item.id === mine.id ? { ...item, platformIds: [...(item.platformIds ?? []).filter((id) => platformName(id) !== ''), account.name] } : item))
      newAccounts.push({ platform: account.name, id: mine.id, name: mine.name, tie: mine.id, offers, prefilled: mine.name, kind: mine.kind, trades: account.trades })
      return
    }
    const kind = kindOf(account.name)
    const [fresh] = newAccountsFor([account.name], { accounts: [...journal.config.accounts, ...made] }, { newId: () => options.ids.of(`account:${platformName(account.name)}`), kind, firm: oneLine(choices.firm) })
    if (!fresh) return
    const given = namesFor(choices.firm, kind, 1, [...journal.config.accounts, ...prefilled])[0] ?? fresh.name
    prefilled.push({ name: given })
    const typed = oneLine(choices.names[platformName(account.name)] ?? '')
    const name = typed !== '' ? typed : given
    made.push({ ...fresh, name })
    newAccounts.push({ platform: account.name, id: fresh.id, name, tie: null, offers, prefilled: given, kind, trades: account.trades })
  })
  let config: JournalConfig = made.length === 0 && own === journal.config.accounts ? journal.config : { ...journal.config, accounts: [...own, ...made] }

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

  const plan = config === journal.config ? first : planImport(files, { entries: journal.entries, config }, planning)
  const zone = config.profile.timeZone

  const lines: ReviewLine[] = plan.entries.map((planned) => {
    const keys = planned.trades.map(tradeKey)
    const included = startsOut(planned) ? keys.some((key) => choices.brought.has(key)) : planned.action !== 'same' && !keys.some((key) => choices.leftOut.has(key))
    const books = calendarsOf(planned.data)
    const book = shownIn(planned.data, showing)
    const data = seenIn(planned.data, book)
    const net = entryNet(data, { config })
    return {
      key: tradeKey(leadOf(planned.trades)),
      keys,
      action: planned.action,
      day: planned.day,
      minutes: planned.line.minutes,
      market: planned.line.market,
      direction: planned.line.direction,
      // In both calendars, an account of this one can have traded another size than the file's leader.
      qty: books.length > 1 ? data.contracts ?? planned.line.qty : planned.line.qty,
      entry: planned.line.entry,
      exit: planned.line.exit,
      cents: net.known ? net.cents : null,
      // Left where it is, it is in Trash; ticked, it comes back from there.
      note: planned.action === 'back' && !included ? 'In Trash' : planned.line.note,
      books,
      book,
      comesTo: partsComeTo(planned),
      included,
      planned
    }
  })
  const days = plan.days.map((day) => ({ day, label: dayLabel(day, options.today), lines: lines.filter((line) => line.day === day) }))

  // The entries of these trades as they will be: a line he left out is as it was before (nothing, or an entry an import made).
  const kept: Entry[] = lines.flatMap((line, index) => {
    const data = line.included ? line.planned.data : line.action === 'back' ? null : line.planned.before
    return data === null ? [] : [{ id: line.planned.entryId ?? `new:${index}`, revision: 1, createdAt: 0, updatedAt: 0, deletedAt: null, data }]
  })
  const counted = kept.filter(isCounted)
  const context = queryContext(config, [], options.today ?? days[0]?.day ?? '1970-01-01')
  const figuresIn = (book: Book): Figures => {
    const here = entriesIn(counted, book)
    const summary = summarize(here, context)
    const on = onAccounts(here.map((entry) => entry.data))
    return {
      of: book,
      sum: summary.netEntries === 0 ? null : summary.net,
      copies: on.worked === 0 ? null : on,
      fees: summary.netEntries === 0 || !summary.afterFees ? 'before' : summary.beforeFees ? 'some' : 'after',
      tally: tallyOf(summary),
      accounts: on.accounts
    }
  }
  const holds = (book: Book): boolean => counted.some((entry) => standsIn(entry.data, book))
  const of = holds(showing) || !holds(otherBook(showing)) ? showing : otherBook(showing)

  /** The trades each account's row is about: the ones that count above; an account he left out keeps the file's, to be ticked again. */
  const inFigures = new Set(
    lines.flatMap((line) => (line.included || line.action === 'same' ? line.keys : line.action === 'back' ? [] : (line.planned.before?.imported?.trades ?? []).map((item) => `${platformName(item.account)}|${item.key}`)))
  )
  const totals: ReviewTotal[] = [...plan.totals].sort((a, b) => byPlatformName(a.account, b.account)).map((total) => {
    const id = accountIdOf(total.account, config)
    const ticked = !skipped(total.account)
    const own = ticked ? lines.flatMap((line) => line.planned.trades).filter((trade) => platformName(trade.account) === platformName(total.account) && inFigures.has(tradeKey(trade))) : null
    const nets = own?.map((trade) => fileNet(trade, config.profile)).filter((net): net is number => net !== null) ?? []
    return {
      platform: total.account,
      ticked,
      name: config.accounts.find((account) => account.id === id)?.name ?? total.account,
      trades: own ? own.length : total.trades,
      cents: own ? (nets.length === 0 ? null : nets.reduce((sum, net) => sum + net, 0)) : total.grossCents === null ? null : total.grossCents - (total.feesCents ?? 0)
    }
  })

  // The cut-off first and in his words; the engine's own sentence about it is left out, the rest follows.
  const joined = joinPages(files)
  const engineCut = joined.map((file) => file.cut?.warning ?? '').filter(Boolean)
  const nameOf = (platform: string): string => config.accounts.find((account) => account.id === accountIdOf(platform, config))?.name ?? platform
  const prefixes = joined.map((file) => `${file.name}: `).filter((prefix) => prefix !== ': ')
  const rest = plan.warnings
    .filter((warning) => !engineCut.some((cut) => warning.endsWith(cut)))
    // One file: its name before each sentence says nothing.
    .map((warning) => (joined.length === 1 && prefixes[0] && warning.startsWith(prefixes[0]) ? warning.slice(prefixes[0].length) : warning))
    // An account by his name for it, not the platform's.
    .map((warning) => plan.accounts.reduce((text, item) => (item.name !== '' && text.startsWith(`${item.name}: `) ? `${nameOf(item.name)}${text.slice(item.name.length)}` : text), warning))
  // Nothing is missing when the trade cut off is in the journal already (plan.cut).
  const cutOn = plan.cut.length < plan.accounts.filter((account) => !skipped(account.name)).length ? plan.cut.map(nameOf) : []
  const warnings = plan.completeFrom === null || plan.cut.length === 0 ? rest : [cutOffWarning(files, plan.completeFrom, zone, cutOn), ...rest]

  const taken = lines.filter((line) => line.included)
  const goes = BOOKS.map((book) => ({ book, trades: taken.filter((line) => line.comesTo.includes(book)).length })).filter((item) => item.trades > 0)

  const accountCount = plan.accounts.length
  // One account: by his name for it, the platform's beside it when that is another.
  const single = accountCount === 1 ? plan.accounts[0]! : null
  const singleName = single ? config.accounts.find((account) => account.id === accountIdOf(single.name, config))?.name ?? (single.name || 'one account') : null
  const account = single && singleName !== null ? { name: singleName, platform: single.name !== '' && single.name !== singleName ? single.name : null } : null
  const accounts = single ? null : count(accountCount, 'account', 'accounts')
  const when = days.length === 0 ? null : days.length === 1 ? days[0]!.label : `${days[0]!.label} to ${days[days.length - 1]!.label}`
  const sourceParts = { files: sourceName(files), account, accounts, when }
  return {
    ...figuresIn(of),
    also: of === showing && holds(otherBook(showing)) ? figuresIn(otherBook(showing)) : null,
    plan,
    config,
    source: [sourceParts.files, account?.name ?? accounts, when].filter(Boolean).join(' · '),
    sourceParts,
    newAccounts,
    alsoOn,
    days,
    totals,
    skipped: totals.filter((total) => !total.ticked).length,
    book: showing,
    goes: goes.some((item) => item.book !== showing) ? goes : null,
    elsewhere: lines.filter((line) => line.comesTo.length === 0 && line.book !== showing).length,
    warnings,
    count: taken.length
  }
}

/** The calendars an account's part of the trade comes into with this import. */
function partsComeTo({ action, before, data }: PlannedEntry): readonly Book[] {
  if (before === null || action === 'back' || !before.imported) return calendarsOf(data)
  const more = data.legs.filter((leg) => leg.status === 'taken' && !before.legs.some((had) => had.id === leg.id))
  return BOOKS.filter((book) => more.some((leg) => legBook(leg, data) === book))
}

/** How many accounts these trades are on, and how many of them no file is from: worked out by size. */
function onAccounts(trades: readonly EntryData[]): { accounts: number; worked: number } {
  const on = new Set<string>()
  const exact = new Set<string>()
  let unnamed = 0
  for (const data of trades) {
    const taken = data.legs.filter((leg) => leg.status === 'taken')
    for (const leg of taken) {
      if (leg.accountId === null) continue
      on.add(leg.accountId)
      if (leg.netCents !== null) exact.add(leg.accountId)
    }
    unnamed = Math.max(unnamed, taken.reduce((sum, leg) => sum + (leg.accountId === null ? legAccounts(leg) : 0), 0))
  }
  return { accounts: on.size + unnamed, worked: [...on].filter((id) => !exact.has(id)).length }
}

// ---------------------------------------------------------------- applying

export interface ImportSteps {
  /** How many trades are written. 0: nothing to do, no step. */
  count: number
  /** The journal's config with what the import adds: accounts with their platform names, the copy group, what importing remembers. */
  config: (config: JournalConfig) => JournalConfig
  create: EntryData[]
  update: Array<{ id: string; data: EntryData }>
  /** Entries in Trash that come back, with the file's numbers and everything of his. */
  back: Array<{ id: string; data: EntryData }>
  /** His counts whose trades are there one by one now: they go, and their words stay on the day (ImportPlan `lifted`). */
  lifted: ImportPlan['lifted']
  /** The undo step's name, and the key its own Undo finds it by. */
  label: string
  /** "11 trades imported for Tue Dec 1" */
  toast: string
  /** The day whose page opens after: the one that got the most trades, the latest of equals. */
  day: DayKey | null
  /** The calendar it opens in: the one showing when any trade of that day stands there, else the other. */
  book: Book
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
  const update = taken.filter((line) => line.planned.entryId !== null && line.action !== 'back').map((line) => ({ id: line.planned.entryId!, data: line.planned.data }))
  const back = taken.filter((line) => line.action === 'back').map((line) => ({ id: line.planned.entryId!, data: line.planned.data }))
  // His trades on those days that the file does not hold, made from his words before the file came
  // (an old entry split first): they take the accounts the file's trades were on, so the day ends on
  // the file's accounts whatever order he did things in. Same file again: none.
  for (const item of review.plan.alongside) if (taken.some((line) => line.day === item.day)) update.push({ id: item.entryId, data: item.data })
  // A count goes only when every trade the plan brings to its calendar that day is taken: with one left out, the day may not
  // hold them all. One here already is on the day; one in Trash is when he ticked it, and the count may need it to be.
  const lifted = review.plan.lifted.filter((item) => {
    const lines = review.days.flatMap((day) => day.lines).filter((line) => line.day === item.day && line.books.includes(item.book))
    const returns = lines.filter((line) => line.action === 'back' && line.included).length
    return lines.some((line) => line.included) && lines.every((line) => line.included || line.action === 'same' || line.action === 'back') && returns >= item.back
  })
  const perDay = new Map<DayKey, number>()
  for (const line of taken) perDay.set(line.day, (perDay.get(line.day) ?? 0) + 1)
  const dayKeys = [...perDay.keys()].sort()
  const day = dayKeys.reduce<DayKey | null>((best, key) => (best === null || perDay.get(key)! >= perDay.get(best)! ? key : best), null)
  const opened = taken.filter((line) => line.day === day)
  const book = opened.length === 0 || opened.some((line) => line.book === review.book) ? review.book : otherBook(review.book)
  const label = (key: DayKey): string => dayLabel(key, today)
  const when = dayKeys.length === 0 ? '' : dayKeys.length === 1 ? label(dayKeys[0]!) : dayKeys.length === 2 ? `${label(dayKeys[0]!)} and ${label(dayKeys[1]!)}` : `${label(dayKeys[0]!)} to ${label(dayKeys[dayKeys.length - 1]!)}`
  const trades = count(taken.length, 'trade', 'trades')
  const added = review.config
  return {
    count: taken.length,
    config: (config) => {
      const fresh = added.accounts.filter((account) => !config.accounts.some((own) => own.id === account.id))
      // His own accounts he said the file's are ("This is my Eval 1"): the platform's name stored on each.
      let tied = false
      const accounts = config.accounts.map((own) => {
        const wanted = added.accounts.find((account) => account.id === own.id)?.platformIds ?? []
        const more = wanted.filter((id) => platformName(id) !== '' && accountIdOf(id, config) === null)
        if (more.length === 0) return own
        tied = true
        return { ...own, platformIds: [...(own.platformIds ?? []), ...more] }
      })
      const next: JournalConfig = {
        ...config,
        ...(fresh.length > 0 || tied ? { accounts: [...accounts, ...fresh] } : {}),
        ...(added.groups !== config.groups ? { groups: added.groups } : {}),
        ...(added.importing && added.importing.copyTo !== (config.importing?.copyTo ?? null) ? { importing: { ...(config.importing ?? added.importing), copyTo: added.importing.copyTo } } : {})
      }
      const kept = withDismissed(next, dismiss)
      // Nothing to add: the same object, so nothing is written.
      return fresh.length === 0 && !tied && added.groups === config.groups && kept.importing === config.importing ? config : kept
    },
    create,
    update,
    back,
    lifted,
    label: `Import ${trades} for ${when}`,
    toast: `${trades} imported for ${when}`,
    day,
    book
  }
}

/** The journal's doors the import goes through (trades/actions.ts and the app's toast), so this file can be tested without a window. */
export interface Doors {
  saveConfig: (recipe: (config: JournalConfig) => JournalConfig) => Promise<boolean>
  applyBatch: (
    batch: {
      create?: readonly EntryData[]
      update?: ReadonlyArray<{ id: string; recipe: (data: EntryData) => EntryData }>
      back?: ReadonlyArray<{ id: string; recipe: (data: EntryData) => EntryData }>
      days?: ReadonlyArray<{ day: DayKey; book?: Book; recipe: (data: EntryData) => EntryData }>
      trash?: readonly string[]
      rebook?: boolean
    },
    undoLabel: string
  ) => Promise<{ ok: boolean; made: string[] }>
  undoBatchStep: (label: string) => Promise<boolean>
  toast: (message: string, options: { action: { label: string; run: () => void } }) => unknown
  openDay: (day: DayKey, book: Book) => void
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
  const whole = (items: ImportSteps['update']): Array<{ id: string; recipe: () => EntryData }> => items.map((item) => ({ id: item.id, recipe: () => item.data }))
  const gone = steps.lifted
  const result = await doors.applyBatch(
    {
      create: steps.create,
      update: whole(steps.update),
      ...(steps.back.length > 0 ? { back: whole(steps.back) } : {}),
      // His count goes, its words onto the page of its own calendar.
      ...(gone.length > 0 ? { trash: gone.map((item) => item.entryId), days: gone.map((item) => ({ day: item.day, book: item.book, recipe: (data: EntryData) => ({ ...data, rawText: wordsKept(data.rawText, item.words) }) })) } : {}),
      // Each trade says itself which calendars it is in (`rebook`), whichever is showing.
      rebook: true
    },
    steps.label
  )
  if (!result.ok) return 'partly'
  doors.toast(steps.toast, { action: { label: 'Undo', run: () => void doors.undoBatchStep(steps.label) } })
  if (steps.day !== null) doors.openDay(steps.day, steps.book)
  return 'done'
}
