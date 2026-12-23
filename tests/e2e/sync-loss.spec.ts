/** LOSS: a proof, not yet mended. What the window says has to wait does not wait (engine.ts compares bare ids with 'entry/<id>'). */
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Page } from '@playwright/test'
import { writeNote } from './helpers'
import { expect, test } from './fixtures'
import { launch } from './launch'
import { blankEntry, openTrades, seedJournal, storedEntries, storedTrash } from './trades-helpers'

test('the words the other wrote on a trade stay when he goes on in the box he has open on it', async () => {
  test.setTimeout(120_000)
  const cloud = mkdtempSync(join(tmpdir(), 'tn-cloud-'))
  const computer = () => launch({ size: { width: 800, height: 900 }, env: { TRADING_NOTES_SYNC_PLACES: `OneDrive=${cloud}`, TRADING_NOTES_SYNC_EVERY: '700' } })
  const [one, two] = [await computer(), await computer()]
  const on = async (page: Page): Promise<void> => {
    await page.getByTestId('gear').click()
    await page.getByRole('menuitem', { name: 'Sync computers' }).click()
    await page.getByTestId('sync').getByRole('button', { name: /Use OneDrive|Bring them here/ }).click()
    await expect(page.getByTestId('sync-status')).not.toHaveText('')
    await page.getByTestId('sync').getByRole('button', { name: 'Close' }).click()
  }
  await writeNote(one.page, ['something'])
  await seedJournal(one.app, [blankEntry({ rawText: 'long from the low' })])
  await on(one.page)
  await one.page.waitForTimeout(4000)
  await on(two.page)
  const words = async (which: typeof one): Promise<string> => (await storedEntries(which.app))[0]?.data.rawText ?? ''
  await expect.poll(() => words(two), { timeout: 25_000 }).toBe('long from the low')
  const box = async (page: Page) => {
    await openTrades(page)
    await page.getByTestId('log-row').first().click()
    await page.getByTestId('entry-page').getByRole('button', { name: 'Edit' }).first().click()
    return page.getByTestId('entry-words-input')
  }
  const his = await box(two.page)
  await two.page.keyboard.press('Control+End')
  await two.page.keyboard.type(', the Mac wrote this')
  await expect.poll(() => words(one), { timeout: 25_000 }).toBe('long from the low, the Mac wrote this')
  // He looks at his chart, the caret still in the box; on the PC he adds to it.
  await box(one.page)
  await one.page.keyboard.press('Control+End')
  await one.page.keyboard.type(', the PC wrote that')
  await one.page.keyboard.press('Escape')
  await expect.poll(() => words(one)).toContain('the PC wrote that')
  await two.page.waitForTimeout(8000)
  console.log('while the caret is in the box, the Mac has stored:', await words(two), '| box:', await his.inputValue())
  await two.page.keyboard.type(' and went on')
  await two.page.keyboard.press('Escape')
  await two.page.waitForTimeout(12_000)
  for (const c of [one, two]) {
    console.log(JSON.stringify({ words: await words(c), trash: (await storedTrash(c.app)).map((item) => item.snippet) }))
  }
  for (const c of [one, two]) expect([await words(c), ...(await storedTrash(c.app)).map((item) => item.snippet)].join(' | ')).toContain('the PC wrote that')
  await one.quit()
  await two.quit()
  rmSync(cloud, { recursive: true, force: true })
})
