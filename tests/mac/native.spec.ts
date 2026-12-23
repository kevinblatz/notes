/** What only a Mac has: its menu bar, the Dock, and the keyboard going back to the program he was in. */
import { spawnSync } from 'node:child_process'
import type { ElectronApplication } from '@playwright/test'
import { expect, test } from '../e2e/fixtures'
import { clickEmptySpace, editorBody, focusView } from '../e2e/helpers'
import { launch, type Launched } from '../e2e/launch'

let ctx: Launched
test.beforeEach(async () => {
  ctx = await launch({ size: { width: 700, height: 600 } })
})
test.afterEach(() => ctx.quit())

const choose = (app: ElectronApplication, menu: string, item: string): Promise<void> =>
  app.evaluate(({ Menu }, [menu, item]) => {
    const row = Menu.getApplicationMenu()!.items.find((entry) => entry.label === menu)!.submenu!.items.find((entry) => entry.label === item)!
    row.click()
  }, [menu, item] as const)
const shown = (app: ElectronApplication): Promise<boolean> => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.isVisible())
const typing = (app: ElectronApplication): Promise<boolean> => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.isFocused())
const toggle = (app: ElectronApplication): Promise<void> => app.evaluate(() => (globalThis as unknown as { __tnTest: { windows: { toggle: () => void } } }).__tnTest.windows.toggle())
/** The program in front, as macOS has it. */
const inFront = (): string => spawnSync('sh', ['-c', 'lsappinfo info -only name "$(lsappinfo front)"'], { encoding: 'utf8' }).stdout

test('its menu bar: Undo and Redo are the note’s own, Hide Notes puts them away, a click in the Dock brings them back', async () => {
  const { app, page } = ctx
  const menu = await app.evaluate(({ Menu }) => Menu.getApplicationMenu()!.items.map((entry) => [entry.label, entry.submenu!.items.map((item) => item.role ?? '')] as const))
  expect(menu.map(([label]) => label).slice(1)).toEqual(['Edit', 'Window'])
  expect(menu.flatMap(([, roles]) => roles).filter((role) => /reload|devtools/i.test(role))).toEqual([])

  await clickEmptySpace(page)
  await page.keyboard.type('swept the low')
  await expect(editorBody(page)).toHaveText('swept the low')
  await choose(app, 'Edit', 'Undo')
  await expect(editorBody(page)).not.toHaveText('swept the low')
  await choose(app, 'Edit', 'Redo')
  await expect(editorBody(page)).toHaveText('swept the low')

  await choose(app, 'Window', 'Hide Notes')
  await expect.poll(() => shown(app)).toBe(false)
  await app.evaluate(({ app: electronApp }) => void electronApp.emit('activate', {}, false))
  await expect.poll(() => shown(app)).toBe(true)
  await expect(focusView(page)).toBeVisible()
  expect(await app.evaluate(({ app: electronApp }) => electronApp.dock!.isVisible())).toBe(true)
})

test('over every desktop and above the others, with the keyboard while it is up and back to the program he was in when it goes', async () => {
  const { app } = ctx
  expect(await app.evaluate(({ BrowserWindow }) => [BrowserWindow.getAllWindows()[0]!.isVisibleOnAllWorkspaces(), BrowserWindow.getAllWindows()[0]!.isAlwaysOnTop()])).toEqual([true, true])
  await toggle(app)
  await expect.poll(() => shown(app)).toBe(false)

  /** For the log: who is in front, and whether macOS counts this app as the active one. */
  const say = async (step: string): Promise<void> => console.log(`${step}: ${inFront().trim()}, active ${await app.evaluate(({ app: electronApp }) => electronApp.isActive())}`)
  await say('hidden for the first time')
  spawnSync('open', ['-a', 'Calculator'])
  try {
    await expect.poll(inFront).toContain('Calculator')
    // A program he is in has a window up.
    await app.evaluate(() => new Promise((done) => setTimeout(done, 3000)))
    await say('Calculator open')
    await toggle(app)
    await expect.poll(() => shown(app)).toBe(true)
    await expect.poll(() => typing(app)).toBe(true)
    await say('notes up')
    await toggle(app)
    await expect.poll(() => shown(app)).toBe(false)
    await say('notes gone')
    await expect.poll(inFront).toContain('Calculator')

    // Also when he came by the Dock, which puts the app itself in front.
    await toggle(app)
    await app.evaluate(({ app: electronApp }) => electronApp.focus({ steal: true }))
    await expect.poll(() => app.evaluate(({ app: electronApp }) => electronApp.isActive())).toBe(true)
    await toggle(app)
    await expect.poll(() => shown(app)).toBe(false)
    await expect.poll(inFront).toContain('Calculator')
  } finally {
    spawnSync('killall', ['Calculator'])
  }
})
