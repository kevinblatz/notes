/**
 * The q switch's one predicate (shared/qSwitch.ts): which notes q may read before he flips the
 * switch, and that his own setting always wins. Every heading here is made up.
 */
import { describe, expect, it } from 'vitest'
import { noteLabel } from '@shared/content'
import { newerQMark, qDefault, qHeading, qLine, qMarkOf, qNotes, qReads, Q_OFF_LINE, Q_ON_LINE, setQ, tradingDayHeading } from '@shared/qSwitch'
import type { Note } from '@shared/types'

const note = (title: string | null, extra: Record<string, unknown> = {}, plainText = ''): Pick<Note, 'title' | 'plainText' | 'extra' | 'deletedAt'> => ({
  title,
  plainText,
  extra,
  deletedAt: null
})

describe('a trading-day heading turns q on by default', () => {
  const on = [
    '3/9 Trade notes',
    '3/9 trades',
    '1/5 trading',
    '11/20/2026 trade recap',
    '11/20/26 journal',
    '20/11 session notes',
    'Mar 9 session',
    'Mar. 9 trades',
    'March 9th trading',
    'mar9 journal',
    '9 Mar trades',
    '9th of March session',
    '2026-03-09 journal',
    '2026/3/9 trades',
    'Trade notes 2026-03-09',
    'Monday trades',
    'Mon session',
    'Tues trading',
    'Thurs journal',
    'Friday’s trades',
    "Monday's session prep",
    'Sunday evening session',
    'Wed NY AM trades',
    'Session log · Wed 25 Nov',
    'TRADES 3/9',
    'Journal: Fri',
    'Traded the open Monday',
    'Trading journal Dec 1',
    'Sessions recap 3/2',
    // A date with a dash or a dot, and day before month.
    '12-14 Trade notes',
    '12.14 trades',
    'Trades 12-14',
    '12-14-2026 trades',
    '14.12.2026 trading',
    'Dec 14th, 2026 trades',
    // Market, session and news words first, and a few plain ones; an emoji anywhere.
    'London session 12/14 notes',
    'NY AM 12/14 trades',
    'MES trades 12/14',
    'FOMC Dec 18 trading notes',
    'My trades 12/14',
    'Recap: 12/14 trades',
    'Trade recap: Monday 12/14',
    'Mon 12/14 NY AM trades',
    '📈 12/14 Trade notes',
    '12/14📈trades'
  ]
  for (const heading of on) {
    it(`"${heading}" is on`, () => {
      expect(tradingDayHeading(heading)).toBe(true)
      expect(qDefault(note(heading))).toBe(true)
    })
  }
})

describe('every other heading leaves q off by default', () => {
  const off = [
    'Order block lecture notes',
    'Trading psychology book notes',
    '3/9',
    'Mar 9',
    'Monday',
    'Trade notes',
    'Trading plan',
    'Session rules',
    'Journal ideas',
    'Mentorship ep 5 notes',
    "Monday's trading lecture",
    '3/9 trading lecture',
    'Mentorship episode 12 trading',
    'Mar 9 trading webinar',
    'Silver bullet course trades Monday',
    'Order blocks tutorial session 3/4',
    'Trades 13/14',
    'Trades 0/5',
    'Trading 2026-13-40',
    'Market structure trades',
    'Monster trades',
    'Wedge trades',
    'Saturn session',
    'Sunset session',
    'Decision trades',
    'Trader psychology Monday',
    'TradingView setup Monday',
    'Grocery list',
    ''
  ]
  for (const heading of off) {
    it(`"${heading}" is off`, () => {
      expect(tradingDayHeading(heading)).toBe(false)
      expect(qDefault(note(heading))).toBe(false)
    })
  }

  it('a note with no title and no words is off', () => {
    expect(qDefault(note(null))).toBe(false)
  })
})

describe('a number pair that is a size, a part or a time is not a date', () => {
  const off = [
    'Trade management: take 1/2 off at first target',
    'Trading rules: scale out 1/3 at TP1',
    'Trading plan: risk 1/2 R per trade',
    '1/2 size trades rules',
    '9/21 EMA trading strategy',
    '8/21 EMA cross trades',
    'Books: Trading in the Zone ch 2/3',
    'Trading in the Zone, part 2/3',
    'Journal template (fill 1/3 daily)',
    'Session 1/2: market structure',
    'Silver bullet 10-11 AM trading rules',
    'Trades 10-11am'
  ]
  for (const heading of off) {
    it(`"${heading}" is off`, () => {
      expect(tradingDayHeading(heading)).toBe(false)
    })
  }

  it('a decimal is not a day: a dotted pair needs two-digit parts or a year', () => {
    expect(tradingDayHeading('2.5 trades a day max')).toBe(false)
    expect(tradingDayHeading('1.5 trades per session on average')).toBe(false)
    expect(tradingDayHeading('3.5 trading hours')).toBe(false)
    expect(tradingDayHeading('12.5 trades')).toBe(false)
    expect(tradingDayHeading('12.14 trades')).toBe(true)
    expect(tradingDayHeading('03.09 trades')).toBe(true)
    expect(tradingDayHeading('14.12.2026 trades')).toBe(true)
  })

  it('the same numbers as a day are on', () => {
    expect(tradingDayHeading('1/2 trades')).toBe(true)
    expect(tradingDayHeading('Trades 10-11')).toBe(true)
    expect(tradingDayHeading('9/21 trades')).toBe(true)
  })

  it('an untitled note whose first line is a size is off', () => {
    expect(qDefault(note(null, {}, '   \n 9/21 EMA trades'))).toBe(false)
  })
})

describe('a weekday inside an idea, a span or a list of days is not a day', () => {
  const off = [
    'Sun Tzu trading psychology book notes',
    'Sun Tzu and the art of trading',
    'Sat on my hands: trading psychology',
    'Sat out the NY session',
    'Weekly profile: Wednesday reversal session',
    'Thursday reversal: trading notes',
    'TGIF setup: Friday trading',
    'Sunday open trading rules',
    'NWOG: Sunday open gap trading',
    'Trade the Sunday open',
    'Monday range as a trading filter',
    'Trading Monday range',
    'Classic Tuesday low of the week: trading model',
    'Asian session range Mon-Thu',
    'Mon-Fri trading routine',
    'Weekday trading checklist: Mon Wed Fri',
    'Mon, Wed trades',
    'Mondays trading rules',
    'Monday trading rules',
    'Sunday evening session: Asia range rules'
  ]
  for (const heading of off) {
    it(`"${heading}" is off`, () => {
      expect(tradingDayHeading(heading)).toBe(false)
    })
  }
})

describe('study and rule words turn it off, unless they come after a break once the day and its trading word have led', () => {
  const off = [
    'Mar 3 trading in the zone book club',
    'YouTube: ICT trading session 12/14 recap',
    'ICT 2022 Mentorship Ep. 12 – NY session',
    'NY AM session model',
    '12/14 trades lecture recap',
    'Trades 12/14 + lecture recap'
  ]
  for (const heading of off) {
    it(`"${heading}" is off`, () => {
      expect(tradingDayHeading(heading)).toBe(false)
    })
  }

  const on = [
    '12/14 trade notes (after mentorship ep 12)',
    '12/14 trades + lecture recap',
    'Monday trades, watched the course after',
    '12/14 trades: broke my rules',
    'Wednesday 12/14 – trades, a podcast after'
  ]
  for (const heading of on) {
    it(`"${heading}" is on`, () => {
      expect(tradingDayHeading(heading)).toBe(true)
    })
  }
})

describe('the heading is the title, or with no title the first line', () => {
  it('reads the first line with words on it when there is no title', () => {
    expect(qHeading(note(null, {}, '\n\n  3/9 trade notes  \nlong MES off the sweep'))).toBe('3/9 trade notes')
    expect(qDefault(note(null, {}, '\n3/9 trade notes\nlong MES off the sweep'))).toBe(true)
    expect(qDefault(note(null, {}, 'Lecture: the judas swing\nMonday trades come later'))).toBe(false)
  })

  it('a title wins over the first line', () => {
    expect(qHeading(note('Order block lecture notes', {}, '3/9 trades'))).toBe('Order block lecture notes')
    expect(qDefault(note('Order block lecture notes', {}, '3/9 trades'))).toBe(false)
    expect(qDefault(note('3/9 Trade notes', {}, 'Order block lecture'))).toBe(true)
  })

  it('a blank title counts as no title', () => {
    expect(qHeading(note('   ', {}, 'Monday session'))).toBe('Monday session')
  })

  it('only the start of a very long line is read', () => {
    const long = 'x'.repeat(5000) + ' 3/9 trades'
    expect(qHeading(note(null, {}, long))).toHaveLength(200)
    expect(qDefault(note(null, {}, long))).toBe(false)
  })

  it('with no words, the first picture caption: the note is named as on the board', () => {
    const shots = { ...note(null), captions: '\n12/14 trades: NY AM long off the London low\nthe exit' }
    expect(qHeading(shots)).toBe('12/14 trades: NY AM long off the London low')
    expect(qReads(shots)).toBe(true)
    expect(qReads({ ...shots, captions: 'Order block lecture: the breaker' })).toBe(false)
    // Words come before a caption, and a title before both.
    expect(qHeading({ ...shots, plainText: 'Order block lecture' })).toBe('Order block lecture')
    expect(qReads({ ...shots, plainText: 'Order block lecture' })).toBe(false)
    expect(qReads({ ...shots, title: 'Order block lecture notes' })).toBe(false)
  })

  it('the heading is what the board shows as the note’s name', () => {
    const content: Note['content'] = { type: 'doc', content: [] }
    for (const named of [
      { title: '12/14 Trade notes', plainText: 'long MES', captions: 'the entry' },
      { title: null, plainText: '\n12/14 trades\nlong MES', captions: 'the entry' },
      { title: null, plainText: '', captions: '12/14 trades: the entry\nthe exit' }
    ]) {
      expect(qHeading(named)).toBe(noteLabel({ ...named, content }))
    }
  })
})

describe('session logs', () => {
  it('a session log is on by default, whatever its title says', () => {
    expect(qDefault(note('Session log · Wed 25 Nov', { sessionLog: '2026-11-25' }))).toBe(true)
    expect(qDefault(note('Bitácora · mié 25 nov', { sessionLog: '2026-11-25' }))).toBe(true)
    expect(qDefault(note(null, { sessionLog: '2026-11-25' }))).toBe(true)
  })

  it('an empty or damaged session-log mark does not count', () => {
    expect(qDefault(note('Grocery list', { sessionLog: '' }))).toBe(false)
    expect(qDefault(note('Grocery list', { sessionLog: 20261125 }))).toBe(false)
  })

  it('he can switch a session log off', () => {
    const log = note('Session log · Wed 25 Nov', { sessionLog: '2026-11-25' })
    expect(qReads({ ...log, extra: setQ(log, false, 1000) })).toBe(false)
  })
})

describe('his own setting wins', () => {
  it('on for a lecture note, off for a trade note', () => {
    const lecture = note('Order block lecture notes')
    const trade = note('3/9 Trade notes')
    expect(qReads(lecture)).toBe(false)
    expect(qReads(trade)).toBe(true)
    expect(qReads({ ...lecture, extra: setQ(lecture, true, 5) })).toBe(true)
    expect(qReads({ ...trade, extra: setQ(trade, false, 5) })).toBe(false)
  })

  it('stays when the title changes later', () => {
    const lecture = { ...note('Order block lecture notes'), extra: setQ(note('Order block lecture notes'), true, 5) }
    expect(qReads({ ...lecture, title: 'Still a lecture' })).toBe(true)
    const trade = { ...note('3/9 Trade notes'), extra: setQ(note('3/9 Trade notes'), false, 5) }
    expect(qReads({ ...trade, title: '3/10 Trade notes' })).toBe(false)
  })

  it('without his setting, the default follows the heading', () => {
    expect(qReads(note('Monday session'))).toBe(true)
    expect(qReads(note('Monday lecture'))).toBe(false)
  })

  it('a damaged setting is no setting: the default applies', () => {
    for (const q of [null, 'on', 1, true, [], { on: 'yes' }, { at: 5 }, { on: 1, at: 5 }]) {
      expect(qMarkOf(note('3/9 trades', { q }))).toBeNull()
      expect(qReads(note('3/9 trades', { q }))).toBe(true)
      expect(qReads(note('Order block lecture', { q }))).toBe(false)
    }
  })

  it('reads the setting and its time; a missing time reads as 0', () => {
    expect(qMarkOf(note('x', { q: { on: false, at: 1772000000000 } }))).toEqual({ on: false, at: 1772000000000 })
    expect(qMarkOf(note('x', { q: { on: true } }))).toEqual({ on: true, at: 0 })
    expect(qMarkOf(note('x', { q: { on: true, at: Number.NaN } }))).toEqual({ on: true, at: 0 })
    expect(qMarkOf(note('x'))).toBeNull()
  })

  it('a note whose extra is damaged reads as unset', () => {
    const damaged = { title: '3/9 trades', plainText: '', extra: null as unknown as Record<string, unknown> }
    expect(qMarkOf(damaged)).toBeNull()
    expect(qReads(damaged)).toBe(true)
  })
})

describe('newerQMark: of two settings for one note, his later one', () => {
  it('the later time wins, either way round', () => {
    expect(newerQMark({ on: true, at: 5 }, { on: false, at: 9 })).toEqual({ on: false, at: 9 })
    expect(newerQMark({ on: false, at: 9 }, { on: true, at: 5 })).toEqual({ on: false, at: 9 })
    expect(newerQMark({ on: true, at: 9 }, { on: false, at: 5 })).toEqual({ on: true, at: 9 })
  })

  it('at the same time, off', () => {
    expect(newerQMark({ on: true, at: 5 }, { on: false, at: 5 })).toEqual({ on: false, at: 5 })
    expect(newerQMark({ on: false, at: 5 }, { on: true, at: 5 })).toEqual({ on: false, at: 5 })
  })

  it('one setting is his setting; none is none', () => {
    expect(newerQMark(null, { on: true, at: 1 })).toEqual({ on: true, at: 1 })
    expect(newerQMark({ on: false, at: 1 }, null)).toEqual({ on: false, at: 1 })
    expect(newerQMark(null, null)).toBeNull()
  })
})

describe('setQ', () => {
  it('returns the new extra with only q changed, and leaves the note as it was', () => {
    const log = note('Session log · Wed 25 Nov', { sessionLog: '2026-11-25', other: { kept: true } })
    const before = JSON.stringify(log)
    const extra = setQ(log, false, 1772000000123)
    expect(extra).toEqual({ sessionLog: '2026-11-25', other: { kept: true }, q: { on: false, at: 1772000000123 } })
    expect(JSON.stringify(log)).toBe(before)
  })

  it('replaces an earlier setting', () => {
    const first = setQ(note('x'), true, 10)
    expect(setQ({ extra: first }, false, 20)).toEqual({ q: { on: false, at: 20 } })
  })

  it('keeps the time a whole, non-negative number', () => {
    expect(setQ(note('x'), true, 12.7)).toEqual({ q: { on: true, at: 12 } })
    expect(setQ(note('x'), true, -5)).toEqual({ q: { on: true, at: 0 } })
    expect(setQ(note('x'), true, Number.POSITIVE_INFINITY)).toEqual({ q: { on: true, at: 0 } })
  })

  it('starts from nothing when the extra is damaged', () => {
    expect(setQ({ extra: [] as unknown as Record<string, unknown> }, true, 1)).toEqual({ q: { on: true, at: 1 } })
  })
})

describe('qNotes', () => {
  it('gives only the live notes q may read, in the order given', () => {
    const trade = { ...note('3/9 Trade notes'), id: 'a' }
    const lecture = { ...note('Order block lecture notes'), id: 'b' }
    const log = { ...note('Session log', { sessionLog: '2026-03-09' }), id: 'c' }
    const offLog = { ...note('Session log', { sessionLog: '2026-03-10', q: { on: false, at: 1 } }), id: 'd' }
    const onLecture = { ...note('Order block lecture notes', { q: { on: true, at: 1 } }), id: 'e' }
    const trashed = { ...note('3/8 Trade notes'), id: 'f', deletedAt: 99 }
    expect(qNotes([trade, lecture, log, offLog, onLecture, trashed]).map((n) => n.id)).toEqual(['a', 'c', 'e'])
  })
})

describe('the plain line', () => {
  it('says what q does with the note', () => {
    expect(qLine(true)).toBe('q keeps this note in its logs')
    expect(qLine(false)).toBe('q leaves this note alone')
    expect([Q_ON_LINE, Q_OFF_LINE]).toEqual([qLine(true), qLine(false)])
  })
})
