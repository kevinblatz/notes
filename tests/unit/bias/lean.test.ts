/**
 * The lean when it should not call a side (src/shared/bias/lean.ts), and whose day its words name.
 * Every price is made up.
 */
import { describe, expect, it } from 'vitest'
import { parseCalendar } from '@shared/bias/calendar'
import { ctMoment, MINUTE_MS, tradeDay } from '@shared/bias/clock'
import type { FeedItem } from '@shared/bias/news'
import { buildSnapshot, emptyState, leadingRelease, type BiasState } from '@shared/bias/snapshot'
import type { Bar } from '@shared/bias/types'
import { barsThrough, MES_BARS, NOW, OTHER_BARS } from '../../e2e/bias-data'

const held = (bars: Bar[], at: number) => ({ value: bars, at, error: null, standIn: null })
const line = (title: string, at: number): FeedItem => ({ title, link: `https://example.com/${at}`, at, summary: '', category: '' })

/** Friday's day session, then Sunday evening to Monday 9:42 AM. */
const FRIDAY = '2026-12-11'
const MONDAY = '2026-12-14'
const monday = ctMoment(MONDAY, 9 * 60 + 42)
const weekend = barsThrough([[ctMoment(FRIDAY, 8 * 60 + 30), 7000], [ctMoment(FRIDAY, 11 * 60), 7050], [ctMoment(FRIDAY, 13 * 60), 6990], [ctMoment(FRIDAY, 16 * 60), 7020]]).concat(
  barsThrough([[ctMoment('2026-12-13', 17 * 60), 7025], [ctMoment(MONDAY, 60), 7010], [monday, 7060]])
)
function state(bars: Bar[], at: number): BiasState {
  const out = emptyState()
  out.minute.MES = held(bars, at)
  return out
}
const reason = (snapshot: ReturnType<typeof buildSnapshot>, key: string) => snapshot.lean?.reasons.find((item) => item.key === key)

describe('no side is called', () => {
  it('while the market is closed: the signs stay, and the reason is said', () => {
    // Christmas Day, with the last prices from the short session before it.
    const eve = barsThrough([[ctMoment('2026-12-23', 8 * 60 + 30), 7000], [ctMoment('2026-12-23', 15 * 60 + 59), 7010], [ctMoment('2026-12-23', 17 * 60), 7010], [ctMoment('2026-12-24', 12 * 60 + 15), 7080]])
    const now = ctMoment('2026-12-25', 10 * 60)
    const { lean } = buildSnapshot(state(eve, now), 'MES', now)
    expect(lean).toMatchObject({ side: 'none', why: 'the market is closed' })
    expect(lean!.reasons.length).toBeGreaterThan(1)
    expect(lean!.cautions).toContain('This is where it stood at the close.')
  })

  it('on prices more than an hour old, and under an hour it is only said that they are', () => {
    const late = (minutes: number) => buildSnapshot(state(MES_BARS, NOW), 'MES', NOW + minutes * MINUTE_MS).lean!
    expect(late(5)).toMatchObject({ side: expect.stringMatching(/bullish|bearish|mixed/), why: '' })
    expect(late(50).side).not.toBe('none')
    expect(late(50).cautions.join(' ')).toMatch(/Prices are 5\d min old\./)
    expect(late(75).side).toBe('none')
    expect(late(75).why).toMatch(/^prices are 1h 1\dm old$/)
  })

  it('a yield that last traded this afternoon says nothing about tonight', () => {
    // 6:30 PM: a new trading day for the index, and the cash yield has not traded in it.
    const now = ctMoment('2026-12-09', 18 * 60 + 30)
    const bars = MES_BARS.concat(barsThrough([[NOW, 7009], [ctMoment('2026-12-09', 16 * 60), 7000], [ctMoment('2026-12-09', 17 * 60), 7001], [now, 7020]]))
    const out = state(bars, now)
    const yields = OTHER_BARS['^TNX']!.concat(barsThrough([[NOW, 4.26], [ctMoment('2026-12-09', 15 * 60), 4.4]], 0.001))
    out.tiles.us10y = held(yields, now)
    expect(reason(buildSnapshot(out, 'MES', now), 'us10y')).toEqual({ key: 'us10y', text: '10-year yield: last price is from 2:59 PM, not counted', vote: 0, weight: 0 })
  })
})

describe('on a Monday', () => {
  it("the words name Friday, and the chart starts with the session that made Friday's high and low", () => {
    const snapshot = buildSnapshot(state(weekend, monday), 'MES', monday)
    expect(reason(snapshot, 'index')?.text).toMatch(/since Friday's close$/)
    expect(reason(snapshot, 'previousDay')?.text).toMatch(/Friday's high/)
    expect(snapshot.levels?.levels.find((level) => level.key === 'pdh')?.price).toBe(7050)
    expect(tradeDay(snapshot.candles[0]!.t)).toBe(FRIDAY)
  })
})

describe('somebody speaking', () => {
  const at = '2026-12-09T13:00:00-05:00'
  const start = Date.parse(at)
  const speech = (title: string): BiasState => {
    const out = emptyState()
    out.calendar = { value: parseCalendar([{ title, country: 'USD', date: at, impact: 'High', forecast: '', previous: '' }]), at: start, error: null }
    return out
  }

  it('shows the newest line of what was said, and never one from before', () => {
    const out = speech('President Placeholder Speaks')
    out.feeds.financialjuice = {
      value: [line('Placeholder: we will do a deal with Examplia on chips', start + 7 * MINUTE_MS), line('Placeholder: rates should be lower', start + 3 * MINUTE_MS), line('Placeholder: a line from this morning', start - 90 * MINUTE_MS)],
      at: start,
      error: null
    }
    const early = buildSnapshot({ ...out, feeds: { financialjuice: { value: [out.feeds.financialjuice!.value![2]!], at: start, error: null } } }, 'MES', start + MINUTE_MS)
    expect(early.out).toMatchObject({ headline: null, figures: [] })
    const now = start + 10 * MINUTE_MS
    expect(leadingRelease(out.calendar.value!, now)?.title).toBe('President Placeholder Speaks')
    expect(buildSnapshot(out, 'MES', now).out?.headline?.title).toBe('Placeholder: we will do a deal with Examplia on chips')
  })
})

describe('what came out stays on the calendar', () => {
  const at = Date.parse('2026-12-10T08:30:00-05:00')
  const row = (title: string, forecast: string, previous: string) => ({ title, country: 'USD', date: '2026-12-10T08:30:00-05:00', impact: 'High', forecast, previous })
  const cpi = (lines: FeedItem[]): BiasState => {
    const out = emptyState()
    out.calendar = { value: parseCalendar([row('CPI m/m', '0.3%', '0.2%'), row('Core CPI m/m', '0.3%', '0.3%'), row('CPI y/y', '3.0%', '2.9%'), row('Unemployment Claims', '220K', '215K')]), at, error: null }
    out.feeds.financialjuice = { value: lines, at, error: null }
    return out
  }
  const actuals = (out: BiasState, minutes: number): Array<string | undefined> => buildSnapshot(out, 'MES', at + minutes * MINUTE_MS).events.map((event) => event.actual)

  it('each row its own number, also after the three quarters of an hour', () => {
    const out = cpi([
      line('FinancialJuice: US Initial Jobless Claims Actual 231K (Forecast 220K, Previous 215K)', at + 5000),
      line('FinancialJuice: US Core CPI MoM Actual 0.4% (Forecast 0.3%, Previous 0.3%)', at + 4000),
      line('FinancialJuice: US CPI YoY Actual 3.1% (Forecast 3.0%, Previous 2.9%)', at + 3000),
      line('FinancialJuice: US CPI MoM Actual 0.5% (Forecast 0.3%, Previous 0.2%)', at + 2000)
    ])
    expect(actuals(out, 1)).toEqual(['0.5%', '0.4%', '3.1%', '231K'])
    expect(buildSnapshot(out, 'MES', at + 90 * MINUTE_MS).out).toBeNull()
    expect(actuals(out, 90)).toEqual(['0.5%', '0.4%', '3.1%', '231K'])
  })

  it('a number sent again corrected is the one that stands, in the table and in the row; one nobody carried is left empty', () => {
    const out = cpi([line('FinancialJuice: US CPI MoM Actual 0.4% (Forecast 0.3%, Previous 0.2%)', at + 40_000), line('FinancialJuice: US CPI MoM Actual 4.0% (Forecast 0.3%, Previous 0.2%)', at + 2000)])
    expect(actuals(out, 2)).toEqual(['0.4%', undefined, undefined, undefined])
    expect(buildSnapshot(out, 'MES', at + 2 * MINUTE_MS).out?.figures.map((figure) => [figure.name, figure.actual])).toEqual([['US CPI MoM', '0.4%']])
  })
})
