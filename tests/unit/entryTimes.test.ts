import { afterEach, describe, expect, it, vi } from 'vitest'
import { join } from 'node:path'
import { extractPlainText, sanitizeDoc, storedTime, withoutTimes, writtenTime } from '@shared/content'
import { entriesOf } from '@shared/noteEntries'
import { entryStamps, type EntryMoment } from '@shared/noteStamps'
import { leadingClock, LOG_LINE, logImage, logParagraph, quickNoteLine } from '@shared/sessionLog'
import type { RichDoc, RichNode } from '@shared/types'
import { BackupReader, exportBackup, importBackup } from '../../src/main/store/backup'
import { Library } from '../../src/main/store/library'
import { cleanupTempDirs, tempDir } from './helpers'

afterEach(cleanupTempDirs)

const CHICAGO = 'America/Chicago'
const MINUTE = 60_000
const DAY = 24 * 60 * MINUTE
/** A moment said in UTC; Chicago is six hours behind in winter. */
const utc = (year: number, month: number, day: number, hour: number, minute = 0, second = 0): number => Date.UTC(year, month - 1, day, hour, minute, second)
/** 9:41:07 AM in Chicago on Thursday 17 December 2026. */
const T0 = utc(2026, 12, 17, 15, 41, 7)
const NOW = utc(2026, 12, 17, 18)
const IMG = 'aaaaaaaa-1111-2222-3333-444444444444'

const p = (text: string, writtenAt?: unknown): RichNode => ({
  type: 'paragraph',
  ...(writtenAt === undefined ? {} : { attrs: { writtenAt } }),
  ...(text ? { content: [{ type: 'text', text }] } : {})
})
const doc = (...content: RichNode[]): RichDoc => ({ type: 'doc', content })

describe('a written time in a stored note', () => {
  it('is kept on lines, headings, code blocks, pictures and list entries', () => {
    const stamped = doc(
      p('a line', T0),
      { type: 'heading', attrs: { level: 2, writtenAt: T0 }, content: [{ type: 'text', text: 'Plan' }] },
      { type: 'codeBlock', attrs: { language: null, writtenAt: T0 }, content: [{ type: 'text', text: 'x = 1' }] },
      { type: 'noteImage', attrs: { attachmentId: IMG, width: 100, caption: '', naturalWidth: 640, naturalHeight: 360, writtenAt: T0 } },
      { type: 'taskList', content: [{ type: 'taskItem', attrs: { checked: false }, content: [p('tick me', T0)] }] },
      { type: 'bulletList', content: [{ type: 'listItem', content: [p('an item', T0)] }] }
    )
    expect(sanitizeDoc(stamped)).toEqual(stamped)
    // A time is no part of the words.
    expect(extractPlainText(sanitizeDoc(stamped))).toBe('a line\nPlan\nx = 1\ntick me\nan item')
  })

  it('a block with no time, or with one that cannot be a time, is stored exactly as a note was before times were kept', () => {
    const legacy = doc(
      p('a line'),
      { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Plan' }] },
      { type: 'codeBlock', attrs: { language: null }, content: [{ type: 'text', text: 'x = 1' }] },
      { type: 'noteImage', attrs: { attachmentId: IMG, width: 100, caption: '', naturalWidth: 640, naturalHeight: 360 } },
      p('')
    )
    // What the editor sends for it: every block says it has no time.
    const fromEditor = doc(
      p('a line', null),
      { type: 'heading', attrs: { writtenAt: null, level: 2 }, content: [{ type: 'text', text: 'Plan' }] },
      { type: 'codeBlock', attrs: { writtenAt: null, language: null }, content: [{ type: 'text', text: 'x = 1' }] },
      { type: 'noteImage', attrs: { writtenAt: null, attachmentId: IMG, width: 100, caption: '', naturalWidth: 640, naturalHeight: 360, drawing: null } },
      { type: 'paragraph', attrs: { writtenAt: null } }
    )
    expect(JSON.stringify(sanitizeDoc(fromEditor))).toBe(JSON.stringify(legacy))
    expect(JSON.stringify(sanitizeDoc(legacy))).toBe(JSON.stringify(legacy))
    for (const bad of ['1797522067000', Number.NaN, Number.POSITIVE_INFINITY, -5, 0, utc(1999, 12, 31, 23), utc(2100, 1, 1, 0), { at: T0 }]) {
      expect(sanitizeDoc(doc(p('a line', bad))), String(bad)).toEqual(doc(p('a line')))
    }
  })

  it('reads as a time only within reason: from 2000 to a day ahead of the clock, to the millisecond', () => {
    expect(writtenTime(T0, NOW)).toBe(T0)
    expect(writtenTime(T0 + 0.4, NOW)).toBe(T0)
    expect(writtenTime(utc(2000, 1, 1, 0), NOW)).toBe(utc(2000, 1, 1, 0))
    expect(writtenTime(NOW + DAY, NOW)).toBe(NOW + DAY)
    expect(writtenTime(NOW + DAY + 1, NOW)).toBeNull()
    expect(writtenTime(null, NOW)).toBeNull()
  })

  it('is kept from 2000 until 2100 whatever this computer’s clock says; only one coming in from outside is held to the clock', () => {
    const ahead = Math.round(Date.now() + 30 * DAY)
    expect(storedTime(ahead)).toBe(ahead)
    expect(sanitizeDoc(doc(p('a line', ahead)))).toEqual(doc(p('a line', ahead)))
    expect(writtenTime(ahead)).toBeNull()
    expect(storedTime(utc(2000, 1, 1, 0))).toBe(utc(2000, 1, 1, 0))
    expect(storedTime(utc(2099, 12, 31, 23, 59, 59) + 999.4)).toBe(utc(2100, 1, 1, 0) - 1)
    for (const bad of [utc(1999, 12, 31, 23), utc(2100, 1, 1, 0), Number.NaN, '1797522067000', null]) expect(storedTime(bad), String(bad)).toBeNull()
  })

  it('a time its words were changed later is kept beside its written time, never alone, and Q reads it with the entry', () => {
    const changed = (text: string, writtenAt: unknown, editedAt: unknown): RichNode => ({ type: 'paragraph', attrs: { writtenAt, editedAt }, content: [{ type: 'text', text }] })
    expect(sanitizeDoc(doc(changed('a line', T0, T0 + DAY)))).toEqual(doc(changed('a line', T0, T0 + DAY)))
    expect(sanitizeDoc(doc(changed('a line', null, T0)))).toEqual(doc(p('a line')))
    expect(sanitizeDoc(doc(changed('a line', T0, 'later')))).toEqual(doc(p('a line', T0)))
    expect(JSON.stringify(withoutTimes(doc(changed('a line', T0, T0 + DAY))))).toBe(JSON.stringify(doc(p('a line'))))
    expect(entriesOf(doc(changed('a line', T0, T0 + DAY)))[0]).toMatchObject({ at: T0, editedAt: T0 + DAY })
    expect(entriesOf(doc(p('a line', T0)))[0]).not.toHaveProperty('editedAt')
  })

  it('is left out when two copies of a note are compared for their writing', () => {
    const stamped = doc(p('a line', T0), { type: 'heading', attrs: { level: 1, writtenAt: T0 }, content: [{ type: 'text', text: 'Plan' }] })
    const legacy = doc(p('a line'), { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'Plan' }] })
    expect(JSON.stringify(withoutTimes(stamped))).toBe(JSON.stringify(legacy))
    expect(withoutTimes(legacy)).toEqual(legacy)
  })
})

describe('the session log', () => {
  it('keeps the moment of the hotkey with a quick note and a snapshot', () => {
    const line = quickNoteLine(T0, 'London high taken')
    expect(logParagraph(line, T0)).toEqual({ type: 'paragraph', attrs: { writtenAt: T0 }, content: [{ type: 'text', text: line }] })
    expect(logParagraph(line)).toEqual({ type: 'paragraph', content: [{ type: 'text', text: line }] })
    expect(logParagraph('', T0)).toEqual({ type: 'paragraph' })
    expect(logImage({ attachmentId: IMG, caption: '09:41:07 · ES1! 6,123.25', width: 1600, height: 900 }, T0).attrs).toEqual({
      attachmentId: IMG,
      width: 100,
      caption: '09:41:07 · ES1! 6,123.25',
      naturalWidth: 1600,
      naturalHeight: 900,
      writtenAt: T0
    })
    expect(sanitizeDoc(doc(logParagraph(line, T0)))).toEqual(doc(logParagraph(line, T0)))
  })

  it('reads the clock a line or a caption starts with, and nothing that only looks like one', () => {
    expect(leadingClock('10:32:14 — Swept the overnight low')).toEqual({ hours: 10, minutes: 32, seconds: 14 })
    expect(leadingClock('09:31:40 · ES1! 6,123.25')).toEqual({ hours: 9, minutes: 31, seconds: 40 })
    expect(leadingClock('9:05 — short form')).toEqual({ hours: 9, minutes: 5, seconds: 0 })
    for (const text of ['NQ 5 minute', '25:00 — not a time', '10:61:00', '10:3', '123:45', 'at 10:32']) expect(leadingClock(text), text).toBeNull()
    expect(LOG_LINE.test('10:32:14 — text')).toBe(true)
    expect(LOG_LINE.test('10:32:14 · ES1!')).toBe(false)
  })
})

describe('the labels beside the entries of an open note', () => {
  const labels = (entries: EntryMoment[], createdAt = T0 - 5 * MINUTE, now = NOW): Array<string | null> => entryStamps(entries, createdAt, now, CHICAGO).map((stamp) => stamp?.words ?? null)

  it('one per minute: entries written in the same minute share the label of the first', () => {
    expect(labels([{ at: T0 }, { at: T0 + 40_000 }, { at: T0 + 2 * MINUTE }, { at: T0 + 2 * MINUTE + 5_000 }, { at: T0 + 20 * MINUTE }])).toEqual(['9:41 AM', null, '9:43 AM', null, '10:01 AM'])
    // Seconds apart but on either side of the minute: two minutes on the clock.
    expect(labels([{ at: utc(2026, 12, 17, 15, 41, 58) }, { at: utc(2026, 12, 17, 15, 42, 2) }])).toEqual(['9:41 AM', '9:42 AM'])
    // Out of order (a line added above older ones): each against the label before it.
    expect(labels([{ at: T0 + 10 * MINUTE }, { at: T0 }, { at: T0 + 10 * MINUTE }])).toEqual(['9:51 AM', '9:41 AM', '9:51 AM'])
  })

  it('an entry with no known time gets none and changes nothing; a line that starts with its own clock gets none and counts as a label', () => {
    expect(labels([{ at: T0 }, { at: null }, { at: T0 + 10_000 }])).toEqual(['9:41 AM', null, null])
    expect(labels([{ at: T0, ownClock: true }, { at: T0 + 30_000 }, { at: T0 + MINUTE, ownClock: true }, { at: T0 + 3 * MINUTE }])).toEqual([null, null, null, '9:44 AM'])
    expect(labels([{ at: null, ownClock: true }, { at: T0 }])).toEqual([null, '9:41 AM'])
  })

  it('says the day when it changes: the weekday within a week, the date further off, the year when not this one', () => {
    const created = utc(2026, 12, 7, 15) // Monday 7 December
    const stamps = entryStamps([{ at: utc(2026, 12, 7, 16) }, { at: utc(2026, 12, 9, 20, 15) }, { at: utc(2026, 12, 9, 21) }, { at: utc(2026, 12, 17, 15, 41) }, { at: utc(2025, 12, 8, 15, 41) }], created, NOW, CHICAGO)
    expect(stamps.map((stamp) => stamp?.words)).toEqual(['10:00 AM', 'Wed 2:15 PM', '3:00 PM', 'Thu Dec 17, 9:41 AM', 'Mon Dec 8, 2025, 9:41 AM'])
    expect(stamps.map((stamp) => stamp && [stamp.day, stamp.dated, stamp.time])).toEqual([
      [null, false, '10:00 AM'],
      ['Wed', false, '2:15 PM'],
      [null, false, '3:00 PM'],
      ['Thu Dec 17', true, '9:41 AM'],
      ['Mon Dec 8, 2025', true, '9:41 AM']
    ])
    // The first label against the day the note was made.
    expect(labels([{ at: utc(2026, 12, 8, 15, 41) }], created)).toEqual(['Tue 9:41 AM'])
    // The day is the zone's: 03:30 on the 18th in UTC is still the evening of the 17th in Chicago.
    expect(labels([{ at: utc(2026, 12, 18, 3, 30) }])).toEqual(['9:30 PM'])
  })

  it('gives the whole moment for the tooltip, and the moment for a machine', () => {
    const [stamp] = entryStamps([{ at: T0 }], T0, NOW, CHICAGO)
    expect(stamp).toMatchObject({ full: 'Written Thursday, December 17, 2026 at 9:41:07 AM CST', iso: '2026-12-17T15:41:07.000Z' })
  })
})

describe('the entries of a note, with when each was written, for Q', () => {
  it('lists each line, heading, list item and picture in order, with its own time', () => {
    const note = doc(
      p('Drew the overnight range', T0),
      p(''),
      { type: 'heading', attrs: { level: 2, writtenAt: T0 + MINUTE }, content: [{ type: 'text', text: 'Plan' }] },
      { type: 'bulletList', content: [{ type: 'listItem', content: [p('first item', T0 + 2 * MINUTE)] }, { type: 'listItem', content: [p('second item')] }] },
      { type: 'noteImage', attrs: { attachmentId: IMG, width: 100, caption: 'NQ 5 minute', writtenAt: T0 + 3 * MINUTE } },
      { type: 'paragraph', attrs: { writtenAt: T0 + 4 * MINUTE }, content: [{ type: 'text', text: 'two' }, { type: 'hardBreak' }, { type: 'text', text: 'lines' }] }
    )
    // `end`: where its words end in its block, as a caret hint counts (a later list item after the ones before it, a line break not at all).
    expect(entriesOf(note)).toEqual([
      { index: 0, kind: 'text', at: T0, atSource: 'written', end: 24, text: 'Drew the overnight range' },
      { index: 2, kind: 'text', at: T0 + MINUTE, atSource: 'written', end: 4, text: 'Plan' },
      { index: 3, kind: 'text', at: T0 + 2 * MINUTE, atSource: 'written', end: 10, text: 'first item' },
      { index: 3, kind: 'text', at: null, atSource: null, end: 21, text: 'second item' },
      { index: 4, kind: 'picture', at: T0 + 3 * MINUTE, atSource: 'written', end: 0, attachmentId: IMG, caption: 'NQ 5 minute' },
      { index: 5, kind: 'text', at: T0 + 4 * MINUTE, atSource: 'written', end: 8, text: 'two\nlines' }
    ])
  })

  it('reads an old session log line and snapshot by the clock they start with, on the log’s date, in its zone', () => {
    const log = doc(p('10:32:14 — Swept the overnight low'), { type: 'noteImage', attrs: { attachmentId: IMG, width: 100, caption: '10:35:02 · ES1! 6,123.25' } }, p('09:00:00 — kept time wins', T0), p('no clock on this one'))
    expect(entriesOf(log, { sessionLogDate: '2026-12-17', zone: CHICAGO }).map(({ at, atSource }) => [at, atSource])).toEqual([
      [utc(2026, 12, 17, 16, 32, 14), 'log-stamp'],
      [utc(2026, 12, 17, 16, 35, 2), 'caption'],
      [T0, 'written'],
      [null, null]
    ])
    // Without a zone, the clock is read on this computer's.
    expect(entriesOf(log, { sessionLogDate: '2026-12-17' })[0]!.at).toBe(new Date(2026, 11, 17, 10, 32, 14).getTime())
    // Not a session log: a clock in the words is just words.
    expect(entriesOf(log).map(({ at }) => at)).toEqual([null, null, T0, null])
    expect(entriesOf(log, { sessionLogDate: 'yesterday' }).map(({ at }) => at)).toEqual([null, null, T0, null])
  })
})

describe('a computer whose clock is behind', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('loses no time: a note loaded, saved and backed up while the clock is days behind keeps every one', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(T0 + 5 * MINUTE)
    const dir = tempDir()
    const stamped = doc(p('Drew the overnight range', T0), p('Waited for the open', T0 + MINUTE))
    const first = new Library(dir)
    first.createNote({ id: 'note-00000001', title: null, content: stamped, tags: [], placement: { kind: 'row', index: 0 } })
    first.close()

    // The next start, on a clock two days behind (a flat clock battery, a date changed by hand).
    vi.setSystemTime(T0 - 2 * DAY)
    const behind = new Library(dir)
    const loaded = behind.listLive()[0]!
    expect(loaded.content).toEqual(stamped)
    expect(entriesOf(loaded.content).map(({ at }) => at)).toEqual([T0, T0 + MINUTE])
    const added = doc(...stamped.content!, p('A line on the wrong clock', T0 - 2 * DAY))
    expect(behind.saveNote({ id: loaded.id, expectedRevision: loaded.revision, content: added })).toMatchObject({ ok: true })
    const file = join(tempDir(), 'behind.tnbackup')
    await exportBackup(behind, file, '0.0.0-test')
    behind.close()

    vi.setSystemTime(T0 + 10 * MINUTE)
    const again = new Library(dir)
    expect(again.listLive()[0]!.content).toEqual(added)
    again.close()
    const restored = new Library(tempDir())
    const reader = await BackupReader.open(file)
    await importBackup(restored, reader, 'replace', { appVersion: '0.0.0-test' })
    reader.close()
    expect(restored.listLive()[0]!.content).toEqual(added)
    restored.close()
  })
})

describe('restoring a backup', () => {
  it('carries the times, and a merge takes the same writing with or without them for the same note', async () => {
    const source = new Library(tempDir())
    const stamped = doc(p('Drew the overnight range', T0), p('Waited for the open', T0 + MINUTE))
    source.createNote({ id: 'note-00000001', title: null, content: stamped, tags: [], placement: { kind: 'row', index: 0 } })
    expect(source.listLive()[0]!.content).toEqual(stamped)
    const file = join(tempDir(), 'times.tnbackup')
    await exportBackup(source, file, '0.0.0-test')

    // The same note here, as a version before times were kept saved it: the same writing, not a copy.
    const target = new Library(tempDir())
    target.createNote({ id: 'note-00000001', title: null, content: withoutTimes(stamped), tags: [], placement: { kind: 'row', index: 0 } })
    const reader = await BackupReader.open(file)
    expect(await importBackup(target, reader, 'merge', { appVersion: '0.0.0-test' })).toMatchObject({ skipped: 1, copied: 0 })
    reader.close()
    expect(target.listLive()).toHaveLength(1)

    const empty = new Library(tempDir())
    const again = await BackupReader.open(file)
    await importBackup(empty, again, 'replace', { appVersion: '0.0.0-test' })
    again.close()
    expect(empty.listLive()[0]!.content).toEqual(stamped)
    source.close()
    target.close()
    empty.close()
  })
})
