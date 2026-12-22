/**
 * Upgrading a profile an earlier version left: the safety copy is made before anything writes,
 * everything shows in this version, and Settings → Backup and import puts the copy back.
 *
 * The profiles are written the way the earlier versions wrote them. Chromium's own stores (Local
 * Storage, IndexedDB) are written by Chromium, from the page, in a first start; then the version
 * that start wrote down, and its name in the session row, are removed, as Q 0.8.1 and 0.6.x wrote
 * neither, and Q 0.8.1's other files are put beside them. 0.6.1, Q 0.8.1 and this version run the
 * same Electron (45.3.3) and write the same schema 2 notes database, so the files are what those
 * versions left. EVERYTHING HERE IS MADE UP.
 */
import { createHash, randomUUID } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import type { ElectronApplication, Page } from '@playwright/test'
import type { CopyAtStart, RestoreReport } from '@shared/upgrade'
import { expect, test } from './fixtures'
import { boardLabels, clickEmptySpace, makePng, notes } from './helpers'
import { freshDataDir, launch, removeDataDir, type Launched } from './launch'
import { blankEntry, fromFile, legOf, logRows, openTrades, seedJournal, storedEntries } from './trades-helpers'

const SIZE = { width: 1100, height: 1000 }
const dirs = new Set<string>()
test.afterAll(() => {
  for (const dir of dirs) removeDataDir(dir)
})

const sha = (bytes: Buffer): string => createHash('sha256').update(bytes).digest('hex')

/** Every file under the named parts of `root`, by "/" path, with its SHA-256. */
function filesOf(root: string, parts: string[]): Record<string, string> {
  const out: Record<string, string> = {}
  const visit = (path: string): void => {
    if (!existsSync(path)) return
    if (statSync(path).isDirectory()) for (const name of readdirSync(path)) visit(join(path, name))
    else out[relative(root, path).split(sep).join('/')] = sha(readFileSync(path))
  }
  for (const part of parts) visit(join(root, ...part.split('/')))
  return out
}

const STORES = ['library/notes.db', 'Local Storage', 'IndexedDB', 'q-provider.json', 'trade-videos.sqlite', 'q-replay-location.json']
const backupsOf = (dataDir: string): string => join(dataDir, 'library', 'backups')
const copiesIn = (dataDir: string, prefix: string): string[] =>
  existsSync(backupsOf(dataDir)) ? readdirSync(backupsOf(dataDir)).filter((name) => name.startsWith(prefix) && !name.endsWith('.partial')).sort() : []

interface Manifest {
  kind: string
  from: string | null
  to: string
  items: Array<{ id: string; state: string }>
  files: Array<{ path: string; bytes: number; sha256: string }>
  recordings: { count: number; files: Array<{ name: string; bytes: number }> }
}
const manifestOf = (dir: string): Manifest => JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8')) as Manifest

/** Rows of a database, read from a copy so the file itself is never opened. */
function rowsOf(file: string, sql: string): unknown[] {
  const scratch = join(freshDataDir(), 'read.db')
  dirs.add(join(scratch, '..'))
  copyFileSync(file, scratch)
  const db = new DatabaseSync(scratch, { readOnly: true })
  try {
    return db.prepare(sql).all()
  } finally {
    db.close()
  }
}

async function startReport(app: ElectronApplication): Promise<{ atStart: CopyAtStart; restore: RestoreReport | null }> {
  return app.evaluate(() => (globalThis as unknown as { __tnTest: { startReport: { atStart: CopyAtStart; restore: RestoreReport | null } } }).__tnTest.startReport)
}

async function openGearItem(page: Page, name: RegExp): Promise<void> {
  const item = page.getByRole('menuitem', { name })
  await expect(async () => {
    if (!(await item.isVisible())) await page.getByTestId('gear').click()
    await item.click({ timeout: 2000 })
  }).toPass({ timeout: 15_000 })
}

async function closeSheet(page: Page): Promise<void> {
  await page.keyboard.press('Escape')
  await expect(page.locator('.sheet')).toHaveCount(0)
}

/** What the page holds in Local Storage under these keys. */
async function localValues(page: Page, keys: string[]): Promise<Record<string, string | null>> {
  return page.evaluate((names) => Object.fromEntries(names.map((name) => [name, localStorage.getItem(name)])), keys)
}

/** Put a Decision (Moment) in Q's research store from the page, as Q's Decisions log does. */
async function putMoment(page: Page, moment: { id: string; kind: string; at: number; text: string }): Promise<void> {
  await page.evaluate(
    (item) =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open('trading-notes.research.1', 1)
        open.onupgradeneeded = () => {
          for (const name of ['bars', 'catalog', 'prefs', 'ideas', 'frames']) open.result.createObjectStore(name)
        }
        open.onerror = () => reject(open.error)
        open.onsuccess = () => {
          const db = open.result
          const tx = db.transaction(['ideas'], 'readwrite')
          tx.objectStore('ideas').put(item, item.id)
          tx.oncomplete = () => {
            db.close()
            resolve()
          }
          tx.onerror = () => reject(tx.error)
        }
      }),
    moment
  )
}

/**
 * The session row as 0.6.x and Q 0.8.1 write it, once the app has quit: their getSession knows
 * openNoteId and cleanExit only, so a start or a quit of theirs leaves no version's name in it.
 * Returns the row as written.
 */
function sessionAsOlderVersionWritesIt(dataDir: string, cleanExit: boolean): string {
  const db = new DatabaseSync(join(dataDir, 'library', 'notes.db'))
  try {
    const row = db.prepare(`SELECT value_json FROM settings WHERE key = 'session'`).get() as { value_json: string }
    const { openNoteId } = JSON.parse(row.value_json) as { openNoteId: string | null }
    const session = JSON.stringify({ openNoteId, cleanExit })
    db.prepare(`UPDATE settings SET value_json = ? WHERE key = 'session'`).run(session)
    return session
  } finally {
    db.close()
  }
}

/**
 * The notes database without the row this version writes at its first start with the rule that a
 * typed trade is said only (store/db.ts `noticeTypedSaid`): 0.8.1 and 0.6.x never wrote it.
 */
function withoutTypedNoticeRow(dataDir: string): void {
  const db = new DatabaseSync(join(dataDir, 'library', 'notes.db'))
  try {
    db.prepare(`DELETE FROM settings WHERE key = 'saidTypedNotice'`).run()
  } finally {
    db.close()
  }
}

/** What the window is told at this start (Settings → Backup and import reads the same). */
const upgradeStatus = (page: Page): Promise<{ typedSaid: number; remarked: number }> =>
  page.evaluate(() => (window as unknown as { tnUpgrade: { status: () => Promise<{ typedSaid: number; remarked: number }> } }).tnUpgrade.status())

/** The links from trades to his own videos, read from a copy of trade-videos.sqlite. */
const videoLinks = (dataDir: string): unknown[] => rowsOf(join(dataDir, 'trade-videos.sqlite'), 'SELECT owner, file FROM links ORDER BY file')

/** Every Decision (Moment) in Q's research store, as the page reads it. */
async function storedMoments(page: Page): Promise<Array<{ id: string; text: string }>> {
  return page.evaluate(
    () =>
      new Promise<Array<{ id: string; text: string }>>((resolve, reject) => {
        const open = indexedDB.open('trading-notes.research.1', 1)
        open.onupgradeneeded = () => {
          for (const name of ['bars', 'catalog', 'prefs', 'ideas', 'frames']) open.result.createObjectStore(name)
        }
        open.onerror = () => reject(open.error)
        open.onsuccess = () => {
          const db = open.result
          const all = db.transaction('ideas').objectStore('ideas').getAll()
          all.onsuccess = () => {
            db.close()
            resolve(all.result as Array<{ id: string; text: string }>)
          }
          all.onerror = () => reject(all.error)
        }
      })
  )
}

// ------------------------------------------------------------------ what the earlier versions left

const MOMENT = { id: 'moment-seeded-0001', kind: 'idea', at: Date.UTC(2026, 11, 11, 14, 38), text: 'Made-up idea: London low swept, waiting for the retrace.' }
/** A Decision written in this version, after the update. */
const AFTER = { id: 'moment-after-00002', kind: 'idea', at: Date.UTC(2026, 11, 15, 14, 50), text: 'Made-up idea written after the update.' }
const byId = <T extends { id: string }>(items: T[]): T[] => [...items].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
const RULE = { id: 'fact-seeded-1', text: 'Made-up rule: I wait for a retest.', at: Date.UTC(2026, 11, 10, 22, 0), kind: 'Rule' }

/** Local Storage as 0.6.x left it: the day write-up drafts, the News choices and the chart's refusals. */
const LOCAL_06: Record<string, string> = {
  'tn.day.draft.2026-12-10': 'Made-up draft of the day write-up, never sent.',
  'tn.news.section': 'markets',
  'tn.bias.symbol': 'MNQ',
  'tn.chart.refusals': '["made-up-refusal"]'
}

/** And what Q 0.8.1 added: its memory (a rule), check-ins, voice and study settings. */
const LOCAL_081: Record<string, string> = {
  ...LOCAL_06,
  'tn.q.coach.1': JSON.stringify({
    version: 1,
    facts: [RULE],
    lines: [],
    // Not yet activated on this computer, so Q's watcher raises no reminders during the test.
    prefs: { active: true, events: true, coach: true, clock: '16:05', daily: true, limit: 0, streak: 2, spoken: false, cloudMemory: false, cloudStats: false, watchTime: false, plan: '', activatedAt: 0 },
    thread: '00000000-0000-4000-8000-000000000001',
    reminders: []
  }),
  'tn.q.behavior.1': JSON.stringify({ version: 1, days: { 'America/Chicago|2026-12-11': { sleep: 7, feeling: 'Calm', at: RULE.at } }, trades: {} }),
  'tn.q.voiceOnOpen': 'off',
  'tn.q.study.v2': '{"ict-01":"Made-up study note."}'
}

const SEGMENTS = [
  'q-11111111-2222-4333-8444-555555555555-1765466400000-vp9-1765466430000-0123456789abcdef0123456789abcdef.webm',
  'q-11111111-2222-4333-8444-555555555555-1765466430000-vp9-partial.webm'
]
const PROVIDER_081 = JSON.stringify({ provider: 'openai', model: 'gpt-4.1-mini', encrypted: Buffer.from('made-up encrypted key bytes').toString('base64') })

interface SeedHandle {
  library: {
    importImage: (input: unknown) => { id: string }
    createNote: (input: unknown) => unknown
    ensureSessionLog: (at: number) => { note: { id: string; revision: number } }
    saveNote: (input: unknown) => unknown
    trashNote: (id: string) => unknown
    setPins: (ids: string[]) => unknown
    setPreferences: (patch: unknown) => unknown
  }
}

const doc = (words: string): unknown => ({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: words }] }] })

/**
 * Write the profile the way `version` left it, then quit. The version this start writes down is
 * removed afterwards: 0.6.x and Q 0.8.1 recorded none.
 */
async function writeOldProfile(dataDir: string, version: '0.8.1' | '0.6.1'): Promise<void> {
  const ctx = await launch({ dataDir, size: SIZE })
  await ctx.app.evaluate((_electron, input) => {
    const { library } = (globalThis as unknown as { __tnTest: SeedHandle }).__tnTest
    const image = library.importImage({ bytes: new Uint8Array(Buffer.from(input.png, 'base64')), name: 'made-up-chart.png', width: 8, height: 6, preview: null })
    const lecture = { type: 'doc', content: [...(input.lecture as { content: unknown[] }).content, { type: 'noteImage', attrs: { attachmentId: image.id, width: 100, caption: 'Made-up chart', naturalWidth: 8, naturalHeight: 6 } }] }
    library.createNote({ id: 'note-plan-00000001', title: 'Made-up Monday plan', content: input.plan, tags: ['plan'], placement: { kind: 'row', index: 0 } })
    library.createNote({ id: 'note-lecture-0002', title: 'Made-up lecture notes', content: lecture, tags: [], placement: { kind: 'row', index: 9999 } })
    library.createNote({ id: 'note-trash-0000003', title: 'Made-up old note', content: input.lecture, tags: [], placement: { kind: 'row', index: 9999 } })
    library.trashNote('note-trash-0000003')
    const log = library.ensureSessionLog(input.at)
    library.saveNote({ id: log.note.id, expectedRevision: log.note.revision, content: input.quick })
    library.setPins(['note-plan-00000001'])
    library.setPreferences({ fontSize: 19, compactCards: true })
  }, { plan: doc('Wait for the made-up London low sweep.'), lecture: doc('Made-up lecture words.'), quick: doc('9:41 made-up quick note'), at: Date.now(), png: makePng(8, 6, [200, 30, 30]).toString('base64') })
  await seedJournal(
    ctx.app,
    [
      fromFile(blankEntry({ rawText: 'Made-up long MES after the sweep, filled from the file.', instrument: 'MES', direction: 'long', entryMin: 581, exitMin: 598, legs: [legOf('acct-sample-eval', 10_250)] })),
      // Told to Q in 0.8.1: no said mark (0.8.1 had none). In this version a trade from words with no file behind it, said only.
      blankEntry({ rawText: 'Log a trade. Made-up short MNQ after the retest.', instrument: 'MNQ', direction: 'short', entryMin: 605 }),
      blankEntry({ rawText: 'Made-up short I saw and did not take.', missed: true, instrument: 'MES', direction: 'short' })
    ],
    { accounts: [{ id: 'acct-sample-eval', name: 'Sample Eval', firm: 'Sample Firm', kind: 'evaluation', sizeCents: 5_000_000, color: 'blue', archived: false }] }
  )
  // Chromium's own stores, written from the page as the earlier version's page wrote them.
  const local = version === '0.8.1' ? LOCAL_081 : LOCAL_06
  await ctx.page.evaluate((values) => {
    for (const [key, value] of Object.entries(values)) localStorage.setItem(key, value)
  }, local)
  if (version === '0.8.1') await putMoment(ctx.page, MOMENT)
  expect(await localValues(ctx.page, Object.keys(local))).toEqual(local)
  await ctx.quit()
  // A clean quit leaves the notes database in one file, as an earlier version's clean quit did.
  const wal = join(dataDir, 'library', 'notes.db-wal')
  expect(existsSync(wal) ? statSync(wal).size : 0).toBe(0)

  // Neither wrote a version down, nor its name into the session row, nor the row of the said-only notice this version writes at its first start.
  rmSync(join(dataDir, 'last-run-version.json'))
  sessionAsOlderVersionWritesIt(dataDir, true)
  withoutTypedNoticeRow(dataDir)
  expect(existsSync(wal) ? statSync(wal).size : 0).toBe(0)
  if (version === '0.6.1') {
    // 0.6.x had no Q: none of its stores.
    for (const name of ['IndexedDB', 'WebStorage', 'q-provider.json', 'trade-videos.sqlite', 'Q Replays']) rmSync(join(dataDir, name), { recursive: true, force: true })
    return
  }
  writeFileSync(join(dataDir, 'q-provider.json'), PROVIDER_081)
  const videos = new DatabaseSync(join(dataDir, 'trade-videos.sqlite'))
  videos.exec('CREATE TABLE IF NOT EXISTS links(id TEXT PRIMARY KEY, owner TEXT NOT NULL, created INTEGER NOT NULL, file TEXT NOT NULL, bytes INTEGER NOT NULL, signature TEXT NOT NULL, UNIQUE(owner, created, file)) STRICT;')
  videos.prepare('INSERT INTO links VALUES (?, ?, ?, ?, ?, ?)').run(randomUUID(), 'entry-made-up', 1, 'C:\\Videos\\made-up-trade.mp4', 123456, 'a'.repeat(64))
  videos.close()
  mkdirSync(join(dataDir, 'Q Replays'), { recursive: true })
  writeFileSync(join(dataDir, 'Q Replays', '.q-replay-storage-v1'), 'Trading Notes · Q silent video segments\n')
  writeFileSync(join(dataDir, 'Q Replays', SEGMENTS[0]!), Buffer.alloc(3000, 1))
  writeFileSync(join(dataDir, 'Q Replays', SEGMENTS[1]!), Buffer.alloc(1000, 2))
}

/** The checks both upgrades share: the copy was made first and holds the stores as they were; the notes and trades show. */
async function upgradedIntact(ctx: Launched, before: Record<string, string>, pictures: Record<string, string>, version: string): Promise<{ name: string; dir: string; manifest: Manifest }> {
  const { app, page, dataDir } = ctx
  const report = await startReport(app)
  expect(report.atStart).toMatchObject({ state: 'made', from: null, to: version, skipped: [] })
  // The screenshots are not in the copy: the update leaves every one of them as it was.
  expect(Object.keys(pictures).length).toBeGreaterThan(0)
  expect(filesOf(dataDir, ['library/attachments'])).toEqual(pictures)
  const name = (report.atStart as { name: string }).name
  expect(name).toMatch(new RegExp(`^upgrade-before-${version.replace(/\./g, '\\.')}-to-${version.replace(/\./g, '\\.')}-`))
  expect(copiesIn(dataDir, 'upgrade-')).toEqual([name])
  const dir = join(backupsOf(dataDir), name)
  const manifest = manifestOf(dir)
  // Byte for byte what the profile held before this start: nothing had written yet.
  expect(filesOf(dir, STORES)).toEqual(before)
  for (const file of manifest.files) expect(file.sha256, file.path).toBe(before[file.path])
  expect(JSON.parse(readFileSync(join(dataDir, 'last-run-version.json'), 'utf8'))).toMatchObject({ version })

  // A quiet line says so.
  await expect(page.locator('.toast').filter({ hasText: `Before starting ${version}, Trading Notes made a safety copy` })).toBeVisible()
  // The first start with the rule that a trade from his words is said only: one line with how many
  // (the one told to Q in 0.8.1, which has no mark and no file: "from your own words", not "typed"),
  // with its X; nothing of his changed for it.
  expect(await upgradeStatus(page)).toMatchObject({ typedSaid: 1, remarked: 0 })
  const notice = page.locator('.toast').filter({ hasText: 'from your own words' })
  await expect(notice).toHaveText('1 trade from your own words has no copier file behind it, so it now counts as said only. Only trades from a copier file count: import your files and they count.')
  await notice.getByRole('button', { name: 'Dismiss' }).click()
  await expect(notice).toHaveCount(0)

  // The notes: on the board, the session log, Trash; and the trades in the journal.
  await expect.poll(() => boardLabels(page)).toEqual(expect.arrayContaining(['Made-up Monday plan', 'Made-up lecture notes']))
  await expect(notes(page)).toHaveCount(3)
  const entries = await storedEntries(app)
  expect(entries.map((entry) => entry.data.rawText).sort()).toEqual(
    ['Log a trade. Made-up short MNQ after the retest.', 'Made-up long MES after the sweep, filled from the file.', 'Made-up short I saw and did not take.'].sort()
  )
  expect(entries.find((entry) => entry.data.rawText.startsWith('Log a trade.'))!.data.said ?? null).toBeNull()
  await openTrades(page)
  for (const words of ['Made-up long MES after the sweep', 'Made-up short MNQ after the retest', 'Made-up short I saw and did not take']) {
    await expect(logRows(page).filter({ hasText: words })).toHaveCount(1)
  }
  return { name, dir, manifest }
}

test('a profile Q 0.8.1 left: the copy is made before anything writes, everything shows, no cloud path turns on, and Settings puts the copy back', async () => {
  test.setTimeout(240_000)
  const dataDir = freshDataDir()
  dirs.add(dataDir)
  await writeOldProfile(dataDir, '0.8.1')
  const before = filesOf(dataDir, STORES)
  const pictures = filesOf(dataDir, ['library/attachments'])
  expect(Object.keys(before).some((path) => path.startsWith('IndexedDB/'))).toBe(true)
  expect(Object.keys(before).some((path) => path.startsWith('Local Storage/'))).toBe(true)

  let ctx = await launch({ dataDir, size: SIZE })
  const version = await ctx.app.evaluate(({ app }) => app.getVersion())
  const { name, dir, manifest } = await upgradedIntact(ctx, before, pictures, version)
  expect(manifest.items.map((item) => [item.id, item.state])).toEqual([
    ['notes', 'copied'],
    ['localStorage', 'copied'],
    ['indexedDB', 'copied'],
    ['provider', 'copied'],
    ['videoLinks', 'copied'],
    ['replayFolder', 'absent']
  ])
  // The replay videos: named, never copied.
  expect(manifest.recordings.files.map((file) => file.name)).toEqual([...SEGMENTS].sort())
  expect(existsSync(join(dir, 'Q Replays'))).toBe(false)
  expect(readdirSync(join(dataDir, 'Q Replays')).sort()).toEqual(['.q-replay-storage-v1', ...SEGMENTS].sort())

  // Q's stores: its memory, check-ins and settings in Local Storage, its Decisions in IndexedDB.
  let { page, app } = ctx
  const local = await localValues(page, Object.keys(LOCAL_081))
  for (const key of Object.keys(LOCAL_081).filter((key) => key !== 'tn.q.coach.1')) expect(local[key], key).toBe(LOCAL_081[key])
  expect((JSON.parse(local['tn.q.coach.1']!) as { facts: unknown[] }).facts).toEqual([RULE])
  expect(await storedMoments(page)).toEqual([MOMENT])

  // The OpenAI engine 0.8.1 saved, with its key: kept, unused, and Settings says so in one line.
  expect(readFileSync(join(dataDir, 'q-provider.json'), 'utf8')).toBe(PROVIDER_081)
  expect(await page.evaluate(() => (window as unknown as { qAi: { status: () => Promise<unknown> } }).qAi.status())).toMatchObject({ provider: 'off', hasKey: false, canTranscribe: false, cloud: false })
  await openGearItem(page, /^Settings/)
  await expect(page.getByTestId('settings-cloud-kept')).toHaveText('The OpenAI setting and key saved by an earlier version are kept on this computer and not used: Q runs without them.')
  await closeSheet(page)

  // Q answers from the memory 0.8.1 kept.
  await page.getByTestId('tab-q').click()
  const input = page.locator('#q-input')
  await expect(input).toBeVisible()
  await input.fill('What are my rules?')
  await input.press('Enter')
  await expect(page.locator('.q-bubble').last()).toContainText('I wait for a retest')

  // Settings → Backup and import lists the copy, with what it holds and what it left in place.
  await page.getByTestId('tab-notes').click()
  await openGearItem(page, /Backup and import/)
  const row = page.getByTestId('upgrade-copy')
  await expect(row).toHaveCount(1)
  await expect(row).toHaveAttribute('data-name', name)
  await expect(row).toContainText(`before ${version} → ${version}`)
  await expect(row).toContainText('Left where they are: 1 screenshot file')
  await expect(row).toContainText('2 replay videos')
  await closeSheet(page)

  // After the update, something new in every store: a note written, Q's memory changed, a second
  // Decision (by Chromium, in IndexedDB), the AI engine switched off in Q's settings (a save drops
  // 0.8.1's key while the developer setting is off), and a second video linked. Then he restores the copy.
  await app.evaluate((_electron, content) => {
    const { library } = (globalThis as unknown as { __tnTest: SeedHandle }).__tnTest
    library.createNote({ id: 'note-after-update-01', title: 'Written after the update', content, tags: [], placement: { kind: 'row', index: 0 } })
  }, doc('After the update.'))
  await page.evaluate(() => localStorage.setItem('tn.after.update', 'yes'))
  await putMoment(page, AFTER)
  expect(byId(await storedMoments(page))).toEqual(byId([MOMENT, AFTER]))
  await page.evaluate(() => (window as unknown as { qAi: { configure: (settings: unknown) => Promise<unknown> } }).qAi.configure({ provider: 'off', model: '' }))
  const providerAfter = readFileSync(join(dataDir, 'q-provider.json'), 'utf8')
  expect(JSON.parse(providerAfter)).toEqual({ ...(JSON.parse(PROVIDER_081) as object), provider: 'off', model: '', encrypted: '' })
  const links = new DatabaseSync(join(dataDir, 'trade-videos.sqlite'))
  links.prepare('INSERT INTO links VALUES (?, ?, ?, ?, ?, ?)').run(randomUUID(), 'entry-made-up', 1, 'C:\\Videos\\made-up-after-update.mp4', 654321, 'b'.repeat(64))
  links.close()
  const linksAfter = videoLinks(dataDir)
  expect(linksAfter).toHaveLength(2)
  await openGearItem(page, /Backup and import/)
  await page.getByTestId('upgrade-copy').getByRole('button', { name: 'Restore…' }).click()
  // The box he ticks says what goes back, and what the copy had none of: a replay folder chosen since would go aside too.
  await expect(page.getByTestId('restore-copy-warning')).toContainText('Restoring puts back your notes, trade journal and settings;')
  await expect(page.getByTestId('restore-copy-warning')).toContainText('so any you have now are set aside too: where your replays are kept.')
  await expect(page.getByTestId('restore-copy')).toBeDisabled()
  await page.getByTestId('confirm-restore-copy').check()
  const closed = app.waitForEvent('close')
  await page.getByTestId('restore-copy').click()
  // The app quits to do it (outside the tests it starts again by itself).
  await closed

  ctx = await launch({ dataDir, size: SIZE })
  ;({ page, app } = ctx)
  const restored = await startReport(app)
  expect(restored.atStart).toEqual({ state: 'none' })
  expect(restored.restore).toMatchObject({ ok: true, name, kept: [] })
  const safety = (restored.restore as { safety: string }).safety
  // (Byte for byte is checked in tests/unit/upgrade.test.ts: here Chromium has its stores open again.)
  await expect(page.locator('.toast').filter({ hasText: 'Restored the copy' })).toBeVisible()
  await expect.poll(() => boardLabels(page)).toEqual(expect.arrayContaining(['Made-up Monday plan', 'Made-up lecture notes']))
  expect(await boardLabels(page)).not.toContain('Written after the update')
  expect(await localValues(page, ['tn.after.update'])).toEqual({ 'tn.after.update': null })
  const memory = JSON.parse((await localValues(page, ['tn.q.coach.1']))['tn.q.coach.1']!) as { facts: unknown[]; lines: Array<{ text: string }> }
  expect(memory.facts).toEqual([RULE])
  expect(memory.lines.map((line) => line.text)).not.toContain('What are my rules?')
  // The IndexedDB folder Chromium reads now is the copy's: the Decision written after the update is not in it.
  expect(await storedMoments(page)).toEqual([MOMENT])
  // The AI setting and the video links are the copy's too. The key he let go of after the update
  // went out of the copies as well, so a restore never brings it back.
  expect(JSON.parse(readFileSync(join(dataDir, 'q-provider.json'), 'utf8'))).toEqual({ ...(JSON.parse(PROVIDER_081) as object), encrypted: '' })
  expect(videoLinks(dataDir)).toEqual([{ owner: 'entry-made-up', file: 'C:\\Videos\\made-up-trade.mp4' }])
  // What was there just before is kept as a copy of its own, the note written after the update in it.
  expect(copiesIn(dataDir, 'before-restore-')).toEqual([safety])
  expect(rowsOf(join(backupsOf(dataDir), safety, 'library', 'notes.db'), `SELECT title FROM notes WHERE id = 'note-after-update-01'`)).toEqual([{ title: 'Written after the update' }])
  await openGearItem(page, /Backup and import/)
  await expect(page.getByTestId('upgrade-restore-result')).toContainText(`Restored the copy “before ${version} → ${version}”`)
  await expect(page.getByTestId('upgrade-copy')).toHaveCount(2)
  const undo = page.getByTestId('upgrade-copy').first()
  await expect(undo).toContainText('Before a restore')
  await expect(undo).toHaveAttribute('data-name', safety)

  // He undoes it the same way: restoring the copy made just before brings back everything written after the update.
  await undo.getByRole('button', { name: 'Restore…' }).click()
  await page.getByTestId('confirm-restore-copy').check()
  const closedAgain = app.waitForEvent('close')
  await page.getByTestId('restore-copy').click()
  await closedAgain

  ctx = await launch({ dataDir, size: SIZE })
  ;({ page, app } = ctx)
  const undone = await startReport(app)
  expect(undone.atStart).toEqual({ state: 'none' })
  expect(undone.restore).toMatchObject({ ok: true, name: safety })
  await expect.poll(() => boardLabels(page)).toContain('Written after the update')
  expect(await localValues(page, ['tn.after.update'])).toEqual({ 'tn.after.update': 'yes' })
  // Chromium reads the IndexedDB folder put back: the second Decision is there again.
  expect(byId(await storedMoments(page))).toEqual(byId([MOMENT, AFTER]))
  expect(readFileSync(join(dataDir, 'q-provider.json'), 'utf8')).toBe(providerAfter)
  expect(videoLinks(dataDir)).toEqual(linksAfter)
  await ctx.quit()
})

test('a profile 0.6.x left: the copy holds the notes database and Local Storage, and every note, trade and draft shows', async () => {
  test.setTimeout(180_000)
  const dataDir = freshDataDir()
  dirs.add(dataDir)
  await writeOldProfile(dataDir, '0.6.1')
  const before = filesOf(dataDir, STORES)
  const pictures = filesOf(dataDir, ['library/attachments'])
  expect(Object.keys(before).some((path) => path.startsWith('IndexedDB/'))).toBe(false)

  const ctx = await launch({ dataDir, size: SIZE })
  const version = await ctx.app.evaluate(({ app }) => app.getVersion())
  const { manifest } = await upgradedIntact(ctx, before, pictures, version)
  expect(manifest.items.map((item) => [item.id, item.state])).toEqual([
    ['notes', 'copied'],
    ['localStorage', 'copied'],
    ['indexedDB', 'absent'],
    ['provider', 'absent'],
    ['videoLinks', 'absent'],
    ['replayFolder', 'absent']
  ])
  expect(manifest.recordings.count).toBe(0)
  // The day write-up draft, the News choices and the chart's refusals.
  expect(await localValues(ctx.page, Object.keys(LOCAL_06))).toEqual(LOCAL_06)
  // No OpenAI setting, so no line about one.
  await openGearItem(ctx.page, /^Settings/)
  await expect(ctx.page.getByTestId('settings-privacy')).toContainText(`Version ${version}`)
  await expect(ctx.page.getByTestId('settings-cloud-kept')).toHaveCount(0)
  await closeSheet(ctx.page)
  await ctx.quit()

  // The next start of the same version makes no other copy, and says nothing more of typed trades: that was said once.
  const again = await launch({ dataDir, size: SIZE })
  expect((await startReport(again.app)).atStart).toEqual({ state: 'none' })
  expect(copiesIn(dataDir, 'upgrade-')).toHaveLength(1)
  expect(await upgradeStatus(again.page)).toMatchObject({ typedSaid: 0 })
  await again.quit()
  const [first] = copiesIn(dataDir, 'upgrade-')

  // He goes back to 0.6.1 for a day: its start and its clean quit each write the session row
  // through its own getSession, which knows openNoteId and cleanExit only, so this version's name
  // in it goes; it writes no version down. Done here from outside the app, as 0.6.1's code does it.
  const notesDb = join(dataDir, 'library', 'notes.db')
  sessionAsOlderVersionWritesIt(dataDir, false)
  const session = sessionAsOlderVersionWritesIt(dataDir, true)
  // A day of it, not the same tick of a coarse file clock as this version's quit.
  const later = new Date(statSync(notesDb).mtimeMs + 60_000)
  utimesSync(notesDb, later, later)

  // Then 0.9.0 again: it sees another version opened the notes after it, and copies first.
  const back = await launch({ dataDir, size: SIZE })
  const report = await startReport(back.app)
  expect(report.atStart).toMatchObject({ state: 'made', from: null, to: version, occasion: 'returned', skipped: [] })
  const name = (report.atStart as { name: string }).name
  expect(copiesIn(dataDir, 'upgrade-')).toEqual([first!, name].sort())
  await expect(
    back.page.locator('.toast').filter({ hasText: `Another version of Trading Notes used your notes since ${version} last ran, so before starting, Trading Notes made a fresh safety copy` })
  ).toBeVisible()
  expect(rowsOf(join(backupsOf(dataDir), name, 'library', 'notes.db'), `SELECT value_json FROM settings WHERE key = 'session'`)).toEqual([{ value_json: session }])
  await back.quit()
})

test('a profile 0.9.0 left is copied at the first start of this version, and again at the first start of another build of it', async () => {
  const dataDir = freshDataDir()
  dirs.add(dataDir)
  const first = await launch({ dataDir, size: SIZE })
  const version = await first.app.evaluate(({ app }) => app.getVersion())
  await clickEmptySpace(first.page)
  await first.page.keyboard.type('swept the overnight low, long the reclaim')
  await first.quit()
  const record = join(dataDir, 'last-run-version.json')
  const lastRun = (): Record<string, unknown> => JSON.parse(readFileSync(record, 'utf8')) as Record<string, unknown>
  const { build } = lastRun()
  expect(build).toMatch(/./)

  // As 0.9.0 wrote it: its number, and no build.
  writeFileSync(record, JSON.stringify({ ...lastRun(), version: '0.9.0', build: undefined }))
  const updated = await launch({ dataDir, size: SIZE })
  expect((await startReport(updated.app)).atStart).toMatchObject({ state: 'made', from: '0.9.0', to: version, occasion: 'first' })
  await expect(updated.page.locator('.toast').filter({ hasText: `Before starting ${version}, Trading Notes made a safety copy` })).toBeVisible()
  await expect(updated.page.locator('.note').filter({ hasText: 'long the reclaim' })).toHaveCount(1)
  await updated.quit()
  expect(lastRun()).toMatchObject({ version, build })

  // The same number, built again with something changed.
  writeFileSync(record, JSON.stringify({ ...lastRun(), build: '1-0000000' }))
  const rebuilt = await launch({ dataDir, size: SIZE })
  expect((await startReport(rebuilt.app)).atStart).toMatchObject({ state: 'made', from: version, to: version, occasion: 'first' })
  await openGearItem(rebuilt.page, /^Backup and import/)
  await expect(rebuilt.page.getByText(`an earlier ${version} → ${version}`)).toBeVisible()
  await rebuilt.quit()

  const again = await launch({ dataDir, size: SIZE })
  expect((await startReport(again.app)).atStart).toEqual({ state: 'none' })
  expect(copiesIn(dataDir, 'upgrade-')).toHaveLength(2)
  await again.quit()
})
