/** A missing, empty or damaged notes file, and the way back from it (src/main/store/recover.ts). Everything here is made up. */
import { closeSync, existsSync, openSync, readdirSync, readFileSync, renameSync, rmSync, statSync, truncateSync, writeFileSync, writeSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { ctMoment } from '@shared/bias/clock'
import { sanitizeEntryData } from '@shared/trades/sanitize'
import { dailyCopyAtStart } from '../../src/main/store/dailyCopy'
import { Library } from '../../src/main/store/library'
import { checkNotesFile } from '../../src/main/store/notesCheck'
import { finishRecovery, newestGoodCopy, prepareRecovery } from '../../src/main/store/recover'
import { listCopies, notesDamage, prepareProfile } from '../../src/main/store/upgradeCopy'
import { cleanupTempDirs, makePng, startDaily, tempDir, text } from './helpers'
import { NOTE_PLAN, runThisVersion, seedProfile } from './upgrade-seed'

afterEach(cleanupTempDirs)

const EIGHT = ctMoment('2026-12-14', 8 * 60)
const PAGE = 4096
const start = (profile: string, now = EIGHT) => prepareProfile({ profile, version: '1.0.0', now })
const notes = (profile: string): string => join(profile, 'library', 'notes.db')

/** A profile whose copy was made at 8:00, with words of 9:00 that no copy has. */
function used(count = 40): string {
  const profile = tempDir()
  seedProfile(profile, '0.8.1')
  runThisVersion(profile, '1.0.0', (library) => {
    for (let n = 0; n < count; n++) {
      library.createNote({ id: `note-made-up-${n}`, title: `Made up ${n}`, content: text(`Words ${n} `.repeat(60)), tags: [], placement: { kind: 'row', index: 0 } })
      library.createEntry({ id: `entry-made-up-${n}`, data: sanitizeEntryData({ day: '2026-12-11', loggedAt: EIGHT, kind: 'trade', instrument: 'MES', rawText: `Trade ${n} `.repeat(40) }, EIGHT) })
    }
  })
  start(profile)
  expect(dailyCopyAtStart({ profile, version: '1.0.0', now: EIGHT }).state).toBe('none') // the update's copy is today's
  runThisVersion(profile, '1.0.0', (library) => {
    const plan = library.db.getNote(NOTE_PLAN)!
    library.saveNote({ id: NOTE_PLAN, expectedRevision: plan.revision, content: text('Changed after the copy.') })
    library.createNote({ id: 'note-after-copy-01', title: 'After', content: text('Written after the copy.'), tags: [], placement: { kind: 'row', index: 0 } })
    library.createEntry({ id: 'entry-after-copy-1', data: sanitizeEntryData({ day: '2026-12-14', loggedAt: EIGHT, kind: 'trade', instrument: 'MES', rawText: 'Traded after the copy.' }, EIGHT) })
  }, EIGHT + 3_600_000)
  return profile
}

function spoil(file: string, at: number, bytes: Buffer): void {
  const handle = openSync(file, 'r+')
  writeSync(handle, bytes, 0, bytes.length, at)
  closeSync(handle)
}

/** The start stops at the damage, he takes the copy, and the next look finds nothing wrong. */
function recover(profile: string) {
  const report = start(profile)
  expect(report.damage).toBeTruthy()
  const recovery = prepareRecovery(profile, report.damage!)
  const aside = finishRecovery(profile, EIGHT)
  expect(start(profile).damage).toBeUndefined()
  return { recovery, aside }
}

describe('a notes file that is not as it should be', () => {
  it('a new install, a whole file and one a crash left are not damaged', () => {
    const fresh = tempDir()
    expect(notesDamage(fresh)).toBeNull()
    expect(start(fresh).damage).toBeUndefined()
    const profile = used(3)
    expect(notesDamage(profile)).toBeNull()
    const library = new Library(join(profile, 'library'))
    library.createNote({ id: 'note-in-the-wal-01', title: 'In the write-ahead file', content: text('x'), tags: [], placement: { kind: 'row', index: 0 } })
    // As a crash leaves it: the write-ahead file still there.
    const crashed = tempDir()
    seedProfile(crashed, '0.8.1')
    for (const name of ['notes.db', 'notes.db-wal']) writeFileSync(join(crashed, 'library', name), readFileSync(join(profile, 'library', name)))
    library.close()
    expect(statSync(join(crashed, 'library', 'notes.db-wal')).size).toBeGreaterThan(0)
    expect(notesDamage(crashed)).toBeNull()
  })

  it.each([
    ['empty', (file: string) => truncateSync(file, 0)],
    ['missing', (file: string) => rmSync(file)],
    ['damaged', (file: string) => truncateSync(file, 6 * PAGE + 100)],
    ['damaged', (file: string) => spoil(file, 0, Buffer.from('not a database at all'))]
  ] as const)('%s: the start stops, nothing is copied over the good copies, and the newest one is put back', (damage, harm) => {
    const profile = used(5)
    const copies = listCopies(profile).map((copy) => copy.name)
    harm(notes(profile))
    const report = start(profile, EIGHT + 86_400_000)
    expect(report).toEqual({ atStart: { state: 'none' }, restore: null, halfway: false, damage })
    expect(listCopies(profile).map((copy) => copy.name)).toEqual(copies)

    const { recovery, aside } = recover(profile)
    expect(recovery.copy!.name).toBe(copies[0])
    expect(recovery.counts.notes).toBeGreaterThanOrEqual(8)
    // What was there is set aside, never deleted.
    expect(aside === null).toBe(damage === 'missing' || damage === 'empty')
    if (aside) expect(existsSync(join(profile, 'library', 'backups', aside, 'notes.db'))).toBe(true)
    const library = new Library(join(profile, 'library'))
    expect(library.listLive().map((note) => note.title)).toContain('Made up 4')
    library.close()
  })

  it('whatever page is spoilt, nothing the copy has is lost, and what was written since comes along unless it was on that page', () => {
    const profile = used()
    const whole = readFileSync(notes(profile))
    const pages = whole.length / PAGE
    let found = 0
    let kept = 0
    for (let page = 1; page < pages; page++) {
      writeFileSync(notes(profile), whole)
      spoil(notes(profile), page * PAGE, Buffer.alloc(PAGE, 0xa5))
      const damage = notesDamage(profile)
      if (!damage) continue // a free page: nothing of his is on it
      found++
      const recovery = prepareRecovery(profile, damage)
      expect(recovery.counts.notes, `page ${page}`).toBeGreaterThanOrEqual(43)
      expect(recovery.counts.trades, `page ${page}`).toBeGreaterThanOrEqual(43)
      expect(recovery.since.notes).toBeLessThanOrEqual(44)
      if (recovery.counts.notes === 44 && recovery.counts.trades === 44) kept++
    }
    expect(found).toBeGreaterThan(20)
    // One page holds the new note, one the new trade: from every other one both are there.
    expect(found - kept).toBeLessThanOrEqual(4)
  }, 120_000)

  it('brings the words written after the copy, the pictures they use and the board as it was', () => {
    const profile = used()
    const file = readFileSync(notes(profile))
    const at = file.indexOf('Words 17 Words 17')
    expect(at).toBeGreaterThan(0)
    spoil(notes(profile), Math.floor(at / PAGE) * PAGE, Buffer.alloc(PAGE, 0xa5))
    const { recovery, aside } = recover(profile)
    expect(recovery.since).toEqual({ notes: 2, trades: 1 })
    expect(recovery.counts).toEqual({ notes: 44, trades: 44 })
    expect(readdirSync(join(profile, 'library', 'backups', aside!)).sort()).toEqual(['READ ME.txt', 'notes.db'])
    const library = new Library(join(profile, 'library'))
    expect(library.db.getNote(NOTE_PLAN)!.plainText).toBe('Changed after the copy.')
    expect(library.db.getNote('note-after-copy-01')!.plainText).toBe('Written after the copy.')
    expect(library.db.getNote('note-made-up-17')!.plainText).toContain('Words 17')
    expect(library.layoutState().layout.rows[0]!.notes).toEqual(['note-after-copy-01'])
    expect(library.db.listAttachments().filter((row) => library.db.isAttachmentReferenced(row.id))).toHaveLength(1)
    // While the damaged file is there no picture goes: a note it still holds may show it.
    const picture = library.importImage({ bytes: makePng(3, 3, [9, 9, 9]), name: null, width: 3, height: 3, preview: null })
    library.db.deleteAttachment(picture.id)
    startDaily(library, EIGHT, 30)
    expect(library.attachments.fileNames().filter((name) => name.startsWith(picture.id))).toHaveLength(1)
    library.close()
  })

  it('with no copy: what can still be read, else new notes; the file is kept all the same', () => {
    const profile = used()
    rmSync(join(profile, 'library', 'backups'), { recursive: true })
    const at = readFileSync(notes(profile)).indexOf('Words 17 Words 17')
    spoil(notes(profile), Math.floor(at / PAGE) * PAGE, Buffer.alloc(PAGE, 0xa5))
    const damage = notesDamage(profile)!
    const recovery = prepareRecovery(profile, damage)
    expect(recovery.copy).toBeNull()
    expect(recovery.counts.trades).toBe(44)
    expect(recovery.counts.notes).toBeGreaterThan(30)
    spoil(notes(profile), 0, Buffer.from('nothing to read'))
    expect(prepareRecovery(profile, 'damaged').counts).toEqual({ notes: 0, trades: 0 })
    const aside = finishRecovery(profile, EIGHT)
    expect(existsSync(join(profile, 'library', 'backups', aside!, 'notes.db'))).toBe(true)
    expect(checkNotesFile(notes(profile))).toEqual({ notes: 0, trades: 0 })
    expect(start(profile).damage).toBeUndefined()
  })

  it('takes the newest copy that is whole, and what a restore replaced only when there is no other', () => {
    const profile = used(2)
    dailyCopyAtStart({ profile, version: '1.0.0', now: EIGHT + 86_400_000 })
    const [daily, update] = listCopies(profile)
    expect(newestGoodCopy(profile)!.name).toBe(daily!.name)
    spoil(join(daily!.dir, 'library', 'notes.db'), PAGE, Buffer.alloc(PAGE, 0xa5))
    expect(newestGoodCopy(profile)!.name).toBe(update!.name)
    const manifest = JSON.parse(readFileSync(join(update!.dir, 'manifest.json'), 'utf8')) as Record<string, unknown>
    writeFileSync(join(daily!.dir, 'manifest.json'), JSON.stringify({ ...manifest, kind: 'before-restore', seq: 99 }))
    writeFileSync(join(daily!.dir, 'library', 'notes.db'), readFileSync(join(update!.dir, 'library', 'notes.db')))
    expect(newestGoodCopy(profile)!.name).toBe(update!.name)
    renameSync(update!.dir, join(profile, 'moved-away'))
    expect(newestGoodCopy(profile)!.name).toBe(daily!.name)
  })
})
