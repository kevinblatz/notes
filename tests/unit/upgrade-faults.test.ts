/**
 * The upgrade copy and its restore when the disk or another program gets in the way: a file a
 * virus scan or the search indexer holds, a full disk, a record Windows will not let be replaced.
 * node:fs is wrapped here so a test can make one rename, removal or write fail the way Windows
 * makes it fail, and the pauses between tries take no time. Everything runs on made-up profiles
 * (tests/unit/upgrade-seed.ts).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { systemName } from '@shared/platform'

/** What to make fail: return an error code ("EPERM") to fail that call, or null to let it run. */
const faults = vi.hoisted(() => ({
  rename: null as null | ((from: string, to: string) => string | null),
  remove: null as null | ((path: string) => string | null),
  /** Bytes the disk can still take, written through writeSync (every copy is). */
  room: Infinity
}))

vi.mock('node:fs', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs')>()
  const refuse = (code: string, what: string): never => {
    throw Object.assign(new Error(`${code}: ${what}`), { code })
  }
  return {
    ...actual,
    renameSync: (from: string, to: string) => {
      const code = faults.rename?.(String(from), String(to))
      if (code) refuse(code, `rename '${from}' -> '${to}'`)
      return actual.renameSync(from, to)
    },
    rmSync: (path: string, options?: Parameters<typeof actual.rmSync>[1]) => {
      const code = actual.existsSync(path) ? faults.remove?.(String(path)) : null
      if (code) refuse(code, `unlink '${path}'`)
      return actual.rmSync(path, options)
    },
    writeSync: (...args: Parameters<typeof actual.writeSync>) => {
      const [, buffer, offset, length] = args as unknown as [number, Buffer, number | undefined, number | undefined]
      const size = typeof length === 'number' ? length : buffer.length - (offset ?? 0)
      if (size > faults.room) refuse('ENOSPC', 'no space left on device, write')
      faults.room -= size
      return (actual.writeSync as (...a: unknown[]) => number)(...args)
    }
  }
})

import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import {
  backupDirOf,
  listCopies,
  prepareProfile,
  readLastRun,
  requestRestore,
  RESTORE_REQUEST_FILE,
  restoreHalfDone
} from '../../src/main/store/upgradeCopy'
import { cleanupTempDirs, tempDir, text } from './helpers'
import { filesOf, NOTE_PLAN, runOlderVersion, runThisVersion, seedProfile, STORE_PARTS, T0 } from './upgrade-seed'

const DAY = 86_400_000
/** The pauses the code waited, in ms (each try again after a held file waits one). */
let waits: number[] = []

type Wait = (array: Int32Array, index: number, value: number, timeout?: number) => 'ok' | 'not-equal' | 'timed-out'

beforeEach(() => {
  waits = []
  const wait = Atomics.wait.bind(Atomics) as Wait
  // The code pauses on a one-slot buffer of its own; any other wait runs as usual.
  const instant: Wait = (array, index, value, timeout) => {
    if (array.length !== 1 || typeof timeout !== 'number') return wait(array, index, value, timeout)
    waits.push(timeout)
    return 'timed-out'
  }
  vi.spyOn(Atomics, 'wait').mockImplementation(instant as typeof Atomics.wait)
})

afterEach(() => {
  faults.rename = null
  faults.remove = null
  faults.room = Infinity
  vi.restoreAllMocks()
  cleanupTempDirs()
})

const request = (profile: string): { state: string; told: boolean; attempts: number } =>
  JSON.parse(readFileSync(join(backupDirOf(profile), RESTORE_REQUEST_FILE), 'utf8')) as { state: string; told: boolean; attempts: number }
const besideStores = (profile: string): string[] => [...readdirSync(profile), ...readdirSync(join(profile, 'library'))].filter((name) => name.includes('.tn-')).sort()
const titleIn = (dir: string, id: string): string | null => {
  const db = new DatabaseSync(join(dir, 'library', 'notes.db'), { readOnly: true })
  try {
    return (db.prepare('SELECT title FROM notes WHERE id = ?').get(id) as { title: string } | undefined)?.title ?? null
  } finally {
    db.close()
  }
}

/** A 0.8.1 profile upgraded to 0.9.0, a note written in 0.9.0, and a restore of the update's copy asked for. */
function restoreAsked(): { profile: string; name: string; atCopy: Record<string, string>; live: Record<string, string> } {
  const profile = tempDir()
  seedProfile(profile, '0.8.1')
  const atCopy = filesOf(profile, STORE_PARTS)
  const name = (prepareProfile({ profile, version: '0.9.0', now: T0 }).atStart as { name: string }).name
  runThisVersion(profile, '0.9.0', (library) => void library.createNote({ id: 'note-after-00000010', title: 'Written after the update', content: text('after'), tags: [], placement: { kind: 'row', index: 0 } }), T0 + DAY)
  writeFileSync(join(profile, 'Local Storage', 'leveldb', '000003.log'), 'changed after the update')
  requestRestore(profile, name, T0 + 2 * DAY)
  return { profile, name, atCopy, live: filesOf(profile, STORE_PARTS) }
}

describe('a restore that stops halfway', () => {
  const notes = (profile: string): string => join(profile, 'library', 'notes.db')
  /** Held files, as a virus scan holds what was just written, for as long as the test says. */
  const holds = {
    'notes.db cannot go in, nor back': (profile: string) => {
      faults.rename = (from, to) => (to === notes(profile) && (from === `${notes(profile)}.tn-new` || from === `${notes(profile)}.tn-old`) ? 'EPERM' : null)
    },
    'Local Storage cannot go in, and the notes.db just put in cannot be taken out': (profile: string) => {
      const local = join(profile, 'Local Storage')
      faults.rename = (from, to) => (from === `${local}.tn-new` && to === local ? 'EPERM' : null)
      faults.remove = (path) => (path === notes(profile) ? 'EBUSY' : null)
    }
  } as const

  for (const [held, hold] of Object.entries(holds)) {
    it(`stays written down and opens nothing until a start has put it back (${held})`, () => {
      const { profile, name, atCopy, live } = restoreAsked()
      hold(profile)
      const report = prepareProfile({ profile, version: '0.9.0', now: T0 + 2 * DAY })
      // Part of the profile is the copy's and part his: the app must not open it (index.ts asks Try again or Quit).
      expect(report.halfway).toBe(true)
      expect(report.atStart).toEqual({ state: 'none' })
      expect(report.restore).toMatchObject({ ok: false, name, error: expect.stringMatching(/^The restore stopped halfway \(.+\), and what it changed could not all be put back yet\.$/) })
      expect(restoreHalfDone(profile)).toBe(true)
      expect(request(profile).state).toBe('swapping')
      // The undo was tried again after a pause of a second, then three, before giving up for now.
      expect(waits.filter((ms) => ms >= 1000)).toEqual([1000, 3000])
      // Nothing else: no version written down anew, no copy.
      expect(readLastRun(profile)).toBe('0.9.0')
      expect(listCopies(profile).filter((copy) => copy.manifest.kind === 'upgrade').map((copy) => copy.name)).toEqual([name])

      // A new restore cannot be asked for over it: the record of what was swapped is what puts it back.
      expect(() => requestRestore(profile, name, T0 + 2 * DAY)).toThrow('An earlier restore is still half done')
      expect(request(profile).state).toBe('swapping')
      // Try again while the file is still held: still nothing opened.
      expect(prepareProfile({ profile, version: '0.9.0', now: T0 + 2 * DAY + 60_000 })).toMatchObject({ halfway: true, atStart: { state: 'none' } })

      // The hold lets go. The next start puts everything back, then does the restore he asked for.
      faults.rename = null
      faults.remove = null
      const next = prepareProfile({ profile, version: '0.9.0', now: T0 + 3 * DAY })
      expect(next).toMatchObject({ halfway: false, atStart: { state: 'none' }, restore: { ok: true, name } })
      expect(filesOf(profile, STORE_PARTS)).toEqual(atCopy)
      expect(besideStores(profile)).toEqual([])
      expect(existsSync(join(backupDirOf(profile), RESTORE_REQUEST_FILE))).toBe(false)
      // What he had just before is in the copy made before it, the note written after the update with it.
      const safety = join(backupDirOf(profile), (next.restore as { safety: string }).safety)
      expect(filesOf(safety, STORE_PARTS)).toEqual(live)
      expect(titleIn(safety, 'note-after-00000010')).toBe('Written after the update')
      expect(titleIn(profile, NOTE_PLAN)).toBe('Made-up Monday plan')
    })
  }

  it('a file held for a moment only: the undo waits for it, and everything is as it was', () => {
    const { profile, name, live } = restoreAsked()
    const file = notes(profile)
    // The copy's notes.db cannot go in; the undo cannot put his back at first (21 tries, the first round), then can.
    let refused = 0
    faults.rename = (from, to) => {
      if (to !== file) return null
      if (from === `${file}.tn-new`) return 'EPERM'
      return from === `${file}.tn-old` && refused++ < 21 ? 'EPERM' : null
    }
    const report = prepareProfile({ profile, version: '0.9.0', now: T0 + 2 * DAY })
    expect(report.halfway).toBe(false)
    expect(report.restore).toEqual({ ok: false, name, error: `The restore could not be finished (${systemName(process.platform)} did not allow the copy to be written in the notes folder). Everything is as it was before it.` })
    expect(waits.filter((ms) => ms >= 1000)).toEqual([1000])
    expect(filesOf(profile, STORE_PARTS)).toEqual(live)
    expect(besideStores(profile)).toEqual([])
    expect(existsSync(join(backupDirOf(profile), RESTORE_REQUEST_FILE))).toBe(false)
  })
})

describe('a restore whose tidying is put off', () => {
  it('is done, and said so once; the next start tidies without saying it again', () => {
    const { profile, name, atCopy } = restoreAsked()
    const aside = join(profile, 'Local Storage.tn-old')
    // Every swap goes in; then what was swapped out cannot be removed yet (a scan still reads it).
    faults.remove = (path) => (path === aside ? 'EPERM' : null)
    const report = prepareProfile({ profile, version: '0.9.0', now: T0 + 2 * DAY })
    expect(report.halfway).toBe(false)
    expect(report.restore).toMatchObject({ ok: true, name, kept: [] })
    const safety = (report.restore as { safety: string }).safety
    expect(filesOf(profile, STORE_PARTS)).toEqual(atCopy)
    expect(existsSync(aside)).toBe(true)
    expect(request(profile)).toMatchObject({ state: 'swapped', told: true })
    // And the copy of what was there is kept, the note written after the update in it.
    expect(titleIn(join(backupDirOf(profile), safety), 'note-after-00000010')).toBe('Written after the update')

    faults.remove = null
    runThisVersion(profile, '0.9.0', () => undefined, T0 + 2 * DAY)
    const next = prepareProfile({ profile, version: '0.9.0', now: T0 + 3 * DAY })
    expect(next).toEqual({ atStart: { state: 'none' }, restore: null, halfway: false })
    expect(besideStores(profile)).toEqual([])
    expect(existsSync(join(backupDirOf(profile), RESTORE_REQUEST_FILE))).toBe(false)
    expect(filesOf(profile, ['Local Storage', 'IndexedDB', 'q-provider.json', 'trade-videos.sqlite'])).toEqual(
      Object.fromEntries(Object.entries(atCopy).filter(([path]) => path !== 'library/notes.db'))
    )
  })

  it('with only tidying left, a run of an older version in between is still seen, and copied first', () => {
    const { profile, name } = restoreAsked()
    faults.remove = (path) => (path === join(profile, 'Local Storage.tn-old') ? 'EPERM' : null)
    expect(prepareProfile({ profile, version: '0.9.0', now: T0 + 2 * DAY }).restore).toMatchObject({ ok: true, name })
    // The restored notes open in 0.9.0, which quits; the file is still held. Then he goes back to 0.8.1 for a day.
    runThisVersion(profile, '0.9.0', () => undefined, T0 + 2 * DAY)
    runOlderVersion(profile, (library) => void library.createNote({ id: 'note-in-081-000002', title: 'Written in 0.8.1 again', content: text('x'), tags: [], placement: { kind: 'row', index: 0 } }), T0 + 3 * DAY)
    faults.remove = null
    const next = prepareProfile({ profile, version: '0.9.0', now: T0 + 4 * DAY })
    expect(next).toMatchObject({ halfway: false, restore: null, atStart: { state: 'made', occasion: 'returned' } })
    expect(titleIn(join(backupDirOf(profile), (next.atStart as { name: string }).name), 'note-in-081-000002')).toBe('Written in 0.8.1 again')
    expect(besideStores(profile)).toEqual([])
  })
})

describe('a copy a kill cut short', () => {
  it('is cleared before the next copy is made, even one that then fails, so its room is free for the copy', () => {
    const profile = tempDir()
    seedProfile(profile, '0.8.1')
    // The first start of 0.9.0 was ended part way through its copy (no window yet: it looked hung).
    const leftover = join(backupDirOf(profile), 'upgrade-before-0.9.0-to-0.9.0-2026-12-11_150000.partial')
    mkdirSync(join(leftover, 'IndexedDB', 'file__0.indexeddb.leveldb'), { recursive: true })
    writeFileSync(join(leftover, 'IndexedDB', 'file__0.indexeddb.leveldb', '000005.ldb'), Buffer.alloc(300_000, 1))
    // A folder of his own with a name like that is not one of ours, and stays.
    mkdirSync(join(backupDirOf(profile), 'my notes.partial'))

    faults.room = 20_000
    const full = prepareProfile({ profile, version: '0.9.0', now: T0 })
    expect(full.atStart).toEqual({ state: 'failed', from: null, to: '0.9.0', error: 'The disk is full.' })
    expect(readdirSync(backupDirOf(profile)).sort()).toEqual(['my notes.partial'])
    expect(readLastRun(profile)).toBeNull()

    faults.room = Infinity
    const made = prepareProfile({ profile, version: '0.9.0', now: T0 + 60_000 })
    expect(made.atStart).toMatchObject({ state: 'made', from: null, to: '0.9.0' })
    expect(readdirSync(backupDirOf(profile)).sort()).toEqual(['my notes.partial', (made.atStart as { name: string }).name].sort())
  })
})

describe('a version record Windows will not let be replaced', () => {
  it('every start copies again, and the copy of the notes as 0.8.1 left them is never the one to go', () => {
    const profile = tempDir()
    seedProfile(profile, '0.8.1')
    // A read-only mark, or a program holding the file: nothing can be renamed over it.
    writeFileSync(join(profile, 'last-run-version.json'), 'held')
    faults.rename = (_from, to) => (to === join(profile, 'last-run-version.json') ? 'EPERM' : null)
    const made: string[] = []
    for (let start = 0; start < 4; start++) {
      const report = prepareProfile({ profile, version: '0.9.0', now: T0 + start * DAY })
      expect(report.atStart, `start ${start + 1}`).toMatchObject({ state: 'made', from: null, occasion: 'first' })
      expect(readLastRun(profile)).toBeNull()
      made.push((report.atStart as { name: string }).name)
      runThisVersion(profile, '0.9.0', (library) => void library.createNote({ id: `note-run-${start}-000000`, title: `Run ${start + 1} of 0.9.0`, content: text('x'), tags: [], placement: { kind: 'row', index: 0 } }), T0 + start * DAY + 1000)
    }
    // The newest two, and the first: the only one that holds the notes as 0.8.1 left them.
    expect(listCopies(profile).map((copy) => copy.name)).toEqual([made[3], made[2], made[0]])
    expect(titleIn(join(backupDirOf(profile), made[0]!), 'note-run-0-000000')).toBeNull()
    expect(titleIn(join(backupDirOf(profile), made[0]!), NOTE_PLAN)).toBe('Made-up Monday plan')
  })
})
