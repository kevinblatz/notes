/** A backup made on the PC opens on the Mac with everything in it, and the other way: whatever its file names, folders and line ends. Everything here is made up. */
import { join } from 'node:path'
import { afterEach, expect, it } from 'vitest'
import { defaultJournalConfig } from '@shared/trades/defaults'
import { sanitizeEntryData } from '@shared/trades/sanitize'
import type { ImportMode, ImportResult, RichDoc } from '@shared/types'
import { BackupReader, exportBackup, importBackup } from '../../src/main/store/backup'
import { Library } from '../../src/main/store/library'
import { cleanupTempDirs, makePng, tempDir } from './helpers'

const real = process.platform
const on = <T>(platform: string, work: () => T): T => {
  Object.defineProperty(process, 'platform', { value: platform })
  return work()
}
const opened: Library[] = []
const open = (): Library => (opened.push(new Library(tempDir())), opened.at(-1)!)
afterEach(() => {
  Object.defineProperty(process, 'platform', { value: real })
  for (const library of opened.splice(0)) library.close()
  cleanupTempDirs()
})

const NOW = Date.UTC(2026, 10, 16, 21, 0)
const CHART = makePng(9, 7, [20, 120, 90])
const DRAWING = makePng(6, 6, [200, 30, 30])
/** What the window keeps beside the notes: Q's memory among it, as it was written on Windows. */
const PAGE = { 'tn.q.coach.1': '{"facts":["wait for the retest"],"from":"C:\\\\Users\\\\Trader\\\\Lab\\\\prices.csv"}', 'tn.day.draft.2026-11-16': 'first line\r\nsecond line' }

function filled(): Library {
  const lib = open()
  const image = (bytes: Uint8Array, name: string): string => lib.importImage({ bytes, name, width: 9, height: 7, preview: null }).id
  const chart = image(CHART, 'C:\\Users\\Trader\\Pictures\\Screenshots\\MES 1m: open?.PNG')
  const drawing = image(DRAWING, 'chart.png')
  const content: RichDoc = {
    type: 'doc',
    content: [
      { type: 'paragraph', content: [{ type: 'text', text: '09:31 swept the low\r\nshort from there' }] },
      { type: 'noteImage', attrs: { attachmentId: chart, width: 100, caption: 'C:\\charts\\MES 1m.png', naturalWidth: 9, naturalHeight: 7 } }
    ]
  }
  lib.createNote({ id: 'note-00000001', title: 'Session log · Mon 16 Nov', content, tags: ['MES'], placement: { kind: 'row', index: 0 } })
  const trade = { day: '2026-11-16', loggedAt: NOW, rawText: 'long at the open\r\nout too early', legs: [{ id: 'l1', accountId: 'acct-1', status: 'taken', netCents: 5000 }] }
  lib.createEntry({ id: 'entry-00000001', data: sanitizeEntryData({ ...trade, shots: [{ id: 's1', attachmentId: drawing, role: 'entry', caption: 'in' }] }, NOW) })
  lib.createEntry({ id: 'entry-00000002', data: sanitizeEntryData({ ...trade, book: 'funded' }, NOW) })
  lib.saveJournalConfig({ ...defaultJournalConfig(), ui: { ...defaultJournalConfig().ui, book: 'funded' } })
  lib.savePageStore(PAGE)
  return lib
}

const held = async (lib: Library): Promise<object> => {
  const notes = lib.listLive().map(({ id, title, content, tags }) => ({ id, title, content, tags }))
  const entries = ['entry-00000001', 'entry-00000002'].map((id) => lib.db.getEntry(id)?.data)
  const ids = [...JSON.stringify([notes, entries]).matchAll(/"attachmentId":"([^"]+)"/g)].map((match) => match[1]!)
  const pictures = await Promise.all(ids.map((id) => lib.attachments.check(lib.getAttachment(id)!)))
  return { notes, entries, pictures, names: ids.map((id) => lib.getAttachment(id)) }
}

async function bring(lib: Library, file: string, mode: ImportMode): Promise<ImportResult> {
  const reader = await BackupReader.open(file)
  try {
    return await importBackup(lib, reader, mode, { appVersion: '1.0.0' })
  } finally {
    reader.close()
  }
}

it.each([
  ['win32', 'darwin', 'replace'],
  ['win32', 'darwin', 'merge'],
  ['darwin', 'win32', 'replace'],
  ['darwin', 'win32', 'merge']
] as const)('from %s to %s (%s)', async (from, to, mode) => {
  const source = filled()
  const before = await held(source)
  const file = join(tempDir(), 'Trading Notes 2026-11-16.tnbackup')
  expect(await on(from, () => exportBackup(source, file, '1.0.0'))).toMatchObject({ noteCount: 1, attachmentCount: 2, missingFiles: 0 })

  const here = open()
  const result = await on(to, () => bring(here, file, mode))
  expect(result).toMatchObject({ attachmentsImported: 2, missingAttachments: 0, page: PAGE })
  expect(await held(here)).toEqual(before)
  expect((before as { pictures: object[] }).pictures).toEqual([{ is: 'whole' }, { is: 'whole' }])
  expect(here.db.getEntry('entry-00000002')!.data.book).toBe('funded')
  if (mode === 'replace') expect(here.getJournalConfig()!.ui.book).toBe('funded')
  // Once more adds nothing: the two know each other's notes again.
  expect(await on(to, () => bring(here, file, 'merge'))).toMatchObject({ added: 0, copied: 0, attachmentsImported: 0 })
})

it('added on a computer that has no journal yet, his trades keep the clock and the setup they were written with', async () => {
  const from = filled()
  const config = { ...defaultJournalConfig('America/Chicago'), windows: defaultJournalConfig('America/Chicago').windows.slice(0, 3) }
  from.saveJournalConfig(config)
  const file = join(tempDir(), 'pc.tnbackup')
  await exportBackup(from, file, 'test')
  const to = open()
  await bring(to, file, 'merge')
  // Opened there for the first time, on a computer that stands on another clock.
  const there = to.openJournal('America/New_York').config
  expect([there.profile.timeZone, there.windows]).toEqual(['America/Chicago', from.getJournalConfig().windows])
  // Where a journal was started, its own setup stays.
  const own = open()
  own.openJournal('America/Denver')
  await bring(own, file, 'merge')
  expect(own.getJournalConfig().profile.timeZone).toBe('America/Denver')
})
