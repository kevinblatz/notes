import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test, expect } from './fixtures'
import { freshDataDir, launch, removeDataDir, setWindowSize } from './launch'
import { storedLog } from './trades-helpers'
import type { Page } from '@playwright/test'

async function snap(page: Page, name: string) {
  if (process.env.Q_SHOTS) await page.screenshot({ path: process.env.Q_SHOTS + '/' + name + '.png' })
}
test('Q preserves a trade, its follow-up and memory across restart without an AI key', async () => {
  const { app, page, quit, dataDir } = await launch({ args: ['--q'], size: { width: 760, height: 920 } })
  const error: string[] = []
  page.on('pageerror', (e) => error.push(e.message))
  const input = page.getByRole('textbox', { name: 'Message Q' })
  await expect(input).toBeVisible()
  await page.evaluate(() => document.fonts.ready.then(() => true))
  await snap(page, 'coach')
  await setWindowSize(app, page, 430, 740)
  await snap(page, 'narrow')
  await input.fill('Log this trade. Long MES after the London sweep. I felt rushed.')
  await input.press('Enter')
  // His words are no fill: said only until the copier's file confirms it.
  await expect(page.locator('.q-bubble').last()).toContainText('Saved in Trades as said only')
  await snap(page, 'tradelog')
  await page.getByRole('button', { name: 'Add to trade', exact: true }).click()
  await input.fill('My planned stop was under the prior swing.')
  await input.press('Enter')
  await expect(page.locator('.q-bubble').last()).toContainText('same trade')
  await input.fill('Remember that I wait for a retest.')
  await input.press('Enter')
  await expect(page.locator('.q-bubble').last()).toContainText('Saved on this device')
  await input.fill('Have I taken a similar trade?')
  await input.press('Enter')
  await expect(page.locator('.q-bubble').last()).toContainText('trades with results yet')
  await page.getByRole('button', { name: 'View trade' }).first().click()
  await expect(page.locator('.app')).toHaveAttribute('data-tab', 'trades')
  await expect(page.getByText(/My planned stop/).first()).toBeVisible()
  expect(error).toEqual([])
  await quit()
  const reopened = await launch({ dataDir, args: ['--q'] })
  await expect(reopened.page.locator('.q-bubble').last()).toContainText('trades with results yet')
  await reopened.page.locator('#q-input').fill('What are my rules?')
  await reopened.page.locator('#q-input').press('Enter')
  await expect(reopened.page.locator('.q-bubble').last()).toContainText('I wait for a retest')
  await reopened.quit()
  removeDataDir(dataDir)
})

test('Q logs typed instructions in the journal and Undo removes only the latest trade', async () => {
  const { app, page, quit, dataDir } = await launch({ args: ['--q'], size: { width: 760, height: 920 } })
  const root = page.getByTestId('q-root')
  const input = root.getByRole('textbox', { name: 'Message Q' })
  const notes = async () => (await storedLog(app)).map((entry) => entry.data.rawText)
  const first = 'Long MES after the London sweep. Stop below the low.'
  const second = 'Short NQ after the opening range retest. Stop above the high.'
  await input.fill('Log this trade. ' + first)
  await input.press('Enter')
  await expect(root.locator('.q-bubble').last()).toContainText('Saved in Trades as said only')
  await expect.poll(notes).toEqual([first])
  await input.fill('Log this trade. ' + second)
  await input.press('Enter')
  await expect.poll(notes).toEqual([first, second])

  const undo = root.getByRole('button', { name: 'Undo', exact: true })
  await expect(undo).toHaveCount(1)
  await undo.click()
  await expect.poll(notes).toEqual([first])
  await expect(root.locator('.q-bubble').last()).toContainText('Removed this change from Trades.')
  await expect(undo).toHaveCount(0)
  await quit()
  removeDataDir(dataDir)
})

test('Q shows a long list of rules in part, says how many more there are, and shows them all on one click', async () => {
  const { page, quit, dataDir } = await launch({ args: ['--q'], size: { width: 430, height: 740 } })
  const input = page.getByRole('textbox', { name: 'Message Q' })
  const last = page.locator('.q-bubble').last()
  const rules = ['the 5m close', 'a retest', 'the second push', 'the news to pass', 'a clean swing', 'the first candle', 'my alarm', 'a wide enough stop', 'the lunch hour to end', 'one good reason', 'a full bar', 'the open to settle']
  for (const [n, rule] of rules.entries()) {
    await input.fill(`Remember that I wait for ${rule}`)
    await input.press('Enter')
    await expect(page.locator('.q-bubble')).toHaveCount(2 * (n + 1))
    await expect(last).toContainText('Saved on this device')
  }
  await input.fill('What are my rules?')
  await input.press('Enter')
  const more = page.locator('.q-line').last().getByRole('button', { name: 'Show 4 more', exact: true })
  await expect(more).toBeVisible()
  // Newest or oldest first: eight of them are there, and four are not.
  const shown = async (): Promise<number> => (await last.innerText()).split('\n').filter((line) => rules.some((rule) => line.includes(rule))).length
  expect(await shown()).toBe(8)
  await more.click()
  await expect(more).toHaveCount(0)
  expect(await shown()).toBe(12)
  await quit()
  removeDataDir(dataDir)
})

test('Q never asks for an API key: no cloud engine, key field or cloud voice', async () => {
  const { page, quit, dataDir } = await launch({ args: ['--q'], size: { width: 760, height: 900 } })
  const root = page.getByTestId('q-root')
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await expect(root.getByTitle('AI and privacy')).toContainText('Local')
  await root.getByTitle('AI and privacy').click()
  // The AI on this PC is all there is, and it finds itself: a line and a switch, nothing to type or to choose.
  const card = root.locator('.q-provider')
  await expect(card.getByRole('switch', { name: 'Local AI' })).toBeChecked()
  await expect(card).toContainText('Local AI: not on this PC yet')
  await expect(card).toContainText('It runs on this PC, free, and nothing is sent anywhere.')
  await expect(card.locator('input:not([type=checkbox]), select')).toHaveCount(0)
  await expect(root.locator('.q-settings')).not.toContainText(/openai|ollama|api key/i)
  await snap(page, 'ai')
  await root.getByRole('button', { name: 'Voice', exact: true }).click()
  await expect(root.getByRole('switch', { name: 'Read answers aloud' })).not.toBeChecked()
  await expect(root.locator('.q-settings')).not.toContainText(/openai|kokoro|george|port/i)
  // Asked directly, the app's own bridge refuses OpenAI and any key.
  const refused = await page.evaluate(async () => {
    const bridge = (window as unknown as { qAi: { configure: (settings: unknown) => Promise<unknown> } }).qAi
    const results: string[] = []
    for (const settings of [{ provider: 'openai', model: 'gpt-4.1-mini' }, { provider: 'off', model: '', key: 'sk-' + 'x'.repeat(20) }]) {
      try {
        await bridge.configure(settings)
        results.push('saved')
      } catch (error) {
        results.push(String((error as Error).message))
      }
    }
    return results
  })
  expect(refused).toEqual([expect.stringContaining('no API key'), expect.stringContaining('no API key')])
  expect(errors).toEqual([])
  await quit()
  removeDataDir(dataDir)
})

test('the app as it is built has no way to a cloud model, whatever is set on the PC', async () => {
  // A profile 0.8.1 left with OpenAI chosen and its key saved, and the developer setting on: neither turns anything on.
  const dataDir = freshDataDir()
  writeFileSync(join(dataDir, 'q-provider.json'), JSON.stringify({ provider: 'openai', model: 'gpt-4.1-mini', encrypted: Buffer.from('opaque bytes').toString('base64') }))
  const { app, page, quit } = await launch({ dataDir, args: ['--q'], size: { width: 760, height: 900 }, env: { TRADING_NOTES_Q_OPENAI: '1' } })
  const root = page.getByTestId('q-root')
  await root.getByTitle('AI and privacy').click()
  await expect(root.locator('.q-provider').getByRole('switch', { name: 'Local AI' })).toBeVisible()
  await expect(root.locator('.q-cloud, input[type=password]')).toHaveCount(0)
  const refused = await page.evaluate(async () => {
    const { qAi, tn } = window as unknown as {
      qAi: Record<'configure' | 'ask', (input: unknown) => Promise<unknown>>
      tn: { qSpeak: (voice: string, text: string) => Promise<unknown> }
    }
    const said = (answer: Promise<unknown>): Promise<string> => answer.then(() => 'done', (error: Error) => error.message)
    return [
      await said(qAi.configure({ provider: 'openai', model: 'gpt-4.1-mini', key: 'sk-' + 'x'.repeat(20) })),
      await said(qAi.ask({ question: 'What do you see?', context: 'long at 6104', images: [] })),
      await said(tn.qSpeak('onyx', 'Target reached.'))
    ]
  })
  expect(refused).toEqual([expect.stringContaining('no API key'), expect.stringContaining('Select a provider'), expect.stringContaining('needed a paid cloud service')])
  // Not only refused: the code of the app names no such place at all.
  const code = join(await app.evaluate(({ app: electron }) => electron.getAppPath()), 'out', 'main')
  const scripts = readdirSync(code, { recursive: true, encoding: 'utf8' }).filter((name) => name.endsWith('.js'))
  expect(scripts.length).toBeGreaterThan(0)
  for (const name of scripts) expect(readFileSync(join(code, name), 'utf8')).not.toMatch(/openai\.com|Authorization/)
  await quit()
  removeDataDir(dataDir)
})

test('a key an earlier version saved is said plainly, never used, and Remove takes it off this PC', async () => {
  // A profile 0.8.1 left with OpenAI chosen and its key saved (made-up bytes).
  const dataDir = freshDataDir()
  const file = join(dataDir, 'q-provider.json')
  writeFileSync(file, JSON.stringify({ provider: 'openai', model: 'gpt-4.1-mini', encrypted: Buffer.from('opaque bytes').toString('base64') }))
  const { page, quit } = await launch({ dataDir, args: ['--q'], size: { width: 760, height: 900 } })
  const root = page.getByTestId('q-root')
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await root.getByTitle('AI and privacy').click()
  await expect(root.locator('.q-provider')).toContainText('Local AI: off')
  const line = root.getByTestId('q-leftover-key')
  await expect(line).toContainText('A key from an earlier version is still saved, encrypted, on this PC. Q never uses it.')
  await line.getByRole('button', { name: 'Remove it', exact: true }).click()
  await expect(line).toHaveCount(0)
  await expect(root.locator('.q-provider')).toContainText('Saved key removed.')
  expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({ provider: 'off', model: '', encrypted: '' })
  expect(errors).toEqual([])
  await quit()
  removeDataDir(dataDir)
})

test('Q remembers whether to listen on open independently of the reply voice', async () => {
  const { page, quit, dataDir } = await launch({ args: ['--q'], size: { width: 760, height: 900 } })
  const root = page.getByTestId('q-root')
  const voices = root.getByRole('button', { name: 'Voices', exact: true })
  const listen = root.getByRole('switch', { name: 'Listen when I open Q', exact: true })
  const back = root.getByRole('button', { name: 'Back to Q' })
  await voices.click()
  await expect(listen).toBeChecked()
  await listen.click()
  await expect(listen).not.toBeChecked()
  await back.click()
  await voices.click()
  await expect(listen).not.toBeChecked()
  await listen.click()
  await back.click()
  await voices.click()
  await expect(listen).toBeChecked()
  await expect(root.getByRole('switch', { name: 'Read answers aloud' })).not.toBeChecked()
  await quit()
  removeDataDir(dataDir)
})

test('Q auditions play locally, history opens and Classroom pauses for the learner', async () => {
  const { app, page, quit, dataDir } = await launch({ args: ['--q'], size: { width: 760, height: 900 } })
  // The five OpenAI voices are offered only in a developer's own run (no API key otherwise), and the
  // app as it is built has no such setting. This test plays all six bundled auditions, so the page
  // is told that it is one, and that George answers on this PC.
  await app.evaluate(({ ipcMain }) => {
    ipcMain.removeHandler('q:status')
    ipcMain.removeHandler('q:george')
    ipcMain.handle('q:george', () => ({ ok: true, value: true }))
    ipcMain.handle('q:status', () => ({ ok: true, value: { provider: 'off', model: '', hasKey: false, canTranscribe: false, cloud: true, storedKey: false } }))
  })
  // Only the app's own recordings: a PC with Windows has voices of its own in the list too.
  await page.addInitScript(() => {
    window.speechSynthesis.getVoices = () => []
  })
  await page.reload()
  await page.getByTestId('tab-q').click()
  const root = page.getByTestId('q-root')
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (msg) => {
    if (msg.text().includes('Content Security Policy')) errors.push(msg.text())
  })
  await root.getByRole('button', { name: 'Voices', exact: true }).click()
  // Off until he turns it on, and only then there is a voice to pick.
  const aloud = root.getByRole('switch', { name: 'Read answers aloud' })
  await expect(aloud).not.toBeChecked()
  await expect(root.locator('.q-voices select')).toHaveCount(0)
  await aloud.click()
  const pick = root.getByRole('combobox', { name: 'Voice' })
  await expect(pick.getByRole('option')).toHaveText([
    'George · British English',
    ...['Fable', 'Onyx', 'Echo', 'Ash', 'Nova'].map((name) => name + ' · OpenAI')
  ])
  await snap(page, 'voices')
  for (const { value } of await pick.getByRole('option').evaluateAll((options) => (options as HTMLOptionElement[]).map(({ value }) => ({ value })))) {
    await pick.selectOption(value)
    await root.getByRole('button', { name: 'Play', exact: true }).click()
    await root.getByRole('button', { name: 'Stop', exact: true }).click()
    await expect(root.getByRole('button', { name: 'Play', exact: true })).toBeVisible()
  }
  await expect(root.locator('.q-voices [role=alert]')).toHaveCount(0)
  await root.getByRole('button', { name: 'Learn', exact: true }).click()
  await expect(page.locator('.ql-feature')).toBeVisible()
  await snap(page, 'classroom')
  await root.getByRole('searchbox').fill('rejection blocks')
  await page.locator('.ql-row').first().click()
  await expect(page.locator('.ql-summary')).toBeVisible()
  // One tap: the same in plain words with an example, right there. With no AI on this PC there is nobody to discuss it with.
  await page.getByRole('button', { name: 'Explain more simply' }).click()
  await expect(page.locator('.ql-simply')).toContainText('A long wick shows prices the market tried and gave back.')
  await expect(page.locator('.ql-simply li').nth(1)).toHaveText('The wick above its body, 5010.00 to 5020.00: 10 points. That is the rejection block.')
  await expect(page.getByRole('button', { name: 'Explain more simply' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Discuss with Q' })).toHaveCount(0)
  await snap(page, 'lesson')
  await expect(page.locator('.ql-source')).toContainText('innercircletrader.net')
  await expect(page.locator('.ql-source button')).toHaveAttribute(
    'title',
    /https:\/\/innercircletrader.net\/tutorials\/ict-rejection-block/
  )
  await page
    .getByText(/I understand/)
    .first()
    .click()
  await expect(page.locator('.q-learn')).toContainText('Test it on another session')
  await snap(page, 'practice')
  await root.getByRole('button', { name: 'Stats', exact: true }).click()
  await expect(page.locator('.qi').first()).toBeVisible()
  await snap(page, 'insights')
  await page.locator('.q-logo').click()
  await page.getByRole('button', { name: 'More input options' }).click()
  await page.getByText('Analyze tick CSV').click()
  await expect(root).toContainText('CSV')
  await snap(page, 'profiles')
  expect(errors).toEqual([])
  await quit()
  removeDataDir(dataDir)
})

test('Q links directly to full external examples, keeps study notes and checks CSV levels offline', async () => {
  const { page, quit, dataDir } = await launch({ args: ['--q'], size: { width: 760, height: 950 } })
  const root = page.getByTestId('q-root')
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await root.getByRole('button', { name: 'Learn', exact: true }).click()
  await page.locator('.ql-feature').click()
  await expect(root).toContainText('Read the bigger move')
  await expect(root.locator('.ql-tv button').first()).toHaveAttribute('title', /MES1%21&interval=60/)
  await page.getByLabel('TradingView instrument').selectOption('MNQ')
  await expect(root.locator('.ql-tv button').first()).toHaveAttribute('title', /MNQ1%21&interval=60/)
  await expect(root.locator('.q-learn').locator('svg:not(.lucide), canvas, img')).toHaveCount(0)
  await snap(page, 'direction')
  await page.locator('.ql-observe textarea').fill('Mark the untouched high first.')
  await page.getByText(/Next · Choose two/).click()
  await expect(root.locator('.ql-tv button').first()).toHaveAttribute('title', /MNQ1%21&interval=15/)
  await page.getByRole('button', { name: 'Back', exact: true }).click()
  await expect(page.locator('.ql-observe textarea')).toHaveValue('Mark the untouched high first.')
  await page.getByText('All topics').click()
  await root.getByRole('searchbox').fill('footprint charts')
  await page.locator('.ql-row').first().click()
  await expect(page.locator('.ql-source')).toBeVisible()
  await snap(page, 'footprint')
  await page.locator('.q-logo').click()
  await page.getByRole('button', { name: 'More input options' }).click()
  await page.getByText('Check candle CSV').click()
  await page.getByLabel('Practice example').selectOption('gap')
  await expect(root.locator('.qcr-jump')).toBeVisible()
  await snap(page, 'candles')
  await page.getByText('Ask Q about this').click()
  await expect(root).toContainText('Candle analysis attached')
  // A quick stats shortcut must never send an attached chart or replace an unsent draft.
  await expect(root.getByRole('button', { name: 'By the hour' })).toBeDisabled()
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await expect(page.locator('.q-bubble').last()).toContainText('Candle review')
  const box = page.locator('#q-input')
  const told = await page.locator('.q-line').count()
  await box.fill('What stands out in my trading history?')
  await box.press('Enter')
  await expect(page.locator('.q-line')).toHaveCount(told + 2)
  await expect(page.locator('.q-bubble').last()).toContainText('There’s no trade in your journal yet.')
  await box.fill('What if I stopped after two losses?')
  await box.press('Enter')
  await expect(page.locator('.q-line')).toHaveCount(told + 4)
  await expect(page.locator('.q-bubble').last()).toContainText('There’s no trade in your journal yet.')
  await box.fill('Log trade -2R, I chased')
  await box.press('Enter')
  await expect(page.locator('.q-line.you .q-bubble').last()).toHaveText('-2R, I chased')
  await box.fill('Explain order blocks')
  await box.press('Enter')
  await expect(page.locator('.q-bubble').last()).not.toContainText('Added to the same trade')
  // One plain line, and the lesson with its outside examples one click away.
  await expect(page.locator('.q-bubble').last()).toContainText('The last candle the other way before a strong move')
  await expect(page.locator('.q-line').last().getByRole('button', { name: /order block/i })).toBeVisible()
  expect(errors).toEqual([])
  await quit()
  removeDataDir(dataDir)
})
