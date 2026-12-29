/**
 * What the sheets under the pictures cost the editor at a letter and at a new line, in a note with
 * 100 pictures and 2,000 lines and in a day's note: with them and without them in turns, in one
 * window, so that the machine is as busy for the one as for the other, and the fastest tenth of each
 * is compared. Made-up pictures and words.
 */
import { expect, test } from './fixtures'
import { noteByText } from './helpers'
import { launch } from './launch'
import { chartPng, today, type Handle } from './photo-kit'

for (const [name, charts, lines] of [
  ['100 charts, 2,000 lines', 100, 20],
  ['a day: 14 charts, 28 lines', 14, 2]
] as const) {
  test(`the sheets cost a change next to nothing: ${name}`, async () => {
    test.setTimeout(300_000)
    const ctx = await launch({ size: { width: 745, height: 1010 } })
    const { app, page } = ctx
    const pngs: string[] = []
    for (let i = 0; i < 5; i++) pngs.push((await chartPng(page, i + 1, 'cream', 800, 430)).toString('base64'))
    await app.evaluate((_e, input) => {
      const { library } = (globalThis as unknown as { __tnTest: Handle }).__tnTest
      const content: unknown[] = []
      for (let p = 0; p < input.charts; p++) {
        const at = input.at + p * 120_000
        const id = library.importImage({ bytes: new Uint8Array(Buffer.from(input.pngs[p % 5]!, 'base64')), name: `${p}.png`, width: 800, height: 430, preview: null }).id
        content.push({ type: 'noteImage', attrs: { attachmentId: id, width: 100, caption: '', naturalWidth: 800, naturalHeight: 430, writtenAt: at } })
        for (let l = 0; l < input.lines; l++) content.push({ type: 'paragraph', attrs: { writtenAt: at + l * 1000 }, content: [{ type: 'text', text: `made-up line ${p}.${l}` }] })
      }
      library.createNote({ id: 'made-up-very-long-01', title: 'very long', content: { type: 'doc', content }, tags: [], placement: { kind: 'row', index: 0 } })
    }, { pngs, at: today(8, 0), charts, lines })
    await page.reload()
    await page.waitForSelector('.app[data-ready="true"]')
    await noteByText(page, 'very long').focus()
    await page.keyboard.press('Enter')
    await page.waitForSelector('.focus-editor .ProseMirror .image-node img')
    await page.waitForTimeout(2000)
    const said = await page.evaluate(async () => {
      const { editor } = document.querySelector('.focus-editor .ProseMirror') as unknown as { editor: any }
      const { view } = editor
      const plugin = editor.state.plugins.find((one: { key: string }) => one.key.startsWith('pictureSheets$'))
      if (!plugin) throw new Error('the editor has no sheets')
      const doc = view.state.doc
      let middle = Math.floor(doc.childCount / 2)
      while (!doc.child(middle).isTextblock) middle++
      let pos = 0
      for (let i = 0; i < middle; i++) pos += doc.child(i).nodeSize
      const at = pos + doc.child(middle).nodeSize - 1
      const time = (change: () => void): number => { const t = performance.now(); change(); return performance.now() - t }
      const letter = () => time(() => view.dispatch(view.state.tr.insertText('a', at)))
      const back = () => time(() => view.dispatch(view.state.tr.delete(at, at + 1)))
      const split = () => time(() => view.dispatch(view.state.tr.split(at)))
      const join = () => time(() => view.dispatch(view.state.tr.delete(at, at + 2)))
      const ways = ['without', 'with'] as const
      const letters: Record<string, number[]> = { with: [], without: [] }
      const blocks: Record<string, number[]> = { with: [], without: [] }
      /** Read while the sheets are on. */
      let drawn = 0
      let most = false
      for (let round = 0; round < 90; round++) {
        for (let k = 0; k < 2; k++) {
          const way = ways[(k + round) % 2]!
          const has = view.state.plugins.includes(plugin)
          if (way === 'with' && !has) editor.registerPlugin(plugin)
          if (way === 'without' && has) editor.unregisterPlugin('pictureSheets')
          letter(); back(); letter(); back()
          for (let i = 0; i < 5; i++) letters[way]!.push(letter(), back())
          for (let i = 0; i < 2; i++) blocks[way]!.push(split(), join())
          if (way === 'with' && !drawn) {
            drawn = document.querySelectorAll('.focus-editor .ProseMirror > [class*="picset"]').length
            most = view.dom.classList.contains('picsets')
          }
          if (way === 'without' && document.querySelector('.focus-editor .ProseMirror > [class*="picset"]')) throw new Error('the sheets were still on')
        }
        await new Promise((resolve) => setTimeout(resolve, 0))
      }
      const at10 = (all: number[]): number => [...all].sort((a, b) => a - b)[Math.floor(all.length / 10)]!
      return { letter: [at10(letters.without!), at10(letters.with!)], line: [at10(blocks.without!), at10(blocks.with!)], drawn, most, count: view.state.doc.childCount as number }
    })
    // Only the ends of the sheets carry a class; the note itself says that most of it lies on them.
    expect(said.most).toBe(true)
    expect(said.drawn).toBeLessThanOrEqual(2 * charts)
    expect(said.letter[1]! - said.letter[0]!, 'ms more for a letter').toBeLessThan(0.5)
    expect(said.line[1]! - said.line[0]!, 'ms more for a new line').toBeLessThan(3)
    await ctx.quit()
  })
}
