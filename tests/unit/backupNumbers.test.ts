import { createWriteStream } from 'node:fs'
import { join } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { afterEach, describe, expect, it } from 'vitest'
import yazl from 'yazl'
import { sanitizeDoc } from '@shared/content'
import { BackupReader, exportBackup, importBackup } from '../../src/main/store/backup'
import { Library } from '../../src/main/store/library'
import { cleanupTempDirs, tempDir, text } from './helpers'

afterEach(cleanupTempDirs)
const APP = { appVersion: '0.0.0-test' }

/** A real backup of one note and one trade, its data changed by hand and put back. */
async function backupWith(change: (data: { notes: Array<Record<string, unknown>>; journal: { entries: Array<Record<string, unknown>> } }) => void): Promise<string> {
  const source = new Library(tempDir())
  source.createNote({ id: 'from-backup-0001', title: null, content: text('words from the backup'), tags: [], placement: { kind: 'row', index: 0 } })
  source.createEntry({ id: 'entry-backup-0001', data: { kind: 'trade', day: '2026-12-21', rawText: 'made up' } as never })
  const whole = join(tempDir(), 'whole.tnbackup')
  await exportBackup(source, whole, APP.appVersion)
  source.close()
  const { default: yauzl } = await import('yauzl')
  const files = await new Promise<Map<string, Buffer>>((done, fail) => {
    const got = new Map<string, Buffer>()
    yauzl.open(whole, { lazyEntries: true }, (error, zip) => {
      if (error) return fail(error)
      zip.on('entry', (entry) => zip.openReadStream(entry, (_e, stream) => {
        const parts: Buffer[] = []
        stream!.on('data', (part: Buffer) => parts.push(part)).on('end', () => { got.set(entry.fileName, Buffer.concat(parts)); zip.readEntry() })
      }))
      zip.on('end', () => done(got))
      zip.readEntry()
    })
  })
  const data = JSON.parse(files.get('data.json')!.toString('utf8'))
  change(data)
  const out = new yazl.ZipFile()
  for (const [name, bytes] of files) out.addBuffer(name === 'data.json' ? Buffer.from(JSON.stringify(data)) : bytes, name)
  out.end()
  const path = join(tempDir(), 'changed.tnbackup')
  await pipeline(out.outputStream, createWriteStream(path))
  return path
}

describe('a backup whose numbers are not dates', () => {
  for (const [what, value] of [['past what a number holds', 1e18], ['past the last date', 9e15], ['before 1970', -5], ['with a fraction', 1797000000000.5]] as const) {
    it(`${what}: the words come in and every note still opens`, async () => {
      const path = await backupWith((data) => {
        for (const row of [...data.notes, ...data.journal.entries]) Object.assign(row, { createdAt: value, updatedAt: value, revision: value })
      })
      const dir = tempDir()
      const lib = new Library(dir)
      lib.createNote({ id: 'his-own-note-01', title: null, content: text('his own words'), tags: [], placement: { kind: 'row', index: 0 } })
      const reader = await BackupReader.open(path)
      await importBackup(lib, reader, 'merge', APP)
      reader.close()
      lib.close()
      const again = new Library(dir)
      expect(again.listLive().map((note) => note.plainText).sort()).toEqual(['his own words', 'words from the backup'])
      expect(again.openJournal('America/Chicago').entries).toHaveLength(1)
      for (const note of again.listLive()) {
        expect(Number.isSafeInteger(note.revision)).toBe(true)
        expect(Number.isNaN(new Date(note.createdAt).getTime())).toBe(false)
      }
      again.close()
    })
  }

  it('a notes file that already holds such a number is put right when it is opened', () => {
    const dir = tempDir()
    const lib = new Library(dir)
    lib.createNote({ id: 'his-own-note-01', title: null, content: text('his own words'), tags: [], placement: { kind: 'row', index: 0 } })
    ;(lib.db as unknown as { db: { exec(sql: string): void } }).db.exec('UPDATE notes SET created_at = 1000000000000000000, revision = 1000000000000000000')
    lib.close()
    const again = new Library(dir)
    expect(again.listLive().map((note) => note.plainText)).toEqual(['his own words'])
    again.close()
  })
})

it('only the app’s own kinds of block come in, whatever they are called', () => {
  for (const type of ['constructor', 'toString', '__proto__', 'hasOwnProperty', 'valueOf']) {
    const doc = sanitizeDoc({ type: 'doc', content: [{ type }, { type: 'paragraph', content: [{ type: 'text', text: 'words that must stay' }] }] })
    expect(doc.content?.map((node) => node.type), type).toEqual(['paragraph'])
  }
})
