/**
 * The copy made by itself every trading day, and the window he gets when his notes file is missing,
 * empty or damaged. Everything here is made up.
 */
import { spawn } from 'node:child_process'
import { closeSync, existsSync, openSync, readdirSync, readFileSync, rmSync, truncateSync, writeSync } from 'node:fs'
import { join } from 'node:path'
import type { ElectronApplication, Page } from '@playwright/test'
import { dayOfWriting } from '@shared/sessionLog'
import { expect, test } from './fixtures'
import { boardLabels, noteByText, writeNote } from './helpers'
import { APP, launch, removeDataDir, ROOT, freshDataDir, type Launched } from './launch'
import { setNow } from './photo-kit'
import { openCalendar, storedLog } from './trades-helpers'

const dirs: string[] = []
const fresh = (): string => {
  const dir = freshDataDir()
  dirs.push(dir)
  return dir
}
let ctx: Launched | null = null
test.afterEach(async () => {
  await ctx?.quit().catch(() => undefined)
  ctx = null
  for (const dir of dirs.splice(0)) removeDataDir(dir)
})

const notesFile = (dir: string): string => join(dir, 'library', 'notes.db')
const copies = (dir: string, kind = 'daily-'): string[] => (existsSync(join(dir, 'library', 'backups')) ? readdirSync(join(dir, 'library', 'backups')).filter((name) => name.startsWith(kind)) : [])
const start = async (dataDir: string, env: Record<string, string> = {}): Promise<Launched> => (ctx = await launch({ dataDir, env, size: { width: 960, height: 900 } }))
const stop = async (): Promise<void> => {
  await ctx!.quit()
  ctx = null
}

async function openBackup(page: Page): Promise<void> {
  await page.getByTestId('gear').click()
  await page.getByRole('menuitem', { name: /backup/i }).click()
  await expect(page.getByTestId('backup')).toBeVisible()
}

const copyTomorrow = (app: ElectronApplication): Promise<void> =>
  app.evaluate(async () => {
    const test = (globalThis as unknown as { __tnTest: { testHooks: { clockOffsetMs: number }; copyToday: () => Promise<void> } }).__tnTest
    test.testHooks.clockOffsetMs = 86_400_000
    await test.copyToday()
  })

test('the day’s first start makes the copy without a word; Backup shows one line, and Restore puts it back', async () => {
  const dir = fresh()
  let { page } = await start(dir)
  await writeNote(page, ['Written on the first day'])
  await page.evaluate(() => localStorage.setItem('tn.q.study.v2', '{"made-up":"a lesson note"}'))
  await stop()
  expect(copies(dir)).toEqual([])

  ;({ page } = await start(dir))
  expect(copies(dir)).toHaveLength(1)
  await expect(page.locator('.toast')).toHaveCount(0)
  await writeNote(page, ['Written after the copy'])
  await page.evaluate(() => localStorage.setItem('tn.q.study.v2', '{"made-up":"changed later"}'))
  await openBackup(page)
  await expect(page.getByTestId('last-copy')).toHaveText(/^Last copy: (today|yesterday) \d{1,2}:\d\d [AP]M$/)
  await expect(page.getByTestId('upgrade-copy')).toHaveCount(0)
  await page.getByTestId('daily-copies').getByRole('button', { name: 'Restore…' }).click()
  await expect(page.getByTestId('restore-copy')).toBeDisabled()
  await page.getByTestId('confirm-restore-copy').check()
  const closed = ctx!.app.waitForEvent('close', { timeout: 30_000 })
  await page.getByTestId('restore-copy').click()
  await closed
  ctx = null

  ;({ page } = await start(dir))
  expect(await boardLabels(page)).toEqual(['Written on the first day'])
  expect(await page.evaluate(() => localStorage.getItem('tn.q.study.v2'))).toBe('{"made-up":"a lesson note"}')
})

test('left open into the next trading day, the running app makes that day’s copy while he writes', async () => {
  const dir = fresh()
  const { page, app } = await start(dir)
  await writeNote(page, ['Written while it stays open'])
  const state = (): Promise<unknown> => page.evaluate(async () => (await window.tnUpgrade.status()).daily)
  await copyTomorrow(app)
  expect(await state()).toEqual({ state: 'made' })
  expect(copies(dir)).toHaveLength(1)
  await copyTomorrow(app)
  expect(await state()).toEqual({ state: 'none' })
  expect(copies(dir)).toHaveLength(1)
  await writeNote(page, ['And after it'])
  await expect.poll(() => boardLabels(page)).toEqual(expect.arrayContaining(['And after it', 'Written while it stays open']))
})

/** The app on a folder it must not open: what it says, and how it ends. */
const refused = (dir: string): Promise<{ code: number | null; said: string }> =>
  new Promise((resolve) => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const child = spawn(require('electron') as unknown as string, [APP, '--no-sandbox'], { cwd: ROOT, env: { ...process.env, TRADING_NOTES_TEST: '1', TRADING_NOTES_DATA_DIR: dir } })
    let said = ''
    child.stderr.on('data', (chunk: Buffer) => (said += chunk.toString()))
    child.on('exit', (code) => resolve({ code, said }))
  })

for (const [name, says, harm] of [
  ['empty', 'Your notes file is empty.', (file: string) => truncateSync(file, 0)],
  ['gone', 'Your notes file is missing.', (file: string) => rmSync(file)],
  ['cut short', 'Your notes file is damaged.', (file: string) => truncateSync(file, 9000)],
  [
    'damaged in one place',
    'Your notes file is damaged.',
    (file: string) => {
      const at = readFileSync(file).indexOf('Written after the copy')
      const handle = openSync(file, 'r+')
      writeSync(handle, Buffer.alloc(4096, 0xa5), 0, 4096, Math.floor(at / 4096) * 4096)
      closeSync(handle)
    }
  ]
] as const) {
  test(`a notes file that is ${name}: he is told, nothing is opened, and one click goes on with the newest copy`, async () => {
    const dir = fresh()
    let { page } = await start(dir)
    await writeNote(page, ['Written on the first day'])
    await stop()
    ;({ page } = await start(dir))
    await writeNote(page, ['Written after the copy'])
    await stop()
    harm(notesFile(dir))
    const before = existsSync(notesFile(dir)) ? readFileSync(notesFile(dir)) : null

    const { code, said } = await refused(dir)
    expect(code).toBe(3)
    expect(said).toContain(says)
    expect(said).toMatch(/Newest good copy: (today|yesterday) \d{1,2}:\d\d [AP]M\. With it you have 1 note, 0 trades\./)
    expect(said).toContain('[Use this copy] [Open folder] [Quit]')
    // He quit: everything is as it was.
    expect(existsSync(notesFile(dir)) ? readFileSync(notesFile(dir)) : null).toEqual(before)

    ;({ page } = await start(dir, { TRADING_NOTES_TEST_RECOVER: 'use' }))
    expect(await boardLabels(page)).toEqual(['Written on the first day'])
    expect(copies(dir, 'damaged-')).toHaveLength(before && before.length > 0 ? 1 : 0)
    await writeNote(page, ['And on he goes'])
    await stop()
    ;({ page } = await start(dir))
    expect(await boardLabels(page)).toHaveLength(2)
  })
}

/** This morning in Chicago, on a computer that keeps Chicago time: at some hours another zone is in the next trading day already. */
const MORNING = Date.parse(`${dayOfWriting(Date.now())}T16:00:00Z`)
const startInTheMorning = async (dir: string): Promise<Launched> => {
  const started = await start(dir, { TZ: 'America/Chicago' })
  await setNow(started.app, MORNING)
  return started
}
const askQ = async (page: Page, words: string): Promise<void> => {
  await page.getByTestId('tab-q').click()
  await page.locator('#q-input').fill(words)
  await page.locator('#q-input').press('Enter')
}
const lastFromQ = (page: Page) => page.locator('.q-bubble').last()
/** What he told Q he did, on that day's page in Trades: his words, and the setup he passed on as the entry it is. */
async function expectTold(page: Page, [said, passed]: readonly [string, string]): Promise<void> {
  await openCalendar(page)
  await page.locator(`[data-testid="calendar-day"][data-day="${dayOfWriting(MORNING)}"]`).click()
  const day = page.getByTestId('day-page')
  await expect(day.getByTestId('said-to-q')).toHaveCount(1)
  await expect(day.getByTestId('said-to-q')).toContainText(said)
  await expect(day.getByTestId('day-card')).toHaveCount(1)
  await expect(day.getByTestId('day-card-mark')).toHaveText('missed')
  expect((await storedLog(ctx!.app)).map(({ data }) => data.rawText)).toEqual([passed])
}

test('what he told Q is there after the browser storage was lost, and in a backup put into another PC; one in Trash comes back at a click', async () => {
  const dir = fresh()
  let { page } = await startInTheMorning(dir)
  await askQ(page, 'Remember that I wait for a retest.')
  await expect(lastFromQ(page)).toContainText('Saved on this device')
  const told = ['I’m in, made-up MES long.', 'I’m passing on the next one.'] as const
  for (const [index, words] of told.entries()) {
    await askQ(page, words)
    // Its own answer, not the one before it: his words and Q's, for each.
    await expect(page.locator('.q-bubble')).toHaveCount(2 * index + 4)
    await expect(lastFromQ(page)).toContainText('Saved')
  }
  await page.getByTestId('tab-notes').click()
  await writeNote(page, ['Written on this PC'])
  await stop()
  for (const lost of ['Local Storage', 'IndexedDB']) rmSync(join(dir, lost), { recursive: true })

  ;({ page } = await startInTheMorning(dir))
  await askQ(page, 'What are my rules?')
  await expect(lastFromQ(page)).toContainText('I wait for a retest')
  await expectTold(page, told)
  await page.getByTestId('tab-notes').click()
  const file = join(fresh(), 'his.tnbackup')
  await ctx!.app.evaluate(({ dialog }, filePath) => {
    dialog.showSaveDialog = (async () => ({ canceled: false, filePath })) as unknown as typeof dialog.showSaveDialog
  }, file)
  await openBackup(page)
  await page.getByTestId('export-backup').click()
  await expect(page.getByTestId('backup')).toContainText('Saved 1 note')
  await stop()

  ;({ page } = await startInTheMorning(fresh()))
  const add = async (): Promise<void> => {
    await ctx!.app.evaluate(({ dialog }, filePath) => {
      dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [filePath] })) as unknown as typeof dialog.showOpenDialog
    }, file)
    await openBackup(page)
    await page.getByTestId('choose-backup').click()
    await page.getByTestId('run-import').click()
    await expect(page.getByTestId('import-result')).toBeVisible()
  }
  await add()
  await expect(page.getByTestId('import-result')).toContainText('Added 1 note, with 0 new images.')
  await page.keyboard.press('Escape')
  const note = noteByText(page, 'Written on this PC')
  await note.hover({ position: { x: 60, y: 14 } })
  await note.getByRole('button', { name: 'Note actions' }).click()
  await page.getByRole('menuitem', { name: 'Move to Trash' }).click()
  await expect(note).toHaveCount(0)
  await add()
  const line = page.getByTestId('import-in-trash')
  await expect(line).toHaveText('One of these is in your Trash. Bring it back')
  await line.getByRole('button', { name: 'Bring it back' }).click()
  await expect(line).toHaveText('Brought back 1 from your Trash.')
  await page.keyboard.press('Escape')
  await expect.poll(() => boardLabels(page)).toEqual(['Written on this PC'])
  await askQ(page, 'What are my rules?')
  await expect(lastFromQ(page)).toContainText('I wait for a retest')
  await expectTold(page, told)
})

test('what he tells Q and closes the app at once: it is kept', async () => {
  const dir = fresh()
  let { page } = await startInTheMorning(dir)
  await askQ(page, 'Remember that I wait for a retest.')
  await expect(lastFromQ(page)).toContainText('Saved on this device')
  const told = ['I’m in, made-up MES long.', 'I’m passing on the next one.'] as const
  for (const words of told) await askQ(page, words)
  await stop()
  ;({ page } = await startInTheMorning(dir))
  await expectTold(page, told)
})
