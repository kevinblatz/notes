/** Two cases of a note that comes in while it is open: he stands on a line he only clicked (editor/freeLine.ts), and it is deleted for good there, chart and all (state/sync.ts). Made-up charts and words only. */
import { expect, test } from './fixtures'
import { editorBody, focusView, noteByText } from './helpers'
import { launch, type Launched } from './launch'
import { seedNote, today, type Block, type Handle } from './photo-kit'

let ctx: Launched
test.beforeEach(async () => void (ctx = await launch({ size: { width: 745, height: 1010 } })))
test.afterEach(() => ctx.quit())

type Lib = Handle['library'] & {
  saveNote: (input: object) => unknown
  trashNote: (id: string) => unknown
  purge: (ids: string[]) => unknown
}
const lines = (): Promise<string[]> => editorBody(ctx.page).evaluate((root) => (root as unknown as { editor: { getJSON: () => { content: any[] } } }).editor.getJSON().content.map((node) => (node.type === 'noteImage' ? '[chart]' : (node.content ?? []).map((part: any) => part.text ?? '').join(''))))

async function open(): Promise<string> {
  const { app, page } = ctx
  const id = await seedNote(app, page, 'Tuesday', [{ chart: 1, at: today(8, 31) }, { text: 'one long', at: today(8, 33) }, { chart: 2, at: today(9, 2) }, { text: 'two short', at: today(9, 3) }])
  await page.reload()
  await page.waitForSelector('.app[data-ready="true"]')
  await noteByText(page, 'Tuesday').focus()
  await page.keyboard.press('Enter')
  await expect(focusView(page)).toBeVisible()
  await page.waitForFunction(() => Array.from(document.querySelectorAll<HTMLImageElement>('.focus-editor img')).every((img) => img.complete && img.naturalWidth > 0))
  await page.waitForTimeout(300)
  return id
}

test('he clicks between two charts, the note comes in with a longer last line, and he types', async () => {
  const { app, page } = ctx
  const id = await open()
  await editorBody(page).locator('p', { hasText: 'one long' }).scrollIntoViewIfNeeded()
  const above = (await editorBody(page).locator('p', { hasText: 'one long' }).boundingBox())!
  const below = (await editorBody(page).locator('.image-node').nth(1).boundingBox())!
  await page.mouse.click(above.x + 200, (above.y + above.height + below.y - 11) / 2)
  await expect.poll(lines).toEqual(['[chart]', 'one long', '', '', '[chart]', 'two short'])
  await app.evaluate((_electron, id) => {
    const { library, windows } = (globalThis as unknown as { __tnTest: { library: Lib; windows: { send: (name: string, what: unknown) => void } } }).__tnTest
    const note = library.listLive().find((one) => one.id === id) as unknown as { revision: number; content: { type: string; content: Block[] } }
    const content = structuredClone(note.content)
    content.content[3]!.content![0]!.text = 'two short, held'
    library.saveNote({ id, expectedRevision: note.revision, content })
    windows.send('sync-applied', { notes: [id], notesGone: [], board: true, pins: false, journal: false })
  }, id)
  await expect.poll(async () => (await lines()).at(-1)).toBe('two short, held')
  await page.keyboard.type('flat till 9')
  await page.waitForTimeout(700)
  expect((await lines()).filter((line) => line !== '')).toEqual(['[chart]', 'one long', 'flat till 9', '[chart]', 'two short, held'])
})

test('the open note with charts is deleted for good there while he types: his words and the places of his charts still have their note', async () => {
  const { app, page } = ctx
  const id = await open()
  await page.keyboard.press('Control+End')
  await page.keyboard.type(' and more')
  await app.evaluate((_electron, id) => {
    const { library, windows } = (globalThis as unknown as { __tnTest: { library: Lib; windows: { send: (name: string, what: unknown) => void } } }).__tnTest
    library.trashNote(id)
    library.purge([id])
    windows.send('sync-applied', { notes: [], notesGone: [id], board: true, pins: false, journal: false })
  }, id)
  // Its charts come out of the folder again (tests/unit/sync/pictures-back.test.ts).
  const there = () =>
    app.evaluate((_electron, id) => {
      const { library } = (globalThis as unknown as { __tnTest: { library: Lib } }).__tnTest
      const note = library.listLive().find((one) => one.id === id)
      return { words: note?.plainText.includes('two short and more') ?? false, charts: (note?.content.content ?? []).filter((block) => block.type === 'noteImage').length }
    }, id)
  await expect.poll(there).toEqual({ words: true, charts: 2 })
})
