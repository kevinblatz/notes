/**
 * The library as items (docs/SYNC.md, "Items"): what there is and whether it changed, what one says,
 * and putting one in as another computer has it. Also the things two computers each made on their own
 * (`settleTwins`): one day's log, one day's page, one trade out of the same file.
 */
import { collectAttachmentIds, isContentEmpty, isValidId, sanitizeDoc } from '@shared/content'
import { isOver } from '@shared/candles/day'
import { newRowId } from '../store/db'
import { JOURNAL_WORDS_SETTING, type AttachmentRow } from '../store/db'
import { SESSION_LOG_FIELD } from '@shared/sessionLog'
import { canon } from '@shared/sync/canon'
import { holds } from '@shared/sync/holds'
import { mergeEntry } from '@shared/sync/mergeEntry'
import { mergeBoard, mergeCandles, mergeConfig, mergePins, withIds } from '@shared/sync/mergeLists'
import { mergeNote } from '@shared/sync/mergeNote'
import { inOrder, mergeKeyed, pick, pickEach } from '@shared/sync/three'
import type { ItemKey, ItemKind, Merged, Sides } from '@shared/sync/types'
import type { BoardValue, EntryValue, NoteValue, PictureRef } from '@shared/sync/values'
import { bookOf } from '@shared/trades/book'
import { mergeDayData } from '@shared/trades/dayTogether'
import { hasHisOwn, orderKeys, withNumbersOf } from '@shared/trades/import/once'
import { onAccounts, sameAccounts } from '@shared/trades/together'
import { entryAttachmentIds, isEmptyDay } from '@shared/trades/sanitize'
import type { Account, Entry, EntryData, JournalConfig } from '@shared/trades/types'
import type { TrashOrigin } from '@shared/types'
import { dayRows, type DayRow } from '@shared/qDays'
import { readFileSync } from 'node:fs'
import { sha256Hex } from '../store/attachments'
import type { NoteRecord } from '../store/db'
import type { Library } from '../store/library'
import { hashOf, type Versions } from './versions'

export const kindOf = (key: ItemKey): ItemKind => key.slice(0, key.indexOf('/')) as ItemKind
export const idOf = (key: ItemKey): string => key.slice(key.indexOf('/') + 1)

/**
 * What of the window's own stores is kept the same: Q's memory, his check-ins, the lessons, and by
 * the day Q's chat and what he told it. The rest is made again from these, or is each window's own.
 */
const PAGES = /^tn\.q\.(?:coach\.1|study\.v2|behavior\.1|days\.(?:chat|decided)\.\d{4}-\d{2}-\d{2})$/
const PAGE_ROW = 'page.'
export const isPage = (id: string): boolean => PAGES.test(id)
const isDays = (id: string): boolean => id.startsWith('tn.q.days.')

/** The setup without how the tab is arranged here, and with which built-in words it has taken in (db.ts `startJournal`). */
type ConfigValue = Omit<JournalConfig, 'ui'> & { words: number }
interface CandlesValue {
  day: string
  symbol: string
  minutes: number
  candles: string
}

export interface Read {
  /** As canon.ts writes it. */
  text: string
  stamp: string
  /** When it was changed, when the library knows. */
  at: number | null
}

const DAY = /^\d{4}-\d{2}-\d{2}$/

export class Items {
  /** The box's unsent text is nobody else's: looked at again when it changes. */
  private readonly drafts = new Map<string, string>()
  private readonly texts = new Map<string, { raw: string; stamp: string }>()

  constructor(
    private readonly library: Library,
    private readonly versions: Versions,
    private readonly now: () => number
  ) {}

  /** Everything here, with what changes when it does. */
  stamps(): Map<ItemKey, string> {
    const { db } = this.library
    const found = new Map<ItemKey, string>()
    for (const [id, stamp] of db.stamps('notes')) found.set(`note/${id}`, stamp)
    for (const [id, stamp] of db.stamps('trades')) if (this.drafts.get(id) !== stamp) found.set(`entry/${id}`, stamp)
    for (const key of ['config/all', 'board/all', 'pins/all'] as const) {
      const stamp = this.stampOf(key)
      if (stamp !== null) found.set(key, stamp)
    }
    for (const [row, raw] of db.settingTexts(`${PAGE_ROW}tn.q.`)) {
      const id = row.slice(PAGE_ROW.length)
      if (isPage(id)) found.set(`page/${id}`, this.textStamp(row, raw))
    }
    for (const [day, names] of db.candles.held('')) {
      if (!isOver(day, this.now())) continue
      for (const [symbol, { minutes, at }] of names) if (minutes > 0) found.set(`candles/${day}|${symbol}`, `${minutes}.${at}`)
    }
    return found
  }

  private textStamp(row: string, raw: string): string {
    const known = this.texts.get(row)
    if (known?.raw === raw) return known.stamp
    const stamp = hashOf(raw)
    this.texts.set(row, { raw, stamp })
    return stamp
  }

  /** The stamp of one, now; null when it is not here. */
  stampOf(key: ItemKey): string | null {
    const { db } = this.library
    const id = idOf(key)
    switch (kindOf(key)) {
      case 'note':
        return db.stampOf('notes', id)
      case 'entry':
        return db.stampOf('trades', id)
      case 'config': {
        const raw = db.settingText('journal')
        return raw === null ? null : `${this.textStamp('journal', raw)}.${db.settingText(JOURNAL_WORDS_SETTING) ?? ''}`
      }
      case 'board':
        return hashOf(canon(this.board()))
      case 'pins':
        return hashOf(canon(db.getAllPins()))
      case 'page': {
        const raw = db.settingText(PAGE_ROW + id)
        return raw === null ? null : this.textStamp(PAGE_ROW + id, raw)
      }
      case 'candles': {
        const [day, symbol] = id.split('|') as [string, string]
        const held = db.candles.held(day).get(day)?.get(symbol)
        return held && held.minutes > 0 ? `${held.minutes}.${held.at}` : null
      }
    }
  }

  /** What it says now; null when it is not here, or is not kept the same. */
  read(key: ItemKey): Read | null {
    const { db } = this.library
    const id = idOf(key)
    const stamp = this.stampOf(key)
    if (stamp === null) return null
    const read = (value: unknown, at: number | null = null): Read => ({ text: canon(value), stamp, at })
    switch (kindOf(key)) {
      case 'note': {
        const note = db.getNote(id)
        return note && read(this.noteValue(note), Math.max(note.updatedAt, note.deletedAt ?? 0))
      }
      case 'entry': {
        const entry = db.getEntry(id)
        if (!entry) return null
        if (entry.data.draft) {
          this.drafts.set(id, stamp)
          return null
        }
        return read(this.entryValue(entry), Math.max(entry.updatedAt, entry.deletedAt ?? 0))
      }
      case 'config': {
        const { ui: _ui, ...config } = db.getJournalConfig()
        const words = db.getSetting<unknown>(JOURNAL_WORDS_SETTING)
        return read({ ...config, words: typeof words === 'number' ? words : 0 } satisfies ConfigValue)
      }
      case 'board':
        return read(this.board())
      case 'pins':
        return read(db.getAllPins())
      case 'page': {
        const value = db.getSetting<unknown>(PAGE_ROW + id)
        return typeof value === 'string' ? read(ofAll(id, value)) : null
      }
      case 'candles': {
        const [day, symbol] = id.split('|') as [string, string]
        const packed = db.candles.packed(day, symbol)
        return packed && read({ day, symbol, minutes: packed.minutes, candles: Buffer.from(packed.bytes).toString('base64') } satisfies CandlesValue)
      }
    }
  }

  private board(): BoardValue {
    return this.library.db.getLayout().rows.map((row) => row.notes)
  }

  noteValue(note: NoteRecord): NoteValue {
    const { kind, title, content, tags, createdAt, deletedAt, trashOrigin, extra } = note
    return { kind, title, content, tags, createdAt, deletedAt, trashOrigin: deletedAt === null ? null : trashOrigin, extra, pictures: this.pictures(collectAttachmentIds(content)) }
  }

  entryValue({ data, createdAt, deletedAt }: Entry): EntryValue {
    return { data, createdAt, deletedAt, pictures: this.pictures(entryAttachmentIds(data)) }
  }

  private pictures(ids: readonly string[]): Record<string, PictureRef> {
    return Object.fromEntries(ids.flatMap((id) => {
      const ref = this.picture(id)
      return ref ? [[id, ref]] : []
    }))
  }

  /** What travels for a picture: once it is known it stays, also while its file is missing here. */
  private picture(id: string): PictureRef | null {
    const known = this.versions.pictures.get(id)
    const row = this.library.db.getAttachment(id)
    // Its record is gone here while something shows it again: it comes out of the folder (engine.ts `mend`).
    if (known && !row && !known.missing) this.versions.keepPicture(id, known.ref, true)
    if (known && (!row || row.sha256 === known.ref.sha256 || known.missing)) return known.ref
    if (!row) return null
    const { sha256, mime, byteSize, originalName, width, height, createdAt } = row
    const ref: PictureRef = { sha256, preview: this.previewOf(row), mime, byteSize, originalName, width, height, createdAt }
    this.versions.keepPicture(id, ref)
    return ref
  }

  private previewOf(row: AttachmentRow): string | null {
    if (!row.previewName) return null
    try {
      return sha256Hex(readFileSync(this.library.attachments.pathOf(row.previewName)))
    } catch {
      return null
    }
  }

  // ------------------------------------------------------------------ accounts that are one

  private joined: { config: string | null; ids: Map<string, string> } | null = null

  /** The accounts that went into another one (mergeLists.ts `oneAccount`), by the id that went: a trade of a computer that has not heard of it yet still has that id. */
  private accountIds(): ReadonlyMap<string, string> {
    const config = this.library.db.settingText('journal')
    if (this.joined?.config === config) return this.joined.ids
    const here = new Set(this.library.db.getJournalConfig().accounts.map((account) => account.id))
    const ids = new Map(Object.entries(this.versions.get<Record<string, string>>('accounts') ?? {}).filter(([id, now]) => !here.has(id) && here.has(now)))
    this.joined = { config, ids }
    return ids
  }

  /** `before`: the accounts of one of the sides, `now`: the ones there are from now on. */
  private learnAccounts(before: readonly Account[], now: readonly Account[]): void {
    const went = sameAccounts(now, before)
    if (went.size === 0) return
    const known = this.versions.get<Record<string, string>>('accounts') ?? {}
    for (const [id, stays] of went) {
      for (const [old, there] of Object.entries(known)) if (there === id) known[old] = stays
      delete known[stays]
      known[id] = stays
    }
    this.versions.set('accounts', known)
    this.joined = null
  }

  /** As another computer has it, on the accounts there are here. */
  onAccountsHere(key: ItemKey, value: unknown): unknown {
    if (kindOf(key) !== 'entry' || value === null) return value
    const ids = this.accountIds()
    const { data } = value as EntryValue
    const next = ids.size === 0 ? data : onAccounts(data, ids)
    return next === data ? value : { ...(value as EntryValue), data: next }
  }

  /** A setup that is to be put in, with the accounts it lacks and a trade here is on: the app never takes such a one out (db.ts `saveJournalConfig`). */
  withUsedAccounts(value: unknown): unknown {
    const { db } = this.library
    const config = value as ConfigValue
    const there = new Set(config.accounts.map((account) => account.id))
    const missing = db.getJournalConfig().accounts.filter((account) => !there.has(account.id))
    if (missing.length === 0) return value
    const [used, one] = [db.accountIdsInUse(), sameAccounts(config.accounts, missing)]
    const kept = missing.filter((account) => used.has(account.id) && !one.has(account.id))
    return kept.length === 0 ? value : { ...config, accounts: [...config.accounts, ...kept] }
  }

  // ------------------------------------------------------------------ putting in

  /** In the caller's transaction. Q's memory goes in through the window instead (engine.ts). */
  put(key: ItemKey, value: unknown, at: number): void {
    const { db } = this.library
    const id = idOf(key)
    switch (kindOf(key)) {
      case 'note': {
        const { pictures: _pictures, trashOrigin, ...note } = value as NoteValue
        const here = db.getNote(id)
        const next = { ...note, id, updatedAt: at, content: sanitizeDoc(note.content), trashOrigin: trashOrigin as TrashOrigin | null }
        // What he had here can be read again under Earlier versions, as after a save.
        if (here && here.deletedAt === null && (here.title !== next.title || canon(here.content) !== canon(next.content))) this.library.history.keepNow(id, here, here.updatedAt)
        db.putNote(next)
        return
      }
      case 'entry': {
        const { data, createdAt, deletedAt } = value as EntryValue
        db.putEntry({ id, data, createdAt, deletedAt, updatedAt: at })
        return
      }
      case 'config': {
        const { words, ...config } = value as ConfigValue
        const before = db.getJournalConfig()
        this.learnAccounts(before.accounts, config.accounts)
        db.replaceJournalConfig({ ...config, ui: before.ui })
        const ids = this.accountIds()
        if (ids.size > 0) {
          const ui = withIds(before.ui, ids)
          if (canon(ui) !== canon(before.ui)) db.replaceJournalConfig({ ...config, ui })
          for (const entry of db.listAllEntries()) {
            const data = onAccounts(entry.data, ids)
            if (data !== entry.data) db.putEntry({ ...entry, data })
          }
        }
        if (words > 0) db.setSetting(JOURNAL_WORDS_SETTING, words)
        return
      }
      case 'board': {
        const ids = new Map(db.getLayout().rows.map((row) => [row.notes.join('/'), row.id]))
        db.saveLayout({ rows: (value as BoardValue).map((notes) => ({ id: ids.get(notes.join('/')) ?? newRowId(), notes })) })
        return
      }
      case 'pins':
        db.importPins(value)
        return
      case 'candles': {
        const { day, symbol, minutes, candles } = value as CandlesValue
        db.candles.bringIn([{ day, symbol, minutes, bytes: Buffer.from(candles, 'base64') }], at)
        return
      }
      case 'page':
        throw new Error('Q’s memory goes in through the window.')
    }
  }

  /** Whether this can be that item at all: the folder is his, but nothing in it is taken on trust. */
  fits(key: ItemKey, value: unknown): boolean {
    const id = idOf(key)
    const has = (fields: Record<string, 'string' | 'number' | 'object'>): boolean => typeof value === 'object' && value !== null && Object.entries(fields).every(([field, type]) => typeof (value as Record<string, unknown>)[field] === type && (value as Record<string, unknown>)[field] !== null)
    const pictures = (): boolean => Object.entries((value as NoteValue).pictures).every(([picture, ref]) => isValidId(picture) && SHA.test(ref.sha256) && (ref.preview === null || SHA.test(ref.preview)))
    switch (kindOf(key)) {
      case 'note':
        return isValidId(id) && has({ content: 'object', createdAt: 'number', extra: 'object', pictures: 'object' }) && pictures()
      case 'entry':
        return isValidId(id) && has({ data: 'object', createdAt: 'number', pictures: 'object' }) && pictures()
      case 'config':
        return id === 'all' && has({ profile: 'object', accounts: 'object' })
      case 'board':
      case 'pins':
        return id === 'all' && Array.isArray(value)
      case 'page':
        return isPage(id) && typeof value === 'string'
      case 'candles':
        return DAY.test(id.split('|')[0]!) && has({ day: 'string', symbol: 'string', minutes: 'number', candles: 'string' }) && id === `${(value as CandlesValue).day}|${(value as CandlesValue).symbol}`
    }
  }

  /** Both changed it: one value out of the two. Null: not here, the window does it. */
  merge(key: ItemKey, sides: Sides<unknown>): Merged<unknown> | null {
    switch (kindOf(key)) {
      case 'note':
        return twoOfOneName(sides as Sides<NoteValue>) ?? mergeNote(sides as Sides<NoteValue>)
      case 'entry': {
        const { base, here, theirs } = sides
        return mergeEntry({ ...sides, base: this.onAccountsHere(key, base), here: this.onAccountsHere(key, here), theirs: this.onAccountsHere(key, theirs) } as Sides<EntryValue>)
      }
      case 'config': {
        // How the tab is arranged is not part of it: the same for both sides, and taken off again.
        const { ui } = this.library.db.getJournalConfig()
        const full = (value: unknown): JournalConfig => ({ ...(value as ConfigValue), ui }) as JournalConfig
        const { ui: _ui, ...value } = mergeConfig({ ...sides, base: sides.base === null ? null : full(sides.base), here: full(sides.here), theirs: full(sides.theirs) }).value
        for (const side of [sides.here, sides.theirs]) this.learnAccounts((side as ConfigValue).accounts, value.accounts)
        return { value: { ...value, words: Math.max((sides.here as ConfigValue).words, (sides.theirs as ConfigValue).words) } }
      }
      case 'board':
        return mergeBoard(sides as Sides<BoardValue>)
      case 'pins':
        return mergePins(sides as Sides<string[]>)
      case 'candles': {
        const packed = (value: unknown): Parameters<typeof mergeCandles>[0]['here'] => ({ ...(value as CandlesValue), bytes: Buffer.from((value as CandlesValue).candles, 'base64') })
        const here = packed(sides.here)
        return { value: mergeCandles({ ...sides, base: null, here, theirs: packed(sides.theirs) }).value === here ? sides.here : sides.theirs }
      }
      case 'page':
        if (isDays(idOf(key))) return { value: mergeDays(sides as Sides<string>) }
        return idOf(key) === MEMORY && sides.base !== null ? mergeMemory(sides as Sides<string>) : null
    }
  }
}

const SHA = /^[a-f0-9]{64}$/

/**
 * The logs of one day have one name on every computer. One he threw away, and one he began since on
 * the other computer, are two notes all the same: the first stays in Trash, beside the other.
 */
function twoOfOneName({ base, here, theirs }: Sides<NoteValue>): { value: NoteValue; spare: NoteValue } | null {
  if (base !== null || here.createdAt === theirs.createdAt || (here.deletedAt === null) === (theirs.deletedAt === null)) return null
  return here.deletedAt === null ? { value: here, spare: theirs } : { value: theirs, spare: here }
}
/** What Q keeps in mind of what he told it. */
const MEMORY = 'tn.q.coach.1'

/**
 * What of it is everybody's, written one way: each window writes its own. Of Q's memory not where
 * the talk is and what it has reminded him of (the chat travels by the day), and of what he told it
 * not the chart frame, which stays on its computer. With its keys in order: two computers that put the same
 * two together in the other order say the same, and would else take it from each other for ever.
 */
function ofAll(id: string, stored: string): string {
  if (isDays(id)) return canon(dayRows(stored).map(({ image: _image, imageAt: _imageAt, ...row }: DayRow & { image?: unknown; imageAt?: unknown }) => row))
  try {
    const said: unknown = JSON.parse(stored)
    if (id !== MEMORY || typeof said !== 'object' || said === null) return canon(said)
    const { thread: _thread, reminders: _reminders, told: _told, lines: _lines, prefs, ...memory } = said as Record<string, unknown>
    if (typeof prefs !== 'object' || prefs === null) return canon(memory)
    const { activatedAt: _activatedAt, ...choices } = prefs as Record<string, unknown>
    return canon({ ...memory, prefs: choices })
  } catch {
    return stored
  }
}

/** What he told Q to keep in mind, changed on both since they said the same: what he took away on one is gone. Null: one that cannot be read. */
function mergeMemory(sides: Sides<string>): { value: string } | null {
  type Fact = { id: string }
  type Memory = Record<string, unknown> & { facts: Fact[]; prefs?: object }
  const read = (stored: string): Memory | null => {
    try {
      const memory = JSON.parse(stored) as Partial<Memory> | null
      return Array.isArray(memory?.facts) && memory.facts.every((fact) => typeof (fact as Fact | null)?.id === 'string') ? (memory as Memory) : null
    } catch {
      return null
    }
  }
  const { base, a, b } = inOrder(sides)
  const [was, one, two] = [read(base!), read(a), read(b)]
  if (!was || !one || !two) return null
  const facts = mergeKeyed(was.facts, one.facts, two.facts, (fact) => fact.id, (before, first, second) => pick(before, first, second).value)
  const prefs = one.prefs && two.prefs ? { prefs: pickEach(was.prefs, one.prefs, two.prefs) } : {}
  return { value: JSON.stringify({ ...pickEach(was, one, two), ...prefs, facts }) }
}

/** A day of Q's chat, or of what he told it, changed on both: every line of either, but the ones one of them took away. */
function mergeDays({ base, here, theirs }: Sides<string>): string {
  const byId = (stored: string | null): Map<string, DayRow> => new Map(dayRows(stored ?? undefined).map((row) => [row.id, row]))
  const [was, a, b] = [byId(base), byId(here), byId(theirs)]
  const rows: DayRow[] = []
  for (const id of new Set([...a.keys(), ...b.keys()])) {
    const [before, one, two] = [was.get(id), a.get(id), b.get(id)]
    const old = before && canon(before)
    if (one && two) {
      const [first, second] = [canon(one), canon(two)]
      rows.push(first === old ? two : second === old ? one : first >= second ? one : two)
    } else {
      const only = (one ?? two)!
      if (!old || canon(only) !== old) rows.push(only)
    }
  }
  return JSON.stringify(rows.sort((x, y) => x.at - y.at || (x.id < y.id ? -1 : 1)))
}

// ------------------------------------------------------------------ the same thing made twice

/** The same on both computers, so that what is kept beside comes once. */
export const spareId = (key: ItemKey, spare: unknown): string => `kept-${hashOf(key + canon(spare))}`

export interface Settled {
  /** What was looked at and has to wait: one of the two is open. */
  later: ItemKey[]
  /** Put together, or moved to Trash. */
  touched: ItemKey[]
  /** Said nothing the other one does not: to be deleted for good. */
  drop: ItemKey[]
}

/**
 * Of these items the ones that are here twice, from each computer one, are put together: the smaller
 * id stays with the writing of both, the other goes to Trash as it was. Both computers come to the
 * same, whichever does it first: nothing here depends on the clock or on which one is "here".
 */
export function settleTwins(library: Library, items: Items, keys: Iterable<ItemKey>, leave: ReadonlySet<ItemKey>): Settled {
  const { db } = library
  const out: Settled = { later: [], touched: [], drop: [] }
  for (const key of new Set(keys)) {
    const id = idOf(key)
    if (kindOf(key) === 'note') {
      const note = db.getNote(id)
      const day = note?.deletedAt === null ? note.extra[SESSION_LOG_FIELD] : null
      if (typeof day !== 'string') continue
      const logs = db.liveWithExtra(SESSION_LOG_FIELD, day)
      if (logs.length < 2) continue
      if (logs.some((log) => leave.has(`note/${log.id}`))) {
        out.later.push(key)
        continue
      }
      let [keep, ...others] = logs as [NoteRecord, ...NoteRecord[]]
      for (const other of others) {
        const at = Math.max(keep.updatedAt, other.updatedAt)
        const { value } = mergeNote({ base: null, here: items.noteValue(keep), hereAt: keep.updatedAt, theirs: items.noteValue(other), theirsAt: other.updatedAt })
        const { pictures: _pictures, ...note } = value
        library.history.keepNow(keep.id, keep, keep.updatedAt)
        db.putNote({ ...note, id: keep.id, extra: keep.extra, createdAt: keep.createdAt, deletedAt: null, trashOrigin: null, updatedAt: at })
        db.putNote({ ...other, deletedAt: at, trashOrigin: null })
        keep = db.getNote(keep.id)!
        out.touched.push(`note/${keep.id}`, `note/${other.id}`)
        if (isContentEmpty(other.title, other.content) || isContentEmpty(null, other.content)) out.drop.push(`note/${other.id}`)
      }
    } else if (kindOf(key) === 'entry') {
      const entry = db.getEntry(id)
      if (!entry || entry.deletedAt !== null || entry.data.draft) continue
      const isDay = entry.data.kind === 'day'
      const same = isDay ? db.dayRecords(entry.data.day).filter((other) => bookOf(other.data) === bookOf(entry.data)) : [entry, ...db.sameTradeAs(entry)]
      if (same.length < 2) continue
      if (same.some((other) => leave.has(`entry/${other.id}`))) {
        out.later.push(key)
        continue
      }
      const [first, ...others] = same.sort((a, b) => (a.id < b.id ? -1 : 1)) as [Entry, ...Entry[]]
      let keep = first
      for (const other of others) {
        const trade = isDay ? null : oneTrade(keep, other)
        const joined = trade ? trade.data : mergeDayData(keep.data, other.data)
        // Too much for one page: both stay, nothing of his is cut.
        if (joined === null) continue
        const at = Math.max(keep.updatedAt, other.updatedAt)
        if (trade?.lost) {
          // The one that stays said something else in a field that holds one thing: as it was, in Trash.
          const id = spareId(`entry/${keep.id}`, keep.data)
          if (!db.getEntry(id)) db.putEntry({ ...keep, id, updatedAt: at, deletedAt: at })
          out.touched.push(`entry/${id}`)
        }
        db.putEntry({ ...keep, data: joined, updatedAt: at })
        db.putEntry({ ...other, deletedAt: at })
        keep = db.getEntry(keep.id)!
        out.touched.push(`entry/${keep.id}`, `entry/${other.id}`)
        const its = new Set(orderKeys(keep.data))
        if (isDay ? isEmptyDay(other.data) : !hasHisOwn(other.data) && orderKeys(other.data).every((order) => its.has(order))) out.drop.push(`entry/${other.id}`)
      }
    }
  }
  return out
}

/** One trade of a file, brought in on both computers: his words from whichever has them, the numbers from the one with more accounts. */
function oneTrade(keep: Entry, other: Entry): { data: EntryData; lost: boolean } {
  const [own, its] = [orderKeys(keep.data), orderKeys(other.data)]
  const fuller = its.length > own.length && own.every((key) => its.includes(key)) ? other.data : keep.data
  if (!hasHisOwn(other.data)) return { data: fuller === keep.data ? keep.data : withNumbersOf(keep.data, fuller), lost: false }
  if (!hasHisOwn(keep.data)) return { data: withNumbersOf(other.data, fuller), lost: false }
  // What he wrote on both, one under the other; of the rest each field from whichever has it, the later where both do.
  const words = [keep.data.rawText, other.data.rawText].map((text) => text.trim())
  const rawText = holds(words[0]!, words[1]!) ? keep.data.rawText : holds(words[1]!, words[0]!) ? other.data.rawText : `${words[0]}\n\n${words[1]}`
  const side = (entry: Entry): EntryValue => ({ data: withNumbersOf({ ...entry.data, rawText, loggedAt: keep.data.loggedAt }, fuller), createdAt: 0, deletedAt: null, pictures: {} })
  const { value, spare } = mergeEntry({ base: null, here: side(keep), hereAt: keep.updatedAt, theirs: side(other), theirsAt: other.updatedAt })
  return { data: value.data, lost: spare !== undefined && canon(spare.data) === canon(side(keep).data) }
}
