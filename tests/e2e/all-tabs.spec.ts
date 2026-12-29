/**
 * He keeps one window open all day and goes back and forth between Notes, Trades, News and Q.
 * Every other desktop test starts a fresh app and stays on the tab it is about, so none of them
 * sees what one tab leaves behind for another. Here each page is looked at first, then every tab
 * is opened once, and each page must then be laid out and drawn exactly as it was.
 */
import type { Page } from '@playwright/test'
import { expect, test } from './fixtures'
import { clickEmptySpace, collectConsoleErrors, editorBody, focusView } from './helpers'
import { launch, removeDataDir, type Launched } from './launch'
import { FRIDAY_MORNING, seedJournal } from './trades-helpers'
import { sampleConfig, sampleEntries } from './trades-seed'

let ctx: Launched | null = null
test.afterEach(async () => {
  if (!ctx) return
  await ctx.quit()
  removeDataDir(ctx.dataDir)
  ctx = null
})

/** Where everything on the page sits and how it is drawn, with the words it holds. */
const outline = (page: Page): Promise<string[]> =>
  page.evaluate(() =>
    Array.from(document.querySelectorAll<HTMLElement>('.app *'))
      .filter((element) => element.getClientRects().length > 0 && !element.closest('.titlebar, .toasts, .sr-only, [role="status"]'))
      .map((element) => {
        const box = element.getBoundingClientRect()
        const style = getComputedStyle(element)
        const words = element.childElementCount === 0 ? (element.textContent ?? '').trim().slice(0, 40) : ''
        return `${element.tagName.toLowerCase()}.${element.getAttribute('class') ?? ''} ${words} @${Math.round(box.left)},${Math.round(box.top)} ${Math.round(box.width)}x${Math.round(box.height)} ${style.display} ${style.fontSize}/${style.fontWeight} ${style.color}`
      })
  )

/** The page once it has stopped moving. */
async function settled(page: Page): Promise<string[]> {
  let last = await outline(page)
  await expect
    .poll(async () => {
      const next = await outline(page)
      const same = next.length === last.length && next.every((line, index) => line === last[index])
      last = next
      return same
    }, { intervals: [250] })
    .toBe(true)
  return last
}

test('one session through every tab: Notes, the calendar, a day, the list and Stats look the same after News and Q have been open', async () => {
  ctx = await launch({ size: { width: 1100, height: 950 } })
  const { app, page } = ctx
  const errors = await collectConsoleErrors(page)
  // Two looks at a page still easing into place can be alike by chance: nothing moves here.
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await app.evaluate((_electron, at) => (globalThis as unknown as { __tnTest: { setNow: (ms: number) => void } }).__tnTest.setNow(at), FRIDAY_MORNING)
  await seedJournal(app, sampleEntries(), sampleConfig())

  // A note to come back to, as he keeps one open through the session.
  await clickEmptySpace(page)
  await page.keyboard.type('11/27 trades')
  await page.keyboard.press('Control+Enter')
  await expect(focusView(page)).toBeHidden()

  /** The Trades tab on its strip: a day's page left open lies over it, and Esc goes back. */
  const strip = async (view: 'calendar' | 'log' | 'stats'): Promise<void> => {
    await page.getByTestId('tab-trades').click()
    if (await page.locator('.trades-page').isVisible()) await page.keyboard.press('Escape')
    await expect(page.locator('.trades-page')).toHaveCount(0)
    await page.getByTestId(`trades-tab-${view}`).click()
  }
  const pages: Record<string, () => Promise<void>> = {
    'an open note': async () => {
      await page.getByTestId('tab-notes').click()
      // Left open the first time, it is still open under the tabs the second.
      if (await page.getByTestId('board').isVisible()) await page.locator('.board > .note .prose p').first().click()
      await expect(editorBody(page)).toBeFocused()
    },
    'the calendar': async () => {
      await strip('calendar')
      await expect(page.getByTestId('calendar-month')).toBeVisible()
    },
    'a day': async () => {
      await strip('calendar')
      await page.locator('[data-testid="calendar-day"][data-day="2026-11-24"]').click()
      await expect(page.getByTestId('day-card').first()).toBeVisible()
    },
    'the list': async () => {
      await strip('log')
      await expect(page.getByTestId('log-row').first()).toBeVisible()
    },
    Stats: async () => {
      await strip('stats')
      await expect(page.getByTestId('tile-net')).toBeVisible()
    }
  }

  const first: Record<string, string[]> = {}
  for (const [name, open] of Object.entries(pages)) {
    await open()
    first[name] = await settled(page)
  }
  for (const tab of ['news', 'q', 'news', 'trades', 'notes']) {
    await page.getByTestId(`tab-${tab}`).click()
    await expect(page.getByTestId(`tab-${tab}`)).toHaveAttribute('aria-selected', 'true')
    await settled(page)
  }
  for (const [name, open] of Object.entries(pages)) {
    await open()
    const again = await settled(page)
    const changed = first[name]!.flatMap((line, index) => (line === again[index] ? [] : [`was ${line}\n      now ${again[index] ?? '(gone)'}`]))
    expect.soft(changed.slice(0, 6), `${name}, after every tab has been open`).toEqual([])
  }
  expect(errors).toEqual([])
})
