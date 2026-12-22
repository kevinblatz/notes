/**
 * The day rebuild in the main process: a new journal starts on the computer's clock and is
 * stored at once; a journal that already holds entries keeps its clock; a journal last left on
 * the list opens on the calendar once; and a day's own record is stored like any entry, travels
 * in a backup, and is counted nowhere.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { join } from 'node:path'
import { DEFAULT_TIME_ZONE, DEFAULT_WINDOWS, defaultJournalConfig } from '@shared/trades/defaults'
import { sanitizeEntryData } from '@shared/trades/sanitize'
import { computerZone, shiftWindows } from '@shared/trades/time'
import type { EntryData } from '@shared/trades/types'
import { BackupReader, exportBackup, importBackup, summarize } from '../../../src/main/store/backup'
import { Library, entryTrashLabel } from '../../../src/main/store/library'
import { cleanupTempDirs, tempDir } from '../helpers'

// Everything opened is closed before its folder goes: Windows will not unlink an open database.
const opened: Array<{ close: () => void }> = []
function open<T extends { close: () => void }>(thing: T): T {
  opened.push(thing)
  return thing
}
afterEach(() => {
  for (const thing of opened.splice(0)) thing.close()
  cleanupTempDirs()
})

const NOW = Date.UTC(2026, 11, 1, 16, 0)
const APP = { appVersion: '0.0.0-test' }
const entryId = (n: number): string => `entry-${String(n).padStart(8, '0')}`
const trade = (over: Partial<EntryData> = {}): EntryData => sanitizeEntryData({ day: '2026-12-01', loggedAt: NOW, ...over }, NOW)
const dayRecord = (day: string, over: Record<string, unknown> = {}): EntryData => sanitizeEntryData({ kind: 'day', day, loggedAt: NOW, ...over }, NOW)

describe('opening the journal', () => {
  it('a new journal starts on the clock it is given, sessions at their New York hours, and is stored at once', () => {
    const lib = open(new Library(tempDir()))
    const snapshot = lib.openJournal('America/Chicago')
    expect(snapshot.config.profile.timeZone).toBe('America/Chicago')
    expect(snapshot.config.profile.clockChecked).toBe(true)
    expect(snapshot.config.windows).toEqual(shiftWindows(DEFAULT_WINDOWS, DEFAULT_TIME_ZONE, 'America/Chicago', Date.now()))
    expect(snapshot.config.ui.view).toBe('calendar')
    // Stored: the clock no longer moves with the computer.
    expect(lib.openJournal('Europe/London').config).toEqual(snapshot.config)
    expect(lib.getJournalConfig()).toEqual(snapshot.config)
  })

  it('without a usable zone from the window it falls back to this process’s own clock', () => {
    for (const bad of [undefined, 42, 'Mars/Olympus', '']) {
      const lib = open(new Library(tempDir()))
      expect(lib.openJournal(bad).config.profile.timeZone).toBe(computerZone() ?? DEFAULT_TIME_ZONE)
    }
  })

  it('reading the journal starts nothing: only opening does', () => {
    const lib = open(new Library(tempDir()))
    expect(lib.loadJournal().config.profile.timeZone).toBe(DEFAULT_TIME_ZONE)
    expect(lib.openJournal('America/Chicago').config.profile.timeZone).toBe('America/Chicago')
  })

  it('a journal that holds entries and never stored a config keeps the New York clock it was written on', () => {
    const lib = open(new Library(tempDir()))
    lib.createEntry({ id: entryId(1), data: trade({ rawText: 'a trade of before' }) })
    const snapshot = lib.openJournal('America/Chicago')
    expect(snapshot.config.profile.timeZone).toBe(DEFAULT_TIME_ZONE)
    expect('clockChecked' in snapshot.config.profile).toBe(false)
    expect(snapshot.config.windows).toEqual(DEFAULT_WINDOWS)
    // Even when its only entry is in Trash.
    const trashed = open(new Library(tempDir()))
    trashed.createEntry({ id: entryId(1), data: trade({ rawText: 'gone' }) })
    trashed.trashEntry(entryId(1))
    expect(trashed.openJournal('America/Chicago').config.profile.timeZone).toBe(DEFAULT_TIME_ZONE)
  })

  it('a stored journal keeps its clock and everything else; last left on the list, it opens on the calendar once', () => {
    const lib = open(new Library(tempDir()))
    const before = { ...defaultJournalConfig(), ui: { ...defaultJournalConfig().ui, view: 'log' as const } }
    lib.saveJournalConfig(before)
    const first = lib.openJournal('America/Chicago')
    expect(first.config).toEqual({ ...before, ui: { ...before.ui, view: 'calendar' } })
    // From then on the view he chooses is remembered, the list included.
    lib.saveJournalConfig({ ...first.config, ui: { ...first.config.ui, view: 'log' } })
    expect(lib.openJournal('America/Chicago').config.ui.view).toBe('log')
  })

  it('a view he chose other than the list is left alone the first time too', () => {
    const lib = open(new Library(tempDir()))
    lib.saveJournalConfig({ ...defaultJournalConfig(), ui: { ...defaultJournalConfig().ui, view: 'stats' } })
    expect(lib.openJournal('America/Chicago').config.ui.view).toBe('stats')
  })
})

describe('a day’s own record in the main process', () => {
  it('is stored as sent and nothing more, comes back on load, and goes to Trash and back', () => {
    const lib = open(new Library(tempDir()))
    const sent = { ...dayRecord('2026-12-01', { rawText: 'slept badly', dayNotes: { morning: 'bias short', writeUps: [{ id: 'wu-1', at: NOW, text: 'first i sold 8' }] } }), instrument: 'MES', r: 300, starredAt: NOW }
    const stored = lib.createEntry({ id: entryId(1), data: sent as EntryData }).entry
    expect(stored.data).toEqual(dayRecord('2026-12-01', { rawText: 'slept badly', dayNotes: { morning: 'bias short', writeUps: [{ id: 'wu-1', at: NOW, text: 'first i sold 8' }] } }))
    expect(lib.loadJournal().entries.map((entry) => entry.data.kind)).toEqual(['day'])
    const saved = lib.saveEntry({ id: entryId(1), expectedRevision: stored.revision, data: { ...stored.data, rawText: 'slept badly, stopped early' } })
    expect(saved.status).toBe('ok')
    lib.trashEntry(entryId(1))
    expect(lib.loadJournal().entries).toEqual([])
    expect(lib.listTrash().map((item) => item.label)).toEqual(['Tue Dec 1 · slept badly, stopped early'])
    expect(lib.restoreEntry(entryId(1))?.entry?.data.rawText).toBe('slept badly, stopped early')
  })

  it('is named in Trash by its words, else its plan, else what it is', () => {
    expect(entryTrashLabel(dayRecord('2026-12-01', { dayNotes: { morning: 'bias short under the highs', writeUps: [] } }))).toBe('Tue Dec 1 · bias short under the highs')
    expect(entryTrashLabel(dayRecord('2026-12-01'))).toBe('Tue Dec 1 · Notes on the day')
  })

  it('travels in a backup and is counted nowhere', async () => {
    const source = open(new Library(tempDir()))
    source.openJournal('America/Chicago')
    source.createEntry({ id: entryId(1), data: trade({ rawText: 'the one trade' }) })
    source.createEntry({ id: entryId(2), data: dayRecord('2026-12-01', { rawText: 'about the day', dayNotes: { morning: 'the plan', writeUps: [{ id: 'wu-1', at: NOW, text: 'as typed ' }] } }) })
    const file = join(tempDir(), 'days.tnbackup')
    expect((await exportBackup(source, file, APP.appVersion)).entryCount).toBe(1)

    const reader = open(await BackupReader.open(file))
    expect(reader.manifest.counts.entries).toBe(1)
    const target = open(new Library(tempDir()))
    expect(summarize(target, reader)).toMatchObject({ entryCount: 1, trashedEntryCount: 0, currentEntryCount: 0 })
    await importBackup(target, reader, 'replace', APP)
    const back = target.loadJournal()
    expect(back.entries.map((entry) => [entry.id, entry.data.kind])).toEqual([[entryId(1), 'trade'], [entryId(2), 'day']])
    expect(back.entries[1]!.data).toEqual(source.loadJournal().entries[1]!.data)
    expect(back.config.profile.timeZone).toBe('America/Chicago')
  })

  it('merged into a journal that has a record for the same day, both are kept: the window adds the newer to the older', async () => {
    const source = open(new Library(tempDir()))
    source.createEntry({ id: entryId(7), data: dayRecord('2026-12-01', { rawText: 'from the other computer' }) })
    const file = join(tempDir(), 'second.tnbackup')
    await exportBackup(source, file, APP.appVersion)
    const target = open(new Library(tempDir()))
    target.createEntry({ id: entryId(3), data: dayRecord('2026-12-01', { rawText: 'written here' }) })
    await importBackup(target, open(await BackupReader.open(file)), 'merge', APP)
    expect(target.loadJournal().entries.filter((entry) => entry.data.kind === 'day').map((entry) => entry.data.rawText).sort()).toEqual(['from the other computer', 'written here'])
    expect(summarize(target, open(await BackupReader.open(file))).currentEntryCount).toBe(0)
  })
})
