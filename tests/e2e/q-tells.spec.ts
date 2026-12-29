/**
 * Three made-up days written in paragraphs, in notes with q on, and an empty journal. Asked "what am I missing?", Q
 * counts them from the notes, read in the background beside the window, lists each, and "Open note" goes to the line.
 * With q off, the note's go from the count. Nothing is put in the journal and no note is touched.
 */
import type { ElectronApplication, Locator, Page } from '@playwright/test'
import { ctMoment } from '../../src/shared/bias/clock'
import { expect, test } from './fixtures'
import { collectConsoleErrors, focusView } from './helpers'
import { freshDataDir, launch, removeDataDir } from './launch'

interface Made {
  id: string
  title: string
  lines: Array<{ at: number; text: string }>
}
interface Stored {
  id: string
  updatedAt: number
  plainText: string
}
interface Library {
  createNote: (input: unknown, extra?: Record<string, unknown>) => unknown
  listLive: () => Stored[]
}
const NOW = ctMoment('2026-12-17', 13 * 60)
const at = (day: string, hour: number, minute: number): number => ctMoment(day, hour * 60 + minute)
const LINE = 'missed the long off the london low sweep. i was scared and it went 30 points'
const NOTES: Made[] = [
  { id: 'note-tell-000001', title: 'Session log Tue 15 Dec', lines: [{ at: at('2026-12-15', 8, 20), text: 'overnight we ran the asia high, looking to see if london low gets taken' }, { at: at('2026-12-15', 9, 34), text: LINE }] },
  { id: 'note-tell-000002', title: 'Session log Wed 16 Dec', lines: [{ at: at('2026-12-16', 9, 50), text: 'missed the long at 9:40 off the london low sweep, hesitated. it went 20 points' }] },
  { id: 'note-tell-000003', title: 'Session log Thu 17 Dec', lines: [{ at: at('2026-12-17', 10, 5), text: 'missed the short at 9:55 off the 5m fvg' }, { at: at('2026-12-17', 10, 40), text: 'always wait for the 5m to close' }] }
]

const seed = (app: ElectronApplication): Promise<void> =>
  app.evaluate(
    (_electron, { notes, now }) => {
      const handle = (globalThis as unknown as { __tnTest: { setNow: (ms: number) => void; library: { db: unknown } } }).__tnTest
      handle.setNow(now)
      for (const { id, title, lines } of notes)
        (handle.library.db as { createNote: (input: unknown, extra: Record<string, unknown>) => unknown }).createNote(
          { id, title, content: { type: 'doc', content: lines.map((line) => ({ type: 'paragraph', attrs: { writtenAt: line.at }, content: [{ type: 'text', text: line.text }] })) }, tags: [], placement: { kind: 'row', index: 0 } },
          { q: { on: true, at: now } }
        )
    },
    { notes: NOTES, now: NOW }
  )
const stored = (app: ElectronApplication): Promise<Stored[]> =>
  app.evaluate(() => (globalThis as unknown as { __tnTest: { library: Library } }).__tnTest.library.listLive())
const lastAnswer = (page: Page): Locator => page.locator('.q-line:not(.you)').last()
async function ask(page: Page, question: string): Promise<void> {
  const box = page.getByTestId('q-root').getByRole('textbox', { name: 'Message Q' })
  await box.fill(question)
  await box.press('Enter')
}
const caretLine = (page: Page): Promise<string | null> => page.evaluate(() => window.getSelection()?.anchorNode?.parentElement?.closest('p')?.textContent ?? null)

test('Q counts what he let go out of his notes, opens the note at the line, and leaves out what is switched off', async () => {
  const dataDir = freshDataDir()
  const { app, page, quit } = await launch({ dataDir, size: { width: 1100, height: 1000 }, env: { TZ: 'America/Chicago' } })
  const errors = await collectConsoleErrors(page)
  try {
    await seed(app)
    const before = (await stored(app)).map(({ id, updatedAt, plainText }) => ({ id, updatedAt, plainText }))
    // Read beside the window: a worker that could not start would leave the reading to the window, and nobody told.
    const worker = page.waitForEvent('worker')
    await page.reload()
    await page.getByTestId('tab-q').click()
    await ask(page, 'what am I missing?')
    expect((await worker).url()).toContain('tell.worker')
    await expect(lastAnswer(page).locator('.q-bubble')).toContainText('You let go 3 setups in the last 30 days')
    await expect(lastAnswer(page).locator('.q-bubble')).toContainText('London low sweep')
    const rows = lastAnswer(page).getByTestId('q-timeline-row')
    await expect(rows).toHaveCount(3)
    // The newest first.
    await expect(rows.first().locator('.q-notes-words')).toContainText('missed the short at 9:55')
    await expect(rows.last().locator('.q-notes-words')).toContainText('i was scared')

    // One answer about one of them has its own button.
    await ask(page, 'what did i let go today')
    await expect(lastAnswer(page).locator('.q-bubble')).toContainText('9:55 short')
    await expect(lastAnswer(page).getByRole('button', { name: 'View trade' })).toHaveCount(0)
    await lastAnswer(page).getByRole('button', { name: 'Open note' }).first().click()
    await expect(focusView(page)).toBeVisible()
    await expect.poll(() => caretLine(page)).toBe(NOTES[2]!.lines[0]!.text)

    // Off: today's leaves the count, with the old answer's words.
    await focusView(page).getByRole('switch', { name: 'q', exact: true }).click()
    await page.getByTestId('tab-q').click()
    await ask(page, 'what am I missing?')
    await expect(lastAnswer(page).locator('.q-bubble')).toContainText(/^Two: a long from Tuesday .* and yesterday’s 9:40 long/)
    await expect(lastAnswer(page).locator('.q-bubble')).not.toContainText('FVG')
    // Nothing of it went into the journal, and no note was touched.
    expect(await app.evaluate(() => (globalThis as unknown as { __tnTest: { library: { loadJournal: () => { entries: unknown[] } } } }).__tnTest.library.loadJournal().entries.length)).toBe(0)
    expect((await stored(app)).map(({ id, updatedAt, plainText }) => ({ id, updatedAt, plainText }))).toEqual(before)
    expect(errors).toEqual([])
  } finally {
    await quit()
    removeDataDir(dataDir)
  }
})
