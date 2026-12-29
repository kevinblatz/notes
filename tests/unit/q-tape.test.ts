import { describe, expect, it } from 'vitest'
import type { ReplaySegment } from '@shared/qReplay'
import { newEntryData } from '@shared/trades/reader/apply'
import { defaultJournalConfig } from '@shared/trades/defaults'
import type { Entry } from '@shared/trades/types'
import {
  activeHours,
  validPrefs,
  replayZone,
  scheduleLabel,
  schedulePresets,
  rateLabel
} from '../../src/renderer/src/q/tape/preferences'
import {
  clock,
  coverageText,
  duration,
  withinSchedule,
  playable,
  clipFor,
  findPiece,
  markReceipt,
  minute,
  momentPlans,
  reviewForCleanup,
  searchClip,
  sessions,
  sessionMarkers,
  tradePlans,
  type Mark,
  type Plan
} from '../../src/renderer/src/q/tape/timeline'

const zone = 'America/Chicago'
const date = Date.parse
const entered = date('2026-11-18T15:30:13.720Z')
const exited = entered + 3 * minute + 130
const opened = entered - 6 * minute
function trade(id = 'trade'): Entry {
  const data = newEntryData(exited + 2 * minute, defaultJournalConfig(zone, entered))
  data.draft = false
  data.direction = 'long'
  data.instrument = 'MES'
  data.imported = { source: 'tradesyncer', contract: 'MESZ6', at: exited + 2 * minute, trades: [], tIn: entered, tOut: exited }
  return { id, data, revision: 1, createdAt: entered, updatedAt: exited, deletedAt: null }
}
function segment(start: number, end = start + 30000): ReplaySegment {
  return { start, end, id: String(start), bytes: 120, mime: 'video/webm', recovered: false }
}
const plan = (start: number, end: number): Plan => ({ start, end, id: 'id', basis: 'session', marks: [] })
const files = Array.from({ length: 40 }, (_, i) => segment(opened + i * 30000))
const thought: Mark = { id: 'a', kind: 'idea', at: entered - minute * 4, text: 'Sweep then wait for a retest', entryId: 'trade' }

describe('automatic recording schedule', () => {
  it('defaults to Chicago and follows US daylight time for both market sessions and replay display', () => {
    const prefs = validPrefs({})
    expect(replayZone(prefs)).toBe('America/Chicago')
    expect(activeHours(date('2026-03-06T13:29:59Z'), prefs)).toBe(false)
    expect(activeHours(date('2026-03-06T13:30:00Z'), prefs)).toBe(true)
    expect(activeHours(date('2026-03-09T12:30:00Z'), prefs)).toBe(true)
    expect(activeHours(date('2026-03-09T20:15:00Z'), prefs)).toBe(false)
    expect(clock(date('2026-10-30T12:30Z'), replayZone(prefs))).toBe('07:30:00')
    expect(clock(date('2026-11-02T13:30Z'), replayZone(prefs))).toBe('07:30:00')
  })
  it('uses the chosen schedule for the visible start and stop label, including overnight changes', () => {
    const defaults = validPrefs({})
    expect(scheduleLabel(defaults)).toBe('Weekdays 07:30–15:15 · Chicago')
    expect(defaults.keepDays).toBe(0)
    expect(defaults.quota).toBe(50)
    const overnight = validPrefs({ from: '20:15', to: '03:00', days: 'all', zone: 'local' })
    expect(scheduleLabel(overnight)).toBe('Daily 20:15–03:00 next day · local time')
    expect(scheduleLabel(validPrefs({ zone: 'America/New_York' }))).toContain('New York')
  })
  it('sets cash hours in Chicago across DST without altering quota, retention or replay margins', () => {
    const saved = validPrefs({
      days: 'all',
      zone: 'local',
      from: '03:00',
      to: '17:00',
      quota: 92,
      keepDays: 7,
      before: 2,
      after: 3
    })
    const cash = validPrefs({ ...saved, ...schedulePresets[0].value })
    expect(scheduleLabel(cash)).toBe('Weekdays 08:30–15:00 · Chicago')
    expect(cash).toMatchObject({ quota: 92, keepDays: 7, before: 2, after: 3 })
    expect(activeHours(date('2026-03-06T14:29:59Z'), cash)).toBe(false)
    expect(activeHours(date('2026-03-06T14:30:00Z'), cash)).toBe(true)
    expect(activeHours(date('2026-03-09T13:30:00Z'), cash)).toBe(true)
    expect(activeHours(date('2026-03-09T20:00:00Z'), cash)).toBe(false)
    expect(activeHours(date('2026-03-08T16:00:00Z'), cash)).toBe(false)
    expect(rateLabel(cash)).toContain('5.85 GB')
    const padded = validPrefs({ ...saved, ...schedulePresets[1].value })
    expect(scheduleLabel(padded)).toBe('Weekdays 08:25–15:05 · Chicago')
    expect(rateLabel(padded)).toContain('6.00 GB')
    expect(activeHours(date('2026-11-02T14:25:00Z'), padded)).toBe(true)
    expect(activeHours(date('2026-11-02T21:04:59Z'), padded)).toBe(true)
    expect(activeHours(date('2026-11-02T21:05:00Z'), padded)).toBe(false)
    expect(validPrefs({}).from).toBe('07:30')
  })
  it('resolves New York sessions on either side of the spring DST transition', () => {
    const prefs = validPrefs({ zone: 'America/New_York', from: '09:30', to: '16:00' })
    expect(activeHours(date('2026-03-06T14:29:59.999Z'), prefs)).toBe(false)
    expect(activeHours(date('2026-03-06T14:30:00Z'), prefs)).toBe(true)
    expect(activeHours(date('2026-03-09T13:30:00Z'), prefs)).toBe(true)
    expect(activeHours(date('2026-03-09T20:00:00Z'), prefs)).toBe(false)
    expect(activeHours(date('2026-03-08T15:00:00Z'), prefs)).toBe(false)
  })
  it('counts both repeated hours on fall-back Sunday without fabricating UTC timestamps', () => {
    const prefs = validPrefs({ zone: 'America/New_York', days: 'all', from: '01:10', to: '01:40' })
    expect(activeHours(date('2026-11-01T05:20Z'), prefs)).toBe(true)
    expect(activeHours(date('2026-11-01T06:20Z'), prefs)).toBe(true)
    expect(activeHours(date('2026-11-01T06:45Z'), prefs)).toBe(false)
  })
  it('assigns overnight windows to their start weekday and rejects invalid schedules', () => {
    const overnight = (t: string) => withinSchedule(date(t), '21:00', '02:00', zone, true)
    expect(overnight('2026-11-21T06:59Z')).toBe(true) // early Saturday belongs to Friday
    expect(overnight('2026-11-23T06:59Z')).toBe(false)
    expect(overnight('2026-11-24T08:00Z')).toBe(false)
    expect(withinSchedule(entered, '02:00', '02:00', zone, false)).toBe(false)
    expect(withinSchedule(entered, '02:00', '25:00', zone, false)).toBe(false)
    expect(withinSchedule(entered, '01:00', '22:00', 'unknown', false)).toBe(false)
  })
  it('never persists prior authorization or accepts unsafe cleanup settings', () => {
    expect(validPrefs({ keepDays: 1, source: 'window', quota: 0, scheduled: true, codec: 'aac', before: -1 })).toEqual(
      validPrefs({})
    )
    expect(validPrefs(null)).toMatchObject({ before: 5, after: 5, keepDays: 0 })
    expect(duration(3601000)).toBe('1:00:01')
    expect(clock(entered, zone)).toBe('09:30:13')
  })
})

describe('timed coverage without synthetic footage', () => {
  it('clips at precise imported fills with five minutes on each side, including the final partial file', () => {
    const expected = tradePlans([trade()], [], zone)[0]!
    expect(expected).toMatchObject({
      basis: 'import',
      start: entered - 5 * minute,
      end: exited + 5 * minute,
      entryAt: entered,
      exitAt: exited
    })
    const clip = clipFor(expected, playable([...files].reverse()))
    expect(clip.gaps).toEqual([])
    expect(clip.pieces[0]!.start).toEqual(expected.start)
    expect(clip.pieces.at(-1)!.end).toEqual(expected.end)
    expect(clip.pieces.at(-1)!.segment.end).toBeGreaterThan(expected.end)
    expect(findPiece(clip.pieces, entered)).toBe(10)
    expect(findPiece(clip.pieces, clip.end)).toBe(-1)
  })
  it('separates an imported fill from an earlier spoken decision and surfaces both in session search', () => {
    const decision = { ...thought, kind: 'entry' as const, at: entered - 600 }
    const markers = sessionMarkers(tradePlans([trade()], [decision], zone), [decision])
    expect(markers.map((m) => m.at)).toEqual([decision.at, entered, exited])
    const recording = sessions(files, markers)[0]!
    expect(searchClip(recording, 'MESZ6 entry 09:30:13', zone)).toBe(true)
    expect(recording.marks[0]!.text).toBe(decision.text)
    expect(recording.marks[1]!.text).toMatch(/imported fill/)
  })
  it('gives a receipt line to bookmarks only: an imported fill keeps the broker’s own time, never a bookmark’s doubt', () => {
    const live: Mark = { ...thought, writtenAt: thought.at }
    const review: Mark = { ...thought, id: 'review', kind: 'note', at: entered - minute, writtenAt: exited + 3 * 86_400_000, text: 'should have waited' }
    // From 0.8.1, with no written time: an idea was saved as he said it, a note may be a replay bookmark.
    const old: Mark = { ...thought, id: 'old', at: entered - 2 * minute }
    const oldNote: Mark = { ...thought, id: 'old-note', kind: 'note', at: entered - 3 * minute, text: 'wait for the retest' }
    const marks = [live, review, old, oldNote]
    const clip = sessions(files, sessionMarkers(tradePlans([trade()], marks, zone), marks))[0]!
    expect(clip.marks.map((m) => [m.kind, m.fill === true, markReceipt(m)])).toEqual([
      ['idea', false, 'Written live'],
      ['note', false, 'Written time unknown'],
      ['idea', false, 'Written live'],
      ['note', false, 'Hindsight · written Nov 21, 9:33 AM CST'],
      ['entry', true, undefined],
      ['exit', true, undefined]
    ])
  })
  it('keeps far-off review notes in their own clips so they cannot expand a trade over days', () => {
    const late = { ...thought, at: entered + 7 * 86400000 }
    const early = { ...thought, at: entered - 7 * 86400000, id: 'earlier' }
    const expected = tradePlans([trade()], [early, late], zone)[0]!
    expect(expected).toMatchObject({ start: entered - 5 * minute, end: exited + 5 * minute, marks: [] })
    const all = momentPlans([early, late])
    expect(all.map((p) => p.start)).toEqual([late.at - 5 * minute, early.at - 5 * minute])
    expect(reviewForCleanup(sessions([segment(late.at)], [])[0]!, all).saved).toHaveLength(1)
  })
  it('shows missing intervals and seeks to the next file at exact boundaries', () => {
    const clip = clipFor(
      plan(0, 600),
      playable([segment(200, 300), segment(400, 500), segment(100, 200), segment(399, 399), { ...segment(500, 600), bytes: 0 }])
    )
    expect(clip.gaps).toEqual([
      { start: 0, end: 100 },
      { start: 300, end: 400 },
      { start: 500, end: 600 }
    ])
    expect(findPiece(clip.pieces, 200)).toBe(1)
    expect(findPiece(clip.pieces, 300)).toBe(-1)
    expect(findPiece(clip.pieces, 400)).toBe(2)
    expect(clipFor(plan(10, 20), []).gaps).toEqual([{ start: 10, end: 20 }])
  })
  it('deduplicates overlap even when one interrupted segment spans shorter ones', () => {
    const parts = playable([segment(0, 150), segment(20, 40), segment(50, 60), segment(120, 200)])
    const clip = clipFor(plan(70, 180), parts)
    expect(clip.pieces.map((p) => [p.start, p.end])).toEqual([
      [70, 150],
      [150, 180]
    ])
    expect(clip.gaps).toEqual([])
  })
  it('separates distinct sessions and preserves a small gap in a contiguous session', () => {
    const groups = sessions([segment(1, 500), segment(505, 600), segment(80000, 89000)], [{ ...thought, at: 505 }])
    expect(groups.map((g) => g.start)).toEqual([80000, 1])
    expect(groups[1]!.gaps).toEqual([{ start: 500, end: 505 }])
    expect(groups[1]!.marks).toHaveLength(1)
  })
  it('matches manual journal clock time without treating note times as fills', () => {
    const t = trade()
    delete t.data.imported
    t.data.entryMin = 9 * 60 + 30
    t.data.exitMin = 9 * 60 + 34
    const journal = tradePlans([t], [], zone)[0]!
    expect(journal).toMatchObject({ basis: 'journal', entryAt: date('2026-11-18T15:30Z'), exitAt: date('2026-11-18T15:34Z') })
    t.data.entryMin = null
    t.data.exitMin = null
    const note = tradePlans([t], [thought], zone)[0]!
    expect(note.basis).toBe('bookmark')
    expect(note.entryAt).toBeUndefined()
    expect(note.exitAt).toBeUndefined()
  })
  it('excludes drafts, deleted and missed trades, links only associated marks and searches across the result', () => {
    const draft = trade('draft'),
      miss = trade('miss'),
      removed = trade('removed')
    draft.data.draft = true
    miss.data.missed = true
    removed.deletedAt = entered
    const other = { ...thought, id: 'b', entryId: 'miss' }
    const plans = tradePlans([draft, miss, removed, trade()], [other, thought], zone)
    expect(plans).toHaveLength(1)
    expect(plans[0]!.marks).toEqual([thought])
    expect(plans[0]!.start).toBe(entered - 5 * minute)
    const clip = clipFor(plans[0]!, files)
    expect(searchClip(clip, 'Retest MESZ6 long 2026-11-18', zone)).toBe(true)
    expect(searchClip(clip, 'Retest MNQ', zone)).toBe(false)
    expect(momentPlans([other])[0]!.entryAt).toBeUndefined()
  })
})

describe('retention protections', () => {
  it('protects every partial file, overlapping bookmark and recovered file', () => {
    const list = [...files]
    list[0] = { ...files[0]!, recovered: true }
    const endNote = { ...thought, at: opened + 19 * minute }
    const recording = sessions(list, [endNote])[0]!
    const review = reviewForCleanup(recording, [...tradePlans([trade()], [], zone), ...momentPlans([endNote], 1, 1)])
    expect(review.completed).toBe(1)
    expect(review.open).toBe(false)
    expect(review.saved).toContain(list[0])
    expect(review.saved).toContain(list[28])
    expect(review.saved).toContain(list[39])
    expect(review.remove).toEqual([list[1], ...list.slice(29, 36)])
  })
  it('blocks automatic trimming of open positions across sessions', () => {
    const open = trade()
    open.data.imported!.tOut = null
    const previous = tradePlans([open], [], zone)
    const next = segment(exited + 24 * 60 * minute)
    expect(reviewForCleanup(sessions([next], [])[0]!, previous)).toEqual({ completed: 0, open: true, saved: [next], remove: [] })
    expect(reviewForCleanup(sessions(files, [])[0]!, []).completed).toBe(0)
  })
})

describe('trade page replay coverage', () => {
  it('counts exact overlap once and reports full or partial execution coverage', () => {
    const p = tradePlans([trade()], [], zone)[0]!
    const complete = clipFor(p, files)
    expect(coverageText(complete)).toBe('13:00 of video · entry and exit covered')
    const interrupted = clipFor(p, playable([segment(entered - 5000, entered + 5000), segment(entered, entered + 10000)]))
    expect(coverageText(interrupted)).toBe('0:15 of video · exit missing · gaps')
    const after = clipFor(p, [segment(exited)])
    expect(coverageText(after)).toContain('entry missing')
  })
  it('does not claim that pre-roll contains the fills, or count the next segment on its end boundary', () => {
    const p = tradePlans([trade()], [], zone)[0]!
    const before = clipFor(p, [segment(entered - 30000, entered)])
    expect(coverageText(before)).toContain('entry and exit missing')
    expect(coverageText(clipFor(p, [segment(p.end)]))).toBe('No saved recording overlaps this time.')
  })
  it('shows open positions, journal estimates and note-only video without inventing fills', () => {
    const t = trade()
    t.data.imported!.tOut = null
    expect(coverageText(clipFor(tradePlans([t], [], zone)[0]!, files))).toContain('no exit time')
    delete t.data.imported
    t.data.entryMin = 9 * 60 + 30
    expect(coverageText(clipFor(tradePlans([t], [], zone)[0]!, files))).toContain('journal time')
    t.data.entryMin = null
    const near = coverageText(clipFor(tradePlans([t], [], zone)[0]!, files))
    expect(near).toContain('near note time')
    expect(near).not.toMatch(/entry|exit/)
  })
  it('calls out interrupted recordings even for subsecond fragments', () => {
    const clip = clipFor(plan(0, 1000), [{ ...segment(100, 400), recovered: true }])
    expect(coverageText(clip)).toBe('300 ms of video · gaps · interrupted recording')
  })
})
