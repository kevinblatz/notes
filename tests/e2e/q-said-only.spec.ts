/**
 * The rule for Q (docs/Q.md, "Log a trade"): his words are kept as a said-only trade, never as a
 * counted, taken trade. The copier's file confirms it: the same entry gets the file's numbers and
 * is counted once. A said-only trade can also be linked by hand to the trade on file; Undo takes
 * the link back. Every account, order and price is made up.
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type { ElectronApplication, Page } from '@playwright/test'
import { expect, test } from './fixtures'
import { launch, removeDataDir } from './launch'
import { blankEntry, FRIDAY_MORNING, legOf, openTrades, seedJournal, storedLog, storedTrash } from './trades-helpers'

const CHICAGO = 'America/Chicago'
/** Wednesday 18 November 2026, 16:00 in Chicago: the afternoon after the fixture day's session. */
const WEDNESDAY_AFTERNOON = Date.UTC(2026, 10, 18, 22, 0)
const DAY = '2026-11-18'

const setNow = (app: ElectronApplication, ms: number): Promise<void> =>
  app.evaluate((_electron, at) => (globalThis as unknown as { __tnTest: { setNow: (ms: number) => void } }).__tnTest.setNow(at), ms)
const fixture = (name: string): string => readFileSync(resolve(__dirname, '../fixtures/tradesyncer', name), 'utf8')

/** Drop the copier's file on the Trades tab, as from the file manager. */
async function dropFile(page: Page, name: string, text: string): Promise<void> {
  await page.evaluate(
    ({ name, text }) => {
      const transfer = new DataTransfer()
      transfer.items.add(new File([text], name, { type: 'text/csv', lastModified: 0 }))
      const target = document.querySelector('[data-testid="trades"]')!
      target.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: transfer }))
      target.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: transfer }))
    },
    { name, text }
  )
}

test('a trade told to Q is said only until the copier’s file confirms it, then it is one trade, counted once', async () => {
  const { app, page, quit, dataDir } = await launch({ args: ['--q'], size: { width: 1040, height: 900 }, env: { TZ: CHICAGO } })
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  try {
    await setNow(app, WEDNESDAY_AFTERNOON)
    // A new journal on Chicago time, the clock the fixture's day is read on.
    await page.evaluate((clock) => (window as unknown as { tn: { loadJournal: (zone?: string) => Promise<unknown> } }).tn.loadJournal(clock), CHICAGO)
    const input = page.getByTestId('q-root').getByRole('textbox', { name: 'Message Q' })
    await expect(input).toBeVisible()
    await input.fill('Log this trade. Long MES at 8:35 after the London sweep.')
    await input.press('Enter')
    await expect(page.locator('.q-bubble').last()).toContainText('Saved in Trades as said only')
    await expect.poll(async () => (await storedLog(app)).length).toBe(1)
    const said = (await storedLog(app))[0]!
    expect(said.data).toMatchObject({ day: DAY, instrument: 'MES', direction: 'long', entryMin: 8 * 60 + 35, said: { via: 'typed' } })
    expect(said.data.imported).toBeUndefined()

    // Its page says so, and shows no figure.
    await page.getByRole('button', { name: 'View trade', exact: true }).click()
    const trade = page.getByTestId('entry-page')
    await expect(trade.getByTestId('entry-said-only')).toContainText('Said only')
    await expect(trade.getByTestId('entry-net')).toHaveCount(0)
    const panel = trade.getByTestId('said-only')
    await expect(panel).toContainText('You typed it to Q')
    await expect(panel).toContainText('Your words are not a fill')
    await expect(panel).toContainText('No trade from your file')

    // The copier's file: its 8:35 MES long is the trade he told Q about.
    await dropFile(page, 'orders_history_1.csv', fixture('day-four-accounts.csv'))
    const sheet = page.getByTestId('import-sheet')
    await expect(sheet).toBeVisible()
    const lines = sheet.getByTestId('import-line')
    await expect(lines).toHaveCount(8)
    await expect(lines.first()).toHaveAttribute('data-action', 'fills')
    await expect(lines.first().getByTestId('import-line-note')).toHaveText('Confirms what you told Q: your 8:35 MES long')
    await sheet.getByTestId('import-run').click()
    await expect(page.getByTestId('day-page')).toBeVisible()
    // Seven new trades and the one he told Q about: eight, not nine.
    await expect.poll(async () => (await storedLog(app)).length).toBe(8)
    const confirmed = (await storedLog(app)).find((entry) => entry.id === said.id)!
    expect(confirmed.data).toMatchObject({ rawText: said.data.rawText, entryMin: 8 * 60 + 35, entryPrice: 690200, exitPrice: 691200, said: said.data.said })
    expect(confirmed.data.imported?.source).toBe('tradesyncer')
    const day = page.getByTestId('day-page')
    await expect(day.getByTestId('day-card')).toHaveCount(8)
    await expect(day.getByTestId('day-card-said-only')).toHaveCount(0)
    await expect(day.getByTestId('day-counts')).toContainText('8 trades')
    await expect(day.getByTestId('day-counts')).not.toContainText('said only')
    expect(errors).toEqual([])
  } finally {
    await quit()
    removeDataDir(dataDir)
  }
})

test('a said-only trade is linked by hand to the trade on file; it counts once, and Undo takes the link back', async () => {
  const { app, page, quit, dataDir } = await launch({ size: { width: 1040, height: 900 } })
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  try {
    await setNow(app, FRIDAY_MORNING + 3 * 60 * 60_000)
    // 9:42 in New York, the journal's clock in these tests.
    const tIn = FRIDAY_MORNING - 48 * 60_000
    const words = 'Long MES after the London sweep, I felt rushed.'
    const [onFile, said] = await seedJournal(app, [
      blankEntry({
        instrument: 'MES',
        direction: 'long',
        entryMin: 9 * 60 + 42,
        exitMin: 9 * 60 + 46,
        entryPrice: 610_400,
        exitPrice: 610_900,
        contracts: 1,
        legs: [legOf(null, 2_500, { netFrom: 'file' })],
        imported: { source: 'tradesyncer', at: FRIDAY_MORNING, contract: 'MESZ6', trades: [{ account: 'DEMO-000000-01', key: 'k-0942' }], tIn, tOut: tIn + 4 * 60_000 }
      }),
      blankEntry({ instrument: 'MES', direction: 'long', rawText: words, loggedAt: tIn + 3 * 60_000, said: { at: tIn + 3 * 60_000, via: 'voice' } })
    ])
    await openTrades(page)
    const rows = page.getByTestId('log-row')
    await expect(rows).toHaveCount(2)
    await expect(page.locator(`[data-testid="log-row"][data-id="${said}"]`)).toHaveClass(/is-said-only/)
    await page.locator(`[data-testid="log-row"][data-id="${said}"]`).click()
    const trade = page.getByTestId('entry-page')
    const panel = trade.getByTestId('said-only')
    await expect(panel).toContainText('You told Q')
    await expect(panel.getByTestId('said-link')).toHaveCount(1)
    await expect(panel).toContainText('9:42 MES long')
    await panel.getByTestId('said-link').click()

    // The trade on file opens with his words on it; the said-only entry is in the Trash.
    await expect(trade.locator('.trade[data-entry]').last()).toHaveAttribute('data-entry', onFile!)
    await expect.poll(async () => (await storedLog(app)).map((entry) => entry.id)).toEqual([onFile])
    const linked = (await storedLog(app))[0]!
    expect(linked.data).toMatchObject({ rawText: words, entryPrice: 610_400, exitPrice: 610_900, entryMin: 9 * 60 + 42, said: { via: 'voice' } })
    expect(linked.data.legs.map((leg) => leg.netCents)).toEqual([2_500])
    expect((await storedTrash(app)).map((item) => item.id)).toContain(said)
    await expect(trade.getByTestId('said-only')).toHaveCount(0)

    // Ctrl+Z: the said-only entry is back, and the trade on file is as the file left it.
    await page.locator('.trades-page').last().focus()
    await page.keyboard.press('Control+z')
    await expect.poll(async () => (await storedLog(app)).map((entry) => entry.id).sort()).toEqual([onFile!, said!].sort())
    const back = (await storedLog(app)).find((entry) => entry.id === onFile)!
    expect(back.data.rawText).toBe('')
    expect(back.data.said ?? null).toBeNull()
    expect(errors).toEqual([])
  } finally {
    await quit()
    removeDataDir(dataDir)
  }
})
