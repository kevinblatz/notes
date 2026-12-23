/**
 * The upgrade safety copy (src/main/store/upgradeCopy.ts): when it is made, what it holds, how
 * many are kept, what a size limit and a failure do, and the restore with its undo. Everything
 * runs on made-up profiles (tests/unit/upgrade-seed.ts).
 */
import { afterEach, describe, expect, it } from 'vitest'
import { chmodSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { BackupReader, exportBackup, importBackup } from '../../src/main/store/backup'
import { Library } from '../../src/main/store/library'
import { calendarsOf } from '@shared/trades/book'
import { inNoFigure, isSaidOnly } from '@shared/trades/math'
import { sanitizeEntryData } from '@shared/trades/sanitize'
import type { Entry } from '@shared/trades/types'
import { cloudKeptLine, copyTitle, forgottenWordsLine, restoreWarning, startNotice, typedSaidLine, type UpgradeCopyItem } from '@shared/upgrade'
import {
  backupDirOf,
  cancelRestore,
  checkCopy,
  cloudKept,
  countMissingPictures,
  describeCopy,
  FOLDER_LIMIT_BYTES,
  KEEP_COPIES,
  LAST_RUN_FILE,
  listCopies,
  makeCopy,
  markClosed,
  prepareProfile,
  readLastRun,
  requestRestore,
  RESTORE_REQUEST_FILE,
  startedWithoutCopy,
  type CopyManifest
} from '../../src/main/store/upgradeCopy'
import { cleanupTempDirs, tempDir, text } from './helpers'
import { filesOf, NOTE_PLAN, PROVIDER_081, runOlderVersion, runThisVersion, seedProfile, SEGMENTS, STORE_PARTS, T0 } from './upgrade-seed'

afterEach(cleanupTempDirs)

const sha = (path: string): string => createHash('sha256').update(readFileSync(path)).digest('hex')
const manifestOf = (dir: string): CopyManifest => JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8')) as CopyManifest
const copiesIn = (profile: string): string[] => readdirSync(backupDirOf(profile)).filter((name) => name.startsWith('upgrade-') || name.startsWith('before-restore-')).sort()
const DAY = 86_400_000

describe('when the copy is made', () => {
  it('a new profile has nothing to copy: the version is written down and nothing else', () => {
    const profile = tempDir()
    const report = prepareProfile({ profile, version: '0.9.0', now: T0 })
    expect(report).toEqual({ atStart: { state: 'none' }, restore: null, halfway: false })
    expect(readLastRun(profile)).toBe('0.9.0')
    expect(existsSync(join(profile, 'library'))).toBe(false)
    // Started again, as every desktop test does: still nothing.
    expect(prepareProfile({ profile, version: '0.9.0', now: T0 + 1000 }).atStart).toEqual({ state: 'none' })
    expect(readdirSync(profile)).toEqual([LAST_RUN_FILE])
  })

  it('a 0.8.1 profile (no version written down) is copied before anything else, as "before 0.9.0"', () => {
    const profile = tempDir()
    seedProfile(profile, '0.8.1')
    const before = filesOf(profile, STORE_PARTS)
    const report = prepareProfile({ profile, version: '0.9.0', now: T0 + DAY })
    expect(report.atStart).toMatchObject({ state: 'made', from: null, to: '0.9.0', occasion: 'first', skipped: [] })
    const name = (report.atStart as { name: string }).name
    expect(name).toMatch(/^upgrade-before-0\.9\.0-to-0\.9\.0-\d{4}-\d{2}-\d{2}_\d{6}$/)
    expect(startNotice(report.atStart)).toEqual({ text: 'Before starting 0.9.0, Trading Notes made a safety copy of your notes, journal and Q data.', error: false })
    expect(readLastRun(profile)).toBe('0.9.0')

    // The copy holds every file of every store, byte for byte, laid out as in the profile.
    const dir = join(backupDirOf(profile), name)
    const copied = filesOf(dir, STORE_PARTS)
    expect(copied).toEqual(before)
    // And the profile itself was not changed by the copy.
    expect(filesOf(profile, STORE_PARTS)).toEqual(before)

    const manifest = manifestOf(dir)
    expect(manifest).toMatchObject({ format: 'trading-notes-upgrade-copy', formatVersion: 1, kind: 'upgrade', from: null, to: '0.9.0', createdAt: T0 + DAY, limitBytes: FOLDER_LIMIT_BYTES })
    expect(manifest.items.map((item) => [item.id, item.state])).toEqual([
      ['notes', 'copied'],
      ['localStorage', 'copied'],
      ['indexedDB', 'copied'],
      ['provider', 'copied'],
      ['videoLinks', 'copied'],
      ['replayFolder', 'absent']
    ])
    // Every file with its size and SHA-256, matching the bytes in the copy.
    expect(manifest.files.map((file) => file.path).sort()).toEqual(Object.keys(before).sort())
    for (const file of manifest.files) {
      expect(file.sha256, file.path).toBe(before[file.path])
      expect(readFileSync(join(dir, ...file.path.split('/'))).length, file.path).toBe(file.bytes)
    }
    // The replay videos are listed by name and size, never copied.
    expect(manifest.recordings).toMatchObject({ folder: join(profile, 'Q Replays'), count: 2, bytes: 4000 })
    expect(manifest.recordings.files).toEqual([
      { name: SEGMENTS[0], bytes: 3000 },
      { name: SEGMENTS[1], bytes: 1000 }
    ])
    expect(existsSync(join(dir, 'Q Replays'))).toBe(false)
    // The screenshots stay where they are and are counted.
    expect(manifest.pictures).toMatchObject({ folder: 'library/attachments', files: 1 })
    expect(existsSync(join(dir, 'library', 'attachments'))).toBe(false)
    // And a READ ME that says how to put it back by hand: what is in the way is moved aside, never deleted.
    const readMe = readFileSync(join(dir, 'READ ME.txt'), 'utf8')
    expect(readMe).toContain('the first time version 0.9.0 started')
    expect(readMe).toContain('one from before 0.9.0, which did not record its number')
    expect(readMe).toContain(
      '3. Make a new folder there, for example "before restore", and move into it whichever of these are there: "library\\notes.db", "library\\notes.db-wal", "library\\notes.db-shm", "library\\notes.db-journal", "Local Storage", "IndexedDB", "q-provider.json", "trade-videos.sqlite", "trade-videos.sqlite-wal", "trade-videos.sqlite-shm", "trade-videos.sqlite-journal". Nothing is deleted, so you can go back.\r\n4. Copy everything in this folder except manifest.json and this file into the profile folder.\r\n5. Start Trading Notes.'.replaceAll('\\', process.platform === 'darwin' ? '/' : '\\')
    )
    expect(readMe).toContain('Settings, Backup and import')
    expect(readMe).not.toContain('Leave "')

    // Settings shows it.
    const [listed] = listCopies(profile).map(describeCopy)
    expect(listed).toMatchObject({ name, kind: 'upgrade', from: null, to: '0.9.0', pictures: { files: 1 }, recordings: { files: 2, bytes: 4000 } })
    expect(listed!.bytes).toBe(manifest.files.reduce((sum, file) => sum + file.bytes, 0))

    // 0.9.0 runs (and is not quit cleanly: no stamp to go by). The next start of the same version
    // makes no other copy: the session row says 0.9.0 opened the notes last.
    runThisVersion(profile, '0.9.0')
    expect(prepareProfile({ profile, version: '0.9.0', now: T0 + 2 * DAY }).atStart).toEqual({ state: 'none' })
    expect(copiesIn(profile)).toEqual([name])
  })

  it('names the version before when it was written down, and copies again on the next version', () => {
    const profile = tempDir()
    seedProfile(profile, '0.6.1')
    writeFileSync(join(profile, LAST_RUN_FILE), JSON.stringify({ version: '0.9.0', at: T0 }))
    runThisVersion(profile, '0.9.0')
    const report = prepareProfile({ profile, version: '0.9.1', now: T0 + DAY })
    expect(report.atStart).toMatchObject({ state: 'made', from: '0.9.0', to: '0.9.1' })
    expect((report.atStart as { name: string }).name).toMatch(/^upgrade-0\.9\.0-to-0\.9\.1-/)
    expect(readLastRun(profile)).toBe('0.9.1')
  })

  it('1.0.0 on a profile 0.9.0 left, which wrote no build down, copies first; a start of the same build later does not', () => {
    const profile = tempDir()
    seedProfile(profile, '0.6.1')
    writeFileSync(join(profile, LAST_RUN_FILE), JSON.stringify({ version: '0.9.0', at: T0 }))
    runThisVersion(profile, '0.9.0')
    const before = filesOf(profile, STORE_PARTS)
    const report = prepareProfile({ profile, version: '1.0.0', build: '131-4ff8f37', now: T0 + DAY })
    expect(report.atStart).toMatchObject({ state: 'made', from: '0.9.0', to: '1.0.0', occasion: 'first' })
    expect(filesOf(join(backupDirOf(profile), copiesIn(profile)[0]!), STORE_PARTS)).toEqual(before)
    runThisVersion(profile, '1.0.0')
    expect(prepareProfile({ profile, version: '1.0.0', build: '131-4ff8f37', now: T0 + 2 * DAY }).atStart).toEqual({ state: 'none' })
    expect(copiesIn(profile)).toHaveLength(1)
  })

  it('copies again for another build of the same version, and for one that was not written down', () => {
    const profile = tempDir()
    seedProfile(profile, '0.6.1')
    const start = (build: string | undefined, day: number) => {
      const report = prepareProfile({ profile, version: '1.0.0', build, now: T0 + day * DAY })
      runThisVersion(profile, '1.0.0')
      markClosed(profile, '1.0.0', report)
      return report.atStart
    }
    expect(start(undefined, 1)).toMatchObject({ state: 'made', from: null })
    const second = start('131-4ff8f37', 2)
    expect(second).toMatchObject({ state: 'made', from: '1.0.0', to: '1.0.0', occasion: 'first' })
    expect(startNotice(second)).toEqual({ text: 'Before starting 1.0.0, Trading Notes made a safety copy of your notes, journal and Q data.', error: false })
    const [copy] = listCopies(profile)
    expect(copyTitle(describeCopy(copy!))).toBe('an earlier 1.0.0 → 1.0.0')
    expect(copy!.manifest.build).toBe('131-4ff8f37')
    expect(readFileSync(join(copy!.dir, 'READ ME.txt'), 'utf8')).toContain('The version before it: an earlier build of 1.0.0.')
    // A clean quit keeps the build in the record: the next start of it copies nothing.
    expect(start('131-4ff8f37', 3)).toEqual({ state: 'none' })
    // Each build is an update of its own.
    expect(start('140-abcdef0', 4)).toMatchObject({ state: 'made' })
    expect(copiesIn(profile)).toHaveLength(3)
  })

  it('treats a damaged version file as one from before, and copies', () => {
    const profile = tempDir()
    seedProfile(profile, '0.6.1')
    writeFileSync(join(profile, LAST_RUN_FILE), '{ not json')
    expect(prepareProfile({ profile, version: '0.9.0', now: T0 }).atStart).toMatchObject({ state: 'made', from: null })
  })

  it('folds what the write-ahead file holds into the copied notes.db (a start after a crash)', () => {
    const profile = tempDir()
    seedProfile(profile, '0.6.1')
    // A crash: rows committed to the write-ahead file and never checkpointed. The connection is
    // left open while its files are taken, as a power cut would leave them.
    const live = join(profile, 'library', 'notes.db')
    const writer = new DatabaseSync(live)
    writer.exec('PRAGMA journal_mode = WAL; PRAGMA wal_autocheckpoint = 0;')
    writer
      .prepare(`INSERT INTO notes (id, title, content_json, plain_text, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)`)
      .run('note-wal-00000009', 'Written just before the crash', JSON.stringify(text('only in the WAL')), 'only in the WAL', T0, T0)
    const crashed = tempDir()
    mkdirSync(join(crashed, 'library'), { recursive: true })
    for (const suffix of ['', '-wal']) writeFileSync(join(crashed, 'library', `notes.db${suffix}`), readFileSync(live + suffix))
    writer.close()
    expect(readFileSync(join(crashed, 'library', 'notes.db-wal')).length).toBeGreaterThan(0)
    const untouched = filesOf(crashed, ['library'])

    const report = prepareProfile({ profile: crashed, version: '0.9.0', now: T0 })
    const dir = join(backupDirOf(crashed), (report.atStart as { name: string }).name)
    expect(manifestOf(dir).files.map((file) => file.path)).toEqual(['library/notes.db'])
    // The copied file alone, with no write-ahead file beside it, holds the row.
    const copy = new DatabaseSync(join(dir, 'library', 'notes.db'), { readOnly: true })
    expect(copy.prepare(`SELECT title FROM notes WHERE id = 'note-wal-00000009'`).get()).toEqual({ title: 'Written just before the crash' })
    copy.close()
    // His files are as the crash left them, write-ahead file and all; the app opens them next.
    expect(filesOf(crashed, ['library/notes.db', 'library/notes.db-wal'])).toEqual(untouched)
    expect(readdirSync(dir).sort()).toEqual(['READ ME.txt', 'library', 'manifest.json'])
  })

  it('a database file it cannot open is still copied exactly, with its write-ahead file', () => {
    const profile = tempDir()
    mkdirSync(join(profile, 'library'), { recursive: true })
    writeFileSync(join(profile, 'library', 'notes.db'), 'not a database at all')
    writeFileSync(join(profile, 'library', 'notes.db-wal'), 'and its write-ahead file')
    // A start says so and copies nothing (recover.test.ts); the copy before a restore still takes it as it is.
    expect(prepareProfile({ profile, version: '0.9.0', now: T0 })).toMatchObject({ atStart: { state: 'none' }, damage: 'damaged' })
    const { dir } = makeCopy({ profile, kind: 'before-restore', from: '0.9.0', to: '0.9.0', now: T0 })
    const manifest = manifestOf(dir)
    expect(manifest.files.map((file) => file.path)).toEqual(['library/notes.db', 'library/notes.db-wal'])
    expect(manifest.items[0]).toMatchObject({ id: 'notes', state: 'copied', files: 2, note: expect.stringContaining('copied exactly as it is') })
    expect(readFileSync(join(dir, 'library', 'notes.db'), 'utf8')).toBe('not a database at all')
    expect(readFileSync(join(dir, 'library', 'notes.db-wal'), 'utf8')).toBe('and its write-ahead file')
    // His own files were only read: SQLite deletes the write-ahead file beside a file it cannot
    // read as a database when it closes it, so the copy never opens his.
    expect(readFileSync(join(profile, 'library', 'notes.db-wal'), 'utf8')).toBe('and its write-ahead file')
    expect(readdirSync(join(profile, 'library')).sort()).toEqual(['backups', 'notes.db', 'notes.db-wal'])
    expect(readdirSync(dir).sort()).toEqual(['READ ME.txt', 'library', 'manifest.json'])
  })

  it('a folder over the size limit is left in place and named in the manifest; notes.db is always copied', () => {
    const profile = tempDir()
    seedProfile(profile, '0.8.1')
    const indexed = filesOf(profile, ['IndexedDB'])
    const report = prepareProfile({ profile, version: '0.9.0', now: T0, limitBytes: 3000 })
    expect(report.atStart).toMatchObject({ state: 'made', skipped: ['indexedDB'] })
    const dir = join(backupDirOf(profile), (report.atStart as { name: string }).name)
    const manifest = manifestOf(dir)
    const item = manifest.items.find((entry) => entry.id === 'indexedDB')!
    expect(item).toMatchObject({ state: 'skipped', files: 7 })
    expect(item.bytes).toBeGreaterThan(4096)
    expect(item.note).toMatch(/^Not copied: at \d+ KB it is over the 3 KB a copy made at start-up may take\. It is still in place, unchanged\.$/)
    expect(manifest.items.find((entry) => entry.id === 'localStorage')).toMatchObject({ state: 'copied' })
    expect(existsSync(join(dir, 'IndexedDB'))).toBe(false)
    expect(manifest.files.some((file) => file.path.startsWith('IndexedDB/'))).toBe(false)
    // In place, unchanged.
    expect(filesOf(profile, ['IndexedDB'])).toEqual(indexed)
    // notes.db is bigger than the limit too, and copied all the same.
    expect(manifest.items.find((entry) => entry.id === 'notes')).toMatchObject({ state: 'copied' })
    expect(manifest.files.find((file) => file.path === 'library/notes.db')!.bytes).toBeGreaterThan(3000)
    // Settings says so, and so does the line shown once the window loads.
    expect(describeCopy(listCopies(profile)[0]!).items.find((entry) => entry.id === 'indexedDB')).toMatchObject({ state: 'skipped', note: item.note })
    expect(startNotice(report.atStart)).toEqual({
      text: 'Before starting 0.9.0, Trading Notes made a safety copy of your notes, journal and Q data. Not in it, because it was too big to copy at start-up: the IndexedDB folder (what you told Q at the chart, chart frames and saved prices). It stays where it is, unchanged.',
      error: false
    })
    // The steps by hand leave the folder the copy does not hold where it is.
    const readMe = readFileSync(join(dir, 'READ ME.txt'), 'utf8')
    expect(readMe).toContain('- IndexedDB: what you told Q at the chart, chart frames and saved prices. Not copied: at')
    expect(readMe).toContain('"Local Storage", "q-provider.json"')
    expect(readMe).not.toContain('"IndexedDB",')
    expect(readMe).toContain('4. Leave "IndexedDB" where it is: this copy does not hold it.\r\n5. Copy everything')
  })

  it('a copy that cannot be made leaves nothing behind, keeps the old version written down, and is tried again', () => {
    const profile = tempDir()
    seedProfile(profile, '0.6.1')
    rmSync(backupDirOf(profile), { recursive: true, force: true })
    writeFileSync(backupDirOf(profile), 'a file where the backups folder has to be')
    const failed = prepareProfile({ profile, version: '0.9.0', now: T0 })
    expect(failed.atStart).toEqual({ state: 'failed', from: null, to: '0.9.0', error: 'Something that is not a folder is in the way of the backups folder.' })
    expect(readLastRun(profile)).toBeNull()
    expect(startNotice(failed.atStart)).toEqual({
      text: 'The safety copy before 0.9.0 could not be made: Something that is not a folder is in the way of the backups folder. It is tried again at the next start.',
      error: true
    })
    // Quitting after "Start without the copy" writes nothing down either.
    markClosed(profile, '0.9.0', failed)
    expect(existsSync(join(profile, LAST_RUN_FILE))).toBe(false)

    rmSync(backupDirOf(profile))
    const again = prepareProfile({ profile, version: '0.9.0', now: T0 + 1000 })
    expect(again.atStart).toMatchObject({ state: 'made', from: null })
    expect(readLastRun(profile)).toBe('0.9.0')
    expect(readdirSync(backupDirOf(profile)).filter((name) => name.endsWith('.partial'))).toEqual([])
  })

  it('a copy cut short by a crash is never listed, and is cleared away by the next one', () => {
    const profile = tempDir()
    seedProfile(profile, '0.6.1')
    mkdirSync(join(backupDirOf(profile), 'upgrade-before-0.9.0-to-0.9.0-2026-12-11_090000.partial', 'library'), { recursive: true })
    expect(listCopies(profile)).toEqual([])
    prepareProfile({ profile, version: '0.9.0', now: T0 })
    expect(readdirSync(backupDirOf(profile)).filter((name) => name.endsWith('.partial'))).toEqual([])
    expect(listCopies(profile)).toHaveLength(1)
  })
})

describe('how many are kept', () => {
  it(`keeps the newest ${KEEP_COPIES} copies and never touches anything else in the backups folder`, () => {
    const profile = tempDir()
    seedProfile(profile, '0.6.1')
    const backups = backupDirOf(profile)
    mkdirSync(backups, { recursive: true })
    // What else lives there: the database's own copy before a migration, a restore's safety
    // backup, and a folder of his that only looks like ours.
    writeFileSync(join(backups, 'notes-schema-v1-1000.db'), 'older format')
    writeFileSync(join(backups, 'before-restore-2026-12-01_120000.tnbackup'), 'zip bytes')
    mkdirSync(join(backups, 'upgrade-notes-kept-by-hand'))
    writeFileSync(join(backups, 'upgrade-notes-kept-by-hand', 'mine.txt'), 'mine')

    const names: string[] = []
    const versions = ['0.9.0', '0.9.1', '0.9.2', '0.9.3', '0.9.4']
    versions.forEach((version, index) => {
      const report = prepareProfile({ profile, version, now: T0 + index * DAY })
      names.push((report.atStart as { name: string }).name)
      runThisVersion(profile, version)
    })
    expect(names[0]).toMatch(/^upgrade-before-0\.9\.0-to-0\.9\.0-/)
    expect(names[4]).toMatch(/^upgrade-0\.9\.3-to-0\.9\.4-/)
    expect(listCopies(profile).map((copy) => copy.name)).toEqual([names[4], names[3], names[2]])
    expect(readdirSync(backups).sort()).toEqual(
      ['before-restore-2026-12-01_120000.tnbackup', 'notes-schema-v1-1000.db', 'upgrade-notes-kept-by-hand', names[2], names[3], names[4]].sort()
    )
    expect(readFileSync(join(backups, 'upgrade-notes-kept-by-hand', 'mine.txt'), 'utf8')).toBe('mine')
  })

  it('goes by the order the copies were made in, not by the clock: one made while the PC clock was wrong is not the one to go', () => {
    const profile = tempDir()
    seedProfile(profile, '0.6.1')
    const at = (iso: string): number => Date.parse(iso)
    // 0.9.0, 0.9.1 and 0.9.2 on a right clock; 0.9.3 on a day the clock had reset to 2000; 0.9.4 once it was put right.
    const runs: Array<[string, number]> = [
      ['0.9.0', at('2026-12-15T15:00:00Z')],
      ['0.9.1', at('2027-01-15T15:00:00Z')],
      ['0.9.2', at('2027-02-15T15:00:00Z')],
      // Noon on that computer's own clock, which names the copy: in Tokyo the same moment is already another day's.
      ['0.9.3', new Date(2000, 0, 1, 12).getTime()],
      ['0.9.4', at('2027-04-15T15:00:00Z')]
    ]
    const made: string[] = []
    for (const [version, now] of runs) {
      made.push((prepareProfile({ profile, version, now }).atStart as { name: string }).name)
      runThisVersion(profile, version)
    }
    expect(made[3]).toMatch(/^upgrade-0\.9\.2-to-0\.9\.3-2000-01-01_/)
    // The three made last, newest first, the one from the wrong day among them.
    expect(listCopies(profile).map((copy) => copy.name)).toEqual([made[4], made[3], made[2]])
    expect(listCopies(profile).map((copy) => copy.manifest.seq)).toEqual([5, 4, 3])
  })

  it('two copies in the same second get their own names', () => {
    const profile = tempDir()
    seedProfile(profile, '0.6.1')
    const a = makeCopy({ profile, kind: 'upgrade', from: '0.9.0', to: '0.9.1', now: T0 })
    const b = makeCopy({ profile, kind: 'upgrade', from: '0.9.0', to: '0.9.1', now: T0 })
    expect(b.name).toBe(`${a.name}-2`)
  })
})

describe('what the copy may read', () => {
  it.skipIf(process.platform === 'win32')('keeps each file’s own permissions: Q’s key file and the video links stay his alone, in the copy and after a restore', () => {
    const profile = tempDir()
    seedProfile(profile, '0.8.1')
    // As qAi.ts writes the key file and TradeVideoStore leaves its database off Windows.
    chmodSync(join(profile, 'trade-videos.sqlite'), 0o600)
    const mode = (path: string): number => statSync(path).mode & 0o777
    expect(mode(join(profile, 'q-provider.json'))).toBe(0o600)
    const report = prepareProfile({ profile, version: '0.9.0', now: T0 })
    const dir = join(backupDirOf(profile), (report.atStart as { name: string }).name)
    expect(mode(join(dir, 'q-provider.json'))).toBe(0o600)
    expect(mode(join(dir, 'trade-videos.sqlite'))).toBe(0o600)
    // Ordinary files keep theirs too.
    expect(mode(join(dir, 'library', 'notes.db'))).toBe(mode(join(profile, 'library', 'notes.db')))
    runThisVersion(profile, '0.9.0')
    writeFileSync(join(profile, 'q-provider.json'), JSON.stringify({ provider: 'off', model: '', encrypted: '' }))
    requestRestore(profile, (report.atStart as { name: string }).name, T0 + DAY)
    const restored = prepareProfile({ profile, version: '0.9.0', now: T0 + DAY })
    expect(restored.restore).toMatchObject({ ok: true })
    expect(mode(join(profile, 'q-provider.json'))).toBe(0o600)
    expect(mode(join(profile, 'trade-videos.sqlite'))).toBe(0o600)
    // And the copy of what was there before the restore.
    const safety = join(backupDirOf(profile), (restored.restore as { safety: string }).safety)
    expect(mode(join(safety, 'q-provider.json'))).toBe(0o600)
  })
})

describe('restoring a copy', () => {
  /** A 0.8.1 profile upgraded to 0.9.0, then changed after the update. */
  function upgradedThenChanged(): { profile: string; name: string; atCopy: Record<string, string> } {
    const profile = tempDir()
    seedProfile(profile, '0.8.1')
    const atCopy = filesOf(profile, STORE_PARTS)
    const report = prepareProfile({ profile, version: '0.9.0', now: T0 + DAY })
    const name = (report.atStart as { name: string }).name
    // After the update: a note written, Q's memory changed, a new IndexedDB file, the AI engine
    // switched to Built-in, a replay folder chosen, and a write-ahead file left by a crash.
    runThisVersion(
      profile,
      '0.9.0',
      (library) => library.createNote({ id: 'note-after-00000010', title: 'Written after the update', content: text('after'), tags: [], placement: { kind: 'row', index: 0 } }),
      T0 + 2 * DAY
    )
    writeFileSync(join(profile, 'Local Storage', 'leveldb', '000003.log'), 'changed after the update')
    writeFileSync(join(profile, 'IndexedDB', 'file__0.indexeddb.leveldb', '000009.ldb'), 'new after the update')
    writeFileSync(join(profile, 'q-provider.json'), JSON.stringify({ provider: 'off', model: '', encrypted: '' }))
    writeFileSync(join(profile, 'q-replay-location.json'), JSON.stringify({ folder: join(profile, 'elsewhere', 'Q Replays') }))
    writeFileSync(join(profile, 'library', 'notes.db-shm'), 'stale index')
    return { profile, name, atCopy }
  }

  it('puts back exactly what the copy holds, and keeps what was there in a copy of its own', () => {
    const { profile, name, atCopy } = upgradedThenChanged()
    const changed = filesOf(profile, STORE_PARTS)
    const pictures = filesOf(profile, ['library/attachments'])
    requestRestore(profile, name, T0 + 3 * DAY)

    const report = prepareProfile({ profile, version: '0.9.0', now: T0 + 3 * DAY })
    expect(report.atStart).toEqual({ state: 'none' })
    expect(report.restore).toMatchObject({ ok: true, name, kept: [], missingPictures: 0 })
    const safety = (report.restore as { safety: string }).safety
    expect(safety).toMatch(/^before-restore-/)

    // Every store is byte for byte what the copy holds; q-replay-location.json, which the copy had
    // none of, is gone again; the stale shared-memory file is gone with the database it belonged to.
    expect(filesOf(profile, STORE_PARTS)).toEqual(atCopy)
    expect(existsSync(join(profile, 'q-replay-location.json'))).toBe(false)
    expect(existsSync(join(profile, 'library', 'notes.db-shm'))).toBe(false)
    // Nothing is left beside the stores, and the request is done.
    expect(readdirSync(profile).filter((entry) => entry.includes('.tn-'))).toEqual([])
    expect(readdirSync(join(profile, 'library')).filter((entry) => entry.includes('.tn-'))).toEqual([])
    expect(existsSync(join(backupDirOf(profile), RESTORE_REQUEST_FILE))).toBe(false)
    // The pictures and the videos were not touched.
    expect(filesOf(profile, ['library/attachments'])).toEqual(pictures)
    expect(readdirSync(join(profile, 'Q Replays')).sort()).toEqual(['.q-replay-storage-v1', ...SEGMENTS].sort())
    // The note written after the update is gone from the live notes...
    const library = new Library(join(profile, 'library'))
    expect(library.listLive().map((note) => note.id)).not.toContain('note-after-00000010')
    expect(library.listLive().map((note) => note.id)).toContain(NOTE_PLAN)
    library.close()

    // ...and in the copy of what was there, with everything else as it was before the restore.
    const before = join(backupDirOf(profile), safety)
    const kept = manifestOf(before)
    expect(kept).toMatchObject({ kind: 'before-restore', from: '0.9.0', to: '0.9.0', limitBytes: null })
    expect(kept.items.map((item) => [item.id, item.state])).toEqual([
      ['notes', 'copied'],
      ['localStorage', 'copied'],
      ['indexedDB', 'copied'],
      ['provider', 'copied'],
      ['videoLinks', 'copied'],
      ['replayFolder', 'copied']
    ])
    const keptFiles = filesOf(before, STORE_PARTS)
    for (const path of Object.keys(changed).filter((path) => path !== 'library/notes.db')) expect(keptFiles[path], path).toBe(changed[path])
    const old = new DatabaseSync(join(before, 'library', 'notes.db'), { readOnly: true })
    expect(old.prepare(`SELECT title FROM notes WHERE id = 'note-after-00000010'`).get()).toEqual({ title: 'Written after the update' })
    old.close()
    expect(listCopies(profile).map((copy) => copy.name)).toEqual([safety, name])
  })

  it('a restore can be undone by restoring the copy made just before it', () => {
    const { profile, name } = upgradedThenChanged()
    requestRestore(profile, name, T0 + 3 * DAY)
    const first = prepareProfile({ profile, version: '0.9.0', now: T0 + 3 * DAY })
    const safety = (first.restore as { safety: string }).safety
    const keptState = filesOf(join(backupDirOf(profile), safety), STORE_PARTS)

    // The start that restored runs on (it writes its name into the restored notes), then he undoes it.
    runThisVersion(profile, '0.9.0')
    const restoredState = filesOf(profile, STORE_PARTS)
    requestRestore(profile, safety, T0 + 4 * DAY)
    const undo = prepareProfile({ profile, version: '0.9.0', now: T0 + 4 * DAY })
    expect(undo.restore).toMatchObject({ ok: true, name: safety })
    expect(filesOf(profile, STORE_PARTS)).toEqual(keptState)
    const library = new Library(join(profile, 'library'))
    expect(library.listLive().map((note) => note.id)).toContain('note-after-00000010')
    library.close()
    // And that one too can be undone: the state the first restore made is kept again.
    const again = (undo.restore as { safety: string }).safety
    expect(filesOf(join(backupDirOf(profile), again), STORE_PARTS)).toEqual(restoredState)
  })

  it('a copy changed since it was made is refused and nothing is changed', () => {
    const { profile, name } = upgradedThenChanged()
    const changed = filesOf(profile, STORE_PARTS)
    const copied = join(backupDirOf(profile), name, 'Local Storage', 'leveldb', '000003.log')
    writeFileSync(copied, Buffer.concat([readFileSync(copied).subarray(0, -1), Buffer.from('X')]))
    requestRestore(profile, name, T0 + 3 * DAY)
    const report = prepareProfile({ profile, version: '0.9.0', now: T0 + 3 * DAY })
    expect(report.restore).toEqual({ ok: false, name, error: 'Local Storage/leveldb/000003.log in the copy has changed since it was made. Nothing was changed.' })
    expect(filesOf(profile, STORE_PARTS)).toEqual(changed)
    expect(listCopies(profile).map((copy) => copy.manifest.kind)).toEqual(['upgrade'])
    expect(existsSync(join(backupDirOf(profile), RESTORE_REQUEST_FILE))).toBe(false)
  })

  it('the quick check before the restart finds a missing or resized file without reading every byte', () => {
    const { profile, name } = upgradedThenChanged()
    const [copy] = listCopies(profile)
    expect(checkCopy(copy!, false)).toBeNull()
    expect(checkCopy(copy!, true)).toBeNull()
    rmSync(join(copy!.dir, 'q-provider.json'))
    expect(checkCopy(copy!, false)).toBe('q-provider.json is missing from the copy.')
    expect(name).toBe(copy!.name)
  })

  it('a copy made by a newer version (a newer notes format) is refused', () => {
    const { profile, name } = upgradedThenChanged()
    const dir = join(backupDirOf(profile), name)
    const notes = join(dir, 'library', 'notes.db')
    const raw = new DatabaseSync(notes)
    raw.exec('PRAGMA user_version = 9')
    raw.close()
    // The manifest is rewritten to match, as a newer version would have written it.
    const manifest = manifestOf(dir)
    manifest.files = manifest.files.map((file) => (file.path === 'library/notes.db' ? { ...file, bytes: readFileSync(notes).length, sha256: sha(notes) } : file))
    writeFileSync(join(dir, 'manifest.json'), JSON.stringify(manifest))
    expect(checkCopy(listCopies(profile).find((copy) => copy.name === name)!, true)).toBe(
      'Its notes were written by a newer version of Trading Notes (format 9; this version reads up to 2). Install that version to restore it.'
    )
  })

  it('a folder the copy did not hold (over the limit then) is kept as it is now, and said so', () => {
    const profile = tempDir()
    seedProfile(profile, '0.8.1')
    const report = prepareProfile({ profile, version: '0.9.0', now: T0, limitBytes: 3000 })
    const name = (report.atStart as { name: string }).name
    runThisVersion(profile, '0.9.0')
    writeFileSync(join(profile, 'IndexedDB', 'file__0.indexeddb.leveldb', '000009.ldb'), 'new after the update')
    const indexedNow = filesOf(profile, ['IndexedDB'])
    requestRestore(profile, name, T0 + DAY)
    const restored = prepareProfile({ profile, version: '0.9.0', now: T0 + DAY })
    expect(restored.restore).toMatchObject({ ok: true, kept: ['indexedDB'] })
    expect(filesOf(profile, ['IndexedDB'])).toEqual(indexedNow)
    // The copy made before the restore holds only what the restore replaced.
    const safety = manifestOf(join(backupDirOf(profile), (restored.restore as { safety: string }).safety))
    expect(safety.items.find((item) => item.id === 'indexedDB')).toMatchObject({ state: 'skipped', bytes: 0 })
  })

  it('counts, once the library is open, the pictures the restored notes use that were deleted for good after the copy', () => {
    const { profile, name } = upgradedThenChanged()
    const attachments = join(profile, 'library', 'attachments')
    for (const file of readdirSync(attachments)) rmSync(join(attachments, file))
    requestRestore(profile, name, T0 + 3 * DAY)
    // The restore itself never opens a database: the main process counts them afterwards.
    expect(prepareProfile({ profile, version: '0.9.0', now: T0 + 3 * DAY }).restore).toMatchObject({ ok: true, missingPictures: 0 })
    const library = new Library(join(profile, 'library'))
    expect(countMissingPictures(library)).toBe(1)
    library.close()
  })

  it('a restore he took back before the restart (kept editing) is forgotten', () => {
    const { profile, name } = upgradedThenChanged()
    const changed = filesOf(profile, STORE_PARTS)
    requestRestore(profile, name, T0 + 3 * DAY)
    cancelRestore(profile)
    expect(prepareProfile({ profile, version: '0.9.0', now: T0 + 3 * DAY }).restore).toBeNull()
    expect(filesOf(profile, STORE_PARTS)).toEqual(changed)
  })

  it('a copy that is gone, or a name that is not a copy, is refused with nothing changed', () => {
    const { profile, name } = upgradedThenChanged()
    const changed = filesOf(profile, STORE_PARTS)
    for (const asked of ['upgrade-0.1.0-to-0.2.0-2020-01-01_000000', '../../outside', name.replace('upgrade', 'other')]) {
      requestRestore(profile, asked, T0 + 3 * DAY)
      expect(prepareProfile({ profile, version: '0.9.0', now: T0 + 3 * DAY }).restore, asked).toEqual({
        ok: false,
        name: asked,
        error: 'The copy is no longer in the backups folder, or its manifest.json cannot be read. Nothing was changed.'
      })
    }
    expect(filesOf(profile, STORE_PARTS)).toEqual(changed)
  })

  it('a manifest naming a file outside its stores is refused before anything is read or written', () => {
    const { profile, name } = upgradedThenChanged()
    const dir = join(backupDirOf(profile), name)
    const manifest = manifestOf(dir)
    manifest.files.push({ path: 'library/attachments/evil.png', bytes: 1, sha256: 'a'.repeat(64) })
    writeFileSync(join(dir, 'manifest.json'), JSON.stringify(manifest))
    requestRestore(profile, name, T0 + 3 * DAY)
    expect(prepareProfile({ profile, version: '0.9.0', now: T0 + 3 * DAY }).restore).toMatchObject({
      ok: false,
      error: 'The copy names a file where it keeps none (library/attachments/evil.png). Nothing was changed.'
    })
    // A path that climbs out of the copy does not even read as a manifest.
    manifest.files[manifest.files.length - 1] = { path: '../../../evil', bytes: 1, sha256: 'a'.repeat(64) }
    writeFileSync(join(dir, 'manifest.json'), JSON.stringify(manifest))
    expect(listCopies(profile).map((copy) => copy.name)).not.toContain(name)
  })
})

describe('a restore cut short', () => {
  /** The restore's request as a crash left it: some swaps made, written down first. */
  function crashedMidSwap(state: 'swapping' | 'swapped'): { profile: string; name: string; atCopy: Record<string, string>; changed: Record<string, string>; safety: string } {
    const profile = tempDir()
    seedProfile(profile, '0.8.1')
    const atCopy = filesOf(profile, STORE_PARTS)
    const name = (prepareProfile({ profile, version: '0.9.0', now: T0 }).atStart as { name: string }).name
    writeFileSync(join(profile, 'Local Storage', 'leveldb', '000003.log'), 'changed after the update')
    writeFileSync(join(profile, 'q-replay-location.json'), '{"folder":"/elsewhere/Q Replays"}')
    const changed = filesOf(profile, STORE_PARTS)
    const safety = makeCopy({ profile, kind: 'before-restore', from: '0.9.0', to: '0.9.0', now: T0 + 1000, limitBytes: Infinity })
    // The crash came after Local Storage was swapped and while the replay setting was going.
    const dir = join(backupDirOf(profile), name)
    const live = join(profile, 'Local Storage')
    // Swapped: the live folder moved aside, the copy's put in its place.
    renameSync(live, `${live}.tn-old`)
    cpSync(join(dir, 'Local Storage'), live, { recursive: true })
    // Half swapped: the setting moved aside and nothing put in (the copy had none).
    renameSync(join(profile, 'q-replay-location.json'), join(profile, 'q-replay-location.json.tn-old'))
    // Staged and never swapped.
    cpSync(join(dir, 'q-provider.json'), join(profile, 'q-provider.json.tn-new'))
    writeFileSync(
      join(backupDirOf(profile), RESTORE_REQUEST_FILE),
      JSON.stringify({
        name,
        requestedAt: T0,
        attempts: 1,
        state,
        safety: safety.name,
        swaps: [
          { path: 'Local Storage', had: true },
          { path: 'q-replay-location.json', had: true }
        ]
      })
    )
    return { profile, name, atCopy, changed, safety: safety.name }
  }

  it('one cut short while swapping is put back as it was, then done again from the start', () => {
    const { profile, name, atCopy } = crashedMidSwap('swapping')
    const report = prepareProfile({ profile, version: '0.9.0', now: T0 + DAY })
    expect(report.restore).toMatchObject({ ok: true, name })
    expect(filesOf(profile, STORE_PARTS)).toEqual(atCopy)
    expect(readdirSync(profile).filter((entry) => entry.includes('.tn-'))).toEqual([])
    expect(existsSync(join(backupDirOf(profile), RESTORE_REQUEST_FILE))).toBe(false)
  })

  it('one cut short after every swap is finished, not undone', () => {
    const { profile, name, safety } = crashedMidSwap('swapped')
    const report = prepareProfile({ profile, version: '0.9.0', now: T0 + DAY })
    expect(report.restore).toEqual({ ok: true, name, safety, kept: [], missingPictures: 0 })
    expect(readdirSync(profile).filter((entry) => entry.includes('.tn-'))).toEqual([])
    expect(existsSync(join(backupDirOf(profile), RESTORE_REQUEST_FILE))).toBe(false)
  })

  it('after two tries it stops, with everything as it was before it', () => {
    const { profile, changed } = crashedMidSwap('swapping')
    const request = JSON.parse(readFileSync(join(backupDirOf(profile), RESTORE_REQUEST_FILE), 'utf8')) as { attempts: number }
    writeFileSync(join(backupDirOf(profile), RESTORE_REQUEST_FILE), JSON.stringify({ ...request, attempts: 2 }))
    const report = prepareProfile({ profile, version: '0.9.0', now: T0 + DAY })
    expect(report.restore).toMatchObject({ ok: false, error: 'The restore could not be finished after two tries. Everything is as it was before it.' })
    expect(filesOf(profile, STORE_PARTS)).toEqual(changed)
    expect(readdirSync(profile).filter((entry) => entry.includes('.tn-'))).toEqual([])
  })

  it('a request that cannot be read is dropped and said so, with nothing changed', () => {
    const profile = tempDir()
    seedProfile(profile, '0.6.1')
    writeFileSync(join(profile, LAST_RUN_FILE), JSON.stringify({ version: '0.9.0' }))
    mkdirSync(backupDirOf(profile), { recursive: true })
    writeFileSync(join(backupDirOf(profile), RESTORE_REQUEST_FILE), '{ damaged')
    expect(prepareProfile({ profile, version: '0.9.0', now: T0 }).restore).toMatchObject({ ok: false, error: expect.stringContaining('could not be read') })
    expect(existsSync(join(backupDirOf(profile), RESTORE_REQUEST_FILE))).toBe(false)
  })
})

describe('an older version that runs after this one', () => {
  const notesOf = (profile: string): string => join(profile, 'library', 'notes.db')
  const record = (profile: string): { version: string; closed: { bytes: number; mtimeMs: number } | null } =>
    JSON.parse(readFileSync(join(profile, LAST_RUN_FILE), 'utf8')) as { version: string; closed: { bytes: number; mtimeMs: number } | null }
  const note = (id: string, title: string) => (library: Library) =>
    void library.createNote({ id, title, content: text(title), tags: [], placement: { kind: 'row', index: 0 } })
  const titleIn = (dir: string, id: string): unknown => {
    const db = new DatabaseSync(join(dir, 'library', 'notes.db'), { readOnly: true })
    try {
      return (db.prepare('SELECT title FROM notes WHERE id = ?').get(id) as { title: string } | undefined)?.title ?? null
    } finally {
      db.close()
    }
  }
  /** 0.9.0 has started on a 0.8.1 profile, run, and quit cleanly a day ago. */
  function quitCleanly(): { profile: string; first: string } {
    const profile = tempDir()
    seedProfile(profile, '0.8.1')
    const report = prepareProfile({ profile, version: '0.9.0', now: T0 })
    expect(record(profile)).toMatchObject({ version: '0.9.0', closed: null })
    runThisVersion(profile, '0.9.0', note('note-in-090-000001', 'Written in 0.9.0'), T0 + 5 * DAY)
    // Closed a day ago: a file system's clock may not tick between two writes a moment apart.
    const day = new Date(T0 + DAY)
    utimesSync(notesOf(profile), day, day)
    markClosed(profile, '0.9.0', report)
    expect(record(profile).closed).toEqual({ bytes: statSync(notesOf(profile)).size, mtimeMs: day.getTime() })
    return { profile, first: (report.atStart as { name: string }).name }
  }

  it('the next start after a clean quit makes no copy, and drops the stamp while it runs', () => {
    const { profile, first } = quitCleanly()
    expect(prepareProfile({ profile, version: '0.9.0', now: T0 + 2 * DAY }).atStart).toEqual({ state: 'none' })
    expect(record(profile)).toMatchObject({ version: '0.9.0', closed: null })
    expect(listCopies(profile).map((copy) => copy.name)).toEqual([first])
  })

  it('notes written in between (he went back to 0.8.1, then forward again) are copied first, as "another version → 0.9.0"', () => {
    const { profile, first } = quitCleanly()
    // 0.8.1 runs: it writes the notes and records no version.
    runOlderVersion(profile, note('note-in-081-000002', 'Written in 0.8.1 again'), T0 + 5 * DAY)
    const report = prepareProfile({ profile, version: '0.9.0', now: T0 + 6 * DAY })
    expect(report.atStart).toMatchObject({ state: 'made', from: null, to: '0.9.0', occasion: 'returned', skipped: [] })
    const name = (report.atStart as { name: string }).name
    expect(name).toMatch(/^upgrade-before-0\.9\.0-to-0\.9\.0-/)
    expect(listCopies(profile).map((copy) => copy.name)).toEqual([name, first])
    // The copy holds what 0.8.1 wrote, and says what it is.
    const dir = join(backupDirOf(profile), name)
    expect(titleIn(dir, 'note-in-081-000002')).toBe('Written in 0.8.1 again')
    expect(record(profile)).toMatchObject({ version: '0.9.0', closed: null })
    expect(startNotice(report.atStart)?.text).toBe(
      'Another version of Trading Notes used your notes since 0.9.0 last ran, so before starting, Trading Notes made a fresh safety copy of your notes, journal and Q data.'
    )
    expect(copyTitle(describeCopy(listCopies(profile)[0]!))).toBe('another version → 0.9.0')
    const readMe = readFileSync(join(dir, 'READ ME.txt'), 'utf8')
    expect(readMe.split('\r\n')[0]).toMatch(/, when version 0\.9\.0 started again after another version of Trading Notes \(an older one, which writes no version down\) had used your notes, before it opened or changed anything\.$/)
    expect(readMe).not.toContain('the first time version 0.9.0 started')
  })

  it('an older version still running, or ended by an installer (its writes only in the write-ahead file), counts too', () => {
    const { profile } = quitCleanly()
    // 0.8.1 starts: its session row, without this version's name, is still only in the write-ahead file.
    const older = new DatabaseSync(notesOf(profile))
    older.exec('PRAGMA journal_mode = WAL; PRAGMA wal_autocheckpoint = 0;')
    older.prepare(`UPDATE settings SET value_json = ? WHERE key = 'session'`).run(JSON.stringify({ openNoteId: null, cleanExit: false }))
    try {
      expect(statSync(`${notesOf(profile)}-wal`).size).toBeGreaterThan(0)
      expect(prepareProfile({ profile, version: '0.9.0', now: T0 + 6 * DAY }).atStart).toMatchObject({ state: 'made', from: null, occasion: 'returned' })
    } finally {
      older.close()
    }
  })

  it('a write-ahead file this version left after its stamp (a save that came late) is not another version', () => {
    const { profile, first } = quitCleanly()
    // The same version wrote once more after the stamp, as a late save at a Windows shutdown can.
    const late = new DatabaseSync(notesOf(profile))
    late.exec('PRAGMA journal_mode = WAL; PRAGMA wal_autocheckpoint = 0;')
    late.prepare(`INSERT INTO settings (key, value_json) VALUES ('written-late', '1')`).run()
    try {
      expect(prepareProfile({ profile, version: '0.9.0', now: T0 + 6 * DAY }).atStart).toEqual({ state: 'none' })
      expect(listCopies(profile).map((copy) => copy.name)).toEqual([first])
    } finally {
      late.close()
    }
  })

  it('after a crash or a kill (no stamp), the session row says this version opened the notes last: no copy', () => {
    const profile = tempDir()
    seedProfile(profile, '0.8.1')
    prepareProfile({ profile, version: '0.9.0', now: T0 })
    // The run writes and never quits: no stamp.
    runThisVersion(profile, '0.9.0', note('note-in-090-000001', 'Written before the crash'))
    expect(record(profile).closed).toBeNull()
    expect(prepareProfile({ profile, version: '0.9.0', now: T0 + DAY }).atStart).toEqual({ state: 'none' })
    // The notes were read from a copy in a scratch folder, which is gone again.
    expect(readdirSync(backupDirOf(profile)).filter((entry) => entry.startsWith('.'))).toEqual([])
  })

  it('after a kill (an installer, Task Manager), an older version that ran since is still seen: its start dropped this version’s name', () => {
    const profile = tempDir()
    seedProfile(profile, '0.8.1')
    const first = (prepareProfile({ profile, version: '0.9.0', now: T0 }).atStart as { name: string }).name
    runThisVersion(profile, '0.9.0', note('note-in-090-000001', 'Written in 0.9.0'))
    // No quit and no stamp: the 0.8.1 installer ended it. Then 0.8.1 runs for a week.
    runOlderVersion(profile, note('note-in-081-000002', 'Written in 0.8.1 again'), T0 + 3 * DAY)
    const report = prepareProfile({ profile, version: '0.9.0', now: T0 + 8 * DAY })
    expect(report.atStart).toMatchObject({ state: 'made', from: null, occasion: 'returned' })
    const name = (report.atStart as { name: string }).name
    expect(listCopies(profile).map((copy) => copy.name)).toEqual([name, first])
    expect(titleIn(join(backupDirOf(profile), name), 'note-in-081-000002')).toBe('Written in 0.8.1 again')
  })

  it('when Windows ends the session (no quit), the stamp is taken with the notes still open, after their checkpoint', () => {
    const profile = tempDir()
    seedProfile(profile, '0.8.1')
    const report = prepareProfile({ profile, version: '0.9.0', now: T0 })
    // As index.ts's session-end handler does: the session row, a checkpoint, then the stamp. The process then ends with the notes open.
    const library = new Library(join(profile, 'library'))
    library.setSession({ cleanExit: false, openNoteId: null, writer: '0.9.0' })
    note('note-in-090-000001', 'Written in 0.9.0')(library)
    library.setSession({ cleanExit: true })
    library.db.checkpoint()
    markClosed(profile, '0.9.0', report)
    expect(record(profile).closed).toEqual({ bytes: statSync(notesOf(profile)).size, mtimeMs: statSync(notesOf(profile)).mtimeMs })
    library.close()
    // 0.8.1 then runs; the next 0.9.0 start copies first.
    runOlderVersion(profile, note('note-in-081-000002', 'Written in 0.8.1 again'), T0 + 3 * DAY)
    expect(prepareProfile({ profile, version: '0.9.0', now: T0 + 8 * DAY }).atStart).toMatchObject({ state: 'made', occasion: 'returned' })
  })

  it('a database still open when the app quits leaves no stamp', () => {
    const profile = tempDir()
    seedProfile(profile, '0.6.1')
    const report = prepareProfile({ profile, version: '0.9.0', now: T0 })
    const open = new DatabaseSync(notesOf(profile))
    open.exec('PRAGMA journal_mode = WAL; PRAGMA wal_autocheckpoint = 0;')
    open.prepare(`INSERT INTO settings (key, value_json) VALUES ('written-while-open', '1')`).run()
    markClosed(profile, '0.9.0', report)
    expect(record(profile).closed).toBeNull()
    open.close()
  })

  it('a restore at this start writes the notes itself: no second copy for it', () => {
    const { profile, first } = quitCleanly()
    requestRestore(profile, first, T0 + 2 * DAY)
    const report = prepareProfile({ profile, version: '0.9.0', now: T0 + 2 * DAY })
    expect(report.restore).toMatchObject({ ok: true, name: first })
    expect(report.atStart).toEqual({ state: 'none' })
    expect(listCopies(profile).filter((copy) => copy.manifest.kind === 'upgrade').map((copy) => copy.name)).toEqual([first])
  })

  it('a restore asked for before he went back to 0.8.1 is not done weeks later: it is said, and what 0.8.1 wrote stays', () => {
    for (const quit of ['cleanly', 'killed by the 0.8.1 installer'] as const) {
      const profile = tempDir()
      seedProfile(profile, '0.8.1')
      const first = prepareProfile({ profile, version: '0.9.0', now: T0 })
      const name = (first.atStart as { name: string }).name
      runThisVersion(profile, '0.9.0')
      // Restore asked for; the app quit and did not start again by itself; he installed 0.8.1 instead.
      requestRestore(profile, name, T0 + DAY)
      if (quit === 'cleanly') markClosed(profile, '0.9.0', first)
      runOlderVersion(profile, note('note-081-weeks-0001', 'Three weeks of 0.8.1 notes'), T0 + 20 * DAY)
      const again = prepareProfile({ profile, version: '0.9.0', now: T0 + 21 * DAY })
      expect(again.restore, quit).toEqual({
        ok: false,
        name,
        error:
          'Not done: another version of Trading Notes used your notes after you asked for this restore, and putting the copy back now would replace what it wrote. Nothing was changed. Ask for it again under Backup and import if you still want it.'
      })
      expect(existsSync(join(backupDirOf(profile), RESTORE_REQUEST_FILE)), quit).toBe(false)
      expect(titleIn(profile, 'note-081-weeks-0001'), quit).toBe('Three weeks of 0.8.1 notes')
      // And what 0.8.1 left is copied first, as after any run of another version.
      expect(again.atStart, quit).toMatchObject({ state: 'made', occasion: 'returned' })
      expect(listCopies(profile).filter((copy) => copy.manifest.kind === 'before-restore'), quit).toEqual([])
    }
  })

  it('copies made again for the same update never push out its first copy, which holds the notes as 0.8.1 left them', () => {
    const profile = tempDir()
    seedProfile(profile, '0.8.1')
    const first = (prepareProfile({ profile, version: '0.9.0', now: T0 }).atStart as { name: string }).name
    const made = [first]
    // He goes back to 0.8.1 and forward again four times.
    for (let round = 1; round <= 4; round++) {
      runThisVersion(profile, '0.9.0', note(`note-090-round-${round}0`, `0.9.0, round ${round}`), T0 + round * DAY)
      runOlderVersion(profile, note(`note-081-round-${round}0`, `0.8.1, round ${round}`), T0 + round * DAY + 3600_000)
      const report = prepareProfile({ profile, version: '0.9.0', now: T0 + round * DAY + 7200_000 })
      expect(report.atStart).toMatchObject({ state: 'made', occasion: 'returned' })
      made.push((report.atStart as { name: string }).name)
    }
    // The newest two, and the first.
    expect(listCopies(profile).map((copy) => copy.name)).toEqual([made[4], made[3], first])
    expect(titleIn(join(backupDirOf(profile), first), 'note-090-round-10')).toBeNull()
  })
})

describe('trades told to Q keep their said-only mark through a run of 0.8.1', () => {
  const SAID = { at: T0 + DAY, via: 'voice' as const }
  /** A trade told to Q in 0.9.0: kept as said only. */
  const said = (library: Library): void => {
    library.openJournal('America/Chicago')
    library.createEntry({
      id: 'entry-said-0000099',
      data: sanitizeEntryData({ day: '2026-12-12', loggedAt: T0 + DAY, kind: 'trade', instrument: 'MES', direction: 'long', entryMin: 9 * 60 + 41, rawText: 'Made-up: went long MES at the retest.', said: SAID }, T0 + DAY)
    })
  }
  /** 0.8.1 saves the entry as it read it: its sanitizer knows no said mark, so the mark is not written (its own saveEntry). */
  const savedBy081 = (library: Library): void => {
    const entry = library.db.getEntry('entry-said-0000099')!
    const { said: _dropped, ...rest } = entry.data
    const raw = new DatabaseSync(join(library.dataDir, 'notes.db'))
    raw.prepare('UPDATE trades SET data_json = ?, updated_at = ?, revision = revision + 1 WHERE id = ?').run(JSON.stringify(rest), T0 + 2 * DAY, entry.id)
    raw.close()
  }
  const entryOf = (profile: string) => {
    const library = new Library(join(profile, 'library'))
    try {
      return library.db.getEntry('entry-said-0000099')!
    } finally {
      library.close()
    }
  }

  it('the next start of 0.9.0 puts the mark back, once, and the trade is in no figure again', () => {
    const profile = tempDir()
    seedProfile(profile, '0.8.1')
    const first = prepareProfile({ profile, version: '0.9.0', now: T0 })
    runThisVersion(profile, '0.9.0', said, T0 + DAY)
    markClosed(profile, '0.9.0', first)
    expect(inNoFigure(entryOf(profile).data)).toBe(true)
    // He installs 0.8.1 over it: it saves the entry (an edit, or a file's numbers) without the mark.
    runOlderVersion(profile, savedBy081, T0 + 2 * DAY)
    const stripped = entryOf(profile)
    expect(stripped.data.said ?? null).toBeNull()
    // Without the mark this version reads it as a trade he typed: no file behind it, so it is in no
    // figure all the same (the rule is worked out from the entry, never stored). Only the record of
    // how he told it is missing.
    expect(isSaidOnly(stripped.data)).toBe(true)
    expect(inNoFigure(stripped.data)).toBe(true)

    // 0.9.0 again: a fresh copy first (it holds the entry as 0.8.1 left it), then the mark goes back before the window loads.
    expect(prepareProfile({ profile, version: '0.9.0', now: T0 + 3 * DAY }).atStart).toMatchObject({ state: 'made', occasion: 'returned' })
    const library = new Library(join(profile, 'library'))
    expect(library.db.restoreSaidMarks()).toBe(1)
    const back = library.db.getEntry('entry-said-0000099')!
    expect(back.data.said).toEqual(SAID)
    expect(inNoFigure(back.data)).toBe(true)
    expect(back.revision).toBe(stripped.revision + 1)
    expect(back.updatedAt).toBe(stripped.updatedAt)
    // Nothing else changed in it, and the next start finds nothing to do.
    expect({ ...back.data, said: null }).toEqual({ ...stripped.data, said: null })
    expect(library.db.restoreSaidMarks()).toBe(0)
    library.close()
  })

  it('a trade whose fill a file brought while 0.8.1 ran gets its mark back as the record, stays counted, and is not said to be said only', () => {
    const profile = tempDir()
    seedProfile(profile, '0.8.1')
    const first = prepareProfile({ profile, version: '0.9.0', now: T0 })
    runThisVersion(profile, '0.9.0', said, T0 + DAY)
    markClosed(profile, '0.9.0', first)
    // 0.8.1's import gives the trade the copier's numbers (its "Adds numbers to your trade"), and drops the mark it does not know.
    const imported = { source: 'tradesyncer', at: T0 + 2 * DAY, contract: 'MESZ6', trades: [{ account: 'SAMPLE-1', key: 'SAMPLE-1|MES|long|1765467660' }], tIn: T0 + DAY, tOut: T0 + DAY + 600_000 }
    runOlderVersion(
      profile,
      (library) => {
        const { said: _dropped, ...rest } = library.db.getEntry('entry-said-0000099')!.data
        const raw = new DatabaseSync(join(library.dataDir, 'notes.db'))
        raw.prepare('UPDATE trades SET data_json = ?, revision = revision + 1 WHERE id = ?').run(JSON.stringify(sanitizeEntryData({ ...rest, imported }, T0 + DAY)), 'entry-said-0000099')
        raw.close()
      },
      T0 + 2 * DAY
    )
    expect(inNoFigure(entryOf(profile).data)).toBe(false)
    prepareProfile({ profile, version: '0.9.0', now: T0 + 3 * DAY })
    const library = new Library(join(profile, 'library'))
    // Put back, as 0.9.0 keeps it on a confirmed trade; none is said only again, so the start says nothing.
    expect(library.db.restoreSaidMarks()).toBe(0)
    const back = library.db.getEntry('entry-said-0000099')!
    expect(back.data.said).toEqual(SAID)
    expect(back.data.imported).toMatchObject({ source: 'tradesyncer', tIn: T0 + DAY })
    expect(inNoFigure(back.data)).toBe(false)
    expect(library.db.restoreSaidMarks()).toBe(0)
    library.close()
  })

  it('a mark this version takes away itself is not put back, and an entry gone for good leaves the record', () => {
    const profile = tempDir()
    seedProfile(profile, '0.8.1')
    let clock = T0
    const library = new Library(join(profile, 'library'), { now: () => (clock += 1000) })
    said(library)
    const entry = library.db.getEntry('entry-said-0000099')!
    const { said: _taken, ...rest } = entry.data
    expect(library.saveEntry({ id: entry.id, expectedRevision: entry.revision, data: { ...rest, said: null } })).toMatchObject({ status: 'ok' })
    expect(library.db.restoreSaidMarks()).toBe(0)
    expect(library.db.getEntry(entry.id)!.data.said ?? null).toBeNull()
    // Marked again, then purged: the record lets it go.
    const now = library.db.getEntry(entry.id)!
    library.saveEntry({ id: now.id, expectedRevision: now.revision, data: { ...now.data, said: SAID } })
    library.trashEntry(entry.id)
    library.db.purgeEntries([entry.id])
    expect(library.db.restoreSaidMarks()).toBe(0)
    expect(library.db.getSetting<{ marks: Record<string, unknown> }>('saidMarks')!.marks).toEqual({})
    library.close()
  })

  it('an entry a backup brings in with its mark is in the record too, and a row damaged by hand is left as it is', () => {
    const profile = tempDir()
    seedProfile(profile, '0.6.1')
    const library = new Library(join(profile, 'library'))
    const data = sanitizeEntryData({ day: '2026-12-12', loggedAt: T0, kind: 'trade', rawText: 'Made-up: told to Q.', said: SAID }, T0)
    library.db.insertImportedEntry({ id: 'entry-import-00042', data, createdAt: T0, updatedAt: T0, deletedAt: null, revision: 3 })
    library.db.insertImportedEntry({ id: 'entry-broken-00043', data, createdAt: T0, updatedAt: T0, deletedAt: null, revision: 1 })
    expect(Object.keys(library.db.getSetting<{ marks: Record<string, unknown> }>('saidMarks')!.marks).sort()).toEqual(['entry-broken-00043', 'entry-import-00042'])
    library.close()
    const raw = new DatabaseSync(join(profile, 'library', 'notes.db'))
    raw.prepare('UPDATE trades SET data_json = ? WHERE id = ?').run('{ damaged by hand', 'entry-broken-00043')
    raw.prepare('UPDATE trades SET data_json = ? WHERE id = ?').run(JSON.stringify({ ...data, said: undefined }), 'entry-import-00042')
    raw.close()
    const again = new Library(join(profile, 'library'))
    expect(again.db.restoreSaidMarks()).toBe(1)
    expect(again.db.getEntry('entry-import-00042')!.data.said).toEqual(SAID)
    again.close()
    const check = new DatabaseSync(join(profile, 'library', 'notes.db'), { readOnly: true })
    expect(check.prepare('SELECT data_json FROM trades WHERE id = ?').get('entry-broken-00043')).toEqual({ data_json: '{ damaged by hand' })
    check.close()
  })
})

describe('which of the kept marks are marks', () => {
  it('one he spoke and one he typed both come back; anything else in the row is passed over', () => {
    const profile = tempDir()
    seedProfile(profile, '0.8.1')
    const library = new Library(join(profile, 'library'))
    const plain = sanitizeEntryData({ day: '2026-12-12', loggedAt: T0, kind: 'trade', instrument: 'MES', direction: 'long', rawText: 'Made-up: told to Q.' }, T0)
    const kept: Record<string, unknown> = {
      'entry-spoken-00001': { at: T0, via: 'voice' },
      'entry-typed-000002': { at: T0 + 1, via: 'typed', more: 'from a later version' },
      'entry-odd-00000003': { at: T0, via: 'thought' },
      'entry-odd-00000004': { at: String(T0), via: 'voice' },
      'entry-odd-00000005': null,
      'entry-odd-00000006': 'voice'
    }
    // As an older version leaves them: the entries without their marks, the row beside them.
    for (const id of Object.keys(kept)) library.db.insertImportedEntry({ id, data: plain, createdAt: T0, updatedAt: T0, deletedAt: null, revision: 1 })
    library.db.setSetting('saidMarks', { version: 1, marks: kept })
    expect(library.db.restoreSaidMarks()).toBe(2)
    expect(Object.keys(kept).map((id) => library.db.getEntry(id)!.data.said ?? null)).toEqual([{ at: T0, via: 'voice' }, { at: T0 + 1, via: 'typed' }, null, null, null, null])
    library.close()
  })
})

describe('trades in the Funded calendar keep it through a run of an older version', () => {
  const ID = 'entry-funded-0000099'
  const fundedData = (patch: Record<string, unknown> = {}) =>
    sanitizeEntryData({ day: '2026-12-12', loggedAt: T0 + DAY, kind: 'trade', instrument: 'MES', direction: 'long', entryMin: 9 * 60 + 41, rawText: 'Made-up: went long MES at the retest.', book: 'funded', ...patch }, T0 + DAY)
  /** A trade put in the Funded calendar by this version. */
  const funded = (library: Library): void => {
    library.openJournal('America/Chicago')
    library.createEntry({ id: ID, data: fundedData() })
  }
  /** An older version saves the entry as it read it: its sanitizer knows no calendar, so the key is not written (its own saveEntry). */
  const savedByOlder = (library: Library): void => {
    const entry = library.db.getEntry(ID)!
    const { book: _dropped, ...rest } = entry.data
    const raw = new DatabaseSync(join(library.dataDir, 'notes.db'))
    raw.prepare('UPDATE trades SET data_json = ?, updated_at = ?, revision = revision + 1 WHERE id = ?').run(JSON.stringify({ ...rest, rawText: `${rest.rawText} Edited there.` }), T0 + 2 * DAY, ID)
    raw.close()
  }
  const entryOf = (profile: string) => {
    const library = new Library(join(profile, 'library'))
    try {
      return library.db.getEntry(ID)!
    } finally {
      library.close()
    }
  }
  const listed = (library: Library): string[] | undefined => library.db.getSetting<{ ids: string[] }>('fundedEntries')?.ids

  it('an older version drops the key when it saves; the next start of this version puts it back, once, and changes nothing else', () => {
    const profile = tempDir()
    seedProfile(profile, '0.8.1')
    const made = new Library(join(profile, 'library'))
    funded(made)
    made.close()
    expect(entryOf(profile).data.book).toBe('funded')
    runOlderVersion(profile, savedByOlder, T0 + 2 * DAY)
    const stripped = entryOf(profile)
    expect('book' in stripped.data).toBe(false)
    expect(stripped.data.rawText).toBe('Made-up: went long MES at the retest. Edited there.')

    const library = new Library(join(profile, 'library'))
    expect(library.db.restoreFundedEntries()).toBe(1)
    const back = library.db.getEntry(ID)!
    expect(back.data.book).toBe('funded')
    expect(back.revision).toBe(stripped.revision + 1)
    expect(back.updatedAt).toBe(stripped.updatedAt)
    // Nothing else changed in it (his edit made there stays), and the next start finds nothing to do.
    const { book: _key, ...rest } = back.data
    expect(rest).toEqual(stripped.data)
    expect(library.db.restoreFundedEntries()).toBe(0)
    expect(listed(library)).toEqual([ID])
    library.close()
  })

  it('a move to Eval made in this version is not undone', () => {
    const profile = tempDir()
    seedProfile(profile, '0.6.1')
    let clock = T0
    const library = new Library(join(profile, 'library'), { now: () => (clock += 1000) })
    funded(library)
    const entry = library.db.getEntry(ID)!
    const { book: _moved, ...rest } = entry.data
    expect(library.saveEntry({ id: ID, expectedRevision: entry.revision, data: rest })).toMatchObject({ status: 'ok' })
    expect(listed(library)).toEqual([])
    expect(library.db.restoreFundedEntries()).toBe(0)
    expect('book' in library.db.getEntry(ID)!.data).toBe(false)
    library.close()
  })

  it('an entry gone for good leaves the row', () => {
    const profile = tempDir()
    seedProfile(profile, '0.6.1')
    const library = new Library(join(profile, 'library'))
    funded(library)
    library.trashEntry(ID)
    // In the Trash it is still Funded, and still listed.
    expect(library.db.restoreFundedEntries()).toBe(0)
    expect(listed(library)).toEqual([ID])
    library.db.purgeEntries([ID])
    expect(library.db.restoreFundedEntries()).toBe(0)
    expect(listed(library)).toEqual([])
    library.close()
  })

  it('a Replace from a backup that holds the entry in Eval leaves it in Eval: the row lets it go and the next start puts nothing back', async () => {
    const profile = tempDir()
    seedProfile(profile, '0.6.1')
    const library = new Library(join(profile, 'library'))
    library.openJournal('America/Chicago')
    library.createEntry({ id: ID, data: fundedData({ book: undefined }) })
    const file = join(tempDir(), 'eval.tnbackup')
    await exportBackup(library, file, '0.0.0-test')
    // Moved to Funded after the backup was made.
    const entry = library.db.getEntry(ID)!
    expect(library.saveEntry({ id: ID, expectedRevision: entry.revision, data: { ...entry.data, book: 'funded' } })).toMatchObject({ status: 'ok' })
    expect(listed(library)).toEqual([ID])
    const reader = await BackupReader.open(file)
    expect(await importBackup(library, reader, 'replace', { appVersion: '0.0.0-test' })).toMatchObject({ ok: true })
    reader.close()
    expect('book' in library.db.getEntry(ID)!.data).toBe(false)
    expect(listed(library)).toEqual([])
    expect(library.db.restoreFundedEntries()).toBe(0)
    expect('book' in library.db.getEntry(ID)!.data).toBe(false)
    library.close()
  })

  describe('a trade with accounts in both calendars', () => {
    const part = (id: string, book?: 'funded') => ({ id, accountId: `acct-${id}`, unnamed: null, contracts: 1, instrument: null, status: 'taken' as const, netCents: 5000, netFrom: 'file' as const, feesCents: null, ...(book ? { book } : {}) })
    const both = (library: Library): void => {
      library.openJournal('America/Chicago')
      library.createEntry({ id: ID, data: fundedData({ book: undefined, legs: [part('l1'), part('l2'), part('l3', 'funded')] }) })
    }
    /** What an older version's save leaves of it: every mark it does not know dropped, and what he changed there. */
    const savedWith = (change: (legs: Array<{ id: string; book?: 'funded' }>) => Array<{ id: string }>) => (library: Library): void => {
      const entry = library.db.getEntry(ID)!
      const raw = new DatabaseSync(join(library.dataDir, 'notes.db'))
      const legs = change(entry.data.legs).map((leg) => ({ ...leg, book: undefined }))
      raw.prepare('UPDATE trades SET data_json = ?, updated_at = ?, revision = revision + 1 WHERE id = ?').run(JSON.stringify({ ...entry.data, book: undefined, rawText: `${entry.data.rawText} Edited there.`, legs }), T0 + 2 * DAY, ID)
      raw.close()
    }
    const parts = (library: Library): unknown => library.db.getSetting<{ legs: unknown }>('fundedParts')?.legs
    const start = (edit: (legs: Array<{ id: string }>) => Array<{ id: string }>): { library: Library; stripped: Entry } => {
      const profile = tempDir()
      seedProfile(profile, '0.8.1')
      const made = new Library(join(profile, 'library'))
      both(made)
      expect(calendarsOf(made.db.getEntry(ID)!.data)).toEqual(['eval', 'funded'])
      expect(parts(made)).toEqual({ [ID]: ['l3'] })
      made.close()
      runOlderVersion(profile, savedWith(edit), T0 + 2 * DAY)
      const stripped = entryOf(profile)
      expect(calendarsOf(stripped.data)).toEqual(['eval'])
      return { library: new Library(join(profile, 'library')), stripped }
    }

    it('its Funded account is in Funded again at the next start, once, and nothing else of it changed', () => {
      const { library, stripped } = start((legs) => legs)
      expect(library.db.restoreFundedEntries()).toBe(1)
      const back = library.db.getEntry(ID)!
      expect(back.data.legs.map((leg) => [leg.id, leg.book])).toEqual([['l1', undefined], ['l2', undefined], ['l3', 'funded']])
      expect([back.data.rawText, back.revision, back.updatedAt]).toEqual(['Made-up: went long MES at the retest. Edited there.', stripped.revision + 1, stripped.updatedAt])
      expect({ ...back.data, legs: back.data.legs.map(({ book: _mark, ...leg }) => leg) }).toEqual(stripped.data)
      expect(library.db.restoreFundedEntries()).toBe(0)
      expect(listed(library)).toBeUndefined()
      library.close()
    })

    it('an account he took off there stays off: the Funded one alone is a Funded trade, and with that one gone it is Eval’s', () => {
      const alone = start((legs) => legs.filter((leg) => leg.id === 'l3')).library
      expect(alone.db.restoreFundedEntries()).toBe(1)
      expect(alone.db.getEntry(ID)!.data).toMatchObject({ book: 'funded', legs: [{ id: 'l3' }] })
      expect([listed(alone), parts(alone), alone.db.restoreFundedEntries()]).toEqual([[ID], {}, 0])
      alone.close()
      const without = start((legs) => legs.filter((leg) => leg.id !== 'l3')).library
      expect(without.db.restoreFundedEntries()).toBe(0)
      expect(calendarsOf(without.db.getEntry(ID)!.data)).toEqual(['eval'])
      expect(parts(without)).toEqual({})
      without.close()
    })

    it('moved whole to Funded there, it is a Funded trade, and it stays whole when he moves it to Eval here', () => {
      const profile = tempDir()
      seedProfile(profile, '0.8.1')
      const made = new Library(join(profile, 'library'))
      both(made)
      made.close()
      // A build of 0.9.0 that has the calendars, and no parts: "Move to Funded" there takes every account.
      runOlderVersion(profile, (library) => {
        const entry = library.db.getEntry(ID)!
        const raw = new DatabaseSync(join(library.dataDir, 'notes.db'))
        raw.prepare('UPDATE trades SET data_json = ?, revision = revision + 1 WHERE id = ?').run(JSON.stringify({ ...entry.data, legs: entry.data.legs.map((leg) => ({ ...leg, book: undefined })), book: 'funded' }), ID)
        raw.prepare('INSERT INTO settings (key, value_json) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json').run('fundedEntries', JSON.stringify({ version: 1, ids: [ID] }))
        raw.close()
      }, T0 + 2 * DAY)
      const library = new Library(join(profile, 'library'))
      expect(library.db.restoreFundedEntries()).toBe(0)
      expect([calendarsOf(library.db.getEntry(ID)!.data), listed(library), parts(library)]).toEqual([['funded'], [ID], {}])
      const { book: _funded, ...data } = library.db.getEntry(ID)!.data
      expect(library.saveEntry({ id: ID, expectedRevision: library.db.getEntry(ID)!.revision, data })).toMatchObject({ status: 'ok' })
      expect([library.db.restoreFundedEntries(), calendarsOf(library.db.getEntry(ID)!.data), listed(library)]).toEqual([0, ['eval'], []])
      library.close()
    })

    it('what this version moved itself is not put back, one gone for good leaves the row, and a row damaged by hand is left as it is', () => {
      const profile = tempDir()
      seedProfile(profile, '0.6.1')
      let clock = T0
      const library = new Library(join(profile, 'library'), { now: () => (clock += 1000) })
      both(library)
      const entry = library.db.getEntry(ID)!
      expect(library.saveEntry({ id: ID, expectedRevision: entry.revision, data: { ...entry.data, legs: entry.data.legs.map(({ book: _mark, ...leg }) => leg) } })).toMatchObject({ status: 'ok' })
      expect([library.db.restoreFundedEntries(), calendarsOf(library.db.getEntry(ID)!.data)]).toEqual([0, ['eval']])
      library.db.insertImportedEntry({ ...entry, id: 'entry-broken-00043' })
      library.db.insertImportedEntry({ ...entry, id: 'entry-purged-00044', deletedAt: T0 })
      expect(parts(library)).toEqual({ 'entry-broken-00043': ['l3'], 'entry-purged-00044': ['l3'] })
      library.db.purgeEntries(['entry-purged-00044'])
      library.close()
      const raw = new DatabaseSync(join(profile, 'library', 'notes.db'))
      raw.prepare('UPDATE trades SET data_json = ? WHERE id = ?').run('{ damaged by hand', 'entry-broken-00043')
      raw.close()
      const again = new Library(join(profile, 'library'))
      expect(again.db.restoreFundedEntries()).toBe(0)
      expect(parts(again)).toEqual({ 'entry-broken-00043': ['l3'] })
      again.close()
      const check = new DatabaseSync(join(profile, 'library', 'notes.db'), { readOnly: true })
      expect(check.prepare('SELECT data_json FROM trades WHERE id = ?').get('entry-broken-00043')).toEqual({ data_json: '{ damaged by hand' })
      check.close()
    })
  })

  it('an entry a backup brings in Funded is listed too, and a row damaged by hand is left exactly as it is', () => {
    const profile = tempDir()
    seedProfile(profile, '0.6.1')
    const library = new Library(join(profile, 'library'))
    const data = fundedData({ kind: 'day', rawText: 'Made-up: a funded day.' })
    expect(data.book).toBe('funded')
    library.db.insertImportedEntry({ id: 'entry-import-00042', data, createdAt: T0, updatedAt: T0, deletedAt: null, revision: 3 })
    library.db.insertImportedEntry({ id: 'entry-broken-00043', data, createdAt: T0, updatedAt: T0, deletedAt: null, revision: 1 })
    expect(listed(library)?.sort()).toEqual(['entry-broken-00043', 'entry-import-00042'])
    library.close()
    const raw = new DatabaseSync(join(profile, 'library', 'notes.db'))
    raw.prepare('UPDATE trades SET data_json = ? WHERE id = ?').run('{ damaged by hand', 'entry-broken-00043')
    raw.prepare('UPDATE trades SET data_json = ? WHERE id = ?').run(JSON.stringify({ ...data, book: undefined }), 'entry-import-00042')
    raw.close()
    const again = new Library(join(profile, 'library'))
    expect(again.db.restoreFundedEntries()).toBe(1)
    expect(again.db.getEntry('entry-import-00042')!.data).toMatchObject({ kind: 'day', book: 'funded' })
    expect(again.db.restoreFundedEntries()).toBe(0)
    again.close()
    const check = new DatabaseSync(join(profile, 'library', 'notes.db'), { readOnly: true })
    expect(check.prepare('SELECT data_json FROM trades WHERE id = ?').get('entry-broken-00043')).toEqual({ data_json: '{ damaged by hand' })
    check.close()
  })
})

describe('the first start with the rule that a trade he typed is said only until its file comes in', () => {
  /** Every entry as stored, to the byte: the notice changes none of them. */
  const rowsOf = (profile: string): unknown[] => {
    const raw = new DatabaseSync(join(profile, 'library', 'notes.db'), { readOnly: true })
    try {
      return raw.prepare('SELECT id, data_json, revision, updated_at, deleted_at FROM trades ORDER BY id').all()
    } finally {
      raw.close()
    }
  }

  it('counts, once, the live trades he typed with no file behind them, and changes no entry', () => {
    const profile = tempDir()
    // 0.8.1 left: one trade from the file, one typed ("Log a trade. Made-up short MNQ after the
    // retest", no mark), a setup not taken, a day record and a trade in the Trash.
    seedProfile(profile, '0.8.1')
    const before = rowsOf(profile)
    const library = new Library(join(profile, 'library'))
    expect(library.db.restoreSaidMarks()).toBe(0)
    expect(library.db.noticeTypedSaid()).toBe(1)
    expect(library.db.getSetting('saidTypedNotice')).toMatchObject({ version: 1, count: 1 })
    // Said once in a journal's life: every later start says nothing.
    expect(library.db.noticeTypedSaid()).toBe(0)
    library.close()
    expect(rowsOf(profile)).toEqual(before)
    const again = new Library(join(profile, 'library'))
    expect(again.db.noticeTypedSaid()).toBe(0)
    again.close()
    // A run of 0.8.1 leaves the row alone, so going back and forth never says it again.
    runOlderVersion(profile, () => undefined, T0 + DAY)
    const back = new Library(join(profile, 'library'))
    expect(back.db.noticeTypedSaid()).toBe(0)
    back.close()
  })

  it('a trade he told Q is never counted as typed: its mark is back first', () => {
    const profile = tempDir()
    seedProfile(profile, '0.6.1')
    const library = new Library(join(profile, 'library'))
    const told = sanitizeEntryData({ day: '2026-12-11', loggedAt: T0, kind: 'trade', instrument: 'MES', direction: 'long', entryMin: 9 * 60 + 41, rawText: 'Made-up: went long MES at the retest.', said: { at: T0, via: 'voice' } }, T0)
    library.createEntry({ id: 'entry-told-0000077', data: told })
    // 0.8.1 saved it without the mark; the row beside the entries still has it.
    const { said: _dropped, ...rest } = library.db.getEntry('entry-told-0000077')!.data
    const raw = new DatabaseSync(join(profile, 'library', 'notes.db'))
    raw.prepare('UPDATE trades SET data_json = ? WHERE id = ?').run(JSON.stringify(rest), 'entry-told-0000077')
    raw.close()
    // In start order: the mark goes back, then the typed ones are counted (the seeded 0.6.1 one, only).
    expect(library.db.restoreSaidMarks()).toBe(1)
    expect(library.db.noticeTypedSaid()).toBe(1)
    library.close()
  })

  it('a new journal is counted too, as none: a trade he types afterwards is said by the quick box, not by this notice', () => {
    const profile = tempDir()
    const library = new Library(join(profile, 'library'))
    library.openJournal('America/Chicago')
    expect(library.db.noticeTypedSaid()).toBe(0)
    library.createEntry({ id: 'entry-typed-0000088', data: sanitizeEntryData({ day: '2026-12-11', loggedAt: T0, kind: 'trade', instrument: 'MES', direction: 'long', entryPrice: 691_500, rawText: 'long MES 6915' }, T0) })
    expect(library.db.noticeTypedSaid()).toBe(0)
    library.close()
  })

  it('counts only trades he typed: an observation or a thought is a note, never a trade waiting for a file', () => {
    const profile = tempDir()
    const library = new Library(join(profile, 'library'))
    library.openJournal('America/Chicago')
    const save = (id: string, data: Record<string, unknown>): void => void library.createEntry({ id, data: sanitizeEntryData({ day: '2026-12-11', loggedAt: T0, kind: 'trade', ...data }, T0) })
    save('entry-seen-0000001', { rawText: 'nice fvg on the 1m', confluences: [{ id: 'fvg', tf: '1m', origin: { from: 'words', key: 'confluence:fvg' } }] })
    save('entry-seen-0000002', { rawText: 'silver bullet window opens at 10', setup: 'silver-bullet', origins: { setup: { from: 'words', key: 'setup:silver-bullet' } } })
    save('entry-mood-0000003', { rawText: 'felt tired today' })
    save('entry-typed-000004', { rawText: 'short MES 6918 at 9:35', instrument: 'MES', direction: 'short', entryPrice: 691_800, entryMin: 9 * 60 + 35 })
    expect(library.db.noticeTypedSaid()).toBe(1)
    library.close()
  })

  it('says which slips went out of his dictionary in one plain line', () => {
    expect(forgottenWordsLine(['didnt', 'teh', 'im'])).toBe('Took didnt, teh and im out of your dictionary, so they are fixed again.')
    expect(forgottenWordsLine(['teh'])).toBe('Took teh out of your dictionary, so it is fixed again.')
    expect(forgottenWordsLine(['didnt', 'teh', 'im', 'thats', 'dont'])).toBe('Took didnt, teh, im and 2 more out of your dictionary, so they are fixed again.')
  })

  it('says how many in one plain line, with its n', () => {
    expect(typedSaidLine(12)).toBe('12 trades from your own words have no copier file behind them, so they now count as said only. Only trades from a copier file count: import your files and they count.')
    expect(typedSaidLine(1)).toBe('1 trade from your own words has no copier file behind it, so it now counts as said only. Only trades from a copier file count: import your files and they count.')
  })
})

describe('a copy made at a later start, after he started without one', () => {
  it('says it was made after this version ran and holds what it changed; it is made once, and the record is cleared', () => {
    const profile = tempDir()
    seedProfile(profile, '0.8.1')
    rmSync(backupDirOf(profile), { recursive: true, force: true })
    writeFileSync(backupDirOf(profile), 'a file where the backups folder has to be')
    const failed = prepareProfile({ profile, version: '0.9.0', now: T0 })
    expect(failed.atStart).toMatchObject({ state: 'failed', from: null, to: '0.9.0' })
    // "Start without the copy" (index.ts), and 0.9.0 runs.
    startedWithoutCopy(profile, '0.9.0', null, T0)
    runThisVersion(profile, '0.9.0', (library) => void library.createNote({ id: 'note-run-without-copy', title: 'Written by 0.9.0 with no copy', content: text('x'), tags: [], placement: { kind: 'row', index: 0 } }))
    // A second start that cannot make it either keeps that written down.
    expect(prepareProfile({ profile, version: '0.9.0', now: T0 + 1000 }).atStart).toMatchObject({ state: 'failed', from: null })
    startedWithoutCopy(profile, '0.9.0', null, T0 + 1000)
    runThisVersion(profile, '0.9.0')

    // Room again.
    rmSync(backupDirOf(profile))
    const later = prepareProfile({ profile, version: '0.9.0', now: T0 + DAY })
    expect(later.atStart).toMatchObject({ state: 'made', from: null, to: '0.9.0', occasion: 'late' })
    expect(startNotice(later.atStart)?.text).toBe('Trading Notes made the safety copy it could not make before 0.9.0 first ran. It also holds what 0.9.0 changed since then.')
    const [copy] = listCopies(profile)
    expect(copyTitle(describeCopy(copy!))).toBe('before 0.9.0 → 0.9.0 (made after 0.9.0 had run)')
    const readMe = readFileSync(join(copy!.dir, 'READ ME.txt'), 'utf8')
    expect(readMe).toContain(', at a later start of version 0.9.0, before it opened or changed anything.\r\nAn earlier start of 0.9.0 could not make its copy, and 0.9.0 was started without one.')
    expect(readMe).toContain('it is not exactly as the version before left your notes.')
    expect(readMe).not.toContain('the first time version 0.9.0 started')
    const held = new DatabaseSync(join(copy!.dir, 'library', 'notes.db'), { readOnly: true })
    expect(held.prepare(`SELECT title FROM notes WHERE id = 'note-run-without-copy'`).get()).toEqual({ title: 'Written by 0.9.0 with no copy' })
    held.close()
    expect(JSON.parse(readFileSync(join(profile, LAST_RUN_FILE), 'utf8'))).toEqual({ version: '0.9.0', at: T0 + DAY, closed: null })
    // Made once.
    runThisVersion(profile, '0.9.0')
    expect(prepareProfile({ profile, version: '0.9.0', now: T0 + 2 * DAY }).atStart).toEqual({ state: 'none' })
  })

  it('a version installed after one that ran without its copy makes an ordinary copy', () => {
    const profile = tempDir()
    seedProfile(profile, '0.6.1')
    startedWithoutCopy(profile, '0.9.0', null, T0)
    runThisVersion(profile, '0.9.0')
    expect(prepareProfile({ profile, version: '0.9.1', now: T0 + DAY }).atStart).toMatchObject({ state: 'made', from: '0.9.0', to: '0.9.1', occasion: 'first' })
  })
})

describe('what he is told', () => {
  const item = (id: UpgradeCopyItem['id'], state: UpgradeCopyItem['state']): UpgradeCopyItem => ({ id, state, bytes: state === 'absent' ? 0 : 10, files: 1, note: null })

  it('before a restore: what goes back, what the copy had none of, and that what is here now is kept', () => {
    const full = { items: [item('notes', 'copied'), item('localStorage', 'copied'), item('indexedDB', 'copied'), item('provider', 'copied'), item('videoLinks', 'copied'), item('replayFolder', 'absent')] }
    expect(restoreWarning(full, 'Fri, Dec 11, 9:00 AM')).toBe(
      'Restoring puts back your notes, trade journal and settings; Q’s memory and check-ins, your drafts and window choices; what you told Q at the chart, chart frames and saved prices; Q’s AI setting; the links to your trade videos exactly as they were on Fri, Dec 11, 9:00 AM. What you wrote in them since then is replaced. ' +
        'This copy has none of these, so any you have now are set aside too: where your replays are kept. ' +
        'What is here now is copied aside first, so the restore can be undone. Trading Notes restarts to do it.'
    )
    // A 0.6.x copy had no Q stores: the ones made since go aside, kept in the copy made first.
    const old = { items: [item('notes', 'copied'), item('localStorage', 'absent'), item('indexedDB', 'absent'), item('provider', 'absent'), item('videoLinks', 'absent'), item('replayFolder', 'absent')] }
    expect(restoreWarning(old, 'Fri, Dec 11, 9:00 AM')).toBe(
      'Restoring puts back your notes, trade journal and settings exactly as it was on Fri, Dec 11, 9:00 AM. What you wrote in it since then is replaced. ' +
        'This copy has none of these, so any you have now are set aside too: Q’s memory and check-ins, your drafts and window choices; what you told Q at the chart, chart frames and saved prices; Q’s AI setting; the links to your trade videos; where your replays are kept. ' +
        'What is here now is copied aside first, so the restore can be undone. Trading Notes restarts to do it.'
    )
    // A folder left out for its size is neither put back nor set aside, so it is not named.
    expect(restoreWarning({ items: [item('notes', 'copied'), item('indexedDB', 'skipped')] }, 'then')).not.toContain('told Q')
  })

  it('the restore of a 0.6.x copy sets aside the Q stores made since, and keeps them in the copy made first', () => {
    const profile = tempDir()
    seedProfile(profile, '0.6.1')
    const name = (prepareProfile({ profile, version: '0.9.0', now: T0 }).atStart as { name: string }).name
    runThisVersion(profile, '0.9.0')
    // Q in 0.9.0: its stores appear.
    writeFileSync(join(profile, 'q-provider.json'), JSON.stringify({ provider: 'ollama', model: 'gemma3:4b', encrypted: '' }))
    mkdirSync(join(profile, 'IndexedDB', 'file__0.indexeddb.leveldb'), { recursive: true })
    writeFileSync(join(profile, 'IndexedDB', 'file__0.indexeddb.leveldb', '000003.log'), 'Q made this in 0.9.0')
    const made = filesOf(profile, ['IndexedDB', 'q-provider.json'])
    requestRestore(profile, name, T0 + DAY)
    const report = prepareProfile({ profile, version: '0.9.0', now: T0 + DAY })
    expect(report.restore).toMatchObject({ ok: true, name })
    expect(existsSync(join(profile, 'IndexedDB'))).toBe(false)
    expect(existsSync(join(profile, 'q-provider.json'))).toBe(false)
    const safety = join(backupDirOf(profile), (report.restore as { safety: string }).safety)
    expect(filesOf(safety, ['IndexedDB', 'q-provider.json'])).toEqual(made)
  })

  it("the OpenAI line: the setting with its key, the setting alone, or the key alone once another engine was chosen", () => {
    expect(cloudKeptLine('setting-and-key')).toBe('The OpenAI setting and key saved by an earlier version are kept on this computer and not used: Q runs without them.')
    expect(cloudKeptLine('setting')).toBe('The OpenAI setting saved by an earlier version is kept on this computer and not used: Q runs without it.')
    expect(cloudKeptLine('key')).toBe('The OpenAI key saved earlier is kept on this computer and not used: Q runs without it.')
  })
})

describe("Q's OpenAI setting from 0.8.1", () => {
  it('is reported as kept and unused while the developer setting is off, and the file is never changed', () => {
    const profile = tempDir()
    seedProfile(profile, '0.8.1')
    prepareProfile({ profile, version: '0.9.0', now: T0 })
    expect(cloudKept(profile, false)).toBe('setting-and-key')
    expect(cloudKept(profile, true)).toBeNull()
    expect(readFileSync(join(profile, 'q-provider.json'), 'utf8')).toBe(PROVIDER_081)
    writeFileSync(join(profile, 'q-provider.json'), JSON.stringify({ provider: 'openai', model: 'gpt-4.1-mini', encrypted: '' }))
    expect(cloudKept(profile, false)).toBe('setting')
    // Another engine chosen since, the key still in the file: kept, unused, and said.
    writeFileSync(join(profile, 'q-provider.json'), JSON.stringify({ provider: 'ollama', model: 'gemma3:4b', encrypted: 'b3BhcXVl' }))
    expect(cloudKept(profile, false)).toBe('key')
    expect(cloudKept(profile, true)).toBeNull()
    writeFileSync(join(profile, 'q-provider.json'), JSON.stringify({ provider: 'ollama', model: 'gemma3:4b', encrypted: '' }))
    expect(cloudKept(profile, false)).toBeNull()
    rmSync(join(profile, 'q-provider.json'))
    expect(cloudKept(profile, false)).toBeNull()
  })
})
