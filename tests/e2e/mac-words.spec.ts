/**
 * The window as a Mac shows it, looked at here: with the computer's name in the page changed, no
 * line names a key, a place or a system he does not have there, and Undo in the Mac's menu bar is
 * the note's own.
 */
import type { Page } from '@playwright/test'
import { expect, test } from './fixtures'
import { clickEmptySpace, editorBody, focusView } from './helpers'
import { launch } from './launch'

const wrong = (page: Page): Promise<string[]> =>
  page.evaluate(() => {
    const said = [document.body.innerText, ...Array.from(document.querySelectorAll('[title], [aria-label], [placeholder]'), (item) => ['title', 'aria-label', 'placeholder'].map((name) => item.getAttribute(name) ?? '').join('\n'))]
    return [...new Set(said.join('\n').split('\n').filter((line) => /Ctrl|Windows|AltGr|\btray\b|\bPC\b/.test(line)))]
  })

test('on a Mac no line names Ctrl, Windows, the tray or a PC; the menu bar’s Undo and Redo are the note’s own', async () => {
  const { app, page, quit } = await launch({ size: { width: 1000, height: 900 } })
  await page.addInitScript(() => Object.defineProperty(Navigator.prototype, 'platform', { get: () => 'MacIntel' }))
  await page.reload()
  await page.waitForSelector('.app[data-ready="true"]')
  expect.soft(await wrong(page)).toEqual([])
  await expect(page.getByTestId('tab-notes')).toHaveAttribute('title', /⌘1/)

  await clickEmptySpace(page)
  await expect(focusView(page)).toBeVisible()
  await page.keyboard.type('swept the low')
  expect.soft(await wrong(page)).toEqual([])
  const fromMenu = (command: string): Promise<void> =>
    app.evaluate((_, command) => (globalThis as unknown as { __tnTest: { windows: { send: (name: string, value: object) => void } } }).__tnTest.windows.send('menu-edit', { command }), command)
  await fromMenu('undo')
  await expect(editorBody(page)).not.toHaveText('swept the low')
  await fromMenu('redo')
  await expect(editorBody(page)).toHaveText('swept the low')
  // The title is an ordinary field: there it is the field's own.
  await page.locator('.focus-title').click()
  await page.keyboard.type('Monday')
  await fromMenu('undo')
  await expect(page.locator('.focus-title')).not.toHaveValue('Monday')
  await expect(editorBody(page)).toHaveText('swept the low')
  await page.keyboard.press('Escape')

  for (const tab of ['trades', 'news', 'q', 'notes']) {
    await page.getByTestId(`tab-${tab}`).click()
    await expect(page.getByTestId(`tab-${tab}`)).toHaveAttribute('aria-selected', 'true')
    await page.waitForTimeout(400)
    expect.soft(await wrong(page), tab).toEqual([])
    if (tab === 'q') await expect(page.getByRole('button', { name: /microphone|listen|dictat/i })).toHaveCount(0)
  }
  await page.getByTestId('gear').click()
  expect.soft(await wrong(page), 'gear').toEqual([])
  await page.getByRole('menu').getByText('Settings', { exact: true }).click()
  await expect(page.getByText('Open when I log in')).toBeVisible()
  expect.soft(await wrong(page), 'settings').toEqual([])
  await quit()
})
