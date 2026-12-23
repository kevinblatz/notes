/** The bridge between Q and the existing journal. The quick-box draft belongs to its own user
 * interaction, so Q writes one undoable journal step without consuming or replacing that draft.
 *
 * A trade Q keeps from his words is said only (types.ts `SaidMark`, math.ts `isSaidOnly`): it is
 * visible, editable and linkable in Trades, and in no figure until his Tradesyncer import confirms
 * a fill. The import then fills that same entry, so the trade is counted once. A setup he passes on
 * is the "Didn't take it" entry the day box makes of one, in no figure and matched by no import. */
import type { Speller } from '@shared/spelling'
import { BOOK_NAME, bookOf, otherBook, shownIn, standsIn } from '@shared/trades/book'
import { isSaidOnly } from '@shared/trades/math'
import { isLive } from '@shared/trades/query'
import { withoutQuotedNotes } from '@shared/trades/quotedNotes'
import { newEntryData, setByHand } from '@shared/trades/reader/apply'
import { MAX_PARAGRAPH, MAX_SHOTS, sanitizeEntryData } from '@shared/trades/sanitize'
import type { Book, Entry, EntryData, SaidMark, Shot } from '@shared/trades/types'
import { api } from '../../lib/api'
import { importImageFile } from '../../lib/images'
import { getSpeller, loadSpelling } from '../../lib/spelling'
import { switchTab } from '../../state/actions'
import { appNow } from '../../state/store'
import { applyBatch, ensureJournalLoaded, openImport, roleOnArrival, undoJournal, updateEntry } from '../../trades/actions'
import { importOffers } from '../../trades/import/downloads'
import { offersOf } from '../../trades/import/offers'
import { onFileFor, linkedData } from '../../trades/said/model'
import { entrySeen, showingBook } from '../../trades/select'
import { entryById, getTrades, type JournalUndo } from '../../trades/store'
import { calendarSaid } from '../namedCalendar'
import { passedSetup, type PassContext } from './pass'
import { putsRight, type Right } from './right'
import { noTradeIn, toTrades, type ToTrades } from './tells'
import { alreadySaid, changedReceipt, matchingEntries, onFileReceipt, prepareThought, receipt, severalReceipt } from './thought'

export interface CaptureReply {
  message: string
  /** Present only when the words are already in the saved journal. */
  entryId?: string
  /** More than one trade came of his words, or went onto. */
  several?: boolean
  /** There is no trade in his words, so there is nothing to give back to him either. */
  none?: boolean
}
const unavailable = { message: 'I couldn’t open the journal. Try again from Trades.' }

/**
 * The reply with "In your Funded calendar." under it, for a Funded trade or one not in the calendar
 * showing (Eval | Funded, DAY.md 5.1), so he knows where to find it. The plain case (an Eval trade
 * with Eval showing) says nothing, so every reply of before stays word for word. A question Q still
 * asks (the market, the side: thought.ts `missingDetail`) stays the last line: it is what he answers
 * next, and the chat keeps the trade open for his answer only while the reply ends with it (coach.ts).
 */
function withCalendar(message: string, entryId: string): string {
  const entry = entryById(entryId)
  if (!entry) return message
  const book = shownIn(entry.data, showingBook())
  if (book === 'eval' && showingBook() === 'eval') return message
  const lines = message.split('\n')
  const asked = lines.length > 1 && lines.at(-1)!.endsWith('?') ? lines.splice(-1) : []
  return [...lines, `In your ${BOOK_NAME[book]} calendar.`, ...asked].join('\n')
}
const failed = { message: 'I couldn’t save that in Trades. Please try again.' }

/** Accept pasted image bytes only. A supplied URL can never initiate a network request. */
function imageFile(url: string): File {
  const header = /^data:image\/(png|jpeg|webp);base64,/i.exec(url)
  if (!header || url.length > 56_000_000) throw new Error('Unsupported image')
  const type = header[1]!.toLowerCase()
  const bytes = Uint8Array.from(atob(url.slice(header[0].length)), (c) => c.charCodeAt(0))
  return new File([bytes], 'Q-chart.' + type, { type: 'image/' + type })
}

async function pictures(images: string[]): Promise<Shot[]> {
  if (!images.length) return []
  // A retry, including one after restarting, can reuse the original attachment. Match on the
  // image bytes, never on a pasted file name or the dimensions of the chart.
  const held = new Map<string, Shot>()
  for (const entry of Object.values(getTrades().entries)) {
    for (const shot of entry.data.shots) if (shot.id.startsWith('q-')) held.set(shot.id, shot)
  }
  const shots: Shot[] = []
  for (const url of new Set(images)) {
    const file = imageFile(url)
    const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer())
    const id = 'q-' + Array.from(new Uint8Array(digest, 0, 16), (b) => b.toString(16).padStart(2, '0')).join('')
    if (shots.some((shot) => shot.id === id)) continue
    const prior = held.get(id)
    if (prior) {
      shots.push({ id, attachmentId: prior.attachmentId, width: prior.width, height: prior.height, role: 'entry', caption: '' })
    } else {
      const { attachment, width, height } = await importImageFile(file)
      shots.push({ id, attachmentId: attachment.id, width, height, role: 'entry', caption: '' })
    }
  }
  return shots
}

// Volatile on purpose. Never reconstruct ownership from a saved message, label or id.
// Both journal actions push their step synchronously before waiting for persistence.
let latest: { entry: Entry; stack: JournalUndo[]; step: JournalUndo; revision: number } | undefined
let queued = 0
function rememberCapture(id: string, stack: JournalUndo[], step: JournalUndo, revision: number) {
  const state = getTrades()
  const entry = state.entries[id]
  if (state.loaded && entry && state.undo === stack && entry.revision === revision && !state.saving[id] && !state.failed[id])
    latest = { entry, stack, step, revision }
}

export function canUndoCapture(entryId: string): boolean {
  if (!latest || queued || latest.entry.id !== entryId) return false
  const state = getTrades()
  // Edits without their own undo step still replace the entry, even before disk I/O.
  return (
    state.loaded &&
    state.undo === latest.stack &&
    state.undo.at(-1) === latest.step &&
    latest.entry.revision === latest.revision &&
    state.entries[entryId] === latest.entry &&
    !state.saving[entryId] &&
    !state.failed[entryId]
  )
}

export async function undoCapture(entryId: string): Promise<boolean> {
  if (!latest || !canUndoCapture(entryId)) return false
  const { step, revision } = latest
  latest = undefined
  // No await between checking identity and undoJournal popping the top step. Queue
  // subsequent Q submissions behind this undo so they see its stored result.
  const result = undoJournal({ quiet: true })
    .then(() => {
      const state = getTrades()
      if (!state.loaded || state.failed[entryId] || state.saving[entryId]) return false
      const after = state.entries[entryId]
      // One it made is gone; one it added his words to is as it was.
      if (step.kind === 'batch') return step.made.includes(entryId) ? !after : !!after && after.revision > revision
      return (
        step.kind === 'data' &&
        after?.revision === revision + 1 &&
        JSON.stringify(after.data) === JSON.stringify(sanitizeEntryData(step.before, step.before.loggedAt))
      )
    })
    .catch(() => false)
  pending = result.then(() => undefined)
  return result
}

/** One new entry from his words, in one step Undo takes back. Null when it could not be kept. */
async function create(data: EntryData, book: Book, undoLabel: string): Promise<string | null> {
  const write = applyBatch({ create: [data], book }, undoLabel)
  const stack = getTrades().undo
  const step = stack.at(-1)
  const saved = await write
  const entryId = saved.made[0]
  if (!saved.ok || !entryId) return null
  if (step?.kind === 'batch' && step.made.length === 1 && step.made[0] === entryId && !step.changed.length && !step.trashed?.length && !step.clock) rememberCapture(entryId, stack, step, 1)
  return entryId
}

async function save(id: string | undefined, text: string, images: string[], now: number, via: SaidMark['via']): Promise<CaptureReply> {
  latest = undefined
  if (!text.trim() && images.length === 0) return { message: 'What should I add to the journal?' }
  if (text.length > MAX_PARAGRAPH || images.length > MAX_SHOTS)
    return { message: 'That exceeds the journal limit. Shorten the note or send fewer pictures.' }
  if (!(await ensureJournalLoaded())) return unavailable
  const speller = await loadSpelling({ urgent: true }).catch(() => null)
  // Check times and identity before writing an attachment, including on the first log.
  // Validate again against the live entry after the asynchronous image import below.
  if (images.length && text.trim()) {
    const { config, entries } = getTrades()
    const prior = id === undefined ? undefined : entries[id]?.data
    if (
      id === undefined ||
      (prior && !alreadySaid(prior, text) && prior.rawText.length + text.length + Number(!!prior.rawText) <= MAX_PARAGRAPH)
    ) {
      const { warning } = prepareThought(text, now, config, speller, prior)
      if (warning) return { message: warning }
    }
  }
  let shots: Shot[]
  try {
    shots = await pictures(images)
  } catch {
    return { message: 'I couldn’t save the chart. Try a PNG or JPEG, or resend just the text.' }
  }

  // Read the journal after the last await. Any imports or manual edits meanwhile are included.
  const state = getTrades()
  if (!state.loaded) return unavailable
  const { config, entries } = state
  if (id === undefined) {
    if (!shots.length && noTradeIn(withoutQuotedNotes(text), speller, config, now)) return { none: true, message: 'There’s no trade in that, so I kept nothing.' }
    const prepared = prepareThought(text, now, config, speller)
    if (prepared.warning) return { message: prepared.warning }
    // A setup he says he did not take is read as the day box reads one: its side, level and time are in no trade.
    const data = prepared.data.missed ? passedSetup(prepared.data, text, { at: now }, config, Object.values(entries), speller) : prepared.data
    // His words are not a fill: the entry is said only until an import confirms it.
    const note = { ...data, shots, said: { at: now, via } }
    // Eval | Funded: the calendar his own words name is where the trade is, and where it goes when it is
    // new (his notes quoted in them name none). None named: the calendar showing first, and the other
    // one only when nothing there fits, so one real trade is still found wherever it is.
    const named = calendarSaid(withoutQuotedNotes(text))
    const book = named ?? showingBook()
    const zone = config.profile.timeZone
    const within = (where: Book) => {
      const those = Object.values(entries).filter((entry) => standsIn(entry.data, where))
      const matches = matchingEntries(note, those)
      return { matches, file: matches.length || note.missed ? null : onFileFor(note, those, zone) }
    }
    const here = within(book)
    const found = named !== null || here.matches.length > 0 || (here.file?.near.length ?? 0) > 0 ? here : within(otherBook(book))
    const { matches } = found
    if (matches.length > 1) return { message: 'More than one trade fits. Open the right trade in Trades to add these words.' }
    // Told once that day's file is in: no import will confirm a new entry (the file's trades are
    // already on file), so his words go on the one trade of the file that fits, by the import's
    // own rule; a market he named is needed for that. Otherwise it is said only, and says why.
    const file = found.file ?? here.file
    const market = note.instrument !== null && note.origins.instrument?.from !== 'default'
    if (file && file.near.length === 1 && market) return addToTradeOnFile(file.near[0]!, note, text, now, speller)
    if (!matches.length) {
      const entryId = await create(note, book, 'Log a trade with Q')
      return entryId ? { entryId, message: withCalendar(receipt(note, config, false, file), entryId) } : failed
    }
    id = matches[0]!.id
  }
  const entry = entries[id]
  // As the calendar showing sees it: with accounts in both, `updateEntry` leaves the other calendar's as they are.
  const prior = entrySeen(id, state)?.data
  if (!entry || !prior || !isLive(entry) || prior.kind !== 'trade')
    return { message: 'I couldn’t find that trade. Check the original entry in Trades.' }
  shots = shots.filter((shot) => !prior.shots.some((held) => held.id === shot.id))
  const words = alreadySaid(prior, text) ? '' : text
  if (!words.trim() && shots.length === 0)
    return { entryId: id, message: 'Already saved on this trade. Include an entry time to distinguish another trade.' }
  if (
    prior.rawText.length + words.length + Number(!!prior.rawText && !!words) > MAX_PARAGRAPH ||
    prior.shots.length + shots.length > MAX_SHOTS
  ) {
    return { message: 'There’s too much for one trade. Try a shorter note or fewer pictures.' }
  }
  const { data: next, warning } = prepareThought(words, now, config, speller, prior)
  if (warning) return { message: warning }
  const role = roleOnArrival(prior)
  next.shots = [...prior.shots, ...shots.map((shot) => ({ ...shot, role }))]
  const write = updateEntry(id, () => next, { undoLabel: 'Add to a trade with Q' })
  const stack = getTrades().undo
  const step = stack.at(-1)
  const ok = await write
  if (ok && step?.kind === 'data' && step.id === id && step.before === entry.data && !state.saving[id])
    rememberCapture(id, stack, step, entry.revision + 1)
  // A said-only trade whose day's file is in, in its own calendar: say why it still waits (no import will confirm it by itself).
  const own = Object.values(entries).filter((other) => standsIn(other.data, bookOf(next)))
  const file = isSaidOnly(next) ? onFileFor(next, own, config.profile.timeZone) : null
  return ok ? { entryId: id, message: withCalendar(receipt(next, config, true, file), id) } : failed
}

/**
 * His words, told once the day's file is in, go onto the one trade of the file they fit
 * (trades/said/model.ts `onFileFor`, `linkedData`): his words, pictures and tags, never a number
 * of the file's, in one step Undo takes back. The import does the same for words saved before it.
 */
async function addToTradeOnFile(target: Entry, note: EntryData, text: string, now: number, speller: Speller | null): Promise<CaptureReply> {
  const { config } = getTrades()
  const prior = (entrySeen(target.id) ?? target).data
  const role = roleOnArrival(prior)
  const told = { ...note, shots: note.shots.map((shot) => ({ ...shot, role })) }
  if (alreadySaid(prior, text) && told.shots.every((shot) => prior.shots.some((held) => held.id === shot.id)))
    return { entryId: target.id, message: 'Already saved on this trade. Include an entry time to distinguish another trade.' }
  const joined = linkedData(told, prior, now, config, speller)
  if ('warning' in joined) return { message: joined.warning }
  const write = updateEntry(target.id, () => joined.data, { undoLabel: 'Add to a trade with Q' })
  const stack = getTrades().undo
  const step = stack.at(-1)
  const ok = await write
  if (ok && step?.kind === 'data' && step.id === target.id && step.before === target.data && !getTrades().saving[target.id])
    rememberCapture(target.id, stack, step, target.revision + 1)
  return ok ? { entryId: target.id, message: withCalendar(onFileReceipt(joined.data, config), target.id) } : failed
}

// A repeated shortcut while the first write is waiting must see its result, not an empty journal.
let pending = Promise.resolve()
function enqueue(work: (now: number) => Promise<CaptureReply>): Promise<CaptureReply> {
  const now = appNow()
  queued++
  const task = pending
    .then(() => work(now))
    .catch(() => failed)
    .finally(() => {
      queued--
    })
  pending = task.then(() => undefined)
  return task
}

/** "Log a trade": kept in Trades as said only (or as a missed setup when his words say he did not take it). */
export function captureTrade(text: string, images: string[] = [], via: SaidMark['via'] = 'typed'): Promise<CaptureReply> {
  return enqueue((now) => save(undefined, text, images, now, via))
}

export function followupTrade(entryId: string, text: string, images: string[] = []): Promise<CaptureReply> {
  return enqueue((now) => save(entryId, text, images, now, 'typed'))
}

/**
 * A setup he passes on at the chart, once: the same words within ten seconds are the entry already
 * there. In the calendar his words name, else in the one showing. `frames`: the charts he had before
 * him then, when the recorder was on.
 */
export function capturePass(words: string, told: PassContext, frames: string[] = []): Promise<CaptureReply> {
  return enqueue(async () => {
    latest = undefined
    if (!(await ensureJournalLoaded())) return unavailable
    const speller = await loadSpelling({ urgent: true }).catch(() => null)
    // His words are kept also when a frame cannot be.
    const shots = await pictures(frames).catch(() => [])
    const { config, entries } = getTrades()
    const all = Object.values(entries)
    const data = { ...passedSetup(newEntryData(told.at, config), words, told, config, all, speller), shots }
    const [again] = matchingEntries(data, all)
    const entryId = again?.id ?? (await create(data, calendarSaid(words) ?? showingBook(), 'Log a setup with Q'))
    return entryId ? { entryId, message: withCalendar(receipt(data, config, false), entryId) } : failed
  })
}

/** What of a line he types goes to Trades (tells.ts), read against the journal as it is now; null when he asks. */
export function toldHere(words: string): ToTrades | null {
  const { entries, config } = getTrades()
  return toTrades(words, Object.values(entries), config, showingBook(), appNow(), getSpeller())
}
/** What he puts right of the trade he just told (right.ts); null when his words are anything else. */
export const rightHere = (words: string): Right | null => putsRight(words, getSpeller())

/**
 * What he tells Q without "log" in front (tells.ts), kept like the same words in the day's box: read by the day
 * box's reader against the trades that day has, and placed in one step that Undo takes back. More than one
 * trade in his words are as many entries.
 */
export function placeTold({ words, day, book }: ToTrades): Promise<CaptureReply> {
  return enqueue(async () => {
    latest = undefined
    if (words.length > MAX_PARAGRAPH) return { message: 'That exceeds the journal limit. Shorten the note.' }
    if (!(await ensureJournalLoaded())) return unavailable
    const { placeWriteUp } = await import('../../trades/day/writeUp')
    const placed = await placeWriteUp(day, words, book, false)
    const { undo: stack, entries, config } = getTrades()
    if (placed.kind === 'already') {
      const there = Object.values(entries).find(({ data, deletedAt }) => deletedAt === null && data.kind !== 'day' && data.day === day && alreadySaid(data, words))
      return { entryId: there?.id, message: 'Already saved on this trade. Include an entry time to distinguish another trade.' }
    }
    const step = stack.at(-1)
    if (placed.kind !== 'placed' || step?.kind !== 'batch') return failed
    const trades = (ids: string[]): Entry[] => ids.flatMap((id) => entries[id] ?? []).filter(({ data }) => data.kind !== 'day')
    const made = trades(step.made)
    const more = trades(step.changed.map(({ id }) => id))
    const lead = made[0] ?? more[0]
    if (!lead) return failed
    rememberCapture(lead.id, stack, step, lead.revision)
    const those = Object.values(entries).filter(({ data }) => standsIn(data, book))
    const file = isSaidOnly(lead.data) ? onFileFor(lead.data, those.filter(({ id }) => id !== lead.id), config.profile.timeZone) : null
    const several = made.length + more.length > 1
    const message = several ? severalReceipt(made, more, config) : lead.data.imported ? onFileReceipt(lead.data, config) : receipt(lead.data, config, made.length === 0, file)
    return { entryId: lead.id, several, message: withCalendar(message, lead.id) }
  })
}

/**
 * "Actually it was mnq", "I meant short": one value of the trade he just told, put right, with his words
 * under the ones it had. Only one that is said only: what his file brought is the file's.
 */
export function correctTrade(entryId: string, words: string, { kind, role, now: value }: Right): Promise<CaptureReply> {
  return enqueue(async () => {
    if (!(await ensureJournalLoaded())) return unavailable
    const state = getTrades()
    const entry = state.entries[entryId]
    const prior = entrySeen(entryId, state)?.data
    if (!entry || !prior || !isLive(entry)) return { message: 'I couldn’t find that trade. Check the original entry in Trades.' }
    if (prior.imported) return { message: 'That one is from your file, so it stays as the file has it.' }
    const prices = { entry: 'entryPrice', exit: 'exitPrice', stop: 'stopPrice', target: 'targetPrice' } as const
    // A price with nothing said of it is the only one the trade has.
    const priced = (['entry', 'exit'] as const).filter((one) => prior[prices[one]] !== null)
    const field = kind === 'side' ? 'direction' : kind === 'market' ? 'instrument' : kind === 'time' ? 'entryMin' : kind === 'size' ? 'contracts' : kind === 'outcome' ? 'outcome' : role ? prices[role] : priced.length === 1 ? prices[priced[0]!] : null
    if (!field) return { message: 'I can’t tell which price that is. Say “in was …” or “out was …”.' }
    const minute = (at: number): number => (prior.entryMin !== null && prior.entryMin >= 720 && at < 720 ? at + 720 : at < 6 * 60 ? at + 720 : at)
    const set = (data: EntryData): EntryData => setByHand({ ...structuredClone(data), rawText: `${data.rawText}\n${words}` }, field, (kind === 'time' ? minute(value as number) : value) as never, state.config)
    if (prior.rawText.length + words.length + 1 > MAX_PARAGRAPH) return { message: 'There’s too much for one trade. Try a shorter note.' }
    // Only now: a correction that changed nothing leaves "undo that" what it was.
    latest = undefined
    const write = updateEntry(entryId, set, { undoLabel: 'Correct a trade with Q' })
    const stack = getTrades().undo
    const step = stack.at(-1)
    if (!(await write)) return failed
    if (step?.kind === 'data' && step.id === entryId && step.before === entry.data) rememberCapture(entryId, stack, step, entry.revision + 1)
    return { entryId, message: withCalendar(changedReceipt(getTrades().entries[entryId]!.data, state.config), entryId) }
  })
}

/** User-initiated only. The normal review sheet handles partial exports, copy accounts, fees,
 * duplicates, and explicit confirmation. Don't replace a review already in progress. */
export async function reviewDownloads(): Promise<CaptureReply> {
  if (!(await ensureJournalLoaded())) return unavailable
  if (!(await switchTab('trades'))) return { message: 'Save your open note before switching to Trades.' }
  if (getTrades().importing) return { message: 'Your import review is already open.' }
  try {
    const files = await api.listImportFiles()
    const offers = offersOf(files, getTrades().config.importing?.dismissed ?? [])
    if (offers.length && !getTrades().importing) await importOffers(offers)
  } catch {
    // The file picker still works when Downloads isn't available.
  }
  const count = getTrades().importing?.files.length ?? 0
  if (count)
    return {
      message: `Opened ${count} ${count === 1 ? 'export' : 'exports'} for review. Check the accounts and any missing pages before importing.`
    }
  if (!getTrades().importing) openImport()
  return { message: 'Choose or drop your Tradesyncer Orders history CSV in Trades to review it.' }
}
