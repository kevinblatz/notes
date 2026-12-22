/** Times as the sources write them: the same moment on every PC, and never one that cannot be. */
import { afterAll, describe, expect, it } from 'vitest'
import { parseCalendar } from '@shared/bias/calendar'
import { isMoment, statedMoment } from '@shared/bias/clock'
import { parseFeed } from '@shared/bias/news'

const zoneBefore = process.env.TZ
afterAll(() => {
  if (zoneBefore === undefined) delete process.env.TZ
  else process.env.TZ = zoneBefore
})

/** The same on a PC in Chicago and on one in Tokyo. */
const everywhere = (check: () => void): void => {
  for (const [zone, offset] of [
    ['America/Chicago', 360],
    ['Asia/Tokyo', -540]
  ] as const) {
    process.env.TZ = zone
    expect(new Date(Date.UTC(2026, 11, 10)).getTimezoneOffset(), 'the PC is really on another clock').toBe(offset)
    check()
  }
}

const feedAt = (date: string): number | undefined => parseFeed(`<rss><channel><item><title>A made-up title</title><pubDate>${date}</pubDate></item></channel></rss>`)[0]?.at
const row = (date: string, impact = 'High') => ({ title: 'CPI m/m', country: 'USD', date, impact, forecast: '', previous: '' })

describe('a time with no zone', () => {
  it('in a feed is UTC', () => {
    const utc = Date.UTC(2026, 11, 21, 20, 30)
    everywhere(() => {
      for (const date of ['Mon, 21 Dec 2026 20:30:00 GMT', 'Mon, 21 Dec 2026 14:30:00 -0600', 'Mon, 21 Dec 2026 15:30:00 EST', '2026-12-21T20:30:00Z', '2026-12-21T15:30:00-05:00', '2026-12-21 20:30:00', '2026-12-21T20:30:00', 'Mon, 21 Dec 2026 20:30:00'])
        expect(feedAt(date), date).toBe(utc)
    })
  })

  it("in the calendar is New York's, in winter and in summer", () => {
    everywhere(() => {
      expect(parseCalendar([row('2026-12-10T08:30:00')])[0]?.at).toBe(Date.parse('2026-12-10T08:30:00-05:00'))
      expect(parseCalendar([row('2026-07-14T08:30:00')])[0]?.at).toBe(Date.parse('2026-07-14T08:30:00-04:00'))
      expect(parseCalendar([row('2026-12-10T08:30:00-05:00')])[0]?.at).toBe(Date.parse('2026-12-10T08:30:00-05:00'))
    })
  })

  it('one that is not a time, or cannot be one, is none', () => {
    for (const text of ['', 'soon', '275760-09-13', '1970-01-01T00:00:00Z', '2999-01-01T00:00:00Z']) expect(statedMoment(text, 'UTC'), text).toBeNaN()
    expect(isMoment(9e18)).toBe(false)
    expect(isMoment(Number.NaN)).toBe(false)
    expect(isMoment('2026')).toBe(false)
    expect(isMoment(Date.UTC(2026, 11, 9))).toBe(true)
    expect(feedAt('Fri, 01 Jan 2999 00:00:00 GMT')).toBeUndefined()
  })
})

describe('the words for how much a release matters', () => {
  it('are read by the word, however the file puts it', () => {
    const impacts = parseCalendar(['High Impact Expected', 'medium', 'Low Impact Expected', 'Bank Holiday', 'Non-Economic'].map((impact, index) => row(`2026-12-10T0${index + 1}:30:00-05:00`, impact))).map((event) => event.impact)
    expect(impacts).toEqual(['high', 'medium', 'low', 'holiday', 'low'])
  })

  it('a week in which none is known cannot be read: it is not a calm week', () => {
    expect(parseCalendar([row('2026-12-10T08:30:00-05:00', 'Red'), row('2026-12-10T10:00:00-05:00', 'Orange')])).toEqual([])
  })
})
