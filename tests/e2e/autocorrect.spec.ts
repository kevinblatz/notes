/**
 * Fixing spelling as it is typed (Settings → Spelling → Fix spelling as I type, on by default):
 * a word finished with a space, a mark of punctuation or Enter is fixed when the checker is sure,
 * as an undo step of its own; Backspace right after, or Ctrl+Z, puts back what was typed, which
 * goes into the dictionary once it is kept, never when it is deleted, nor when the Backspace was
 * meant for the space, nor for a slip on the fixed list (teh, didnt). In a note and in the
 * fields (the quick note strip, the trade box), never in the tag field.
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

test('a finished word is fixed when the checker is sure, and glows; Backspace right after puts back what was typed, which is his once he goes on', async () => {
  const { page, app } = ctx
  await newNote(page)
  await page.keyboard.type('teh ')
  await expect(editorBody(page)).toHaveText('the ')
  await expect(page.locator('.focus-editor .organize-flash')).toHaveText(['the'])
  await expect(page.locator('.focus-editor .organize-flash')).toHaveCount(0, { timeout: 1500 })

  // Backspace right after: what was typed comes back and the space stays; once he goes on with
  // it, the word is his.
  await page.keyboard.type('displacment ')
  await expect(editorBody(page)).toHaveText('the displacement ')
  await page.keyboard.press('Backspace')
  await expect(editorBody(page)).toHaveText('the displacment ')
  expect(await dictionaryWords(app)).toEqual([])
  await page.keyboard.type('and displacment again ')
  await expect(editorBody(page)).toHaveText('the displacment and displacment again ')
  await expect.poll(() => dictionaryWords(app)).toEqual(['displacment'])
  await expect.poll(() => underlined(page)).toEqual([])
  await page.keyboard.press('Control+,')
  const settings = page.getByTestId('settings')
  await expect(settings.getByRole('list', { name: 'Your dictionary' }).getByRole('listitem')).toHaveText(['displacment'])
  await page.keyboard.press('Escape')
  await expect(settings).toBeHidden()
})

test('a slip on the fixed list is never learned: put back, it stays there and is fixed the next time; a Backspace meant for the space keeps the fix', async () => {
  const { page, app } = ctx
  await newNote(page)
  // Put back and typed on: it stays as typed there, and the next one is fixed again.
  await page.keyboard.type('teh ')
  await page.keyboard.press('Backspace')
  await expect(editorBody(page)).toHaveText('teh ')
  await page.keyboard.type('and teh ')
  await expect(editorBody(page)).toHaveText('teh and the ')
  // A comma right after the Backspace: it was the space he meant.
  await page.keyboard.type('didnt ')
  await page.keyboard.press('Backspace')
  await page.keyboard.type(', ')
  await expect(editorBody(page)).toHaveText("teh and the didn't, ")
  // Two Backspaces and a comma, or a full stop: the same.
  await page.keyboard.type('displacment ')
  await page.keyboard.press('Backspace')
  await page.keyboard.press('Backspace')
  await page.keyboard.type(', recieve ')
  await page.keyboard.press('Backspace')
  await page.keyboard.type('.')
  await expect(editorBody(page)).toHaveText("teh and the didn't, displacement, receive.")
  // Put back and a space typed again: one space, and the word as he typed it.
  await page.keyboard.type(' dont ')
  await page.keyboard.press('Backspace')
  await page.keyboard.type(' know')
  await expect(editorBody(page)).toHaveText("teh and the didn't, displacement, receive. dont know")
  expect(await editorBody(page).textContent()).not.toContain('  ')
  // Taken back with Ctrl+Z, which can only mean the fix: a comma leaves it.
  await page.keyboard.type(' thats ')
  await page.keyboard.press('Control+z')
  await page.keyboard.press('Backspace')
  await page.keyboard.type(', it')
  await expect(editorBody(page)).toHaveText("teh and the didn't, displacement, receive. dont know thats, it")
  expect(await dictionaryWords(app)).toEqual([])
  await page.keyboard.press('Control+Enter')
  await expect(focusView(page)).toBeHidden()
  expect(await dictionaryWords(app)).toEqual([])

  // The same in a field.
  await trigger(app, 'quickNote')
  const strip = page.locator('.quick-note-input')
  await expect(strip).toBeFocused()
  await page.keyboard.type('didnt ')
  await expect(strip).toHaveValue("didn't ")
  await page.keyboard.press('Backspace')
  await page.keyboard.type(', teh ')
  await expect(strip).toHaveValue("didn't, the ")
  await page.keyboard.press('Backspace')
  await page.keyboard.type(' low')
  await expect(strip).toHaveValue("didn't, teh low")
  // Taken back with Ctrl+Z, it stays through the comma and the space after it.
  await page.keyboard.type(' wont ')
  await page.keyboard.press('Control+z')
  await page.keyboard.press('Backspace')
  await page.keyboard.type(', hold')
  await expect(strip).toHaveValue("didn't, teh low wont, hold")
  await page.keyboard.press('Escape')
  expect(await dictionaryWords(app)).toEqual([])
})

test('several words put in at once are all fixed, as one undo step; so are the words of an input method', async () => {
  const { page } = ctx
  await newNote(page)
  await page.keyboard.insertText('teh displacment didnt hold, long ')
  await expect(editorBody(page)).toHaveText("the displacement didn't hold, long ")
  await page.keyboard.press('Control+z')
  await expect(editorBody(page)).toHaveText('teh displacment didnt hold, long ')
  await page.keyboard.type('fvg ')
  await expect(editorBody(page)).toHaveText('teh displacment didnt hold, long FVG ')

  await page.keyboard.press('Enter')
  const cdp = await page.context().newCDPSession(page)
  for (const said of ['waitng', 'waitng for teh', 'waitng for teh retest']) {
    await cdp.send('Input.imeSetComposition', { text: said, selectionStart: said.length, selectionEnd: said.length })
    await page.waitForTimeout(60)
  }
  await cdp.send('Input.insertText', { text: 'waitng for teh retest ' })
  await expect(editorBody(page).locator('p').last()).toHaveText('waiting for the retest ')

  const strip = page.locator('.quick-note-input')
  await trigger(ctx.app, 'quickNote')
  await expect(strip).toBeFocused()
  await page.keyboard.insertText('teh displacment held, ')
  await expect(strip).toHaveValue('the displacement held, ')
  await page.keyboard.press('Control+a')
  await page.keyboard.press('Backspace')
  await page.keyboard.press('Escape')
})

test('what he types before the word list is in is fixed once it is', async () => {
  const { page } = ctx
  // The list is read in idle moments: none come until the first line stands.
  await page.addInitScript(() => {
    const held: IdleRequestCallback[] = []
    const real = window.requestIdleCallback.bind(window)
    window.requestIdleCallback = (callback) => held.push(callback)
    ;(window as unknown as { letIdle: () => void }).letIdle = () => {
      window.requestIdleCallback = real
      for (const callback of held) real(callback)
    }
  })
  await page.reload()
  await page.waitForSelector('.app[data-ready="true"]')
  await clickEmptySpace(page)
  await expect(focusView(page)).toBeVisible()
  // What needs no list is fixed at once; the rest waits, and a word he put back stays his.
  await page.keyboard.type('teh displacment ')
  await expect(editorBody(page)).toHaveText('the displacment ')
  await page.keyboard.type('didnt ')
  await page.keyboard.press('Control+z')
  await page.keyboard.type('hold at teh entery and stoped wai')
  await expect(editorBody(page)).toHaveText('the displacment didnt hold at the entery and stoped wai')
  await page.evaluate(() => (window as unknown as { letIdle: () => void }).letIdle())
  await expect(editorBody(page)).toHaveText('the displacement didnt hold at the entery and stoped wai', { timeout: 20_000 })
  // The caret is still where he is typing.
  await page.keyboard.type('tng ')
  await expect(editorBody(page)).toHaveText('the displacement didnt hold at the entery and stoped waiting ')
})

test('on a computer with no idle moment to spare the word list still comes in', async () => {
  const { page } = ctx
  // As when the chart beside the notes takes all there is: an idle moment comes only when its wait is up, and is over at once.
  await page.addInitScript(() => {
    window.requestIdleCallback = (callback, options) => window.setTimeout(() => callback({ didTimeout: true, timeRemaining: () => 0 }), options?.timeout ?? 60_000)
    window.cancelIdleCallback = (handle) => window.clearTimeout(handle)
  })
  await page.reload()
  await page.waitForSelector('.app[data-ready="true"]')
  await newNote(page)
})

test('Ctrl+Z right after undoes only the fix, and keeps the word; Enter fixes the word before it, its new line an undo step of its own', async () => {
  const { page, app } = ctx
  await newNote(page)
  await page.keyboard.type('the displacment ')
  await expect(editorBody(page)).toHaveText('the displacement ')
  await page.keyboard.press('Control+z')
  await expect(editorBody(page)).toHaveText('the displacment ')

  await page.keyboard.type('recieve')
  await expect.poll(() => dictionaryWords(app)).toEqual(['displacment'])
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

  // A name the list lacks is never turned into another word: at the start of a line or a
  // sentence, or in lower case.
  await page.keyboard.press('Enter')
  await page.keyboard.type('Tyler said the open was clean. Exxon was weak and stacey sold ')
  await expect(editorBody(page).locator('p').last()).toHaveText('Tyler said the open was clean. Exxon was weak and stacey sold ')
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

  await page.keyboard.type('teh fvg, displacment ')
  await expect(strip).toHaveValue('the FVG, displacement ')
  await page.keyboard.press('Control+z')
  await expect(strip).toHaveValue('the FVG, displacment ')
  await page.keyboard.type('dont ')
  await expect(strip).toHaveValue("the FVG, displacment don't ")
  await expect.poll(() => dictionaryWords(app)).toEqual(['displacment'])
  await page.keyboard.press('Backspace')
  await expect(strip).toHaveValue('the FVG, displacment dont ')
  // Enter fixes the last word before the line goes into today's log.
  // "dont" is on the fixed list: it stays as typed here, and is no word of his.
  await page.keyboard.type('waitng')
  expect(await dictionaryWords(app)).toEqual(['displacment'])
  await page.keyboard.press('Enter')
  await expect(strip).toBeHidden()
  await expect
    .poll(() => app.evaluate(() => (globalThis as unknown as { __tnTest: Handle }).__tnTest.library.listLive().filter((note) => typeof note.extra.sessionLog === 'string').map((note) => note.plainText)))
    .toEqual([expect.stringMatching(/ — the FVG, displacment dont waiting$/)])

  // The tag field keeps what is typed.
  await newNote(page)
  await page.getByRole('button', { name: 'Add tag' }).click()
  await page.keyboard.type('teh x')
  await expect(page.getByRole('textbox', { name: 'New tag' })).toHaveValue('teh x')
})

test('deleting a word right after it was fixed teaches nothing: Ctrl+Backspace, Backspace held down; a possessive put back teaches the word itself', async () => {
  const { page, app } = ctx
  // The quick note strip: Backspace held down puts back what was typed, then deletes it.
  await trigger(app, 'quickNote')
  const strip = page.locator('.quick-note-input')
  await expect(strip).toBeFocused()
  await page.keyboard.type('swep ')
  await expect.poll(() => page.locator('.quick-note-field .spell-miss').allTextContents(), { message: 'the word list has loaded' }).toEqual(['swep'])
  await page.keyboard.press('Control+a')
  await page.keyboard.press('Backspace')
  await page.keyboard.type('we waited for teh ')
  await expect(strip).toHaveValue('we waited for the ')
  for (let i = 0; i < 5; i++) await page.keyboard.press('Backspace')
  await expect(strip).toHaveValue('we waited for ')
  // Not learned: it is fixed again.
  await page.keyboard.type('teh ')
  await expect(strip).toHaveValue('we waited for the ')
  await page.keyboard.press('Enter')
  await expect(strip).toBeHidden()

  // A note: Ctrl+Backspace right after a fix deletes the word, and so does Backspace held down.
  await newNote(page)
  await page.keyboard.type('we waited for teh ')
  await expect(editorBody(page)).toHaveText('we waited for the ')
  await page.keyboard.press('Control+Backspace')
  await expect(editorBody(page)).toHaveText('we waited for ')
  await page.keyboard.type('teh ')
  await expect(editorBody(page)).toHaveText('we waited for the ')
  for (let i = 0; i < 5; i++) await page.keyboard.press('Backspace')
  await expect(editorBody(page)).toHaveText('we waited for ')
  await page.keyboard.type('teh ')
  await expect(editorBody(page)).toHaveText('we waited for the ')

  // A possessive put back and kept: the word itself is his, so it stays without the 's too.
  await page.keyboard.type("liquidty's ")
  await expect(editorBody(page)).toHaveText("we waited for the liquidity's ")
  await page.keyboard.press('Backspace')
  await expect(editorBody(page)).toHaveText("we waited for the liquidty's ")
  await page.keyboard.type('and liquidty ')
  await expect(editorBody(page)).toHaveText("we waited for the liquidty's and liquidty ")
  await expect.poll(() => dictionaryWords(app)).toEqual(['liquidty'])
})

test('Organize right after a fix was put back keeps the word he put back', async () => {
  const { page, app } = ctx
  await newNote(page)
  await page.keyboard.type('The entry was clean, the displacment ')
  await expect(editorBody(page)).toHaveText('The entry was clean, the displacement ')
  await page.keyboard.press('Backspace')
  await expect(editorBody(page)).toHaveText('The entry was clean, the displacment ')
  await page.keyboard.press('Control+Shift+O')
  await expect(editorBody(page).locator('p')).toHaveText(['The entry was clean, the displacment.'])
  await expect.poll(() => dictionaryWords(app)).toEqual(['displacment'])
})

test("a fix's glow is its own: its fading never ends the glow of Organize run right after", async () => {
  const { page } = ctx
  await newNote(page)
  await page.keyboard.type('we stoped out at teh ')
  await expect(editorBody(page)).toHaveText('we stoped out at the ')
  // How long Organize's glow on "stopped" lasts, from when it shows until it goes (-1: it never did).
  // Timed as the page changes, not frame by frame: a busy computer draws the first frame late.
  const glow = page.evaluate(
    () =>
      new Promise<number>((resolve) => {
        window.setTimeout(() => resolve(-1), 5000)
        let shown = 0
        const look = (): void => {
          const lit = Array.from(document.querySelectorAll('.focus-editor .organize-flash')).some((element) => element.textContent === 'stopped')
          if (lit && !shown) shown = performance.now()
          if (shown && !lit) resolve(performance.now() - shown)
        }
        new MutationObserver(look).observe(document.querySelector('.focus-editor')!, { subtree: true, childList: true, attributes: true, characterData: true })
      })
  )
  // Organize while the fix still glows: its own glow lasts its whole time.
  await page.waitForTimeout(600)
  await page.keyboard.press('Control+Shift+O')
  expect(await glow).toBeGreaterThan(700)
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
