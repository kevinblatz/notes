/**
 * The AI on this PC finds itself: Q uses it when it is there, says in one line what there is, and
 * his switch turns it off for good. The program that runs it is a stand-in inside the app, with
 * made-up models: nothing is asked of a real one, and nothing is installed.
 */
import { join } from 'node:path'
import { readFileSync } from 'node:fs'
import type { ElectronApplication, Page } from '@playwright/test'
import { expect, test } from './fixtures'
import { launch, removeDataDir, type Launched } from './launch'

let ctx: Launched
const size = { width: 760, height: 900 }
test.afterEach(async () => {
  await ctx.quit()
  removeDataDir(ctx.dataDir)
})

interface Pc {
  /** What Q asked of the stand-in: the path, and the model it named. */
  __asked: string[]
}
/** The models on this made-up PC (name to what it can do); null: nothing answers. */
async function onThisPc(app: ElectronApplication, models: Record<string, string[]> | null): Promise<void> {
  await app.evaluate((_electron, installed) => {
    const asked: string[] = []
    ;(globalThis as unknown as Pc).__asked = asked
    globalThis.fetch = (async (input: unknown, init?: { body?: string }) => {
      const [, place, path] = /^http:\/\/([^/]+)(.*)$/.exec(String(input)) ?? []
      if (place !== '127.0.0.1:11434') throw new TypeError('fetch failed')
      const { model } = JSON.parse(init?.body ?? '{}') as { model?: string }
      asked.push(path + (model ? ' ' + model : ''))
      if (!installed) throw new TypeError('fetch failed')
      if (path === '/api/tags') return Response.json({ models: Object.keys(installed).map((name) => ({ name })) })
      if (path === '/api/show') return Response.json({ capabilities: installed[model!] })
      return Response.json({ message: { content: JSON.stringify({ text: 'Wait for the close, says the made-up model.', annotations: [] }) } })
    }) as unknown as typeof fetch
  }, models)
}
const asked = (app: ElectronApplication): Promise<string[]> => app.evaluate(() => (globalThis as unknown as Pc).__asked)
const start = async (dataDir?: string): Promise<Page> => {
  ctx = await launch({ size, args: ['--q'], ...(dataDir ? { dataDir } : {}) })
  return ctx.page
}
async function tell(page: Page, words: string): Promise<void> {
  const box = page.getByRole('textbox', { name: 'Message Q' })
  await box.fill(words)
  await box.press('Enter')
}
const last = (page: Page) => page.locator('.q-conversation article').last()
const card = (page: Page) => page.locator('.q-provider')
const toggle = (page: Page) => card(page).getByRole('switch', { name: 'Local AI' })

test('an AI on this PC answers with nothing set; his switch turns it off for good, and on again', async () => {
  let page = await start()
  const models = { 'made-up-words:1b': ['completion'], 'maker/made-up:4b': ['completion', 'vision'] }
  await onThisPc(ctx.app, models)
  // What Q knows by itself asks nothing of it.
  await tell(page, 'remember that I wait for a retest')
  await expect(last(page)).toContainText('Saved on this device')
  expect(await asked(ctx.app)).toEqual([])
  await tell(page, 'talk me through waiting')
  await expect(last(page)).toContainText('says the made-up model')
  await expect(last(page).locator('[title="maker/made-up:4b"]')).toHaveText('Local AI')
  // (Asked once more what it is before his words go to it: only a model on this PC gets them.)
  expect(await asked(ctx.app)).toEqual(['/api/tags', '/api/show made-up-words:1b', '/api/show maker/made-up:4b', '/api/show maker/made-up:4b', '/api/chat maker/made-up:4b'])

  await page.getByTitle('AI and privacy').click()
  await expect(card(page)).toContainText('Local AI: ready (made-up)')
  await expect(toggle(page)).toBeChecked()
  await toggle(page).click()
  await expect(card(page)).toContainText('Local AI: off')
  await page.getByRole('button', { name: 'Back to Q' }).click()
  await tell(page, 'talk me through patience')
  await expect(last(page)).toContainText('Built-in')
  expect(JSON.parse(readFileSync(join(ctx.dataDir, 'q-provider.json'), 'utf8'))).toEqual({ provider: 'off', model: '', encrypted: '' })

  await ctx.quit()
  page = await start(ctx.dataDir)
  await onThisPc(ctx.app, models)
  await tell(page, 'talk me through waiting')
  await expect(last(page)).toContainText('Built-in')
  await page.getByTitle('AI and privacy').click()
  await expect(card(page)).toContainText('Local AI: off')
  expect(await asked(ctx.app)).toEqual([])
  await toggle(page).click()
  await expect(card(page)).toContainText('Local AI: ready (made-up)')
  await page.getByRole('button', { name: 'Back to Q' }).click()
  await tell(page, 'talk me through waiting')
  await expect(last(page)).toContainText('says the made-up model')
})

test('none on this PC: Q answers by itself at once, and Q settings opens the setup', async () => {
  const page = await start()
  await onThisPc(ctx.app, null)
  for (const words of ['talk me through waiting', 'talk me through patience']) {
    await tell(page, words)
    await expect(last(page)).toContainText(/I didn’t get (?:that one|“\w+”)\. Name a day, a setup or a trade and I’ll look\./)
    await expect(last(page)).toContainText('Built-in')
  }
  expect(await asked(ctx.app)).toEqual(['/api/tags'])
  // The installer brings the setup; this build has none beside it.
  await page.getByTitle('AI and privacy').click()
  await expect(card(page)).toContainText('Local AI: not on this PC yet')
  await expect(card(page).getByRole('button')).toHaveCount(0)
  await ctx.app.evaluate(({ ipcMain }) => {
    for (const [channel, value] of [['q:local', { on: true, model: '', sees: false, stopped: false, setup: true }], ['q:set-up', undefined]] as const) {
      ipcMain.removeHandler(channel)
      ipcMain.handle(channel, () => ({ ok: true, value }))
    }
  })
  await page.getByRole('button', { name: 'Memory', exact: true }).click()
  await page.getByRole('button', { name: 'AI', exact: true }).click()
  await card(page).getByRole('button', { name: 'Set it up' }).click()
  await expect(card(page)).toContainText('Follow the window that opened. Q finds the AI when it is done.')
  // Back from that window with the setup still running, then with it done.
  const back = (): Promise<unknown> => page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await back()
  await expect(card(page)).toContainText('Follow the window that opened.')
  await ctx.app.evaluate(({ ipcMain }) => {
    ipcMain.removeHandler('q:local')
    ipcMain.handle('q:local', () => ({ ok: true, value: { on: true, model: 'made-up', sees: true, stopped: false, setup: true } }))
  })
  await back()
  await expect(card(page)).toContainText('Local AI: ready (made-up)')
  await expect(card(page)).not.toContainText('Follow the window')
  await expect(card(page).getByRole('button')).toHaveCount(0)
})
