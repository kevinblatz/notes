/**
 * The setup and the portable file themselves, used as he uses them, on a real Windows PC:
 *
 *   npm run package:win
 *   npx playwright test -c playwright.install.config.ts
 *
 * The setup that was released last lies in `last-release`, to be updated from. Everything happens in
 * the real places, for the user who is signed in: the app is installed, updated and uninstalled,
 * its notes are the notes folder the installed app always uses, and it starts as it is, not as a
 * test build, only with a debugging port for these steps to look through. So this refuses to run on
 * a PC that has the app or its notes, and it takes away what it made.
 *
 * Every step goes on from the one before it: the first that fails ends the run.
 */
import { execFileSync, spawn, spawnSync, type ChildProcess } from 'node:child_process'
import { copyFileSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { chromium, expect, test, type Browser, type Page } from '@playwright/test'
import { clickEmptySpace, editorBody } from '../e2e/helpers'

const ROOT = resolve(__dirname, '../..')
const { version } = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { version: string }
const SETUP = join(ROOT, 'release', `Trading-Notes-Setup-${version}.exe`)
const PORTABLE = join(ROOT, 'release', `Trading-Notes-Portable-${version}.exe`)
const LAST_RELEASE = join(ROOT, 'last-release')

const { APPDATA = '', LOCALAPPDATA = '', USERPROFILE = '' } = process.env
const APP = join(LOCALAPPDATA, 'Programs', 'Trading Notes')
const EXE = join(APP, 'Trading Notes.exe')
const NOTES = join(APPDATA, 'Trading Notes')
const MENU = join(APPDATA, 'Microsoft', 'Windows', 'Start Menu', 'Programs')

const WINDOWS = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion'
/** What Windows starts when he signs in, and which of it is switched off in Task Manager. */
const RUN = `${WINDOWS}\\Run`
const SWITCHED = `${WINDOWS}\\Explorer\\StartupApproved\\Run`
const ENTRY = 'com.tradingnotes.app'

// ---- Windows -------------------------------------------------------------------------------------

const valuesIn = (text: string): Record<string, string> => Object.fromEntries([...text.matchAll(/^ {4}(\S.*?) {4}REG_\w+ {4}(.*)$/gm)].map(([, name = '', data = '']) => [name, data.trim()]))
const registry = (key: string, ...more: string[]): string => spawnSync('reg', ['query', key, ...more], { encoding: 'utf8' }).stdout ?? ''

/** The app's rows in Windows' list of installed apps. */
const listed = (): Array<Record<string, string>> =>
  registry(`${WINDOWS}\\Uninstall`, '/s')
    .split(/^HKEY_CURRENT_USER.*$/m)
    .map(valuesIn)
    .filter((app) => app.DisplayName?.startsWith('Trading Notes'))

/** Its icons on the desktop, and in the start menu. */
const icons = (folder: string): string[] => (existsSync(folder) ? readdirSync(folder).filter((name) => /(Trading Notes|^Q - ).*\.lnk$/.test(name)).sort() : [])
const desktop = (): string => valuesIn(registry(`${WINDOWS}\\Explorer\\Shell Folders`)).Desktop ?? join(USERPROFILE, 'Desktop')
/** Which file it is: another one of the same name has another number. A pin on the taskbar lasts as long as its icon does. */
const file = (path: string): bigint => statSync(path, { bigint: true }).ino

const running = (): number => (execFileSync('tasklist', ['/NH', '/FO', 'CSV', '/FI', 'IMAGENAME eq Trading Notes.exe'], { encoding: 'utf8' }).match(/^"Trading Notes\.exe"/gm) ?? []).length
const ended = (): Promise<void> => expect.poll(running, { message: 'Trading Notes has ended', timeout: 60_000 }).toBe(0)

/** Not cut off: a program that is ended by force leaves another number. (Node hears of the end a moment after Windows does.) */
const endedByItself = (app: ChildProcess): Promise<void> => expect.poll(() => app.exitCode, { message: 'the notes ended by themselves' }).toBe(0)

function powershell(script: string, seconds = 60): { code: number | null; said: string } {
  const { status, stdout, stderr } = spawnSync('powershell', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], { encoding: 'utf8', timeout: seconds * 1000 })
  return { code: status, said: `${stdout ?? ''}${stderr ?? ''}`.trim() }
}

// ---- The app -------------------------------------------------------------------------------------

// Its banner is not what is looked at here.
const env = { ...process.env, TRADING_NOTES_BANNER: 'off' }
let port = 9350
let shown: { page: Page; app: ChildProcess } | null = null

/** Starts the app, and waits until its notes are there. */
async function open(program = EXE): Promise<Page> {
  port += 1
  const app = spawn(program, [`--remote-debugging-port=${port}`], { env, stdio: 'ignore' })
  let browser: Browser | null = null
  await expect
    .poll(async () => (browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`).catch(() => null)) !== null, { message: `${basename(program)} has started`, timeout: 120_000 })
    .toBe(true)
  const connected = browser as unknown as Browser
  const find = (): Page | undefined => connected.contexts().flatMap((context) => context.pages()).find((page) => page.url().endsWith('index.html'))
  await expect.poll(() => find() !== undefined, { message: 'its window is there' }).toBe(true)
  const page = find()!
  page.setDefaultTimeout(30_000)
  await page.waitForSelector('.app[data-ready="true"]')
  shown = { page, app }
  return page
}

/** Ends it as from the tray (what the setup of the next version does), and says how it ended. */
async function quit(): Promise<number | null> {
  const app = shown?.app ?? null
  spawn(EXE, ['--quit'], { env, stdio: 'ignore' })
  await ended()
  shown = null
  if (app) await expect.poll(() => app.exitCode, { message: 'the file that was started has ended' }).not.toBe(null)
  return app?.exitCode ?? null
}

/** Runs a setup without its window, to its end. */
async function install(setup: string, ...args: string[]): Promise<void> {
  const code = await new Promise<number | null>((done, fail) => spawn(setup, ['/S', ...args], { env, stdio: 'ignore' }).on('exit', done).on('error', fail))
  expect(code, `${basename(setup)} ended`).toBe(0)
}

/** What the notes file holds, read from a copy, so that nothing here ever opens the file itself. */
function stored(library = join(NOTES, 'library')): { notes: string[]; closedProperly: boolean } {
  const copy = mkdtempSync(join(tmpdir(), 'tn-read-'))
  try {
    for (const name of ['notes.db', 'notes.db-wal']) if (existsSync(join(library, name))) copyFileSync(join(library, name), join(copy, name))
    const db = new DatabaseSync(join(copy, 'notes.db'))
    try {
      const notes = db.prepare('SELECT plain_text FROM notes WHERE deleted_at IS NULL ORDER BY created_at').all().map((row) => String(row.plain_text))
      const session = db.prepare("SELECT value_json FROM settings WHERE key = 'session'").get()
      return { notes, closedProperly: (JSON.parse(String(session?.value_json ?? '{}')) as { cleanExit?: boolean }).cleanExit === true }
    } finally {
      db.close()
    }
  } finally {
    rmSync(copy, { recursive: true, force: true })
  }
}

const crashNotice = (page: Page) => page.getByText('did not close normally')

// ---- The steps -----------------------------------------------------------------------------------

test.describe.configure({ mode: 'serial' })

/** Nothing on this PC is taken away before it is certain that it was not there. */
let ours = false
let words = 'Kept over every update'

test.beforeAll(() => {
  if (!APPDATA || !LOCALAPPDATA) throw new Error('This checks the Windows setup: it needs Windows.')
  const there = [APP, NOTES].filter((path) => existsSync(path))
  if (there.length > 0 || listed().length > 0 || running() > 0)
    throw new Error(`This installs and uninstalls Trading Notes, and makes and deletes its notes. This PC has it already (${there.join(', ') || 'it is running, or in the list of apps'}), so nothing was touched.`)
  ours = true
})

test.afterEach(async ({}, info) => {
  if (info.status === info.expectedStatus) return
  // What there was to see.
  const picture = info.outputPath('screen.png').replaceAll("'", "''")
  powershell(`Add-Type -AssemblyName System.Windows.Forms, System.Drawing; $area = [System.Windows.Forms.SystemInformation]::VirtualScreen; $picture = New-Object System.Drawing.Bitmap $area.Width, $area.Height; [System.Drawing.Graphics]::FromImage($picture).CopyFromScreen($area.Location, [System.Drawing.Point]::Empty, $area.Size); $picture.Save('${picture}')`)
  const log = join(NOTES, 'library', 'errors.log')
  if (existsSync(log)) copyFileSync(log, info.outputPath('errors.log'))
})

test.afterAll(async () => {
  if (!ours) return
  spawnSync('taskkill', ['/F', '/IM', 'Trading Notes.exe'], { stdio: 'ignore' })
  const remover = join(APP, 'Uninstall Trading Notes.exe')
  if (existsSync(remover)) {
    spawnSync(remover, ['/S'], { stdio: 'ignore' })
    await expect.poll(() => existsSync(EXE), { timeout: 60_000 }).toBe(false)
  }
  for (const key of [RUN, SWITCHED]) spawnSync('reg', ['delete', key, '/v', ENTRY, '/f'], { stdio: 'ignore' })
  rmSync(NOTES, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 })
})

let startMenuIcon = 0n

test('the version that was released last installs and takes a note', async () => {
  const released = existsSync(LAST_RELEASE) ? readdirSync(LAST_RELEASE).filter((name) => /^Trading-Notes-Setup-.*\.exe$/.test(name)) : []
  expect(released, 'the setup in last-release').toHaveLength(1)
  await install(join(LAST_RELEASE, released[0]!), '/currentuser')
  const page = await open()
  await clickEmptySpace(page)
  await page.keyboard.type(words)
  await expect(editorBody(page)).toHaveText(words)
  await expect.poll(() => stored().notes).toEqual([words])
  // The start menu's icon is the one a pin hangs on. The one on the desktop he takes away.
  startMenuIcon = file(join(MENU, 'Trading Notes.lnk'))
  for (const name of icons(desktop())) rmSync(join(desktop(), name))
})

test('this setup, over the running notes: they end properly with what was typed last, and everything is where it was', async () => {
  await shown!.page.keyboard.type(', with the words before it')
  words += ', with the words before it'
  await install(SETUP)
  await ended()
  shown = null
  expect(stored()).toEqual({ notes: [words], closedProperly: true })
  // One app, in the same place, under the same icon.
  const apps = listed()
  expect(apps.map((app) => [app.DisplayName, app.DisplayVersion])).toEqual([['Trading Notes', version]])
  expect(apps[0]!.UninstallString).toContain(APP)
  expect(file(join(MENU, 'Trading Notes.lnk')), 'the icon a pin belongs to').toBe(startMenuIcon)
  expect(icons(desktop()), 'the icon he took away').toEqual([])
  expect(existsSync(join(LOCALAPPDATA, 'trading-notes-updater')), 'a second copy of the setup, 300 MB').toBe(false)
})

test('the new version opens at his note, and copied everything first', async () => {
  const page = await open()
  await expect(editorBody(page)).toHaveText(words)
  await expect(crashNotice(page)).toHaveCount(0)
  const backups = join(NOTES, 'library', 'backups')
  const copies = readdirSync(backups).filter((name) => name.startsWith('upgrade-'))
  expect(copies).toHaveLength(1)
  expect(stored(join(backups, copies[0]!, 'library'))).toEqual({ notes: [words], closedProperly: true })
})

/**
 * Waits for the last page of the setup and presses its button, with the message a click on it sends: PowerShell is not
 * always given a way to press the buttons of such an old kind of window. Nothing else is pressed: a question on the
 * way would be left standing.
 */
const FINISH = `
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
Add-Type -Namespace Setup -Name Hand -MemberDefinition '[DllImport("user32.dll")] public static extern int GetDlgCtrlID(IntPtr part); [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr window, uint message, IntPtr part, IntPtr from);'
$wrong = ''
$element = [System.Windows.Automation.AutomationElement]
$every = [System.Windows.Automation.Condition]::TrueCondition
$until = (Get-Date).AddSeconds(150)
while ((Get-Date) -lt $until) {
  foreach ($window in $element::RootElement.FindAll('Children', $every)) {
    try {
      if ($window.Current.Name -notlike 'Trading Notes Setup*') { continue }
      foreach ($part in $window.FindAll('Descendants', $every)) {
        if (($part.Current.Name -replace '&', '') -eq 'Finish' -and $part.Current.IsEnabled) {
          $button = [IntPtr]$part.Current.NativeWindowHandle
          $WM_COMMAND = 0x111
          if (-not [Setup.Hand]::PostMessage([IntPtr]$window.Current.NativeWindowHandle, $WM_COMMAND, [IntPtr][Setup.Hand]::GetDlgCtrlID($button), $button)) { throw 'the click was refused' }
          exit 0
        }
      }
    } catch { $wrong = "$_" }
  }
  Start-Sleep -Milliseconds 300
}
"What went wrong last: $wrong"
foreach ($window in $element::RootElement.FindAll('Children', $every)) {
  $window.Current.Name
  if ($window.Current.Name -like 'Trading Notes*') { foreach ($part in $window.FindAll('Descendants', $every)) { '    ' + $part.Current.Name } }
}
exit 1
`

test('the setup started with a double-click asks nothing: one button at the end, and the notes are open again', async () => {
  const { page, app } = shown!
  // On the words: well below them a click begins a line of its own.
  await editorBody(page).locator('p').first().click()
  await page.keyboard.press('Control+End')
  await page.keyboard.type(', and once more')
  words += ', and once more'
  const setup = spawn(SETUP, { stdio: 'ignore' })
  const { code, said } = powershell(FINISH, 200)
  expect(code, `Finish could not be pressed. ${said}`).toBe(0)
  await expect.poll(() => setup.exitCode, { message: 'the setup has ended' }).toBe(0)
  await endedByItself(app)
  await expect.poll(() => powershell("(Get-Process 'Trading Notes' -ErrorAction SilentlyContinue).MainWindowTitle").said, { message: 'the notes are open', timeout: 60_000 }).toContain('Trading Notes')
  shown = null
  await quit()
  expect(stored()).toEqual({ notes: [words], closedProperly: true })
  expect(icons(desktop())).toEqual([])
})

test('Start with Windows: Windows starts what was written down, and can be told no there', async () => {
  let page = await open()
  await expect(crashNotice(page)).toHaveCount(0)
  const settings = async (): Promise<void> => {
    await page.keyboard.press('Control+,')
    await expect(page.getByTestId('settings')).toBeVisible()
  }
  const startup = () => page.getByRole('switch', { name: 'Start with Windows' })
  await settings()
  await expect(startup()).toHaveAttribute('aria-checked', 'false')
  await startup().click()
  await expect(startup()).toHaveAttribute('aria-checked', 'true')
  const command = `"${EXE}" --autostart`
  expect(valuesIn(registry(RUN))[ENTRY]).toBe(command)
  expect(await quit()).toBe(0)

  // As Windows does when he signs in.
  spawn('cmd', ['/d', '/s', '/c', `"start "" ${command}"`], { env, stdio: 'ignore', windowsVerbatimArguments: true })
  await expect.poll(running, { message: 'Windows started it', timeout: 60_000 }).toBeGreaterThan(0)
  await quit()

  // What "Disable" in Task Manager writes.
  spawnSync('reg', ['add', SWITCHED, '/v', ENTRY, '/t', 'REG_BINARY', '/d', '030000000000000000000000', '/f'], { stdio: 'ignore' })
  page = await open()
  await settings()
  await expect(startup()).toHaveAttribute('aria-checked', 'false')
  await expect(page.getByText('Windows has it switched off.')).toBeVisible()
  await startup().click()
  await expect(startup()).toHaveAttribute('aria-checked', 'true')
  // An even first number is "on"; no value at all is too.
  expect(valuesIn(registry(SWITCHED))[ENTRY] ?? '02').toMatch(/^0[026]/)
  expect(valuesIn(registry(RUN))[ENTRY]).toBe(command)
  expect(await quit()).toBe(0)
})

test('the portable file opens the same notes, and leaves the installed app what is its own', async () => {
  const page = await open(PORTABLE)
  await expect(editorBody(page)).toHaveText(words)
  await expect(crashNotice(page)).toHaveCount(0)
  expect(await quit()).toBe(0)
  expect(valuesIn(registry(RUN))[ENTRY]).toBe(`"${EXE}" --autostart`)
  expect(stored()).toEqual({ notes: [words], closedProperly: true })
})

test('the dictation that came with it runs, on nothing but its own files', () => {
  const folder = join(APP, 'resources', 'q-dictation')
  // One second of a quiet hum, 16 kHz, as the page records it (src/main/qDictation.ts starts the engine the same way).
  const sound = Buffer.alloc(44 + 32_000)
  sound.write('RIFF    WAVEfmt                     data', 0, 'latin1')
  for (const [at, value] of [[4, sound.length - 8], [16, 16], [24, 16_000], [28, 32_000], [40, 32_000]] as const) sound.writeUInt32LE(value, at)
  for (const [at, value] of [[20, 1], [22, 1], [32, 2], [34, 16]] as const) sound.writeUInt16LE(value, at)
  for (let i = 0; i < 16_000; i++) sound.writeInt16LE(Math.round(600 * Math.sin(i / 20)), 44 + i * 2)
  const { status, stderr } = spawnSync(join(folder, 'whisper-cli.exe'), ['-m', 'ggml-small.en-q5_1.bin', '-l', 'en', '-ng', '-ac', '512', '-np', '-nt', '-nf', '-bs', '1', '-bo', '1', '-sns', '-of', 'q-memory', '-f', '-'], {
    cwd: folder,
    env: { SystemRoot: process.env.SystemRoot, WINDIR: process.env.WINDIR } as unknown as NodeJS.ProcessEnv,
    input: sound,
    encoding: 'utf8',
    timeout: 90_000
  })
  expect(status, `the engine said: ${stderr}`).toBe(0)
})

test('uninstalling takes the app away while it runs, with its icons and its start with Windows', async () => {
  const page = await open()
  await expect(editorBody(page)).toHaveText(words)
  spawn(join(APP, 'Uninstall Trading Notes.exe'), ['/S'], { env, stdio: 'ignore' })
  await expect.poll(() => existsSync(APP), { message: 'its folder is gone', timeout: 120_000 }).toBe(false)
  await expect.poll(listed, { message: 'its row in the list of apps is gone' }).toEqual([])
  await ended()
  await endedByItself(shown!.app)
  shown = null
  expect([...icons(MENU), ...icons(desktop())]).toEqual([])
  expect([valuesIn(registry(RUN))[ENTRY], valuesIn(registry(SWITCHED))[ENTRY]]).toEqual([undefined, undefined])
  expect(stored()).toEqual({ notes: [words], closedProperly: true })
})

test('installed again on a PC without it, it has its icons and opens at the notes that were left', async () => {
  await install(SETUP)
  expect(icons(desktop())).toEqual(['Q - Trading Notes.lnk', 'Trading Notes.lnk'])
  expect(icons(MENU)).toEqual(['Q - Local AI Setup.lnk', 'Q - Trading Notes.lnk', 'Trading Notes.lnk'])
  const page = await open()
  await expect(editorBody(page)).toHaveText(words)
  await expect(crashNotice(page)).toHaveCount(0)
  expect(await quit()).toBe(0)
})
