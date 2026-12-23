/**
 * One card of the board, drawn while nothing is open on it. A start draws every card there is, so
 * what a card builds for a menu nobody opened is built a thousand times over.
 */
import { createElement, type FunctionComponent } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, expect, it, vi } from 'vitest'

const built = vi.hoisted(() => [] as string[])
const part = vi.hoisted(() => (name: string) => () => {
  built.push(name)
  return null
})
vi.mock('../../src/renderer/src/state/store', () => ({ useStore: { subscribe: () => () => {} } }))
vi.mock('../../src/renderer/src/state/actions', () => ({}))
vi.mock('../../src/renderer/src/components/NoteContent', () => ({ NoteContent: part('its words') }))
vi.mock('../../src/renderer/src/components/NoteStamps', () => ({ NoteStamps: part('its time') }))
vi.mock('../../src/renderer/src/components/pictureMenu', () => ({ openNotePictures: () => {}, pictureEntries: () => [] }))
vi.mock('../../src/renderer/src/components/ui', () => ({ IconButton: part('a button'), MenuList: part('a menu'), Popover: part('a popover') }))

// Through vi.importActual: the node project has no JSX or DOM, so its type check does not follow the renderer.
const { NoteCard } = await vi.importActual<{ NoteCard: FunctionComponent<Record<string, unknown>> }>('../../src/renderer/src/components/NoteCard')

beforeEach(() => void (built.length = 0))

it('a card is its words, its time and its two buttons; the menu and what holds it come when he opens it', () => {
  const note = { id: 'n1', kind: 'note', title: null, content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'swept the low' }] }] }, plainText: 'swept the low', captions: '', tags: [], collapsed: false, createdAt: 1, updatedAt: 1 }
  renderToStaticMarkup(createElement(NoteCard, { note, rowId: 'r1', slot: 0, paired: false, pinned: false, placeholder: false, spotlit: false }))
  expect(built).toEqual(['a button', 'a button', 'its words', 'its time'])
})
