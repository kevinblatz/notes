/**
 * When something goes wrong inside the app itself: a start that cannot go on, an error nobody
 * expected, a hotkey whose setting cannot be stored, a page that keeps dying or stops answering.
 * The notes go on, he gets one plain line or question at most, and what happened is written down.
 */
import { spawn } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import type { ElectronApplication, Page } from '@playwright/test'
import { expect, test } from './fixtures'
import { boardLabels, clickEmptySpace, editorBody, storedNotes, writeNote } from './helpers'
import { APP, expectWindowError, freshDataDir, launch, removeDataDir, ROOT, type Launched } from './launch'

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
    const child = spawn(require('electron') as unknown as string, [APP, '--no-sandbox'], { cwd: ROOT, env: { ...process.env, TRADING_NOTES_TEST: '1', TRADING_NOTES_DATA_DIR: dir } })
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

test('a page that cannot be loaded is tried again as one that died is; an empty window is never left without a word', async () => {
  expectWindowError(/Failed to load resource|ERR_FAILED/)
  const { app, page } = await start()
  await writeNote(page, ['Written before'])
  await watchQuestions(app)
  /** The next `times` loads of the page find no file (a virus scanner holds it just after an update, say). */
  const loadsFail = (times: number): Promise<void> =>
    app.evaluate(({ BrowserWindow, net, protocol }, count) => {
      let left = count
      protocol.unhandle('file')
      protocol.handle('file', (request) => (request.url.endsWith('index.html') && left-- > 0 ? Response.error() : net.fetch(request, { bypassCustomProtocolHandlers: true })))
      BrowserWindow.getAllWindows()[0]!.webContents.reload()
    }, times)
  await loadsFail(3)
  await expect.poll(() => text(app), { timeout: 15_000 }).toContain('Written before')
  expect(await asked(app)).toEqual([])
  // A fourth time within the minute he is asked; left alone, it is tried once more when he shows the notes.
  await loadsFail(1)
  await expect.poll(() => asked(app), { timeout: 15_000 }).toEqual([{ message: 'The notes window keeps failing.', detail: '', buttons: ['Restart Trading Notes', 'Not now'], gone: false }])
  await app.evaluate(() => globalThis.__answer(1))
  await app.evaluate(({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows()[0]!
    win.hide()
    win.show()
  })
  await expect.poll(() => text(app), { timeout: 15_000 }).toContain('Written before')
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

/** A bug that shows only on one odd text: whatever reads exactly this fails while it is drawn. */
const ODD = 'Zqx heading'
const oddFails = (page: Page): Promise<void> =>
  page.evaluate((odd) => {
    const real = String.prototype.toLowerCase
    ;(window as unknown as { __mend: () => void }).__mend = () => void (String.prototype.toLowerCase = real)
    String.prototype.toLowerCase = function () {
      if (String(this) === odd) throw new Error('made up, one odd heading')
      return real.call(this)
    }
  }, ODD)
/** Every day of a calendar fails to draw. */
const daysFail = (page: Page): Promise<void> =>
  page.evaluate(() => {
    const real = Date.prototype.getUTCDay
    ;(window as unknown as { __mend: () => void }).__mend = () => void (Date.prototype.getUTCDay = real)
    Date.prototype.getUTCDay = () => { throw new Error('made up, one odd day') }
  })
const mend = (page: Page): Promise<void> => page.evaluate(() => (window as unknown as { __mend: () => void }).__mend())
const broken = (page: Page) => page.locator('[data-testid=view-broken]:visible')

test('a view that cannot be drawn leaves the others alone, and opens again once it can', async () => {
  expectWindowError(/made up/)
  const { page, dataDir } = await start()
  await writeNote(page, ['Written before'])
  await daysFail(page)
  await page.keyboard.press('Control+2')
  await expect(broken(page)).toContainText('This view hit a problem')
  // The tabs are there, and so is everything on the other ones.
  await page.keyboard.press('Control+1')
  await expect(broken(page)).toHaveCount(0)
  expect(await boardLabels(page)).toEqual(['Written before'])
  await writeNote(page, ['Written after'])
  // Coming back to it tries again; so does the button.
  await page.keyboard.press('Control+2')
  await expect(broken(page)).toBeVisible()
  await mend(page)
  await page.getByRole('button', { name: 'Open it again' }).click()
  await expect(page.getByTestId('trades-tab-calendar')).toBeVisible()
  await expect(broken(page)).toHaveCount(0)
  expect(readFileSync(logFile(dataDir), 'utf8')).toMatch(/Trades.*: Error: made up, one odd day/)
})

test('a view that fails again right after "Open it again": the next time the page is loaded anew', async () => {
  expectWindowError(/made up/)
  const { page } = await start()
  await writeNote(page, ['Written before'])
  await daysFail(page)
  await page.keyboard.press('Control+2')
  await page.getByRole('button', { name: 'Open it again' }).click()
  await expect(broken(page)).toBeVisible()
  // What failed is gone with the page: the fault here lives in it alone.
  await page.getByRole('button', { name: 'Open it again' }).click()
  await expect.poll(() => boardLabels(page), { timeout: 15_000 }).toEqual(['Written before'])
  await page.keyboard.press('Control+2')
  await expect(page.getByTestId('trades-tab-calendar')).toBeVisible()
  await expect(broken(page)).toHaveCount(0)
})

test('the open note cannot be drawn: what he typed a moment before is stored, and one odd note costs only its own card', async () => {
  expectWindowError(/made up/)
  const { app, page, dataDir } = await start()
  await writeNote(page, ['Another note'])
  await oddFails(page)
  await clickEmptySpace(page)
  await editorBody(page).pressSequentially('Typed just now')
  await page.getByLabel('Title (optional)').fill(ODD)
  await expect(broken(page)).toBeVisible()
  await expect.poll(async () => (await storedNotes(app)).map((note) => note.plainText).sort()).toEqual(['Another note', 'Typed just now'])
  await page.getByRole('button', { name: 'Back' }).click()
  // On the board: its words, and every other card as it always is.
  await expect(page.locator('[data-note-id]')).toHaveCount(2)
  await expect(page.locator('[data-note-id]', { hasText: ODD })).toContainText('Typed just now')
  await expect(page.locator('[data-note-id]', { hasText: 'Another note' }).locator('.note-tools')).toHaveCount(1)
  // It opens, and once the fault is gone it is drawn with everything in it, once.
  await page.locator('[data-note-id]', { hasText: ODD }).click()
  await expect(broken(page)).toBeVisible()
  await mend(page)
  await page.getByRole('button', { name: 'Open it again' }).click()
  await expect(editorBody(page)).toHaveText('Typed just now')
  await page.keyboard.press('Escape')
  await expect(page.locator('[data-note-id]')).toHaveCount(2)
  expect(readFileSync(logFile(dataDir), 'utf8')).toMatch(/an open note: Error: made up, one odd heading/)
})

test('words pasted as a new note go in once, also when the note had to be opened again', async () => {
  expectWindowError(/made up/)
  const { app, page } = await start()
  await expect(page.getByTestId('board')).toBeVisible()
  await page.evaluate(() => {
    const data = new DataTransfer()
    data.setData('text/plain', 'Pasted on the board')
    window.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
  })
  await expect(editorBody(page)).toHaveText('Pasted on the board')
  await oddFails(page)
  await page.getByLabel('Title (optional)').fill(ODD)
  await expect(broken(page)).toBeVisible()
  await mend(page)
  await page.getByRole('button', { name: 'Open it again' }).click()
  await expect(editorBody(page)).toHaveText('Pasted on the board')
  await pause(700)
  expect((await storedNotes(app)).map((note) => note.plainText)).toEqual(['Pasted on the board'])
})

test('a panel that cannot be drawn closes, and opens the next time', async () => {
  expectWindowError(/made up/)
  const { page } = await start()
  await writeNote(page, ['Written before'])
  await page.evaluate(() => {
    const real = Array.prototype.map
    ;(window as unknown as { __mend: () => void }).__mend = () => void (Array.prototype.map = real)
    // One of the choices only Settings lists.
    Array.prototype.map = function (this: unknown[], ...args: Parameters<typeof real>) {
      if ((this[0] as { label?: string } | undefined)?.label === 'Follow Windows') throw new Error('made up, a panel')
      return real.apply(this, args)
    } as typeof real
  })
  await page.keyboard.press('Control+,')
  await expect(page.locator('.toast')).toHaveText('That could not be shown. Try it again.')
  await expect(page.getByTestId('settings')).toHaveCount(0)
  expect(await boardLabels(page)).toEqual(['Written before'])
  await mend(page)
  await page.keyboard.press('Control+,')
  await expect(page.getByTestId('settings')).toBeVisible()
})
