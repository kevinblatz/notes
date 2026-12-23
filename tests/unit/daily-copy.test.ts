/** The copy made by itself once every trading day (src/main/store/dailyCopy.ts). Everything here is made up. */
import { appendFileSync, copyFileSync, existsSync, readFileSync, rmSync, statSync, truncateSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { ctMoment, shiftDay, tradeDay } from '@shared/bias/clock'
import { dailyCopyAtStart, dailyCopyDue, dailyCopyRunning, KEEP_DAYS, KEEP_WEEKS } from '../../src/main/store/dailyCopy'
import { Library } from '../../src/main/store/library'
import { checkNotesFile } from '../../src/main/store/notesCheck'
import { checkCopy, listCopies, prepareProfile, requestRestore, type StoredCopy } from '../../src/main/store/upgradeCopy'
import { cleanupTempDirs, tempDir, text } from './helpers'
import { filesOf, NOTE_PLAN, runThisVersion, seedProfile, STORE_PARTS } from './upgrade-seed'

afterEach(cleanupTempDirs)

const DAY = '2026-12-14'
/** 8:02 AM Chicago on Monday 14 December 2026, and as many days later. */
const at = (days = 0, minutes = 8 * 60 + 2): number => ctMoment(shiftDay(DAY, days), minutes)
const start = (profile: string, now: number) => dailyCopyAtStart({ profile, version: '1.0.0', now })
const daily = (profile: string): StoredCopy[] => listCopies(profile).filter((copy) => copy.manifest.kind === 'daily')
const days = (profile: string): string[] => daily(profile).map((copy) => tradeDay(copy.manifest.createdAt))

const write = (profile: string, title: string, now: number): void =>
  runThisVersion(profile, '1.0.0', (library) => library.createNote({ id: `note-${title}-0000000`, title, content: text(title), tags: [], placement: { kind: 'row', index: 0 } }), now)

describe('the daily copy', () => {
  it('is made once a trading day at the first start, holds every store, and is not made of nothing', () => {
    const fresh = tempDir()
    expect(start(fresh, at())).toEqual({ state: 'none' })

    const profile = tempDir()
    seedProfile(profile, '0.8.1')
    const before = filesOf(profile, STORE_PARTS)
    expect(start(profile, at())).toEqual({ state: 'made' })
    expect(filesOf(profile, STORE_PARTS)).toEqual(before)
    const [copy] = daily(profile)
    expect(copy!.name).toMatch(/^daily-2026-12-14_\d{6}$/)
    expect(filesOf(copy!.dir, STORE_PARTS)).toEqual(before)
    expect(checkCopy(copy!, true)).toBeNull()
    expect(copy!.manifest.counts).toEqual({ notes: 3, trades: 3 })
    expect(readFileSync(join(copy!.dir, 'READ ME.txt'), 'utf8')).toContain('as it does once every trading day')

    // Later the same trading day: nothing. From 5 PM Chicago the next one has begun.
    expect(start(profile, at(0, 16 * 60 + 59))).toEqual({ state: 'none' })
    expect(start(profile, at(0, 17 * 60))).toEqual({ state: 'made' })
    expect(start(profile, at(1))).toEqual({ state: 'none' })
    expect(days(profile)).toEqual(['2026-12-15', '2026-12-14'])
  })

  it('an update copy made today is today’s copy', () => {
    const profile = tempDir()
    seedProfile(profile, '0.8.1')
    expect(prepareProfile({ profile, version: '1.0.0', now: at() }).atStart.state).toBe('made')
    expect(start(profile, at())).toEqual({ state: 'none' })
    expect(start(profile, at(1))).toEqual({ state: 'made' })
  })

  it('after two months of use there are 7 days and 4 weeks of copies, and the newest misses nothing older than a day', () => {
    const profile = tempDir()
    seedProfile(profile, '0.8.1')
    for (let day = 0; day < 60; day++) {
      expect(start(profile, at(day)).state).toBe('made')
      write(profile, `Day${day}`, at(day, 9 * 60))
    }
    const kept = daily(profile)
    expect(kept.length).toBe(KEEP_DAYS + KEEP_WEEKS)
    expect(days(profile).slice(0, KEEP_DAYS)).toEqual(Array.from({ length: KEEP_DAYS }, (_, i) => shiftDay(DAY, 59 - i)))
    // One a week before those, each the last of its week.
    const weekly = days(profile).slice(KEEP_DAYS)
    expect(weekly).toEqual(['2027-02-04', '2027-01-31', '2027-01-24', '2027-01-17'])
    expect(kept[0]!.manifest.counts).toEqual({ notes: 3 + 59, trades: 3 })
    for (const copy of kept) expect(checkCopy(copy, true)).toBeNull()
    // Sixty starts and sixty days of writing are a lot of files for a slow disk; the time is not what is tested.
  }, 120_000)

  it('takes over what Q’s stores have not written since, and copies them in full again in a new week', () => {
    const profile = tempDir()
    seedProfile(profile, '0.8.1')
    const table = join('IndexedDB', 'file__0.indexeddb.leveldb', '000005.ldb')
    const log = join('Local Storage', 'leveldb', '000003.log')
    start(profile, at())
    appendFileSync(join(profile, log), 'made-up: one more line')
    start(profile, at(1))
    start(profile, at(7))
    const [nextWeek, tuesday, monday] = daily(profile)
    const inode = (copy: StoredCopy, path: string): number => statSync(join(copy.dir, path)).ino
    expect(inode(tuesday!, table)).toBe(inode(monday!, table))
    expect(inode(tuesday!, log)).not.toBe(inode(monday!, log))
    expect(inode(nextWeek!, table)).not.toBe(inode(tuesday!, table))
    for (const copy of [nextWeek!, tuesday!, monday!]) expect(checkCopy(copy, true)).toBeNull()
    expect(readFileSync(join(tuesday!.dir, log), 'utf8')).toContain('one more line')
    expect(readFileSync(join(monday!.dir, log), 'utf8')).not.toContain('one more line')
  })

  it('never keeps a damaged one, and nothing good goes for it', () => {
    const profile = tempDir()
    seedProfile(profile, '0.8.1')
    for (let day = 0; day < KEEP_DAYS; day++) start(profile, at(day))
    const good = days(profile)
    const file = join(profile, 'library', 'notes.db')
    truncateSync(file, statSync(file).size - 8192)
    const result = start(profile, at(KEEP_DAYS))
    expect(result.state).toBe('failed')
    expect(days(profile)).toEqual(good)
    expect(listCopies(profile).every((copy) => checkCopy(copy, true) === null)).toBe(true)
  })

  it('is made by the running app when a new trading day begins, while he goes on writing; Q’s stores follow at the next start', async () => {
    const profile = tempDir()
    seedProfile(profile, '0.8.1')
    start(profile, at())
    const library = new Library(join(profile, 'library'), { now: () => at(0, 17 * 60) })
    try {
      expect(dailyCopyDue(profile, at(0, 16 * 60), false)).toBe(false)
      const note = library.db.getNote(NOTE_PLAN)!
      const saved = library.saveNote({ id: NOTE_PLAN, expectedRevision: note.revision, content: text('Last words before the copy.') })
      expect(saved.ok).toBe(true)
      const running = dailyCopyRunning({ profile, version: '1.0.0', now: at(0, 17 * 60 + 5) }, (file) => library.db.copyTo(file))
      library.createNote({ id: 'note-while-copying-1', title: 'While it copies', content: text('x'), tags: [], placement: { kind: 'row', index: 0 } })
      expect(await running).toEqual({ state: 'made' })
      expect(await dailyCopyRunning({ profile, version: '1.0.0', now: at(1) }, (file) => library.db.copyTo(file))).toEqual({ state: 'none' })
    } finally {
      library.close()
    }
    const [copy] = daily(profile)
    expect(copy!.manifest.running).toBe(true)
    expect(copy!.manifest.items.filter((item) => item.state === 'copied').map((item) => item.id)).toEqual(['notes', 'provider', 'videoLinks'])
    expect(checkCopy(copy!, true)).toBeNull()
    expect(existsSync(join(profile, 'library', 'backups', '.tn-daily.db'))).toBe(false)
    const held = new Library(join(copy!.dir, 'library'))
    expect(held.db.getNote(NOTE_PLAN)!.plainText).toBe('Last words before the copy.')
    held.close()

    // The next start still copies the whole of that day, and only the whole one stays.
    expect(start(profile, at(1))).toEqual({ state: 'made' })
    expect(start(profile, at(1, 9 * 60))).toEqual({ state: 'none' })
    expect(daily(profile).filter((item) => tradeDay(item.manifest.createdAt) === '2026-12-15').map((item) => item.manifest.running)).toEqual([undefined])
  })

  it('is put back like any copy', () => {
    const profile = tempDir()
    seedProfile(profile, '0.8.1')
    runThisVersion(profile, '1.0.0', () => undefined, at())
    prepareProfile({ profile, version: '1.0.0', now: at(-1) })
    start(profile, at())
    const [copy] = daily(profile)
    write(profile, 'After', at(0, 9 * 60))
    requestRestore(profile, copy!.name, at(0, 10 * 60))
    const report = prepareProfile({ profile, version: '1.0.0', now: at(0, 10 * 60) })
    expect(report.restore).toMatchObject({ ok: true, name: copy!.name })
    expect(checkNotesFile(join(profile, 'library', 'notes.db')).notes).toBe(3)
    expect(filesOf(profile, ['Local Storage', 'IndexedDB'])).toEqual(filesOf(copy!.dir, ['Local Storage', 'IndexedDB']))
  })

  it('says why when it could not be made', () => {
    const profile = tempDir()
    seedProfile(profile, '0.8.1')
    // Something in the way of the folder the copies go in.
    rmSync(join(profile, 'library', 'backups'), { recursive: true, force: true })
    writeFileSync(join(profile, 'library', 'backups'), 'not a folder')
    const result = start(profile, at())
    expect(result).toEqual({ state: 'failed', error: 'Something that is not a folder is in the way of the backups folder.' })
    copyFileSync(join(profile, 'library', 'notes.db'), join(profile, 'still-there.db'))
    expect(checkNotesFile(join(profile, 'still-there.db')).notes).toBe(3)
  })
})
