/** "Copied" is said only once the clipboard has taken the words: Windows refuses while another program holds it. */
import { expect, test } from './fixtures'
import { launch, removeDataDir, type Launched } from './launch'

let ctx: Launched
test.beforeEach(async () => {
  ctx = await launch({ size: { width: 960, height: 1000 } })
})
test.afterEach(async () => {
  await ctx.quit()
  removeDataDir(ctx.dataDir)
})

test('a contract count the clipboard refused is not called copied; the calculator stays with its numbers', async () => {
  const { app, page } = ctx
  await app.evaluate(async ({ clipboard }) => {
    await clipboard.writeText('3')
    ;(clipboard as { writeText: (text: string) => Promise<void> }).writeText = () => Promise.reject(new Error('The clipboard is in use.'))
  })
  await app.evaluate(() => (globalThis as unknown as { __tnTest: { shortcuts: { trigger: (id: string) => boolean } } }).__tnTest.shortcuts.trigger('risk'))
  const panel = page.getByTestId('risk-panel')
  await expect(panel.getByTestId('risk-dollars')).toBeFocused()
  await page.keyboard.type('100')
  await page.keyboard.press('Tab')
  await page.keyboard.type('2')
  await expect(panel.getByTestId('risk-contracts')).toHaveText('10 contracts')
  await page.keyboard.press('Enter')
  await expect(page.locator('.toast').filter({ hasText: 'could not be copied' })).toBeVisible()
  await expect(page.locator('.toast').filter({ hasText: '10 contracts copied' })).toHaveCount(0)
  await expect(panel).toBeVisible()
  expect(await app.evaluate(({ clipboard }) => clipboard.readText())).toBe('3')
})
