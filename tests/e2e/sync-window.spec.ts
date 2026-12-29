/**
 * What comes from his other computer, as the window takes it in (src/renderer/src/state/sync.ts): the
 * notes file is changed behind the window as the sync engine changes it, and the window is told.
 * With two real computers and a folder between them: sync.spec.ts.
 */
import { existsSync, readdirSync, renameSync, statSync } from 'node:fs'
import { join } from 'node:path'
import type { ElectronApplication, Page } from '@playwright/test'
import type { SyncApplied, SyncPage, SyncSettled, SyncState } from '@shared/sync/types'
import type { EntryData } from '@shared/trades/types'
import type { Note, RichDoc } from '@shared/types'
import { board, editorBody, focusView, makePng, notes, writeNote } from './helpers'
import { expect, test } from './fixtures'
import { expectWindowError, launch } from './launch'
import { blankEntry, openTrades, seedJournal } from './trades-helpers'

type Change = { note?: { id: string; title?: string | null; lines?: string[] }; trash?: string; purge?: string; entry?: { id: string; data: Partial<EntryData> } }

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
        purge: (ids: string[]) => unknown
        loadJournal: () => { entries: Array<{ id: string; revision: number; data: object }> }
        saveEntry: (input: object) => unknown
      }
      const what = { notes: [] as string[], notesGone: [] as string[], board: true, pins: true, journal: false }
      for (const { note, trash, purge, entry } of changes) {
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
        if (purge) {
          library.trashNote(purge)
          library.purge([purge])
          what.notesGone.push(purge)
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
  await page.getByTestId('board-scroll').evaluate((scroller) => (scroller.scrollTop = 5000))
  // Cards that come into sight get their real height first.
  await page.waitForTimeout(400)
  const seen = notes(page).filter({ hasText: 'Note 6' })
  const before = (await seen.boundingBox())!
  await comes(app, [{ note: { id: 'from-the-mac-1', lines: ['Written on the Mac', 'a', 'b', 'c'] } }, { note: { id: id('Note 1'), lines: ['Note 1', 'now with', 'many', 'more', 'lines', 'in', 'it'] } }, { trash: id('Note 2') }])
  await expect(notes(page).filter({ hasText: 'Written on the Mac' })).toHaveCount(1)
  await expect(notes(page).filter({ hasText: 'Note 2' })).toHaveCount(0)
  await expect.poll(async () => Math.abs((await seen.boundingBox())!.y - before.y)).toBeLessThan(2)
  await page.waitForTimeout(300)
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
  await expect(page.locator('.toast')).toContainText('"goes" was moved to Trash on your other computer.')
  await page.getByRole('button', { name: 'Bring it back' }).click()
  await expect(notes(page)).toHaveCount(1)
  await comes(app, [{ trash: note!.id }])

  await writeNote(page, ['stays'])
  const [second] = await stored(app)
  await notes(page).first().click()
  await page.keyboard.press('Control+End')
  await page.keyboard.type(' because he writes')
  await comes(app, [{ trash: second!.id }])
  await expect.poll(async () => (await stored(app)).map((one) => one.plainText)).toEqual(['stays because he writes'])
  await expect(focusView(page)).toBeVisible()
  // Deleted for good there: his words of this moment still have their note. With none, he is told.
  await page.keyboard.type(' and writes')
  await comes(app, [{ purge: second!.id }])
  await expect.poll(async () => (await stored(app)).map((one) => one.plainText)).toEqual(['stays because he writes and writes'])
  await page.keyboard.type(' on')
  await expect.poll(async () => (await stored(app)).map((one) => one.plainText)).toEqual(['stays because he writes and writes on'])
  await expect(focusView(page)).toBeVisible()
  await comes(app, [{ purge: second!.id }])
  await expect(focusView(page)).toBeHidden()
  await expect(page.locator('.toast').last()).toContainText('was deleted on your other computer.')
  await quit()
})

test('when nothing may come in: while he types, with a backup open; a panel with nothing open in it is no reason', async () => {
  const { app, page, quit, dataDir } = await launch()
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
  await expect(page.getByTestId('backup')).toBeVisible()
  expect((await settle(app)).busy).toBe(false)
  const file = join(dataDir, 'notes.tnbackup')
  await app.evaluate(({ dialog }, target) => {
    dialog.showSaveDialog = (async () => ({ canceled: false, filePath: target })) as unknown as typeof dialog.showSaveDialog
    dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [target] })) as unknown as typeof dialog.showOpenDialog
  }, file)
  await page.getByTestId('export-backup').click()
  await expect.poll(() => existsSync(file)).toBe(true)
  await expect(page.getByTestId('backup-busy')).toBeHidden()
  await page.getByTestId('choose-backup').click()
  await expect(page.getByTestId('import-preview')).toBeVisible()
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

test('the panel says how it stands, in each state', async () => {
  const { app, page, quit } = await launch()
  const say = (patch: Partial<SyncState>): Promise<void> =>
    app.evaluate((_electron, patch) => {
      const off = { on: false, place: null, places: [], peers: [], working: null, trouble: null }
      ;(globalThis as unknown as { __tnTest: { windows: { send: (name: string, payload: unknown) => void } } }).__tnTest.windows.send('sync-state', { ...off, ...patch })
    }, patch)
  await expect(page.getByTestId('bring-here')).toHaveText('Your notes are on another computer? Bring them here')
  await page.getByTestId('bring-here').getByRole('button').click()
  const panel = page.getByTestId('sync')
  await expect(panel).toContainText('Install OneDrive, iCloud Drive, Google Drive or Dropbox on both computers and sign in, then come back here.')
  const found = (name: string, holds: string | null = null) => ({ id: name.toLowerCase().replace(/ /g, '-'), name, path: `/${name}`, holds })

  await say({ places: [found('OneDrive'), found('iCloud Drive')] })
  await expect(panel.getByRole('button', { name: 'Use OneDrive' })).toBeVisible()
  await expect(panel.getByRole('button', { name: 'Use iCloud Drive' })).toBeVisible()
  await expect(panel.getByRole('button', { name: 'Choose another folder…' })).toBeVisible()
  await expect(panel).toContainText('Keep your PC and your Mac the same')

  await say({ places: [found('OneDrive', 'PC'), found('Dropbox')] })
  await expect(panel).toContainText("Your PC's notes are in OneDrive.")
  await expect(panel.getByRole('button', { name: 'Bring them here' })).toBeVisible()

  const on = { on: true, place: { name: 'OneDrive', path: '/OneDrive' } }
  const status = panel.getByTestId('sync-status')
  await say(on)
  await expect(status).toHaveText("Your notes are in OneDrive now. On your other computer: gear, Sync computers, Bring them here.The first time, OneDrive needs a few minutes to carry them over. Its icon shows when it's done.")
  await expect(page.getByTestId('bring-here')).toHaveCount(0)
  await say({ on: true, place: { name: 'My share', path: '/My share' } })
  await expect(status).toContainText('Choose another folder, and pick this same one')
  const at = new Date()
  at.setHours(0, 5, 0, 0)
  await say({ ...on, peers: [{ id: 'mac', name: 'Mac', lastTakenAt: at.getTime() }] })
  await expect(status).toHaveText('Same as your Mac.Last change from it: 12:05 AM.')
  await expect(panel).toContainText('Each computer keeps its own size, colors and hotkeys.')
  await say({ ...on, working: { way: 'in', from: 'PC', pictures: 180 } })
  await expect(status).toHaveText("Bringing in your PC's notes: 180 pictures to go.")
  await say({ ...on, working: { way: 'out', from: null, pictures: 1 } })
  await expect(status).toHaveText('Putting your notes in OneDrive: 1 picture to go.')
  await say({ ...on, trouble: 'unreachable' })
  await expect(panel.getByRole('alert')).toHaveText("OneDrive can't be reached. What you write is safe on this computer and goes over when it's back.")
  await say({ ...on, trouble: 'not-allowed' })
  await expect(panel.getByRole('alert')).toContainText("Your Mac doesn't let Trading Notes into OneDrive.")
  await say({ ...on, trouble: 'full' })
  await expect(panel.getByRole('alert')).toContainText('The disk of this computer is full')
  await say({ ...on, peers: [{ id: 'mac', name: 'Mac', lastTakenAt: null }], trouble: 'not-arriving' })
  await expect(panel.getByRole('alert')).toHaveText("What you write here hasn't reached your Mac for a day. Check that OneDrive is running on both computers and has room.")
  await say({ ...on, trouble: 'older-app' })
  await expect(panel.getByRole('alert')).toContainText('Update Trading Notes on this computer.')
  await expect(panel).toContainText('Stopping deletes nothing')
  await expect(panel.getByRole('button', { name: 'Stop syncing on this computer' })).toBeVisible()
  if (process.env.TN_SHOTS) {
    await say({ places: [found('OneDrive', 'PC'), found('iCloud Drive'), found('Dropbox')] })
    await page.screenshot({ path: `${process.env.TN_SHOTS}/off.png` })
    await say({ ...on, peers: [{ id: 'mac', name: 'Mac', lastTakenAt: at.getTime() }], trouble: 'unreachable' })
    await page.screenshot({ path: `${process.env.TN_SHOTS}/on.png` })
    await say({})
    await page.getByRole('button', { name: 'Close' }).click()
    await page.screenshot({ path: `${process.env.TN_SHOTS}/empty.png` })
  }
  await quit()
})

test('a picture that came late is drawn once it is here', async () => {
  const { app, page, dataDir, quit } = await launch()
  expectWindowError(/Failed to load resource/)
  const png = makePng(320, 180, [40, 120, 200]).toString('base64')
  const hidden = await app.evaluate((_electron, png) => {
    const { library } = (globalThis as unknown as { __tnTest: { library: { importImage: (input: object) => { id: string }; createNote: (input: object) => unknown } } }).__tnTest
    const { id } = library.importImage({ bytes: new Uint8Array(Buffer.from(png, 'base64')), name: 'chart.png', width: 320, height: 180, preview: null })
    const content = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'With a chart' }] }, { type: 'noteImage', attrs: { attachmentId: id, width: 100, naturalWidth: 320, naturalHeight: 180 } }] }
    library.createNote({ id: 'note-with-chart', title: null, content, tags: [], placement: { kind: 'row', index: 0 } })
    return id
  }, png)
  // Its file is still on its way.
  const files = readdirSync(dataDir, { recursive: true, encoding: 'utf8' }).filter((path) => path.includes(hidden) && statSync(join(dataDir, path)).isFile())
  expect(files.length).toBeGreaterThan(0)
  for (const path of files) renameSync(join(dataDir, path), join(dataDir, `${path}.away`))
  const said = (what: SyncApplied) => app.evaluate((_electron, what) => (globalThis as unknown as { __tnTest: { windows: { send: (name: string, payload: unknown) => void } } }).__tnTest.windows.send('sync-applied', what), what)
  const nothing = { notes: [], notesGone: [], board: false, pins: false, journal: false }
  await said({ ...nothing, notes: ['note-with-chart'], board: true })
  await expect(page.locator('.board figure[data-missing]')).toHaveCount(1)
  for (const path of files) renameSync(join(dataDir, `${path}.away`), join(dataDir, path))
  await said(nothing)
  await expect(page.locator('.board figure[data-missing]')).toHaveCount(0)
  await expect.poll(() => page.locator('.board figure img').evaluate((img) => (img as HTMLImageElement).naturalWidth)).toBeGreaterThan(0)
  await quit()
})
