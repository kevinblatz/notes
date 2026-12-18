/**
 * "What happened between X and Y" (shared/timeWindow.ts): each phrasing with the window it reads,
 * on Chicago time unless New York time is asked, the label that names its clock, and the ones it
 * refuses with a plain reason. "Now" is Thursday 17 December 2026, 2:48 PM in Chicago.
 */
import { describe, expect, it } from 'vitest'
import { parseTimeWindow, type TimeWindow } from '@shared/timeWindow'

const NOW = Date.parse('2026-12-17T20:48:00Z')
/** A Chicago wall-clock time in December (CST, UTC-6), as ms. */
const ct = (day: string, clock: string): number => Date.parse(`${day}T${clock}:00-06:00`)

type Want = [from: number, to: number, label: string]
const TABLE: Array<[string, Want]> = [
  // His own words.
  ['give me what happened between the time of 9:30 and 10:15', [ct('2026-12-17', '09:30'), ct('2026-12-17', '10:15'), 'Thu Dec 17 · 9:30–10:15 AM CT']],
  ['Hey Q, give me everything that happened between the time of 9:30 and 10:15', [ct('2026-12-17', '09:30'), ct('2026-12-17', '10:15'), 'Thu Dec 17 · 9:30–10:15 AM CT']],
  ['what happened between 9:30 and 10:15 today', [ct('2026-12-17', '09:30'), ct('2026-12-17', '10:15'), 'Thu Dec 17 · 9:30–10:15 AM CT']],
  ['what did I write from 9:30 to 10:15', [ct('2026-12-17', '09:30'), ct('2026-12-17', '10:15'), 'Thu Dec 17 · 9:30–10:15 AM CT']],
  ['show me 9:30-10:15', [ct('2026-12-17', '09:30'), ct('2026-12-17', '10:15'), 'Thu Dec 17 · 9:30–10:15 AM CT']],
  ['my notes 9:30 until 10:15', [ct('2026-12-17', '09:30'), ct('2026-12-17', '10:15'), 'Thu Dec 17 · 9:30–10:15 AM CT']],
  ['what happened between 930 and 1015', [ct('2026-12-17', '09:30'), ct('2026-12-17', '10:15'), 'Thu Dec 17 · 9:30–10:15 AM CT']],
  ['what happened between 9.30 and 10.15', [ct('2026-12-17', '09:30'), ct('2026-12-17', '10:15'), 'Thu Dec 17 · 9:30–10:15 AM CT']],
  ['what happened between nine thirty and ten fifteen', [ct('2026-12-17', '09:30'), ct('2026-12-17', '10:15'), 'Thu Dec 17 · 9:30–10:15 AM CT']],
  ['what happened between 9 and 10', [ct('2026-12-17', '09:00'), ct('2026-12-17', '10:00'), 'Thu Dec 17 · 9:00–10:00 AM CT']],
  ['between 9:30 a.m. and 10:15 a.m. central', [ct('2026-12-17', '09:30'), ct('2026-12-17', '10:15'), 'Thu Dec 17 · 9:30–10:15 AM CT']],
  ['between 8:30 and 9 am Chicago time', [ct('2026-12-17', '08:30'), ct('2026-12-17', '09:00'), 'Thu Dec 17 · 8:30–9:00 AM CT']],
  // One "am" or "pm" for both ends, and a 24-hour clock.
  ['what happened from 1 to 2:30 pm', [ct('2026-12-17', '13:00'), ct('2026-12-17', '14:30'), 'Thu Dec 17 · 1:00–2:30 PM CT']],
  ['what happened from 11 to 1 pm', [ct('2026-12-17', '11:00'), ct('2026-12-17', '13:00'), 'Thu Dec 17 · 11:00 AM–1:00 PM CT']],
  ['what happened between 2:30p and 3p', [ct('2026-12-17', '14:30'), ct('2026-12-17', '15:00'), 'Thu Dec 17 · 2:30–3:00 PM CT']],
  ['what did I write from 12:05 to 13:40', [ct('2026-12-17', '12:05'), ct('2026-12-17', '13:40'), 'Thu Dec 17 · 12:05–1:40 PM CT']],
  // One minute, five minutes either side.
  ['what did I write at 9:42', [ct('2026-12-17', '09:37'), ct('2026-12-17', '09:48'), 'Thu Dec 17 · 9:37–9:48 AM CT']],
  ['what happened around 942', [ct('2026-12-17', '09:37'), ct('2026-12-17', '09:48'), 'Thu Dec 17 · 9:37–9:48 AM CT']],
  ['what happened around 2:30pm', [ct('2026-12-17', '14:25'), ct('2026-12-17', '14:36'), 'Thu Dec 17 · 2:25–2:36 PM CT']],
  // Days.
  ['what happened yesterday from 930 to 1015', [ct('2026-12-16', '09:30'), ct('2026-12-16', '10:15'), 'Wed Dec 16 · 9:30–10:15 AM CT']],
  ['what happened on Tuesday between 9:30 and 10:15', [ct('2026-12-15', '09:30'), ct('2026-12-15', '10:15'), 'Tue Dec 15 · 9:30–10:15 AM CT']],
  ['what happened Thursday between 9:30 and 10:15', [ct('2026-12-17', '09:30'), ct('2026-12-17', '10:15'), 'Thu Dec 17 · 9:30–10:15 AM CT']],
  ['what happened last Thursday from 9 to 10', [ct('2026-12-10', '09:00'), ct('2026-12-10', '10:00'), 'Thu Dec 10 · 9:00–10:00 AM CT']],
  ['what happened this Monday from 9:30 to 10', [ct('2026-12-14', '09:30'), ct('2026-12-14', '10:00'), 'Mon Dec 14 · 9:30–10:00 AM CT']],
  ['my notes from 12/16 9:30 to 10:15', [ct('2026-12-16', '09:30'), ct('2026-12-16', '10:15'), 'Wed Dec 16 · 9:30–10:15 AM CT']],
  ['what happened Dec 3 between 9:30 and 10:15', [ct('2026-12-03', '09:30'), ct('2026-12-03', '10:15'), 'Thu Dec 3 · 9:30–10:15 AM CT']],
  ['what happened on 2026-11-30 from 14:05 to 15:00', [ct('2026-11-30', '14:05'), ct('2026-11-30', '15:00'), 'Mon Nov 30 · 2:05–3:00 PM CT']],
  ['what happened 12/20 between 9 and 10', [ct('2025-12-20', '09:00'), ct('2025-12-20', '10:00'), 'Sat Dec 20 · 9:00–10:00 AM CT']],
  ['what happened this morning', [ct('2026-12-17', '00:00'), ct('2026-12-17', '12:00'), 'Thu Dec 17 · this morning, 12:00 AM–12:00 PM CT']],
  ['what happened this afternoon', [ct('2026-12-17', '12:00'), ct('2026-12-17', '17:00'), 'Thu Dec 17 · this afternoon, 12:00–5:00 PM CT']],
  ['what did I write this morning between 9:30 and 10:15', [ct('2026-12-17', '09:30'), ct('2026-12-17', '10:15'), 'Thu Dec 17 · 9:30–10:15 AM CT']],
  ['what happened yesterday', [ct('2026-12-16', '00:00'), ct('2026-12-17', '00:00'), 'Wed Dec 16 · all day, CT']],
  // Overnight, only when it clearly is.
  ['what happened from 6 pm to 2 am', [ct('2026-12-16', '18:00'), ct('2026-12-17', '02:00'), 'Wed Dec 16 6:00 PM – Thu Dec 17 2:00 AM CT']],
  ['what happened yesterday from 10 pm to 1 am', [ct('2026-12-16', '22:00'), ct('2026-12-17', '01:00'), 'Wed Dec 16 10:00 PM – Thu Dec 17 1:00 AM CT']],
  // New York time, converted, both clocks shown.
  ['what happened between 9:30 and 10:15 ET', [ct('2026-12-17', '08:30'), ct('2026-12-17', '09:15'), 'Thu Dec 17 · 9:30–10:15 AM ET (8:30–9:15 AM CT)']],
  ['what happened between 9:30 and 10:15 New York time', [ct('2026-12-17', '08:30'), ct('2026-12-17', '09:15'), 'Thu Dec 17 · 9:30–10:15 AM ET (8:30–9:15 AM CT)']],
  ['what happened from 9:30 to 10 EST yesterday', [ct('2026-12-16', '08:30'), ct('2026-12-16', '09:00'), 'Wed Dec 16 · 9:30–10:00 AM ET (8:30–9:00 AM CT)']],
  ['what happened between 9:30 and 10:15 NY', [ct('2026-12-17', '08:30'), ct('2026-12-17', '09:15'), 'Thu Dec 17 · 9:30–10:15 AM ET (8:30–9:15 AM CT)']],
  // "The NY open" is a session, not a clock.
  ['what happened at the NY open between 9:30 and 10:15', [ct('2026-12-17', '09:30'), ct('2026-12-17', '10:15'), 'Thu Dec 17 · 9:30–10:15 AM CT']],
  // "pt" after a number is points, not Pacific time.
  ['what happened between 9:30 and 10:15 when ES dropped 20 pt', [ct('2026-12-17', '09:30'), ct('2026-12-17', '10:15'), 'Thu Dec 17 · 9:30–10:15 AM CT']],
  // No am or pm: a trader's day, 1 to 5 the afternoon and 6 to 11 the morning; today, the latest that has begun.
  ['what did I write from 2 to 3', [ct('2026-12-17', '14:00'), ct('2026-12-17', '15:00'), 'Thu Dec 17 · 2:00–3:00 PM CT']],
  ['what happened between 1 and 2 today', [ct('2026-12-17', '13:00'), ct('2026-12-17', '14:00'), 'Thu Dec 17 · 1:00–2:00 PM CT']],
  ['what did I write from 11 to 1', [ct('2026-12-17', '11:00'), ct('2026-12-17', '13:00'), 'Thu Dec 17 · 11:00 AM–1:00 PM CT']],
  ['what happened yesterday from 2 to 3', [ct('2026-12-16', '14:00'), ct('2026-12-16', '15:00'), 'Wed Dec 16 · 2:00–3:00 PM CT']],
  ['what happened yesterday from 5:30 to 7', [ct('2026-12-16', '17:30'), ct('2026-12-16', '19:00'), 'Wed Dec 16 · 5:30–7:00 PM CT']],
  ['what happened around 2:30', [ct('2026-12-17', '14:25'), ct('2026-12-17', '14:36'), 'Thu Dec 17 · 2:25–2:36 PM CT']],
  ['what happened between 4 and 5', [ct('2026-12-17', '04:00'), ct('2026-12-17', '05:00'), 'Thu Dec 17 · 4:00–5:00 AM CT']],
  ['what happened this morning from 2 to 3', [ct('2026-12-17', '02:00'), ct('2026-12-17', '03:00'), 'Thu Dec 17 · 2:00–3:00 AM CT']],
  ['what happened today at 9', [ct('2026-12-17', '08:55'), ct('2026-12-17', '09:06'), 'Thu Dec 17 · 8:55–9:06 AM CT']],
  // A bare number with a day is a clock only after "at" or "around", never a count of things.
  ['what happened today around 9', [ct('2026-12-17', '08:55'), ct('2026-12-17', '09:06'), 'Thu Dec 17 · 8:55–9:06 AM CT']],
  ['what did I write today about 2 things', [ct('2026-12-17', '00:00'), ct('2026-12-18', '00:00'), 'Thu Dec 17 · all day, CT']],
  ['what did I note yesterday near 3 levels', [ct('2026-12-16', '00:00'), ct('2026-12-17', '00:00'), 'Wed Dec 16 · all day, CT']],
  // Before, after, since and until a clock.
  ['what happened after 9:30 today', [ct('2026-12-17', '09:30'), ct('2026-12-18', '00:00'), 'Thu Dec 17 · after 9:30 AM CT']],
  ['what happened before 10 today', [ct('2026-12-17', '00:00'), ct('2026-12-17', '10:00'), 'Thu Dec 17 · before 10:00 AM CT']],
  ['what happened since 9:30 yesterday', [ct('2026-12-16', '09:30'), ct('2026-12-17', '00:00'), 'Wed Dec 16 · since 9:30 AM CT']],
  ['what did I write since 9:30', [ct('2026-12-17', '09:30'), ct('2026-12-18', '00:00'), 'Thu Dec 17 · since 9:30 AM CT']],
  ['what happened this morning after 9:30', [ct('2026-12-17', '09:30'), ct('2026-12-17', '12:00'), 'Thu Dec 17 · 9:30 AM–12:00 PM CT']],
  ['what happened after 9:30 and before 10:15', [ct('2026-12-17', '09:30'), ct('2026-12-17', '10:15'), 'Thu Dec 17 · 9:30–10:15 AM CT']],
  ['what happened after 9:30 ET today', [ct('2026-12-17', '08:30'), ct('2026-12-17', '23:00'), 'Thu Dec 17 · after 9:30 AM ET (after 8:30 AM CT)']]
]

const REFUSED: Array<[string, RegExp]> = [
  ['what happened between 10:15 and 9:30', /The end \(9:30 AM\) comes before the start \(10:15 AM\)/],
  ['what happened between 9:30 and 9:30', /same time/],
  ['what happened between 9:30 and 10:15 PT', /Chicago time \(CT\).*ET/],
  ['what happened between 9:30 and 10:15 UTC', /Chicago time \(CT\).*ET/],
  ['what happened between 9:30 ET and 10:15 CT', /Chicago time \(CT\).*ET/],
  ['what happened between 9:30 and 10:15 yesterday and today', /one day at a time/],
  ['what happened between 4 and 5 pm', /hasn’t happened yet: it is 2:48 PM CT now/],
  ['what happened this Friday', /hasn’t happened yet/],
  ['what happened from 9 to 10 am pt', /Chicago time \(CT\).*ET/],
  ['what happened between 9 and 10 mt', /Chicago time \(CT\).*ET/],
  // Adding 12 hours to the end would make it a window: ask for am or pm, not to swap the ends.
  ['what happened from 7 to 6', /^The end \(6:00 AM\) comes before the start \(7:00 AM\)\. Say am or pm, like “from 7:00 am to 6:00 pm”\.$/],
  ['what happened from 3 to 2', /^The end \(2:00 PM\) comes before the start \(3:00 PM\)\. Ask with the earlier time first, like “between 2:00 and 3:00”\.$/],
  ['what happened from 10:15 am to 9:30 am', /^The end \(9:30 AM\) comes before the start \(10:15 AM\)\. Ask with the earlier time first, like “between 9:30 and 10:15”\.$/],
  // A clock he gave that cannot be read is not widened to the whole day.
  ['what happened after the open today', /^Ask for a range, like “between 9:30 and 10:15”\.$/],
  ['what did I write yesterday before lunch', /^Ask for a range, like “between 9:30 and 10:15”\.$/],
  ['what happened today after 2 setups', /^Ask for a range, like “between 9:30 and 10:15”\.$/]
]

const NONE = ['what did I trade', 'how did I do this week', 'between 1 and 2 contracts', 'took 4-5 trades', 'what happened at 9', 'pull up the 0.62 to 0.79', 'what happened between 25:00 and 26:00', 'between 1 and 2 pt', 'what happened after 3 red days']

describe('parseTimeWindow', () => {
  it('has at least thirty phrasings', () => {
    expect(TABLE.length + REFUSED.length + NONE.length).toBeGreaterThanOrEqual(30)
  })

  it.each(TABLE)('%s', (text, [from, to, label]) => {
    const window = parseTimeWindow(text, NOW) as TimeWindow
    expect({ from: window.from, to: window.to, label: window.label }).toEqual({ from, to, label })
  })

  it.each(REFUSED)('refuses %s with a plain reason', (text, reason) => {
    const refused = parseTimeWindow(text, NOW)
    expect(refused && 'problem' in refused ? refused.problem : refused).toMatch(reason)
  })

  it.each(NONE)('reads no window in %s', (text) => {
    expect(parseTimeWindow(text, NOW)).toBeNull()
  })

  it('names the day, the clock and the words it read', () => {
    expect(parseTimeWindow('give me what happened between the time of 9:30 and 10:15', NOW)).toMatchObject({ day: '2026-12-17', zone: 'America/Chicago', asked: 'between 9:30 and 10:15' })
    expect(parseTimeWindow('what happened yesterday between 9:30 and 10:15 ET', NOW)).toMatchObject({ day: '2026-12-16', zone: 'America/New_York', asked: 'between 9:30 and 10:15 yesterday' })
  })

  it('today is the calendar day in Chicago, not the trading day that starts at 5 PM', () => {
    const evening = Date.parse('2026-12-17T23:30:00Z') // 5:30 PM CT
    expect(parseTimeWindow('what happened between 9:30 and 10:15 today', evening)).toMatchObject({ from: ct('2026-12-17', '09:30'), day: '2026-12-17' })
    const lateUtc = Date.parse('2026-12-18T03:00:00Z') // 9 PM CT, already the 18th in UTC
    expect(parseTimeWindow('what happened between 9:30 and 10:15 today', lateUtc)).toMatchObject({ day: '2026-12-17' })
  })

  it('across the clock changes: a window holds the hours the wall clock showed', () => {
    // Sunday 8 March 2026: 2:00 AM in Chicago is skipped. 1:30 CST to 3:30 CDT is one real hour.
    const spring = Date.parse('2026-03-08T20:00:00Z')
    expect(parseTimeWindow('what happened today between 1:30 and 3:30 am', spring)).toMatchObject({ from: Date.parse('2026-03-08T07:30:00Z'), to: Date.parse('2026-03-08T08:30:00Z') })
    expect(parseTimeWindow('what happened today between 9:30 and 10:15', spring)).toMatchObject({ from: Date.parse('2026-03-08T14:30:00Z'), label: 'Sun Mar 8 · 9:30–10:15 AM CT' })
    // Sunday 1 November 2026: 1:00 AM comes twice. 12:30 CDT to 2:30 CST is three real hours.
    const fall = Date.parse('2026-11-01T20:00:00Z')
    expect(parseTimeWindow('what happened today between 0:30 and 2:30', fall)).toMatchObject({ from: Date.parse('2026-11-01T05:30:00Z'), to: Date.parse('2026-11-01T08:30:00Z') })
    // The day before, New York was still on daylight time: 9:30 EDT is 8:30 CDT.
    expect(parseTimeWindow('what happened yesterday from 9:30 to 10:15 ET', fall)).toMatchObject({ from: Date.parse('2026-10-31T13:30:00Z'), label: 'Sat Oct 31 · 9:30–10:15 AM ET (8:30–9:15 AM CT)' })
  })
})
