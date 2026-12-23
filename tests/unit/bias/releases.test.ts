/** Which release leads when several come out in one minute, and the figures the wire gives for them. All figures are made up. */
import { describe, expect, it } from 'vitest'
import { justOut, nextRed, parseCalendar } from '@shared/bias/calendar'
import { MINUTE_MS } from '@shared/bias/clock'
import { parseFigure, releaseFigures, type FeedItem } from '@shared/bias/news'
import { leadingRelease } from '@shared/bias/snapshot'

const row = (title: string, date: string, more: Partial<Record<'impact' | 'forecast' | 'previous', string>> = {}) => ({ title, country: 'USD', date, impact: 'High', forecast: '', previous: '', ...more })
const line = (title: string, at: number): FeedItem => ({ title: `FinancialJuice: ${title}`, link: '', at, summary: '', category: '' })

describe('several releases in the same minute', () => {
  const at = '2026-12-10T08:30:00-05:00'
  const out = Date.parse(at)
  const leads = (...titles: string[]): string | undefined => leadingRelease(parseCalendar(titles.map((title) => row(title, at))), out + MINUTE_MS)?.title

  it('the one the index moves on leads the page, whatever order the calendar lists them in', () => {
    expect(leads('Core CPI m/m', 'CPI m/m', 'CPI y/y', 'Unemployment Claims')).toBe('Core CPI m/m')
    expect(leads('Unemployment Claims', 'CPI m/m', 'Core CPI m/m')).toBe('CPI m/m')
    expect(leads('Core PCE Price Index m/m', 'Final GDP q/q')).toBe('Core PCE Price Index m/m')
    expect(leads('Average Hourly Earnings m/m', 'Non-Farm Employment Change', 'Unemployment Rate')).toBe('Non-Farm Employment Change')
    expect(leads('Unemployment Claims', 'Retail Sales m/m', 'Core Retail Sales m/m', 'PPI m/m')).toBe('PPI m/m')
    expect(leads('FOMC Economic Projections', 'FOMC Statement', 'Federal Funds Rate')).toBe('Federal Funds Rate')
    // Nothing on the list: the calendar's own order.
    expect(leads('Made-up Index', 'Another Made-up Index')).toBe('Made-up Index')
  })

  it('a later minute still takes the lead from an earlier one', () => {
    const events = parseCalendar([row('CPI m/m', at), row('JOLTS Job Openings', '2026-12-10T09:00:00-05:00')])
    expect(leadingRelease(events, out + 20 * MINUTE_MS)?.title).toBe('CPI m/m')
    expect(leadingRelease(events, out + 31 * MINUTE_MS)?.title).toBe('JOLTS Job Openings')
  })

  it('the countdown and the caution under the lean name the same one', () => {
    const events = parseCalendar([row('Average Hourly Earnings m/m', at), row('Non-Farm Employment Change', at), row('Unemployment Rate', at)])
    expect(nextRed(events, out - MINUTE_MS)?.title).toBe('Non-Farm Employment Change')
    expect(justOut(events, out + MINUTE_MS, 10 * MINUTE_MS)?.title).toBe('Non-Farm Employment Change')
  })
})

describe('the figures of a release', () => {
  it('reads a line with a revised last figure, in the ways a wire writes it', () => {
    const want = { name: 'US Core PCE Price Index MoM', actual: '0.2%', forecast: '0.2%', previous: '0.3%', revised: '0.4%' }
    expect(parseFigure('US Core PCE Price Index MoM Actual 0.2% (Forecast 0.2%, Previous 0.3% ,Revision 0.4%)')).toEqual(want)
    expect(parseFigure('US Core PCE Price Index MoM Actual 0.2% (Forecast 0.2%, Previous 0.3%, Revised 0.4%)')).toEqual(want)
    expect(parseFigure('US Made-up Index Actual -16.1 (Forecast -, Previous -2 ,Revision -3)')).toMatchObject({ actual: '−16.1', forecast: '', previous: '−2', revised: '−3' })
    expect(parseFigure('US CPI MoM Actual 0.3% (Forecast 0.3%, Previous 0.2%)')).toMatchObject({ previous: '0.2%', revised: '' })
    expect(parseFigure('Actual inflation is higher, says an economist (Forecast 2027)')).toBeNull()
  })

  it('lists them in the order the releases lead in, the leading one first', () => {
    const at = Date.parse('2026-12-23T08:30:00-05:00')
    const items = [
      line('US Initial Jobless Claims Actual 212K (Forecast 220K, Previous 218K ,Revision 219K)', at + 9000),
      line('US Core PCE Price Index YoY Actual 2.9% (Forecast 2.8%, Previous 2.8%)', at + 8000),
      line('US Core PCE Price Index MoM Actual 0.4% (Forecast 0.2%, Previous 0.3% ,Revision 0.4%)', at + 6000),
      line('US GDP QoQ Final Actual 4.3% (Forecast 4.3%, Previous 4.3%)', at + 5000),
      line('US Durable Goods Actual -0.5% (Forecast -0.6%, Previous 0.2%)', at + 4000)
    ]
    const figures = releaseFigures([{ source: 'FinancialJuice', prefix: 'FinancialJuice:', items }], at - MINUTE_MS, at + 5 * MINUTE_MS, /\bpce\b/i)
    expect(figures.map((figure) => figure.name)).toEqual(['US Core PCE Price Index MoM', 'US Core PCE Price Index YoY', 'US GDP QoQ Final', 'US Initial Jobless Claims', 'US Durable Goods'])
    expect(figures[0]).toMatchObject({ actual: '0.4%', previous: '0.3%', revised: '0.4%' })
  })
})
