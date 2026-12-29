import type { Locator } from '@playwright/test'
import { noteStamps } from '../../src/shared/noteStamps'
import { expect, test } from './fixtures'
import { board, boardLabels, clickEmptySpace, collectConsoleErrors, editorBody, focusView, noteByText, notes, storedNotes, writeNote } from './helpers'
import { launch, type Launched } from './launch'

let ctx: Launched
let errors: string[]

test.beforeEach(async () => {
  ctx = await launch({ size: { width: 960, height: 1000 } })
  errors = await collectConsoleErrors(ctx.page)
})
test.afterEach(async () => {
  expect(errors, 'no console errors').toEqual([])
  await ctx.quit()
})

test('click empty space, write paragraphs, log, reopen and edit', async () => {
  const { page, app } = ctx
  await expect(page.getByText('Click anywhere to write')).toBeVisible()

  await board(page).click({ position: { x: 420, y: 480 } })
  await expect(focusView(page)).toBeVisible()
  await expect(editorBody(page)).toBeFocused()
  // The other notes and the hint are hidden while one note has focus.
  await expect(page.getByTestId('board-scroll')).toBeHidden()

  await page.keyboard.type('Wait for the sweep')
  await page.keyboard.press('Enter')
  await page.keyboard.type('Then the retesX')
  await page.keyboard.press('Backspace')
  await page.keyboard.type('t')
  // Enter made a new paragraph, Backspace removed one character: still in the editor.
  await expect(focusView(page)).toBeVisible()
  await expect(editorBody(page).locator('p')).toHaveText(['Wait for the sweep', 'Then the retest'])

  await page.getByRole('button', { name: /Log note/ }).click()
  await expect(focusView(page)).toBeHidden()
  await expect(notes(page)).toHaveCount(1)
  await expect(notes(page).first().locator('.prose p')).toHaveText(['Wait for the sweep', 'Then the retest'])
  await expect(page.getByText('Click anywhere to write')).toBeHidden()

  // Reopen by clicking the note; the caret lands where the click was, and editing continues.
  await notes(page).first().locator('.prose p').nth(1).click()
  await expect(focusView(page)).toBeVisible()
  await page.keyboard.press('End')
  await page.keyboard.type(' of the level.')
  await page.keyboard.press('Control+Enter')
  await expect(notes(page).first().locator('.prose p')).toHaveText(['Wait for the sweep', 'Then the retest of the level.'])
  expect((await storedNotes(app)).map((n) => n.plainText)).toEqual(['Wait for the sweep\nThen the retest of the level.'])
})

test('opening a note puts the caret at the clicked word', async () => {
  const { page } = ctx
  await writeNote(page, ['alpha beta gamma', 'second paragraph here'])
  const paragraph = notes(page).first().locator('.prose p').nth(1)
  const box = (await paragraph.boundingBox())!
  // Click at the very start of the second paragraph and type there.
  await page.mouse.click(box.x + 1, box.y + box.height / 2)
  await expect(focusView(page)).toBeVisible()
  await page.keyboard.type('>> ')
  await expect(editorBody(page).locator('p').nth(1)).toHaveText('>> second paragraph here')
  await page.keyboard.press('Escape')
})

test('autosaves while typing; Esc and Back keep the draft; an empty draft leaves nothing behind', async () => {
  const { page, app } = ctx
  // Empty draft: Esc returns to the board and nothing is stored.
  await clickEmptySpace(page)
  await expect(focusView(page)).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(focusView(page)).toBeHidden()
  await expect(notes(page)).toHaveCount(0)
  expect(await storedNotes(app)).toEqual([])

  // Whitespace only is still empty.
  await clickEmptySpace(page)
  await page.keyboard.type('   ')
  await page.keyboard.press('Enter')
  await page.getByRole('button', { name: 'Back' }).click()
  await expect(notes(page)).toHaveCount(0)
  expect(await storedNotes(app)).toEqual([])

  // Typing is written without logging: the save status reaches "Saved" on its own.
  await clickEmptySpace(page)
  await page.keyboard.type('unlogged draft text')
  await expect(page.locator('.save-status')).toHaveText('Saved')
  expect((await storedNotes(app)).map((n) => n.plainText)).toEqual(['unlogged draft text'])

  // Esc returns to the board and keeps the draft as a note.
  await page.keyboard.type(' plus more')
  await page.keyboard.press('Escape')
  await expect(focusView(page)).toBeHidden()
  await expect(notes(page)).toHaveCount(1)
  expect((await storedNotes(app)).map((n) => n.plainText)).toEqual(['unlogged draft text plus more'])

  // A note that is emptied again leaves no blank sheet: it is in the Trash, with its words (keep.spec.ts).
  await notes(page).first().click()
  await page.keyboard.press('Control+a')
  await page.keyboard.press('Delete')
  await page.keyboard.press('Control+Enter')
  await expect(notes(page)).toHaveCount(0)
  expect(await storedNotes(app)).toEqual([])
})

test('title is optional and Esc closes the top-most thing first', async () => {
  const { page } = ctx
  await clickEmptySpace(page)
  await page.locator('.focus-title').fill('London session rules')
  await page.keyboard.press('Enter')
  await expect(editorBody(page)).toBeFocused()
  await page.keyboard.type('No trades in the first five minutes.')

  // Open a formatting menu, then Esc: only the menu closes.
  await page.getByRole('button', { name: 'Paragraph style' }).click()
  await expect(page.getByRole('menuitemcheckbox', { name: 'Heading 1' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('menuitemcheckbox', { name: 'Heading 1' })).toBeHidden()
  await expect(focusView(page)).toBeVisible()

  // Open Find over the editor, Esc closes Find only.
  await page.keyboard.press('Control+k')
  await expect(page.getByTestId('palette')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('palette')).toBeHidden()
  await expect(focusView(page)).toBeVisible()

  // Esc from the editor returns to the board with the note kept.
  await editorBody(page).click()
  await page.keyboard.press('Escape')
  await expect(focusView(page)).toBeHidden()
  await expect(notes(page).first().locator('.note-title')).toHaveText('London session rules')
  expect(await boardLabels(page)).toEqual(['London session rules'])
})

test('Ctrl+Enter logs the note wherever keyboard focus is', async () => {
  const { page, app } = ctx
  await clickEmptySpace(page)
  await page.keyboard.type('Focus can be anywhere')

  // Focus is on nothing at all (as it is for an instant after a menu closes).
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
  expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true)
  await page.keyboard.press('Control+Enter')
  await expect(focusView(page)).toBeHidden()
  expect((await storedNotes(app)).map((n) => n.plainText)).toEqual(['Focus can be anywhere'])

  // Focus on a toolbar button.
  await notes(page).first().click()
  await expect(focusView(page)).toBeVisible()
  await page.getByRole('toolbar', { name: 'Formatting', exact: true }).getByRole('button', { name: 'Bold' }).focus()
  await page.keyboard.press('Control+Enter')
  await expect(focusView(page)).toBeHidden()

  // Straight after choosing from a formatting menu, with no pause.
  await notes(page).first().click()
  await page.getByRole('toolbar', { name: 'Formatting', exact: true }).getByRole('button', { name: 'Paragraph style' }).click()
  await page.getByRole('menuitemcheckbox', { name: 'Heading 2', exact: true }).click()
  await page.keyboard.press('Control+Enter')
  await expect(focusView(page)).toBeHidden()
  await expect(notes(page).first().locator('.prose h2')).toHaveText('Focus can be anywhere')

  // While a menu is open, Ctrl+Enter does not log the note behind it.
  await notes(page).first().click()
  await page.getByRole('toolbar', { name: 'Formatting', exact: true }).getByRole('button', { name: 'Font' }).click()
  await page.keyboard.press('Control+Enter')
  await expect(focusView(page)).toBeVisible()
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await expect(focusView(page)).toBeHidden()
})

test('controls, selecting text, dragging and scrolling never create a note', async () => {
  const { page, app } = ctx
  for (let i = 1; i <= 6; i++) await writeNote(page, [`Note number ${i}`, 'Some more words to select and scroll past. '.repeat(6)])
  await expect(notes(page)).toHaveCount(6)
  const count = async (): Promise<number> => (await storedNotes(app)).length

  // Clicking controls: gear, its menu items, note tools.
  await page.getByTestId('gear').click()
  await page.keyboard.press('Escape')
  await page.getByTestId('gear').click()
  // Clicking away from an open menu onto empty space only closes the menu.
  const below = await page.evaluate(() => {
    const element = document.querySelector<HTMLElement>('[data-testid="board"]')!
    const rect = element.getBoundingClientRect()
    return { x: rect.left + 8, y: rect.top + 3 }
  })
  await page.mouse.click(below.x, below.y)
  await expect(page.getByRole('menuitem', { name: 'Settings' })).toBeHidden()
  await expect(focusView(page)).toBeHidden()

  const first = notes(page).first()
  await first.hover()
  await first.getByRole('button', { name: 'Pin', exact: true }).click()
  await first.getByRole('button', { name: 'Note actions' }).click()
  await page.keyboard.press('Escape')
  await expect(focusView(page)).toBeHidden()

  // Selecting text inside a note, releasing over empty space.
  const paragraph = first.locator('.prose p').nth(1)
  const box = (await paragraph.boundingBox())!
  await page.mouse.move(box.x + 4, box.y + 8)
  await page.mouse.down()
  await page.mouse.move(box.x + 260, box.y + 8, { steps: 8 })
  await page.mouse.up()
  expect(await page.evaluate(() => window.getSelection()?.toString().length ?? 0)).toBeGreaterThan(5)
  await expect(focusView(page)).toBeHidden()
  // The click that clears a selection is not a request for a new note either.
  await page.mouse.click(below.x, below.y)
  await expect(focusView(page)).toBeHidden()

  // A drag that starts and ends on empty space.
  const scrollBox = (await page.getByTestId('board-scroll').boundingBox())!
  await page.mouse.move(below.x, below.y)
  await page.mouse.down()
  await page.mouse.move(below.x + 80, below.y + 1, { steps: 5 })
  await page.mouse.up()
  await expect(focusView(page)).toBeHidden()

  // Scrolling with the wheel and by dragging the scrollbar.
  await page.mouse.move(scrollBox.x + 300, scrollBox.y + 300)
  await page.mouse.wheel(0, 500)
  await page.mouse.move(scrollBox.x + scrollBox.width - 4, scrollBox.y + 60)
  await page.mouse.down()
  await page.mouse.move(scrollBox.x + scrollBox.width - 4, scrollBox.y + 200, { steps: 5 })
  await page.mouse.up()
  await page.mouse.click(scrollBox.x + scrollBox.width - 4, scrollBox.y + scrollBox.height - 30)
  await expect(focusView(page)).toBeHidden()

  // Right-click and modified clicks on empty space.
  await page.getByTestId('board-scroll').evaluate((element) => (element.scrollTop = element.scrollHeight))
  const point = await page.evaluate(() => {
    const element = document.querySelector<HTMLElement>('[data-testid="board"]')!
    const rect = element.getBoundingClientRect()
    return { x: rect.left + rect.width / 2, y: Math.min(window.innerHeight - 40, rect.bottom - 60) }
  })
  await page.mouse.click(point.x, point.y, { button: 'right' })
  await page.keyboard.down('Control')
  await page.mouse.click(point.x, point.y)
  await page.keyboard.up('Control')
  await page.keyboard.down('Shift')
  await page.mouse.click(point.x, point.y)
  await page.keyboard.up('Shift')
  await expect(focusView(page)).toBeHidden()

  expect(await count()).toBe(6)
  await expect(notes(page)).toHaveCount(6)

  // ...while a plain click on that same empty space does start a draft.
  await page.mouse.click(point.x, point.y)
  await expect(focusView(page)).toBeVisible()
  await page.keyboard.press('Escape')
  expect(await count()).toBe(6)
})

test('a note says when it was written down and when its words last changed, tiny and labelled, on its card and when open', async () => {
  const { page, app } = ctx
  type Times = { createdAt: number; updatedAt: number }
  type Shown = { text: string; title: string | null; iso: string | null }
  interface Handle {
    library: { listLive: () => Array<Times & { plainText: string }>; db: { insertImportedNote: (note: Record<string, unknown>) => void } }
  }
  const zone = await page.evaluate(() => Intl.DateTimeFormat().resolvedOptions().timeZone)
  const timesOf = (text: string): Promise<Times> =>
    app.evaluate((_electron, has) => {
      const note = (globalThis as unknown as { __tnTest: Handle }).__tnTest.library.listLive().find((one) => one.plainText.includes(has))!
      return { createdAt: note.createdAt, updatedAt: note.updatedAt }
    }, text)
  const shown = (within: Locator): Promise<Shown[]> =>
    within
      .getByTestId('note-stamps')
      .locator('.note-stamp')
      .evaluateAll((stamps) => stamps.map((stamp) => ({ text: stamp.textContent ?? '', title: stamp.getAttribute('title'), iso: stamp.querySelector('time')?.getAttribute('datetime') ?? null })))
  // The words are worked out here, from the stored times and the window's own time zone; the
  // tooltip's whole moment is asked of the window's own clock.
  const wholeMoment = (ms: number): Promise<string> => page.evaluate((at) => new Intl.DateTimeFormat('en-US', { dateStyle: 'full', timeStyle: 'long' }).format(at).replace(/\s/g, ' '), ms)
  const expected = (times: Times): Promise<Shown[]> =>
    Promise.all(noteStamps(times.createdAt, times.updatedAt, Date.now(), zone).map(async (stamp) => ({ text: `${stamp.label} ${stamp.words}`, title: `${stamp.label} ${await wholeMoment(Date.parse(stamp.iso))}`, iso: stamp.iso })))

  // A note written just now: when it was created, read from what is stored.
  const before = Date.now()
  await writeNote(page, ['Sweep of the Asia high'])
  const fresh = await timesOf('Sweep of the Asia high')
  expect(fresh.createdAt).toBeGreaterThanOrEqual(before - 1000)
  expect(fresh.createdAt).toBeLessThanOrEqual(Date.now() + 1000)
  const card = noteByText(page, 'Sweep of the Asia high')
  const freshStamps = await expected(fresh)
  expect(freshStamps[0]!.text).toMatch(/^Created (Mon|Tue|Wed|Thu|Fri|Sat|Sun) [A-Z][a-z]{2} \d{1,2}, \d{1,2}:\d\d (AM|PM)$/)
  expect(await shown(card)).toEqual(freshStamps)

  // Tiny, at the foot of the card, each stamp whole, nothing pushed out of the card.
  const look = await card.evaluate((element) => {
    const line = element.querySelector<HTMLElement>('[data-testid="note-stamps"]')!
    const body = element.querySelector<HTMLElement>('.note-body')!
    const style = getComputedStyle(line)
    return {
      size: style.fontSize,
      labelWeight: Number(getComputedStyle(line.querySelector('.note-stamp-label')!).fontWeight),
      timeWeight: Number(getComputedStyle(line.querySelector('time')!).fontWeight),
      wrap: getComputedStyle(line.querySelector('.note-stamp')!).whiteSpace,
      underTheText: line.getBoundingClientRect().top >= body.getBoundingClientRect().bottom,
      insideTheCard: line.getBoundingClientRect().bottom <= element.getBoundingClientRect().bottom && line.getBoundingClientRect().right <= element.getBoundingClientRect().right,
      sideways: element.scrollWidth - element.clientWidth
    }
  })
  expect(look.size).toBe('10.5px')
  expect(look.labelWeight).toBeGreaterThan(look.timeWeight)
  expect(look).toMatchObject({ wrap: 'nowrap', underTheText: true, insideTheCard: true, sideways: 0 })

  // A note from last year that was never edited: one stamp, and it says the year.
  const OLD = Date.UTC(2025, 6, 4, 14, 5, 9)
  await app.evaluate(
    (_electron, at) =>
      (globalThis as unknown as { __tnTest: Handle }).__tnTest.library.db.insertImportedNote({
        id: 'note-from-last-year',
        kind: 'note',
        title: null,
        content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Plan from last summer' }] }] },
        plainText: '',
        captions: '',
        tags: [],
        collapsed: false,
        createdAt: at,
        updatedAt: at,
        deletedAt: null,
        trashOrigin: null,
        revision: 1,
        extra: {}
      }),
    OLD
  )
  await page.reload()
  await page.waitForSelector('.app[data-ready="true"]')
  await expect(notes(page)).toHaveCount(2)
  const old = noteByText(page, 'Plan from last summer')
  const oldStamps = await expected({ createdAt: OLD, updatedAt: OLD })
  expect(oldStamps).toHaveLength(1)
  expect(oldStamps[0]!.text).toMatch(/^Created (Fri|Sat) Jul [45], 2025, \d{1,2}:05 (AM|PM)$/)
  expect(oldStamps[0]!.iso).toBe('2025-07-04T14:05:09.000Z')
  expect(oldStamps[0]!.title).toContain(':05:09 ')
  expect(await shown(old)).toEqual(oldStamps)
  // The note written a moment ago is unchanged by the reload.
  expect(await shown(noteByText(page, 'Sweep of the Asia high'))).toEqual(freshStamps)

  // Open it: the same stamp under the text. Change a word: "Edited" appears there once it is
  // saved, and "Created" stays what it was.
  await old.click()
  await expect(focusView(page)).toBeVisible()
  expect(await shown(focusView(page))).toEqual(oldStamps)
  await page.keyboard.press('Control+End')
  await page.keyboard.type(', held')
  await expect(page.locator('.save-status[data-state="saved"]')).toBeVisible()
  await expect.poll(async () => (await shown(focusView(page))).length).toBe(2)
  const edited = await timesOf('Plan from last summer, held')
  expect(edited.createdAt).toBe(OLD)
  expect(edited.updatedAt).toBeGreaterThanOrEqual(before)
  const editedStamps = await expected(edited)
  expect(editedStamps.map((stamp) => stamp.text.split(' ')[0])).toEqual(['Created', 'Edited'])
  expect(editedStamps[0]).toEqual(oldStamps[0])
  expect(editedStamps[1]!.text).not.toContain('2025')
  expect(await shown(focusView(page))).toEqual(editedStamps)
  // The stamps sit under the text and the tags, so one that changes while he types moves nothing above it.
  const order = await focusView(page).evaluate((view) => {
    const bottom = (selector: string): number => view.querySelector(selector)!.getBoundingClientRect().bottom
    return { text: bottom('.focus-editor'), tags: bottom('.tag-row'), stamps: view.querySelector('[data-testid="note-stamps"]')!.getBoundingClientRect().top }
  })
  expect(order.tags).toBeGreaterThan(order.text)
  expect(order.stamps).toBeGreaterThanOrEqual(order.tags)

  // Back on the board the card says both.
  await page.keyboard.press('Control+Enter')
  await expect(focusView(page)).toBeHidden()
  const edit = noteByText(page, 'Plan from last summer, held')
  expect(await shown(edit)).toEqual(editedStamps)

  // Opening a note, putting the caret in it and leaving it as it is, is not an edit.
  await edit.click()
  await expect(focusView(page)).toBeVisible()
  await editorBody(page).click()
  await page.keyboard.press('End')
  await page.keyboard.press('Escape')
  await expect(focusView(page)).toBeHidden()
  expect(await timesOf('Plan from last summer, held')).toEqual(edited)
  expect(await shown(edit)).toEqual(editedStamps)

  // Collapsing and pinning are not edits: the stored time and the stamp stay.
  await edit.hover()
  await edit.getByRole('button', { name: 'Note actions' }).click()
  await page.getByRole('menuitem', { name: 'Collapse' }).click()
  await expect(edit.locator('.note-collapsed')).toBeVisible()
  await edit.hover()
  await edit.getByRole('button', { name: 'Pin', exact: true }).click()
  await expect(edit).toHaveClass(/is-pinned/)
  expect(await timesOf('Plan from last summer, held')).toEqual(edited)
  expect(await shown(edit)).toEqual(editedStamps)
})
