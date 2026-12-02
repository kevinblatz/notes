import { describe, expect, it } from 'vitest'
import { IMAGE_NODE } from '@shared/content'
import { entryFromNote } from '@shared/trades/noteToEntry'
import type { Note, RichNode } from '@shared/types'

const image = (attachmentId: unknown, attrs: Record<string, unknown> = {}): RichNode => ({ type: IMAGE_NODE, attrs: { attachmentId, width: 100, caption: '', naturalWidth: null, naturalHeight: null, ...attrs } })
const paragraph = (text: string): RichNode => ({ type: 'paragraph', content: [{ type: 'text', text }] })

function note(patch: Partial<Note> = {}): Note {
  return {
    id: 'note-0000001',
    kind: 'note',
    title: null,
    content: { type: 'doc', content: [] },
    plainText: '',
    captions: '',
    tags: [],
    collapsed: false,
    // Wednesday 25 November 2026, 09:42 in New York.
    createdAt: Date.UTC(2026, 10, 25, 14, 42),
    updatedAt: Date.UTC(2026, 10, 25, 14, 42),
    deletedAt: null,
    revision: 1,
    extra: {},
    ...patch
  }
}

let serial = 0
const options = { newId: () => `shot-${++serial}` }

describe('a note as the start of an entry', () => {
  it('takes the title and the plain text as the paragraph', () => {
    expect(entryFromNote(note({ title: ' MES long ', plainText: 'swept the low\ntook the 5m fvg\n' }), options).rawText).toBe('MES long\nswept the low\ntook the 5m fvg')
    expect(entryFromNote(note({ plainText: 'only words' }), options).rawText).toBe('only words')
    expect(entryFromNote(note({ title: 'Only a title' }), options).rawText).toBe('Only a title')
    expect(entryFromNote(note(), options)).toEqual({ rawText: '', shots: [], day: '2026-11-25' })
  })

  it('keeps the pictures by their attachment ids, with their captions, each once and in order', () => {
    serial = 0
    const content = {
      type: 'doc' as const,
      content: [
        paragraph('before'),
        image('att-00000001', { caption: '  the sweep  ', naturalWidth: 1920, naturalHeight: 1080 }),
        { type: 'bulletList', content: [{ type: 'listItem', content: [image('att-00000002')] }] },
        image('att-00000001', { caption: 'again' }),
        image('bad id'),
        image(42)
      ]
    }
    expect(entryFromNote(note({ content }), options).shots).toEqual([
      { id: 'shot-1', attachmentId: 'att-00000001', role: 'entry', caption: 'the sweep', width: 1920, height: 1080 },
      { id: 'shot-2', attachmentId: 'att-00000002', role: 'entry', caption: '', width: null, height: null }
    ])
  })

  it('makes its own shot ids when none are given', () => {
    const seed = entryFromNote(note({ content: { type: 'doc', content: [image('att-00000001'), image('att-00000002')] } }))
    expect(seed.shots.map((shot) => shot.id).every((id) => /^[0-9a-f-]{36}$/.test(id))).toBe(true)
    expect(new Set(seed.shots.map((shot) => shot.id)).size).toBe(2)
  })

  it('takes the day of a session log from its date, and leaves the app’s own title out', () => {
    const log = note({ title: 'Session log · Thu 19 Nov', plainText: '09:42:10 — long from the gap', extra: { sessionLog: '2026-11-19' } })
    expect(entryFromNote(log, options)).toEqual({ rawText: '09:42:10 — long from the gap', shots: [], day: '2026-11-19' })
    // A mark that is not a date is not a session log.
    expect(entryFromNote(note({ title: 'Mine', extra: { sessionLog: 'yesterday' } }), options)).toMatchObject({ rawText: 'Mine', day: '2026-11-25' })
  })

  it('gives a session log dated on a weekend the trading day it belongs to', () => {
    // Weeks run Monday to Friday: a Saturday or a Sunday is no trading day of its own.
    const saturday = note({ extra: { sessionLog: '2026-11-28' }, createdAt: Date.UTC(2026, 10, 28, 15, 0) })
    expect(entryFromNote(saturday, options).day).toBe('2026-11-27')
    // Sunday 19:00 in New York: the Asia open already belongs to Monday.
    const sundayEvening = note({ extra: { sessionLog: '2026-11-29' }, createdAt: Date.UTC(2026, 10, 30, 0, 0) })
    expect(entryFromNote(sundayEvening, options).day).toBe('2026-11-30')
    // Sunday afternoon is still the weekend after Friday.
    const sundayAfternoon = note({ extra: { sessionLog: '2026-11-29' }, createdAt: Date.UTC(2026, 10, 29, 18, 0) })
    expect(entryFromNote(sundayAfternoon, options).day).toBe('2026-11-27')
    // A weekday log keeps its own date, whenever the note was made.
    expect(entryFromNote(note({ extra: { sessionLog: '2026-11-19' }, createdAt: Date.UTC(2026, 10, 20, 1, 0) }), options).day).toBe('2026-11-19')
  })

  it('takes the trading day the note was made on, on the journal’s clock', () => {
    // 19:30 on Wednesday in New York already belongs to Thursday.
    expect(entryFromNote(note({ createdAt: Date.UTC(2026, 10, 26, 0, 30) }), options).day).toBe('2026-11-26')
    // Saturday morning belongs to the Friday before.
    expect(entryFromNote(note({ createdAt: Date.UTC(2026, 10, 28, 15, 0) }), options).day).toBe('2026-11-27')
    // The same moment on a Tokyo clock is Thursday 09:30.
    expect(entryFromNote(note({ createdAt: Date.UTC(2026, 10, 26, 0, 30) }), { ...options, zone: 'Asia/Tokyo' }).day).toBe('2026-11-26')
    expect(entryFromNote(note({ createdAt: Date.UTC(2026, 10, 25, 4, 0) }), { ...options, zone: 'Asia/Tokyo' }).day).toBe('2026-11-25')
  })

  it('does not change the note', () => {
    const original = note({ title: 'T', plainText: 'words', content: { type: 'doc', content: [image('att-00000001')] } })
    const copy = structuredClone(original)
    entryFromNote(original, options)
    expect(original).toEqual(copy)
  })
})
