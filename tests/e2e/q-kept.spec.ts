/**
 * What he tells Q is kept (its chat, his rules, his settings, what stands in its box), whatever
 * happens to the app; and Q's box is always his: no slow local model, no microphone and no other
 * day's chat takes it from him. The local model here is a stand-in inside the app: nothing is
 * asked of Ollama, and nothing is installed.
 */
import { DatabaseSync } from 'node:sqlite'
import { join } from 'node:path'
import { rmSync, writeFileSync } from 'node:fs'
import type { ElectronApplication, Page } from '@playwright/test'
import { expect, test } from './fixtures'
import { makePng } from './helpers'
import { crash, launch, removeDataDir, type Launched, type LaunchOptions } from './launch'

interface Handles {
  __tnTest: { setNow: (ms: number) => void }
  /** The answers the stand-in model owes. */
  __owed: Array<(text: string) => void>
}
let ctx: Launched
const size = { width: 860, height: 940 }
/** Friday Dec 11 2026, 9:00 AM in Chicago. */
const FRIDAY = Date.parse('2026-12-11T09:00:00-06:00')
const setNow = (app: ElectronApplication, at: number): Promise<void> => app.evaluate((_electron, ms) => (globalThis as unknown as Handles).__tnTest.setNow(ms), at)
async function start(options: LaunchOptions = {}): Promise<Page> {
  ctx = await launch({ size, args: ['--q'], ...options })
  await setNow(ctx.app, FRIDAY)
  await expect(ctx.page.getByTestId('q-root')).toBeVisible()
  return ctx.page
}
test.afterEach(async () => {
  await ctx.quit()
  removeDataDir(ctx.dataDir)
})

const box = (page: Page) => page.getByRole('textbox', { name: 'Message Q' })
async function tell(page: Page, words: string): Promise<void> {
  await box(page).fill(words)
  await box(page).press('Enter')
}
const lines = (page: Page) => page.locator('.q-conversation article')

test('a rule he told Q is there after a crash two seconds later, and one bad number costs only that number', async () => {
  let page = await start()
  await tell(page, 'remember that I wait for the retest')
  await expect(page.getByText('Saved on this device')).toBeVisible()
  await page.waitForTimeout(2_500)
  await crash(ctx.app)

  // What an older version or a bad write left in the file: a pause after 51 losses, where 50 is the most.
  const file = new DatabaseSync(join(ctx.dataDir, 'library', 'notes.db'))
  const row = file.prepare("SELECT value_json AS json FROM settings WHERE key = 'page.tn.q.coach.1'").get() as { json: string }
  const kept = JSON.parse(JSON.parse(row.json) as string) as { prefs: { streak: number } }
  kept.prefs.streak = 51
  file.prepare("UPDATE settings SET value_json = ? WHERE key = 'page.tn.q.coach.1'").run(JSON.stringify(JSON.stringify(kept)))
  // The window's own copy is gone with the crash, as after a restore: the file is all there is.
  file.prepare("UPDATE settings SET value_json = '{}' WHERE key = 'session'").run()
  file.close()
  page = await start({ dataDir: ctx.dataDir })
  await page.getByRole('button', { name: 'Q settings' }).click()
  await page.getByRole('navigation', { name: 'Settings sections' }).getByRole('button', { name: 'Memory' }).click()
  await expect(page.locator('.qs-fact')).toHaveText(/I wait for the retest/)
  await expect(page.getByText('One setting could not be read. Your rules are all here.')).toBeVisible()
})

test('Q says back what it keeps, Undo takes it out again, and a question that starts with "remember" is not kept', async () => {
  const page = await start()
  const memory = async (): Promise<string[]> => {
    await page.getByRole('button', { name: 'Q settings' }).click()
    await page.getByRole('navigation', { name: 'Settings sections' }).getByRole('button', { name: 'Memory' }).click()
    const facts = await page.locator('.qs-fact').allInnerTexts()
    await page.getByRole('button', { name: 'Back to Q' }).click()
    return facts
  }
  await tell(page, 'remember that I wait for the retest')
  await expect(lines(page).last()).toContainText('Saved on this device · “I wait for the retest”')
  expect(await memory()).toEqual([expect.stringContaining('I wait for the retest')])
  await lines(page).last().getByRole('button', { name: 'Undo' }).click()
  await expect(lines(page).last()).toContainText('Taken out of memory.')
  await tell(page, 'remember when I shorted the high')
  await expect(lines(page)).toHaveCount(4)
  await expect(lines(page).last()).not.toContainText('Saved on this device')
  expect(await memory()).toEqual([])
})

test('what stands in Q’s box comes back, picture and all, and goes when it is sent', async () => {
  let page = await start()
  await page.getByRole('button', { name: 'Log trade' }).click()
  await box(page).fill('short MES, swept the')
  await page.locator('.qc-tools input[type=file]').setInputFiles({ name: 'chart.png', mimeType: 'image/png', buffer: makePng(64, 48, [40, 60, 90]) })
  await expect(page.getByRole('button', { name: 'Remove chart' })).toHaveCount(1)
  await page.waitForTimeout(1_500)
  await crash(ctx.app)
  page = await start({ dataDir: ctx.dataDir })
  await expect(box(page)).toHaveValue('short MES, swept the')
  await expect(page.getByRole('button', { name: 'Remove chart' })).toHaveCount(1)
  await expect(page.getByRole('button', { name: 'Log trade' })).toHaveAttribute('aria-pressed', 'true')
  // He goes on where he was, and it is a trade.
  await box(page).press('End')
  await page.keyboard.type(' high')
  await page.keyboard.press('Enter')
  await expect(box(page)).toHaveValue('')
  await expect(lines(page).first()).toContainText('short MES, swept the high')
  await ctx.quit()
  page = await start({ dataDir: ctx.dataDir })
  await expect(box(page)).toHaveValue('')
  await expect(page.getByRole('button', { name: 'Remove chart' })).toHaveCount(0)
})

test('a local model that hangs holds nothing up: he types on, a trade is saved, and its answer comes under its question', async () => {
  const page = await start()
  await ctx.app.evaluate(({ ipcMain }) => {
    const owed: Array<(text: string) => void> = []
    ;(globalThis as unknown as Handles).__owed = owed
    const say = (channel: string, answer: () => unknown): void => {
      ipcMain.removeHandler(channel)
      ipcMain.handle(channel, answer)
    }
    say('q:find', () => ({ ok: true, value: { provider: 'ollama', model: 'made-up:1b', hasKey: false, canTranscribe: false, cloud: false, storedKey: false } }))
    say('q:ask', () => new Promise((done) => owed.push((text) => done(text ? { ok: true, value: { text, annotations: [] } } : { ok: false, message: 'The response timed out.' }))))
  })
  /** Once the model has been asked: it says this ('': it gives up). */
  const answer = async (text: string): Promise<void> => {
    await expect.poll(() => ctx.app.evaluate(() => (globalThis as unknown as Handles).__owed.length)).toBe(1)
    await ctx.app.evaluate((_electron, words) => (globalThis as unknown as Handles).__owed.shift()!(words), text)
  }
  await tell(page, 'talk me through waiting')
  await expect(page.locator('.qc-feedback')).toHaveText('Checking…')
  await expect(lines(page)).toHaveCount(1)
  await expect(box(page)).toHaveValue('')
  await expect(box(page)).toBeEditable()
  for (const name of ['Chart', 'Log trade', 'Voice input']) await expect(page.getByRole('button', { name, exact: true })).toBeEnabled()
  await tell(page, 'log short MES, swept the high')
  await expect(lines(page).filter({ hasText: 'short MES, swept the high' })).toHaveCount(1)
  await expect(page.locator('.qc-feedback')).toHaveText('Checking…')
  await answer('Wait for the close.')
  await expect(lines(page).nth(1)).toContainText('Wait for the close.')
  await expect(page.locator('.qc-feedback')).toHaveCount(0)

  // One that gives up: Q answers by itself, and says nothing about it.
  await tell(page, 'explain order blocks')
  await expect(page.locator('.qc-feedback')).toHaveText('Checking…')
  await answer('')
  await expect(lines(page).last()).toContainText('Built-in')
  await expect(page.locator('.qc-feedback')).toHaveCount(0)
})

test('each trading day has its own chat; the earlier ones stand under their day, and a deleted one comes back with Undo', async () => {
  const page = await start()
  await tell(page, 'explain liquidity')
  await expect(lines(page)).toHaveCount(2)
  // Left open over the weekend: Monday he comes back to a clean page.
  await setNow(ctx.app, FRIDAY + 3 * 86_400_000)
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(lines(page)).toHaveCount(0)
  await tell(page, 'explain displacement')
  await expect(lines(page)).toHaveCount(2)
  await page.getByRole('button', { name: 'History' }).click()
  await expect(page.locator('.q-history h3')).toHaveText(['Mon Dec 14', 'Fri Dec 11'])
  await expect(page.locator('.q-thread')).toHaveCount(2)
  await page.getByLabel('Find conversation').fill('no such words')
  await expect(page.getByText('Nothing found.')).toBeVisible()
  await page.getByLabel('Find conversation').fill('')
  await page.getByRole('button', { name: 'Delete chat' }).last().click()
  await expect(page.locator('.q-thread')).toHaveCount(1)
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(page.locator('.q-thread')).toHaveCount(2)
  // The old one opens, and Log goes back to today's.
  await page.locator('.q-thread').last().click()
  await expect(lines(page).first()).toContainText('explain liquidity')
  await page.locator('.q-header nav').getByRole('button', { name: 'Log' }).click()
  await expect(lines(page).first()).toContainText('explain displacement')
})

/** Half a second of a tone, then nothing: a WAV the pretend microphone plays over and over. */
function sound(seconds: number, tone: boolean): Buffer {
  const rate = 16_000
  const data = Buffer.alloc(rate * seconds * 2)
  if (tone) for (let i = 0; i < rate / 2; i++) data.writeInt16LE(Math.round(9_000 * Math.sin((i * 2 * Math.PI * 300) / rate)), i * 2)
  const head = Buffer.alloc(44)
  head.write('RIFF', 0)
  head.writeUInt32LE(36 + data.length, 4)
  head.write('WAVEfmt ', 8)
  head.writeUInt32LE(16, 16)
  head.writeUInt16LE(1, 20)
  head.writeUInt16LE(1, 22)
  head.writeUInt32LE(rate, 24)
  head.writeUInt32LE(rate * 2, 28)
  head.writeUInt16LE(2, 32)
  head.writeUInt16LE(16, 34)
  head.write('data', 36)
  head.writeUInt32LE(data.length, 40)
  return Buffer.concat([head, data])
}
/** Starts with a microphone that hears `clip`, and a transcriber that hears `words` in it. */
async function listening(clip: Buffer, words: string): Promise<Page> {
  ctx = await launch({ size })
  await ctx.quit()
  const wav = join(ctx.dataDir, 'mic.wav')
  writeFileSync(wav, clip)
  ctx = await launch({ size, dataDir: ctx.dataDir, args: ['--use-fake-device-for-media-stream', '--use-file-for-fake-audio-capture=' + wav] })
  await setNow(ctx.app, FRIDAY)
  await ctx.app.evaluate(({ ipcMain }, heard) => {
    const names = [...(ipcMain as unknown as { _invokeHandlers: Map<string, unknown> })._invokeHandlers.keys()].filter((name) => /voice/i.test(name))
    for (const [pattern, answer] of [[/ready/i, () => true], [/transcribe/i, () => ({ ok: true, value: heard })]] as const) {
      const name = names.find((each) => pattern.test(each))!
      ipcMain.removeHandler(name)
      ipcMain.handle(name, answer)
    }
  }, words)
  return ctx.page
}

test('opening Q listens as before, and silence ends it without a word; he can type all along', async () => {
  const page = await listening(sound(20, false), 'nothing')
  await page.getByTestId('tab-q').click()
  const stop = page.getByRole('button', { name: 'Stop listening' })
  await expect(stop).toBeVisible()
  await expect(page.getByLabel('Microphone level')).toBeVisible()
  await expect(box(page)).toBeEditable()
  await expect(page.locator('.q-root button:disabled')).toHaveText(['Ask'])
  await expect(stop).toHaveCount(0, { timeout: 9_000 })
  await expect(page.locator('.qc-feedback')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Voice input' })).toBeVisible()
  // Opened again, and he types at once: the microphone is let go, and his words stand.
  await page.getByTestId('tab-notes').click()
  await page.getByTestId('tab-q').click()
  await expect(stop).toBeVisible()
  await box(page).fill('short MES at the open')
  await expect(stop).toHaveCount(0)
  await expect(box(page)).toHaveValue('short MES at the open')
  await expect(page.locator('.qc-feedback')).toHaveCount(0)
})

test('talk that was not for Q waits in the box; a trade is saved', async () => {
  const page = await listening(sound(4, true), 'can you pick up some milk on the way')
  await page.getByTestId('tab-q').click()
  await expect(box(page)).toHaveValue(/milk on the way/i, { timeout: 15_000 })
  await expect(lines(page)).toHaveCount(0)
})
