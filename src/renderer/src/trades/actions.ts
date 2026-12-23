/**
 * Everything the Trades tab can do. Views call these; they never talk to the main process
 * directly and never set the store themselves.
 *
 * CONTRACT for the views (stage B):
 *
 *   ensureJournalLoaded()            fetch the journal once; false when it could not be (retry by calling again).
 *   createEntry(data, { book })      a new entry, shown at once; returns it. `whenSaved(id)` tells when it is stored.
 *                                    It is in the calendar showing (Eval | Funded) unless `book` names one.
 *   updateEntry(id, recipe, opts)    THE way to change an entry (the draft included): `recipe` gets the current
 *                                    EntryData and returns the next (return the same object for "no change").
 *                                    Shown at once, written in order. When the write fails a toast says so, and
 *                                    with `opts.hold` (whatever he wrote, pasted or set himself) the change stays
 *                                    and is tried again; without it, it is taken back.
 *                                    `recipe` gets a trade as the calendar showing sees it (book.ts `seenIn`): with
 *                                    accounts in both calendars, those of the other are kept as they are.
 *                                    `opts.undoLabel` makes it one Ctrl+Z step ("Filled 10 from your words");
                                    with `opts.joinUndo` it joins the step on top when that has the same label.
 *   draftText() / setDraftText(t)    the box's unsent words. The draft entry is made on the first non-empty
 *                                    change, written as he types (450 ms pause, 1500 ms at most) and thrown
 *                                    away again when it holds nothing. It survives hiding, quitting and a crash.
 *   updateDraft(recipe)              change the draft (made if there is none): pictures, One trade | Several.
 *   submitDraft({ text, recipe })    Enter in the box: the draft becomes an entry (`draft: false`, logged now).
 *                                    `recipe` runs in the same step (the reader's fills). Null when there is
 *                                    nothing to save or the write failed: keep the words in the box then.
 *   trashEntry(id) / restoreEntry(id) / undoJournal()
 *   updateDay(day, recipe, opts)     THE way to change a trading day's own record (his words about the day, its
 *                                    pictures, its notes). The record is made on first use and saved like any
 *                                    entry; every door above (updateEntry by its id, applyBatch, undo, Trash,
 *                                    the saving and failed marks) works for it too. `opts.book`: whose page (the
 *                                    calendar showing unless named; each calendar has its own page of a date).
 *   addDayShots(day, metas, role)    pictures onto a day: 'morning' (before the open) or 'chart' (the day's chart).
 *   addDayPictures(day, files, role) the same from files (pasted, dropped, chosen).
 *   flipBook(to?) / toggleBook()     Eval | Funded: the calendar the whole tab shows (DAY.md 5.1). Remembered.
 *   moveEntry(id)                    a trade or run that stands in one calendar into the other, one undo step.
 *                                    `undoMove(id, label)` takes back the move alone: what he wrote on it since stays.
 *   moveAccountDays(id, to, label)   one account's part of every imported trade into `to` (Journal setup), one undo step.
 *   toggleStar(id) / setLabel(id, text)   a trade's star and its name, one undo step each.
 *   switchClock(zone)                the journal's clock becomes `zone`: windows moved, imported times read again,
 *                                    one Undo. dismissClockQuestion() answers "keep it" (select.ts clockQuestion).
 *   applyBatch({ create, update, days, book }, label)   several entries made and changed as ONE undo step (an
 *                                    import, a day's write-up placed on its trades and on the day's record).
 *                                    Resolves the new entries' ids. What it makes goes to `book` (the calendar
 *                                    showing when it starts, unless named); what it changes keeps its own. With
 *                                    `rebook` (an import) each says itself, account by account, where it stands.
 *   saveConfig(recipe)               change the JournalConfig (lists, accounts, rules, profile, saved views).
 *   setUi(patch) and the setters under "the lens and the arrangement": remembered, written after a pause.
 *   openEntry / openDay / openStudy / openCompare / openWalk / backPage / closePages / showInLog(filters)
 *   openSetup(section, list?) / closeSetup()   list: which word list the Lists section opens on
 *   addShots(files, target)          pictures onto an entry or the draft; role on arrival by spec 5.
 *   registerPictureSink(sink)        a view that takes pasted, dropped and snapshot pictures itself while it
 *                                    shows (the day's chart): the newest sink is asked first.
 *   attachSnapshot(meta)             the app's own chart snapshot, when the hotkey's box or an entry page is open.
 *   detachSnapshot(attachmentId)     that picture off again: it was not the chart (the toast's Undo).
 *   exportCsv(entries, { both })     the entries given (each as its calendar sees it), in that order, through the save dialog.
 *   caretToBox()                     Ctrl+N in Trades: today's page, which is where a day is written (DAY.md 2.5).
 *   focusBox()                       always false: the list holds no box any more, so the global hotkey opens its own.
 *   inlineBoxDone()                  gives the keyboard back to the chart when a box inside the window was
 *                                    reached by the global hotkey.
 */
import { BOOK_NAME, BOOKS, bookOf, calendarNames, calendarsOf, changedIn, daySlot, inBoth, inCalendarsOf, legBook, movedTo, otherBook, seenIn, shownIn, slotOfRecord, standsIn, withBook, withPartBooks } from '@shared/trades/book'
import { canon } from '@shared/sync/canon'
import { mergeConfig } from '@shared/sync/mergeLists'
import { entriesToCsv } from '@shared/trades/csv'
import { captionWith } from '@shared/pictureWords'
import { orderKeys } from '@shared/trades/import/once'
import { isLive } from '@shared/trades/query'
import { newEntryData } from '@shared/trades/reader/apply'
import { cleanLabel, isEmptyDay, isEmptyEntry, MAX_CAPTION, MAX_PARAGRAPH, MAX_SHOTS, sanitizeEntryData, tooLong } from '@shared/trades/sanitize'
import { computerZone, isDayKey, isTimeZone, reclocked, shiftWindows, tradingDayAt } from '@shared/trades/time'
import type { ChartFit } from '@shared/trades/chart/types'
import type { EntryRestoreResult } from '@shared/types'
import type {
  Arrangement,
  Book,
  DayKey,
  Entry,
  EntryData,
  Filter,
  JournalConfig,
  JournalUi,
  Lens,
  Period,
  Scope,
  Shot,
  ShotRole,
  StatsPage,
  TradesViewKey
} from '@shared/trades/types'
import { api } from '../lib/api'
import { newId } from '../lib/ids'
import { motionReduced } from '../lib/flip'
import { pictureForTrade } from '../lib/images'
import { finishOpenFields } from '../lib/leaving'
import { announce, flushAll, registerFlusher, reportUnsavedFrom, toast } from '../state/actions'
import { endInlineTyping } from '../state/hotkeys'
import { cleanMessage, DEBOUNCE_MS, MAX_WAIT_MS, RETRY_DELAYS } from '../state/saver'
import { appNow, getState, setState } from '../state/store'
import { dataTogether } from '../state/together'
import { arrivalRole } from './entry/model'
import { zoneName } from './format'
import { allEntries, dayTradesOf, lastEntryWithLegs, showingBook } from './select'
import { accountTradesIn } from './setup/model'
import { clearTrades, entryById, getTrades, joinDayData, MAX_JOURNAL_UNDO, mergeDayData, setTrades, splitDayRecords, topPage, useTrades, type ImportFile, type JournalUndo, type SetupList, type SetupSection, type TradesPage, type TradesState, type WayBack } from './store'

/** Counts resets: an answer that arrives for the journal as it was before an import is dropped. */
let epoch = 0

function errorToast(prefix: string, error: unknown): void {
  const message = `${prefix} ${cleanMessage(error)}`
  // A batch whose writes fail together says so once, not once per entry.
  if (getState().toasts.some((shown) => shown.message === message)) return
  toast(message, { kind: 'error', duration: 9000 })
}

// ---------------------------------------------------------------- loading

let loading: Promise<boolean> | null = null
let flusherOff: (() => void) | null = null

/** Fetch the journal on first use. Resolves false when it could not be fetched (the tab says so and offers to try again). */
export function ensureJournalLoaded(): Promise<boolean> {
  if (getTrades().loaded) return Promise.resolve(true)
  if (!loading) {
    const mine: Promise<boolean> = load().finally(() => {
      if (loading === mine) loading = null
    })
    loading = mine
  }
  return loading
}

async function load(): Promise<boolean> {
  const started = epoch
  // From here on, not from when the journal has arrived: what he types in the box meanwhile must go out with the rest when the app ends.
  flusherOff ??= registerFlusher(flushJournal)
  try {
    // This computer's clock goes along: a new journal starts on it (DAY.md 3).
    const snapshot = await api.loadJournal(computerZone() ?? undefined)
    if (started !== epoch) return false
    const entries: Record<string, Entry> = {}
    const dayRecords: Entry[] = []
    let draft: Entry | null = null
    for (const entry of snapshot.entries) {
      // A day's own record is kept apart, as the draft is: it is never a trade.
      if (entry.data.kind === 'day') dayRecords.push(entry)
      else if (!entry.data.draft) entries[entry.id] = entry
      // There is one box, so one draft: the newest. (An older one stays stored and out of every view.)
      else if (!draft || entry.updatedAt > draft.updatedAt) draft = entry
    }
    setTrades({ loaded: true, loadError: null, entries, draft, ...splitDayRecords(dayRecords), config: snapshot.config })
    configStored = snapshot.config
    // Typed before the journal was here: it goes on after the words he left in the box last time.
    if (pendingText !== null && draft) pendingText = afterKept((draft as Entry).data.rawText, pendingText)
    return true
  } catch (error) {
    if (started === epoch) setTrades({ loadError: cleanMessage(error) })
    return false
  }
}

/** An import replaced or extended the journal: forget what the window held and fetch it again if it was in use. */
export async function resetJournal(): Promise<void> {
  const inUse = getTrades().loaded || loading !== null
  // Words typed while the import was at work go into the journal that is there now. An entry that is
  // gone from it is written as a new one at the second try (`drain`).
  if (getTrades().loaded && !(await flushJournal())) await flushJournal()
  epoch++
  loading = null
  for (const lane of lanes.values()) if (lane.retry !== null) window.clearTimeout(lane.retry)
  lanes.clear()
  pendingText = null
  if (draftTimer !== null) window.clearTimeout(draftTimer)
  if (uiTimer !== null) window.clearTimeout(uiTimer)
  draftTimer = uiTimer = draftDirtySince = null
  configDirty = false
  clearTrades()
  syncUnsaved()
  if (inUse) await ensureJournalLoaded()
}

/** He is writing on it, or its write is on its way: the window's stands, and that write puts both together. */
const inHand = (id: string): boolean => {
  const lane = lanes.get(id)
  return !!lane && (lane.dirty || lane.running !== null || lane.held !== null)
}

/** What the window's side of the syncing asks (state/sync.ts). */
export const notStored = (): string[] => [...lanes.keys()].filter(inHand)
export const isImporting = (): boolean => getTrades().importing !== null
export const setupOpen = (): boolean => getTrades().setup !== null
export const isDayPage = (): boolean => topPage(getTrades())?.kind === 'day'
/** The trades or the day of the page that shows. */
export function onPage(): string[] {
  const state = getTrades()
  const page = topPage(state)
  if (!page) return []
  if (page.kind === 'entry') return [page.entryId]
  if (page.kind === 'compare') return [page.pinnedId, ...page.otherIds]
  if (page.kind !== 'day') return page.ids.slice(page.index, page.index + 1)
  return BOOKS.flatMap((book) => state.days[daySlot(book, page.day)]?.id ?? [])
}

/**
 * Trades, day pages or the setup came in from his other computer: they are read again, and the page
 * he is on, the calendar, the list's place and what he is writing stay as they are.
 */
export async function takeInJournal(): Promise<void> {
  if (loading) await loading
  if (!getTrades().loaded) return
  // What a box holds goes to its trade first, on the revision it was written on.
  await flushAll()
  const started = epoch
  const snapshot = await api.loadJournal(computerZone() ?? undefined)
  if (started !== epoch) return
  const now = getTrades()
  const changed = new Set<string>()
  const records: Entry[] = []
  const entries: Record<string, Entry> = {}
  const here = new Set<string>()
  const keep = (entry: Entry): void => {
    if (entry.data.kind === 'day') records.push(entry)
    else entries[entry.id] = entry
  }
  for (const entry of snapshot.entries) {
    if (entry.data.draft) continue
    here.add(entry.id)
    const held = entryById(entry.id, now)
    if (held && (inHand(entry.id) || held.revision === entry.revision)) keep(held)
    else {
      lanes.delete(entry.id)
      changed.add(entry.id)
      keep(entry)
    }
  }
  const gone = new Set<string>()
  for (const entry of [...Object.values(now.entries), ...Object.values(now.days), ...Object.values(now.dayExtras).flat()]) {
    if (here.has(entry.id)) continue
    // One he has just made is not stored yet.
    if (inHand(entry.id)) keep(entry)
    else {
      gone.add(entry.id)
      lanes.delete(entry.id)
    }
  }
  const differs = changed.size > 0 || gone.size > 0
  // A trade the same file brought on both computers is one now, maybe under the other's id: Undo of the import here means that one.
  const under = new Map<string, string>()
  const imported = [...gone].flatMap((id) => orderKeys(entryById(id, now)!.data).map((key) => [key, id] as const))
  if (imported.length > 0) {
    const holder = new Map(Object.values(entries).flatMap((entry) => orderKeys(entry.data).map((key) => [key, entry.id] as const)))
    for (const [key, id] of imported) if (holder.has(key)) under.set(id, holder.get(key)!)
  }
  const nowUnder = (step: JournalUndo): JournalUndo => (step.kind === 'batch' && step.made.some((id) => under.has(id)) ? { ...step, made: [...new Set(step.made.map((id) => under.get(id) ?? id))] } : step)
  setTrades({
    ...(differs ? { entries, ...splitDayRecords(records) } : {}),
    // An Undo that puts back all of an earlier trade would take the other computer's words out with it.
    ...(differs ? { undo: now.undo.filter((step) => !((step.kind === 'data' || step.kind === 'trash') && changed.has(step.id)) && !(step.kind === 'data' && gone.has(step.id))).map(nowUnder) } : {})
  })
  takeInConfig(snapshot.config)
  if (gone.size > 0) dropPages((page) => (page.kind === 'entry' && gone.has(page.entryId)) || (page.kind === 'compare' && gone.has(page.pinnedId)))
  for (const id of changed) closeIfElsewhere(id)
}

/** The setup as it is stored now. What the tab remembers (its view, its calendar) is this computer's own. */
function takeInConfig(stored: JournalConfig): void {
  const { config } = getTrades()
  const mine = configDirty || configRunning !== null
  const next = { ...(mine && configStored ? mergeConfig({ base: configStored, here: config, hereAt: 1, theirs: stored, theirsAt: 0 }).value : stored), ui: config.ui }
  configStored = stored
  if (canon(next) === canon(config)) return
  setTrades({ config: next })
  if (mine) void writeConfig()
}

// ---------------------------------------------------------------- the store's slots

/**
 * A day's own record into its slot (its day in its calendar, book.ts `daySlot`). A second record
 * for the day in the same calendar waits as an extra; the older of two is the day's.
 */
function putDayRecord(s: TradesState, entry: Entry): Partial<TradesState> {
  const slot = slotOfRecord(entry.data)
  const held = s.days[slot]
  if (!held || held.id === entry.id) return { days: { ...s.days, [slot]: entry } }
  const { days, dayExtras } = splitDayRecords([held, ...(s.dayExtras[slot] ?? []).filter((extra) => extra.id !== entry.id), entry])
  return { days: { ...s.days, ...days }, dayExtras: { ...s.dayExtras, ...dayExtras } }
}

/** Take a day's record out. An extra of that day, when there is one, becomes the day's. */
function removeDayRecord(s: TradesState, id: string): Partial<TradesState> | null {
  for (const [day, extras] of Object.entries(s.dayExtras)) {
    if (!extras.some((extra) => extra.id === id)) continue
    const { [day]: _list, ...rest } = s.dayExtras
    const left = extras.filter((extra) => extra.id !== id)
    return { dayExtras: left.length > 0 ? { ...rest, [day]: left } : rest }
  }
  const record = Object.values(s.days).find((held) => held.id === id)
  if (!record) return null
  const slot = slotOfRecord(record.data)
  const { [slot]: _gone, ...days } = s.days
  const { [slot]: extras = [], ...otherExtras } = s.dayExtras
  if (extras.length === 0) return { days }
  return { days: { ...days, [slot]: extras[0]! }, dayExtras: extras.length > 1 ? { ...otherExtras, [slot]: extras.slice(1) } : otherExtras }
}

/** Put an entry where it belongs: the draft in its own slot, a day's record under its day, everything else by id. */
function putEntry(entry: Entry): void {
  setTrades((s) => {
    if (entry.data.kind === 'day') return putDayRecord(s, entry)
    if (entry.data.draft) {
      if (s.draft && s.draft.id !== entry.id) return s
      if (!(entry.id in s.entries)) return { draft: entry }
      const { [entry.id]: _moved, ...rest } = s.entries
      return { draft: entry, entries: rest }
    }
    return { entries: { ...s.entries, [entry.id]: entry }, draft: s.draft?.id === entry.id ? null : s.draft }
  })
}

function removeEntry(id: string): void {
  setTrades((s) => {
    if (s.draft?.id === id) return { draft: null }
    if (!(id in s.entries)) return removeDayRecord(s, id) ?? s
    const { [id]: _gone, ...rest } = s.entries
    return { entries: rest }
  })
}

function flag(key: 'saving' | 'failed', id: string, on: boolean): void {
  setTrades((s) => {
    if (on === id in s[key]) return s
    if (on) return { [key]: { ...s[key], [id]: true } } as Pick<typeof s, typeof key>
    const { [id]: _off, ...rest } = s[key]
    return { [key]: rest } as Pick<typeof s, typeof key>
  })
}

/** The main process goes by the last report when Windows shuts down: true while anything here is unwritten. */
function syncUnsaved(): void {
  reportUnsavedFrom('journal', pendingText !== null || uiTimer !== null || configRunning !== null || [...lanes.values()].some((lane) => lane.running !== null || lane.dirty))
}

// ---------------------------------------------------------------- saving entries
//
// Each entry has a lane: its writes go out one at a time, always with the newest data the window
// holds, on the revision the last answer gave. An edit made while a write is in flight is sent
// when that write comes back. A write refused as out of date is sent once more on the stored
// revision (the window holds the newest data). If it still fails, a toast says so, and:
//
//   what he wrote, pasted or set by hand (`hold`) stays in the window as he left it. The entry says
//   "Not saved", and the write is tried again after the pauses an open note has, and whenever
//   something asks for everything to be written (hiding, quitting, a backup).
//
//   a step the app made of several changes (a batch, Undo, a move) goes back to what was there
//   before it, so that the caller can say it was not done and he can do it again.

interface Lane {
  /** The entry as last known stored; null until its first write has come back. */
  stored: Entry | null
  dirty: boolean
  running: Promise<boolean> | null
  /** The newest data that must not go back, because he wrote it; null once it is stored. */
  held: EntryData | null
  failures: number
  retry: number | null
}

const newLane = (stored: Entry | null, dirty: boolean): Lane => ({ stored, dirty, running: null, held: null, failures: 0, retry: null })

const lanes = new Map<string, Lane>()

function laneOf(entry: Entry): Lane {
  let lane = lanes.get(entry.id)
  if (!lane) {
    // No lane yet: what the store holds is what is stored.
    lane = newLane(entry, false)
    lanes.set(entry.id, lane)
  }
  return lane
}

function run(id: string, lane: Lane): Promise<boolean> {
  if (lane.retry !== null) window.clearTimeout(lane.retry)
  lane.retry = null
  if (!lane.running) {
    flag('saving', id, true)
    const mine: Promise<boolean> = drain(id, lane).catch(() => false).then(async (ok) => {
      lane.running = null
      // An edit that slipped in after the last write was read goes out now. After a failed write
      // what he wrote waits for the next try.
      if (lane.dirty && lane.retry === null && lanes.get(id) === lane) return (await run(id, lane)) && ok
      flag('saving', id, false)
      syncUnsaved()
      return ok
    })
    lane.running = mine
    syncUnsaved()
  }
  return lane.running
}

async function drain(id: string, lane: Lane): Promise<boolean> {
  const started = epoch
  while (lane.dirty) {
    lane.dirty = false
    const entry = entryById(id)
    if (!entry) return true
    const sent = entry.data
    try {
      // A box that holds nothing leaves nothing behind: never stored, and removed again once emptied.
      if (!(sent.draft && isEmptyEntry(sent) && !lane.stored)) {
        const { entry: stored, joined } = await write(entry, lane)
        if (started !== epoch) return false
        lane.stored = stored
        lane.failures = 0
        let now = entryById(id)
        if (now && joined && now.data !== sent) {
          // He typed on while the words of his other computer went in: on top of them.
          const data = dataTogether(sent, now.data, stored.data).data
          if (lane.held === now.data) lane.held = data
          now = { ...now, data }
        }
        if (now?.data === sent || lane.held === sent) lane.held = null
        // Typed on meanwhile: his newer words stay, on the revision just stored.
        if (now) putEntry(now.data === sent ? stored : { ...now, revision: stored.revision, createdAt: stored.createdAt })
        if (stored.data.draft && isEmptyEntry(stored.data) && !lane.dirty) {
          const { discarded } = await api.discardEntry(id)
          if (started !== epoch) return false
          if (discarded) lane.stored = null
        }
      }
      if (!lane.stored && !lane.dirty) {
        removeEntry(id)
        lanes.delete(id)
        flag('failed', id, false)
        return true
      }
      flag('failed', id, false)
    } catch (error) {
      if (started !== epoch) return false
      const now = entryById(id)
      if (lane.held !== null && now) {
        const told = getTrades().failed[id] === true
        // Only what he wrote stays; a step the app put on top of it is taken back.
        if (now.data !== lane.held) putEntry({ ...now, data: lane.held })
        // Gone from the file altogether: his words are written as a new entry then.
        if (error instanceof GoneError) lane.stored = null
        lane.dirty = true
        lane.retry = window.setTimeout(() => {
          lane.retry = null
          if (started === epoch && lanes.get(id) === lane && lane.dirty) void run(id, lane)
        }, RETRY_DELAYS[Math.min(lane.failures, RETRY_DELAYS.length - 1)]!)
        lane.failures++
        flag('failed', id, true)
        if (!told) errorToast(`${sent.draft ? 'What you typed' : 'That'} could not be saved yet. It is still here, and the app keeps trying.`, error)
        return false
      }
      lane.dirty = false
      // Back to what is stored. Undo steps that lead to data never written go with it.
      if (lane.stored) putEntry(lane.stored)
      else {
        removeEntry(id)
        lanes.delete(id)
      }
      setTrades((s) => ({ undo: s.undo.filter((step) => !(step.kind === 'data' && step.id === id)) }))
      flag('failed', id, true)
      errorToast(sent.draft ? 'What you typed could not be saved yet.' : lane.stored ? 'That change could not be saved.' : 'The entry could not be saved.', error)
      return false
    }
  }
  return true
}

class GoneError extends Error {}

/** `joined`: words from his other computer were in it by then, and what is stored now has both. */
async function write(entry: Entry, lane: Lane): Promise<{ entry: Entry; joined: boolean }> {
  // Never cut: more than an entry can keep stays where he typed it, and he is told.
  if (tooLong(entry.data)) throw new Error(`It is longer than one entry can keep (${MAX_PARAGRAPH.toLocaleString('en-US')} characters).`)
  if (!lane.stored) return { ...(await api.createEntry({ id: entry.id, data: entry.data })), joined: false }
  let base = lane.stored
  let { data } = entry
  let result = await api.saveEntry({ id: entry.id, expectedRevision: base.revision, data })
  let joined = false
  for (let tries = 0; result.status === 'stale' && tries < 3; tries++) {
    const { current } = result
    if (canon(current.data) !== canon(base.data)) {
      const both = dataTogether(base.data, data, current.data)
      data = both.data
      joined = true
      // Where both changed one field his stands, and theirs is in Trash as it was.
      if (both.spare) await keepSpare(both.spare)
    }
    base = current
    result = await api.saveEntry({ id: entry.id, expectedRevision: current.revision, data })
  }
  if (result.status === 'ok') return { entry: result.entry, joined }
  if (result.status === 'missing') throw new GoneError('It is no longer in the journal.')
  throw new Error('It changed elsewhere.')
}

async function keepSpare(data: EntryData): Promise<void> {
  const { entry } = await api.createEntry({ id: newId(), data })
  setState({ trashCount: (await api.trashEntry(entry.id, true)).trashCount })
}

/** Resolves once everything known about this entry is written: true when it is, false when a write failed. What a failed write left waiting is tried again. */
export function whenSaved(id: string): Promise<boolean> {
  const lane = lanes.get(id)
  if (!lane) return Promise.resolve(true)
  return lane.running ?? (lane.dirty ? run(id, lane) : Promise.resolve(true))
}

/** What he wrote on this entry is not stored yet, and still in the window. */
export const isHeld = (id: string): boolean => lanes.get(id)?.held != null

/**
 * A new entry, in the views at once. It is written in the background; `whenSaved(entry.id)` tells
 * how that went. Every new trade, run and day page is in the calendar showing unless `book` names
 * one, whatever calendar the data carried (`rebook`: the data's own stands, account by account: a
 * trade an import brings); the box's draft is in none until it is sent.
 */
export function createEntry(data: EntryData, options: { book?: Book; rebook?: boolean; hold?: boolean } = {}): Entry {
  const stamped = data.draft || (options.rebook === true && data.kind !== 'day') ? data : movedTo(data, options.book ?? showingBook())
  // A day has one record in each calendar: a second one's words and pictures go onto the one that is there.
  const held = stamped.kind === 'day' ? getTrades().days[slotOfRecord(stamped)] : undefined
  if (held) {
    void updateEntry(held.id, (mine) => joinDayData(mine, stamped), { hold: options.hold })
    return entryById(held.id) ?? held
  }
  const now = appNow()
  const entry: Entry = { id: newId(), revision: 0, createdAt: now, updatedAt: now, deletedAt: null, data: stamped }
  const lane = newLane(null, true)
  if (options.hold) lane.held = stamped
  lanes.set(entry.id, lane)
  putEntry(entry)
  void run(entry.id, lane)
  return entry
}

/**
 * Change an entry (the draft included). `recipe` gets the entry's data as the window holds it and
 * returns the next; returning the same object means nothing changed. A trade with accounts in both
 * calendars is given as the calendar showing sees it, with that calendar's accounts, and those of
 * the other stay as they are whatever the recipe returns. With `undoLabel` the change is one step
 * of the journal's undo. The entry keeps its calendar whatever the recipe returns; only `rebook`
 * gives the recipe the whole trade and lets its calendars stand (`moveEntry`, an import, an undo
 * putting a whole earlier record back). `hold`: he wrote, pasted or set this himself, so a failed write leaves it
 * in the window and is tried again; without it a failed write takes the change back. Resolves true
 * once written, false when the write failed.
 */
export function updateEntry(id: string, recipe: (data: EntryData) => EntryData, options: { undoLabel?: string; joinUndo?: boolean; rebook?: boolean; hold?: boolean } = {}): Promise<boolean> {
  const found = entryById(id)
  if (!found) return Promise.resolve(false)
  // A day's record first takes in what other records of its day hold (a backup brought a second one).
  const entry = found.data.kind === 'day' ? absorbDayExtras(found) : found
  const next = made(entry.data, recipe, options.rebook === true ? null : showingBook())
  if (next === entry.data) return whenSaved(id)
  const lane = laneOf(entry)
  // `joinUndo`: a change written as he types (a caption) joins the step just before it when that is the same one.
  const top = getTrades().undo[getTrades().undo.length - 1]
  const joins = options.joinUndo === true && top?.kind === 'data' && top.id === id && top.label === options.undoLabel
  if (options.undoLabel && !joins) pushUndo({ kind: 'data', id, before: entry.data, label: options.undoLabel })
  putEntry({ ...entry, data: next, updatedAt: appNow() })
  lane.dirty = true
  if (options.hold) lane.held = next
  return run(id, lane)
}

/** What `recipe` makes of an entry: of what the calendar `showing` sees of it (book.ts `changedIn`), or of the whole of it (null). */
function made(data: EntryData, recipe: (data: EntryData) => EntryData, showing: Book | null): EntryData {
  if (showing === null) return sameKind(data, recipe(data), true)
  const book = shownIn(data, showing)
  const seen = seenIn(data, book)
  return changedIn(data, book, sameKind(seen, recipe(seen)))
}

/**
 * A day's record stays a day's record of that day, and a trade never becomes one: whatever a
 * recipe returns, the kind (and a day record's day) are the entry's own. So is its calendar
 * (book.ts): a day page never moves; a trade or run moves only with `rebook` (`moveEntry`, or an
 * undo putting a whole earlier record back). The box's draft has none until it is sent.
 */
function sameKind(before: EntryData, next: EntryData, rebook = false): EntryData {
  if (next === before) return next
  const fixed: EntryData =
    before.kind === 'day'
      ? next.kind === 'day' && next.day === before.day && !next.draft
        ? next
        : { ...next, kind: 'day', day: before.day, draft: false }
      : next.kind === 'day'
        ? { ...next, kind: before.kind }
        : next
  if (before.draft) return fixed
  return before.kind === 'day' || !rebook ? withBook(fixed, bookOf(before)) : fixed
}

/**
 * When a day has more than one record, the oldest is the day's; on its next change the others'
 * words and pictures are added to it (store.ts `mergeDayData`: nothing twice, nothing cut) and
 * the others go to Trash once the day's record is stored. Returns the record to change.
 */
function absorbDayExtras(record: Entry): Entry {
  const slot = slotOfRecord(record.data)
  const extras = getTrades().dayExtras[slot]
  if (!extras || extras.length === 0) return record
  let data = record.data
  const taken: Entry[] = []
  const left: Entry[] = []
  for (const extra of extras) {
    const merged = mergeDayData(data, extra.data)
    if (merged === null) left.push(extra)
    else {
      data = merged
      taken.push(extra)
    }
  }
  if (taken.length === 0) return record
  const lane = laneOf(record)
  setTrades((s) => {
    const { [slot]: _list, ...rest } = s.dayExtras
    return { dayExtras: left.length > 0 ? { ...rest, [slot]: left } : rest }
  })
  const next: Entry = data === record.data ? record : { ...record, data, updatedAt: appNow() }
  if (next !== record) {
    putEntry(next)
    lane.dirty = true
  }
  const started = epoch
  void (next === record ? whenSaved(record.id) : run(record.id, lane)).then(async (ok) => {
    // Not stored: the others stay where they are and are found again on the next start.
    if (!ok || started !== epoch) return
    for (const extra of taken) {
      try {
        setState({ trashCount: (await api.trashEntry(extra.id)).trashCount })
      } catch {
        // Still stored, and already on the day's record: adding it again changes nothing.
      }
    }
  })
  return next
}

// ---------------------------------------------------------------- a day's own record

/** A day's record with nothing on it yet, in a calendar: the shape of any entry, kind 'day', every trade field empty. */
export function newDayData(day: DayKey, book: Book = 'eval'): EntryData {
  const now = appNow()
  return withBook(sanitizeEntryData({ kind: 'day', day, loggedAt: now }, now), book)
}

/**
 * Change a trading day's own record: his words about the day (`rawText`), its pictures (`shots`,
 * roles 'morning' and 'chart') and its notes (`dayNotes`). `recipe` gets the record's data (an
 * empty one when the day has none yet) and returns the next; returning the same object means
 * nothing changed. The record is made the first time something is put on the day, and never for
 * nothing. With `undoLabel` the change is one step of the journal's undo (`joinUndo` as for
 * `updateEntry`). Each calendar has its own page of a date: `book` names whose (the calendar
 * showing unless given; the day page passes its own, so words typed on it land there even when
 * the switch has moved meanwhile). `hold` as for `updateEntry`. Resolves true once written, false
 * when the write failed.
 */
export function updateDay(day: DayKey, recipe: (data: EntryData) => EntryData, options: { undoLabel?: string; joinUndo?: boolean; book?: Book; hold?: boolean } = {}): Promise<boolean> {
  if (!getTrades().loaded || !isDayKey(day)) return Promise.resolve(false)
  const book = options.book ?? showingBook()
  const held = getTrades().days[daySlot(book, day)]
  if (held) return updateEntry(held.id, recipe, { undoLabel: options.undoLabel, joinUndo: options.joinUndo, hold: options.hold })
  const base = newDayData(day, book)
  const next = sameKind(base, recipe(base))
  if (next === base || isEmptyDay(next)) return Promise.resolve(true)
  const entry = createEntry(next, { book, hold: options.hold })
  // Taking it back leaves the day with an empty record, which shows nowhere.
  if (options.undoLabel) pushUndo({ kind: 'data', id: entry.id, before: base, label: options.undoLabel })
  return whenSaved(entry.id)
}

/** A trade's star (DAY.md 5.4): on now, or off. One undo step. False for a draft, a day's record, or an entry that is not here. */
export function toggleStar(id: string): Promise<boolean> {
  const entry = getTrades().entries[id]
  if (!entry) return Promise.resolve(false)
  const on = entry.data.starredAt == null
  announce(on ? 'Starred.' : 'Star removed.')
  return updateEntry(id, (data) => ({ ...data, starredAt: on ? appNow() : null }), { undoLabel: on ? 'Star' : 'Remove the star', hold: true })
}

/** A few words of his naming a trade: one line, at most 80 characters; '' takes the name away. One undo step (typing on joins it). `quiet`: he is still typing it. */
export function setLabel(id: string, text: string, quiet = false): Promise<boolean> {
  const entry = getTrades().entries[id]
  if (!entry) return Promise.resolve(false)
  const label = cleanLabel(text)
  if (label === (entry.data.label ?? '')) return whenSaved(id)
  if (!quiet) announce(label === '' ? 'Name removed.' : 'Name saved.')
  return updateEntry(id, (data) => ({ ...data, label }), { undoLabel: 'Name the trade', joinUndo: true, hold: true })
}

// ---------------------------------------------------------------- the draft (the box's unsent words)

/** Typed but not yet put into the draft entry; null when the store's draft is current. */
let pendingText: string | null = null
let draftTimer: number | null = null
let draftDirtySince: number | null = null

/** A fresh draft with the defaults of spec 3.3 (today, the active rules, last time's accounts and size). */
function newDraftData(): EntryData {
  const state = getTrades()
  return newEntryData(appNow(), state.config, lastEntryWithLegs(state))
}

/** What he typed, after the words that were waiting in the box; those are not said twice. */
function afterKept(kept: string, typed: string): string {
  if (kept.trim() === '' || typed.startsWith(kept)) return typed
  return typed.trim() === '' ? kept : `${kept.trimEnd()}\n${typed.trimStart()}`
}

/** The box's unsent words as the window holds them. */
export function draftText(): string {
  return pendingText ?? getTrades().draft?.data.rawText ?? ''
}

/**
 * The box's words changed. Nothing is read; they are only kept: written after a short pause in
 * typing, and at least every 1500 ms while he types on (as notes are).
 */
export function setDraftText(text: string): void {
  if (text === draftText()) return
  // With his first letter, not only once the journal is asked for (`load`): on a busy PC that is a moment later, and he may have quit by then.
  flusherOff ??= registerFlusher(flushJournal)
  pendingText = text
  const now = Date.now()
  draftDirtySince ??= now
  if (draftTimer !== null) window.clearTimeout(draftTimer)
  draftTimer = window.setTimeout(() => void writeDraftText(), Math.max(0, Math.min(DEBOUNCE_MS, draftDirtySince + MAX_WAIT_MS - now)))
  syncUnsaved()
}

/** Put the typed words into the draft entry now (making it when they are its first), and write it. */
async function writeDraftText(): Promise<boolean> {
  if (draftTimer !== null) window.clearTimeout(draftTimer)
  draftTimer = draftDirtySince = null
  if (pendingText === null) return getTrades().draft ? whenSaved(getTrades().draft!.id) : true
  // Typed before the journal arrived (the hotkey's box opens at once): the words wait for it.
  if (!getTrades().loaded && !(await ensureJournalLoaded())) return false
  const text = pendingText
  if (text === null) return true
  pendingText = null
  const draft = getTrades().draft
  let saved: Promise<boolean>
  if (draft) saved = updateEntry(draft.id, (data) => (data.rawText === text ? data : { ...data, rawText: text }), { hold: true })
  else if (text.trim() === '') saved = Promise.resolve(true)
  else saved = whenSaved(createEntry({ ...newDraftData(), rawText: text }, { hold: true }).id)
  // Not written: the draft holds them, and is written as soon as it can be.
  const ok = await saved
  syncUnsaved()
  return ok
}

/** With the journal here: change the draft, making it when there is none. A draft left with nothing in it is dropped. */
function changeDraft(recipe: (data: EntryData) => EntryData): Promise<boolean> {
  void writeDraftText()
  const draft = getTrades().draft
  if (draft) return updateEntry(draft.id, recipe, { hold: true })
  const data = recipe({ ...newDraftData(), rawText: pendingText ?? '' })
  if (isEmptyEntry(data)) return Promise.resolve(true)
  return whenSaved(createEntry({ ...data, draft: true }, { hold: true }).id)
}

/** Change the draft, making it when there is none (pictures, One trade | Several). A draft left with no words and no pictures is dropped. */
export async function updateDraft(recipe: (data: EntryData) => EntryData): Promise<boolean> {
  if (!(await ensureJournalLoaded())) return false
  return changeDraft(recipe)
}

/** The drafts sent in this run: a picture pasted in the box and still being stored goes with the words it was pasted beside. */
const sentDrafts: string[] = []

/**
 * Enter in the box: the draft becomes an entry. `text` is what the box holds (so nothing typed
 * a moment ago is missed); `recipe` runs in the same step, on the data about to be saved (the
 * reader's fills). Resolves the entry, or null when the box holds nothing or the write failed:
 * the box keeps its words then.
 */
export async function submitDraft(options: { text?: string; recipe?: (data: EntryData) => EntryData } = {}): Promise<Entry | null> {
  // Before the journal is here, the words wait and go in after the ones he left in the box (`load`).
  if (options.text !== undefined && options.text !== draftText()) pendingText = options.text
  if (!(await ensureJournalLoaded())) return null
  const written = writeDraftText()
  const draft = getTrades().draft
  if (!draft || isEmptyEntry(draft.data)) {
    await written
    return null
  }
  const now = appNow()
  const zone = getTrades().config.profile.timeZone
  // The draft is in no calendar: it goes to the one showing as he sends it (read in the same task as his Enter).
  const book = showingBook()
  const saved = updateEntry(draft.id, (data) => {
    // Logged now, not when the first word was typed; a day nobody chose is today's.
    const sent: EntryData = { ...data, draft: false, loggedAt: now, day: data.origins.day?.from === 'default' ? tradingDayAt(now, zone) : data.day }
    // After the reader's fills, so no recipe can drop it.
    return withBook(options.recipe ? options.recipe(sent) : sent, book)
  })
  sentDrafts.push(draft.id)
  if (!(await saved)) return null
  announce('Entry saved.')
  return entryById(draft.id)
}

// ---------------------------------------------------------------- trash and undo

function pushUndo(step: JournalUndo): void {
  setTrades((s) => ({ undo: [...s.undo.slice(-(MAX_JOURNAL_UNDO - 1)), step] }))
}

/** Close every open page `drop` names, and forget a way back (store.ts `WayBack`) whose page went with them. */
function dropPages(drop: (page: TradesPage) => boolean): void {
  setTrades((s) => {
    const pages = s.pages.filter((page) => !drop(page))
    return pages.length === s.pages.length ? s : { pages, cameFrom: s.cameFrom.filter((way) => way.depth <= pages.length) }
  })
}

/** An entry's own page, and a side by side it is pinned on, close. */
const closePagesOf = (id: string): void => dropPages((page) => (page.kind === 'entry' && page.entryId === id) || (page.kind === 'compare' && page.pinnedId === id))

/** An entry's page is only ever open over a calendar it stands in (`openEntry`): after its calendar changed, one that is only in the other now closes. */
function closeIfElsewhere(id: string): void {
  const entry = getTrades().entries[id]
  if (entry && !standsIn(entry.data, showingBook())) closePagesOf(id)
}

const NOT_MOVED = 'The entry could not be moved to Trash.'

/** Move an entry to Trash (with an Undo toast). It leaves every view and any page showing it closes. */
export async function trashEntry(id: string): Promise<boolean> {
  const found = entryById(id)
  if (!found) return false
  const wasDay = found.data.kind === 'day'
  // What is not stored would not be in the Trash either: it stays where it is, and says so.
  if (!(await whenSaved(id)) && isHeld(id)) {
    errorToast(NOT_MOVED, new Error('It is not saved yet.'))
    return false
  }
  const lane = lanes.get(id)
  // Never stored (its first write failed): there is nothing to move.
  if (lane && !lane.stored) return false
  try {
    const result = await api.trashEntry(id)
    removeEntry(id)
    lanes.delete(id)
    closePagesOf(id)
    setState({ trashCount: result.trashCount })
    pushUndo({ kind: 'trash', id, label: 'Move to Trash' })
    // One trade, wherever it is seen: it leaves the other calendar too, and that is said.
    const what = `${wasDay ? 'The day’s notes' : 'Entry'} moved to Trash${inBoth(found.data) ? ', out of both calendars' : ''}`
    toast(what, { action: { label: 'Undo', run: () => void restoreEntry(id) } })
    announce(`${what}.`)
    return true
  } catch (error) {
    errorToast(NOT_MOVED, error)
    return false
  }
}

/** What bringing an entry back changed, put into the window: it is there again, and the one whose place it took has left. */
function takeRestored(result: EntryRestoreResult): Entry | null {
  setState({ trashCount: result.trashCount })
  if (result.instead) {
    removeEntry(result.instead.id)
    lanes.delete(result.instead.id)
    closePagesOf(result.instead.id)
  }
  // Before the journal is fetched there is nothing to bring up to date: the fetch will include it.
  if (result.entry && getTrades().loaded) putEntry(result.entry)
  return result.entry
}

/** Every write on its way has come back, and what waited for its next try is written: the main process then judges by what the window shows. */
const allSaved = (): Promise<unknown> => Promise.all([...lanes.keys()].map(whenSaved))

const HERE_ALREADY = 'This trade is in your journal already, so the old copy stays in Trash.'
const RESTORE = 'Restore'

/**
 * Bring an entry back from Trash (the Undo toast, Ctrl+Z, the Trash panel). When its trade came in
 * again from the file since, there is one of it, never two (main store/db.ts `restoreEntry`): his
 * words come back onto it, in one step that can be undone, or it says why it stays in Trash.
 */
export async function restoreEntry(id: string): Promise<boolean> {
  try {
    await allSaved()
    const result = await api.restoreEntry(id)
    if (!result) return false
    setTrades((s) => ({ undo: s.undo.filter((step) => !(step.kind === 'trash' && step.id === id)) }))
    const entry = takeRestored(result)
    if (!entry) {
      toast(HERE_ALREADY)
      announce(HERE_ALREADY)
      return false
    }
    if (result.instead) {
      pushUndo({ kind: 'batch', label: RESTORE, made: [], changed: [{ id, before: result.instead.was, after: entry.data }], trashed: [result.instead.id], back: [id] })
      const words = 'This trade was in your journal already, without notes. Yours are on it again.'
      toast(words, { action: { label: 'Undo', run: () => void undoBatchStep(RESTORE) } })
      announce(words)
      return true
    }
    announce(entry.data.kind === 'day' ? 'The day’s notes restored.' : 'Entry restored.')
    return true
  } catch (error) {
    errorToast('The entry could not be restored.', error)
    return false
  }
}

/** Entries were deleted from Trash for good: Undo can no longer bring them back. */
export function entriesPurged(ids: string[] | 'all'): void {
  setTrades((s) => ({
    undo: s.undo
      .filter((step) => step.kind !== 'trash' || (ids !== 'all' && !ids.includes(step.id)))
      // A batch can no longer bring back what is gone for good.
      .map((step) => (step.kind === 'batch' && step.trashed ? { ...step, trashed: ids === 'all' ? [] : step.trashed.filter((id) => !ids.includes(id)) } : step))
  }))
}

/** The calendars these entries and day pages are seen in: the one showing for a trade that stands in both. The box's draft is in none. */
const booksOf = (ids: readonly string[]): Book[] =>
  ids.flatMap((id) => {
    const entry = entryById(id)
    return entry && !entry.data.draft ? [shownIn(entry.data, showingBook())] : []
  })

/**
 * Where a change of one entry is seen: the calendar showing when it looks another there now, else the
 * other one it is in, else the one it left. The accounts of the other calendar, and the file's own
 * list of them, are not seen in this one.
 */
function booksChanged(was: EntryData, now: EntryData): readonly Book[] {
  if (now.draft) return []
  const look = (data: EntryData, book: Book): string => (standsIn(data, book) ? stable({ ...seenIn(data, book), imported: null }) : '')
  const changed = BOOKS.filter((book) => look(was, book) !== look(now, book))
  const here = changed.filter((book) => standsIn(now, book))
  return here.includes(showingBook()) ? [showingBook()] : here.length > 0 ? here : changed
}

/** What was taken back is in the calendar he is not looking at, all of it or a part: a toast says so. In the one showing, he sees it. */
function sayWhereUndone(label: string, found: readonly Book[]): void {
  if (found.every((book) => book === showingBook())) return
  toast(`${label} undone, in ${calendarNames(found)}`)
}

/**
 * Ctrl+Z in Trades: take back the last journal action. There is one stack over both calendars, so
 * a step in the one not showing says where it was (`quiet`: a caller that says it itself).
 */
export async function undoJournal(options: { quiet?: boolean } = {}): Promise<void> {
  const { undo } = getTrades()
  const step = undo[undo.length - 1]
  if (!step) return
  setTrades({ undo: undo.slice(0, -1) })
  const say = (books: readonly Book[]): void => {
    if (options.quiet !== true) sayWhereUndone(step.label, books)
  }
  if (step.kind === 'trash') {
    if (await restoreEntry(step.id)) say(booksOf([step.id]))
    return
  }
  if (step.kind === 'batch') {
    // What it made is gone after it is taken back, so where that was is read before.
    const books = booksOf(step.made)
    const were = step.changed.map(({ id }) => ({ id, data: entryById(id)?.data }))
    await undoBatch(step)
    // The journal's clock is both calendars': there is no "where" to say.
    if (step.clock) return
    say([
      ...books,
      ...were.flatMap(({ id, data }) => {
        const now = entryById(id)?.data
        return data && now ? booksChanged(data, now) : []
      })
    ])
    return
  }
  const was = entryById(step.id)?.data
  if (!was) return
  // The whole earlier record, its calendar included (a move is taken back by this too).
  const written = updateEntry(step.id, () => step.before, { rebook: true })
  closeIfElsewhere(step.id)
  if (!(await written)) return
  announce(`${step.label} undone.`)
  say(booksChanged(was, step.before))
}

/**
 * Several entries in one step of the journal's undo: `create` are made new, `update` are changed,
 * `trash` are moved to the Trash quietly (no toast of their own: the step's Undo brings them back),
 * `back` come out of the Trash and are changed (a trade the file has again).
 * Shown at once and written in the background like any single change. Resolves the new entries'
 * ids (in the order given) and whether every write went through; a write that failed is rolled
 * back and said by its own toast, as for a single entry. What it makes, and the days' records it
 * changes, are in `book`: the calendar showing when the step starts, unless named. What it
 * changes by id keeps its own calendar, and is given as `book` sees it (`updateEntry`).
 */
export async function applyBatch(
  batch: {
    create?: readonly EntryData[]
    update?: ReadonlyArray<{ id: string; recipe: (data: EntryData) => EntryData }>
    /** Changes to days' own records, each made when its day has none yet (as `updateDay`), in `book` unless it names its own. */
    days?: ReadonlyArray<{ day: DayKey; book?: Book; recipe: (data: EntryData) => EntryData }>
    /** Entries this step replaces (a run split into its trades). Never a day's record. */
    trash?: readonly string[]
    /** Entries in the Trash this step brings back, each with what it becomes. One that cannot come back is a write that failed. */
    back?: ReadonlyArray<{ id: string; recipe: (data: EntryData) => EntryData }>
    /** The calendar what it makes goes to; the one showing when it starts, when not given. */
    book?: Book
    /** The trades it makes and changes say themselves in which calendars they stand, account by account, and each recipe gets the whole trade (an import). */
    rebook?: boolean
  },
  undoLabel: string
): Promise<{ ok: boolean; made: string[] }> {
  // Read before anything waits: a flip while the step is under way never moves where it lands.
  const book = batch.book ?? showingBook()
  // What the step replaces goes first: if one cannot be moved, nothing else is done and the others return.
  const trashed: string[] = []
  for (const id of batch.trash ?? []) {
    const found = entryById(id)
    if (!found || found.data.kind === 'day') continue
    const written = await whenSaved(id)
    const lane = lanes.get(id)
    // Never stored (its first write failed): there is nothing to move.
    if (lane && !lane.stored && !isHeld(id)) continue
    try {
      if (!written && isHeld(id)) throw new Error('It is not saved yet.')
      const result = await api.trashEntry(id)
      removeEntry(id)
      lanes.delete(id)
      closePagesOf(id)
      setState({ trashCount: result.trashCount })
      trashed.push(id)
    } catch (error) {
      errorToast(NOT_MOVED, error)
      await untrash(trashed)
      return { ok: false, made: [] }
    }
  }
  const back: string[] = []
  let missed = false
  if (batch.back && batch.back.length > 0) await allSaved()
  for (const { id } of batch.back ?? []) {
    try {
      const result = await api.restoreEntry(id)
      if (result && takeRestored(result)) {
        back.push(id)
        if (result.instead) trashed.push(result.instead.id)
      } else missed = true
    } catch (error) {
      missed = true
      errorToast('An entry could not be brought back from Trash.', error)
    }
  }
  const changed: Array<{ id: string; before: EntryData; after?: EntryData }> = []
  const waits: Array<Promise<boolean>> = []
  const change = (id: string, recipe: (data: EntryData) => EntryData): void => {
    const found = entryById(id)
    if (!found) return
    const entry = found.data.kind === 'day' ? absorbDayExtras(found) : found
    const next = made(entry.data, recipe, batch.rebook === true ? null : book)
    if (next === entry.data) return
    const record: { id: string; before: EntryData; after?: EntryData } = { id, before: entry.data, after: next }
    changed.push(record)
    // What the step left is the entry as stored (the store takes the stored copy once written).
    waits.push(
      updateEntry(id, () => next, { rebook: true }).then((ok) => {
        const now = entryById(id)?.data
        if (ok && now) record.after = now
        return ok
      })
    )
    closeIfElsewhere(id)
  }
  for (const item of batch.update ?? []) change(item.id, item.recipe)
  for (const item of batch.back ?? []) if (back.includes(item.id)) change(item.id, item.recipe)
  for (const item of batch.days ?? []) {
    if (!isDayKey(item.day)) continue
    const at = item.book ?? book
    const held = getTrades().days[daySlot(at, item.day)]
    if (held) {
      change(held.id, item.recipe)
      continue
    }
    const base = newDayData(item.day, at)
    const next = sameKind(base, item.recipe(base))
    if (next === base || isEmptyDay(next)) continue
    // A day's record made here is "changed from empty": undo empties it again (it then shows nowhere).
    const entry = createEntry(next, { book: at })
    changed.push({ id: entry.id, before: base })
    waits.push(whenSaved(entry.id))
  }
  // A day's record among `create` goes through the same door (one record a day in each calendar).
  const fresh: string[] = []
  for (const data of batch.create ?? []) {
    const held = data.kind === 'day' ? getTrades().days[daySlot(book, data.day)] : undefined
    if (held) change(held.id, (mine) => mergeDayData(mine, data) ?? mine)
    else fresh.push(createEntry(data, { book, rebook: batch.rebook }).id)
  }
  for (const id of fresh) waits.push(whenSaved(id))
  if (fresh.length > 0 || changed.length > 0 || trashed.length > 0 || back.length > 0) pushUndo({ kind: 'batch', label: undoLabel, made: fresh, changed, ...(trashed.length > 0 ? { trashed } : {}), ...(back.length > 0 ? { back } : {}) })
  const results = await Promise.all(waits)
  return { ok: !missed && !results.includes(false), made: fresh }
}

/** The trades from a file that are in the Trash, for the import (one he threw away is not offered as new). None when they cannot be read. */
export async function trashedTrades(): Promise<Entry[]> {
  return api.trashedTrades().catch(() => [])
}

/** Bring entries back from the Trash without a word (part of a larger step that says its own). */
async function untrash(ids: readonly string[]): Promise<void> {
  for (const id of ids) {
    try {
      const result = await api.restoreEntry(id)
      if (result && !takeRestored(result)) toast(HERE_ALREADY)
    } catch (error) {
      errorToast('An entry could not be brought back from Trash.', error)
    }
  }
}

/** Take a batch back: what it changed returns to what it was, what it made goes to Trash, what it trashed returns (quietly: one step, one word). */
/** A value as text with its keys in order, to tell whether a part of an entry changed. */
function stable(value: unknown): string {
  return JSON.stringify(value, (_key, item: unknown) => (item && typeof item === 'object' && !Array.isArray(item) ? Object.fromEntries(Object.entries(item as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) : item))
}

/**
 * An entry as it was before a step, keeping every part he changed since (a step taken back out
 * of order, by its own Undo: the star, the name or the words he gave a trade after his write-up
 * was placed stay his). Without `after` (the clock's step) it is simply `before`, in the calendar
 * it is in now. Its accounts and their calendars go together when the trade stood in both.
 */
function takenBack(now: EntryData, before: EntryData, after: EntryData | undefined): EntryData {
  if (!after) return inCalendarsOf(before, now)
  const out: Record<string, unknown> = { ...now }
  const was = before as unknown as Record<string, unknown>
  const left = after as unknown as Record<string, unknown>
  const current = now as unknown as Record<string, unknown>
  for (const key of new Set([...Object.keys(was), ...Object.keys(left), ...Object.keys(current)])) {
    if (stable(current[key]) !== stable(left[key])) continue
    if (key in was) out[key] = was[key]
    else delete out[key]
  }
  const back = out as unknown as EntryData
  // The accounts he changed since are kept: so is where each of them is, which the trade's own key says for some of them.
  if (stable(now.legs) !== stable(after.legs) && [now, before, after].some((data) => data.legs.some((leg) => leg.book === 'funded'))) return withBook(back, bookOf(now))
  return withPartBooks(back, (leg) => legBook(leg, back))
}

async function undoBatch(step: Extract<JournalUndo, { kind: 'batch' }>): Promise<void> {
  const clock = step.clock
  // The clock first, so the entries below are read on the clock they were written on.
  if (clock) {
    void saveConfig((config) => {
      const { clockChecked: _was, ...profile } = config.profile
      return {
        ...config,
        profile: { ...profile, timeZone: clock.from, ...(clock.wasChecked === undefined ? {} : { clockChecked: clock.wasChecked }) },
        windows: shiftWindows(config.windows, clock.to, clock.from, clock.at)
      }
    })
  }
  const back = new Set(step.back ?? [])
  // Each as it was, the calendars its accounts were in included.
  for (const change of step.changed) {
    if (!entryById(change.id)) continue
    const written = updateEntry(change.id, (now) => takenBack(now, change.before, change.after), { rebook: true })
    closeIfElsewhere(change.id)
    await written
  }
  let trashCount: number | null = null
  for (const id of [...step.made, ...back]) {
    const entry = entryById(id)
    if (!entry) continue
    await whenSaved(id)
    const lane = lanes.get(id)
    try {
      // Never stored (its first write failed): it only has to leave the window. What an import made he did not throw
      // away: the same file brings it again as new.
      if (!lane || lane.stored) trashCount = (await (!back.has(id) && entry.data.imported ? api.trashEntry(id, true) : api.trashEntry(id))).trashCount
      removeEntry(id)
      lanes.delete(id)
    } catch (error) {
      errorToast('An entry could not be taken back.', error)
    }
  }
  const gone = new Set([...step.made, ...back])
  dropPages((page) => (page.kind === 'entry' && gone.has(page.entryId)) || (page.kind === 'compare' && gone.has(page.pinnedId)) || page.kind === 'walk')
  if (trashCount !== null) setState({ trashCount })
  // What the step had moved to the Trash returns, after what it made has gone.
  await untrash(step.trashed ?? [])
  announce(`${step.label} undone.`)
}

/** Take back the newest batch with this label wherever it lies on the stack (an import's own Undo). */
export async function undoBatchStep(label: string): Promise<boolean> {
  const { undo } = getTrades()
  let at = -1
  for (let index = undo.length - 1; index >= 0 && at < 0; index--) if (undo[index]!.kind === 'batch' && undo[index]!.label === label) at = index
  const step = undo[at]
  if (!step || step.kind !== 'batch') return false
  // Later steps that changed what this one made (his write-up placed on the trades an import
  // brought) are taken back first, newest first: his words go back to the box, never into the
  // Trash with the trades.
  const made = new Set(step.made)
  const later = undo.filter((other, index) => index > at && other.kind === 'batch' && other.changed.some((change) => made.has(change.id))) as Array<Extract<JournalUndo, { kind: 'batch' }>>
  setTrades({ undo: undo.filter((other, index) => index !== at && !later.includes(other as Extract<JournalUndo, { kind: 'batch' }>)) })
  for (const other of later.reverse()) await undoBatch(other)
  await undoBatch(step)
  return true
}

/**
 * Take back one entry's step by its label, and that entry's later steps with it, even when steps
 * on other entries lie above it on the stack (those stay, in order). The receipt's Undo uses it.
 * Resolves false when the step is no longer on the stack or the write failed.
 */
export async function undoEntryStep(id: string, label: string): Promise<boolean> {
  const { undo } = getTrades()
  let at = -1
  for (let index = undo.length - 1; index >= 0 && at < 0; index--) {
    const step = undo[index]!
    if (step.kind === 'data' && step.id === id && step.label === label) at = index
  }
  const step = undo[at]
  if (!step || step.kind !== 'data') return false
  setTrades({ undo: undo.filter((other, index) => index < at || !(other.kind === 'data' && other.id === id)) })
  if (!entryById(id)) return false
  // The whole earlier record, its calendar included.
  const written = updateEntry(id, () => step.before, { rebook: true })
  closeIfElsewhere(id)
  const ok = await written
  if (ok) announce(`${step.label} undone.`)
  return ok
}

// ---------------------------------------------------------------- the config

let configStored: JournalConfig | null = null
let configDirty = false
let configRunning: Promise<boolean> | null = null
let uiTimer: number | null = null

function writeConfig(): Promise<boolean> {
  if (uiTimer !== null) window.clearTimeout(uiTimer)
  uiTimer = null
  configDirty = true
  if (!configRunning) {
    const mine: Promise<boolean> = drainConfig().catch(() => false).then(async (ok) => {
      configRunning = null
      if (configDirty) return (await writeConfig()) && ok
      syncUnsaved()
      return ok
    })
    configRunning = mine
  }
  syncUnsaved()
  return configRunning
}

async function drainConfig(): Promise<boolean> {
  const started = epoch
  while (configDirty) {
    configDirty = false
    const sent = getTrades().config
    try {
      const result = await api.saveJournalConfig(sent)
      if (started !== epoch) return false
      configStored = result.config
      // Adopted only when storing changed something: a new object would make every list work itself out again.
      if (getTrades().config === sent && JSON.stringify(result.config) !== JSON.stringify(sent)) setTrades({ config: result.config })
      if (result.keptAccountIds.length > 0) {
        const count = result.keptAccountIds.length
        toast(`${count === 1 ? 'That account has' : `${count} accounts have`} entries, so ${count === 1 ? 'it stays' : 'they stay'}. Archive ${count === 1 ? 'it' : 'them'} to take ${count === 1 ? 'it' : 'them'} out of the pickers.`, { duration: 8000 })
      }
    } catch (error) {
      if (started !== epoch) return false
      configDirty = false
      if (configStored) setTrades({ config: configStored })
      errorToast('That change to the journal’s setup could not be saved.', error)
      return false
    }
  }
  return true
}

/** Change the journal's config (accounts, groups, rules, lists, times, profile, saved views). Written at once. */
export function saveConfig(recipe: (config: JournalConfig) => JournalConfig): Promise<boolean> {
  const before = getTrades().config
  const next = recipe(before)
  if (next === before) return configRunning ?? Promise.resolve(true)
  setTrades({ config: next })
  return writeConfig()
}

// ---------------------------------------------------------------- the journal's clock

/**
 * The journal's clock becomes `zone` (DAY.md 3 and 5.11; "Use Chicago time", "Use this
 * computer's clock"). In one step, with one Undo:
 *   the profile's zone is `zone` and the clock counts as checked;
 *   every window (sessions, killzones, macros) is moved so it stays the same stretch of the day;
 *   every entry a platform's file supplied gets its day and its In and Out minutes again from the
 *   file's moments. What he typed stays as typed: a typed time, his own time window.
 * Resolves true once everything is written.
 */
export async function switchClock(zone: string): Promise<boolean> {
  const state = getTrades()
  if (!state.loaded || !isTimeZone(zone)) return false
  const from = state.config.profile.timeZone
  if (from === zone) return dismissClockQuestion()
  const at = appNow()
  const changed: Array<{ id: string; before: EntryData }> = []
  const waits: Array<Promise<boolean>> = []
  for (const entry of Object.values(state.entries)) {
    const next = reclocked(entry.data, from, zone)
    if (next === entry.data) continue
    changed.push({ id: entry.id, before: entry.data })
    waits.push(updateEntry(entry.id, () => next, { rebook: true }))
  }
  waits.push(saveConfig((config) => ({ ...config, profile: { ...config.profile, timeZone: zone, clockChecked: true }, windows: shiftWindows(config.windows, from, zone, at) })))
  pushUndo({ kind: 'batch', label: 'Change the clock', made: [], changed, clock: { from, to: zone, at, wasChecked: state.config.profile.clockChecked } })
  announce(`The journal now runs on ${zoneName(zone)} time.`)
  return !(await Promise.all(waits)).includes(false)
}

/** "Keep it": the journal's clock was compared with the computer's, and stays. The question is not asked again. */
export function dismissClockQuestion(): Promise<boolean> {
  if (!getTrades().loaded) return Promise.resolve(false)
  return saveConfig((config) => (config.profile.clockChecked === true ? config : { ...config, profile: { ...config.profile, clockChecked: true } }))
}

/** What the tab remembers between restarts (view, lens, arrangement, tint, stats page): shown at once, written after a pause. */
export function setUi(patch: Partial<JournalUi>): void {
  setTrades((s) => ({ config: { ...s.config, ui: { ...s.config.ui, ...patch } } }))
  scheduleUiWrite()
}

/** What the tab remembers is written after a pause in changing it. */
function scheduleUiWrite(): void {
  if (uiTimer !== null) window.clearTimeout(uiTimer)
  uiTimer = window.setTimeout(() => void writeConfig(), DEBOUNCE_MS)
  syncUnsaved()
}

// ---------------------------------------------------------------- Eval | Funded

/** The id of the view's one-shot fade on a flip. */
const BOOK_FADE = 'book-fade'

/**
 * The view under the strip fades up once on a flip: never with Reduce motion, never on mount or
 * on coming back to the tab (a Web Animation, not a CSS one, which `hidden` would restart), and it
 * ends by itself in 260 ms. Opacity only: nothing positioned inside the view moves, and nothing
 * waits for it (a second click during it flips back at once).
 */
function fadeBook(): void {
  if (typeof document === 'undefined' || motionReduced() || document.hidden) return
  const view = document.getElementById('trades-view')
  if (!view || typeof view.animate !== 'function') return
  for (const running of view.getAnimations()) if (running.id === BOOK_FADE) running.cancel()
  view.animate([{ opacity: 0.2 }, { opacity: 1 }], { duration: 260, easing: 'cubic-bezier(0.2, 0.7, 0.2, 1)' }).id = BOOK_FADE
}

/**
 * Eval | Funded (DAY.md 5.1): the calendar showing becomes `to` (the other one when not given):
 * remembered, announced, every figure of the tab with it. Only `config.ui` and the open pages
 * change: never the entries, the days' records, the draft or the undo stack, so Q, which reads
 * both calendars, is untouched. A day page stays open (it shows that date in the other calendar);
 * every other page closes, since it was about the calendar he left. `how`: 'open' when opening
 * something of the other calendar flips it (no fade: the page coming up is the change he sees).
 */
export function flipBook(to?: Book, how: 'switch' | 'open' = 'switch'): void {
  const state = getTrades()
  if (!state.loaded) return
  const from = showingBook(state)
  const next = to ?? otherBook(from)
  if (next === from) return
  // Flipped by hand: the calendar he chose is where he is, and Back leads nowhere else.
  setTrades((s) => ({ config: { ...s.config, ui: withBook(s.config.ui, next) }, pages: s.pages.filter((page) => page.kind === 'day'), ...(how === 'switch' && s.cameFrom.length > 0 ? { cameFrom: [] } : {}) }))
  scheduleUiWrite()
  if (how === 'switch') fadeBook()
  announce(`${BOOK_NAME[next]} calendar.`)
}

/**
 * Flip to open a page of the other calendar. With pages open, the way back to them is kept
 * (store.ts `WayBack`): Back from that page is where he was, not the same date in this calendar.
 */
function flipToOpen(to: Book): void {
  const { pages } = getTrades()
  const book = showingBook()
  flipBook(to, 'open')
  if (pages.length > 0) setTrades((s) => ({ cameFrom: [...s.cameFrom, { book, pages, depth: s.pages.length + 1 }] }))
}

/** Ctrl+Shift+E and the switch: the other calendar. */
export const toggleBook = (): void => flipBook()

/**
 * A trade or run into the other calendar (the trade page's "Move to Funded"): one undo step
 * (Ctrl+Z, or the toast's Undo). Its words, pictures, marks and links go with it; its day's own
 * page stays where it is. When it leaves the calendar showing, its page closes onto that calendar.
 * False for the draft, a day's page, an entry that is not here, or a trade that stands in both.
 */
export async function moveEntry(id: string): Promise<boolean> {
  const entry = getTrades().entries[id]
  if (!entry || inBoth(entry.data)) return false
  const to = otherBook(calendarsOf(entry.data)[0]!)
  const label = `Move to ${BOOK_NAME[to]}`
  const written = updateEntry(id, (data) => movedTo(data, to), { undoLabel: label, rebook: true })
  closeIfElsewhere(id)
  // Rolled back with updateEntry's own toast.
  if (!(await written)) return false
  announce(`Moved to ${BOOK_NAME[to]}.`)
  toast(`Moved to ${BOOK_NAME[to]}`, { action: { label: 'Undo', run: () => void undoMove(id, label) } })
  return true
}

/**
 * Journal setup's one offer once an account's kind says the other calendar (setup/Accounts.tsx): the
 * part this account has in every trade a file brought goes to `to`, all in one undo step (`label`).
 * The other accounts of those trades, the days' own pages and what he typed stay where they are.
 */
export async function moveAccountDays(accountId: string, to: Book, label: string): Promise<boolean> {
  const recipe = (data: EntryData): EntryData => withPartBooks(data, (leg) => (leg.accountId === accountId ? to : legBook(leg, data)))
  const { ok } = await applyBatch({ update: accountTradesIn(allEntries(), accountId, otherBook(to)).map(({ id }) => ({ id, recipe })), rebook: true }, label)
  if (ok) announce(`Moved to ${BOOK_NAME[to]}.`)
  return ok
}

/**
 * Take back a move alone (its toast's Undo): the entry returns to the calendar it was in, and
 * everything he put on it since stays, as do the undo steps of that, which no longer lead back to
 * the other calendar. False when the move is no longer on the stack or the write failed.
 */
export async function undoMove(id: string, label: string): Promise<boolean> {
  const { undo } = getTrades()
  let at = -1
  for (let index = undo.length - 1; index >= 0 && at < 0; index--) {
    const step = undo[index]!
    if (step.kind === 'data' && step.id === id && step.label === label) at = index
  }
  const step = undo[at]
  if (!step || step.kind !== 'data' || !entryById(id)) return false
  const was = step.before
  setTrades({ undo: undo.flatMap((other, index) => (index === at ? [] : index > at && other.kind === 'data' && other.id === id ? [{ ...other, before: inCalendarsOf(other.before, was) }] : [other])) })
  const written = updateEntry(id, (data) => inCalendarsOf(data, was), { rebook: true })
  closeIfElsewhere(id)
  if (!(await written)) return false
  announce(`${label} undone.`)
  sayWhereUndone(label, booksOf([id]))
  return true
}

// ---------------------------------------------------------------- the lens and the arrangement

export function setView(view: TradesViewKey): void {
  if (getTrades().config.ui.view !== view) setUi({ view })
}

/** Any change to the lens leaves the saved view it came from. */
export function setLens(patch: Partial<Lens>): void {
  setUi({ lens: { ...getTrades().config.ui.lens, ...patch }, activeViewId: null })
}

export const setScope = (scope: Scope): void => setLens({ scope })
export const setPeriod = (period: Period): void => setLens({ period })
/** '$' or 'R': R hides every dollar figure in the tab. */
export const setUnit = (unit: Lens['unit']): void => setLens({ unit })

/** Add a filter; one already set on the same dimension and sense is replaced. */
export function addFilter(filter: Filter): void {
  const { filters } = getTrades().config.ui.lens
  setLens({ filters: [...filters.filter((f) => !(f.dim === filter.dim && f.not === filter.not)), filter] })
}

export function removeFilter(index: number): void {
  setLens({ filters: getTrades().config.ui.lens.filters.filter((_, i) => i !== index) })
}

export function clearFilters(): void {
  if (getTrades().config.ui.lens.filters.length > 0) setLens({ filters: [] })
}

export function setArrangement(patch: Partial<Arrangement>): void {
  setUi({ arrangement: { ...getTrades().config.ui.arrangement, ...patch }, activeViewId: null })
}

/** Put a saved view's lens and arrangement in place. The $ | R choice is his and stays as it is. */
export function applySavedView(id: string): void {
  const { config } = getTrades()
  const view = config.views.find((v) => v.id === id)
  if (view) setUi({ lens: { ...view.lens, unit: config.ui.lens.unit }, arrangement: view.arrangement, activeViewId: id })
}

export const setStatsPage = (statsPage: StatsPage): void => setUi({ statsPage })
export const setCalendarTint = (calendarTint: JournalUi['calendarTint']): void => setUi({ calendarTint })

/** The Log's search text. Not stored. */
export function setSearch(search: string): void {
  setTrades({ search })
}

// ---------------------------------------------------------------- pages

// Another page in front, whatever brought it there (Alt+arrows above all, which take no focus away first): a price
// or a size he was typing is stored, on the trade it was typed on. Esc has put it back before it closes a page.
useTrades.subscribe((now, before) => {
  if (now.pages !== before.pages) finishOpenFields()
})

function pushPage(page: TradesPage, replace = false): void {
  setTrades((s) => ({ pages: replace && s.pages.length > 0 ? [...s.pages.slice(0, -1), page] : [...s.pages, page], setup: null }))
}

/**
 * Open an entry's page. `replace` swaps the page showing for it (← → on the entry page) instead of
 * stacking. A trade of the other calendar flips the switch first (Q, Find, a look-alike lead
 * anywhere): an entry's page is only ever open over a calendar it stands in, and Back leads to the
 * pages he came from. One that stands in both opens where he is.
 */
export function openEntry(entryId: string, options: { replace?: boolean } = {}): void {
  if (!entryById(entryId)) return
  const trade = getTrades().entries[entryId]
  if (trade && !standsIn(trade.data, showingBook())) flipToOpen(calendarsOf(trade.data)[0]!)
  const top = topPage()
  if (top?.kind === 'entry' && top.entryId === entryId) return
  pushPage({ kind: 'entry', entryId }, options.replace === true && top?.kind === 'entry')
}

/** Open a day's page in the calendar showing; with `book` set to the other calendar, it flips first. */
export function openDay(day: DayKey, options: { replace?: boolean; book?: Book } = {}): void {
  if (options.book && options.book !== showingBook()) flipToOpen(options.book)
  pushPage({ kind: 'day', day }, options.replace === true && topPage()?.kind === 'day')
}

/** The study player over these entries, oldest first as given. Moving inside it replaces the page. */
export function openStudy(ids: string[], index = 0): void {
  if (ids.length === 0) return
  pushPage({ kind: 'study', ids, index: Math.max(0, Math.min(index, ids.length - 1)) }, topPage()?.kind === 'study')
}

/** Side by side: one entry pinned, the others flipped against it. */
export function openCompare(pinnedId: string, otherIds: string[]): void {
  if (!entryById(pinnedId) || otherIds.length === 0) return
  pushPage({ kind: 'compare', pinnedId, otherIds }, topPage()?.kind === 'compare')
}

/** Go through these entries one at a time, adding a line to each (IMPORT.md 5.3). Moving on replaces the page. */
export function openWalk(ids: string[], index = 0): void {
  if (ids.length === 0) return
  pushPage({ kind: 'walk', ids, index: Math.max(0, Math.min(index, ids.length - 1)) }, topPage()?.kind === 'walk')
}

/** The entry whose page Back just closed, until the page under it has used it (`cameBackFrom`, `usedCameBackFrom`). */
let lastClosed: string | null = null

/** Back one level (the Back bar, Esc). From a page of the other calendar that flipped Eval | Funded to open: to the pages he had open before it. */
export function backPage(): void {
  const top = topPage()
  lastClosed = top?.kind === 'entry' ? top.entryId : top?.kind === 'walk' ? (top.ids[top.index] ?? null) : null
  const { pages, cameFrom } = getTrades()
  const way = cameFrom[cameFrom.length - 1]
  if (way && way.depth === pages.length) {
    flipBook(way.book, 'open')
    setTrades((s) => ({ pages: stillOpen(way, s), cameFrom: cameFrom.slice(0, -1) }))
    return
  }
  setTrades((s) => (s.pages.length === 0 ? s : { pages: s.pages.slice(0, -1) }))
}

/** The pages of a way back that can still be shown: not one of an entry that is gone since, or only in the other calendar now. */
function stillOpen(way: WayBack, state: TradesState): TradesPage[] {
  const here = (id: string): boolean => {
    const entry = state.entries[id]
    return entry !== undefined && standsIn(entry.data, way.book)
  }
  return way.pages.filter((page) => (page.kind === 'entry' ? here(page.entryId) : page.kind === 'compare' ? here(page.pinnedId) : true))
}

/**
 * The entry he was just looking at, when Back brought him to this page: read by the page as it
 * opens, so it can put the eye and the keyboard back on that entry (a day page: its card) instead
 * of starting at the top again. The page says when it has used it.
 */
export function cameBackFrom(): string | null {
  return lastClosed
}

export function usedCameBackFrom(): void {
  lastClosed = null
}

export function closePages(): void {
  setTrades((s) => (s.pages.length === 0 ? s : { pages: [], cameFrom: [] }))
}

/** "Open these in the Log": a Stats row, box, dot or bar sets the lens's filters and shows the Log. */
export function showInLog(filters: Filter[]): void {
  setUi({ view: 'log', lens: { ...getTrades().config.ui.lens, filters }, activeViewId: null })
  closePages()
}

export function openSetup(section: SetupSection = 'accounts', list: SetupList | null = null): void {
  setTrades({ setup: section, setupList: section === 'lists' ? list : null })
}

export function closeSetup(): void {
  setTrades({ setup: null, setupList: null })
}

/**
 * Opens the import sheet (DAY.md 5.10), from anywhere: with the files to read (a drop, the
 * Downloads line), or with none, in which case the sheet asks for them itself.
 */
export function openImport(files: readonly ImportFile[] = []): void {
  setTrades({ importing: { files: [...files] } })
}

export function closeImport(): void {
  setTrades({ importing: null })
}

// ---------------------------------------------------------------- pictures

/** What a picture needs to become a shot. */
export interface ShotMeta {
  attachmentId: string
  width: number | null
  height: number | null
  caption?: string
  /** How the picture maps to prices and moments, when the chart reader has read it (a day's chart). */
  chart?: ChartFit | null
}

/** Where pictures go: a named entry, the box's draft, or 'auto' (the entry page showing, else the draft). */
export type ShotTarget = { entryId: string } | 'draft' | 'auto'

/** Role on arrival: 'entry' while the entry has no result, 'after' once it has (entry/model.ts `arrivalRole`). One click changes it later. */
export function roleOnArrival(data: EntryData): ShotRole {
  return arrivalRole(data, getTrades().config)
}

function withShots(data: EntryData, metas: readonly ShotMeta[]): EntryData {
  const room = Math.max(0, MAX_SHOTS - data.shots.length)
  if (room === 0 || metas.length === 0) return data
  const role = roleOnArrival(data)
  const shots: Shot[] = metas.slice(0, room).map((meta) => ({ id: newId(), attachmentId: meta.attachmentId, role, caption: meta.caption ?? '', width: meta.width, height: meta.height }))
  return { ...data, shots: [...data.shots, ...shots] }
}

/**
 * A view that takes pictures itself while it is showing (the day's chart on the day page, the
 * walk-through's trade). Returns true when it took them; the newest sink is asked first. `book` is
 * the calendar that was showing when he gave them; the view itself may be gone by then.
 */
export type PictureSink = (metas: readonly ShotMeta[], book: Book) => boolean
const pictureSinks: PictureSink[] = []

export function registerPictureSink(sink: PictureSink): () => void {
  pictureSinks.push(sink)
  return () => {
    const at = pictureSinks.lastIndexOf(sink)
    if (at >= 0) pictureSinks.splice(at, 1)
  }
}

/** What shows as he gives a picture: that is where it goes, wherever he is by the time it is stored. */
interface Place {
  sinks: readonly PictureSink[]
  page: TradesPage | null
  book: Book
}
const placeNow = (): Place => ({ sinks: [...pictureSinks].reverse(), page: topPage(), book: showingBook() })
const viewTakes = (metas: readonly ShotMeta[], place: Place): boolean => place.sinks.some((sink) => sink(metas, place.book))

/** With the journal here. Resolves how many were added. */
function attach(metas: readonly ShotMeta[], target: ShotTarget, place: Place = placeNow()): number {
  if (metas.length === 0) return 0
  if (target === 'auto' && viewTakes(metas, place)) return metas.length
  const { page: top, book } = place
  // On a day's page, outside its picture areas: onto that day, where he sees it. Before the day has
  // trades it is a morning chart; once it has some, the day's chart.
  if (target === 'auto' && top?.kind === 'day') return addDayShots(top.day, metas, dayTradesOf(top.day, getTrades(), book).length > 0 ? 'chart' : 'morning', book)
  const entryId = target === 'auto' ? (top?.kind === 'entry' ? top.entryId : null) : target === 'draft' ? null : target.entryId
  let before = 0
  let after = 0
  const count = (data: EntryData): EntryData => {
    before = data.shots.length
    const next = withShots(data, metas)
    after = next.shots.length
    return next
  }
  if (entryId !== null) {
    if (!entryById(entryId)) return 0
    void updateEntry(entryId, count, { hold: true })
  } else void changeDraft(count)
  const added = after - before
  if (added < metas.length) toast(`An entry holds up to ${MAX_SHOTS} pictures.`, { duration: 5000 })
  if (added > 0) announce(added === 1 ? 'Picture added.' : `${added} pictures added.`)
  return added
}

/** Add picture files (pasted, dropped, picked). Resolves how many were added. */
export async function addShots(files: readonly File[], target: ShotTarget = 'auto'): Promise<number> {
  const pictures = files.filter((file) => file.type.startsWith('image/'))
  // Decided now, not once they are stored: he may be on the next trade, or have sent the box, by then.
  const place = placeNow()
  const sent = sentDrafts.length
  if (pictures.length === 0 || !(await ensureJournalLoaded())) return 0
  // Pasted or dropped with no trade and no day showing: there is nothing in view to put it on, and
  // the quick box's hidden draft is not a place he would look for it.
  if (target === 'auto' && place.sinks.length === 0 && place.page?.kind !== 'entry' && place.page?.kind !== 'day') {
    toast('Pictures go on a day or a trade: open one, then paste or drop the picture there.', { duration: 6000 })
    return 0
  }
  const metas = await importPictures(pictures)
  const went = target === 'draft' ? sentDrafts[sent] : undefined
  return attach(metas, went === undefined ? target : { entryId: went }, place)
}

/** Store picture files as attachments. One he copied out of a note has the words under it there as its caption. One that cannot be read is said by a toast and left out. */
async function importPictures(pictures: readonly File[]): Promise<ShotMeta[]> {
  const metas: ShotMeta[] = []
  for (const file of pictures) {
    try {
      const { caption, words, ...picture } = await pictureForTrade(file)
      metas.push({ ...picture, caption: captionWith(caption, words, MAX_CAPTION) })
    } catch (error) {
      toast(cleanMessage(error), { kind: 'error', duration: 9000 })
    }
  }
  return metas
}

/**
 * Pictures onto a trading day: 'morning' for before the open, 'chart' for the day's chart (a
 * meta's `chart` is its fit, when it was read). One undo step. Returns how many were added (a
 * record holds up to 40 pictures). `book`: whose page of the date (the calendar showing unless given).
 */
export function addDayShots(day: DayKey, metas: readonly ShotMeta[], role: 'morning' | 'chart', book: Book = showingBook()): number {
  if (metas.length === 0 || !getTrades().loaded || !isDayKey(day)) return 0
  let added = 0
  void updateDay(
    day,
    (data) => {
      const room = Math.max(0, MAX_SHOTS - data.shots.length)
      const shots: Shot[] = metas.slice(0, room).map((meta) => ({ id: newId(), attachmentId: meta.attachmentId, role, caption: meta.caption ?? '', width: meta.width, height: meta.height, ...(meta.chart ? { chart: meta.chart } : {}) }))
      added = shots.length
      return shots.length === 0 ? data : { ...data, shots: [...data.shots, ...shots] }
    },
    { undoLabel: metas.length === 1 ? 'Add a picture' : 'Add pictures', book, hold: true }
  )
  if (added < metas.length) toast(`A day holds up to ${MAX_SHOTS} pictures.`, { duration: 5000 })
  if (added > 0) announce(added === 1 ? 'Picture added.' : `${added} pictures added.`)
  return added
}

/** The same from picture files (pasted, dropped, chosen). Resolves how many were added. */
export async function addDayPictures(day: DayKey, files: readonly File[], role: 'morning' | 'chart', book?: Book): Promise<number> {
  const pictures = files.filter((file) => file.type.startsWith('image/'))
  // The calendar is read as the pictures arrive: a flip while they are read never moves them.
  const target = book ?? showingBook()
  if (pictures.length === 0 || !(await ensureJournalLoaded())) return 0
  return addDayShots(day, await importPictures(pictures), role, target)
}

/**
 * The entry the hotkey's box has just saved and still answers for ("Saved to today"), or null (set
 * by CaptureBox). The only box left is the hotkey's overlay: the `variant` is kept in these doors
 * so their callers read as before, and 'inline' holds nothing.
 */
const boxReceipts: Record<'inline' | 'overlay', string | null> = { inline: null, overlay: null }

export function setBoxReceipt(variant: 'inline' | 'overlay', entryId: string | null): void {
  boxReceipts[variant] = entryId
}

/** A box whose Enter is still being saved and read; snapshots that arrive meanwhile wait for it. */
const boxBusy: Record<'inline' | 'overlay', boolean> = { inline: false, overlay: false }
const heldSnapshots: Record<'inline' | 'overlay', ShotMeta[]> = { inline: [], overlay: [] }

/**
 * Set by CaptureBox around an Enter. When it is done, the snapshots held meanwhile go where they
 * would have gone had they come a moment later: onto the entry it has just saved (`entryId`),
 * or into the draft when nothing was saved.
 */
export function setBoxBusy(variant: 'inline' | 'overlay', busy: boolean, entryId: string | null = null): void {
  boxBusy[variant] = busy
  if (busy || heldSnapshots[variant].length === 0) return
  const held = heldSnapshots[variant].splice(0)
  void attach(held, entryId !== null && entryById(entryId) ? { entryId } : 'draft')
}

/**
 * The app's own chart snapshot (Ctrl+Alt+S) has gone into today's session log; it also goes onto
 * the entry he is working on, when there is one: a view collecting pictures (the day's chart),
 * the entry page showing, or the hotkey's box while it is open. A box that has just saved an
 * entry is about that entry: the picture goes onto it, not into a new draft. (The list holds no
 * box any more, so with the list showing a snapshot only goes into the session log.)
 */
export function attachSnapshot(meta: ShotMeta): boolean {
  if (!getTrades().loaded) return false
  const app = getState()
  const top = topPage()
  const overlay = app.capture?.kind === 'logTrade'
  const inFront = app.tab === 'trades'
  // A view that is collecting pictures (the day's chart) comes before the entry and the box.
  if (!overlay && inFront && viewTakes([meta], placeNow())) return true
  if (!overlay && inFront && top?.kind === 'entry') {
    void attach([meta], { entryId: top.entryId })
    return true
  }
  if (!overlay) return false
  // The words are being saved and read: the entry they become is not known yet. Held, not lost.
  if (boxBusy.overlay) {
    heldSnapshots.overlay.push(meta)
    return true
  }
  const receipt = boxReceipts.overlay
  void attach([meta], receipt !== null && entryById(receipt) ? { entryId: receipt } : 'draft')
  return true
}

/** A snapshot that was not the chart comes off again, wherever `attachSnapshot` put it. */
export function detachSnapshot(attachmentId: string): void {
  const without = (data: EntryData): EntryData =>
    data.shots.some((shot) => shot.attachmentId === attachmentId) ? { ...data, shots: data.shots.filter((shot) => shot.attachmentId !== attachmentId) } : data
  const { overlay } = heldSnapshots
  overlay.splice(0, overlay.length, ...overlay.filter((held) => held.attachmentId !== attachmentId))
  const { entries, days } = getTrades()
  for (const entry of [...Object.values(entries), ...Object.values(days)]) if (without(entry.data) !== entry.data) void updateEntry(entry.id, without, { hold: true })
  void changeDraft(without)
}

// ---------------------------------------------------------------- export

/**
 * Write these entries (in this order) as CSV through the save dialog, each as its calendar sees it,
 * with the accounts he is looking at alone.
 * `both`: they are both calendars' (More › Export CSV), and the toast says so; a trade that stands in
 * both comes once for each, with that calendar's accounts, and counts as one.
 */
export async function exportCsv(entries: readonly Entry[], options: { both?: boolean } = {}): Promise<void> {
  const { config } = getTrades()
  const list = entries.filter(isLive)
  const count = new Set(list.map((entry) => entry.id)).size
  if (list.length === 0) {
    toast('There is nothing to export here yet.', { duration: 4000 })
    return
  }
  try {
    const today = tradingDayAt(appNow(), config.profile.timeZone)
    const result = await api.exportJournalCsv(entriesToCsv(list, config, config.ui.lens.scope), `trades-${today}.csv`)
    if ('canceled' in result) return
    toast(`Exported ${count} ${count === 1 ? 'entry' : 'entries'}${options.both ? ' from both calendars' : ''}`, { duration: 5000 })
    announce('Export finished.')
  } catch (error) {
    errorToast('The export could not be written.', error)
  }
}

// ---------------------------------------------------------------- the box and the keyboard

/**
 * The global hotkey asks this before it opens its own box. The list holds no box any more
 * (DAY.md 5.5), so the answer is always no and the hotkey's overlay opens, as it does from Notes.
 */
export function focusBox(): boolean {
  return false
}

/**
 * How many entries of the Esc stack are the Trades tab's own base level: an open page counts as
 * the ground, so Ctrl+Z and Ctrl+N work on every page as they do on the strip's views.
 */
export function baseDepth(): number {
  return getTrades().pages.length > 0 ? 1 : 0
}

/**
 * Ctrl+N in Trades: today's page, the one place a day is written (its own box takes the caret).
 * Any other page showing closes first, so Back from the day leads to the view underneath.
 */
export function caretToBox(): boolean {
  const today = tradingDayAt(appNow(), getTrades().config.profile.timeZone)
  const top = topPage()
  if (top?.kind === 'day' && top.day === today) {
    document.querySelector<HTMLElement>('[data-testid="day-box"]')?.focus({ preventScroll: true })
    return true
  }
  closePages()
  boxWanted = true
  openDay(today)
  return true
}

/** Ctrl+N opened the day page: its box takes the keyboard, whether or not the day has words already. */
let boxWanted = false

/** Read once by the day page's box as it opens (and forgotten): true when Ctrl+N asked for it. */
export function takeBoxWanted(): boolean {
  const wanted = boxWanted
  boxWanted = false
  return wanted
}

/** A box inside the window is done (Enter on unchanged text, Esc): when the global hotkey led there, the keyboard goes back to the chart. */
export function inlineBoxDone(): void {
  endInlineTyping()
}

// ---------------------------------------------------------------- flushing

/** Before the window hides, the app quits or a backup runs: everything typed or changed is written. */
async function flushJournal(): Promise<boolean> {
  // `whenSaved` also tries again what a failed write left waiting.
  const lanesWritten = (): Array<Promise<boolean>> => [...lanes.keys()].map((id) => whenSaved(id))
  const results = await Promise.all([writeDraftText(), uiTimer !== null ? writeConfig() : (configRunning ?? true), ...lanesWritten()])
  // The draft's own write was started by writeDraftText above; wait for whatever that queued too.
  const late = results.includes(false) ? [] : await Promise.all(lanesWritten())
  return !results.includes(false) && !late.includes(false)
}

/** For the automated tests and for views that must wait: everything pending written. */
export const flushJournalNow = flushJournal

/** Taken out again only by a hot reload in development. */
export function disposeJournal(): void {
  flusherOff?.()
  flusherOff = null
}
