/**
 * Q's memory and the notes file. The mirror (state/pageStore.ts) takes it there like the window's
 * other stores; this adds the chat, whole (@shared/qDays.ts), and puts in what a backup brings.
 */
import { dayKeyOf, dayRows, daysKey, type DayChanges } from '@shared/qDays'
import type { PageStore } from '@shared/pageStore'
import { api } from '../lib/api'
import { keptPage, mirrorPage, mirrorSoon, mirrorsQ } from '../state/pageStore'
import { whenSettled } from '../state/settled'
import { joined, ledgerFrom, readLedger, writeLedger } from './findings/ledger'
import { canWrite, hasDraft, initial, KEY, patch, q, save, startThread, whenSaved, type Fact, type Line, type Preferences } from './memory'
import { ALL_LOST, chatLine, exported, keptLine, MAX_FACTS, NEWEST, readLine, readSaved, type KeptLine } from './saved'

/** What the notes file has of the chat, by id, as it went there. Null until Q knows what it has. */
let sent: Map<string, Line> | null = null
const byTime = (lines: Line[]): Line[] => lines.sort((a, b) => a.at - b.at)
const idsOf = (lines: Line[]): Set<string> => new Set(lines.map((line) => line.id))

/** When it knows, and the mirror can go on. */
export const known = keptPage(KEY).then((kept) => {
  const same = kept === initial.raw
  const before = kept === undefined || same ? null : readSaved(kept)
  if (initial.broken && before) {
    // The notes file still has it: with what he told Q since the start.
    const { facts, lines, reminders } = q()
    patch({ ...before.saved, facts: [...facts, ...before.saved.facts], lines: [...before.saved.lines, ...lines], reminders: [...reminders, ...before.saved.reminders], told: ALL_LOST })
    save()
  }
  sent = new Map(same && !initial.older ? initial.saved.lines.map((line) => [line.id, line]) : [])
  if (initial.older && before?.whole) deletedElsewhere(before.saved.lines, initial.saved.lines)
  mirrorsQ(changes)
  whenSaved(mirrorSoon)
})

/**
 * An older version, which has the newest of the chat only, ran since. Of the lines `had` it was
 * given, the ones that are not `here` any more he deleted there, or it cut them because its list was
 * full: always the oldest first. A line is his deletion when an older one is still here, or when the
 * list never was full; in doubt it stays.
 */
function deletedElsewhere(had: Line[], here: Line[]): void {
  const [left, old] = [idsOf(here), idsOf(had)]
  let deleted = had.length + here.filter((line) => !old.has(line.id)).length < NEWEST
  for (const line of had) {
    if (left.has(line.id)) deleted = true
    else if (deleted) sent!.set(line.id, line)
  }
}

/** Every field a line can have, so that one it lost is gone from the notes file too. */
const BLANK = Object.fromEntries(Object.keys(chatLine.shape).map((field) => [field, undefined]))

/** What the notes file does not have yet, or has and he deleted; `done` when it was written. */
function changes(): { days: DayChanges; done: () => void; unread?: string } {
  const has = sent!
  const days: DayChanges = {}
  const day = (at: number): DayChanges[string] => (days[dayKeyOf('chat', at)] ??= { put: [], drop: [] })
  const { lines } = q()
  const here = idsOf(lines)
  const put = lines.filter((line) => has.get(line.id) !== line && keptLine(line))
  const drop = [...has.values()].filter((line) => !here.has(line.id))
  for (const line of put) day(line.at).put.push({ ...BLANK, ...keptLine(line)! })
  for (const line of drop) day(line.at).drop.push(line.id)
  return {
    days,
    done: () => {
      for (const line of put) has.set(line.id, line)
      for (const line of drop) has.delete(line.id)
    },
    ...(canWrite() ? {} : { unread: KEY })
  }
}

let whole: Promise<void> | null = null
/** All of the chat, from the notes file. Until something asks for it (History) Q holds the newest of it. */
export function wholeChat(): Promise<void> {
  whole ??= (async () => {
    if (!sent) throw new Error('The notes file has not answered yet.')
    await mirrorPage()
    const rows = await api.loadDays('chat')
    // What he deleted since is not in Q's lines, and still in `sent` until it is written.
    const here = new Set([...idsOf(q().lines), ...sent.keys()])
    const older = rows.flatMap((row) => readLine(row) ?? []).filter((line) => !here.has(line.id))
    for (const line of older) sent.set(line.id, line)
    if (older.length > 0) patch({ lines: byTime([...older, ...q().lines]) })
  })()
  whole.catch(() => (whole = null))
  return whole
}

/** Lines taken away, wherever they are in the chat: one he deletes. Resolves the way back. */
export async function takeLines(gone: (line: Line) => boolean): Promise<() => void> {
  await wholeChat()
  const lines = q().lines.filter(gone)
  patch({ lines: q().lines.filter((line) => !gone(line)) })
  save()
  return () => {
    const here = idsOf(q().lines)
    patch({ lines: byTime([...q().lines, ...lines.filter((line) => !here.has(line.id))]) })
    save()
  }
}

// ---------------------------------------------------------------- backups

export async function exportMemory(): Promise<string> {
  await wholeChat()
  const found = readLedger(localStorage)
  return exported(q(), found.rows.length > 0 ? { found } : {})
}
/** Put with what is here: nothing here is lost, and nothing comes twice. */
function together(facts: Fact[], lines: KeptLine[], change: { prefs?: Preferences } = {}): void {
  const all = [...new Map([...new Map([...facts, ...q().facts].map((f) => [f.id, f])).values()].map((f) => [f.text, f])).values()]
  if (all.length > MAX_FACTS) throw new Error('Memory is full. Export it and remove some references.')
  patch({ ...change, facts: all, lines: byTime([...new Map([...lines, ...q().lines].map((line) => [line.id, line])).values()]) })
  save()
  if (q().error) throw new Error(q().error)
}
/**
 * A memory from a backup, put with the one here. `settings`: his choices for Q come from there too,
 * not only its memory and chat. Resolves what of it could not be read, in words; '' when it all came.
 */
export async function restore(raw: string, settings = false): Promise<string> {
  const read = readSaved(raw, q().prefs, settings)
  if (!read) throw new Error('This is not a memory of Q’s.')
  if (!canWrite()) throw new Error('Cannot replace unreadable memory.')
  await wholeChat().catch(() => undefined)
  together(read.saved.facts, read.saved.lines, settings ? { prefs: read.saved.prefs } : {})
  const found = ledgerFrom((JSON.parse(raw) as { found?: unknown }).found)
  if (found.rows.length > 0) writeLedger(localStorage, joined(readLedger(localStorage), found))
  return read.lost
}
/** Days of the chat from a backup (@shared/qDays.ts), put with the chat here. */
export async function restoreChat(rows: unknown[]): Promise<void> {
  await wholeChat()
  together([], rows.flatMap((row) => readLine(row) ?? []))
}

// ---------------------------------------------------------------- from his other computer

/** The lines and rules there were when something was last let in: only these can have been taken away there. */
let settled = new Set<string>()
whenSettled(() => {
  settled = new Set([...(sent?.keys() ?? []), ...q().facts.map((fact) => fact.id)])
})

/** Days of the chat as his other computer has them: with its new lines, and without the ones he deleted there. */
export async function replaceChat(days: ReadonlyArray<{ key: string; rows: unknown[] }>): Promise<void> {
  await known
  await wholeChat()
  const theirs = new Map(days.flatMap(({ rows }) => rows.flatMap((row) => readLine(row) ?? [])).map((line) => [line.id, line]))
  const keys = new Set(days.map(({ key }) => key))
  const stays = q().lines.filter((line) => theirs.has(line.id) || !keys.has(dayKeyOf('chat', line.at)) || !settled.has(line.id))
  const here = idsOf(stays)
  // Its pictures and marks are this window's own.
  const lines = stays.map((line) => {
    const other = theirs.get(line.id)
    return other && JSON.stringify(keptLine(line)) !== JSON.stringify(other) ? { ...other, images: line.images, marks: line.marks } : line
  })
  patch({ lines: byTime([...lines, ...[...theirs.values()].filter((line) => !here.has(line.id))]) })
  save()
  if (q().error) throw new Error(q().error)
}

/** His rules and choices for Q as his other computer has them. The chat comes by its days. */
export async function replaceMemory(raw: string): Promise<void> {
  const { prefs, facts } = q()
  const read = readSaved(raw, prefs)
  if (!read || read.lost !== '' || !canWrite()) throw new Error('This memory of Q’s cannot be read here.')
  const theirs = new Set(read.saved.facts.map((fact) => fact.id))
  // Told to Q this very moment: with theirs.
  const since = facts.filter((fact) => !settled.has(fact.id) && !theirs.has(fact.id))
  patch({ facts: [...since, ...read.saved.facts], prefs: { ...read.saved.prefs, activatedAt: prefs.activatedAt || read.saved.prefs.activatedAt } })
  save()
  if (q().error) throw new Error(q().error)
}

/**
 * The chat he is in on his other computer opens here too, when this one is behind it and he is not
 * in the middle of anything with Q here. A chat that shows is never taken from under his eyes.
 */
export function openTheirChat(page: PageStore): void {
  const rows = Object.entries(page).flatMap(([key, value]) => (key.startsWith(daysKey('chat')) ? dayRows(value) : []))
  const newest = byTime(rows.flatMap((row) => readLine(row) ?? [])).at(-1)
  const { thread, lines, busy, working } = q()
  if (!newest || newest.thread === '' || newest.thread === thread || busy || working || hasDraft()) return
  const last = lines.findLast((line) => line.thread === thread)
  if (last && (last.at >= newest.at || document.querySelector('.app')?.getAttribute('data-tab') === 'q')) return
  startThread(newest.thread)
}
