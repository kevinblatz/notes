import { afterAll, beforeAll, describe, expect, it } from 'vitest'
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

  describe('chosen on one of its pictures', () => {
    const zone = process.env.TZ
    beforeAll(() => {
      process.env.TZ = 'America/Chicago'
    })
    afterAll(() => {
      if (zone === undefined) delete process.env.TZ
      else process.env.TZ = zone
    })
    /** A moment on Chicago's clock in November 2026 (CST). */
    const ct = (day: number, clock: string): number => Date.parse(`2026-11-${day}T${clock}:00-06:00`)
    const bullets = (...lines: string[]): RichNode => ({ type: 'bulletList', content: lines.map((line) => ({ type: 'listItem', content: [paragraph(line)] })) })
    const EMPTY: RichNode = { type: 'paragraph' }
    const content = {
      type: 'doc' as const,
      content: [
        paragraph('plan: one idea at a time'),
        image('att-00000001', { caption: 'the sweep', writtenAt: ct(25, '08:52') }),
        paragraph('swept the low, waiting on the retest'),
        image('att-00000002', { writtenAt: ct(26, '10:11') }),
        image('att-00000003', { writtenAt: ct(26, '10:12'), naturalWidth: 1920, naturalHeight: 1080 }),
        paragraph('long off the gap'),
        bullets('part off at the old high', 'rest left on'),
        EMPTY,
        paragraph('water'),
        image('att-00000001', { writtenAt: ct(27, '09:00') }),
        EMPTY,
        EMPTY,
        paragraph('loose words'),
        { type: 'blockquote', content: [image('att-00000004', { writtenAt: ct(27, '09:30') }), paragraph('someone else said so')] },
        paragraph('under the quote')
      ]
    }
    const day = note({ title: '11/25 trades', plainText: 'all of it', content })
    const of = (only: number, from = day) => {
      const { rawText, shots, day } = entryFromNote(from, { ...options, only })
      return [rawText, shots.map((shot) => shot.attachmentId.slice(-1)).join(''), day]
    }

    it('takes that one with the words under it, on the day he put it in, and leaves the title and everything else', () => {
      expect(of(0)).toEqual(['swept the low, waiting on the retest', '1', '2026-11-25'])
      expect(entryFromNote(day, { ...options, only: 0 }).shots[0]).toMatchObject({ caption: 'the sweep', role: 'entry' })
    })

    it('pictures that stand together go together, whichever he chose', () => {
      expect(of(1)).toEqual(['long off the gap\npart off at the old high\nrest left on', '23', '2026-11-26'])
      expect(of(2)).toEqual(of(1))
      expect(entryFromNote(day, { ...options, only: 2 }).shots[1]).toMatchObject({ width: 1920, height: 1080 })
    })

    it('the same picture put in twice is told apart: its second place has no words, and its own day', () => {
      expect(of(3)).toEqual(['', '1', '2026-11-27'])
    })

    it('one inside a quote is that picture alone', () => {
      expect(of(4)).toEqual(['', '4', '2026-11-27'])
    })

    it('one without a time is of the day the note was made; one in a session log of the log’s day, whenever he put it in', () => {
      const old = note({ content: { type: 'doc', content: [image('att-00000001'), paragraph('from before times were kept')] } })
      expect(of(0, old)).toEqual(['from before times were kept', '1', '2026-11-25'])
      const log = note({ title: 'Session log · Thu 19 Nov', extra: { sessionLog: '2026-11-19' }, content: { type: 'doc', content: [image('att-00000001', { writtenAt: ct(20, '07:00') }), paragraph('in on the retest')] } })
      expect(of(0, log)).toEqual(['in on the retest', '1', '2026-11-19'])
    })

    it('a picture that is not in the note any more is the whole note, as before', () => {
      expect(entryFromNote(day, { ...options, only: 9 }).rawText).toBe('11/25 trades\nall of it')
    })
  })

  it('does not change the note', () => {
    const original = note({ title: 'T', plainText: 'words', content: { type: 'doc', content: [image('att-00000001')] } })
    const copy = structuredClone(original)
    entryFromNote(original, options)
    expect(original).toEqual(copy)
  })
})
