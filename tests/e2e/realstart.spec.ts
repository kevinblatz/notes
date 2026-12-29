/**
 * The app as he starts it. Every other desktop test sets TRADING_NOTES_TEST, which gives the app a
 * stand-in clock, no timers, no news requests and no tray; what goes wrong only without those (an
 * empty chart, a refused font, a feed that is turned away) passes them all. This one start has none
 * of it. The news may or may not answer: that is not judged, an error in the window is. Only a build
 * machine (it sets CI) asks the sources for real; anywhere else every name leads nowhere.
 */
import { _electron as electron, type Page } from '@playwright/test'
import { expect, test } from './fixtures'
import { editorBody, clickEmptySpace } from './helpers'
import { APP, freshDataDir, removeDataDir, ROOT, watchWindow } from './launch'

const OFFLINE = ['--no-proxy-server', '--host-resolver-rules=MAP * ~NOTFOUND']

test('started without any test stand-in: no error from the first moment through every tab, and Quit ends it', async () => {
  const dataDir = freshDataDir()
  // With the day's banner up, as it is on any day of his from 8:30 AM on, whatever the time is here.
  const env: Record<string, string> = { ...(process.env as Record<string, string>), TRADING_NOTES_DATA_DIR: dataDir, TRADING_NOTES_BANNER: 'now' }
  delete env.TRADING_NOTES_TEST
  const app = await electron.launch({ args: [APP, '--no-sandbox', ...(process.env.CI ? [] : OFFLINE)], cwd: ROOT, env })
  for (const opened of app.windows()) watchWindow(opened)
  app.on('window', watchWindow)
  const showing = (file: string): Page | undefined => app.windows().find((opened) => opened.url().endsWith(`/${file}`))
  await expect.poll(() => [showing('index.html'), showing('banner.html')].every(Boolean), { timeout: 30_000 }).toBe(true)
  const page = showing('index.html')!
  await page.waitForSelector('.app[data-ready="true"]')
  expect(await app.evaluate(() => '__tnTest' in globalThis), 'no test handle in a real start').toBe(false)
  // Once more from the top, so that errors made while the page is read are seen too.
  await page.reload()
  await page.waitForSelector('.app[data-ready="true"]')
  await clickEmptySpace(page)
  await page.keyboard.type('swept Asia low')
  await expect(editorBody(page)).toContainText('swept Asia low')
  await page.keyboard.press('Escape')
  for (const tab of ['trades', 'news', 'q', 'notes']) {
    await page.getByTestId(`tab-${tab}`).click()
    await expect(page.getByTestId(`tab-${tab}`)).toHaveAttribute('aria-selected', 'true')
    await page.waitForTimeout(1_500)
  }
  const closed = app.waitForEvent('close', { timeout: 30_000 })
  await app.evaluate(({ app: electronApp }) => void setTimeout(() => electronApp.quit(), 10))
  await closed
  removeDataDir(dataDir)
})
