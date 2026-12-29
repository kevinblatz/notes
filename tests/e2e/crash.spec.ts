/**
 * The window comes back by itself when its page's process died (a graphics driver, memory): what
 * was typed before is there again, and nobody has to quit the app from the tray first.
 */
import type { ElectronApplication } from '@playwright/test'
import { expect, test } from './fixtures'
import { clickEmptySpace } from './helpers'
import { expectWindowError, launch, removeDataDir, type Launched } from './launch'

let ctx: Launched
test.beforeEach(async () => {
  ctx = await launch({ size: { width: 960, height: 900 } })
})
test.afterEach(async () => {
  await ctx.quit()
  removeDataDir(ctx.dataDir)
})

/** Asked of the window itself: a page that died is gone for Playwright, whatever the app does next. */
const shown = (app: ElectronApplication, expression: string): Promise<unknown> =>
  app.evaluate(({ BrowserWindow }, code) => {
    const contents = BrowserWindow.getAllWindows()[0]!.webContents
    if (contents.isCrashed()) return 'dead'
    return Promise.race([contents.executeJavaScript(code).catch(() => 'dead'), new Promise((resolve) => setTimeout(() => resolve('no answer'), 1000))])
  }, expression)

test('the page’s process dies: the window is back with his note', async () => {
  const { app, page } = ctx
  expectWindowError(/page crashed/)
  await clickEmptySpace(page)
  await page.keyboard.type('short from the 15m gap, stop above the high')
  await expect.poll(() => app.evaluate(() => (globalThis as unknown as { __tnTest: { library: { listLive: () => Array<{ plainText: string }> } } }).__tnTest.library.listLive().map((note) => note.plainText).join())).toContain('above the high')
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.webContents.forcefullyCrashRenderer())
  await expect.poll(() => shown(app, 'document.querySelector(".app[data-ready=true]") ? document.body.innerText : "not ready"'), { timeout: 15_000 }).toContain('above the high')
})
