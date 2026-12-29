/** The times of a note's lines after Q 0.8.1, which knows none, saved the note (store/lineTimes.ts). Everything here is made up. */
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, expect, it } from 'vitest'
import { withoutTimes } from '@shared/content'
import type { RichDoc, RichNode } from '@shared/types'
import { Library } from '../../src/main/store/library'
import { cleanupTempDirs, makePng, tempDir } from './helpers'

const opened: Library[] = []
const open = (dir: string): Library => (opened.push(new Library(dir)), opened.at(-1)!)
afterEach(() => {
  for (const library of opened.splice(0)) library.close()
  cleanupTempDirs()
})

const ID = 'note-00000001'
const T = Date.UTC(2026, 10, 16, 14, 30)
const at = (minutes: number, edited?: number): object => ({ writtenAt: T + minutes * 60_000, ...(edited === undefined ? {} : { editedAt: T + edited * 60_000 }) })
const line = (text: string, attrs?: object): RichNode => ({ type: 'paragraph', ...(attrs ? { attrs: { ...attrs } } : {}), content: [{ type: 'text', text }] })
const doc = (...content: RichNode[]): RichDoc => ({ type: 'doc', content })
const contentOf = (library: Library, id = ID): RichDoc => library.db.getNote(id)!.content

/** A save of the note by 0.8.1: every time dropped, the revision one further, no row it does not know touched. */
function savedIn081(dir: string, change: (blocks: RichNode[]) => RichNode[] = (blocks) => blocks, id = ID): void {
  const raw = new DatabaseSync(join(dir, 'notes.db'))
  const row = raw.prepare('SELECT content_json FROM notes WHERE id = ?').get(id) as { content_json: string }
  const stripped = withoutTimes(JSON.parse(row.content_json) as RichDoc)
  raw.prepare('UPDATE notes SET content_json = ?, updated_at = updated_at + 1000, revision = revision + 1 WHERE id = ?').run(JSON.stringify(doc(...change(stripped.content!))), id)
  raw.close()
}

function written(): { dir: string; blocks: RichNode[] } {
  const dir = tempDir()
  const library = open(dir)
  const chart = library.importImage({ bytes: makePng(9, 7, [20, 120, 90]), name: 'chart.png', width: 9, height: 7, preview: null }).id
  library.createNote({ id: ID, title: 'made-up day', content: doc(line('from before there were times')), tags: [], placement: { kind: 'row', index: 0 } })
  const blocks: RichNode[] = [
    line('from before there were times'),
    { type: 'noteImage', attrs: { attachmentId: chart, width: 100, caption: '', naturalWidth: 9, naturalHeight: 7, ...at(1) } },
    line('swept the low', at(2, 20)),
    line('out', at(3)),
    { type: 'taskList', content: [{ type: 'taskItem', attrs: { checked: true }, content: [line('news checked', at(4))] }] },
    line('out', at(5))
  ]
  expect(library.saveNote({ id: ID, expectedRevision: 1, content: doc(...blocks) })).toMatchObject({ ok: true })
  opened.pop()!.close()
  return { dir, blocks }
}

it('a line added in 0.8.1: every other line and chart has its time again at the next start, once, and nothing else changed', () => {
  const { dir, blocks } = written()
  savedIn081(dir, (old) => [...old.slice(0, 3), line('added there'), ...old.slice(3)])
  const library = open(dir)
  const before = library.db.getNote(ID)!
  expect(JSON.stringify(before.content)).not.toContain('writtenAt')
  expect(library.db.restoreLineTimes()).toBe(1)
  const after = library.db.getNote(ID)!
  expect(after.content).toEqual(doc(...blocks.slice(0, 3), line('added there'), ...blocks.slice(3)))
  expect([after.updatedAt, after.title, after.revision]).toEqual([before.updatedAt, before.title, before.revision + 1])
  expect(library.db.restoreLineTimes()).toBe(0)
  expect(library.db.getNote(ID)!.revision).toBe(after.revision)
})

it('no time is guessed: words changed there have none, nor words that stand there more or less often than before', () => {
  const { dir, blocks } = written()
  // One "out" taken away: which of the two it was is not known. The chart is moved to the end.
  savedIn081(dir, (old) => [old[0]!, line('swept the low twice'), old[3]!, old[4]!, old[1]!])
  const library = open(dir)
  library.db.restoreLineTimes()
  expect(contentOf(library)).toEqual(doc(blocks[0]!, line('swept the low twice'), line('out'), blocks[4]!, blocks[1]!))
})

it('a note whose times are older than this version’s row gets one at a start; a note gone for good, and one without times, leave none', () => {
  const { dir, blocks } = written()
  const raw = new DatabaseSync(join(dir, 'notes.db'))
  raw.exec(`DELETE FROM settings WHERE key LIKE 'times.%'`)
  raw.close()
  let library = open(dir)
  expect(library.db.restoreLineTimes()).toBe(0)
  expect(contentOf(library)).toEqual(doc(...blocks))
  opened.pop()!.close()
  savedIn081(dir)
  library = open(dir)
  expect(library.db.restoreLineTimes()).toBe(1)
  expect(contentOf(library)).toEqual(doc(...blocks))

  library.createNote({ id: 'note-00000002', title: null, content: doc(line('no time')), tags: [], placement: { kind: 'row', index: 0 } })
  expect(Object.keys(library.db.settingsUnder('times.'))).toEqual([`times.${ID}`])
  library.trashNote(ID)
  library.db.restoreLineTimes()
  expect(Object.keys(library.db.settingsUnder('times.'))).toEqual([`times.${ID}`])
  library.db.purgeNotes([ID])
  library.db.restoreLineTimes()
  expect(library.db.settingsUnder('times.')).toEqual({})
})
