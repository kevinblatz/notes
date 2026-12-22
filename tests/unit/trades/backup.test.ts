import { afterEach, describe, expect, it } from 'vitest'
import { createWriteStream, existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { pipeline } from 'node:stream/promises'
import yazl from 'yazl'
import { calendarsOf } from '@shared/trades/book'
import { defaultJournalConfig } from '@shared/trades/defaults'
import { sanitizeEntryData } from '@shared/trades/sanitize'
import type { Account, EntryData, JournalConfig, Leg, ListItem, Shot } from '@shared/trades/types'
import type { RichDoc } from '@shared/types'
import { BACKUP_FORMAT, BACKUP_FORMAT_VERSION, BackupReader, exportBackup, importBackup, mergeJournalConfig, summarize } from '../../../src/main/store/backup'
import { Library } from '../../../src/main/store/library'
import { MAX_TEXT_FILE_BYTES, safeFileName, writeTextFile } from '../../../src/main/store/textFile'
import { cleanupTempDirs, makePng, tempDir, text } from '../helpers'

afterEach(cleanupTempDirs)

const NOW = Date.UTC(2026, 10, 19, 15, 0)
const APP = { appVersion: '0.0.0-test' }
const entryId = (n: number): string => `entry-${String(n).padStart(8, '0')}`
const noteId = (n: number): string => `note-${String(n).padStart(8, '0')}`
const atEnd = { kind: 'row' as const, index: 9999 }
const RED = makePng(8, 6, [200, 30, 30])
const GREEN = makePng(4, 4, [30, 200, 30])
const BLUE = makePng(5, 5, [30, 30, 200])

const entry = (over: Partial<EntryData> = {}): EntryData => sanitizeEntryData({ day: '2026-11-19', loggedAt: NOW, ...over }, NOW)
const shot = (id: string, attachmentId: string, over: Partial<Shot> = {}): Shot => ({ id, attachmentId, role: 'entry', caption: '', width: null, height: null, ...over })
const leg = (id: string, accountId: string, over: Partial<Leg> = {}): Leg => ({ id, accountId, unnamed: null, contracts: null, instrument: null, status: 'taken', netCents: null, netFrom: null, feesCents: null, ...over })
const account = (id: string, name: string, over: Partial<Account> = {}): Account => ({ id, name, firm: '', kind: 'evaluation', sizeCents: null, color: 'blue', archived: false, ...over })
const item = (id: string, name: string, over: Partial<ListItem> = {}): ListItem => ({ id, name, aliases: [], archived: false, ...over })
const imageNote = (attachmentId: string): RichDoc => ({ type: 'doc', content: [{ type: 'noteImage', attrs: { attachmentId, width: 100, caption: '', naturalWidth: 8, naturalHeight: 6 } }] })
const image = (lib: Library, bytes: Buffer, id?: string): string => lib.importImage({ bytes, name: null, width: 8, height: 6, preview: null, id }).id

const SOURCE_CONFIG: JournalConfig = {
  ...defaultJournalConfig(),
  profile: { name: 'Sam', timeZone: 'America/Chicago', breakevenBandR100: 15, tradingWindow: { startMin: 570, endMin: 690 } },
  accounts: [account('acct-1', 'Eval 1', { firm: 'Apex' }), account('acct-2', 'Eval 2', { firm: 'Apex' })],
  groups: [{ id: 'grp-1', name: 'Evals', members: [{ accountId: 'acct-1', contracts: 2 }, { accountId: 'acct-2', contracts: 2 }] }],
  rules: [{ id: 'sweep-first', text: 'Liquidity swept first', aliases: [], active: true, archived: false, auto: null }],
  setups: [item('fvg', 'FVG', { aliases: ['fair value gap'] })],
  mistakes: [item('moved-stop', 'Moved the stop')],
  ui: { ...defaultJournalConfig().ui, view: 'stats', calendarTint: 'plan' }
}

/**
 * A journal with a full trade, an entry that is only words, one that is only a picture, a
 * trashed entry with its own picture, and unsent text in the box; plus two notes, one of which
 * shares a picture with the trade.
 */
function seed(dir = tempDir()): { lib: Library; shared: string; entryOnly: string; trashedOnly: string } {
  const lib = new Library(dir)
  const shared = image(lib, RED)
  const entryOnly = image(lib, GREEN)
  const trashedOnly = image(lib, BLUE)
  lib.createNote({ id: noteId(1), title: 'Plan', content: imageNote(shared), tags: [], placement: atEnd })
  lib.createNote({ id: noteId(2), title: null, content: text('second note'), tags: [], placement: atEnd })
  lib.saveJournalConfig(SOURCE_CONFIG)
  lib.createEntry({
    id: entryId(1),
    data: entry({
      rawText: 'took mes long at 6104.25 after the sweep',
      instrument: 'MES',
      direction: 'long',
      entryPrice: 610425,
      setup: 'fvg',
      legs: [leg('l1', 'acct-1', { netCents: 16000, netFrom: 'typed' }), leg('l2', 'acct-2', { netCents: 16000, netFrom: 'typed' })],
      rules: [{ ruleId: 'sweep-first', text: 'Liquidity swept first', answer: 'followed' }],
      shots: [shot('s1', shared, { role: 'before', caption: 'The sweep' })],
      noteIds: [noteId(2), noteId(1)],
      reader: { applied: ['instrument:MES'], dismissed: [], spans: { 'instrument:MES': [{ from: 5, to: 8 }] } },
      origins: { instrument: { from: 'words', key: 'instrument:MES' } }
    })
  })
  lib.createEntry({ id: entryId(2), data: entry({ rawText: 'Rough feeling day, still up 1275 pnl across all 3 accounts.' }) })
  lib.createEntry({ id: entryId(3), data: entry({ day: '2026-11-20', shots: [shot('s1', entryOnly, { role: 'after' })] }) })
  lib.createEntry({ id: entryId(4), data: entry({ rawText: 'thrown away', shots: [shot('s1', trashedOnly)] }) })
  lib.trashEntry(entryId(4))
  lib.createEntry({ id: entryId(5), data: entry({ draft: true, rawText: 'half typed, not sent' }) })
  return { lib, shared, entryOnly, trashedOnly }
}

async function writeZip(path: string, files: Record<string, Buffer | string>): Promise<void> {
  const zip = new yazl.ZipFile()
  for (const [name, body] of Object.entries(files)) zip.addBuffer(Buffer.isBuffer(body) ? body : Buffer.from(body), name)
  zip.end()
  await pipeline(zip.outputStream, createWriteStream(path))
}

const manifest = (over: Record<string, unknown> = {}): string =>
  JSON.stringify({ format: BACKUP_FORMAT, formatVersion: 2, schemaVersion: 2, appVersion: '0', createdAt: 1, counts: {}, attachments: [], ...over })

const stored = (lib: Library): unknown => lib.db.listAllEntries().map(({ id, deletedAt, createdAt, updatedAt, revision, data }) => ({ id, trashed: deletedAt !== null, createdAt, updatedAt, revision, data }))
const bytesOf = (lib: Library, id: string): Buffer => readFileSync(lib.attachments.originalPath(lib.getAttachment(id)!))

describe('backup format version 2', () => {
  it('exports every entry, the config, the counts and the pictures entries use', async () => {
    const { lib, shared, entryOnly, trashedOnly } = seed()
    // An image nothing uses is not exported.
    image(lib, makePng(3, 3, [1, 2, 3]))
    const file = join(tempDir(), 'j.tnbackup')
    const summary = await exportBackup(lib, file, APP.appVersion)
    expect(summary).toMatchObject({ noteCount: 2, entryCount: 3, attachmentCount: 3, missingFiles: 0 })

    const reader = await BackupReader.open(file)
    expect(BACKUP_FORMAT_VERSION).toBe(2)
    expect(reader.manifest).toMatchObject({ formatVersion: 2, schemaVersion: 2, counts: { notes: 2, trashed: 0, attachments: 3, pins: 0, entries: 3 } })
    // The picture only an entry uses, and the one only a trashed entry uses, are in the image set.
    expect(reader.manifest.attachments.map((a) => a.id).sort()).toEqual([shared, entryOnly, trashedOnly].sort())
    expect((await reader.readAttachment(entryOnly))!.bytes.equals(GREEN)).toBe(true)
    expect(reader.journal.entries.map((e) => [e.id, e.deletedAt !== null, e.data.draft])).toEqual([
      [entryId(1), false, false],
      [entryId(2), false, false],
      [entryId(3), false, false],
      [entryId(4), true, false],
      [entryId(5), false, true]
    ])
    expect(reader.journal.config).toEqual(SOURCE_CONFIG)
    // Closed again below: Windows will not remove a folder whose database is still open.
    const empty = new Library(tempDir())
    expect(summarize(empty, reader)).toMatchObject({
      noteCount: 2, entryCount: 3, trashedEntryCount: 1, attachmentCount: 3, missingAttachments: 0, overlappingNotes: 0, overlappingEntries: 0, currentNoteCount: 0, currentEntryCount: 0, warnings: []
    })
    empty.close()
    reader.close()
    lib.close()
  })

  it('round-trips the journal into an empty collection', async () => {
    const { lib: source, shared, entryOnly, trashedOnly } = seed()
    const file = join(tempDir(), 'j.tnbackup')
    await exportBackup(source, file, APP.appVersion)

    const target = new Library(tempDir())
    const reader = await BackupReader.open(file)
    const result = await importBackup(target, reader, 'replace', APP)
    reader.close()
    expect(result).toMatchObject({ ok: true, added: 2, entriesAdded: 5, entriesSkipped: 0, entriesCopied: 0, attachmentsImported: 3, missingAttachments: 0, safetyBackupPath: null })

    // Every entry is byte for byte what it was: data, times, revision, Trash.
    expect(stored(target)).toEqual(stored(source))
    expect(target.loadJournal()).toEqual(source.loadJournal())
    expect(target.listTrash()).toEqual(source.listTrash())
    expect(target.layoutState().trashCount).toBe(1)
    for (const [id, bytes] of [[shared, RED], [entryOnly, GREEN], [trashedOnly, BLUE]] as const) expect(bytesOf(target, id).equals(bytes)).toBe(true)

    // The pictures are held by the entries, not just copied: nothing is unreferenced.
    expect(target.db.unreferencedAttachments()).toEqual([])
    // A restored entry keeps working: it can be saved on its revision and taken out of Trash.
    expect(target.saveEntry({ id: entryId(2), expectedRevision: 1, data: entry({ rawText: 'edited after restore' }) }).status).toBe('ok')
    expect(target.restoreEntry(entryId(4))!.entry!.data.rawText).toBe('thrown away')
    source.close()
    target.close()
  })

  it('merge skips an identical entry, keeps the one here where the backup’s differs, and adds the rest', async () => {
    const { lib: source } = seed()
    const file = join(tempDir(), 'j.tnbackup')
    await exportBackup(source, file, APP.appVersion)

    const target = new Library(tempDir())
    // Identical to the backup's entry 2: skipped.
    target.createEntry({ id: entryId(2), data: entry({ rawText: 'Rough feeling day, still up 1275 pnl across all 3 accounts.' }) })
    // Same id as the backup's entry 3 but different words: one trade, and both words must survive.
    target.createEntry({ id: entryId(3), data: entry({ rawText: 'my own entry under that id' }) })
    target.createEntry({ id: entryId(60), data: entry({ rawText: 'mine, untouched' }) })
    const before = stored(target)

    const reader = await BackupReader.open(file)
    expect(summarize(target, reader)).toMatchObject({ overlappingEntries: 2, currentEntryCount: 3, entryCount: 3 })
    const result = await importBackup(target, reader, 'merge', APP)
    reader.close()
    expect(result).toMatchObject({ entriesAdded: 3, entriesSkipped: 2, entriesCopied: 1, safetyBackupPath: null })

    const all = target.db.listAllEntries()
    expect(all).toHaveLength(7)
    // Nothing that was here changed.
    expect((stored(target) as Array<{ id: string }>).filter((e) => [entryId(2), entryId(3), entryId(60)].includes(e.id))).toEqual(before)
    // The backup's version of entry 3 is in Trash under an id of its own, with everything it held.
    const copy = all.find((e) => e.data.day === '2026-11-20')!
    expect(copy.id).not.toBe(entryId(3))
    expect(copy.deletedAt).not.toBeNull()
    expect(copy.data).toEqual(source.db.getEntry(entryId(3))!.data)
    // Its Trash state and the unsent text came along as they were.
    expect(target.db.getEntry(entryId(4))!.deletedAt).not.toBeNull()
    expect(target.db.getEntry(entryId(5))!.data).toMatchObject({ draft: true, rawText: 'half typed, not sent' })

    // The same backup again: nothing new at all.
    const again = await BackupReader.open(file)
    const second = await importBackup(target, again, 'merge', APP)
    again.close()
    expect(second).toMatchObject({ entriesAdded: 0, entriesSkipped: 5, entriesCopied: 0, attachmentsImported: 0 })
    source.close()
    target.close()
  })

  it('merge leaves the text in the box alone when the backup has unsent text too', async () => {
    const { lib: source } = seed()
    const file = join(tempDir(), 'j.tnbackup')
    await exportBackup(source, file, APP.appVersion)
    const target = new Library(tempDir())
    target.createEntry({ id: entryId(70), data: entry({ draft: true, rawText: 'what I am typing now' }) })

    const reader = await BackupReader.open(file)
    const result = await importBackup(target, reader, 'merge', APP)
    reader.close()
    expect(result).toMatchObject({ entriesAdded: 4, entriesSkipped: 1, entriesCopied: 0 })
    expect(target.loadJournal().entries.filter((e) => e.data.draft).map((e) => e.data.rawText)).toEqual(['what I am typing now'])
    source.close()
    target.close()
  })

  it('merge points pictures and linked notes at what was really imported', async () => {
    const source = new Library(tempDir())
    const picture = image(source, RED, 'att-shared-0001')
    source.createNote({ id: noteId(1), title: null, content: text('first note'), tags: [], placement: atEnd })
    source.createNote({ id: noteId(2), title: null, content: text('second note'), tags: [], placement: atEnd })
    source.createEntry({ id: entryId(1), data: entry({ rawText: 'linked', shots: [shot('s1', picture, { caption: 'Mine' })], noteIds: [noteId(2), noteId(1)] }) })
    const file = join(tempDir(), 'j.tnbackup')
    await exportBackup(source, file, APP.appVersion)

    const target = new Library(tempDir())
    // The same attachment id already holds a different image here, used by a note.
    image(target, GREEN, 'att-shared-0001')
    target.createNote({ id: noteId(9), title: null, content: imageNote('att-shared-0001'), tags: [], placement: atEnd })
    // The same note id with different writing: the backup's version comes in as a copy.
    target.createNote({ id: noteId(2), title: null, content: text('my own second note'), tags: [], placement: atEnd })

    const reader = await BackupReader.open(file)
    const result = await importBackup(target, reader, 'merge', APP)
    reader.close()
    expect(result).toMatchObject({ added: 1, copied: 1, entriesAdded: 1, attachmentsImported: 1 })

    const imported = target.db.getEntry(entryId(1))!
    const noteCopy = target.listLive().find((n) => n.plainText === 'second note')!
    expect(noteCopy.id).not.toBe(noteId(2))
    // The link follows the backup's version of the note; the untouched note keeps its id.
    expect(imported.data.noteIds).toEqual([noteCopy.id, noteId(1)])

    // The entry's picture is the backup's image under a new id; the one that was here is unchanged.
    const [imported1] = imported.data.shots
    expect(imported1).toMatchObject({ id: 's1', caption: 'Mine' })
    expect(imported1!.attachmentId).not.toBe('att-shared-0001')
    expect(bytesOf(target, imported1!.attachmentId).equals(RED)).toBe(true)
    expect(bytesOf(target, 'att-shared-0001').equals(GREEN)).toBe(true)
    expect(target.db.isAttachmentReferenced(imported1!.attachmentId)).toBe(true)
    expect(target.db.unreferencedAttachments()).toEqual([])
    source.close()
    target.close()
  })

  it('merge unites the lists by id, what is here winning, and leaves profile and arrangement alone', async () => {
    const { lib: source } = seed()
    const file = join(tempDir(), 'j.tnbackup')
    await exportBackup(source, file, APP.appVersion)

    const target = new Library(tempDir())
    const mine: JournalConfig = {
      ...defaultJournalConfig(),
      profile: { name: 'K', timeZone: 'Europe/London', breakevenBandR100: 5, tradingWindow: null },
      accounts: [account('acct-9', 'Personal', { kind: 'personal' }), account('acct-1', 'My name for it', { color: 'pink' })],
      setups: [item('fvg', 'Fair value gap'), item('ob', 'Order block')],
      rules: [],
      mistakes: [],
      windows: defaultJournalConfig().windows.slice(0, 2),
      ui: { ...defaultJournalConfig().ui, view: 'calendar' }
    }
    target.saveJournalConfig(mine)

    const reader = await BackupReader.open(file)
    await importBackup(target, reader, 'merge', APP)
    reader.close()

    const config = target.getJournalConfig()
    expect(config.profile).toEqual(mine.profile)
    expect(config.ui).toEqual(mine.ui)
    expect(config.accounts).toEqual([...mine.accounts, account('acct-2', 'Eval 2', { firm: 'Apex' })])
    expect(config.setups).toEqual(mine.setups)
    expect(config.groups).toEqual(SOURCE_CONFIG.groups)
    expect(config.rules).toEqual(SOURCE_CONFIG.rules)
    expect(config.mistakes).toEqual(SOURCE_CONFIG.mistakes)
    expect(config.windows.map((w) => w.id)).toEqual([...mine.windows.map((w) => w.id), ...defaultJournalConfig().windows.slice(2).map((w) => w.id)])
    // The same thing as a pure function.
    expect(mergeJournalConfig(mine, SOURCE_CONFIG)).toEqual(config)
    source.close()
    target.close()
  })

  it('replace puts the backup\'s entries and config in place of what was there', async () => {
    const { lib: source } = seed()
    const file = join(tempDir(), 'j.tnbackup')
    await exportBackup(source, file, APP.appVersion)

    const target = new Library(tempDir())
    const old = image(target, makePng(7, 7, [9, 9, 9]))
    const oldPath = target.attachments.originalPath(target.getAttachment(old)!)
    target.saveJournalConfig({ ...defaultJournalConfig(), accounts: [account('acct-9', 'Personal', { kind: 'personal' })], profile: { ...defaultJournalConfig().profile, name: 'K' } })
    target.createEntry({ id: entryId(60), data: entry({ rawText: 'will be replaced', shots: [shot('s1', old)], legs: [leg('l1', 'acct-9')] }) })
    target.createNote({ id: noteId(60), title: null, content: text('a note'), tags: [], placement: atEnd })

    const reader = await BackupReader.open(file)
    const result = await importBackup(target, reader, 'replace', APP)
    reader.close()
    expect(result.safetyBackupPath).toBeTruthy()
    expect(stored(target)).toEqual(stored(source))
    // The config is the backup's, whole: the account that was in use here went with its entry.
    expect(target.getJournalConfig()).toEqual(SOURCE_CONFIG)
    expect(existsSync(oldPath)).toBe(false)
    source.close()
    target.close()
  })

  it('replace writes the safety copy when there are no notes but there are entries', async () => {
    const empty = new Library(tempDir())
    const file = join(tempDir(), 'empty.tnbackup')
    await exportBackup(empty, file, APP.appVersion)

    const target = new Library(tempDir())
    const picture = image(target, RED)
    target.saveJournalConfig(SOURCE_CONFIG)
    target.createEntry({ id: entryId(1), data: entry({ rawText: 'the only thing here', shots: [shot('s1', picture)], legs: [leg('l1', 'acct-1')] }) })
    target.createEntry({ id: entryId(2), data: entry({ rawText: 'in trash' }) })
    target.trashEntry(entryId(2))
    expect(target.listLive()).toEqual([])
    const before = stored(target)

    const reader = await BackupReader.open(file)
    const result = await importBackup(target, reader, 'replace', APP)
    reader.close()
    expect(target.db.listAllEntries()).toEqual([])
    expect(target.getJournalConfig()).toEqual(defaultJournalConfig())

    // The safety copy holds exactly what was replaced, picture included, and brings it back.
    expect(result.safetyBackupPath).toBeTruthy()
    expect(readdirSync(target.backupDir).filter((name) => name.startsWith('before-restore-'))).toHaveLength(1)
    const safety = await BackupReader.open(result.safetyBackupPath!)
    expect(safety.journal.entries.map((e) => e.id)).toEqual([entryId(1), entryId(2)])
    expect((await safety.readAttachment(picture))!.bytes.equals(RED)).toBe(true)
    await importBackup(target, safety, 'replace', APP)
    safety.close()
    expect(stored(target)).toEqual(before)
    expect(target.getJournalConfig()).toEqual(SOURCE_CONFIG)
    empty.close()
    target.close()
  })

  it('makes no safety copy when there is nothing to lose', async () => {
    const { lib: source } = seed()
    const file = join(tempDir(), 'j.tnbackup')
    await exportBackup(source, file, APP.appVersion)
    const target = new Library(tempDir())
    target.saveJournalConfig(SOURCE_CONFIG)
    const reader = await BackupReader.open(file)
    expect((await importBackup(target, reader, 'replace', APP)).safetyBackupPath).toBeNull()
    reader.close()
    source.close()
    target.close()
  })
})

describe('Eval | Funded in a backup (DAY.md 5.1)', () => {
  const leg = (id: string, accountId: string): Leg => ({ id, accountId, unnamed: null, contracts: 1, instrument: null, status: 'taken', netCents: 5000, netFrom: 'typed', feesCents: null })

  /** Two Eval trades, a Funded trade, a trade with an account in each, and an Eval and a Funded page of one date, with the switch on Funded. */
  function bothCalendars(dir = tempDir()): Library {
    const lib = new Library(dir)
    lib.saveJournalConfig({ ...SOURCE_CONFIG, ui: { ...SOURCE_CONFIG.ui, book: 'funded' } })
    lib.createEntry({ id: entryId(1), data: entry({ rawText: 'eval trade one', instrument: 'MES', direction: 'long' }) })
    lib.createEntry({ id: entryId(2), data: entry({ rawText: 'eval trade two', instrument: 'MES', direction: 'short' }) })
    lib.createEntry({ id: entryId(3), data: entry({ rawText: 'funded trade', instrument: 'MES', direction: 'long', book: 'funded' }) })
    lib.createEntry({ id: entryId(4), data: entry({ kind: 'day', dayNotes: { morning: 'Eval plan: wait for the sweep.', writeUps: [] } }) })
    lib.createEntry({ id: entryId(5), data: entry({ kind: 'day', dayNotes: { morning: 'Funded plan: one trade, small.', writeUps: [] }, book: 'funded' }) })
    lib.createEntry({ id: entryId(6), data: entry({ rawText: 'on both', instrument: 'MES', direction: 'long', legs: [leg('l1', 'acct-1'), { ...leg('l2', 'acct-2'), book: 'funded' }] }) })
    return lib
  }

  it('Replace puts both calendars back exactly: the two pages of one date, the switch, and the row of Funded ids', async () => {
    const source = bothCalendars()
    const file = join(tempDir(), 'j.tnbackup')
    await exportBackup(source, file, APP.appVersion)
    const reader = await BackupReader.open(file)
    expect(reader.journal.config?.ui.book).toBe('funded')
    expect(reader.journal.entries.filter((e) => e.data.book === 'funded').map((e) => e.id)).toEqual([entryId(3), entryId(5)])

    const target = new Library(tempDir())
    target.createEntry({ id: entryId(60), data: entry({ rawText: 'will be replaced' }) })
    const result = await importBackup(target, reader, 'replace', APP)
    reader.close()
    expect(result).toMatchObject({ ok: true, entriesAdded: 6, entriesCopied: 0 })
    expect(stored(target)).toEqual(stored(source))
    // The trade on both is one entry in both calendars, its Funded account noted beside the entries like the Funded ids.
    expect(calendarsOf(target.db.getEntry(entryId(6))!.data)).toEqual(['eval', 'funded'])
    expect(target.db.getSetting<{ legs: unknown }>('fundedParts')?.legs).toEqual({ [entryId(6)]: ['l2'] })
    expect(target.getJournalConfig().ui.book).toBe('funded')
    expect(target.getJournalConfig()).toEqual(source.getJournalConfig())
    // Two day records on that date, only the Funded one with the key.
    const pages = target.db.listAllEntries().filter((e) => e.data.kind === 'day' && e.data.day === '2026-11-19')
    expect(pages.map((e) => [e.id, e.data.book ?? 'eval', e.data.dayNotes?.morning])).toEqual([
      [entryId(4), 'eval', 'Eval plan: wait for the sweep.'],
      [entryId(5), 'funded', 'Funded plan: one trade, small.']
    ])
    expect(target.db.getSetting<{ ids: string[] }>('fundedEntries')?.ids.sort()).toEqual([entryId(3), entryId(5)])
    expect(target.db.restoreFundedEntries()).toBe(0)
    source.close()
    target.close()
  })

  it('Merge of a backup from before the calendars skips every entry as identical, makes no copy, and keeps the switch on Funded', async () => {
    // Before the calendars: everything Eval.
    const before = new Library(tempDir())
    before.saveJournalConfig(SOURCE_CONFIG)
    before.createEntry({ id: entryId(1), data: entry({ rawText: 'eval trade one', instrument: 'MES', direction: 'long' }) })
    before.createEntry({ id: entryId(2), data: entry({ rawText: 'eval trade two', instrument: 'MES', direction: 'short' }) })
    before.createEntry({ id: entryId(4), data: entry({ kind: 'day', dayNotes: { morning: 'Eval plan: wait for the sweep.', writeUps: [] } }) })
    const file = join(tempDir(), 'old.tnbackup')
    await exportBackup(before, file, APP.appVersion)

    // Now: the same entries, and the Funded calendar beside them.
    const now = bothCalendars()
    const held = stored(now)
    const reader = await BackupReader.open(file)
    const result = await importBackup(now, reader, 'merge', APP)
    reader.close()
    expect(result).toMatchObject({ entriesAdded: 0, entriesSkipped: 3, entriesCopied: 0 })
    expect(stored(now)).toEqual(held)
    expect(now.getJournalConfig().ui.book).toBe('funded')
    expect(now.db.getSetting<{ ids: string[] }>('fundedEntries')?.ids.sort()).toEqual([entryId(3), entryId(5)])
    before.close()
    now.close()
  })
})

describe('a version 1 backup', () => {
  const v1Note = { id: noteId(1), title: 'From 0.1', content: text('written before the journal'), tags: [], createdAt: 1, updatedAt: 2 }
  const v1 = async (dir: string): Promise<string> => {
    const file = join(dir, 'old.tnbackup')
    await writeZip(file, {
      'manifest.json': manifest({ formatVersion: 1, schemaVersion: 1, counts: { notes: 1, trashed: 0, attachments: 0, pins: 0 } }),
      'data.json': JSON.stringify({ notes: [v1Note], layout: { rows: [] }, pins: [] })
    })
    return file
  }

  it('still imports, and holds no journal', async () => {
    const reader = await BackupReader.open(await v1(tempDir()))
    expect(reader.journal).toEqual({ entries: [], config: null, unreadable: false })
    const target = new Library(tempDir())
    expect(summarize(target, reader)).toMatchObject({ noteCount: 1, entryCount: 0, trashedEntryCount: 0, overlappingEntries: 0, warnings: [] })
    const result = await importBackup(target, reader, 'replace', APP)
    reader.close()
    expect(result).toMatchObject({ ok: true, added: 1, entriesAdded: 0, entriesSkipped: 0, entriesCopied: 0 })
    expect(target.listLive().map((n) => n.plainText)).toEqual(['written before the journal'])
    expect(target.loadJournal()).toEqual({ entries: [], config: defaultJournalConfig() })
    target.close()
  })

  it('merged into a journal leaves every entry and the config as they are', async () => {
    const { lib: target } = seed()
    const before = stored(target)
    const reader = await BackupReader.open(await v1(tempDir()))
    await importBackup(target, reader, 'merge', APP)
    reader.close()
    expect(stored(target)).toEqual(before)
    expect(target.getJournalConfig()).toEqual(SOURCE_CONFIG)
    expect(target.listLive().some((n) => n.plainText === 'written before the journal')).toBe(true)
    target.close()
  })

  it('says so before a Replace that would leave the journal empty, and keeps the entries in the safety copy', async () => {
    const { lib: target } = seed()
    const reader = await BackupReader.open(await v1(tempDir()))
    expect(summarize(target, reader).warnings.join(' ')).toMatch(/made before the trade journal existed/)
    const result = await importBackup(target, reader, 'replace', APP)
    reader.close()
    expect(target.db.listAllEntries()).toEqual([])
    // The lists and accounts are not in an old file, so they stay.
    expect(target.getJournalConfig()).toEqual(SOURCE_CONFIG)
    const safety = await BackupReader.open(result.safetyBackupPath!)
    expect(safety.journal.entries).toHaveLength(5)
    safety.close()
    target.close()
  })
})

describe('a backup that cannot be trusted', () => {
  const good = { id: entryId(1), revision: 3, createdAt: 10, updatedAt: 20, deletedAt: null, data: entry({ rawText: 'a good entry' }) }

  it('skips entries that are not entries, says how many, and imports the rest sanitised', async () => {
    const file = join(tempDir(), 'm.tnbackup')
    await writeZip(file, {
      'manifest.json': manifest(),
      'data.json': JSON.stringify({
        notes: [],
        layout: { rows: [] },
        journal: {
          entries: [
            good,
            { ...good, id: 'bad id' },
            { ...good, id: entryId(2), data: 'not an object' },
            { ...good, id: entryId(3), createdAt: 'yesterday' },
            { ...good, data: entry({ rawText: 'same id again' }) },
            'junk',
            null,
            { ...good, id: entryId(4), revision: -2, deletedAt: 30, data: { rawText: 'kept, cleaned', entryPrice: 1e15, legs: [{ id: 'l1' }], shots: [{ id: 's1', attachmentId: '../../x' }] } }
          ],
          config: { accounts: [account('acct-1', 'Eval 1'), { id: 'no kind' }], profile: { timeZone: 'Mars/Olympus' }, rules: 'none' }
        }
      })
    })
    const reader = await BackupReader.open(file)
    expect(reader.warnings).toEqual(['6 journal entries in the backup could not be read and will be skipped.'])
    expect(reader.journal.entries.map((e) => e.id)).toEqual([entryId(1), entryId(4)])
    expect(reader.journal.config).toEqual({ ...defaultJournalConfig(), accounts: [account('acct-1', 'Eval 1')] })

    const target = new Library(tempDir())
    expect(summarize(target, reader)).toMatchObject({ entryCount: 1, trashedEntryCount: 1 })
    const result = await importBackup(target, reader, 'merge', APP)
    reader.close()
    expect(result).toMatchObject({ entriesAdded: 2 })
    expect(target.db.getEntry(entryId(1))).toMatchObject({ revision: 3, createdAt: 10, updatedAt: 20, deletedAt: null })
    const cleaned = target.db.getEntry(entryId(4))!
    expect(cleaned).toMatchObject({ revision: 1, deletedAt: 30 })
    expect(cleaned.data).toEqual(sanitizeEntryData({ rawText: 'kept, cleaned' }, 10))
    target.close()
  })

  it('skips a journal that is not one and still imports the notes', async () => {
    const file = join(tempDir(), 'm.tnbackup')
    await writeZip(file, {
      'manifest.json': manifest(),
      'data.json': JSON.stringify({ notes: [{ id: noteId(1), title: null, content: text('still here'), tags: [], createdAt: 1, updatedAt: 2 }], layout: { rows: [] }, journal: { entries: 'all of them' } })
    })
    const reader = await BackupReader.open(file)
    expect(reader.warnings).toEqual(['The trade journal in the backup could not be read. Your journal here is kept as it is, whichever you choose.'])
    expect(reader.journal).toEqual({ entries: [], config: null, unreadable: true })
    const target = new Library(tempDir())
    await importBackup(target, reader, 'merge', APP)
    reader.close()
    expect(target.listLive().map((n) => n.plainText)).toEqual(['still here'])
    target.close()
  })

  it('says in one line that a Replace keeps the journal when the journal in a new file cannot be read', async () => {
    const file = join(tempDir(), 'm.tnbackup')
    await writeZip(file, { 'manifest.json': manifest(), 'data.json': JSON.stringify({ notes: [], layout: { rows: [] }, journal: { entries: 'all of them' } }) })
    const reader = await BackupReader.open(file)
    const { lib: target } = seed()
    const warnings = summarize(target, reader).warnings
    reader.close()
    // The file was made with the journal; it is damaged, not old. One line, and it says what Replace does.
    expect(warnings).toEqual(['The trade journal in the backup could not be read. Your journal here is kept as it is, whichever you choose.'])
    target.close()
  })

  for (const [what, journal] of [
    ['not a journal', { entries: 'all of them' }],
    ['missing from a version 2 file', undefined]
  ] as const) {
    it(`replace keeps the entries, Trash, config and pictures here when the backup's journal is ${what}`, async () => {
      const { lib: target, shared, entryOnly, trashedOnly } = seed()
      const before = target.db.listAllEntries()
      const file = join(tempDir(), 'm.tnbackup')
      await writeZip(file, {
        'manifest.json': manifest(),
        'data.json': JSON.stringify({ notes: [{ id: noteId(7), title: null, content: text('from the backup'), tags: [], createdAt: 1, updatedAt: 2 }], layout: { rows: [] }, journal })
      })
      const reader = await BackupReader.open(file)
      expect(reader.journal.unreadable).toBe(true)
      const result = await importBackup(target, reader, 'replace', APP)
      reader.close()
      // The notes are the backup's...
      expect(target.listLive().map((n) => n.plainText)).toEqual(['from the backup'])
      // ...the journal is what was here, every entry exactly as it was (the box's text and Trash too).
      expect(target.db.listAllEntries()).toEqual(before)
      expect(target.db.listTrashedEntries().map((e) => e.id)).toEqual([entryId(4)])
      expect(target.getJournalConfig()).toEqual(SOURCE_CONFIG)
      // The pictures the entries use are still there, files and all.
      for (const id of [shared, entryOnly, trashedOnly]) {
        const row = target.db.getAttachment(id)
        expect(row).not.toBeNull()
        expect(target.attachments.hasOriginal(row!)).toBe(true)
        expect(target.db.isAttachmentReferenced(id)).toBe(true)
      }
      expect(result.safetyBackupPath).not.toBeNull()
      target.close()
    })
  }

  it('reports an entry picture the archive does not hold and still imports the entry', async () => {
    const file = join(tempDir(), 'm.tnbackup')
    await writeZip(file, {
      'manifest.json': manifest(),
      'data.json': JSON.stringify({ notes: [], layout: { rows: [] }, journal: { entries: [{ ...good, data: entry({ rawText: 'with a lost picture', shots: [shot('s1', 'att-00000404', { caption: 'Gone' })] }) }] } })
    })
    const reader = await BackupReader.open(file)
    const target = new Library(tempDir())
    const summary = summarize(target, reader)
    expect(summary.missingAttachments).toBe(1)
    expect(summary.warnings.join(' ')).toMatch(/1 picture of a journal entry is missing from the backup/)
    const result = await importBackup(target, reader, 'merge', APP)
    reader.close()
    expect(result).toMatchObject({ entriesAdded: 1, attachmentsImported: 0, missingAttachments: 1 })
    expect(target.db.getEntry(entryId(1))!.data).toMatchObject({ rawText: 'with a lost picture', shots: [{ id: 's1', attachmentId: 'att-00000404', caption: 'Gone' }] })
    target.close()
  })
})

describe('the CSV file', () => {
  it('is written whole or not at all', () => {
    const dir = tempDir()
    const file = join(dir, 'sub', 'trades.csv')
    writeTextFile(file, '\uFEFFday,net\r\n2026-11-19,160.00\r\n')
    expect(readFileSync(file, 'utf8')).toBe('\uFEFFday,net\r\n2026-11-19,160.00\r\n')
    expect(existsSync(`${file}.partial`)).toBe(false)
    // Writing again replaces the file.
    writeTextFile(file, 'day\r\n')
    expect(readFileSync(file, 'utf8')).toBe('day\r\n')
    // Too much text is refused before anything is written.
    const big = join(dir, 'big.csv')
    expect(() => writeTextFile(big, 'x'.repeat(MAX_TEXT_FILE_BYTES + 1))).toThrow(/larger than 50 MB/)
    expect(existsSync(big)).toBe(false)
    expect(existsSync(`${big}.partial`)).toBe(false)
  })

  it('offers a file name that is only ever a name', () => {
    expect(safeFileName('Trades 2026-11', 'csv', 'trades')).toBe('Trades 2026-11.csv')
    expect(safeFileName('trades.CSV', 'csv', 'trades')).toBe('trades.csv')
    expect(safeFileName('..\\..\\Windows\\system32\\evil', 'csv', 'trades')).toBe('Windows system32 evil.csv')
    expect(safeFileName('../../etc/passwd', 'csv', 'trades')).toBe('etc passwd.csv')
    expect(safeFileName('C:\\x<y>|z?*"', 'csv', 'trades')).toBe('C x y z.csv')
    expect(safeFileName('  ...  ', 'csv', 'trades')).toBe('trades.csv')
    expect(safeFileName('', 'csv', 'trades')).toBe('trades.csv')
    expect(safeFileName('NUL', 'csv', 'trades')).toBe('trades.csv')
    expect(safeFileName('a\u0000b\nc', 'csv', 'trades')).toBe('a b c.csv')
    expect(safeFileName('n'.repeat(300), 'csv', 'trades')).toBe(`${'n'.repeat(100)}.csv`)
  })
})
