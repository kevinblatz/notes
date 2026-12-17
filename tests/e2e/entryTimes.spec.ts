/**
 * When each entry of a note was written: the faint time beside it in the open note, read from the
 * app's clock (moved here with the test hooks). It is kept with the note through a restart,
 * Organize and a cut and paste, it is never part of the note's text, and the board shows only the
 * note's own stamps. Session log lines and snapshots carry the moment of their hotkey and, since
 * they start with their own clock, no second label.
 */
import type { ElectronApplication, Page } from '@playwright/test'
import { expect, test } from './fixtures'
import { clickEmptySpace, collectConsoleErrors, editorBody, focusView, makePng, noteByText } from './helpers'
import { freshDataDir, launch, removeDataDir, setWindowSize } from './launch'

interface Block {
  type: string
  attrs?: Record<string, unknown>
  content?: Block[]
  text?: string
}
interface StoredNote {
  plainText: string
  content: { content?: Block[] }
  extra: Record<string, unknown>
}
interface Handle {
  library: { listLive: () => StoredNote[] }
  shortcuts: { trigger: (id: string) => boolean }
  testHooks: { desktopSources: Array<{ id: string; name: string; png: string }> | null }
  setNow: (ms: number) => void
}

const SIZE = { width: 960, height: 1000 }

/** Today at this time on the computer's clock, as the app's clock will read it. */
function today(hours: number, minutes: number, seconds = 0): number {
  const now = new Date()
  return new Date(now.getFullYear(), now.getMonth(), now.getDate(), hours, minutes, seconds).getTime()
}

const setNow = (app: ElectronApplication, ms: number): Promise<void> =>
  app.evaluate((_electron, at) => (globalThis as unknown as { __tnTest: Handle }).__tnTest.setNow(at), ms)

/** Set the app's clock and press a hotkey in the same moment, so the time the press carries is known. */
const pressAt = (app: ElectronApplication, id: string, ms: number): Promise<boolean> =>
  app.evaluate(
    (_electron, input) => {
      const handle = (globalThis as unknown as { __tnTest: Handle }).__tnTest
      handle.setNow(input.ms)
      return handle.shortcuts.trigger(input.id)
    },
    { id, ms }
  )

/** Each entry of the stored note holding `text` with a time or a picture: its words (or "[picture]") and its time. */
const storedTimes = (app: ElectronApplication, text: string): Promise<Array<[string, number | null]>> =>
  app.evaluate((_electron, has) => {
    const note = (globalThis as unknown as { __tnTest: Handle }).__tnTest.library.listLive().find((one) => one.plainText.includes(has))!
    const out: Array<[string, number | null]> = []
    const walk = (blocks: Block[] | undefined): void => {
      for (const block of blocks ?? []) {
        const words = (block.content ?? []).map((child) => child.text ?? '').join('')
        if (block.type === 'noteImage') out.push(['[picture]', (block.attrs?.writtenAt as number | undefined) ?? null])
        else if (['paragraph', 'heading', 'codeBlock'].includes(block.type)) {
          if (words) out.push([words, (block.attrs?.writtenAt as number | undefined) ?? null])
        } else walk(block.content)
      }
    }
    walk(note.content.content)
    return out
  }, text)

/** The labels in the open note: the words of the entry each is beside (or "[picture]"), and what it says. */
const labels = (page: Page): Promise<Array<{ entry: string; day: string | null; time: string | null; title: string | null }>> =>
  editorBody(page).evaluate((root) =>
    Array.from(root.querySelectorAll('.entry-time')).map((label) => ({
      entry: label.closest('.image-node') ? '[picture]' : (label.closest('p, h1, h2, h3, pre')?.textContent ?? ''),
      day: label.getAttribute('data-day'),
      time: label.getAttribute('data-time'),
      title: label.getAttribute('title')
    }))
  )

/** Within the minute that starts at `ms`. */
const inMinute = (value: number | null, ms: number): boolean => value !== null && value >= ms && value < ms + 60_000

test('each entry shows the time it was written, faintly beside it; entries of one minute share it; it stays through a restart, Organize and a cut and paste', async () => {
  const dataDir = freshDataDir()
  let ctx = await launch({ dataDir, size: SIZE })
  let errors = await collectConsoleErrors(ctx.page)
  let { page, app } = ctx

  await setNow(app, today(9, 41, 7))
  await clickEmptySpace(page)
  await page.keyboard.type('Drew the overnight range before the open.')
  await page.keyboard.press('Enter')
  await page.keyboard.type('Same minute, so it shares the label above.')
  await setNow(app, today(9, 43, 30))
  await page.keyboard.press('Enter')
  await page.keyboard.type('price came back to teh level after lunch')
  const lines = ['Drew the overnight range before the open.', 'Same minute, so it shares the label above.', 'price came back to teh level after lunch'] as const

  // The times are beside the text, never in it.
  await expect(editorBody(page).locator('p')).toHaveText(lines)
  expect(await editorBody(page).evaluate((root) => root.textContent)).toBe(lines.join(''))
  await expect.poll(() => labels(page)).toEqual([
    { entry: lines[0], day: null, time: '9:41 AM', title: expect.stringMatching(/^Written \w+, \w+ \d{1,2}, \d{4} at 9:41:\d\d AM/) },
    { entry: lines[2], day: null, time: '9:43 AM', title: expect.stringMatching(/^Written .* at 9:43:\d\d AM/) }
  ])
  // Small, in the margin left of the text, on the entry's first line.
  const place = await editorBody(page).evaluate((root) => {
    const label = root.querySelector('.entry-time')!
    const line = label.closest('p')!
    const at = label.getBoundingClientRect()
    const text = line.getBoundingClientRect()
    return {
      size: getComputedStyle(label, '::after').fontSize,
      inMargin: at.right <= text.left - 8 && at.left >= 0,
      onFirstLine: at.top >= text.top - 1 && at.bottom <= text.top + parseFloat(getComputedStyle(line).lineHeight) + 1
    }
  })
  expect(place).toEqual({ size: '10.5px', inMargin: true, onFirstLine: true })
  // A window too narrow for the margin: at the end of the entry's first line, still beside the words, not over them.
  await setWindowSize(app, page, 560, SIZE.height)
  const narrow = await editorBody(page).evaluate((root) => {
    const label = root.querySelector('.entry-time')!
    const line = label.closest('p')!
    const at = label.getBoundingClientRect()
    const text = line.getBoundingClientRect()
    const words = document.createRange()
    words.selectNodeContents(line.lastChild!)
    const first = words.getClientRects()[0]!
    return { atLineEnd: Math.abs(at.right - text.right) <= 1, clearOfWords: at.left >= first.right, onFirstLine: Math.abs(at.top - text.top) <= 1 }
  })
  expect(narrow).toEqual({ atLineEnd: true, clearOfWords: true, onFirstLine: true })
  await setWindowSize(app, page, SIZE.width, SIZE.height)

  // Logged: the card shows the words and the note's own stamps, and no entry times.
  await page.keyboard.press('Control+Enter')
  await expect(focusView(page)).toBeHidden()
  const card = noteByText(page, lines[0])
  await expect(card.locator('.prose p')).toHaveText(lines)
  await expect(card.getByTestId('note-stamps')).toBeVisible()
  await expect(card.locator('.entry-time')).toHaveCount(0)
  // Stored with the note, from the app's clock.
  const stored = await storedTimes(app, lines[0])
  expect(stored.map(([words]) => words)).toEqual(lines)
  expect([inMinute(stored[0]![1], today(9, 41)), inMinute(stored[1]![1], today(9, 41)), inMinute(stored[2]![1], today(9, 43))]).toEqual([true, true, true])
  expect(errors).toEqual([])

  // ---- restart: the same times beside the same entries.
  await ctx.quit()
  ctx = await launch({ dataDir, size: SIZE })
  errors = await collectConsoleErrors(ctx.page)
  ;({ page, app } = ctx)
  await noteByText(page, lines[0]).locator('.prose p').first().click()
  await expect(focusView(page)).toBeVisible()
  await expect.poll(async () => (await labels(page)).map(({ entry, time }) => [entry, time])).toEqual([
    [lines[0], '9:41 AM'],
    [lines[2], '9:43 AM']
  ])

  // Organize fixes the words and keeps every time.
  await setNow(app, today(10, 5))
  await page.keyboard.press('Control+Shift+O')
  await expect(editorBody(page).locator('p').nth(2)).toHaveText('Price came back to the level after lunch.')
  await expect(page.locator('.save-status[data-state="saved"]')).toBeVisible()
  expect((await storedTimes(app, lines[0])).map(([, at]) => at)).toEqual(stored.map(([, at]) => at))

  // Cut the first line and paste it at the end: it keeps the time it was written, and its label goes with it.
  await editorBody(page).locator('p').first().click({ clickCount: 3 })
  await page.keyboard.press('Control+x')
  // The open space under the note continues writing at its end.
  const under = (await focusView(page).getByTestId('note-stamps').boundingBox())!
  await page.mouse.click(under.x + 100, under.y + under.height + 80)
  await page.keyboard.press('Enter')
  await page.keyboard.press('Control+v')
  await expect(editorBody(page).locator('p').last()).toHaveText(lines[0])
  await expect.poll(async () => (await labels(page)).map(({ entry, time }) => [entry, time])).toEqual([
    [lines[1], '9:41 AM'],
    ['Price came back to the level after lunch.', '9:43 AM'],
    [lines[0], '9:41 AM']
  ])
  await page.keyboard.press('Control+Enter')
  await expect(focusView(page)).toBeHidden()
  const moved = await storedTimes(app, lines[0])
  expect(moved.map(([words]) => words)).toEqual([lines[1], 'Price came back to the level after lunch.', lines[0]])
  expect(moved.map(([, at]) => at)).toEqual([stored[1]![1], stored[2]![1], stored[0]![1]])
  expect(errors).toEqual([])
  await ctx.quit()
  removeDataDir(dataDir)
})

test('a quick note and a chart snapshot keep the moment of their hotkey and show it once, by their own clock', async () => {
  const ctx = await launch({ size: SIZE })
  const { page, app } = ctx
  const errors = await collectConsoleErrors(page)
  const chart = makePng(1600, 900, [40, 160, 150]).toString('base64')
  await app.evaluate((_electron, png) => {
    ;(globalThis as unknown as { __tnTest: Handle }).__tnTest.testHooks.desktopSources = [{ id: 'window:42:0', name: 'ES1! 6,123.25 ▲ +0.35% Unnamed - Google Chrome', png }]
  }, chart)

  await pressAt(app, 'quickNote', today(10, 32, 14))
  await expect(page.getByTestId('quick-note')).toBeVisible()
  await page.keyboard.type('Swept the overnight low')
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('quick-note')).toBeHidden()
  await pressAt(app, 'snapshot', today(10, 35, 2))
  await expect.poll(async () => (await storedTimes(app, 'Swept the overnight low')).length).toBe(2)
  const [line, picture] = await storedTimes(app, 'Swept the overnight low')
  expect(line![0]).toBe('10:32:14 — Swept the overnight low')
  expect(picture![0]).toBe('[picture]')
  // The moment of each press, to the second its words show.
  expect([line![1]! - today(10, 32, 14), picture![1]! - today(10, 35, 2)].map((ms) => ms >= 0 && ms < 1000)).toEqual([true, true])

  // Open the log: the line and the picture say their time already, so neither gets a label.
  await noteByText(page, 'Swept the overnight low').locator('.prose p').first().click()
  await expect(focusView(page)).toBeVisible()
  await expect(page.locator('.focus-editor .image-node img')).toHaveCount(1)
  expect(await labels(page)).toEqual([])
  // A line written in the snapshot's minute shares its time; one written later gets its own.
  await setNow(app, today(10, 35, 40))
  await page.keyboard.press('Control+End')
  await page.keyboard.type('Waiting for the retest')
  await setNow(app, today(10, 41, 5))
  await page.keyboard.press('Enter')
  await page.keyboard.type('Long on the retest')
  await expect.poll(async () => (await labels(page)).map(({ entry, time }) => [entry, time])).toEqual([['Long on the retest', '10:41 AM']])
  await expect(editorBody(page).locator(':scope > p').first()).toHaveText('10:32:14 — Swept the overnight low')
  expect(errors).toEqual([])
  await ctx.quit()
  removeDataDir(ctx.dataDir)
})
