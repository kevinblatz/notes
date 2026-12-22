/**
 * The copy made by itself once every trading day (the CME's: a new one begins at 5 PM Chicago).
 *
 * Usually at the day's first start, before anything opens: the notes file, Q's stores, his AI
 * setting and the links to his videos, laid out and restored like an update's copy
 * (upgradeCopy.ts). When the app stays open past 5 PM, the running app makes it: SQLite writes the
 * notes out beside his work, and Q's stores, which Chromium has open, come with the next start.
 *
 * It costs little: what Q's stores have not written since the last copy is that copy's own file
 * under a second name (once a week they are copied again in full). A copy only counts once it has
 * been read through and found whole; one that is not is thrown away, and nothing older goes for it.
 *
 * Kept: the last 7 days there are copies of, and one a week for the 4 weeks before those. His
 * pictures are not copied: they never change, and one deleted for good stays in its folder until no
 * copy that is kept shows it any more (`neededPictures`, library.ts).
 */
import { mkdirSync, readdirSync, statfsSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { daysBetween, shiftDay, tradeDay, weekdayOfDay } from '@shared/bias/clock'
import type { DailyState } from '@shared/upgrade'
import { checkNotesFile, openToRead } from './notesCheck'
import { backupDirOf, copyError, DAMAGED_PREFIX, finishForgettingKey, holdsBytes, listCopies, listCopiesIn, makeCopy, notesFile, notesFileIn, remove, type StoredCopy } from './upgradeCopy'

export const KEEP_DAYS = 7
export const KEEP_WEEKS = 4
const MiB = 1024 * 1024
/** New bytes of Q's stores in one copy: more than this stays out, so a start never waits long. */
const DAILY_LIMIT_BYTES = 256 * MiB
/** Room that must be left on the disk after a copy: his own notes need it first. */
const SPARE_BYTES = 200 * MiB
/** In the backups folder: the notes as the running app writes them out, until they are in their copy. */
const WRITING = '.tn-daily.db'

/** Monday of the week a day is in. */
const weekOf = (day: string): string => shiftDay(day, -((weekdayOfDay(day) + 6) % 7))
const dayOf = (copy: StoredCopy): string => tradeDay(copy.manifest.createdAt)
const has = (copy: StoredCopy, id: 'notes' | 'localStorage'): boolean => copy.manifest.items.some((item) => item.id === id && item.state === 'copied')
/** Made while the app ran, so without Q's stores. */
const partOnly = (copy: StoredCopy): boolean => copy.manifest.running === true

/** Whether today has no copy yet. At a start, one the running app made is not enough: the whole of it can be copied now. */
export function dailyCopyDue(profile: string, now: number, atStart: boolean): boolean {
  if (!holdsBytes(notesFile(profile))) return false
  const today = tradeDay(now)
  return !listCopies(profile).some((copy) => copy.manifest.kind !== 'before-restore' && has(copy, 'notes') && dayOf(copy) === today && !(atStart && partOnly(copy)))
}

/** The daily copies to keep, of a list with the newest first. */
export function dailyCopiesKept(copies: readonly StoredCopy[]): Set<string> {
  const byDay = new Map<string, StoredCopy>()
  for (const copy of copies) {
    const held = byDay.get(dayOf(copy))
    // Of one day the newest that holds everything, else the newest.
    if (!held || (partOnly(held) && !partOnly(copy))) byDay.set(dayOf(copy), copy)
  }
  const days = [...byDay.values()]
  const kept = days.slice(0, KEEP_DAYS)
  const weeks = new Set<string>()
  for (const copy of days.slice(KEEP_DAYS)) {
    const week = weekOf(dayOf(copy))
    if (weeks.has(week) || weeks.size >= KEEP_WEEKS) continue
    weeks.add(week)
    kept.push(copy)
  }
  // Q's stores come only from a start: with the app open for weeks, the last copy that has them stays.
  const whole = copies.find((copy) => has(copy, 'localStorage'))
  if (whole) kept.push(whole)
  return new Set(kept.map((copy) => copy.name))
}

const dailyCopies = (profile: string): StoredCopy[] => listCopies(profile).filter((copy) => copy.manifest.kind === 'daily')

function prune(profile: string): void {
  const copies = dailyCopies(profile)
  const kept = dailyCopiesKept(copies)
  for (const copy of copies) if (!kept.has(copy.name)) remove(copy.dir)
}

const sizeOfNotes = (profile: string): number => statSync(notesFile(profile)).size

/** What SQLite writes a copy into, and the files it may keep beside it. */
function clear(file: string): void {
  for (const suffix of ['', '-wal', '-shm', '-journal']) remove(file + suffix)
}

function needsRoom(profile: string, bytes: number): void {
  let free: number
  try {
    const disk = statfsSync(join(profile, 'library'))
    free = disk.bavail * disk.bsize
  } catch {
    return // Then the copy itself finds out.
  }
  if (free < bytes + SPARE_BYTES) throw new Error('The disk is nearly full.')
}

export interface DailyOptions {
  profile: string
  version: string
  build?: string
  now: number
}

function make(options: DailyOptions, running?: { notes: string }): DailyState {
  const { profile, version, build, now } = options
  const last = dailyCopies(profile).find((copy) => has(copy, 'localStorage')) ?? null
  // Once a week all of it is copied afresh, so one bad spot on the disk is never in every copy.
  const previous = last && daysBetween(weekOf(dayOf(last)), weekOf(tradeDay(now))) === 0 ? last : null
  makeCopy({ profile, kind: 'daily', from: version, to: version, build, now, limitBytes: DAILY_LIMIT_BYTES, previous, running, check: checkNotesFile })
  try {
    prune(profile)
    finishForgettingKey(profile)
  } catch {
    // Older copies stay until the next one.
  }
  return { state: 'made' }
}

/** At a start, before anything of his is open. Never throws. */
export function dailyCopyAtStart(options: DailyOptions): DailyState {
  try {
    if (!dailyCopyDue(options.profile, options.now, true)) return { state: 'none' }
    needsRoom(options.profile, sizeOfNotes(options.profile))
    return make(options)
  } catch (error) {
    return { state: 'failed', error: copyError(error) }
  }
}

/** While the app runs. `writeOut` has SQLite write the notes to a file (db.ts `copyTo`). Never throws. */
export async function dailyCopyRunning(options: DailyOptions, writeOut: (file: string) => Promise<void>): Promise<DailyState> {
  const scratch = join(backupDirOf(options.profile), WRITING)
  try {
    if (!dailyCopyDue(options.profile, options.now, false)) return { state: 'none' }
    needsRoom(options.profile, sizeOfNotes(options.profile))
    mkdirSync(backupDirOf(options.profile), { recursive: true })
    clear(scratch)
    await writeOut(scratch)
    return make(options, { notes: scratch })
  } catch (error) {
    return { state: 'failed', error: copyError(error) }
  } finally {
    try {
      clear(scratch)
    } catch {
      // Cleared before the next one.
    }
  }
}

/**
 * Whether a copy in this backups folder still shows a picture (by its id): its file stays while the
 * copy is kept. And every picture stays while a damaged notes file is there (recover.ts): a note
 * that could not be read may be the one that shows it.
 */
export function neededPictures(backups: string): (id: string) => boolean {
  if (setAside(backups)) return () => true
  const needed = new Set<string>()
  for (const copy of listCopiesIn(backups)) {
    try {
      const db = openToRead(notesFileIn(copy))
      try {
        for (const row of db.prepare('SELECT id FROM attachments').all() as Array<{ id: unknown }>) needed.add(String(row.id))
      } finally {
        db.close()
      }
    } catch {
      // A copy nothing can read shows no picture either.
    }
  }
  return (id) => needed.has(id)
}

const setAside = (backups: string): boolean => {
  try {
    return readdirSync(backups).some((name) => name.startsWith(DAMAGED_PREFIX))
  } catch {
    return false
  }
}
