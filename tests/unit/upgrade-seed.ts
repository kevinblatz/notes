/**
 * Profiles as earlier versions left them, for the upgrade tests. EVERYTHING HERE IS MADE UP: no
 * figure, name or note stands for a real trade or person.
 *
 * notes.db is written by the store code itself, with entries as 0.8.1 wrote them. 0.6.1, Q 0.8.1
 * and 0.9.0 write the same schema 2 tables; what 0.9.0 adds is two things inside them that these
 * profiles never touch: the said-only marks (an entry's `said`, and the `saidMarks` row beside
 * them), which came after 0.8.1, and this version's name in the session row (`writer`), which
 * only `runThisVersion` writes. The browser stores are Chromium's
 * LevelDB folders, which the copy treats as files it never reads: made-up bytes stand in for them
 * here, and the desktop test (tests/e2e/upgrade.spec.ts) does it with Chromium's own.
 */
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { join, relative, sep } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { sanitizeEntryData } from '@shared/trades/sanitize'
import type { Account, EntryData, Leg, Shot } from '@shared/trades/types'
import type { RichDoc } from '@shared/types'
import { Library } from '../../src/main/store/library'
import { makePng, text } from './helpers'

/** Fri 11 Dec 2026, 9:00 AM Chicago: the made-up week these profiles were written in. */
export const T0 = Date.UTC(2026, 11, 11, 15, 0)

export const NOTE_PLAN = 'note-plan-00000001'
export const NOTE_CHART = 'note-chart-0000002'
export const NOTE_TRASHED = 'note-trash-0000003'
export const ENTRY_IMPORTED = 'entry-imported-001'
export const ENTRY_SAID_FREE = 'entry-saidfree-002'
export const ENTRY_MISSED = 'entry-missed-00003'
export const ENTRY_DAY = 'entry-day-00000004'
export const ENTRY_TRASHED = 'entry-trash-000005'

const ACCOUNT: Account = { id: 'acct-sample-eval', name: 'Sample Eval', firm: 'Sample Firm', kind: 'evaluation', sizeCents: 5_000_000, color: 'blue', archived: false }

const leg = (accountId: string, netCents: number | null): Leg => ({
  id: `leg-${accountId}`,
  accountId,
  unnamed: null,
  contracts: 2,
  instrument: 'MES',
  status: 'taken',
  netCents,
  netFrom: netCents === null ? null : 'file',
  feesCents: null
})

const shot = (attachmentId: string): Shot => ({ id: 'shot-before-01', attachmentId, role: 'before', caption: 'Made-up chart before entry', width: 8, height: 6 })

const imageDoc = (attachmentId: string): RichDoc => ({
  type: 'doc',
  content: [
    { type: 'paragraph', content: [{ type: 'text', text: 'Made-up chart of the open.' }] },
    { type: 'noteImage', attrs: { attachmentId, width: 100, caption: 'Open', naturalWidth: 8, naturalHeight: 6 } }
  ]
})

/** Entries as 0.8.1 wrote them: an imported trade, a trade told to Q (said-free: 0.8.1 had no said mark), a missed setup, a day record. */
function entries(imageId: string): Array<{ id: string; data: EntryData; trash?: boolean }> {
  const base = { day: '2026-12-11', loggedAt: T0 }
  return [
    {
      id: ENTRY_IMPORTED,
      data: sanitizeEntryData(
        {
          ...base,
          kind: 'trade',
          instrument: 'MES',
          direction: 'long',
          entryMin: 9 * 60 + 41,
          exitMin: 9 * 60 + 58,
          entryPrice: 600_025,
          exitPrice: 601_050,
          legs: [leg(ACCOUNT.id, 10_250)],
          rawText: 'Made-up long after the made-up sweep. Waited for the retrace.',
          shots: [shot(imageId)],
          imported: { source: 'tradesyncer', at: T0 + 3_600_000, contract: 'MESZ6', trades: [{ account: 'SAMPLE-1', key: 'SAMPLE-1|MES|long|1765467660' }], tIn: T0 + 41 * 60_000, tOut: T0 + 58 * 60_000 }
        },
        T0
      )
    },
    {
      id: ENTRY_SAID_FREE,
      data: sanitizeEntryData({ ...base, kind: 'trade', instrument: 'MNQ', direction: 'short', entryMin: 10 * 60 + 5, rawText: 'Log a trade. Made-up short MNQ after the retest.' }, T0)
    },
    {
      id: ENTRY_MISSED,
      data: sanitizeEntryData({ ...base, kind: 'trade', missed: true, instrument: 'MES', direction: 'short', rawText: 'Made-up: saw the short at the high and did not take it.' }, T0)
    },
    { id: ENTRY_DAY, data: sanitizeEntryData({ ...base, kind: 'day', rawText: 'Made-up day notes: slow open.' }, T0) },
    { id: ENTRY_TRASHED, data: sanitizeEntryData({ ...base, kind: 'trade', rawText: 'Made-up entry moved to Trash.' }, T0), trash: true }
  ]
}

export interface SeededProfile {
  profile: string
  /** The Local Storage keys this version kept, with made-up values. */
  localStorageKeys: string[]
}

function writeFiles(root: string, files: Record<string, string | Buffer>): void {
  for (const [path, body] of Object.entries(files)) {
    const target = join(root, ...path.split('/'))
    mkdirSync(join(target, '..'), { recursive: true })
    writeFileSync(target, body)
  }
}

/** A stand-in for Chromium's Local Storage folder: LevelDB's files, with the keys written into its log as Chromium would. */
function localStorageFolder(entries: Record<string, string>): Record<string, string | Buffer> {
  const log = Buffer.concat(Object.entries(entries).map(([key, value]) => Buffer.from(`_file://\u0000\u0001${key}\u0001${value}\n`, 'utf8')))
  return {
    'Local Storage/leveldb/CURRENT': 'MANIFEST-000001\n',
    'Local Storage/leveldb/LOCK': '',
    'Local Storage/leveldb/LOG': '2026/12/11-09:00:00.000 1 Recovering log #3\n',
    'Local Storage/leveldb/MANIFEST-000001': Buffer.from([0x56, 0x0a, 0x1a, 0x00, 0x01, 0x01, 0x26, 0x6c, 0x65, 0x76, 0x65, 0x6c, 0x64, 0x62]),
    'Local Storage/leveldb/000003.log': log
  }
}

/** The 0.6.x keys: the day write-up drafts, the News choices and the chart's refusals. */
const KEYS_06 = {
  'tn.day.draft.2026-12-10': 'Made-up draft of the day write-up, never sent.',
  'tn.news.section': 'markets',
  'tn.news.seenAt': String(T0 - 3_600_000),
  'tn.bias.symbol': 'MNQ',
  'tn.chart.refusals': '["made-up-refusal"]'
}

/** What Q 0.8.1 added: its memory and chat, check-ins, recorder, replay and voice settings, study notes. */
const KEYS_081 = {
  ...KEYS_06,
  'tn.q.coach.1': JSON.stringify({
    version: 1,
    facts: [{ id: 'fact-1', text: 'Made-up rule: I wait for a retest.', at: T0 - 86_400_000, kind: 'Rule' }],
    lines: [],
    prefs: { active: true, events: true, coach: true, clock: '16:05', daily: true, limit: 0, streak: 2, spoken: false, cloudMemory: false, cloudStats: false, watchTime: false, plan: '', activatedAt: T0 - 86_400_000 },
    thread: '00000000-0000-4000-8000-000000000001',
    reminders: []
  }),
  'tn.q.behavior.1': JSON.stringify({ version: 1, days: { 'America/Chicago|2026-12-11': { sleep: 7, feeling: 'Calm', at: T0 } }, trades: {} }),
  'tn.q.recorder.1': '{"quality":"standard"}',
  'tn.q.replay.queue': '[]',
  'tn.q.replay.preview-on-open': 'true',
  'tn.q.voiceOnOpen': 'false',
  'q.speech.v1': '{"voice":"george"}',
  'tn.q.watch.1': 'true',
  'tn.q.study.v2': '{"ict-01":"Made-up study note."}'
}

/** A stand-in for Q's IndexedDB folder (trading-notes.research.1 and the picture-match index live in this one LevelDB). */
const INDEXED_DB = {
  'IndexedDB/file__0.indexeddb.leveldb/CURRENT': 'MANIFEST-000001\n',
  'IndexedDB/file__0.indexeddb.leveldb/LOCK': '',
  'IndexedDB/file__0.indexeddb.leveldb/LOG': 'made-up log\n',
  'IndexedDB/file__0.indexeddb.leveldb/MANIFEST-000001': Buffer.from([0x01, 0x02, 0x03, 0x04]),
  'IndexedDB/file__0.indexeddb.leveldb/000003.log': Buffer.from('trading-notes.research.1 ideas m-1 Made-up idea: London low swept. frames m-1 data:image/jpeg;base64,AAAA', 'utf8'),
  'IndexedDB/file__0.indexeddb.leveldb/000005.ldb': Buffer.alloc(4096, 7),
  'IndexedDB/file__0.indexeddb.blob/1/00/1': Buffer.from('made-up blob')
}

/** Two replay segments, named as qReplayStore.ts names them. */
export const SEGMENTS = [
  'q-11111111-2222-4333-8444-555555555555-1765466400000-vp9-1765466430000-0123456789abcdef0123456789abcdef.webm',
  'q-11111111-2222-4333-8444-555555555555-1765466430000-vp9-partial.webm'
]

/** The OpenAI engine Q 0.8.1 could save, with its key encrypted by Windows (made-up bytes here). */
export const PROVIDER_081 = JSON.stringify({ provider: 'openai', model: 'gpt-4.1-mini', encrypted: Buffer.from('made-up encrypted key bytes').toString('base64') })

/**
 * A profile as a version left it. '0.8.1': everything Q keeps, and an OpenAI engine with a key.
 * '0.6.1': the notes folder and Local Storage only.
 */
export function seedProfile(profile: string, version: '0.8.1' | '0.6.1'): SeededProfile {
  let clock = T0
  const library = new Library(join(profile, 'library'), { now: () => (clock += 1000) })
  const image = library.importImage({ bytes: makePng(8, 6, [200, 30, 30]), name: 'made-up-chart.png', width: 8, height: 6, preview: null })
  library.createNote({ id: NOTE_PLAN, title: 'Made-up Monday plan', content: text('Wait for the made-up London low sweep.'), tags: ['plan'], placement: { kind: 'row', index: 0 } })
  library.createNote({ id: NOTE_CHART, title: 'Made-up chart', content: imageDoc(image.id), tags: [], placement: { kind: 'row', index: 9999 } })
  const log = library.ensureSessionLog(T0, 'en-US')
  library.saveNote({ id: log.note.id, expectedRevision: log.note.revision, content: text('9:41 made-up quick note from the hotkey') })
  library.createNote({ id: NOTE_TRASHED, title: 'Made-up old note', content: text('Moved to Trash.'), tags: [], placement: { kind: 'row', index: 9999 } })
  library.trashNote(NOTE_TRASHED)
  library.setPins([NOTE_PLAN])
  library.setPreferences({ theme: 'paper', fontSize: 19, dailyBanner: false, compactCards: true })
  library.setWindowState({ dock: 'left', bounds: { x: 0, y: 0, width: 960, height: 1040 }, displayId: 1, displayBounds: { x: 0, y: 0, width: 1920, height: 1080 } })
  library.setBannerClosedDay('2026-12-10')
  library.openJournal('America/Chicago')
  library.saveJournalConfig({ ...library.getJournalConfig(), accounts: [ACCOUNT] })
  for (const entry of entries(image.id)) {
    library.createEntry({ id: entry.id, data: entry.data })
    if (entry.trash) library.trashEntry(entry.id)
  }
  library.setSession({ cleanExit: true, openNoteId: NOTE_PLAN })
  library.close()

  const keys = version === '0.8.1' ? KEYS_081 : KEYS_06
  writeFiles(profile, localStorageFolder(keys))
  if (version === '0.8.1') {
    writeFiles(profile, INDEXED_DB)
    writeFileSync(join(profile, 'q-provider.json'), PROVIDER_081, { mode: 0o600 })
    const videos = new DatabaseSync(join(profile, 'trade-videos.sqlite'))
    videos.exec(`CREATE TABLE links(id TEXT PRIMARY KEY, owner TEXT NOT NULL, created INTEGER NOT NULL, file TEXT NOT NULL, bytes INTEGER NOT NULL, signature TEXT NOT NULL, UNIQUE(owner, created, file)) STRICT;`)
    videos.prepare('INSERT INTO links VALUES (?, ?, ?, ?, ?, ?)').run('00000000-0000-4000-8000-0000000000aa', ENTRY_IMPORTED, T0, 'C:\\Videos\\made-up-trade.mp4', 123456, 'a'.repeat(64))
    videos.close()
    writeFiles(profile, { 'Q Replays/.q-replay-storage-v1': 'Trading Notes · Q silent video segments\n' })
    writeFiles(profile, { [`Q Replays/${SEGMENTS[0]}`]: Buffer.alloc(3000, 1), [`Q Replays/${SEGMENTS[1]}`]: Buffer.alloc(1000, 2) })
  }
  return { profile, localStorageKeys: Object.keys(keys) }
}

/**
 * A run of this version once its start is done (src/main/index.ts): it opens the notes, writes
 * its name into the session row, writes whatever `write` does, and quits.
 */
export function runThisVersion(profile: string, version: string, write: (library: Library) => void = () => undefined, now = T0): void {
  let clock = now
  const library = new Library(join(profile, 'library'), { now: () => (clock += 1000) })
  try {
    library.setSession({ cleanExit: false, openNoteId: library.getSession().openNoteId, writer: version })
    write(library)
    library.setSession({ cleanExit: true })
  } finally {
    library.close()
  }
}

/**
 * A run of an older version (Q 0.8.1, 0.6.x), whose store code is this one's: its start and its
 * quit write the session row through its own getSession, which knows openNoteId and cleanExit
 * only, so this version's name in it goes.
 */
export function runOlderVersion(profile: string, write: (library: Library) => void = () => undefined, now = T0): void {
  let clock = now
  const library = new Library(join(profile, 'library'), { now: () => (clock += 1000) })
  try {
    const { openNoteId } = library.getSession()
    library.db.setSetting('session', { openNoteId, cleanExit: false })
    write(library)
    library.db.setSetting('session', { openNoteId, cleanExit: true })
  } finally {
    library.close()
  }
}

const sha = (bytes: Buffer): string => createHash('sha256').update(bytes).digest('hex')

/** Every file under `root` (or only under the given parts), by "/" path, with its SHA-256. */
export function filesOf(root: string, parts: string[] = ['']): Record<string, string> {
  const out: Record<string, string> = {}
  const visit = (dir: string): void => {
    let names: string[]
    try {
      names = readdirSync(dir)
    } catch {
      return
    }
    for (const name of names) {
      const full = join(dir, name)
      if (statSync(full).isDirectory()) visit(full)
      else out[relative(root, full).split(sep).join('/')] = sha(readFileSync(full))
    }
  }
  for (const part of parts) {
    const start = part ? join(root, ...part.split('/')) : root
    try {
      if (statSync(start).isDirectory()) visit(start)
      else out[part] = sha(readFileSync(start))
    } catch {
      // Not there.
    }
  }
  return out
}

/** The profile's stores the copy holds (not the library's other files, not the videos). */
export const STORE_PARTS = ['library/notes.db', 'Local Storage', 'IndexedDB', 'q-provider.json', 'trade-videos.sqlite', 'q-replay-location.json']
