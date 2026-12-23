/**
 * What comes from his other computer, as the window takes it in (src/renderer/src/state/sync.ts): the
 * notes file is changed behind the window as the sync engine changes it, and the window is told.
 * With two real computers and a folder between them: sync.spec.ts.
 */
import type { ElectronApplication, Page } from '@playwright/test'
import type { SyncApplied, SyncPage, SyncSettled } from '@shared/sync/types'
import type { EntryData } from '@shared/trades/types'
import type { Note, RichDoc } from '@shared/types'
import { board, editorBody, focusView, notes, writeNote } from './helpers'
import { expect, test } from './fixtures'
import { launch } from './launch'
import { blankEntry, openTrades, seedJournal } from './trades-helpers'

type Change = { note?: { id: string; title?: string | null; lines?: string[] }; trash?: string; entry?: { id: string; data: Partial<EntryData> } }

/** His other computer changed these; the window hears of it. */
async function comes(app: ElectronApplication, changes: Change[], quiet = false): Promise<void> {
  await app.evaluate(
    (_electron, { changes, quiet }) => {
      const { library, windows } = (globalThis as unknown as { __tnTest: { library: Lib; windows: { send: (name: string, payload: unknown) => void } } }).__tnTest
      type Lib = {
        listLive: () => Note[]
        saveNote: (input: object) => unknown
        createNote: (input: object) => unknown
        trashNote: (id: string) => unknown
        loadJournal: () => { entries: Array<{ id: string; revision: number; data: object }> }
        saveEntry: (input: object) => unknown
      }
      const what = { notes: [] as string[], notesGone: [] as string[], board: true, pins: true, journal: false }
      for (const { note, trash, entry } of changes) {
        if (note) {
          const there = library.listLive().find((one) => one.id === note.id)
          // A line that says the same is the same line, with its time and all.
          const blocks = there?.content.content ?? []
          const same = (text: string) => blocks.find((block) => (block.content ?? []).map((part) => part.text ?? '').join('') === text)
          const content = { type: 'doc', content: (note.lines ?? []).map((text) => same(text) ?? { type: 'paragraph', content: [{ type: 'text', text }] }) }
          if (there) library.saveNote({ id: note.id, expectedRevision: there.revision, ...(note.title === undefined ? {} : { title: note.title }), ...(note.lines ? { content } : {}) })
          else library.createNote({ id: note.id, title: note.title ?? null, content, tags: [], placement: { kind: 'row', index: 0 } })
          what.notes.push(note.id)
        }
        if (trash) {
          library.trashNote(trash)
          what.notesGone.push(trash)
        }
        if (entry) {
          const there = library.loadJournal().entries.find((one) => one.id === entry.id)!
          library.saveEntry({ id: entry.id, expectedRevision: there.revision, data: { ...there.data, ...entry.data } })
          what.journal = true
        }
      }
      if (!quiet) windows.send('sync-applied', what satisfies SyncApplied)
    },
    { changes, quiet }
  )
}

const stored = (app: ElectronApplication): Promise<Note[]> => app.evaluate(() => (globalThis as unknown as { __tnTest: { library: { listLive: () => Note[] } } }).__tnTest.library.listLive())
const linesOf = (note: Note | undefined): string[] => ((note?.content as RichDoc).content ?? []).map((node) => (node.content ?? []).map((part) => part.text ?? '').join(''))

/** May something come in now? */
const settle = (app: ElectronApplication): Promise<SyncSettled> =>
  app.evaluate(({ ipcMain }) => {
    const { windows } = (globalThis as unknown as { __tnTest: { windows: { send: (name: string, payload: unknown) => void } } }).__tnTest
    const token = String(Math.random())
    return new Promise<SyncSettled>((resolve) => {
      const heard = (_event: unknown, said: SyncSettled): void => {
        if (said.token !== token) return
        ipcMain.off('tn:sync:settled', heard)
        resolve(said)
      }
      ipcMain.on('tn:sync:settled', heard)
      windows.send('sync-settle', { token })
    })
  })

const takePage = (app: ElectronApplication, page: Omit<SyncPage, 'token'>): Promise<boolean> =>
  app.evaluate(({ ipcMain }, page) => {
    const { windows } = (globalThis as unknown as { __tnTest: { windows: { send: (name: string, payload: unknown) => void } } }).__tnTest
    return new Promise<boolean>((resolve) => {
      ipcMain.once('tn:sync:paged', (_event, said: { ok: boolean }) => resolve(said.ok))
      windows.send('sync-page', { ...page, token: 'page' })
    })
  }, page)

const caretLine = (page: Page): Promise<{ text: string; at: number }> =>
  page.evaluate(() => {
    const { focusNode, focusOffset } = window.getSelection()!
    return { text: focusNode?.textContent ?? '', at: focusOffset }
  })

test('on the board: what he reads stays where it is, and a new note is there', async () => {
  const { app, page, quit } = await launch({ size: { width: 700, height: 600 } })
  for (let n = 1; n <= 7; n++) await writeNote(page, [`Note ${n}`, 'one', 'two', 'three', 'four'])
  const ids = (await stored(app)).map((note) => ({ id: note.id, name: note.plainText.split('\n')[0] }))
  const id = (name: string): string => ids.find((one) => one.name === name)!.id
  await page.getByTestId('board-scroll').evaluate((scroller) => (scroller.scrollTop = scroller.scrollHeight))
  const seen = notes(page).filter({ hasText: 'Note 6' })
  const before = (await seen.boundingBox())!
  await comes(app, [{ note: { id: 'from-the-mac-1', lines: ['Written on the Mac', 'a', 'b', 'c'] } }, { note: { id: id('Note 1'), lines: ['Note 1', 'now with', 'many', 'more', 'lines', 'in', 'it'] } }, { trash: id('Note 2') }])
  await expect(notes(page).filter({ hasText: 'Written on the Mac' })).toHaveCount(1)
  await expect(notes(page).filter({ hasText: 'Note 2' })).toHaveCount(0)
  expect(Math.abs((await seen.boundingBox())!.y - before.y)).toBeLessThan(2)
  await expect(page.locator('.toast')).toHaveCount(0)
  await quit()
})

test('in the note he has open: the caret stays, he types on, and Ctrl+Z is only his', async () => {
  const { app, page, quit } = await launch()
  await writeNote(page, ['first line', 'second line'])
  const [note] = await stored(app)
  await notes(page).first().click()
  await expect(focusView(page)).toBeVisible()
  await editorBody(page).getByText('second line').click()
  await page.keyboard.press('End')
  for (let n = 0; n < 4; n++) await page.keyboard.press('ArrowLeft')
  await page.keyboard.type('X')
  await expect.poll(async () => linesOf((await stored(app))[0])).toEqual(['first line', 'second Xline'])
  await comes(app, [{ note: { id: note!.id, title: 'From the Mac', lines: ['above it all', 'first line, longer', 'second Xline', 'and below'] } }])
  await expect(editorBody(page).locator('p')).toHaveText(['above it all', 'first line, longer', 'second Xline', 'and below'])
  await expect(page.locator('.focus-title')).toHaveValue('From the Mac')
  expect(await caretLine(page)).toEqual({ text: 'second Xline', at: 8 })
  await page.keyboard.type('Y')
  await expect.poll(async () => linesOf((await stored(app))[0])).toEqual(['above it all', 'first line, longer', 'second XYline', 'and below'])
  await page.keyboard.press('Control+z')
  await page.keyboard.press('Control+z')
  await expect(editorBody(page).locator('p')).toHaveText(['above it all', 'first line, longer', 'second line', 'and below'])
  await quit()
})

test('he types while it comes: both keep every word, whichever is first', async () => {
  const { app, page, quit } = await launch()
  await writeNote(page, ['shared line'])
  const [note] = await stored(app)
  await notes(page).first().click()
  await page.keyboard.press('Control+End')
  await page.keyboard.press('Enter')
  // His save finds the other computer's words in the notes file, before the window was told.
  await page.keyboard.type('mine one')
  await comes(app, [{ note: { id: note!.id, lines: ['shared line', 'theirs one'] } }], true)
  await page.keyboard.type(' and more')
  await expect.poll(async () => linesOf((await stored(app))[0]).filter(Boolean).sort()).toEqual(['mine one and more', 'shared line', 'theirs one'])
  await expect(editorBody(page)).toContainText('theirs one')
  // And told while his last words are not stored.
  await page.keyboard.type(' yes')
  await comes(app, [{ note: { id: note!.id, lines: [...linesOf((await stored(app))[0]), 'theirs two'] } }])
  await page.keyboard.type(' no')
  await expect.poll(async () => linesOf((await stored(app))[0]).filter(Boolean).sort()).toEqual(['mine one and more yes no', 'shared line', 'theirs one', 'theirs two'])
  await quit()
})

test('the open note went to Trash there: the board shows; written on in that moment, it stays', async () => {
  const { app, page, quit } = await launch()
  await writeNote(page, ['goes'])
  const [note] = await stored(app)
  await notes(page).first().click()
  await expect(focusView(page)).toBeVisible()
  await comes(app, [{ trash: note!.id }])
  await expect(focusView(page)).toBeHidden()
  await expect(notes(page)).toHaveCount(0)

  await writeNote(page, ['stays'])
  const [second] = await stored(app)
  await notes(page).first().click()
  await page.keyboard.press('Control+End')
  await page.keyboard.type(' because he writes')
  await comes(app, [{ trash: second!.id }])
  await expect.poll(async () => (await stored(app)).map((one) => one.plainText)).toEqual(['stays because he writes'])
  await expect(focusView(page)).toBeVisible()
  await quit()
})

test('when nothing may come in: while he types, with a backup open; the panel itself is no reason', async () => {
  const { app, page, quit } = await launch()
  await writeNote(page, ['some words'])
  expect((await settle(app)).busy).toBe(true)
  await page.waitForTimeout(3100)
  expect(await settle(app)).toMatchObject({ busy: false, leave: [] })
  await page.getByTestId('gear').click()
  await page.getByRole('menuitem', { name: 'Sync computers' }).click()
  await expect(page.getByTestId('sync')).toBeVisible()
  expect((await settle(app)).busy).toBe(false)
  await page.getByRole('button', { name: 'Close' }).click()
  await page.getByTestId('gear').click()
  await page.getByRole('menuitem', { name: 'Backup and import' }).click()
  expect((await settle(app)).busy).toBe(true)
  await quit()
})

test('a trade that came is in the open journal, and the page he is on stays', async () => {
  const { app, page, quit } = await launch()
  const [one, two] = await seedJournal(app, [blankEntry({ rawText: 'first trade' }), blankEntry({ rawText: 'second trade' })])
  await openTrades(page)
  await page.getByTestId('log-row').filter({ hasText: 'first trade' }).click()
  await expect(page.getByTestId('entry-page')).toContainText('first trade')
  await comes(app, [{ entry: { id: one!, data: { rawText: 'first trade, and what the Mac said' } } }, { entry: { id: two!, data: { rawText: 'second, changed' } } }])
  await expect(page.getByTestId('entry-page')).toContainText('and what the Mac said')
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('log-row').filter({ hasText: 'second, changed' })).toHaveCount(1)
  await expect(board(page)).toBeHidden()
  await quit()
})

test('Q: a rule taken away there is gone here, and the chat has the new lines', async () => {
  const { app, page, quit } = await launch()
  await page.waitForTimeout(3100)
  await settle(app)
  const at = Date.now() - 60_000
  const fact = (id: string, text: string) => ({ id, text, at, kind: 'Rule' })
  const memory = (facts: object[]) => JSON.stringify({ version: 1, chat: 1, facts, lines: [], thread: 'their-thread', reminders: [] })
  const day = await page.evaluate((at) => new Date(at - 0).toISOString(), at)
  expect(day).toBeTruthy()
  const chatKey = `tn.q.days.chat.${await app.evaluate(() => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(new Date(Date.now() + 7 * 3_600_000)))}`
  const line = (id: string, who: string, text: string) => ({ id, thread: 'their-thread', who, text, at })
  expect(await takePage(app, { mode: 'merge', page: { 'tn.q.coach.1': memory([fact('a', 'No trades at lunch.'), fact('b', 'Two losses and done.')]) }, gone: [] })).toBe(true)
  await settle(app)
  expect(await takePage(app, { mode: 'replace', page: { 'tn.q.coach.1': memory([fact('b', 'Two losses and done.')]), [chatKey]: JSON.stringify([line('l1', 'You', 'How was my week?'), line('l2', 'Q', 'Quiet so far.')]) }, gone: [] })).toBe(true)
  const kept = await app.evaluate(() => (globalThis as unknown as { __tnTest: { library: { getPageStore: (days: boolean) => Record<string, string> } } }).__tnTest.library.getPageStore(true))
  expect((JSON.parse(kept['tn.q.coach.1']!) as { facts: Array<{ text: string }> }).facts.map((one) => one.text)).toEqual(['Two losses and done.'])
  await page.getByTestId('tab-q').click()
  await expect(page.getByText('How was my week?')).toBeVisible()
  await quit()
})
