import { test, expect } from './fixtures'
import { launch, removeDataDir, setWindowSize } from './launch'
import { storedLog } from './trades-helpers'
import type { Page } from '@playwright/test'

async function snap(page: Page, name: string) {
  if (process.env.Q_LAB_SHOTS) {
    await page.evaluate(() => document.fonts.ready.then(() => true))
    await page.waitForTimeout(320)
    await page.getByTestId('q-root').screenshot({ path: process.env.Q_LAB_SHOTS + '/' + name + '.png' })
  }
}
test('Lab opens all five workspaces and steps a real blind candle at desktop and dock widths', async () => {
  const { page, app, quit, dataDir } = await launch({ args: ['--q'], size: { width: 1240, height: 940 } })
  const errors: string[] = []
  page.on('pageerror', (e) => { errors.push(e.message);console.error(e.stack) })
  const home = page.locator('.q-header').getByRole('button', { name: 'Lab', exact: true })
  const lab = page.getByTestId('q-lab')
  for (const width of [1240, 440]) {
    await setWindowSize(app, page, width, process.env.Q_LAB_SHOTS && width > 1000 ? 1250 : 900)
    await home.click()
    await expect(lab.getByText('Trading lab', { exact: true })).toBeVisible()
    await snap(page, 'lab-' + width)
    for (const name of [
      'Time Machine',
      'Session replay',
      'Similar setups',
      'What if',
      'Behavior',
      'Decisions',
      'Price history'
    ]) {
      await lab
        .locator('button')
        .filter({ has: page.getByText(name, { exact: true }) })
        .first()
        .click()
      await expect(lab.locator('h1,h2').filter({ hasText: name }).first()).toBeVisible()
      if (name === 'Time Machine') {
        await expect(lab.locator('canvas').first()).toBeAttached()
        const clock = lab.locator('.qm-time')
        const first = await clock.textContent()
        await lab.getByTitle('One source candle', { exact: true }).click()
        await expect(clock).not.toHaveText(first!)
        await lab.getByRole('button', { name: 'Ray', exact: true }).click()
        await expect(lab.getByRole('button', { name: 'Ray', exact: true })).toHaveAttribute('aria-pressed', 'true')
        await lab.getByRole('button', { name: 'Pan', exact: true }).click()
        await expect(clock).toContainText('CT')
        await expect(lab.getByLabel('Replay chart 5m', { exact: true })).toBeVisible()
        const context = lab.getByLabel('Higher timeframe')
        await context.selectOption('3600000')
        await expect(lab.getByLabel('Context chart 1h', { exact: true })).toBeVisible()
        await context.selectOption('900000')
        await expect(lab.getByLabel('Context chart 15m', { exact: true })).toBeVisible()
        if (width > 1000) {
          await lab.getByRole('button', { name: 'Show dates' }).click()
          await expect(lab.locator('.qm-controls')).toContainText(/2026-12-\d\d/)
          await expect(lab).not.toContainText('NaN')
        }
      }
      await snap(page, name.replaceAll(' ', '-') + '-' + width)
      expect.soft(await lab.evaluate((el) => el.scrollWidth - el.clientWidth), name + ' horizontal overflow').toBeLessThan(5)
      await home.click()
      await expect(lab.getByText('Trading lab', { exact: true })).toBeVisible()
    }
  }
  expect(errors).toEqual([])
  await quit()
  removeDataDir(dataDir)
})

test('ideas and price imports persist without recording fills, and a rejected CSV leaves saved prices intact', async () => {
  const { app, page, quit, dataDir } = await launch({ args: ['--q'], size: { width: 860, height: 900 } })
  const input = page.getByLabel('Message Q')
  for (const [words, receipt] of [
    ['Looking at an MNQ long on a sweep', 'Idea · MNQ long'],
    ["I'm in.", 'Entry · MNQ long'],
    ["I'm out. I was nervous.", 'Exit · MNQ long'],
    ["I'm passing.", 'Kept out of your trading results.']
  ] as const) {
    await input.fill(words)
    await input.press('Enter')
    await expect(page.locator('.q-bubble').last()).toContainText(receipt)
  }
  expect(await storedLog(app)).toHaveLength(0)
  const lab = page.getByTestId('q-lab')
  const home = page.locator('.q-header').getByRole('button', { name: 'Lab', exact: true })
  await home.click()
  await lab.getByText('Decisions · 4').click()
  await expect(lab.locator('.lab-decision')).toHaveCount(4)
  await snap(page, 'decisions')
  await home.click()
  await lab.getByText('Price history', { exact: true }).click()
  const csv =
    'time,open,high,low,close,volume,symbol\n' +
    Array.from({ length: 180 }, (_, i) =>
      [Date.UTC(2025, 0, 6, 14, 0) / 1000 + 60 * i, 5010, 5012, 5000, 5004 + (i % 5), 133, 'MNQ'].join(',')
    ).join('\n')
  const file = lab.getByLabel('Candle CSV files')
  await file.setInputFiles({ name: 'test.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) })
  await expect(lab.locator('.lab-review')).toContainText('180 bars')
  await expect(lab.locator('.lab-review')).toContainText('2025-01-06 08:00 – 2025-01-06 10:59 CT')
  await lab.getByText('Save & open Time Machine').click()
  await expect(lab.getByLabel('Main timeframe')).toBeVisible()
  await home.click()
  await lab.getByText('Price history', { exact: true }).click()
  await file.setInputFiles({ name: 'bad.csv', mimeType: 'text/csv', buffer: Buffer.from(csv.replace('MNQ', 'ES')) })
  await expect(lab.getByRole('alert')).toBeVisible()
  await quit()
  const reopened = await launch({ dataDir, args: ['--q'] })
  await reopened.page.locator('.q-header').getByRole('button', { name: 'Lab', exact: true }).click()
  await expect(reopened.page.getByTestId('q-lab')).toContainText('180 bars selected')
  await expect(reopened.page.getByTestId('q-lab')).toContainText('Decisions · 4')
  expect(await storedLog(reopened.app)).toHaveLength(0)
  await reopened.quit()
  removeDataDir(dataDir)
})

test('Q routes five local questions and leaves no trade behind', async () => {
  const { app, page, quit, dataDir } = await launch({ args: ['--q'], size: { width: 980, height: 880 } })
  const input = page.getByLabel('Message Q')
  for (const [words, panel] of [
    ['Open Time Machine', 'Time Machine'],
    ['Have I taken this MNQ long setup before?', 'Similar setups'],
    ['Show my session replay', 'Session replay'],
    ['What if I never moved my stop to breakeven?', 'What if'],
    ['How often was my direction right but my entry wrong?', 'Behavior']
  ] as const) {
    await input.fill(words)
    await input.press('Enter')
    const button = page.locator('.q-line:not(.you)').last().getByRole('button', { name: panel, exact: true })
    await expect(button, words).toBeVisible()
    await button.click()
    await expect(page.getByTestId('q-lab').locator('h1,h2').filter({ hasText: panel }).first()).toBeVisible()
    await page.locator('.q-header').getByRole('button', { name: 'Log', exact: true }).click()
  }
  expect(await storedLog(app)).toHaveLength(0)
  await quit()
  removeDataDir(dataDir)
})
