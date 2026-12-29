/**
 * The q switch at the top of every note (Contract A, shared/qSwitch.ts), as he sees it and as it
 * is stored:
 *
 *   - before he touches anything, "11/16 Trade notes" and a session log are on, "Order block
 *     lecture notes" is off, and nothing is stored for them;
 *   - the switch flips with the mouse, the keyboard and the card's menu, and each flip is stored
 *     at once in the note's extra.q, without touching his words or the Edited stamp;
 *   - it is kept through a restart;
 *   - a note switched off gives q nothing: its session log leaves the day page and the trade
 *     page, and comes back when it is switched on;
 *   - a new note follows its heading until he flips it, and a flip before the first word is kept;
 *   - a note of pictures only follows its first caption, as the board names it;
 *   - it is small and readable in the three themes, and fits a narrow window.
 *
 * Every note and trade here is made up. Set Q_SHOTS to a folder to save pictures of the switch.
 */
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { ElectronApplication, Locator, Page } from '@playwright/test'
import { expect, test } from './fixtures'
import { clickEmptySpace, collectConsoleErrors, editorBody, focusView, makePng } from './helpers'
import { expectWindowError, launch, removeDataDir, setWindowSize, type Launched } from './launch'
import { blankEntry, openCalendar, seedJournal, tabNotes, tabTrades, type JournalHandle } from './trades-helpers'

interface StoredNote {
  id: string
  title: string | null
  plainText: string
  content: unknown
  updatedAt: number
  revision: number
  extra: Record<string, unknown>
}
interface Handle extends JournalHandle {
  setNow: (ms: number) => void
  library: JournalHandle['library'] & {
    listLive: () => StoredNote[]
    importImage: (input: { bytes: Uint8Array; name: string | null; width: number; height: number; preview: null }) => { id: string }
    db: { createNote: (input: unknown, extra?: Record<string, unknown>) => unknown }
  }
}

const SIZE = { width: 960, height: 900 }
const MONDAY = '2026-11-16'
/** Tuesday 17 November 2026, 10:00 in New York: the morning after. */
const TUESDAY_MORNING = Date.UTC(2026, 10, 17, 15, 0)

const TRADE_ID = randomUUID()
const LECTURE_ID = randomUUID()
const LOG_ID = randomUUID()
const TRADE = '11/16 Trade notes'
const LECTURE = 'Order block lecture notes'
const LOG = 'Session log · Mon 16 Nov'
const LOG_WORDS = '09:31 — London low swept, waiting for the displacement.'
const ON_LINE = 'q keeps this note in its logs'
const OFF_LINE = 'q leaves this note alone'

const live: Launched[] = []
const dirs = new Set<string>()

test.afterEach(async () => {
  for (const ctx of live.splice(0)) await ctx.quit()
  for (const dir of dirs) removeDataDir(dir)
  dirs.clear()
})

async function shot(page: Page, name: string): Promise<void> {
  if (process.env.Q_SHOTS) await page.screenshot({ path: `${process.env.Q_SHOTS}/q-switch-${name}.png` })
}

const setNow = (app: ElectronApplication, ms: number): Promise<void> => app.evaluate((_electron, at) => (globalThis as unknown as { __tnTest: Handle }).__tnTest.setNow(at), ms)

/** The three notes, made behind the window's back, and one trade on Monday 16 November. */
async function seed(app: ElectronApplication): Promise<void> {
  await app.evaluate(
    (_electron, notes) => {
      const { library } = (globalThis as unknown as { __tnTest: Handle }).__tnTest
      for (const note of notes) {
        const content = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: note.text }] }] }
        library.db.createNote({ id: note.id, title: note.title, content, tags: [], placement: { kind: 'row', index: 0 } }, note.extra)
      }
    },
    [
      { id: LECTURE_ID, title: LECTURE, text: 'Judas swing: the false move after the midnight open.', extra: {} },
      { id: TRADE_ID, title: TRADE, text: 'Long MES off the London low sweep, out at break even.', extra: {} },
      { id: LOG_ID, title: LOG, text: LOG_WORDS, extra: { sessionLog: MONDAY } }
    ]
  )
  await seedJournal(app, [blankEntry({ day: MONDAY, loggedAt: Date.UTC(2026, 10, 16, 15, 0), entryMin: 9 * 60 + 40, instrument: 'MES', direction: 'long', rawText: 'long mes off the london low sweep' })])
}

/** Quit through the app's own path (pending saves are written first). */
async function stop(ctx: Launched): Promise<void> {
  const index = live.indexOf(ctx)
  if (index >= 0) live.splice(index, 1)
  await ctx.quit()
}

async function relaunch(dataDir: string, size = SIZE): Promise<Launched> {
  const ctx = await launch({ size, dataDir })
  live.push(ctx)
  await setNow(ctx.app, TUESDAY_MORNING)
  return ctx
}

/** Seeded, then started again so the board loads the notes made behind its back. */
async function started(size = SIZE): Promise<Launched> {
  const first = await launch({ size })
  dirs.add(first.dataDir)
  await seed(first.app)
  await first.quit()
  return relaunch(first.dataDir, size)
}

async function stored(app: ElectronApplication, id: string): Promise<StoredNote> {
  return app.evaluate((_electron, noteId) => (globalThis as unknown as { __tnTest: Handle }).__tnTest.library.listLive().find((note) => note.id === noteId)!, id)
}
const storedQ = async (app: ElectronApplication, id: string): Promise<unknown> => (await stored(app, id)).extra.q ?? null
/** What he wrote and when: what a flip must never change. */
const writing = ({ title, plainText, content, updatedAt }: StoredNote) => ({ title, plainText, content, updatedAt })

/** What a day's page shows of his notes: before the open, or in the list at its foot (which of them goes by the machine's clock). */
const hisNotes = (page: Page): Locator => page.getByTestId('day-page').locator('[data-testid="day-early"], [data-testid="day-notes"]')
const card = (page: Page, title: string): Locator => page.locator('.board > .note').filter({ has: page.locator('.note-title', { hasText: title }) })
const qSwitch = (page: Page): Locator => focusView(page).getByRole('switch', { name: 'q', exact: true })
const qLine = (page: Page): Locator => focusView(page).getByTestId('q-line')

async function openCard(page: Page, title: string): Promise<void> {
  await card(page, title).locator('.note-title').click()
  await expect(focusView(page)).toBeVisible()
  await expect(page.locator('.focus-title')).toHaveValue(title)
}

async function closeNote(page: Page): Promise<void> {
  await focusView(page).getByRole('button', { name: 'Back', exact: true }).click()
  await expect(focusView(page)).toBeHidden()
}

/** The card's menu, open, and its q entry. */
async function cardMenuItem(page: Page, title: string): Promise<Locator> {
  const target = card(page, title)
  await target.hover()
  await target.getByRole('button', { name: 'Note actions' }).click()
  const item = page.getByRole('menu', { name: 'Note actions' }).getByRole('menuitemcheckbox', { name: 'Keep in q’s logs' })
  await expect(item).toBeVisible()
  return item
}

/** On or off, as the open note's switch and its line show it. */
async function expectSwitch(page: Page, on: boolean): Promise<void> {
  await expect(qSwitch(page)).toHaveAttribute('aria-checked', String(on))
  await expect(qLine(page)).toHaveText(on ? ON_LINE : OFF_LINE)
  await expect(qSwitch(page)).toHaveAccessibleDescription(on ? ON_LINE : OFF_LINE)
}

// ---------------------------------------------------------------- defaults, flips, restart

test('a dated trade note and a session log are on, a lecture note is off; the switch flips by mouse, keyboard and menu, and is kept through a restart', async () => {
  const ctx = await started()
  const { app, page, dataDir } = ctx
  const errors = await collectConsoleErrors(page)
  const before = { trade: await stored(app, TRADE_ID), lecture: await stored(app, LECTURE_ID), log: await stored(app, LOG_ID) }

  // Before he touches anything: the defaults, and nothing stored.
  await openCard(page, TRADE)
  await expectSwitch(page, true)
  await shot(page, 'trade-on')
  await closeNote(page)
  await openCard(page, LOG)
  await expectSwitch(page, true)
  await closeNote(page)
  await openCard(page, LECTURE)
  await expectSwitch(page, false)
  await shot(page, 'lecture-off')
  expect(await Promise.all([TRADE_ID, LECTURE_ID, LOG_ID].map((id) => storedQ(app, id)))).toEqual([null, null, null])

  // The mouse: the lecture note on. Stored at once, through the note's own save.
  await qSwitch(page).click()
  await expectSwitch(page, true)
  await expect.poll(() => storedQ(app, LECTURE_ID)).toMatchObject({ on: true })
  const at = ((await storedQ(app, LECTURE_ID)) as { at: number }).at
  expect(Math.abs(at - TUESDAY_MORNING)).toBeLessThan(60_000)

  // The keyboard: Shift+Tab from the title reaches the switch; Space and Enter flip it.
  await page.locator('.focus-title').focus()
  await page.keyboard.press('Shift+Tab')
  await expect(qSwitch(page)).toBeFocused()
  await page.keyboard.press('Space')
  await expectSwitch(page, false)
  await expect.poll(() => storedQ(app, LECTURE_ID)).toMatchObject({ on: false })
  await page.keyboard.press('Enter')
  await expectSwitch(page, true)
  await expect.poll(() => storedQ(app, LECTURE_ID)).toMatchObject({ on: true })
  await expect(focusView(page)).toBeVisible()
  await closeNote(page)

  // The session log off, at its top.
  await openCard(page, LOG)
  await qSwitch(page).click()
  await expectSwitch(page, false)
  await expect.poll(() => storedQ(app, LOG_ID)).toMatchObject({ on: false })
  await closeNote(page)

  // From the board: the card's menu shows the same switch, ticked while q keeps the note.
  let item = await cardMenuItem(page, LOG)
  await expect(item).toHaveAttribute('aria-checked', 'false')
  await page.keyboard.press('Escape')
  item = await cardMenuItem(page, TRADE)
  await expect(item).toHaveAttribute('aria-checked', 'true')
  await item.click()
  await expect.poll(() => storedQ(app, TRADE_ID)).toMatchObject({ on: false })
  item = await cardMenuItem(page, TRADE)
  await expect(item).toHaveAttribute('aria-checked', 'false')
  await item.click()
  await expect.poll(() => storedQ(app, TRADE_ID)).toMatchObject({ on: true })

  // None of his words changed, and no Edited stamp moved.
  expect(writing(await stored(app, TRADE_ID))).toEqual(writing(before.trade))
  expect(writing(await stored(app, LECTURE_ID))).toEqual(writing(before.lecture))
  expect(writing(await stored(app, LOG_ID))).toEqual(writing(before.log))
  expect((await stored(app, LOG_ID)).extra).toMatchObject({ sessionLog: MONDAY, q: { on: false } })

  // A restart: each note as he left it.
  await stop(ctx)
  const again = await relaunch(dataDir)
  const errorsAfter = await collectConsoleErrors(again.page)
  for (const [title, on] of [
    [TRADE, true],
    [LECTURE, true],
    [LOG, false]
  ] as const) {
    await openCard(again.page, title)
    await expectSwitch(again.page, on)
    await closeNote(again.page)
  }
  expect(errors).toEqual([])
  expect(errorsAfter).toEqual([])
})

// ---------------------------------------------------------------- q reads nothing of a note switched off

test('a session log switched off gives q nothing: it leaves the day page and the trade page, and comes back when switched on', { tag: '@mac' }, async () => {
  const ctx = await started()
  const { app, page, dataDir } = ctx
  const errors = await collectConsoleErrors(page)
  const dayPage = page.getByTestId('day-page')
  const entryPage = page.getByTestId('entry-page')
  const openMonday = async (): Promise<void> => {
    await openCalendar(page)
    await page.locator(`[data-testid="calendar-day"][data-day="${MONDAY}"]`).click()
    await expect(dayPage).toBeVisible()
  }

  // On by default: Monday's page has the log's line among his notes of that day, and Monday's trade links it.
  await openMonday()
  await expect(hisNotes(page)).toContainText('London low swept')
  await dayPage.getByTestId('day-card-open').first().click()
  await expect(entryPage).toBeVisible()
  await expect(entryPage.getByTestId('link-session-log')).toBeVisible()

  // He opens the log from the trade and switches it off.
  await entryPage.getByTestId('link-session-log').getByRole('button').click()
  await expect(page.locator('.app')).toHaveAttribute('data-tab', 'notes')
  await expect(editorBody(page)).toContainText('London low swept')
  await expectSwitch(page, true)
  await qSwitch(page).click()
  await expectSwitch(page, false)
  await expect.poll(() => storedQ(app, LOG_ID)).toMatchObject({ on: false })
  await closeNote(page)

  // Back in Trades: the trade no longer links it, and Monday's page no longer shows it.
  await tabTrades(page).click()
  await expect(entryPage).toBeVisible()
  await expect(entryPage.getByTestId('entry-links')).toBeVisible()
  await expect(entryPage.getByTestId('link-session-log')).toHaveCount(0)
  await page.getByTestId('page-back').click()
  await expect(dayPage).toBeVisible()
  await expect(hisNotes(page)).toHaveCount(0)
  await expect(dayPage).not.toContainText('London low swept')
  // His words are all still in the note.
  expect((await stored(app, LOG_ID)).plainText).toBe(LOG_WORDS)

  // Still off after a restart.
  await stop(ctx)
  const again = await relaunch(dataDir)
  const errorsAfter = await collectConsoleErrors(again.page)
  await openCalendar(again.page)
  await again.page.locator(`[data-testid="calendar-day"][data-day="${MONDAY}"]`).click()
  await expect(again.page.getByTestId('day-page')).toBeVisible()
  await expect(again.page.getByTestId('day-trades')).toBeVisible()
  await expect(hisNotes(again.page)).toHaveCount(0)

  // Switched on again from the board: Monday's page shows it at once.
  await tabNotes(again.page).click()
  const item = await cardMenuItem(again.page, LOG)
  await item.click()
  await expect.poll(() => storedQ(again.app, LOG_ID)).toMatchObject({ on: true })
  await tabTrades(again.page).click()
  await expect(hisNotes(again.page)).toContainText('London low swept')
  expect(errors).toEqual([])
  expect(errorsAfter).toEqual([])
})

test('a session log that cannot be drawn: the day page has its words, and everything else as it is', async () => {
  expectWindowError(/made up/)
  const { page, dataDir } = await started()
  await openCalendar(page)
  // A bug that shows only on this one text, wherever a note is drawn.
  await page.evaluate((words) => {
    const real = Array.prototype.map
    Array.prototype.map = function (this: unknown[], ...args: Parameters<typeof real>) {
      if ((this[0] as { text?: string } | undefined)?.text === words) throw new Error('made up, one odd log')
      return real.apply(this, args)
    } as typeof real
  }, LOG_WORDS)
  await page.locator(`[data-testid="calendar-day"][data-day="${MONDAY}"]`).click()
  const words = hisNotes(page).getByTestId('day-note-words')
  await expect(words).toHaveText(LOG_WORDS)
  await expect(page.getByTestId('day-page').getByTestId('day-card-open')).toHaveCount(1)
  await expect(page.locator('[data-testid=view-broken]:visible')).toHaveCount(0)
  expect(readFileSync(join(dataDir, 'library', 'errors.log'), 'utf8')).toMatch(/a line of his day: Error: made up, one odd log/)
  // They still open the note.
  await words.click()
  await expect(page.locator('.focus-title')).toHaveValue(LOG)
})

// ---------------------------------------------------------------- a new note

test('a new note follows its heading until he flips it, and a flip before the first word is kept', async () => {
  const ctx = await launch({ size: SIZE })
  live.push(ctx)
  dirs.add(ctx.dataDir)
  const { app, page } = ctx
  const errors = await collectConsoleErrors(page)
  const notesWith = async (words: string): Promise<StoredNote[]> => (await app.evaluate(() => (globalThis as unknown as { __tnTest: Handle }).__tnTest.library.listLive())).filter((note) => note.plainText.includes(words))

  // An empty draft is off; its first line decides while there is no title, then the title does.
  await clickEmptySpace(page)
  await expect(focusView(page)).toBeVisible()
  await expectSwitch(page, false)
  await page.keyboard.type('11/16 trade notes')
  await expectSwitch(page, true)
  await page.keyboard.press('Enter')
  await page.keyboard.type('Long MES off the sweep of the London low.')
  await expectSwitch(page, true)
  await page.locator('.focus-title').fill('Order block lecture notes')
  await expectSwitch(page, false)
  await page.locator('.focus-title').fill('')
  await expectSwitch(page, true)
  await page.keyboard.press('Control+Enter')
  await expect(focusView(page)).toBeHidden()
  // He never flipped it: nothing is stored, the note follows its default.
  await expect.poll(async () => (await notesWith('Long MES off the sweep')).length).toBe(1)
  expect((await notesWith('Long MES off the sweep'))[0]!.extra).toEqual({})

  // Flipped before the first word: kept until the note is first written, then stored with it.
  await clickEmptySpace(page)
  await expect(focusView(page)).toBeVisible()
  await qSwitch(page).click()
  await expectSwitch(page, true)
  await editorBody(page).click()
  await page.keyboard.type('Judas swing: the false move after the midnight open.')
  await expectSwitch(page, true)
  await page.keyboard.press('Control+Enter')
  await expect(focusView(page)).toBeHidden()
  await expect.poll(async () => (await notesWith('Judas swing'))[0]?.extra.q ?? null).toMatchObject({ on: true })

  // A draft flipped and left empty leaves nothing behind.
  const count = (await app.evaluate(() => (globalThis as unknown as { __tnTest: Handle }).__tnTest.library.listLive())).length
  await clickEmptySpace(page)
  await qSwitch(page).click()
  await closeNote(page)
  expect((await app.evaluate(() => (globalThis as unknown as { __tnTest: Handle }).__tnTest.library.listLive())).length).toBe(count)
  expect(errors).toEqual([])
})

// ---------------------------------------------------------------- a note of pictures only

test('a note of pictures only follows its first caption, as the board names it', async () => {
  const shots = [
    { id: randomUUID(), caption: '12/14 trades: NY AM long off the London low', on: true },
    { id: randomUUID(), caption: 'Order block lecture: the breaker', on: false }
  ]
  const first = await launch({ size: SIZE })
  dirs.add(first.dataDir)
  await first.app.evaluate(
    (_electron, input) => {
      const { library } = (globalThis as unknown as { __tnTest: Handle }).__tnTest
      for (const shot of input.shots) {
        const image = library.importImage({ bytes: new Uint8Array(Buffer.from(input.png, 'base64')), name: 'chart.png', width: 320, height: 200, preview: null })
        const content = { type: 'doc', content: [{ type: 'noteImage', attrs: { attachmentId: image.id, width: 100, caption: shot.caption, naturalWidth: 320, naturalHeight: 200 } }] }
        library.db.createNote({ id: shot.id, title: null, content, tags: [], placement: { kind: 'row', index: 0 } })
      }
    },
    { png: makePng(320, 200, [40, 120, 200]).toString('base64'), shots }
  )
  await first.quit()
  const { page } = await relaunch(first.dataDir)
  const errors = await collectConsoleErrors(page)

  for (const shot of shots) {
    const target = page.locator(`.board > .note[aria-label="Note: ${shot.caption}"]`)
    await expect(target).toBeVisible()
    // The board's menu shows the switch as every q reader sees it,
    await target.hover()
    await target.getByRole('button', { name: 'Note actions' }).click()
    const menu = page.getByRole('menu', { name: 'Note actions' })
    await expect(menu.getByRole('menuitemcheckbox', { name: 'Keep in q’s logs' })).toHaveAttribute('aria-checked', String(shot.on))
    // and so does the open note, before he touches anything.
    await menu.getByRole('menuitem', { name: 'Open' }).click()
    await expect(focusView(page)).toBeVisible()
    await expectSwitch(page, shot.on)
    await closeNote(page)
  }
  expect(errors).toEqual([])
})

// ---------------------------------------------------------------- the look

/** WCAG contrast of two opaque CSS colours ("rgb(r, g, b)"). */
function contrast(a: string, b: string): number {
  const luminance = (css: string): number => {
    const [r, g, bl] = (css.match(/[\d.]+/g) ?? []).slice(0, 3).map((part) => {
      const c = Number(part) / 255
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
    })
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * bl!
  }
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi! + 0.05) / (lo! + 0.05)
}

async function setTheme(page: Page, theme: 'Charcoal' | 'Midnight' | 'Paper'): Promise<void> {
  await page.keyboard.press('Control+,')
  await page.getByRole('radiogroup', { name: 'Theme' }).getByRole('radio', { name: theme }).click()
  await page.keyboard.press('Escape')
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme.toLowerCase())
}

/** What the switch looks like once it has settled (its slide and fade done): its size, its colours and its line's. */
async function looks(page: Page) {
  await expect.poll(() => qSwitch(page).evaluate((element) => element.getAnimations({ subtree: true }).length)).toBe(0)
  return qSwitch(page).evaluate((element) => {
    const thumb = element.querySelector('.q-switch-thumb')!
    const line = document.querySelector('[data-testid="q-line"]')!
    const box = element.getBoundingClientRect()
    return {
      width: box.width,
      height: box.height,
      track: getComputedStyle(element).backgroundColor,
      thumb: getComputedStyle(thumb).backgroundColor,
      letter: getComputedStyle(thumb).color,
      lineSize: parseFloat(getComputedStyle(line).fontSize),
      lineColor: getComputedStyle(line).color,
      ground: getComputedStyle(document.body).backgroundColor
    }
  })
}

test('the switch is small and readable in the three themes, and fits a narrow window', async () => {
  const { page, app } = await started()
  for (const theme of ['Charcoal', 'Midnight', 'Paper'] as const) {
    await setTheme(page, theme)
    await openCard(page, LECTURE)
    // Measured with the pointer away, so no hover colour is read.
    await page.mouse.move(SIZE.width - 10, SIZE.height - 10)
    const off = await looks(page)
    await qSwitch(page).click()
    await expectSwitch(page, true)
    await page.mouse.move(SIZE.width - 10, SIZE.height - 10)
    const on = await looks(page)
    await shot(page, `${theme.toLowerCase()}-on`)
    await qSwitch(page).click()
    await expectSwitch(page, false)
    await shot(page, `${theme.toLowerCase()}-off`)
    for (const look of [off, on]) {
      // Small: a pill no taller than a line of the bar's text, and its line in small print.
      expect(look.height, theme).toBeLessThanOrEqual(20)
      expect(look.width, theme).toBeLessThanOrEqual(36)
      expect(look.lineSize, theme).toBeLessThanOrEqual(13)
      // The "q" on the thumb can be read.
      expect(contrast(look.letter, look.thumb), `${theme}: the q on its thumb`).toBeGreaterThanOrEqual(3)
      // So can the line beside it, in both states: off is the private one, and only its line says so.
      expect(contrast(look.lineColor, look.ground), `${theme}: the line beside the switch`).toBeGreaterThanOrEqual(4.5)
    }
    // The line does not fade when q leaves the note alone.
    expect(off.lineColor, theme).toBe(on.lineColor)
    // On and off do not look the same.
    expect(on.track, theme).not.toBe(off.track)
    expect(on.thumb, theme).not.toBe(off.thumb)
    await closeNote(page)
  }

  // A narrow window: the switch and its line stay whole, with no sideways scroll.
  await setWindowSize(app, page, 420, 800)
  await openCard(page, LECTURE)
  await expectSwitch(page, false)
  await shot(page, 'narrow')
  const fit = await page.evaluate(() => {
    const row = document.querySelector('[data-testid="q-row"]')!.getBoundingClientRect()
    const column = document.querySelector('.focus-column')!.getBoundingClientRect()
    const scroll = document.querySelector('.focus-scroll')!
    return { inside: row.left >= column.left - 1 && row.right <= column.right + 1, sideways: scroll.scrollWidth - scroll.clientWidth }
  })
  expect(fit).toEqual({ inside: true, sideways: 0 })
  await expect(qLine(page)).toBeVisible()
})
