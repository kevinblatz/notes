/**
 * A profile Q 0.8.1 left and one 0.6.1 left both open in 0.9.0 with nothing lost: the safety
 * copy is made first, every note, journal entry and setting row comes through unchanged, every Q
 * store is still there byte for byte, and an OpenAI engine 0.8.1 saved with its key stays saved
 * and unused (no cloud path is turned on by an upgrade). Made-up profiles: tests/unit/upgrade-seed.ts.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { copyFileSync, existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { Q_CHANNEL, Q_CLOUD_SETTING } from '@shared/qAi'
import { bookOf } from '@shared/trades/book'
import { installQAi } from '../../src/main/qAi'
import { Library } from '../../src/main/store/library'
import { backupDirOf, cloudKept, describeCopy, listCopies, prepareProfile, readLastRun, type CopyManifest } from '../../src/main/store/upgradeCopy'
import { cleanupTempDirs, tempDir } from './helpers'
import {
  ENTRY_DAY,
  ENTRY_IMPORTED,
  ENTRY_MISSED,
  ENTRY_SAID_FREE,
  ENTRY_TRASHED,
  filesOf,
  NOTE_CHART,
  NOTE_PLAN,
  NOTE_TRASHED,
  PROVIDER_081,
  seedProfile,
  SEGMENTS,
  STORE_PARTS,
  T0
} from './upgrade-seed'

type Listener = (event: unknown, input?: unknown) => Promise<unknown>
const mocks = vi.hoisted(() => ({ root: '', handlers: new Map<string, Listener>() }))
vi.mock('electron', () => ({
  ipcMain: { handle: (channel: string, listener: Listener) => mocks.handlers.set(channel, listener) },
  app: { getPath: () => mocks.root },
  safeStorage: {
    isAsyncEncryptionAvailable: async () => true,
    getSelectedStorageBackend: () => 'gnome_libsecret',
    encryptStringAsync: async () => Buffer.from('opaque bytes'),
    decryptStringAsync: async () => ({ result: 'sk-' + 'made_up_key_000000000000' })
  }
}))
vi.mock('../../src/main/qSpeak', () => ({ registerQSpeak: () => undefined }))

afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  cleanupTempDirs()
})

/** Every row of every table, read from a copy of the file so the file itself is never opened. */
function rowsOf(file: string): Record<string, unknown[]> {
  const scratch = join(tempDir(), 'read.db')
  copyFileSync(file, scratch)
  const db = new DatabaseSync(scratch, { readOnly: true })
  const tables = (db.prepare(`SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name`).all() as Array<{ name: string }>).map((row) => row.name)
  const rows: Record<string, unknown[]> = { user_version: [db.prepare('PRAGMA user_version').get()] }
  for (const table of tables) rows[table] = db.prepare(`SELECT * FROM "${table}" ORDER BY rowid`).all()
  db.close()
  return rows
}

const DAY = 86_400_000
const manifestOf = (dir: string): CopyManifest => JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8')) as CopyManifest

/** Seed a profile, start 0.9.0 on it, and check the copy holds it all and the start changed nothing. */
function upgrade(version: '0.8.1' | '0.6.1') {
  const profile = tempDir()
  const seeded = seedProfile(profile, version)
  const notesFile = join(profile, 'library', 'notes.db')
  const rows = rowsOf(notesFile)
  const stores = filesOf(profile, STORE_PARTS)
  const pictures = filesOf(profile, ['library/attachments'])
  expect(readLastRun(profile)).toBeNull()

  const report = prepareProfile({ profile, version: '0.9.0', now: T0 + DAY })
  expect(report.atStart).toMatchObject({ state: 'made', from: null, to: '0.9.0' })
  const dir = join(backupDirOf(profile), (report.atStart as { name: string }).name)
  // The start changed nothing of his before the app opened it...
  expect(filesOf(profile, STORE_PARTS)).toEqual(stores)
  expect(filesOf(profile, ['library/attachments'])).toEqual(pictures)
  // ...and the copy holds every store byte for byte, and every row.
  expect(filesOf(dir, STORE_PARTS)).toEqual(stores)
  expect(rowsOf(join(dir, 'library', 'notes.db'))).toEqual(rows)
  return { profile, seeded, rows, stores, dir, manifest: manifestOf(dir), notesFile }
}

/** Open the profile with 0.9.0's own store and check every note, entry and setting is there as it was written. */
function opensIntact(profile: string, rows: Record<string, unknown[]>, notesFile: string): void {
  const library = new Library(join(profile, 'library'))
  try {
    const notes = library.db.listAll()
    expect(notes.map((note) => note.id).sort()).toEqual([NOTE_CHART, NOTE_PLAN, NOTE_TRASHED, notes.find((note) => note.extra.sessionLog)!.id].sort())
    expect(notes.find((note) => note.id === NOTE_PLAN)).toMatchObject({ title: 'Made-up Monday plan', tags: ['plan'], deletedAt: null, plainText: 'Wait for the made-up London low sweep.' })
    expect(notes.find((note) => note.id === NOTE_TRASHED)!.deletedAt).not.toBeNull()
    // The session log is still the day's log, found by its date.
    const log = notes.find((note) => note.extra.sessionLog)!
    expect(log).toMatchObject({ plainText: '9:41 made-up quick note from the hotkey', deletedAt: null })
    expect(library.db.findLiveByExtra('sessionLog', String(log.extra.sessionLog))?.id).toBe(log.id)
    // The picture in a note, and the board, the pins and Trash.
    const chart = notes.find((note) => note.id === NOTE_CHART)!
    const imageId = (chart.content.content?.[1]?.attrs as { attachmentId: string }).attachmentId
    expect(library.attachments.hasOriginal(library.getAttachment(imageId)!)).toBe(true)
    expect(library.layoutState()).toMatchObject({ pins: [NOTE_PLAN], trashCount: 2 })
    expect(library.db.getLayout().rows.flatMap((row) => row.notes)).toEqual([log.id, NOTE_PLAN, NOTE_CHART])

    // Every journal entry with its data as stored: the imported trade, the trade told to Q (no said
    // mark: 0.8.1 had none), the missed setup, the day record and the one in Trash.
    const entries = library.db.listAllEntries()
    expect(entries.map((entry) => entry.id).sort()).toEqual([ENTRY_DAY, ENTRY_IMPORTED, ENTRY_MISSED, ENTRY_SAID_FREE, ENTRY_TRASHED].sort())
    const stored = new Map((rows.trades as Array<{ id: string; data_json: string }>).map((row) => [row.id, JSON.parse(row.data_json) as Record<string, unknown>]))
    for (const entry of entries) expect(entry.data, entry.id).toEqual(stored.get(entry.id))
    const saidFree = entries.find((entry) => entry.id === ENTRY_SAID_FREE)!
    expect('said' in stored.get(ENTRY_SAID_FREE)!).toBe(false)
    expect(saidFree.data).toMatchObject({ kind: 'trade', instrument: 'MNQ', direction: 'short', missed: false, rawText: 'Log a trade. Made-up short MNQ after the retest.' })
    expect(entries.find((entry) => entry.id === ENTRY_IMPORTED)!.data.imported).toMatchObject({ source: 'tradesyncer', contract: 'MESZ6' })
    expect(entries.find((entry) => entry.id === ENTRY_MISSED)!.data.missed).toBe(true)
    expect(entries.find((entry) => entry.id === ENTRY_TRASHED)!.deletedAt).not.toBeNull()

    // Every setting row.
    expect(library.getPreferences()).toMatchObject({ theme: 'paper', fontSize: 19, dailyBanner: false, compactCards: true })
    expect(library.getWindowState()).toEqual({ dock: 'left', bounds: { x: 0, y: 0, width: 960, height: 1040 }, displayId: 1, displayBounds: { x: 0, y: 0, width: 1920, height: 1080 } })
    expect(library.getSession()).toEqual({ openNoteId: NOTE_PLAN, cleanExit: true })
    expect(library.getBannerClosedDay()).toBe('2026-12-10')
    const journal = library.openJournal('America/New_York')
    expect(journal.config.accounts.map((account) => account.name)).toEqual(['Sample Eval'])
    expect(journal.config.profile.timeZone).toBe('America/Chicago')
    expect(journal.entries.map((entry) => entry.id).sort()).toEqual([ENTRY_DAY, ENTRY_IMPORTED, ENTRY_MISSED, ENTRY_SAID_FREE].sort())
  } finally {
    library.close()
  }
  // Opening it in 0.9.0, the journal included, rewrote no row.
  expect(rowsOf(notesFile)).toEqual(rows)
}

describe('a profile Q 0.8.1 left opens in 0.9.0 with nothing lost', () => {
  it('copies it first, then every note, entry, setting and Q store is there', () => {
    const { profile, seeded, rows, manifest, notesFile, dir } = upgrade('0.8.1')
    expect(manifest.items.map((item) => [item.id, item.state])).toEqual([
      ['notes', 'copied'],
      ['localStorage', 'copied'],
      ['indexedDB', 'copied'],
      ['provider', 'copied'],
      ['videoLinks', 'copied'],
      ['replayFolder', 'absent']
    ])
    expect(manifest.recordings.files.map((file) => file.name)).toEqual([...SEGMENTS].sort())
    expect(describeCopy(listCopies(profile)[0]!)).toMatchObject({ from: null, to: '0.9.0', recordings: { files: 2 }, pictures: { files: 1 } })
    opensIntact(profile, rows, notesFile)

    // Q's stores: every key of Local Storage, the research store and the picture index, the video
    // links and the AI setting, in the profile and in the copy.
    for (const root of [profile, dir]) {
      const log = readFileSync(join(root, 'Local Storage', 'leveldb', '000003.log'), 'utf8')
      for (const key of seeded.localStorageKeys) expect(log, `${key} in ${root}`).toContain(`\u0001${key}\u0001`)
      expect(log).toContain('Made-up rule: I wait for a retest.')
      expect(readFileSync(join(root, 'IndexedDB', 'file__0.indexeddb.leveldb', '000003.log'), 'utf8')).toContain('Made-up idea: London low swept.')
      expect(existsSync(join(root, 'IndexedDB', 'file__0.indexeddb.blob', '1', '00', '1'))).toBe(true)
      expect(readFileSync(join(root, 'q-provider.json'), 'utf8')).toBe(PROVIDER_081)
      expect(rowsOf(join(root, 'trade-videos.sqlite')).links).toEqual([
        { id: '00000000-0000-4000-8000-0000000000aa', owner: ENTRY_IMPORTED, created: T0, file: 'C:\\Videos\\made-up-trade.mp4', bytes: 123456, signature: 'a'.repeat(64) }
      ])
    }
    // The replay videos are where they were, and only named in the copy.
    expect(readdirSync(join(profile, 'Q Replays')).sort()).toEqual(['.q-replay-storage-v1', ...SEGMENTS].sort())
    expect(existsSync(join(dir, 'Q Replays'))).toBe(false)
  })

  it('never turns on the cloud: the OpenAI engine and key 0.8.1 saved stay in the file, unused, unless the developer setting is on', async () => {
    const { profile } = upgrade('0.8.1')
    mocks.root = profile
    const call = vi.fn<typeof fetch>()
    vi.stubGlobal('fetch', call)
    const senderFrame = { url: 'file:///index.html' }
    const event = { sender: { mainFrame: senderFrame }, senderFrame }
    const install = (): void =>
      installQAi({ window: { webContents: event.sender } as unknown as Electron.BrowserWindow, isTrustedFrameUrl: (url) => url === 'file:///index.html' })
    const invoke = (name: keyof typeof Q_CHANNEL, input?: unknown): Promise<unknown> => mocks.handlers.get(Q_CHANNEL[name])!(event, input)

    // 0.9.0 as everyone runs it: the engine reads as Built-in, nothing is sent anywhere.
    vi.stubEnv(Q_CLOUD_SETTING, '')
    install()
    expect(await invoke('status')).toMatchObject({ ok: true, value: { provider: 'off', model: '', hasKey: false, canTranscribe: false, cloud: false } })
    expect(await invoke('ask', { question: 'What do you see?', context: '', images: [] })).toMatchObject({ ok: false })
    expect(await invoke('transcribe', { bytes: new Uint8Array([1, 2, 3]).buffer, mime: 'audio/webm' })).toMatchObject({ ok: false })
    expect(await invoke('probe')).toMatchObject({ ok: false })
    expect(call).not.toHaveBeenCalled()
    // The file and its key are kept as 0.8.1 wrote them, and Settings says so in one line.
    expect(readFileSync(join(profile, 'q-provider.json'), 'utf8')).toBe(PROVIDER_081)
    expect(cloudKept(profile, false)).toBe('setting-and-key')

    // Only the developer setting uses it: the same file, now read as OpenAI with its key.
    vi.stubEnv(Q_CLOUD_SETTING, '1')
    install()
    expect(await invoke('status')).toMatchObject({ ok: true, value: { provider: 'openai', model: 'gpt-4.1-mini', hasKey: true, canTranscribe: true, cloud: true } })
    expect(cloudKept(profile, true)).toBeNull()
    expect(call).not.toHaveBeenCalled()
  })
})

describe('a profile 0.6.1 left opens in 0.9.0 with nothing lost', () => {
  it('copies it first (no Q stores to copy), then every note, entry, setting and draft is there', () => {
    const { profile, seeded, rows, manifest, notesFile, dir } = upgrade('0.6.1')
    expect(manifest.items.map((item) => [item.id, item.state])).toEqual([
      ['notes', 'copied'],
      ['localStorage', 'copied'],
      ['indexedDB', 'absent'],
      ['provider', 'absent'],
      ['videoLinks', 'absent'],
      ['replayFolder', 'absent']
    ])
    expect(manifest.recordings).toMatchObject({ count: 0, files: [] })
    opensIntact(profile, rows, notesFile)
    // The day write-up drafts, the News choices and the chart's refusals, in the profile and the copy.
    for (const root of [profile, dir]) {
      const log = readFileSync(join(root, 'Local Storage', 'leveldb', '000003.log'), 'utf8')
      for (const key of seeded.localStorageKeys) expect(log, `${key} in ${root}`).toContain(`\u0001${key}\u0001`)
      expect(log).toContain('Made-up draft of the day write-up, never sent.')
    }
    expect(seeded.localStorageKeys.some((key) => key.startsWith('tn.q.'))).toBe(false)
    // No Q store appears out of nowhere, and no cloud setting is kept.
    for (const name of ['IndexedDB', 'q-provider.json', 'trade-videos.sqlite']) expect(existsSync(join(profile, name)), name).toBe(false)
    expect(cloudKept(profile, false)).toBeNull()
  })
})

describe('Eval | Funded: a profile of before opens with everything in the Eval calendar', () => {
  it.each(['0.8.1', '0.6.1'] as const)('%s: every trade and day page is Eval, no stored row names a calendar, and nothing is rewritten', (version) => {
    const { profile, rows, notesFile } = upgrade(version)
    // Nothing stored names a calendar: missing is Eval.
    for (const row of rows.trades as Array<{ id: string; data_json: string }>) expect(row.data_json, row.id).not.toContain('"book"')
    expect(JSON.stringify(rows.settings)).not.toContain('"book"')
    expect(JSON.stringify(rows.settings)).not.toContain('fundedEntries')
    const library = new Library(join(profile, 'library'))
    try {
      // Nothing to put back, and no row of Funded ids is made for a journal that has none.
      expect(library.db.restoreFundedEntries()).toBe(0)
      expect(library.db.getSetting('fundedEntries')).toBeUndefined()
      const entries = library.db.listAllEntries()
      expect(entries.some((entry) => entry.data.kind === 'day')).toBe(true)
      expect(entries.some((entry) => entry.data.kind === 'trade')).toBe(true)
      for (const entry of entries) expect(bookOf(entry.data), entry.id).toBe('eval')
      expect(bookOf(library.getJournalConfig().ui)).toBe('eval')
      expect('book' in library.getJournalConfig().ui).toBe(false)
    } finally {
      library.close()
    }
    // Byte for byte as it was written.
    opensIntact(profile, rows, notesFile)
  })
})
