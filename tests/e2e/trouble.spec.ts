/**
 * When something goes wrong inside the app itself: a start that cannot go on, an error nobody
 * expected, a hotkey whose setting cannot be stored, a page that keeps dying or stops answering.
 * The notes go on, he gets one plain line or question at most, and what happened is written down.
 */
import { spawn } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import type { ElectronApplication } from '@playwright/test'
import { expect, test } from './fixtures'
import { boardLabels, writeNote } from './helpers'
import { expectWindowError, freshDataDir, launch, removeDataDir, ROOT, type Launched } from './launch'

interface Handle {
  library: { getSession: () => { cleanExit: boolean }; getPreferences: () => { windowOpacity: number; alwaysOnTop: boolean }; db: { setSetting: (key: string, value: unknown) => void } }
  shortcuts: { trigger: (id: string) => boolean }
  tray: { testChoose: (...path: string[]) => boolean }
}
interface Question { message: string; detail: string; buttons: string[]; gone: boolean }
declare const globalThis: { __tnTest: Handle; __asked: Question[]; __answer: (choice: number) => void } & typeof global

const dirs: string[] = []
const fresh = (): string => {
  const dir = freshDataDir()
  dirs.push(dir)
  return dir
}
let ctx: Launched | null = null
const start = async (dataDir = fresh()): Promise<Launched> => (ctx = await launch({ dataDir, size: { width: 960, height: 900 } }))
const stop = async (): Promise<void> => {
  await ctx!.quit()
  ctx = null
}
test.afterEach(async () => {
  if (ctx) await stop()
  for (const dir of dirs.splice(0)) removeDataDir(dir)
})

const notesFile = (dir: string): string => join(dir, 'library', 'notes.db')
const logFile = (dir: string): string => join(dir, 'library', 'errors.log')
const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

/** The app on a folder it cannot start with: how it ends and what it says. It must end. */
const refused = (dir: string): Promise<{ code: number | null; said: string }> =>
  new Promise((resolve) => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const child = spawn(require('electron') as unknown as string, [ROOT, '--no-sandbox'], { cwd: ROOT, env: { ...process.env, TRADING_NOTES_TEST: '1', TRADING_NOTES_DATA_DIR: dir } })
    let said = ''
    const limit = setTimeout(() => child.kill('SIGKILL'), 20_000)
    child.stderr.on('data', (chunk: Buffer) => (said += chunk.toString()))
    child.on('exit', (code) => {
      clearTimeout(limit)
      resolve({ code, said })
    })
  })

test('another program holds the notes file at the start: the notes open all the same', async () => {
  const dir = fresh()
  let { page, app } = await start(dir)
  await writeNote(page, ['Written before'])
  await stop()
  const other = new DatabaseSync(notesFile(dir))
  other.exec('BEGIN IMMEDIATE')
  try {
    ;({ page, app } = await start(dir))
    expect(await boardLabels(page)).toEqual(['Written before'])
  } finally {
    other.exec('ROLLBACK')
    other.close()
  }
  // That this run is on is written down as soon as the file is free: a crash from here on is noticed.
  await expect.poll(() => app.evaluate(() => globalThis.__tnTest.library.getSession().cleanExit), { timeout: 15_000 }).toBe(false)
  await writeNote(page, ['And after'])
})

test('a start that fails says so and ends, and holds nothing off for the next one', async () => {
  const dir = fresh()
  const { page } = await start(dir)
  await writeNote(page, ['Written before'])
  await stop()
  const db = new DatabaseSync(notesFile(dir))
  db.exec('ALTER TABLE settings RENAME TO gone')
  const { code, said } = await refused(dir)
  expect(code).toBe(3)
  expect(said).toContain('Trading Notes could not start.')
  expect(readFileSync(logFile(dir), 'utf8')).toMatch(/start: Error \[ERR_SQLITE_ERROR 1\]: no such table: settings/)
  db.exec('ALTER TABLE gone RENAME TO settings')
  db.close()
  expect(await boardLabels((await start(dir)).page)).toEqual(['Written before'])
})

test('an error nobody expected: one quiet line, the notes go on, and it is written down without his words', async () => {
  expectWindowError(/made up/)
  const { app, page, dataDir } = await start()
  expect(existsSync(logFile(dataDir))).toBe(false)
  for (let i = 0; i < 3; i++) {
    await app.evaluate(() => void setTimeout(() => { throw new Error('made up while storing "waited for the sweep"') }, 0))
    await pause(100)
  }
  await expect(page.locator('.toast')).toHaveText(['Something went wrong. Trading Notes keeps running.'])
  await writeNote(page, ['The notes go on'])
  const log = readFileSync(logFile(dataDir), 'utf8')
  expect(log).toContain('Error: made up while storing …')
  expect(log.match(/made up/g)).toHaveLength(1)
  expect(log).not.toMatch(/sweep/)
  // And where he can find it, in Settings.
  await page.keyboard.press('Control+,')
  await expect(page.getByTestId('error-log')).toBeVisible()
})

test('nothing went wrong: Settings has no word about it', async () => {
  const { page } = await start()
  await page.keyboard.press('Control+,')
  await expect(page.getByTestId('settings')).toBeVisible()
  await expect(page.getByTestId('error-log')).toHaveCount(0)
})

test('a hotkey or a tray choice whose setting cannot be stored says why, and works again once it can', async () => {
  expectWindowError(/database or disk is full/)
  const { app, page } = await start()
  const chosen = (): Promise<{ windowOpacity: number; alwaysOnTop: boolean }> => app.evaluate(() => globalThis.__tnTest.library.getPreferences())
  const before = await chosen()
  await app.evaluate(() => {
    const { db } = globalThis.__tnTest.library
    db.setSetting = () => { throw Object.assign(new Error('database or disk is full'), { code: 'ERR_SQLITE_ERROR', errcode: 13 }) }
    globalThis.__tnTest.shortcuts.trigger('seeThrough')
  })
  await expect(page.locator('.toast').first()).toHaveText('That did not work. The disk is full.')
  await app.evaluate(() => void globalThis.__tnTest.tray.testChoose('Always on top'))
  await expect(page.locator('.toast')).toHaveCount(2)
  expect(await chosen()).toEqual(before)
  await app.evaluate(() => {
    delete (globalThis.__tnTest.library.db as Partial<Handle['library']['db']>).setSetting
    globalThis.__tnTest.shortcuts.trigger('seeThrough')
  })
  expect((await chosen()).windowOpacity).not.toBe(before.windowOpacity)
})

/** Stands in for the message box: what was asked, and the answer to give. */
const watchQuestions = (app: ElectronApplication): Promise<void> =>
  app.evaluate(({ dialog }) => {
    globalThis.__asked = []
    dialog.showMessageBox = ((...args: unknown[]) => {
      const options = args.at(-1) as { message: string; detail?: string; buttons: string[]; signal?: AbortSignal }
      const question: Question = { message: options.message, detail: options.detail ?? '', buttons: options.buttons, gone: false }
      globalThis.__asked.push(question)
      return new Promise((resolve) => {
        globalThis.__answer = (response) => ((question.gone = true), resolve({ response, checkboxChecked: false }))
        options.signal?.addEventListener('abort', () => ((question.gone = true), resolve({ response: -1, checkboxChecked: false })))
      })
    }) as unknown as typeof dialog.showMessageBox
  })
const asked = (app: ElectronApplication): Promise<Question[]> => app.evaluate(() => globalThis.__asked)
const endPage = (app: ElectronApplication): Promise<void> => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.webContents.forcefullyCrashRenderer())
/** Asked of the window itself: a page that died is gone for Playwright, whatever the app does next. */
const text = (app: ElectronApplication): Promise<string | null> =>
  app.evaluate(({ BrowserWindow }) => {
    const contents = BrowserWindow.getAllWindows()[0]!.webContents
    if (contents.isCrashed() || contents.isLoading()) return null
    return contents.executeJavaScript('document.querySelector(".app[data-ready=true]") ? document.body.innerText : null').catch(() => null)
  })

test('a page that keeps dying is loaded again three times, then he is asked to restart', async () => {
  expectWindowError(/page crashed/)
  const { app, page, dataDir } = await start()
  await writeNote(page, ['Written before'])
  await watchQuestions(app)
  for (let i = 0; i < 3; i++) {
    await endPage(app)
    await expect.poll(() => text(app), { timeout: 15_000 }).toContain('Written before')
    expect(await asked(app)).toEqual([])
  }
  await endPage(app)
  await expect.poll(() => asked(app)).toEqual([{ message: 'The notes window keeps failing.', detail: '', buttons: ['Restart Trading Notes', 'Not now'], gone: false }])
  expect(readFileSync(logFile(dataDir), 'utf8').match(/the page ended: (crashed|killed)/g)).toHaveLength(4)
  const closed = app.waitForEvent('close', { timeout: 30_000 })
  await app.evaluate(() => globalThis.__answer(0))
  await closed
  ctx = null
  expect(await boardLabels((await start(dataDir)).page)).toEqual(['Written before'])
})

test('a page that does not answer for ten seconds: he is asked, and nothing is loaded again by itself', async () => {
  expectWindowError(/page crashed/)
  const { app, page } = await start()
  await writeNote(page, ['Written before'])
  await watchQuestions(app)
  const says = (event: 'unresponsive' | 'responsive'): Promise<void> =>
    app.evaluate(({ BrowserWindow }, name) => void (BrowserWindow.getAllWindows()[0]! as unknown as NodeJS.EventEmitter).emit(name), event)
  const loads = await app.evaluate(({ BrowserWindow }) => {
    const seen = { loads: 0 }
    BrowserWindow.getAllWindows()[0]!.webContents.on('did-start-loading', () => void seen.loads++)
    ;(globalThis as unknown as { __loads: typeof seen }).__loads = seen
    return seen.loads
  })
  // Busy for a moment (a long paste, a big import): not a word.
  await says('unresponsive')
  await pause(6000)
  await says('responsive')
  await pause(5000)
  expect(await asked(app)).toEqual([])
  // Busy for longer: asked once. It answers after all, and the question goes away by itself.
  await says('unresponsive')
  await expect.poll(() => asked(app), { timeout: 12_000 }).toEqual([{ message: 'The notes window does not answer.', detail: 'Opened again, what was typed in the last seconds may be missing.', buttons: ['Wait', 'Open it again'], gone: false }])
  await says('responsive')
  await expect.poll(async () => (await asked(app))[0]!.gone).toBe(true)
  expect(await app.evaluate(() => (globalThis as unknown as { __loads: { loads: number } }).__loads.loads)).toBe(loads)
  // Asked again, and this time he does not want to wait.
  await says('unresponsive')
  await expect.poll(async () => (await asked(app)).length, { timeout: 12_000 }).toBe(2)
  await app.evaluate(() => globalThis.__answer(1))
  await expect.poll(() => app.evaluate(() => (globalThis as unknown as { __loads: { loads: number } }).__loads.loads)).toBeGreaterThan(loads)
  await expect.poll(() => text(app), { timeout: 15_000 }).toContain('Written before')
})
