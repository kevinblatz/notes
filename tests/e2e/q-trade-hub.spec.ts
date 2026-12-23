import { attachmentUrl } from '@shared/types'
import { expect, test } from './fixtures'
import { makePaintedPng } from './helpers'
import { launch, removeDataDir } from './launch'
import { askQ, FRIDAY_MORNING, logRows, storedLog, seedJournal, scoredTrade, openTrades, wordsEntry } from './trades-helpers'

test('one Q log supplies the saved trade and Before picture to Similar setups; Q asks no check-in, and one saved before stays readable', async () => {
  const { app, page, quit, dataDir } = await launch({ args: ['--q'], size: { width: 1040, height: 880 } })
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  try {
    const input = page.getByTestId('q-root').getByRole('textbox', { name: 'Message Q' })
    await expect(input).toBeVisible()
    // Place the explicit entry in the past, even if CI runs before the US open or on a weekend.
    await app.evaluate(
      (_electron, ms) => {
        const { __tnTest } = globalThis as unknown as { __tnTest: { setNow: (ms: number) => void } }
        __tnTest.setNow(ms)
      },
      FRIDAY_MORNING + 3 * 60 * 60_000
    )

    const note = 'Long MES at 6104, got in at 9:42 after the London sweep. Stop below the low.'
    await input.fill('Log this trade. ' + note)
    await input.press('Enter')
    await expect(page.locator('.q-bubble').last()).toContainText('Saved in Trades as said only')
    await expect.poll(async () => (await storedLog(app)).map((e) => e.data.rawText)).toEqual([note])
    const [saved] = await storedLog(app)
    expect(saved!.data).toMatchObject({ instrument: 'MES', direction: 'long', entryMin: 9 * 60 + 42 })
    // A check-in he saved in Q before it stopped asking (behavior/checkins.ts, by trade key "id|createdAt").
    await page.evaluate(
      (key) => localStorage.setItem('tn.q.behavior.1', JSON.stringify({ version: 1, days: {}, trades: { [key]: { confidence: 4, timing: 'on plan', at: Date.now() } } })),
      `${saved!.id}|${saved!.createdAt}`
    )

    await page.getByRole('button', { name: 'View trade', exact: true }).click()
    const trade = page.getByTestId('entry-page')
    await expect(trade.locator('.trade[data-entry]')).toHaveAttribute('data-entry', saved!.id)
    if (await page.evaluate(() => typeof window.qTradeVideo?.pick === 'function')) {
      await expect(trade.getByRole('button', { name: 'Add a video', exact: true })).toBeVisible()
    }
    // One "Q" button and the way to a video; no box, no text about videos or recordings while there are none.
    await expect(trade.getByTestId('trade-videos')).toHaveCount(0)
    await expect(trade.getByTestId('replay-coverage')).toHaveCount(0)
    await expect(trade.getByRole('region', { name: 'Q and videos' })).toHaveText(/^\s*Q\s*(Add a video)?\s*Earlier check-in/)

    // Use the file input to avoid clipboard and native picker races on Windows.
    await trade.getByTestId('entry-file').setInputFiles({
      name: 'before.png',
      mimeType: 'image/png',
      buffer: makePaintedPng(640, 360, (x, y) => {
        const level = 245 - x / 5 + 40 * Math.sin(x / 44)
        return Math.abs(y - level) < 4 ? [21, 122, 103] : [245, 248, 250]
      })
    })
    await trade.getByTestId('shot-role').click()
    await page.getByRole('menu', { name: 'Role' }).getByRole('menuitemcheckbox', { name: 'Before', exact: true }).click()
    await expect.poll(async () => (await storedLog(app))[0]?.data.shots.map((s) => s.role)).toEqual(['before'])
    const shot = (await storedLog(app))[0]!.data.shots[0]!

    // Q asks no check-in on the trade's page any more: the one he saved before is shown as he gave it, read only.
    await expect(trade.getByText('Trade check-in', { exact: true })).toHaveCount(0)
    await expect(trade.getByRole('button', { name: 'Save check-in' })).toHaveCount(0)
    await expect(trade.getByRole('button', { name: /^Confidence \d of 5$/ })).toHaveCount(0)
    const checkin = trade.getByTestId('earlier-checkin')
    await expect(checkin.locator('summary')).toContainText('Earlier check-in')
    await expect(checkin.locator('summary')).toContainText('Confidence 4/5 · Entry on plan')
    await checkin.locator('summary').click()
    await expect(checkin).toContainText('Q no longer asks for check-ins')
    await expect(checkin.locator('select, input, textarea')).toHaveCount(0)

    await askQ(page, 'Similar setups')
    const lab = page.getByTestId('q-lab')
    await expect(lab.getByRole('heading', { name: 'Similar setups', exact: true })).toBeVisible()
    await expect(lab.getByRole('button', { name: 'Saved trades', exact: true })).toHaveAttribute('aria-pressed', 'true')
    await expect(lab.getByRole('combobox', { name: 'Reference trade', exact: true })).toHaveValue(saved!.id)
    const before = lab.getByRole('group', { name: 'Saved pictures' }).getByRole('button', { name: 'Before 1', exact: true })
    await expect(before).toHaveAttribute('aria-pressed', 'true')
    await expect(before.locator('img')).toHaveAttribute('src', attachmentUrl(shot.attachmentId, 'full'))
    await expect
      .poll(async () => (await storedLog(app)).map((e) => [e.id, e.data.rawText, e.data.shots]))
      .toEqual([[saved!.id, note, [shot]]])
    await lab.getByRole('button', { name: 'Open trade', exact: true }).click()
    await askQ(page, 'Review with Q')
    await expect(input).toHaveValue(/Review my MES long/)
    await input.press('Enter')
    const review = page.locator('.q-bubble').last()
    await expect(review).toContainText('no confirmed result')
    await expect(review).toContainText('Earlier check-in · Confidence 4/5 · Entry on plan')
    expect(errors).toEqual([])
  } finally {
    await quit()
    removeDataDir(dataDir)
  }
})

test('a Chicago-time statistics answer links to the same trades and an added note stays with the selected import', async () => {
  const { app, page, quit, dataDir } = await launch({ size: { width: 1060, height: 910 } })
  try {
    await app.evaluate(
      (_electron, ms) => {
        const { __tnTest } = globalThis as unknown as { __tnTest: { setNow: (ms: number) => void } }
        __tnTest.setNow(ms)
      },
      FRIDAY_MORNING + 3 * 60 * 60_000
    )
    function trade(offset: number, r: number, text: string) {
      const tIn = FRIDAY_MORNING + offset * 60_000
      return scoredTrade(text, r, r * 100, {
        instrument: 'MES',
        direction: 'short',
        entryMin: 570 + offset,
        exitMin: 571 + offset,
        imported: { source: 'tradesyncer', contract: 'MESZ6', trades: [], tIn, tOut: tIn + 60_000, at: tIn + 120_000 }
      })
    }
    const [chosen] = await seedJournal(app, [trade(-60, 100, 'Context one'), trade(30, -100, 'Context two')])
    await openTrades(page)
    await page.locator('[data-testid="log-row"][data-id="' + chosen + '"]').click()
    await askQ(page, 'Add context with Q')
    const input = page.getByLabel('Message Q')
    await expect(page.locator('.qc-label').first()).toContainText('MES')
    await input.fill('I waited for the displacement. Confidence 4 out of 5.')
    await input.press('Enter')
    await expect
      .poll(async () => (await storedLog(app)).find((e) => e.id === chosen)?.data.rawText)
      .toContain('waited for the displacement')
    expect((await storedLog(app)).length).toBe(2)
    await input.fill('What was my win rate for MES shorts between 8:30 AM and 10 AM CT?')
    await input.press('Enter')
    const answer = page.locator('.q-line:not(.you)').last()
    await expect(answer).toContainText('1 of 1')
    await answer.getByRole('button', { name: 'View matches' }).click()
    const result = page.locator('.qi-box').filter({ has: page.getByText('Setup history', { exact: true }) })
    await expect(result.locator('.qi-trade')).toHaveCount(1)
    await result.locator('.qi-trade').click()
    await expect(page.getByTestId('entry-page').locator('.trade[data-entry]').last()).toHaveAttribute('data-entry', chosen!)
  } finally {
    await quit()
    removeDataDir(dataDir)
  }
})

test('Similar setups of a trade he typed without a time says what is missing, and leads to that trade', async () => {
  const { app, page, quit, dataDir } = await launch({ size: { width: 960, height: 880 } })
  try {
    await app.evaluate((_electron, ms) => (globalThis as unknown as { __tnTest: { setNow: (ms: number) => void } }).__tnTest.setNow(ms), FRIDAY_MORNING)
    const [id] = await seedJournal(app, [wordsEntry('long mes off the sweep, hit tp', { instrument: 'MES', direction: 'long' })])
    await openTrades(page)
    await logRows(page).first().click()
    await askQ(page, 'Similar setups')
    const lab = page.getByTestId('q-lab')
    await expect(lab.getByRole('heading', { name: 'This trade has no entry time', exact: true })).toBeVisible()
    await lab.getByRole('button', { name: 'Open the trade', exact: true }).click()
    await expect(page.getByTestId('entry-page').locator('.trade[data-entry]')).toHaveAttribute('data-entry', id!)
  } finally {
    await quit()
    removeDataDir(dataDir)
  }
})
