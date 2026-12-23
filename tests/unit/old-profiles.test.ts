/**
 * Every version he has had: the notes folder and the backup each one wrote, with its own code, open
 * and restore in this one with nothing lost. The contents are made up and the same in all.
 *
 * tests/fixtures/old-profiles.json.br holds, by version, the files of the profile, the backup, and
 * what that version itself said was in them (`dump`). A new release is added the same way: run its
 * store code on the same made-up notes, export, and write down what it lists.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { brotliDecompressSync } from 'node:zlib'
import { afterEach, describe, expect, it } from 'vitest'
import type { Entry, JournalConfig } from '@shared/trades/types'
import type { Note, Preferences } from '@shared/types'
import { BackupReader, exportBackup, importBackup } from '../../src/main/store/backup'
import { Library } from '../../src/main/store/library'
import { dailyCopyAtStart } from '../../src/main/store/dailyCopy'
import { checkCopy, listCopies, prepareProfile } from '../../src/main/store/upgradeCopy'
import { cleanupTempDirs, tempDir } from './helpers'

interface Old {
  files: Record<string, string>
  backup: string
  dump: { notes: Array<Note & { deletedAt: number | null }>; layout: string[][]; pins: string[]; prefs: Partial<Preferences>; entries: Entry[]; config: JournalConfig | null; attachments: Array<{ id: string; sha256: string }> }
}
const OLD = JSON.parse(brotliDecompressSync(readFileSync(join(import.meta.dirname, '../fixtures/old-profiles.json.br'))).toString('utf8')) as Record<string, Old>
const NOW = Date.UTC(2026, 11, 14, 16)

let lib: Library | null = null
afterEach(() => {
  lib?.close()
  lib = null
  cleanupTempDirs()
})

const write = (file: string, bytes: string): string => {
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, Buffer.from(bytes, 'latin1'))
  return file
}
async function bring(into: Library, file: string, mode: 'merge' | 'replace') {
  const reader = await BackupReader.open(file)
  try {
    expect(reader.warnings).toEqual([])
    return await importBackup(into, reader, mode, { appVersion: '1.0.0' })
  } finally {
    reader.close()
  }
}

/** The pictures its notes and trades show. */
const used = (dump: Old['dump']) => dump.attachments.filter(({ id }) => JSON.stringify([dump.notes, dump.entries]).includes(id))

/** Everything the old version listed is here, as it was. */
async function same(here: Library, dump: Old['dump']): Promise<void> {
  for (const note of dump.notes) expect(here.db.getNote(note.id)).toEqual(note)
  expect(here.db.listAll()).toHaveLength(dump.notes.length)
  expect(here.db.getLayout().rows.map((row) => row.notes)).toEqual(dump.layout)
  expect(here.db.getAllPins()).toEqual(dump.pins)
  for (const entry of dump.entries) expect(here.db.getEntry(entry.id)).toEqual(entry)
  expect(here.db.listAllEntries()).toHaveLength(dump.entries.length)
  for (const { id, sha256 } of used(dump)) {
    expect(here.getAttachment(id)?.sha256).toBe(sha256)
    expect(await here.attachments.check(here.getAttachment(id)!)).toEqual({ is: 'whole' })
  }
  if (dump.config) {
    const config = here.getJournalConfig()
    for (const part of ['accounts', 'groups', 'rules', 'setups', 'windows', 'profile'] as const) expect(config[part]).toEqual(dump.config[part])
  }
  expect(here.getPreferences()).toMatchObject({ fontSize: dump.prefs.fontSize, theme: dump.prefs.theme, dockSide: dump.prefs.dockSide })
}

it('has a profile of every version', () => {
  expect(Object.keys(OLD)).toEqual(['0.1.0', '0.1.1', '0.1.2', '0.1.3', '0.1.4', '0.1.5', '0.2.0', '0.3.0', '0.4.0', '0.4.1', '0.4.2', '0.5.0', '0.5.4', '0.6.0', '0.6.1', '0.7.0', '0.7.1', '0.8.0', '0.8.1', '0.9.0'])
})

describe.each(Object.entries(OLD))('from %s', (version, old) => {
  it('its notes folder opens in place: a copy first, nothing lost, and today’s copy after it', async () => {
    const profile = tempDir()
    for (const [name, bytes] of Object.entries(old.files)) write(join(profile, name), bytes)
    const report = prepareProfile({ profile, version: '1.0.0', now: NOW })
    expect(report.damage ?? null).toBeNull()
    expect(report.atStart.state).toBe('made')
    expect(checkCopy(listCopies(profile)[0]!, true)).toBeNull()
    dailyCopyAtStart({ profile, version: '1.0.0', now: NOW + 86_400_000 })
    lib = new Library(join(profile, 'library'))
    lib.collectGarbage()
    await same(lib, old.dump)
  })

  it('its backup restores with nothing lost, and added to the same notes it adds nothing', async () => {
    const file = write(join(tempDir(), `${version}.tnbackup`), old.backup)
    lib = new Library(tempDir())
    expect(await bring(lib, file, 'replace')).toMatchObject({ missingAttachments: 0, attachmentsImported: used(old.dump).length })
    await same(lib, old.dump)
    expect(await bring(lib, file, 'merge')).toMatchObject({ added: 0, copied: 0, entriesAdded: 0, entriesCopied: 0, attachmentsImported: 0, missingAttachments: 0 })
    await same(lib, old.dump)
    const again = join(tempDir(), 'again.tnbackup')
    await exportBackup(lib, again, '1.0.0')
    await bring(lib, again, 'replace')
    await same(lib, old.dump)
  })
})
