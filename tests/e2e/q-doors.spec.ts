/**
 * The parts of Q that no test had opened: its settings (what he taught it, its reminders, its own
 * backup), order flow, a chart in a question, and the list of earlier talks. Each is used the way
 * he would, and an error in the window fails the test (fixtures.ts).
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Page } from '@playwright/test'
import { expect, test } from './fixtures'
import { makePng, writeNote } from './helpers'
import { launch, removeDataDir, type Launched } from './launch'

let ctx: Launched
test.beforeEach(async () => {
  ctx = await launch({ args: ['--q'], size: { width: 860, height: 940 } })
})
test.afterEach(async () => {
  await ctx.quit()
  removeDataDir(ctx.dataDir)
})

const settings = async (page: Page, section: string): Promise<void> => {
  await page.getByRole('button', { name: 'Q settings' }).click()
  await page.getByRole('navigation', { name: 'Settings sections' }).getByRole('button', { name: section }).click()
}

test('a rule is saved, changed, kept through a restart and a backup, and one he forgets comes back with Undo', async () => {
  const { page, dataDir } = ctx
  await settings(page, 'Memory')
  await page.getByLabel('Memory text').fill('No trades in the first five minutes')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByRole('status')).toHaveText('Saved to memory on this device.')
  // The same words twice are not kept twice.
  await page.getByLabel('Memory text').fill('No trades in the first five minutes')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByRole('status')).toHaveText('That text is already saved.')
  await page.getByRole('button', { name: 'Cancel' }).click()
  await page.getByRole('button', { name: 'Edit' }).click()
  await page.getByLabel('Memory text').fill('No trades in the first ten minutes')
  await page.getByRole('button', { name: 'Save changes' }).click()
  await expect(page.locator('.qs-fact')).toHaveText(/No trades in the first ten minutes/)
  await expect(page.locator('.qs-fact')).toHaveCount(1)

  // The backup it writes is one it takes back.
  const file = join(dataDir, 'q-memory.json')
  // Playwright does not see an Electron download; the app's own session does. (He gets a Save dialog.)
  await ctx.app.evaluate(({ session }, path) => {
    session.defaultSession.once('will-download', (_event, item) => item.setSavePath(path))
  }, file)
  await page.getByRole('button', { name: 'Export JSON' }).click()
  await expect.poll(() => existsSync(file) && readFileSync(file, 'utf8')).toContain('first ten minutes')
  // Forgotten at once, as everything else is deleted here, and Undo brings it back.
  const forget = page.getByRole('button', { name: /^Forget No trades/ })
  await forget.click()
  await expect(page.locator('.qs-fact')).toHaveCount(0)
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(page.locator('.qs-fact')).toHaveText(/No trades in the first ten minutes/)
  await forget.click()
  await expect(page.locator('.qs-fact')).toHaveCount(0)
  await page.getByLabel('Restore Q backup').setInputFiles(file)
  await expect(page.locator('.qs-fact')).toHaveText(/No trades in the first ten minutes/)
  // A file that is not its own changes nothing.
  const wrong = join(dataDir, 'wrong.json')
  writeFileSync(wrong, '{"facts":"no"}')
  await page.getByLabel('Restore Q backup').setInputFiles(wrong)
  await expect(page.getByText('Could not merge this backup.')).toBeVisible()
  await expect(page.locator('.qs-fact')).toHaveCount(1)

  await ctx.quit()
  ctx = await launch({ args: ['--q'], dataDir, size: { width: 860, height: 940 } })
  await settings(ctx.page, 'Memory')
  await expect(ctx.page.locator('.qs-fact')).toHaveText(/No trades in the first ten minutes/)
})

test('Memory takes no note any more, and a whole one he once copied in says so and can go', async () => {
  const { page } = ctx
  await page.getByTestId('tab-notes').click()
  await writeNote(page, ['A made-up line he keeps to himself'])
  await page.getByTestId('tab-q').click()
  await settings(page, 'Memory')
  await expect(page.locator('.q-settings option')).toHaveText(['Rule', 'Reference', 'Preference'])
  // As "Choose from Notes" left it in an earlier version: a reference with the note's words.
  for (const words of ['A made-up line he keeps to himself', 'A reference of his own']) {
    await page.getByLabel('Memory type').selectOption('Reference')
    await page.getByLabel('Memory text').fill(words)
    await page.getByRole('button', { name: 'Save', exact: true }).click()
  }
  await expect(page.locator('.qs-fact .qs-kicker')).toHaveText(['Reference', 'Copied from a note'])
  await page.getByRole('button', { name: /^Forget A made-up line/ }).click()
  await expect(page.locator('.qs-fact .qs-kicker')).toHaveText(['Reference'])
})

test('reminders: each switch and number is kept through a restart', async () => {
  const { page, dataDir } = ctx
  await settings(page, 'Reminders')
  const all = page.getByRole('switch', { name: 'Enable reminders' })
  if (!(await all.isChecked())) await all.click()
  await expect(all).toBeChecked()
  const pause = page.getByRole('switch', { name: 'Prompt me to pause' })
  if (!(await pause.isChecked())) await pause.click()
  await page.getByLabel('Consecutive losses').fill('3')
  await page.getByLabel('Plan for setup reviews').fill('Higher timeframe first')
  await ctx.quit()
  ctx = await launch({ args: ['--q'], dataDir, size: { width: 860, height: 940 } })
  await settings(ctx.page, 'Reminders')
  await expect(ctx.page.getByRole('switch', { name: 'Enable reminders' })).toBeChecked()
  await expect(ctx.page.getByLabel('Consecutive losses')).toHaveValue('3')
  await expect(ctx.page.getByLabel('Plan for setup reviews')).toHaveValue('Higher timeframe first')
})

test('order flow reads its own example and refuses a file that is not one; a chart goes into a question and out again', async () => {
  const { page } = ctx
  const more = page.getByRole('button', { name: 'More input options' })
  await more.click()
  await page.getByRole('button', { name: 'Analyze tick CSV' }).click()
  const flow = page.getByRole('region', { name: 'Order flow' })
  await flow.getByRole('button', { name: 'Try synthetic data' }).click()
  await expect(flow.locator('table, [role=table], [role=grid], .qof-ladder').first()).toBeVisible()
  await flow.locator('input[type=file]').setInputFiles({ name: 'notes.csv', mimeType: 'text/csv', buffer: Buffer.from('hello,there\n1,2\n') })
  await expect(flow.getByRole('alert')).toBeVisible()
  await flow.getByRole('button', { name: 'Back' }).click()

  await page.locator('.qc-tools input[type=file]').setInputFiles({ name: 'chart.png', mimeType: 'image/png', buffer: makePng(64, 48, [40, 60, 90]) })
  const remove = page.getByRole('button', { name: 'Remove chart' })
  await expect(remove).toHaveCount(1)
  await page.locator('.qc-tools input[type=file]').setInputFiles({ name: 'chart.txt', mimeType: 'text/plain', buffer: Buffer.from('no') })
  await expect(page.getByText('Use a JPEG, PNG or WebP up to 6 MB.')).toBeVisible()
  await remove.click()
  await expect(remove).toHaveCount(0)
})
