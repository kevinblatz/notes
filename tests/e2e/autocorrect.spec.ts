/**
 * Fixing spelling as it is typed (Settings → Spelling → Fix spelling as I type, on by default):
 * a word finished with a space, a mark of punctuation or Enter is fixed when the checker is sure,
 * as an undo step of its own; Backspace right after, or Ctrl+Z, puts back what was typed and
 * adds it to the dictionary. In a note and in the fields (the quick note strip, the trade box),
 * never in the tag field.
 */
import type { ElectronApplication, Page } from '@playwright/test'
import { expect, test } from './fixtures'
import { clickEmptySpace, collectConsoleErrors, editorBody, focusView } from './helpers'
import { launch, removeDataDir, type Launched } from './launch'

const SIZE = { width: 960, height: 1000 }

let ctx: Launched
let errors: string[]

test.beforeEach(async () => {
  ctx = await launch({ size: SIZE })
  errors = await collectConsoleErrors(ctx.page)
})
test.afterEach(async () => {
  expect(errors, 'no console errors').toEqual([])
  await ctx.quit()
  removeDataDir(ctx.dataDir)
})

interface Handle {
  library: {
    getPreferences: () => { autocorrect: boolean; spellingWords: string[] }
    listLive: () => Array<{ plainText: string; extra: Record<string, unknown> }>
    loadJournal: () => { entries: Array<{ data: { draft: boolean; rawText: string } }> }
  }
  shortcuts: { trigger: (id: string) => boolean }
}

const underlined = (page: Page): Promise<string[]> => page.locator('.focus-editor .spell-miss').allTextContents()
const storedPreferences = (app: ElectronApplication): Promise<{ autocorrect: boolean; spellingWords: string[] }> =>
  app.evaluate(() => (globalThis as unknown as { __tnTest: Handle }).__tnTest.library.getPreferences())
const dictionaryWords = async (app: ElectronApplication): Promise<string[]> => (await storedPreferences(app)).spellingWords
const trigger = (app: ElectronApplication, id: string): Promise<boolean> => app.evaluate((_electron, hotkey) => (globalThis as unknown as { __tnTest: Handle }).__tnTest.shortcuts.trigger(hotkey), id)

/** Open a new note and wait until the word list is in (a misspelling autocorrect leaves alone gets underlined). */
async function newNote(page: Page): Promise<void> {
  await clickEmptySpace(page)
  await expect(focusView(page)).toBeVisible()
  await page.keyboard.type('swep ')
  await expect.poll(() => underlined(page), { message: 'the word list has loaded' }).toEqual(['swep'])
  await page.keyboard.press('Control+a')
  await page.keyboard.press('Backspace')
  await expect.poll(() => underlined(page)).toEqual([])
}

test('a finished word is fixed when the checker is sure, and glows; Backspace right after puts back what was typed and adds it to the dictionary', async () => {
  const { page, app } = ctx
  await newNote(page)
  await page.keyboard.type('teh ')
  await expect(editorBody(page)).toHaveText('the ')
  await expect(page.locator('.focus-editor .organize-flash')).toHaveText(['the'])
  await expect(page.locator('.focus-editor .organize-flash')).toHaveCount(0, { timeout: 1500 })

  // Backspace right after: what was typed comes back, the space stays, and the word is his.
  await page.keyboard.press('Backspace')
  await expect(editorBody(page)).toHaveText('teh ')
  await expect.poll(() => dictionaryWords(app)).toEqual(['teh'])
  await page.keyboard.type('and teh again ')
  await expect(editorBody(page)).toHaveText('teh and teh again ')
  await expect.poll(() => underlined(page)).toEqual([])
  await page.keyboard.press('Control+,')
  const settings = page.getByTestId('settings')
  await expect(settings.getByRole('list', { name: 'Your dictionary' }).getByRole('listitem')).toHaveText(['teh'])
  await page.keyboard.press('Escape')
  await expect(settings).toBeHidden()
})

test('Ctrl+Z right after undoes only the fix, and keeps the word; Enter fixes the word before it, its new line an undo step of its own', async () => {
  const { page, app } = ctx
  await newNote(page)
  await page.keyboard.type('the displacment ')
  await expect(editorBody(page)).toHaveText('the displacement ')
  await page.keyboard.press('Control+z')
  await expect(editorBody(page)).toHaveText('the displacment ')
  await expect.poll(() => dictionaryWords(app)).toEqual(['displacment'])

  await page.keyboard.type('recieve')
  await page.keyboard.press('Enter')
  await expect(editorBody(page).locator('p')).toHaveText(['the displacment receive', ''])
  await page.keyboard.press('Control+z')
  await expect(editorBody(page).locator('p')).toHaveText(['the displacment receive'])
  await page.keyboard.press('Control+z')
  await expect(editorBody(page).locator('p')).toHaveText(['the displacment recieve'])
  // Undone later than right after the fix: nothing more goes into the dictionary.
  expect(await dictionaryWords(app)).toEqual(['displacment'])
})

test('trading words stay as typed, codes get their capitals, and what is not certain is left alone', async () => {
  const { page } = ctx
  await newNote(page)
  await page.keyboard.type('intraday orderblock fvg on the intra-day tpo, i dont know. long es at the ny am open, then Powell spoke and opertunaty came ')
  await expect(editorBody(page)).toHaveText("intraday orderblock FVG on the intra-day TPO, I don't know. long es at the NY am open, then Powell spoke and opportunity came ")
  await expect.poll(() => underlined(page)).toEqual([])
})

test('the fields fix as typed too: the quick note strip, with Ctrl+Z and Backspace; never the tag field', async () => {
  const { page, app } = ctx
  await trigger(app, 'quickNote')
  const strip = page.locator('.quick-note-input')
  await expect(strip).toBeFocused()
  await page.keyboard.type('swep ')
  await expect.poll(() => page.locator('.quick-note-field .spell-miss').allTextContents(), { message: 'the word list has loaded' }).toEqual(['swep'])
  await page.keyboard.press('Control+a')
  await page.keyboard.press('Backspace')

  await page.keyboard.type('teh fvg, recieve ')
  await expect(strip).toHaveValue('the FVG, receive ')
  await page.keyboard.press('Control+z')
  await expect(strip).toHaveValue('the FVG, recieve ')
  await expect.poll(() => dictionaryWords(app)).toEqual(['recieve'])
  await page.keyboard.type('dont ')
  await expect(strip).toHaveValue("the FVG, recieve don't ")
  await page.keyboard.press('Backspace')
  await expect(strip).toHaveValue('the FVG, recieve dont ')
  await expect.poll(() => dictionaryWords(app)).toEqual(['recieve', 'dont'])
  // Enter fixes the last word before the line goes into today's log.
  await page.keyboard.type('waitng')
  await page.keyboard.press('Enter')
  await expect(strip).toBeHidden()
  await expect
    .poll(() => app.evaluate(() => (globalThis as unknown as { __tnTest: Handle }).__tnTest.library.listLive().filter((note) => typeof note.extra.sessionLog === 'string').map((note) => note.plainText)))
    .toEqual([expect.stringMatching(/ — the FVG, recieve dont waiting$/)])

  // The tag field keeps what is typed.
  await newNote(page)
  await page.getByRole('button', { name: 'Add tag' }).click()
  await page.keyboard.type('teh x')
  await expect(page.getByRole('textbox', { name: 'New tag' })).toHaveValue('teh x')
})

test('the trade box: Enter fixes the last word before the box saves it', async () => {
  const { page, app } = ctx
  const entries = (): Promise<Array<{ draft: boolean; rawText: string }>> =>
    app.evaluate(() =>
      (globalThis as unknown as { __tnTest: Handle }).__tnTest.library.loadJournal().entries.map((entry) => ({ draft: entry.data.draft, rawText: entry.data.rawText }))
    )
  await trigger(app, 'logTrade')
  const box = page.locator('[data-capture-input="overlay"]')
  await expect(box).toBeFocused()
  await page.keyboard.type('long es at the open, the fvg held, waited for teh')
  await page.keyboard.press('Enter')
  await expect(box).toHaveValue('')
  await expect.poll(entries).toEqual([{ draft: false, rawText: 'long es at the open, the FVG held, waited for the' }])
})

test('the Settings switch turns it off, and that is stored', async () => {
  const { page, app } = ctx
  await page.keyboard.press('Control+,')
  const settings = page.getByTestId('settings')
  const fixing = settings.getByRole('switch', { name: 'Fix spelling as I type' })
  await expect(fixing).toHaveAttribute('aria-checked', 'true')
  await fixing.click()
  await expect(fixing).toHaveAttribute('aria-checked', 'false')
  await page.keyboard.press('Escape')
  await expect(settings).toBeHidden()
  await expect.poll(async () => (await storedPreferences(app)).autocorrect).toBe(false)

  await clickEmptySpace(page)
  await expect(focusView(page)).toBeVisible()
  await page.keyboard.type('teh fvg dont ')
  await expect(editorBody(page)).toHaveText('teh fvg dont ')
  await expect.poll(() => underlined(page)).toEqual(['teh', 'dont'])
})
