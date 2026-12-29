/**
 * What he tells of his trading in the notes q may read: the setups he let go, and the trades he took,
 * worked out from whole paragraphs. A day's words are read as one write-up by the reader the day's box uses
 * (@shared/trades/dayreader), against what the journal has of that day, so a plan, talk of the market, a
 * friend's trade or a replay is none of either, and one told three times is one.
 *
 * Nothing of it is stored, and nothing is added to the journal: it is worked out from the notes as they are,
 * so a note switched off or put in the Trash takes what it told with it at once, and both computers say the same.
 * A trade told here is in no figure (only the journal's are); it is known so that it is not taken for one let go.
 *
 * It is worked out by day (tellDay.ts), in short pieces, and again only for a day whose lines or whose trades
 * changed. A note switched off, or in the Trash, is out of it at once, before any of that; so is a setup he says
 * was none ("Not a missed trade", shared/notMissed.ts). A sentence he points at himself ("Count as a missed trade")
 * is counted on his word.
 */
import { edgesOf, markOf, saidOf, sentencesOf, type NotMissed } from '@shared/notMissed'
import { keepReason, reasonIn, reasonKnown, type Reason, type Worded } from '@shared/reading/reason'
import { dayContextFor } from '@shared/trades/dayreader/journal'
import { isLive } from '@shared/trades/query'
import { computerZone } from '@shared/trades/time'
import { joinTwins } from '@shared/trades/twins'
import type { DayKey, Entry, JournalConfig } from '@shared/trades/types'
import { useSyncExternalStore } from 'react'
import { whenIdle } from '../../lib/idle'
import { appNow, getState, useStore } from '../../state/store'
import { getTrades, useTrades } from '../../trades/store'
import { asTyped } from '../clock'
import { entriesIn, entryAt, noteExtra, noteShared, notesVersion, sharedCount, sharedSince, type EntryRef } from './collect'
import { linesOf, pointedIn, UNTIMED, type DayLine, type Pointed } from './dayLines'
import type { DayJournal } from './tellDay'

/** With why he let it go and how far it went without him, wherever in the day he says so: null for a trade he took, and for one the journal has. */
export interface Told extends Reason {
  /** Starts with 'note:', so it is never the id of an entry of the journal; the same as long as he leaves the words where they are. */
  id: string
  kind: 'missed' | 'taken'
  /** The entry of the journal it is already: that one is counted, and this only says where he wrote of it. */
  known: string | null
  /** As the day's box would keep it (day, side, time, setup, reasons, his words), on no account and with no money; the journal's own when it is `known`. Never stored. */
  entry: Entry
  /**
   * Which time is known of it: one he names (`entry.data.entryMin`), or when he wrote it as he traded (`at[0].ref.at`,
   * "written 9:34"): `entryMin` is null then, so no count by the hour has it. Null when neither is known.
   */
  timeFrom: 'said' | 'written' | null
  /** Where he tells it: first the line that says he let it go, then what led up to it and where he comes back to it, in order. */
  at: ReadonlyArray<{ noteId: string; ref: EntryRef; words: string }>
}

// ---------------------------------------------------------------- worked out, a day at a time

/** The longest one piece goes on for: a key he presses meanwhile waits for it. He waits for the other one himself, for an answer. */
const PIECE_MS = 8
const ASKED_PIECE_MS = 24
/** After he stops writing for this long, or a file came in, his words are looked at again. */
const SETTLED_MS = 400

/** What each day told, as last worked out, with what it was worked out from. */
const days = new Map<DayKey, { from: readonly unknown[]; told: readonly Told[] }>()
/** Counts each time a day was worked out to something else. */
let worked = 0

const linesHeld = new WeakMap<object, Map<DayKey, DayLine[]>>()
const signs = new WeakMap<readonly DayLine[], string>()
/** A day's lines of one note as one string: they are not read again because another line of that note changed. */
function signOf(lines: readonly DayLine[]): string {
  let sign = signs.get(lines)
  if (sign === undefined) signs.set(lines, (sign = JSON.stringify(lines)))
  return sign
}
/** The lists his words are read by, and his clock. What he looks at in Trades, and his accounts, change nothing of it. */
const listsOf = ({ ui: _ui, accounts: _accounts, ...lists }: JournalConfig): string => JSON.stringify(lists)

/** One day to be read, as the reader beside the window gets it (tell.worker.ts). */
export interface DayAsked extends Omit<DayJournal, 'speller'> {
  day: DayKey
  lines: readonly DayLine[]
  pointed: readonly Pointed[]
  /** The words he added to the dictionary. */
  words: readonly string[]
}
/** And what else it is asked for: why those of the journal were let go. */
export interface ReasonsAsked {
  reasons: readonly Worded[]
}
const REASONS_AT_ONCE = 40

/** All of it, in steps short enough to stop after each, with every day that has to be read anew. The newest first: it is what he asks of. */
function* working(): Generator<DayAsked | ReasonsAsked | null> {
  const byDay = new Map<DayKey, DayLine[][]>()
  // By their ids, so that both of his computers read them in one order.
  for (const note of sharedSince(0).sort((a, b) => (a.noteId < b.noteId ? -1 : 1))) {
    let held = linesHeld.get(note.held)
    if (!held) {
      held = linesOf(note.noteId, entriesIn(note.noteId) ?? [], note.logDay)
      linesHeld.set(note.held, held)
      yield null
    }
    for (const [day, lines] of held) byDay.set(day, [...(byDay.get(day) ?? []), lines])
  }
  for (const [day, { told }] of [...days]) {
    if (byDay.has(day)) continue
    if (told.length) worked++
    days.delete(day)
  }

  const { config: own, entries: all } = getTrades()
  const config = asTyped(own)
  // One calendar stands for both of a trade kept twice, whichever is showing: its id is then the same everywhere.
  const entries = joinTwins(Object.values(all), 'eval').filter(isLive).sort((a, b) => (a.data.day < b.data.day ? -1 : a.data.day > b.data.day ? 1 : a.id < b.id ? -1 : 1))
  const missed = entries.filter(({ data }) => data.missed)
  const lists = listsOf(config)
  const zone = computerZone()
  const words = getState().prefs?.spellingWords ?? []
  yield null
  for (const day of [...byDay.keys()].sort().reverse()) {
    let until = entries.length
    while (until > 0 && entries[until - 1]!.data.day > day) until--
    entries.length = until
    const ofDay = entries.filter((entry) => entry.data.day === day)
    const context = dayContextFor(day, entries, config, { computerZone: zone })
    const lines = byDay.get(day)!
    const all = lines.flat()
    const pointed = pointedIn(all, noteExtra)
    const from = [lists, words, zone, JSON.stringify([context.instrument, context.usual, pointed]), ...lines.map(signOf), '', ...ofDay]
    const had = days.get(day)
    if (had && had.from.length === from.length && had.from.every((one, i) => one === from[i])) {
      yield null
      continue
    }
    const asked: DayAsked = { day, lines: all, pointed, entries: ofDay, config, context, words }
    froms.set(asked, from)
    yield asked
  }
  // And why he let those of his journal go: a page with all of them (ask/letGo.ts) would read them in one go.
  const unread = missed.map(({ data }) => data).filter((data) => !reasonKnown(data))
  for (let i = 0; i < unread.length; i += REASONS_AT_ONCE) yield { reasons: unread.slice(i, i + REASONS_AT_ONCE) }
}
const froms = new WeakMap<DayAsked, readonly unknown[]>()

function keep(asked: DayAsked, told: readonly Told[]): void {
  const had = days.get(asked.day)
  const same = JSON.stringify(had?.told ?? []) === JSON.stringify(told)
  if (!same) worked++
  days.set(asked.day, { from: froms.get(asked)!, told: same && had ? had.told : told })
}

let worker: Worker | null = null
let broken = typeof Worker === 'undefined'
/** A day is read in a part of a second. One that is not back after so many is given up, or Q would tell of none any more. */
const GIVE_UP_S = 30
/**
 * Read beside the window, or in it (`here`) where no worker starts. One odd day (a bug) tells nothing, and takes no
 * other with it: neither one the reader falls over nor one it stays at (`lost` is said of that then).
 */
function read<T>(asked: DayAsked | ReasonsAsked, here: () => Promise<readonly T[]>, lost: readonly T[] = []): Promise<readonly T[]> {
  const odd = (error: unknown): readonly T[] => {
    void import('../../lib/problems').then(({ reportProblem }) => reportProblem('what a day of his notes tells', error))
    return []
  }
  if (broken) return here().catch(odd)
  try {
    worker ??= new Worker(new URL('./tell.worker.ts', import.meta.url), { type: 'module', name: 'notes-reader' })
  } catch {
    broken = true
    return here().catch(odd)
  }
  const running = worker
  return new Promise((resolve) => {
    // (Second by second: a laptop that was shut for an hour has not been at it for an hour.)
    let left = GIVE_UP_S
    const clock = setInterval(() => {
      if (--left > 0) return
      stop()
      odd(new Error(`not read in ${GIVE_UP_S} seconds`))
      resolve(lost)
    }, 1000)
    const stop = (): void => {
      clearInterval(clock)
      running.terminate()
      worker = null
    }
    running.onmessage = ({ data }: MessageEvent<{ found?: T[]; problem?: string }>) => {
      clearInterval(clock)
      resolve(data.found ?? odd(new Error(data.problem)))
    }
    running.onerror = (event) => {
      event.preventDefault()
      broken = true
      stop()
      resolve(here().catch(odd))
    }
    running.postMessage(asked)
  })
}
const readDay = (asked: DayAsked): Promise<readonly Told[]> =>
  read(asked, async () => {
    const [{ tellDay }, speller] = await Promise.all([import('./tellDay'), import('../../lib/spelling').then(({ loadSpelling }) => loadSpelling()).catch(() => null)])
    await turn()
    const { day, lines, pointed, words: _words, ...journal } = asked
    return tellDay(day, lines, { ...journal, context: { ...journal.context, speller }, speller }, pointed)
  })
async function readReasons({ reasons }: ReasonsAsked): Promise<void> {
  const asked = reasons.map(({ rawText, instrument, direction, states }) => ({ rawText, instrument, direction, states }))
  const here = async (): Promise<Reason[]> => {
    const all: Reason[] = []
    for (const data of asked) {
      await turn()
      all.push(reasonIn(data))
    }
    return all
  }
  // (Given up, none is known of them: a page would read them in the window, and stay at them there.)
  const found = await read<Reason>({ reasons: asked }, here, asked.map(() => ({ why: null, ran: null })))
  found.forEach((reason, i) => keepReason(reasons[i]!, reason))
}

/** What it was worked out from has changed since. */
let stale = true
let running: Promise<void> | null = null
/** He asked and waits: no more waiting for idle moments. */
let waits = 0
let go: (() => void) | null = null

/** The next piece: in an idle moment, or at once after the window had its turn when he waits for it. */
const turn = (): Promise<void> =>
  new Promise((resolve) => {
    if (waits > 0) return void setTimeout(resolve, 0)
    const off = whenIdle(resolve)
    go = () => {
      off()
      resolve()
    }
  })

const pieceEnd = (): number => performance.now() + (waits > 0 ? ASKED_PIECE_MS : PIECE_MS)
async function work(): Promise<void> {
  while (stale) {
    stale = false
    const steps = working()
    for (let done = false; !done && !stale; ) {
      await turn()
      let until = pieceEnd()
      while (!done && !stale && performance.now() < until) {
        const step = steps.next()
        done = step.done === true
        if (!step.value) continue
        if ('reasons' in step.value) await readReasons(step.value)
        else keep(step.value, await readDay(step.value))
        // The window had its turn while that was read: on with the next one at once.
        until = pieceEnd()
      }
    }
    tell()
  }
}

/** All of it worked out in the browser's idle moments, a few milliseconds at a time: never between two keys. `asked`: he waits for it. */
export async function toldReady(asked = false): Promise<void> {
  // No note he shares, and none told before: there is nothing to wait for.
  if (!running && days.size === 0 && sharedCount() === 0) return
  watch()
  if (!stale && !running) return
  if (!getTrades().loaded) return
  if (asked) {
    waits++
    go?.()
  }
  running ??= work().finally(() => {
    running = null
  })
  await running.finally(() => {
    if (asked) waits--
  })
}

/** Whether all of it is worked out as his notes and his journal stand: `toldReady` has nothing to wait for. */
export const toldDone = (): boolean => !running && (days.size === 0 && sharedCount() === 0 ? true : watching && !stale)

let watching = false
let timer: ReturnType<typeof setTimeout> | undefined
/** From the first time anything asks on: when his notes, his journal or his word list change, it is worked out anew. */
function watch(): void {
  if (watching) return
  watching = true
  const stir = (): void => {
    stale = true
    if (listeners.size === 0) return
    clearTimeout(timer)
    timer = setTimeout(() => void toldReady(), SETTLED_MS)
  }
  let seen = notesVersion()
  useStore.subscribe((state, was) => {
    if (state.prefs?.spellingWords !== was.prefs?.spellingWords) stir()
    const now = notesVersion()
    if (now === seen) return
    seen = now
    // A note switched off, and a setup he says was none, are out before anything is read again.
    tell()
    stir()
  })
  useTrades.subscribe((state, was) => {
    if (state.entries !== was.entries || state.loaded !== was.loaded || (state.config !== was.config && listsOf(state.config) !== listsOf(was.config))) stir()
  })
}

// ---------------------------------------------------------------- what is told

/** What he said himself of the setups that are told, by their ids: the word, and the note and the words it stands on now. */
type Said = Map<string, Array<{ noteId: string; at: number; words: string; said: NotMissed }>>
function saidOn(told: readonly Told[]): Said {
  const byNote = new Map<string, Array<{ id: string; at: number; words: string }>>()
  for (const { id, kind, at } of told) {
    for (const { noteId, ref, words } of kind === 'missed' ? at : []) {
      const places = byNote.get(noteId) ?? []
      byNote.set(noteId, places)
      for (const { start } of sentencesOf(words)) places.push({ id, at: ref.at, words: words.slice(start) })
    }
  }
  const on: Said = new Map()
  for (const [noteId, places] of byNote)
    saidOf(noteExtra(noteId), places).forEach((said, i) => {
      const { id, at, words } = places[i]!
      if (said) on.set(id, [...(on.get(id) ?? []), { noteId, at, words, said }])
    })
  return on
}

let shown: { of: number; worked: number; told: readonly Told[]; aside: readonly Told[]; said: Said } | null = null
/** What was worked out, of the notes he may read now; what he says was none beside it. */
function telling(): { told: readonly Told[]; aside: readonly Told[]; said: Said } {
  const of = notesVersion()
  if (shown?.of === of && shown.worked === worked) return shown
  const all = [...days.keys()].sort().flatMap((day) =>
    days.get(day)!.told.flatMap((one) => {
      const at = one.at.filter(({ noteId }) => noteShared(noteId) === 'on')
      return at.length === one.at.length ? [one] : at.length ? [{ ...one, at }] : []
    })
  )
  const said = saidOn(all)
  const none = ({ id }: Told): boolean => said.get(id)?.some((one) => one.said.not) === true
  shown = { of, worked, told: all.filter((one) => !none(one)), aside: all.filter(none), said }
  return shown
}

const listeners = new Set<() => void>()
let version = 0
let last: { told: readonly Told[]; aside: readonly Told[] } = { told: [], aside: [] }
const alike = (a: readonly Told[], b: readonly Told[]): boolean => a.length === b.length && a.every((one, i) => one === b[i] || (one.entry === b[i]!.entry && one.at.length === b[i]!.at.length))
/** Views draw again only when what is told changed, never because he wrote on. */
function tell(): void {
  const now = telling()
  if (alike(now.told, last.told) && alike(now.aside, last.aside)) return
  last = now
  version++
  for (const listener of listeners) listener()
}

/** What he tells from one trading day to another, both included, oldest first, as far as it is worked out (`toldReady`). */
export function toldBetween(from: DayKey, to: DayKey): readonly Told[] {
  return telling().told.filter(({ entry: { data } }) => data.day >= from && data.day <= to)
}
/** What one note tells, in the order he does; null for a note q may not read. */
export function toldIn(noteId: string): readonly Told[] | null {
  return noteShared(noteId) === 'on' ? telling().told.filter(({ at }) => at.some((one) => one.noteId === noteId)) : null
}
/** What he said of a note's setups that they were none: in no count, and `countTold(told, true)` counts one again. */
export function toldAside(noteId: string): readonly Told[] {
  return telling().aside.filter(({ at }) => at.some((one) => one.noteId === noteId))
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  watch()
  if (stale) void toldReady()
  return () => {
    listeners.delete(listener)
  }
}
/** Another number whenever what he tells has changed. */
export const toldVersion = (): number => version
/** For views: draws again whenever what he tells changes. */
export function useTold(): number {
  return useSyncExternalStore(subscribe, toldVersion)
}

/** "Not a missed trade" on what a note tells, and back: kept with the note, so the other computer knows it too. */
export async function countTold(told: Told, counted: boolean): Promise<void> {
  const { saveNotMissed } = await import('../../state/actions')
  const held = telling().said.get(told.id) ?? []
  const now = Math.trunc(appNow())
  // What he said of it before is said anew, wherever it was; else it is kept on the first telling alone.
  for (const { noteId, words, said } of held) if (said.not === counted) await saveNotMissed(noteId, { ...said, not: !counted, at: now, edges: edgesOf(words) })
  const [first] = told.at
  if (!counted && !held.length && first) await saveNotMissed(first.noteId, { key: markOf(first.ref.at, first.words), not: true, at: now, edges: edgesOf(first.words) })
}

/**
 * "Count as a missed trade" on a sentence of a stored note: its whole line, where the sentence starts in it, and when
 * the line was written. `had`: q had it already, as one or as the same as another. 'dateless': no day is known of the
 * line. Null when it is no writing of his (a replay). The journal is loaded before: one that stands there is no second one.
 */
export async function countLine(noteId: string, written: number | null, line: string, start: number): Promise<{ told: Told; had: boolean } | 'dateless' | null> {
  await toldReady(true)
  const his = line.trim()
  const note = sharedSince(0).find((one) => one.noteId === noteId)
  // As the day has the line: without the clock a quick note starts with, with the number of a list before it.
  const lines = note ? [...linesOf(noteId, entriesIn(noteId) ?? [], note.logDay)].flatMap(([day, all]) => all.map((one) => ({ ...one, day }))) : []
  const then = lines.filter(({ ref }) => written === null || ref.at === written)
  const own = then.find(({ text }) => text === his) ?? then.find(({ text }) => text.endsWith(his) || his.endsWith(text))
  if (!own) return written === null && note?.logDay === null ? 'dateless' : null
  const { ref, text, day } = own
  const from = text.length - (line.trimEnd().length - start)
  const at = sentencesOf(text).find(({ end }) => end > from)
  if (!at) return null
  const sentence = text.slice(at.start, at.end)
  const isThere = ({ kind, at: places }: Told): boolean =>
    kind === 'missed' && places.some((one) => one.noteId === noteId && one.ref.at === ref.at && one.ref.n === ref.n && (one.words.includes(sentence) || sentence.includes(one.words)))
  // One he said was none is counted again.
  const aside = toldAside(noteId).find(isThere)
  if (aside) {
    await countTold(aside, true)
    return { told: aside, had: false }
  }
  const ofDay = (): readonly Told[] => toldBetween(day, day).filter(({ kind }) => kind === 'missed')
  const before = ofDay()
  const there = before.find(isThere)
  if (there) return { told: there, had: true }
  const { saveNotMissed } = await import('../../state/actions')
  const words = text.slice(at.start)
  if (!(await saveNotMissed(noteId, { key: markOf(ref.at, words), not: false, at: Math.trunc(appNow()), edges: edgesOf(words), mine: true }))) return null
  await toldReady(true)
  const now = ofDay()
  const told = now.find(isThere)
  return told ? { told, had: now.length <= before.length } : null
}

const ID = /^note:([\w-]+):([0-9a-z]+):/
/** Opens the note where he tells it. */
export async function openTold(id: string): Promise<void> {
  const { goToNote, toast } = await import('../../state/actions')
  const one = [...telling().told, ...telling().aside].find((told) => told.id === id)
  const [, noteId = '', time = ''] = ID.exec(id) ?? []
  // One he has written anew since is looked for where it was: at its line, else in its note.
  const places = one ? one.at.map(({ noteId, ref }) => ({ noteId, ref })) : [{ noteId, ref: { kind: 'text', at: parseInt(time, 36) } satisfies EntryRef }]
  for (const place of places) {
    const entry = lineAt(place.noteId, place.ref)
    if (entry) return (await import('./open')).openNoteAt(place.noteId, entry)
  }
  if (noteShared(places[0]!.noteId) !== 'gone') return goToNote(places[0]!.noteId)
  toast('That note is no longer there.')
}
/** `entryAt`, and a line with no time of its own by its place among those. */
const lineAt = (noteId: string, ref: EntryRef): ReturnType<typeof entryAt> =>
  ref.at === UNTIMED ? ((entriesIn(noteId) ?? []).filter((entry) => entry.kind === 'text' && entry.at === null)[ref.n ?? 0] ?? null) : entryAt(noteId, ref)
