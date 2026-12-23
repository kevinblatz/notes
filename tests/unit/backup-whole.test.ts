/** What a backup holds and what an import puts right: damaged pictures, what a newer version wrote, Q's memory, video links, what is in Trash. Everything here is made up. */
import { readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { defaultJournalConfig } from '@shared/trades/defaults'
import { sanitizeEntryData, sanitizeJournalConfig } from '@shared/trades/sanitize'
import type { EntryData, JournalConfig } from '@shared/trades/types'
import type { ImportMode, ImportResult, RichDoc } from '@shared/types'
import { BackupReader, exportBackup, importBackup, summarize, type VideoLink } from '../../src/main/store/backup'
import { Library } from '../../src/main/store/library'
import { TradeVideoStore } from '../../src/main/qTradeVideoStore'
import { cleanupTempDirs, makePng, tempDir, text } from './helpers'

const opened: Array<{ close: () => void }> = []
const keep = <T extends { close: () => void }>(thing: T): T => (opened.push(thing), thing)
afterEach(() => {
  for (const thing of opened.splice(0)) thing.close()
  cleanupTempDirs()
})

const APP = { appVersion: '1.0.0' }
const NOW = Date.UTC(2026, 11, 14, 21, 0)
const atEnd = { kind: 'row' as const, index: 9999 }
const RED = makePng(8, 6, [200, 30, 30])
const open = (): Library => keep(new Library(tempDir()))
const showing = (attachmentId: string): RichDoc => ({ type: 'doc', content: [{ type: 'noteImage', attrs: { attachmentId, width: 100, caption: '', naturalWidth: 8, naturalHeight: 6 } }] })
const picture = (lib: Library, bytes = RED, id?: string): string => lib.importImage({ bytes, name: null, width: 8, height: 6, preview: null, id }).id
const note = (lib: Library, id: string, content: RichDoc, title: string | null = null): void => void lib.createNote({ id, title, content, tags: [], placement: atEnd })
const fileOf = (lib: Library, id: string): string => lib.attachments.originalPath(lib.getAttachment(id)!)

async function backup(lib: Library, version = APP.appVersion): Promise<string> {
  const file = join(tempDir(), 'made.tnbackup')
  await exportBackup(lib, file, version)
  return file
}
async function bring(lib: Library, file: string, mode: ImportMode, videos?: () => VideoLink[]): Promise<ImportResult & { videos: VideoLink[] }> {
  const reader = await BackupReader.open(file)
  try {
    return { ...(await importBackup(lib, reader, mode, { ...APP, videos })), videos: reader.videos }
  } finally {
    reader.close()
  }
}

describe('a picture whose file is damaged', () => {
  it.each([
    ['empty', () => Buffer.alloc(0)],
    ['full of zeros at its full size', () => Buffer.alloc(RED.length)]
  ])('(%s) is told at export, and not written as if it were one', async (_, damaged) => {
    const lib = open()
    const id = picture(lib)
    note(lib, 'note-00000001', showing(id))
    note(lib, 'note-00000002', showing(picture(lib, makePng(3, 3, [1, 2, 3]))))
    writeFileSync(fileOf(lib, id), damaged())
    const file = join(tempDir(), 'x.tnbackup')
    expect(await exportBackup(lib, file, APP.appVersion)).toMatchObject({ noteCount: 2, attachmentCount: 1, missingFiles: 1 })
    const reader = keep(await BackupReader.open(file))
    expect(reader.missingAttachmentIds()).toEqual([id])
  })

  it('that still opens is taken as it is now, and told', async () => {
    const lib = open()
    const id = picture(lib)
    note(lib, 'note-00000001', showing(id))
    writeFileSync(fileOf(lib, id), RED.subarray(0, RED.length - 8))
    const file = join(tempDir(), 'x.tnbackup')
    expect(await exportBackup(lib, file, APP.appVersion)).toMatchObject({ attachmentCount: 1, missingFiles: 1 })
    const reader = keep(await BackupReader.open(file))
    expect((await reader.readAttachment(id))?.bytes.length).toBe(RED.length - 8)
    // And such a one never takes the place of the whole one here.
    writeFileSync(fileOf(lib, id), RED)
    await bring(lib, file, 'merge')
    expect(readFileSync(fileOf(lib, id)).equals(RED)).toBe(true)
  })

  it.each(['merge', 'replace'] as const)('is whole again after an import (%s), for a note and for a trade that are here already', async (mode) => {
    const lib = open()
    const zeros = picture(lib)
    const gone = picture(lib, makePng(5, 5, [30, 30, 200]))
    note(lib, 'note-00000001', showing(zeros), 'mine')
    lib.createEntry({ id: 'entry-00000001', data: sanitizeEntryData({ day: '2026-12-14', loggedAt: NOW, rawText: 'a trade', shots: [{ id: 's1', attachmentId: gone, role: 'entry', caption: '' }] }, NOW) })
    const file = await backup(lib)
    writeFileSync(fileOf(lib, zeros), Buffer.alloc(RED.length))
    rmSync(fileOf(lib, gone))
    expect(await bring(lib, file, mode)).toMatchObject({ attachmentsImported: 2, missingAttachments: 0 })
    expect(readFileSync(fileOf(lib, zeros)).equals(RED)).toBe(true)
    expect(await lib.attachments.check(lib.getAttachment(gone)!)).toEqual({ is: 'whole' })
    expect(lib.listLive()).toHaveLength(1)
    expect(await bring(lib, file, 'merge')).toMatchObject({ attachmentsImported: 0, missingAttachments: 0 })
  })

  it('is kept here as it is when the backup has nothing better', async () => {
    const lib = open()
    const id = picture(lib)
    note(lib, 'note-00000001', showing(id))
    rmSync(fileOf(lib, id))
    const file = await backup(lib)
    writeFileSync(fileOf(lib, id), RED)
    const result = await bring(lib, file, 'replace')
    expect(result.missingAttachments).toBe(0)
    expect(readFileSync(fileOf(lib, id)).equals(RED)).toBe(true)
  })
})

describe('what a newer version wrote', () => {
  const newer = { day: '2026-12-14', loggedAt: NOW, rawText: 'a trade', mood: { score: 4 }, legs: [{ id: 'l1', accountId: 'acct-1', status: 'taken', netCents: 5000, slippage: 2 }], shots: [{ id: 's1', attachmentId: 'att-00000001', role: 'entry', caption: '', drawing: [1, 2] }] }

  it('is kept by every write here and in a backup, on a trade, a day and the setup', async () => {
    const lib = open()
    lib.createEntry({ id: 'entry-00000001', data: newer as unknown as EntryData })
    lib.createEntry({ id: 'entry-00000002', data: { kind: 'day', day: '2026-12-14', rawText: 'the day', weather: 'rain' } as unknown as EntryData })
    lib.saveJournalConfig({ ...defaultJournalConfig(), playbook: ['a'], ui: { ...defaultJournalConfig().ui, density: 'tight' } } as unknown as JournalConfig)
    const held = lib.db.getEntry('entry-00000001')!
    lib.saveEntry({ id: held.id, expectedRevision: 1, data: { ...held.data, rawText: 'a trade, written on in this version' } })
    const other = open()
    await bring(other, await backup(lib), 'replace')
    for (const where of [lib, other]) {
      expect(where.db.getEntry('entry-00000001')!.data).toMatchObject({ rawText: 'a trade, written on in this version', mood: { score: 4 }, legs: [{ slippage: 2 }], shots: [{ drawing: [1, 2] }] })
      expect(where.db.getEntry('entry-00000002')!.data).toMatchObject({ kind: 'day', weather: 'rain' })
      expect(where.getJournalConfig()).toMatchObject({ playbook: ['a'], ui: { density: 'tight' } })
    }
  })

  it('never a key this version knows with a value it cannot use, nor one that is not a name, nor without end', () => {
    const data = sanitizeEntryData(JSON.parse(`{"starredAt":"x","label":7,"book":"other","__proto__":{"bad":1},"a b":1,"constructor":2,"huge":"${'x'.repeat(70_000)}","fine":1}`), NOW) as unknown as Record<string, unknown>
    expect(Object.keys(data).filter((key) => !(key in sanitizeEntryData({}, NOW)))).toEqual(['fine'])
    expect(sanitizeEntryData(data, NOW)).toEqual(data)
    expect(sanitizeJournalConfig({ importing: 'x', later: { a: 1 } })).toEqual({ ...sanitizeJournalConfig({}), later: { a: 1 } })
  })

  it('a backup from a newer version says to update first; one of this version or before says nothing', async () => {
    const lib = open()
    note(lib, 'note-00000001', text('words'))
    const told = async (made: string, here: string): Promise<string[]> => summarize(lib, keep(await BackupReader.open(await backup(lib, made))), here).warnings
    expect(await told('1.10.0', '1.9.2')).toEqual([expect.stringContaining('newer version of the app (1.10.0). Update this one first')])
    expect(await told('1.0.0', '1.0.0')).toEqual([])
    expect(await told('0.8.1', '1.0.0')).toEqual([])
    expect(await told('0.0.0-test', '1.0.0')).toEqual([])
  })
})

it('Q’s memory and the window’s other stores are in the backup and come out of it; a file without them says nothing', async () => {
  const lib = open()
  note(lib, 'note-00000001', text('words'))
  const without = await backup(lib)
  lib.savePageStore({ 'tn.q.coach.1': '{"facts":["wait for the retest"]}', 'tn.day.draft.2026-12-14': 'not placed yet' })
  const file = await backup(lib)
  const other = open()
  expect((await bring(other, file, 'merge')).page).toEqual({ 'tn.q.coach.1': '{"facts":["wait for the retest"]}', 'tn.day.draft.2026-12-14': 'not placed yet' })
  expect(await bring(other, without, 'merge')).not.toHaveProperty('page')
})

it('two Replaces in one second leave two safety copies, each with what was there before it', async () => {
  const lib = open()
  note(lib, 'note-00000001', text('mine'))
  const other = open()
  note(other, 'note-00000002', text('another PC'))
  const theirs = await backup(other)
  const holds = async (file: string): Promise<string[]> => {
    const into = open()
    await bring(into, file, 'replace')
    return into.db.listAll().map((row) => row.id)
  }
  const clock = vi.spyOn(Date, 'now').mockReturnValue(NOW)
  let first: ImportResult, second: ImportResult
  try {
    first = await bring(lib, theirs, 'replace')
    // Undone at once: the copy it reads from is the one a second copy of the same name would write over.
    second = await bring(lib, first.safetyBackupPath!, 'replace')
  } finally {
    clock.mockRestore()
  }
  expect(second.safetyBackupPath).not.toBe(first.safetyBackupPath)
  expect(await holds(first.safetyBackupPath!)).toEqual(['note-00000001'])
  expect(await holds(second.safetyBackupPath!)).toEqual(['note-00000002'])
})

describe('replay videos linked to a trade', () => {
  const linked = (store: TradeVideoStore, owner: string, created: number, name: string): void => {
    store.list({ id: owner, createdAt: created })
    store.putBack([{ owner, created, file: join(tempDir(), name), bytes: 64, signature: name.charCodeAt(0).toString(16).padStart(64, '0') }], () => true)
  }

  it('a Replace undone with its own safety copy has them again; an export names none', async () => {
    const lib = open()
    const profile = tempDir()
    const store = keep(new TradeVideoStore(profile))
    const mine = lib.createEntry({ id: 'entry-00000001', data: sanitizeEntryData({ day: '2026-12-14', loggedAt: NOW, rawText: 'a trade' }, NOW) }).entry
    linked(store, mine.id, mine.createdAt, 'a.mp4')
    const exported = await backup(lib)
    const reader = keep(await BackupReader.open(exported))
    expect(reader.videos).toEqual([])

    const other = open()
    note(other, 'note-00000001', text('another PC'))
    const exists = (owner: { id: string; createdAt: number }): boolean => lib.db.getEntry(owner.id)?.createdAt === owner.createdAt
    const replaced = await bring(lib, await backup(other), 'replace', () => store.links())
    store.forgetPurged('all', exists)
    expect(store.list(mine)).toEqual([])
    const back = await bring(lib, replaced.safetyBackupPath!, 'replace', () => store.links())
    store.putBack(back.videos, exists)
    store.putBack(back.videos, exists)
    expect(store.list(mine).map((video) => video.name)).toEqual(['a.mp4'])
  })

  it('never for a trade that is not here, nor a path that is none', () => {
    const store = keep(new TradeVideoStore(tempDir()))
    store.putBack([{ owner: 'entry-00000001', created: 1, file: '/made/up.mp4', bytes: 1, signature: '0'.repeat(64) }], () => false)
    store.putBack([{ owner: 'entry-00000001', created: 1, file: '//share/up.mp4', bytes: 1, signature: '0'.repeat(64) }], () => true)
    expect(store.links()).toEqual([])
  })
})

it('a note in Trash here is told by "Add to my notes", and stays there until he asks', async () => {
  const lib = open()
  note(lib, 'note-00000001', text('first'))
  note(lib, 'note-00000002', text('second'))
  const file = await backup(lib)
  lib.trashNote('note-00000001')
  expect(await bring(lib, file, 'merge')).toMatchObject({ added: 0, skipped: 2, copied: 0, inTrash: { notes: ['note-00000001'], entries: [] } })
  expect(lib.listLive()).toHaveLength(1)
})

it('a note he only wrote on since the backup is not copied beside itself; one he rewrote is, once', async () => {
  const lib = open()
  const lines = (...words: string[]): RichDoc => ({ type: 'doc', content: words.map((line) => ({ type: 'paragraph', content: [{ type: 'text', text: line }] })) })
  note(lib, 'note-00000001', lines('9:31 sweep', 'short'))
  note(lib, 'note-00000002', lines('a line that goes'))
  const file = await backup(lib)
  lib.saveNote({ id: 'note-00000001', expectedRevision: 1, title: 'Named since', content: lines('before', '9:31 sweep of the low', 'short from there', 'after') })
  lib.saveNote({ id: 'note-00000002', expectedRevision: 1, content: lines('another line') })
  expect(await bring(lib, file, 'merge')).toMatchObject({ added: 0, skipped: 1, copied: 1 })
  expect(await bring(lib, file, 'merge')).toMatchObject({ added: 0, skipped: 2, copied: 0 })
  expect(lib.listLive().map((item) => item.plainText).sort()).toEqual(['a line that goes', 'another line', 'before\n9:31 sweep of the low\nshort from there\nafter'])
})

it('an older version of the app reads the file: format 2, with only parts it does not look at added', async () => {
  const lib = open()
  note(lib, 'note-00000001', text('words'))
  const reader = keep(await BackupReader.open(await backup(lib)))
  expect(reader.manifest).toMatchObject({ formatVersion: 2, counts: { notes: 1 } })
})
