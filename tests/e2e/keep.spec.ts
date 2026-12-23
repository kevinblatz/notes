/**
 * Nothing he writes or pastes is lost: every box, times every way out of it.
 *
 * A box is where he types (the note, its title, a caption, the day's box, the words on a trade, the
 * quick note strip …). A way out is anything that takes it away from him: Esc, Ctrl+Enter, another
 * tab, Back, Alt+arrows, the window hidden, the computer going to sleep, Quit, Windows shutting
 * down, the page crashing, the app killed. For each pair a word of its own is typed at the end of
 * what is there and the way out taken at once; the word must be in the notes file, in that box's
 * own place, once.
 */
import { join } from 'node:path'
import type { ElectronApplication, Page } from '@playwright/test'
import { expect, test } from './fixtures'
import { clickEmptySpace, copyImageToClipboard, editorBody, focusView, makePng, noteByText, storedNotes } from './helpers'
import { crash, expectWindowError, launch, removeDataDir, type Launched } from './launch'
import { blankEntry, boxInput, dayRecord, FRIDAY, FRIDAY_MORNING, fromFile, legOf, logRows, openCalendar, openTrades, scoredTrade, seedJournal, storedDays, storedEntries, storedLog, tabNotes, tabTrades } from './trades-helpers'

interface Handles {
  __tnTest: {
    setNow: (ms: number) => void
    windows: { hide: () => void; show: (focus: boolean) => void }
    shortcuts: { trigger: (id: string) => boolean }
    testHooks: { quitChoice: 'ask' | 'keep' | 'quit' }
    quit: () => Promise<boolean>
    library: { getDrafts: () => Record<string, string>; getPageStore: (chat: boolean) => Record<string, string> }
  }
}

let ctx: Launched
const setNow = (at = FRIDAY_MORNING): Promise<void> => ctx.app.evaluate((_electron, ms) => (globalThis as unknown as Handles).__tnTest.setNow(ms), at)
/** 8:15 in Chicago: the day's page has a line for the plan until 8:30, and after that when it holds one. */
const BEFORE_THE_OPEN = FRIDAY_MORNING - 75 * 60_000
async function start(dataDir?: string): Promise<void> {
  ctx = await launch({ size: { width: 1000, height: 1000 }, ...(dataDir ? { dataDir } : {}) })
  await setNow()
}
test.beforeEach(() => start())
test.afterEach(async () => {
  await ctx.quit()
  removeDataDir(ctx.dataDir)
})

const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))
const press = (id: string): Promise<void> => ctx.app.evaluate((_electron, name) => void (globalThis as unknown as Handles).__tnTest.shortcuts.trigger(name), id)
const drafts = (app: ElectronApplication): Promise<Record<string, string>> => app.evaluate(() => (globalThis as unknown as Handles).__tnTest.library.getDrafts())

// ---------------------------------------------------------------- the places

/** Esc until nothing is open over the page (each one closes one thing). */
async function escapeFrom(page: Page, selector: string): Promise<void> {
  for (let i = 0; i < 8 && (await page.locator(selector).first().isVisible()); i++) {
    await page.keyboard.press('Escape')
    await pause(120)
  }
  await expect(page.locator(selector)).toHaveCount(0)
}
async function toBoard(page: Page): Promise<void> {
  await escapeFrom(page, '[data-strip]')
  await tabNotes(page).click()
  await escapeFrom(page, '[data-testid="focus-view"]')
}
async function toTrades(page: Page, view: 'log' | 'calendar'): Promise<void> {
  await escapeFrom(page, '[data-strip]')
  await tabTrades(page).click()
  await expect(page.getByTestId('trades')).toHaveAttribute('data-loaded', 'true')
  await escapeFrom(page, '.trades-page')
  if (view === 'log') {
    await openTrades(page, { view: 'stay' })
    await page.getByTestId('trades-tab-log').click()
  } else await openCalendar(page)
}
async function toNote(page: Page): Promise<void> {
  await toBoard(page)
  await noteByText(page, 'monday').locator('.prose p').first().click()
  await expect(editorBody(page)).toBeFocused()
}
async function toTrade(page: Page): Promise<void> {
  await toTrades(page, 'log')
  // By its place: once it has a name, the row says that and not its words.
  await expect(logRows(page)).toHaveCount(3)
  await logRows(page).nth(1).click()
  await expect(page.getByTestId('entry-page')).toBeVisible()
}
const toDay =
  (book: 'eval' | 'funded') =>
  async (page: Page): Promise<void> => {
    await toTrades(page, 'calendar')
    if ((await page.getByTestId('trades').getAttribute('data-book')) !== book) await page.getByTestId('book-switch').click()
    await expect(page.getByTestId('trades')).toHaveAttribute('data-book', book)
    await page.keyboard.press('Control+n')
    await expect(page.getByTestId('day-box')).toBeFocused()
  }
const chart = (colour: number): Buffer => makePng(640, 360, [colour, 160, 150])

const threeTrades = () => [
  scoredTrade('the first', 200, 20_000, { entryMin: 575, exitMin: 580 }),
  scoredTrade('the second', -100, -10_000, { entryMin: 600, exitMin: 605, loggedAt: FRIDAY_MORNING + 60_000 }),
  scoredTrade('the third', 100, 10_000, { entryMin: 630, exitMin: 635, loggedAt: FRIDAY_MORNING + 120_000 })
]
const secondTrade = async (app: ElectronApplication) => (await storedLog(app)).filter((entry) => entry.data.rawText.startsWith('the second'))
const daysOf = async (app: ElectronApplication, book: 'eval' | 'funded') => (await storedDays(app)).filter((day) => day.data.day === FRIDAY && (day.data.book ?? 'eval') === book)

type Block = { type: string; attrs?: { caption?: string }; content?: Block[] }
const captions = (content: unknown): string[] => ((content as Block).content ?? []).flatMap((node) => (node.type === 'noteImage' ? [node.attrs?.caption ?? ''] : []))

// ---------------------------------------------------------------- the boxes

interface Box {
  name: string
  kind: 'note' | 'page' | 'strip' | 'q'
  /** Esc gives up what is half typed here, as in a figure: a name he picks, not his words. */
  escGivesUp?: boolean
  /** What is there before (through the library, or by hand). */
  before?: () => Promise<void>
  /** From anywhere in the window into this box, with the caret at the end of what it holds. */
  open: (page: Page) => Promise<void>
  /** What the notes file holds of this box, in its own place and nowhere else. */
  stored: (app: ElectronApplication) => Promise<string>
}

/** A note with words, a title and a chart. */
const withNote = async (): Promise<void> => {
  const { app, page } = ctx
  await clickEmptySpace(page)
  await page.keyboard.type('monday')
  await copyImageToClipboard(app, chart(40))
  await page.keyboard.press('Control+v')
  await expect(page.locator('.image-node img')).toBeVisible()
  await page.keyboard.press('Control+Enter')
  await expect(focusView(page)).toHaveCount(0)
}
const withTrades = async (): Promise<void> => void (await seedJournal(ctx.app, threeTrades()))

const NOTE_BOXES: Box[] = [
  {
    name: 'the words of a note',
    kind: 'note',
    before: withNote,
    open: async (page) => {
      await toNote(page)
      await editorBody(page).locator('p').first().click()
      await page.keyboard.press('End')
    },
    stored: async (app) => (await storedNotes(app)).map((note) => note.plainText).join('\n')
  },
  {
    name: 'the title of a note',
    kind: 'note',
    before: withNote,
    open: async (page) => {
      await toNote(page)
      await page.locator('.focus-title').click()
      await page.keyboard.press('Control+End')
    },
    stored: async (app) => (await storedNotes(app)).map((note) => note.title ?? '').join('\n')
  },
  {
    name: 'the caption of a chart in a note',
    kind: 'note',
    before: withNote,
    open: async (page) => {
      await toNote(page)
      await page.locator('.image-node img').click()
      await page.locator('.image-caption').click()
      await page.keyboard.press('Control+End')
    },
    stored: async (app) => (await storedNotes(app)).flatMap((note) => captions(note.content)).join('\n')
  },
  {
    name: 'a new tag',
    kind: 'note',
    escGivesUp: true,
    before: withNote,
    open: async (page) => {
      await toNote(page)
      await page.locator('.tag-add').click()
    },
    // A tag is one word: one he is still in the middle of, with the window hidden for a moment, is still his to finish.
    stored: async (app) => {
      const field = ctx.page.getByRole('textbox', { name: 'New tag' })
      return [...(await storedNotes(app)).flatMap((note) => note.tags), (await field.isVisible()) ? await field.inputValue() : ''].join('\n')
    }
  }
]

/** The day's box, what it was placed as, and what is still in it. */
const dayWords = (book: 'eval' | 'funded') => async (app: ElectronApplication) =>
  [
    ...(await daysOf(app, book)).flatMap((day) => (day.data.dayNotes?.writeUps ?? []).map((item) => item.text)),
    (await drafts(app))[`day.${book}.${FRIDAY}`] ?? ''
  ].join('\n')

const PAGE_BOXES: Box[] = [
  { name: 'the box of a day', kind: 'page', open: toDay('eval'), stored: dayWords('eval') },
  { name: 'the box of a Funded day', kind: 'page', open: toDay('funded'), stored: dayWords('funded') },
  {
    name: 'the plan of a day',
    kind: 'page',
    before: () => setNow(BEFORE_THE_OPEN),
    open: async (page) => {
      await toDay('eval')(page)
      await page.getByTestId('day-plan').click()
      await page.keyboard.press('Control+End')
    },
    stored: async (app) => (await daysOf(app, 'eval')).map((day) => day.data.dayNotes?.morning ?? '').join('\n')
  },
  {
    name: 'the plan of a Funded day',
    kind: 'page',
    before: () => setNow(BEFORE_THE_OPEN),
    open: async (page) => {
      await toDay('funded')(page)
      await page.getByTestId('day-plan').click()
      await page.keyboard.press('Control+End')
    },
    stored: async (app) => (await daysOf(app, 'funded')).map((day) => day.data.dayNotes?.morning ?? '').join('\n')
  },
  {
    name: 'the words about a day',
    kind: 'page',
    before: async () => void (await seedJournal(ctx.app, [dayRecord(FRIDAY, { rawText: 'about it' })])),
    open: async (page) => {
      await toDay('eval')(page)
      await page.getByTestId('day-about-words').click()
      await page.keyboard.press('Control+End')
    },
    stored: async (app) => (await daysOf(app, 'eval')).map((day) => day.data.rawText).join('\n')
  },
  {
    name: 'the words on a trade',
    kind: 'page',
    before: withTrades,
    open: async (page) => {
      await toTrade(page)
      await page.getByTestId('entry-edit-words').click()
      await expect(page.getByTestId('entry-words-input')).toBeFocused()
      await page.keyboard.press('Control+End')
    },
    stored: async (app) => (await secondTrade(app)).map((entry) => entry.data.rawText).join('\n')
  },
  {
    name: 'the name of a trade',
    kind: 'page',
    before: withTrades,
    open: async (page) => {
      await toTrade(page)
      await page.getByTestId('trade-name').click()
      await page.keyboard.press('End')
    },
    stored: async (app) => (await secondTrade(app)).map((entry) => entry.data.label ?? '').join('\n')
  },
  {
    name: 'the caption of a chart on a trade',
    kind: 'page',
    before: async () => {
      const { app, page } = ctx
      await withTrades()
      await toTrade(page)
      await copyImageToClipboard(app, chart(90))
      await page.keyboard.press('Control+v')
      await expect.poll(async () => (await secondTrade(app))[0]!.data.shots.length).toBe(1)
    },
    open: async (page) => {
      await toTrade(page)
      await page.getByTestId('shot-caption').click()
      await page.keyboard.press('Control+End')
    },
    stored: async (app) => (await secondTrade(app)).flatMap((entry) => entry.data.shots.map((shot) => shot.caption)).join('\n')
  },
  {
    name: 'the words asked for while going through the day',
    kind: 'page',
    // A trade without words for every way out: once it has some it is not asked about again.
    before: async () => void (await seedJournal(ctx.app, Array.from({ length: 14 }, (_, index) => fromFile(blankEntry({ entryMin: 540 + index * 5, exitMin: 542 + index * 5, loggedAt: FRIDAY_MORNING + index * 1000, legs: [legOf(null, 1000)] }))))),
    open: async (page) => {
      await toDay('eval')(page)
      await page.getByTestId('day-go-through').click()
      await expect(page.getByTestId('entry-words-input')).toBeFocused()
    },
    stored: async (app) => (await storedLog(app)).map((entry) => entry.data.rawText).join('\n')
  }
]

const LESSON: Box = {
  name: 'the lesson of a trade in Study',
  kind: 'page',
  before: withTrades,
  open: async (page) => {
    await toTrades(page, 'log')
    await page.getByTestId('trades-tab-study').click()
    await page.getByTestId('study-door-replay').click()
    await expect(page.getByTestId('study-player')).toBeVisible()
    await page.locator('.trades-page').focus()
    if (!(await page.getByTestId('study-lesson').isVisible())) await page.keyboard.press('Space')
    await page.getByTestId('study-lesson').click()
    await page.keyboard.press('End')
  },
  stored: async (app) => (await storedLog(app)).map((entry) => entry.data.review.lesson).join('\n')
}

const STRIP_BOXES: Box[] = [
  {
    name: 'the quick note strip',
    kind: 'strip',
    open: async (page) => {
      await escapeFrom(page, '[data-strip]')
      await press('quickNote')
      await expect(page.locator('.quick-note-input')).toBeFocused()
    },
    // The day's log, and the line that is still in the strip.
    stored: async (app) => [...(await storedNotes(app)).map((note) => note.plainText), (await drafts(app))['quick-note'] ?? ''].join('\n')
  },
  {
    name: 'the quick trade box',
    kind: 'strip',
    open: async (page) => {
      await escapeFrom(page, '[data-strip]')
      await press('logTrade')
      await expect(boxInput(page, 'overlay')).toBeFocused()
      await page.keyboard.press('Control+End')
    },
    stored: async (app) => (await storedEntries(app)).map((entry) => entry.data.rawText).join('\n')
  }
]

/** What Q keeps of what he tells it, in the notes file (shared/pageStore.ts): his lines and his rules. */
const toldQ = async (app: ElectronApplication): Promise<string[]> => {
  const kept = await app.evaluate(() => (globalThis as unknown as Handles).__tnTest.library.getPageStore(true))
  return Object.entries(kept).flatMap(([key, text]) =>
    key.startsWith('tn.q.days.chat.')
      ? (JSON.parse(text) as Array<{ who: string; text: string }>).filter((line) => line.who === 'You').map((line) => line.text)
      : key === 'tn.q.coach.1'
        ? (JSON.parse(text) as { facts: Array<{ text: string }> }).facts.map((fact) => fact.text)
        : []
  )
}
const toQ = async (page: Page): Promise<void> => {
  await toBoard(page)
  await page.getByTestId('tab-q').click()
  await expect(page.getByTestId('q-root')).toBeVisible()
}
const Q_BOXES: Box[] = [
  {
    name: 'the message to Q',
    kind: 'q',
    open: async (page) => {
      await toQ(page)
      await page.getByRole('textbox', { name: 'Message Q' }).click()
      await page.keyboard.press('Control+End')
    },
    // In the box, or said to Q once he has sent it.
    stored: async (app) => [(JSON.parse((await drafts(app))['q'] ?? '{}') as { draft?: string }).draft ?? '', ...(await toldQ(app))].join('\n')
  },
  {
    name: 'a new rule for Q',
    kind: 'q',
    open: async (page) => {
      await toQ(page)
      await page.getByRole('button', { name: 'Q settings' }).click()
      await page.getByRole('navigation', { name: 'Settings sections' }).getByRole('button', { name: 'Memory' }).click()
      await page.getByLabel('Memory text').click()
      await page.keyboard.press('Control+End')
    },
    stored: async (app) => [(await drafts(app))['q-rule'] ?? '', ...(await toldQ(app))].join('\n')
  }
]

const BOXES = [...NOTE_BOXES, ...PAGE_BOXES, LESSON, ...STRIP_BOXES, ...Q_BOXES]

// ---------------------------------------------------------------- the ways out

interface Way {
  name: string
  kinds: Array<Box['kind']>
  go: (page: Page, app: ElectronApplication) => Promise<void>
}
const key = (name: string, keys: string, kinds: Way['kinds']): Way => ({ name, kinds, go: (page) => page.keyboard.press(keys) })
const everywhere: Way['kinds'] = ['note', 'page', 'strip', 'q']

/** Those the app goes on after. */
const WAYS: Way[] = [
  key('Esc', 'Escape', everywhere),
  key('Ctrl+Enter', 'Control+Enter', everywhere),
  key('the Trades tab', 'Control+2', ['note', 'q']),
  key('the Notes tab', 'Control+1', ['page', 'q']),
  key('Alt+Left', 'Alt+ArrowLeft', ['page']),
  key('Alt+Right', 'Alt+ArrowRight', ['page']),
  key('Find', 'Control+k', ['note', 'page', 'q']),
  { name: 'Back', kinds: ['note'], go: (page) => page.locator('.focus-bar').getByRole('button', { name: 'Back' }).click() },
  { name: 'Back', kinds: ['page'], go: (page) => page.getByTestId('page-back').click() },
  {
    name: 'the window hidden by the hotkey',
    kinds: everywhere,
    go: async (_page, app) => {
      await app.evaluate(() => (globalThis as unknown as Handles).__tnTest.shortcuts.trigger('toggle'))
      await pause(300)
      await app.evaluate(() => (globalThis as unknown as Handles).__tnTest.windows.show(true))
    }
  },
  { name: 'sleep', kinds: everywhere, go: (_page, app) => app.evaluate(({ powerMonitor }) => void (powerMonitor as unknown as NodeJS.EventEmitter).emit('suspend')) }
]

/** A word for each way out: ordinary ones, that nothing corrects, reads as a figure or takes for a trade. */
const WORDS = ['apple', 'bridge', 'candle', 'dragon', 'eagle', 'forest', 'garden', 'hammer', 'island', 'jungle', 'kitchen', 'lemon', 'marble', 'needle']
const times = (text: string, word: string): number => text.toLowerCase().split(word).length - 1

for (const box of BOXES) {
  test(`${box.name}: every way out but the last ones`, async () => {
    test.setTimeout(150_000)
    await box.before?.()
    if (box.escGivesUp) {
      await box.open(ctx.page)
      await ctx.page.keyboard.type('halfway')
      await ctx.page.keyboard.press('Escape')
      await pause(600)
      expect(times(await box.stored(ctx.app), 'halfway')).toBe(0)
    }
    const ways = WAYS.filter((way) => way.kinds.includes(box.kind) && !(box.escGivesUp && way.name === 'Esc'))
    for (const [index, way] of ways.entries()) {
      const word = WORDS[index]!
      await box.open(ctx.page)
      await ctx.page.keyboard.type(` ${word}`)
      await way.go(ctx.page, ctx.app)
      await expect.poll(async () => times(await box.stored(ctx.app), word), { message: `${box.name}, ${way.name}` }).toBe(1)
      if (way.name === 'Find') await ctx.page.keyboard.press('Escape')
      // The window is back and so is the caret: he finishes what he had half typed.
      if (box.escGivesUp && /hidden|sleep/.test(way.name)) await ctx.page.keyboard.press('Enter')
    }
    // All of them, each once: nothing was put back over, or stored twice.
    const each = async (): Promise<number[]> => {
      const all = await box.stored(ctx.app)
      return ways.map((_way, index) => times(all, WORDS[index]!))
    }
    await expect.poll(each).toEqual(ways.map(() => 1))
  })

  test(`${box.name}: Quit, Windows shutting down, the page crashing, the app killed`, async () => {
    test.setTimeout(150_000)
    expectWindowError(/page crashed/)
    await box.before?.()
    const type = async (word: string): Promise<void> => {
      await box.open(ctx.page)
      await ctx.page.keyboard.type(` ${word}`)
    }
    const holds = async (word: string): Promise<number> => times(await box.stored(ctx.app), word)

    await type('apple')
    await ctx.quit()
    await start(ctx.dataDir)
    expect(await holds('apple')).toBe(1)

    // Windows asks the window to end, and ends it whether it is done or not.
    await type('bridge')
    await ctx.app.evaluate(async ({ BrowserWindow }) => {
      const win = BrowserWindow.getAllWindows()[0]! as unknown as NodeJS.EventEmitter
      win.emit('query-session-end', { preventDefault: () => undefined })
      await new Promise((resolve) => setTimeout(resolve, 1200))
      win.emit('session-end', {})
    })
    await crash(ctx.app)
    await start(ctx.dataDir)
    expect(await holds('bridge')).toBe(1)

    // Nothing says that these are coming: what he typed is in the file a moment after he typed it.
    // (A tag is one word: it is one once he is done with it.)
    await type('candle')
    if (box.name === 'a new tag') await ctx.page.keyboard.press('Enter')
    await expect.poll(() => holds('candle')).toBe(1)
    await ctx.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.webContents.forcefullyCrashRenderer())
    await pause(600)
    await crash(ctx.app)
    await start(ctx.dataDir)
    const all = await box.stored(ctx.app)
    expect(['apple', 'bridge', 'candle'].map((word) => times(all, word))).toEqual([1, 1, 1])
    // And he finds it: the box, opened again, goes on after it.
    await type('dragon')
    await ctx.page.keyboard.press(box.kind === 'page' || box.kind === 'q' ? 'Control+1' : box.kind === 'note' ? 'Control+Enter' : 'Escape')
    await expect.poll(() => holds('dragon')).toBe(1)
    expect(await holds('candle')).toBe(1)
  })
}

// ---------------------------------------------------------------- a price is a figure, not words

test('a figure half typed: Esc gives it up, every other way out stores it', async () => {
  const { app, page } = ctx
  await withTrades()
  const price = async (): Promise<number | null> => (await secondTrade(app))[0]!.data.entryPrice
  const type = async (figure: string): Promise<void> => {
    await toTrade(page)
    await page.getByTestId('trade-entryPrice').click()
    await page.keyboard.press('Control+a')
    await page.keyboard.type(figure)
  }
  const ways: Array<[string, () => Promise<void>]> = [
    ['7401.25', () => page.keyboard.press('Enter')],
    ['7402.25', () => page.keyboard.press('Control+1')],
    ['7404.25', () => page.getByTestId('page-back').click()]
  ]
  for (const [figure, go] of ways) {
    await type(figure)
    await go()
    await expect.poll(price, { message: figure }).toBe(Number(figure) * 100)
  }
  await type('7499')
  await page.keyboard.press('Escape')
  await pause(300)
  expect(await price()).toBe(740_425)

  // One that stands on the page itself, and the next trade by the keyboard: the figure stays with its own trade.
  await toTrade(page)
  await page.getByTestId('fact-legs-toggle').click()
  await page.getByTestId('leg-fees').first().click()
  await page.keyboard.type('4.50')
  await page.keyboard.press('Alt+ArrowRight')
  await expect.poll(async () => (await storedLog(app)).map((entry) => [entry.data.rawText, entry.data.legs[0]!.feesCents]).filter(([, fees]) => fees !== null)).toEqual([['the second', 450]])
})

// ---------------------------------------------------------------- pictures

interface Place {
  name: string
  before?: () => Promise<void>
  open: (page: Page) => Promise<void>
  /** The pictures of the place itself, and all there are. */
  stored: (app: ElectronApplication) => Promise<number>
}
const shotsOf = async (app: ElectronApplication, book: 'eval' | 'funded'): Promise<number> => (await daysOf(app, book)).flatMap((day) => day.data.shots).length
const inNotes = async (app: ElectronApplication): Promise<number> => (await storedNotes(app)).flatMap((note) => captions(note.content)).length
const PLACES: Place[] = [
  {
    name: 'a note',
    before: async () => {
      await clickEmptySpace(ctx.page)
      await ctx.page.keyboard.type('monday')
      await ctx.page.keyboard.press('Control+Enter')
    },
    open: toNote,
    stored: inNotes
  },
  { name: 'a trade', before: withTrades, open: toTrade, stored: async (app) => (await secondTrade(app)).flatMap((entry) => entry.data.shots).length },
  { name: 'a day', open: toDay('eval'), stored: (app) => shotsOf(app, 'eval') },
  { name: 'a Funded day', open: toDay('funded'), stored: (app) => shotsOf(app, 'funded') },
  { name: 'the quick trade box', open: STRIP_BOXES[1]!.open, stored: async (app) => (await storedEntries(app)).filter((entry) => entry.data.kind !== 'day').flatMap((entry) => entry.data.shots).length }
]

for (const place of PLACES) {
  test(`a chart pasted on ${place.name}: it goes there, whatever he does next`, async () => {
    test.setTimeout(120_000)
    await place.before?.()
    const strip = place.name === 'the quick trade box'
    const ways = WAYS.filter((way) => way.kinds.includes(place.name === 'a note' ? 'note' : strip ? 'strip' : 'page') && way.name !== 'Find')
    let pasted = 0
    const paste = async (): Promise<void> => {
      await place.open(ctx.page)
      await copyImageToClipboard(ctx.app, makePng(1920, 1080, [10 + pasted * 15, 90, 200 - pasted * 9]))
      await ctx.page.keyboard.press('Control+v')
      pasted++
    }
    for (const way of ways) {
      await paste()
      await way.go(ctx.page, ctx.app)
      await expect.poll(() => place.stored(ctx.app), { message: way.name }).toBe(pasted)
    }
    await paste()
    await ctx.quit()
    await start(ctx.dataDir)
    expect(await place.stored(ctx.app)).toBe(pasted)
    // Nowhere else: not on the next trade, the day before, or the other calendar's page.
    const everywhereElse = (await storedEntries(ctx.app)).flatMap((entry) => entry.data.shots).length + (await inNotes(ctx.app))
    expect(everywhereElse).toBe(pasted)
  })
}

/** The journal is fetched this much later: a slow disk, or a PC still busy with its own start. The page starts anew, for it may have fetched it already. */
const slowJournal = async (ms: number): Promise<void> => {
  await ctx.app.evaluate(({ ipcMain }, late) => {
    const handlers = (ipcMain as unknown as { _invokeHandlers: Map<string, (...given: unknown[]) => Promise<unknown>> })._invokeHandlers
    const load = handlers.get('tn:journal:load')!
    handlers.set('tn:journal:load', async (...given) => {
      await new Promise((resolve) => setTimeout(resolve, late))
      return load(...given)
    })
  }, ms)
  await ctx.page.reload()
  await ctx.page.waitForSelector('.app[data-ready="true"]')
}
const typeInTheBox = async (word: string): Promise<void> => {
  await press('logTrade')
  await expect(boxInput(ctx.page, 'overlay')).toBeFocused()
  await ctx.page.keyboard.type(word)
}
const inTheBox = async (): Promise<string[]> => (await storedEntries(ctx.app)).map((entry) => entry.data.rawText)

test('the quick trade box before the journal is there: Quit waits until the words are in the file', async () => {
  await slowJournal(5000)
  await typeInTheBox('apple')
  await ctx.quit()
  await start(ctx.dataDir)
  expect(await inTheBox()).toEqual(['apple'])
})

test('words that are still not in the file after ten seconds: Quit asks before it drops them', async () => {
  await slowJournal(14_000)
  await typeInTheBox('bridge')
  const quit = await ctx.app.evaluate(() => {
    const { testHooks, quit } = (globalThis as unknown as Handles).__tnTest
    testHooks.quitChoice = 'keep'
    return quit()
  })
  expect(quit).toBe(false)
  await expect(boxInput(ctx.page, 'overlay')).toHaveValue('bridge')
  await expect.poll(inTheBox, { timeout: 15_000 }).toEqual(['bridge'])
})

test('the window says "saved" and still holds something: Quit asks it again until it holds nothing', async () => {
  const quit = await ctx.app.evaluate(async () => {
    const { windows } = (globalThis as unknown as { __tnTest: { windows: { requestFlush: (ms: number, last: boolean, unsaved: () => boolean) => Promise<string> } } }).__tnTest
    let looks = 0
    const outcome = await windows.requestFlush(2500, true, () => ++looks < 4)
    return { outcome, looks }
  })
  expect(quit).toEqual({ outcome: 'saved', looks: 4 })
})

// ---------------------------------------------------------------- what he can have back

test('a note emptied by a slip is in the Trash with its words, and Undo puts it back', async () => {
  const { app, page } = ctx
  await clickEmptySpace(page)
  await page.keyboard.type('Swept the low, then the reclaim.')
  await page.keyboard.press('Enter')
  await page.keyboard.type('Held to the high.')
  await page.keyboard.press('Control+Enter')
  await noteByText(page, 'Swept').locator('.prose').click()
  await page.keyboard.press('Control+a')
  await page.keyboard.press('Control+x')
  await expect(page.locator('.save-status')).toHaveText('Saved')
  await page.keyboard.press('Escape')
  await expect.poll(() => storedNotes(app)).toEqual([])
  await page.locator('.toast').filter({ hasText: 'Moved to Trash' }).getByRole('button', { name: 'Undo' }).click()
  await expect.poll(async () => (await storedNotes(app)).map((note) => note.plainText)).toEqual(['Swept the low, then the reclaim.\nHeld to the high.'])
  await expect(noteByText(page, 'Held to the high.')).toBeVisible()
})

test('a note typed over keeps what it said: Earlier versions, in both menus, and Undo', async () => {
  const { app, page } = ctx
  const said = async (): Promise<string[]> => (await storedNotes(app)).map((note) => note.plainText)
  await clickEmptySpace(page)
  await page.keyboard.type('Swept the low, then the reclaim.')
  await page.keyboard.press('Control+Enter')
  await noteByText(page, 'Swept').locator('.prose').click()
  await page.keyboard.press('Control+a')
  await page.keyboard.type('ok')
  await page.keyboard.press('Control+Enter')
  await expect.poll(said).toEqual(['ok'])

  // From the board.
  await noteByText(page, 'ok').click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Earlier versions' }).click()
  const list = page.getByRole('menu', { name: 'Earlier versions' })
  await expect(list.getByRole('menuitem')).toHaveCount(1)
  await expect(list.getByRole('menuitem')).toContainText('Swept the low')
  await page.keyboard.press('Enter')
  await expect(editorBody(page)).toHaveText('Swept the low, then the reclaim.')
  await page.locator('.toast').filter({ hasText: 'Brought back' }).getByRole('button', { name: 'Undo' }).click()
  await expect(editorBody(page)).toHaveText('ok')

  // From the note itself: what was there before it was brought back is a version too.
  await editorBody(page).click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Earlier versions' }).click()
  await list.getByRole('menuitem').filter({ hasText: 'Swept the low' }).first().click()
  await page.keyboard.type(' Then flat.')
  await page.keyboard.press('Control+Enter')
  await expect.poll(said).toEqual(['Swept the low, then the reclaim. Then flat.'])
})

test('a quick note left in its strip is in the day’s log after Quit, and after a crash', async () => {
  const strip = STRIP_BOXES[0]!
  const log = async (): Promise<string> => (await storedNotes(ctx.app)).map((note) => note.plainText).join('\n')
  await strip.open(ctx.page)
  await ctx.page.keyboard.type('nothing until ten')
  await ctx.quit()
  await start(ctx.dataDir)
  expect(await log()).toContain('nothing until ten')

  await strip.open(ctx.page)
  await expect(ctx.page.locator('.quick-note-input')).toHaveValue('')
  await ctx.page.keyboard.type('waiting on the reclaim')
  await expect.poll(async () => (await drafts(ctx.app))['quick-note'] ?? '').toContain('waiting on the reclaim')
  await crash(ctx.app)
  await start(ctx.dataDir)
  await expect.poll(log).toContain('waiting on the reclaim')
  expect(times(await log(), 'nothing until ten')).toBe(1)
  await expect.poll(() => drafts(ctx.app)).toEqual({})
})

test('a drawing on its open sheet: Quit puts it in the note, a crash opens it again', async () => {
  const stroke = async (y: number): Promise<void> => {
    const box = (await ctx.page.getByTestId('drawing-space').boundingBox())!
    await ctx.page.mouse.move(box.x + 300, box.y + y)
    await ctx.page.mouse.down()
    await ctx.page.mouse.move(box.x + 500, box.y + y + 60, { steps: 5 })
    await ctx.page.mouse.up()
  }
  await clickEmptySpace(ctx.page)
  await ctx.page.keyboard.type('monday')
  await ctx.page.keyboard.press('Control+Shift+d')
  await expect(ctx.page.getByTestId('drawing-space')).toBeVisible()
  await stroke(300)
  await ctx.quit()
  await start(ctx.dataDir)
  expect(await inNotes(ctx.app)).toBe(1)
  await expect(ctx.page.getByTestId('drawing-space')).toHaveCount(0)

  await toNote(ctx.page)
  await ctx.page.keyboard.press('Control+Shift+d')
  await expect(ctx.page.getByTestId('drawing-space')).toBeVisible()
  await stroke(300)
  await stroke(400)
  await expect.poll(async () => Object.keys(await drafts(ctx.app)).length).toBe(1)
  await pause(1200)
  await crash(ctx.app)
  await start(ctx.dataDir)
  await expect(ctx.page.getByTestId('drawing-space')).toBeVisible()
  await ctx.page.getByTestId('drawing-space').getByRole('button', { name: 'Done' }).click()
  await expect.poll(() => inNotes(ctx.app)).toBe(2)
  await expect.poll(() => drafts(ctx.app)).toEqual({})
})

test('words on the day’s page that cannot be stored stay, it says so, and they are stored once they can be', async () => {
  const { app, page } = ctx
  const failSaves = (on: boolean): Promise<void> => app.evaluate((_electron, value) => void Object.assign((globalThis as unknown as { __tnTest: { testHooks: object } }).__tnTest.testHooks, { failSaves: value }), on)
  await setNow(BEFORE_THE_OPEN)
  await toDay('eval')(page)
  await failSaves(true)
  await page.getByTestId('day-plan').click()
  await page.keyboard.type('only the first setup')
  await expect(page.getByTestId('day-page').getByText('Not saved')).toBeVisible()
  await expect(page.getByTestId('day-plan')).toHaveValue('only the first setup')
  await failSaves(false)
  // By itself: he is not asked to do anything.
  await expect.poll(async () => (await daysOf(app, 'eval'))[0]?.data.dayNotes?.morning ?? null, { timeout: 30_000 }).toBe('only the first setup')
  await expect(page.getByTestId('day-page').getByText('Not saved')).toHaveCount(0)
})

// ---------------------------------------------------------------- the note under the other tabs

test('a look at Trades or News in the middle of a line: the note is as he left it, caret and Ctrl+Z too', async () => {
  const { app, page } = ctx
  await clickEmptySpace(page)
  await page.keyboard.type('Waited for the sweep of the low')
  await page.keyboard.press('Enter')
  await page.keyboard.type('and then')
  await editorBody(page).locator('p').first().click()
  await page.keyboard.press('Home')
  for (let i = 0; i < 'Waited'.length; i++) await page.keyboard.press('ArrowRight')
  for (const tab of ['Control+2', 'Control+3']) {
    await page.keyboard.press(tab)
    await expect(focusView(page)).toBeHidden()
    // Keys here are not the note's: its shortcuts and Esc wait with it.
    await page.keyboard.press('Control+Shift+o')
    await page.keyboard.press('Escape')
    await page.keyboard.press('Control+1')
    await expect(editorBody(page)).toBeFocused()
  }
  await page.keyboard.type(' patiently')
  await expect(editorBody(page).locator('p').first()).toHaveText('Waited patiently for the sweep of the low')
  await page.keyboard.press('Control+z')
  await expect(editorBody(page).locator('p').first()).toHaveText('Waited for the sweep of the low')
  // The title is a box of its own: back in it, he goes on in it.
  await page.locator('.focus-title').click()
  await page.keyboard.type('Friday')
  await page.keyboard.press('Control+2')
  await tabNotes(page).click()
  await expect(page.locator('.focus-title')).toBeFocused()
  await page.keyboard.type(' open')
  await page.keyboard.press('Control+Enter')
  await expect.poll(async () => (await storedNotes(app)).map((note) => [note.title, note.plainText])).toEqual([['Friday open', 'Waited for the sweep of the low\nand then']])
})

test('another note opened from Find has the one he was in behind it', async () => {
  const { page } = ctx
  for (const words of ['levels for the week', 'Swept the low']) {
    await clickEmptySpace(page)
    await page.keyboard.type(words)
    await page.keyboard.press('Control+Enter')
  }
  const find = async (words: string, keys: string): Promise<void> => {
    await page.keyboard.press('Control+k')
    await page.getByTestId('palette').locator('input').fill(words)
    await page.keyboard.press(keys)
  }
  await noteByText(page, 'Swept the low').locator('.prose').click()
  await pause(300)
  await page.keyboard.press('Home')
  await find('levels', 'Control+Enter')
  await expect(editorBody(page)).toHaveText('levels for the week')
  await page.keyboard.press('Escape')
  await expect(editorBody(page)).toHaveText('Swept the low')
  await page.keyboard.type('We ')
  await expect(editorBody(page)).toHaveText('We Swept the low')

  // Shown on the board instead: one press goes back.
  await find('levels', 'Enter')
  await expect(focusView(page)).toHaveCount(0)
  await page.locator('.toast').getByRole('button', { name: 'Back to it' }).click()
  await expect(editorBody(page)).toHaveText('We Swept the low')
  await page.keyboard.press('Escape')
  await expect(focusView(page)).toHaveCount(0)
})

// ---------------------------------------------------------------- while a backup is put back

test('a backup being put back: its panel stays through Esc, and a quick note written meanwhile is there afterwards', async () => {
  test.setTimeout(150_000)
  const { app, page, dataDir } = ctx
  const file = join(dataDir, 'big.tnbackup')
  // Enough pictures, big enough, for the restore to take a moment.
  await app.evaluate(
    ({ dialog }, input) => {
      const { library } = (globalThis as unknown as { __tnTest: { library: Seeding } }).__tnTest
      interface Seeding {
        importImage: (image: object) => { id: string }
        createNote: (note: object) => unknown
      }
      for (let i = 0; i < 24; i++) {
        const noise = Buffer.allocUnsafe(4_000_000)
        for (let at = 0, x = i + 1; at < noise.length; at += 4) noise.writeInt32LE((x = Math.imul(x ^ (x >>> 13), 1_540_483_477) + at) | 0, at)
        const { id } = library.importImage({ bytes: new Uint8Array(Buffer.concat([Buffer.from(input.png, 'base64'), noise])), name: `${i}.png`, width: 640, height: 360, preview: null })
        const content = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: `Kept ${i}` }] }, { type: 'noteImage', attrs: { attachmentId: id, caption: '', width: 1, naturalWidth: 640, naturalHeight: 360 } }] }
        library.createNote({ id: `00000000-0000-4000-8000-0000000000${String(i).padStart(2, '0')}`, title: null, content, tags: [], placement: { kind: 'row', index: 999 } })
      }
      dialog.showSaveDialog = (async () => ({ canceled: false, filePath: input.file })) as unknown as typeof dialog.showSaveDialog
      dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [input.file] })) as unknown as typeof dialog.showOpenDialog
    },
    { png: chart(60).toString('base64'), file }
  )
  await page.getByTestId('gear').click()
  await page.getByRole('menuitem', { name: /^Backup and import/ }).click()
  await page.getByTestId('export-backup').click()
  await expect(page.locator('.setting-success').first()).toBeVisible({ timeout: 60_000 })
  await page.getByTestId('choose-backup').click()
  await page.getByTestId('mode-replace').click({ timeout: 60_000 })
  await page.getByTestId('confirm-replace').click()
  // A big file is read once more before anything is replaced, and that takes a while.
  await app.evaluate(() => {
    const fs = process.getBuiltinModule('node:fs') as unknown as { open: (...given: unknown[]) => void }
    const { open } = fs
    fs.open = (...given) => void setTimeout(() => open(...given), String(given[0]).endsWith('big.tnbackup') ? 3000 : 0)
  })
  await page.getByTestId('run-import').click()
  await expect(page.getByTestId('backup-busy')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('backup-busy')).toBeVisible()
  await press('quickNote')
  await page.keyboard.type('written while it ran')
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('import-result')).toBeVisible({ timeout: 90_000 })
  await expect(page.locator('.quick-note-input')).toHaveCount(0)
  await expect.poll(async () => times((await storedNotes(app)).map((note) => note.plainText).join('\n'), 'written while it ran')).toBe(1)
  expect((await storedNotes(app)).filter((note) => note.plainText.startsWith('Kept '))).toHaveLength(24)
})
