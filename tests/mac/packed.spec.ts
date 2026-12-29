/** The app as he gets it on a Mac: copied out of its download, started twice, with a note from the first start in the second. */
import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { chromium, expect, test, type Browser, type Page } from '@playwright/test'
import { clickEmptySpace, editorBody, notes } from '../e2e/helpers'

const RELEASE = resolve(__dirname, '../../release')
const PORT = 9_333
const folder = mkdtempSync(join(tmpdir(), 'tn-mac-'))
const program = join(folder, 'Trading Notes.app', 'Contents', 'MacOS', 'Trading Notes')
const env = { ...process.env, TRADING_NOTES_DATA_DIR: join(folder, 'notes') }
let app: ChildProcess | null = null

const run = (command: string, ...args: string[]): string => {
  const { status, stdout, stderr } = spawnSync(command, args, { encoding: 'utf8' })
  expect(status, `${command} ${args.join(' ')}: ${stderr}`).toBe(0)
  return stdout
}

async function open(): Promise<Page> {
  app = spawn(program, [`--remote-debugging-port=${PORT}`], { env, stdio: 'inherit' })
  let browser: Browser | null = null
  await expect.poll(async () => (browser = await chromium.connectOverCDP(`http://127.0.0.1:${PORT}`).catch(() => null)) !== null, { message: 'it has started', timeout: 60_000 }).toBe(true)
  const find = (): Page | undefined => (browser as unknown as Browser).contexts().flatMap((context) => context.pages()).find((page) => page.url().endsWith('index.html'))
  await expect.poll(() => find() !== undefined, { message: 'its window is there' }).toBe(true)
  const page = find()!
  await page.waitForSelector('.app[data-ready="true"]')
  return page
}

/** Ended as by Quit in its menu: a second start with this word asks the running one to. */
async function quit(): Promise<void> {
  spawn(program, ['--quit'], { env, stdio: 'ignore' })
  await expect.poll(() => app!.exitCode, { message: 'it has ended' }).toBe(0)
  app = null
}

test.afterAll(() => {
  app?.kill('SIGKILL')
  rmSync(folder, { recursive: true, force: true, maxRetries: 5 })
})

test('the app out of its download is whole, starts, keeps a note, and has it at the next start', async () => {
  const image = readdirSync(RELEASE).find((name) => name.endsWith(process.arch === 'arm64' ? '-arm64.dmg' : '-x64.dmg'))!
  const disk = join(folder, 'disk')
  run('hdiutil', 'attach', join(RELEASE, image), '-nobrowse', '-readonly', '-mountpoint', disk)
  try {
    expect(existsSync(join(disk, 'Applications')), 'the folder he drags it to').toBe(true)
    run('ditto', join(disk, 'Trading Notes.app'), join(folder, 'Trading Notes.app'))
  } finally {
    spawnSync('hdiutil', ['detach', disk, '-force'])
  }
  run('codesign', '--verify', '--deep', '--strict', join(folder, 'Trading Notes.app'))

  const page = await open()
  await clickEmptySpace(page)
  await page.keyboard.type('Written on the Mac')
  await expect(editorBody(page)).toHaveText('Written on the Mac')
  await quit()

  const again = await open()
  await expect(editorBody(again).or(notes(again)).first()).toContainText('Written on the Mac')
  await expect(again.getByText('did not close normally')).toHaveCount(0)
  await quit()
})
