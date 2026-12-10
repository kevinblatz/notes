/**
 * The written read under the chart. Every bar here is made up: a few one-minute bars a day at
 * hand-set prices and minutes, and hourly bars for the week before, so each sentence can be
 * checked against numbers known in advance.
 *
 * "Now" is Wednesday 9 December 2026, 10:07 AM in Chicago.
 *
 * Last week (hourly bars): high 5,010 (Wed 10:00 AM), low 4,900 (Thu 2:00 AM), closed at 4,950.
 * Monday: opened 4,960 Sunday 5:00 PM (10 over last week's close), down to 4,948 at 1:00 AM, up to 4,990.
 * Tuesday: session high 5,000 (8:30 AM), session low 4,965 (noon).
 * Wednesday: Asia 4,974 to 4,986, London 4,968 to 4,984 (so London took the Asia low at 1:00 AM and
 * came back); 9:31 AM through both highs to 4,990.50 and back; 10:00 AM under the Asia low again;
 * 10:05 AM one minute under the London low (4,967) and back over.
 */
import { describe, expect, it } from 'vitest'
import { chartRead, readText, type ReadSeries } from '@shared/bias/read'
import type { Bar, ChartRead, ReadGroupKey, ReadItem } from '@shared/bias/types'

/** Chicago is six hours behind UTC in December. Day 0 is 30 November, day -1 the 29th. */
const ct = (date: number, hour: number, minute = 0): number => Date.UTC(2026, 11, date, hour + 6, minute)
const bar = (t: number, o: number, h: number, l: number, c: number): Bar => ({ t, o, h, l, c })

/** A full trading day of hourly bars (5:00 PM the evening before to the 3:00 PM bar) around `base`, with one high and one low. */
function hourlyDay(date: number, base: number, high: [hour: number, price: number], low: [hour: number, price: number], close = base): Bar[] {
  const bars: Bar[] = []
  for (let step = 0; step < 23; step++) {
    const hour = (17 + step) % 24
    const t = step < 7 ? ct(date - 1, hour) : ct(date, hour)
    bars.push(bar(t, base, hour === high[0] ? high[1] : base + 1, hour === low[0] ? low[1] : base - 1, step === 22 ? close : base))
  }
  return bars
}

// Last week: ranges 40, 50, 60, 70 and 30 points.
const HOURLY: Bar[] = [
  ...hourlyDay(0, 4960, [9, 4980], [3, 4940]),
  ...hourlyDay(1, 4970, [9, 4995], [3, 4945]),
  ...hourlyDay(2, 4980, [10, 5010], [3, 4950]),
  ...hourlyDay(3, 4950, [9, 4970], [2, 4900]),
  ...hourlyDay(4, 4950, [9, 4965], [3, 4935], 4950)
]

const MONDAY: Bar[] = [
  bar(ct(6, 17, 0), 4960, 4962, 4958, 4961),
  bar(ct(6, 19, 0), 4961, 4970, 4955, 4965),
  bar(ct(7, 1, 0), 4965, 4968, 4948, 4960),
  bar(ct(7, 8, 30), 4965, 4990, 4960, 4985),
  bar(ct(7, 15, 59), 4984, 4986, 4980, 4982)
]
const TUESDAY: Bar[] = [
  bar(ct(7, 17, 0), 4982, 4984, 4980, 4983),
  bar(ct(7, 19, 0), 4983, 4995, 4975, 4980),
  bar(ct(8, 1, 0), 4980, 4988, 4970, 4975),
  bar(ct(8, 8, 30), 4975, 5000, 4972, 4990),
  bar(ct(8, 12, 0), 4980, 4985, 4965, 4975),
  bar(ct(8, 15, 59), 4978, 4980, 4976, 4978)
]
const WEDNESDAY: Bar[] = [
  bar(ct(8, 17, 0), 4979, 4981, 4977, 4980),
  bar(ct(8, 19, 0), 4980, 4986, 4974, 4982),
  bar(ct(8, 23, 0), 4982, 4983, 4981, 4982),
  bar(ct(9, 1, 0), 4982, 4984, 4968, 4975),
  bar(ct(9, 3, 0), 4975, 4979, 4971, 4976),
  bar(ct(9, 8, 30), 4976, 4978, 4975, 4977),
  bar(ct(9, 9, 31), 4977, 4989, 4976, 4988),
  bar(ct(9, 9, 32), 4988, 4990.5, 4987, 4989),
  bar(ct(9, 9, 33), 4989, 4989.5, 4987, 4987.5),
  bar(ct(9, 9, 34), 4987.5, 4988, 4986.5, 4987),
  bar(ct(9, 9, 35), 4987, 4987, 4984.5, 4985),
  bar(ct(9, 9, 36), 4985, 4985, 4982.5, 4983),
  bar(ct(9, 9, 40), 4983, 4983, 4977, 4978),
  bar(ct(9, 10, 0), 4975, 4975.5, 4970, 4971),
  bar(ct(9, 10, 5), 4971, 4971.5, 4967, 4969.5),
  bar(ct(9, 10, 6), 4969.5, 4972, 4969, 4971.5),
  bar(ct(9, 10, 7), 4971.5, 4973, 4971, 4972.5)
]
const MES: Bar[] = [...MONDAY, ...TUESDAY, ...WEDNESDAY]

// The other index, in five-minute bars through 10:00 AM: it took its London high and nothing else (its London held over its Asia low).
const MNQ: Bar[] = [
  bar(ct(8, 8, 30), 17500, 17600, 17480, 17550),
  bar(ct(8, 12, 0), 17550, 17560, 17400, 17450),
  bar(ct(8, 15, 55), 17450, 17460, 17440, 17450),
  bar(ct(8, 17, 0), 17450, 17460, 17445, 17455),
  bar(ct(8, 19, 0), 17455, 17520, 17430, 17480),
  bar(ct(9, 1, 0), 17480, 17500, 17440, 17470),
  bar(ct(9, 8, 30), 17470, 17480, 17465, 17475),
  bar(ct(9, 9, 30), 17475, 17510, 17470, 17505),
  bar(ct(9, 10, 0), 17505, 17508, 17490, 17495)
]

const series = (bars: readonly Bar[], more: Partial<ReadSeries> = {}): ReadSeries => ({ symbol: 'MES', digits: 2, bars, minutes: 1, hourly: HOURLY, changePct: null, ...more })
const read = (bars: readonly Bar[], more: Partial<ReadSeries> = {}, other: ReadSeries | null = null): ChartRead => {
  const found = chartRead({ chart: series(bars, more), other })
  if (!found) throw new Error('no read')
  return found
}
const item = (from: ChartRead, group: ReadGroupKey, key: string): ReadItem => {
  const found = from.groups.find((entry) => entry.key === group)?.items.find((entry) => entry.key === key)
  if (!found) throw new Error(`no ${group}/${key}`)
  return found
}
const note = (from: ChartRead, group: ReadGroupKey): string => from.groups.find((entry) => entry.key === group)?.note ?? ''
const until = (bars: readonly Bar[], t: number): Bar[] => bars.filter((entry) => entry.t < t)

describe('the read under the chart', () => {
  const now = read(MES)

  it('says the minute it is from and the part of the day', () => {
    expect(now.symbol).toBe('MES')
    expect(now.asOf).toBe(ct(9, 10, 7))
    expect(now.groups.map((group) => group.key)).toEqual(['now', 'levels', 'week', 'opens', 'range'])
    expect(item(now, 'now', 'last')).toMatchObject({ label: 'MES', value: '4,972.50', text: 'As of 10:07 AM Chicago. New York morning.' })
    expect(chartRead({ chart: series([]), other: null })).toBeNull()
  })

  it('a level taken and given back is swept: how far it ran, since when it is back inside, the five-minute closes beyond', () => {
    expect(item(now, 'levels', 'asiaHigh')).toEqual({
      key: 'asiaHigh',
      label: 'Asia High',
      value: '4,986.00',
      state: 'Swept',
      tone: 'swept',
      text: 'Taken 9:31 AM. Ran 4.50 through (4,990.50 at 9:32 AM), back under it since 9:35 AM. 1 five-minute close above it, the last at 9:35 AM.'
    })
    // Two points lower, so one more minute closed above it.
    expect(item(now, 'levels', 'londonHigh').text).toBe('Taken 9:31 AM. Ran 6.50 through (4,990.50 at 9:32 AM), back under it since 9:36 AM. 1 five-minute close above it, the last at 9:35 AM.')
    // Through it and back over it inside one minute.
    expect(item(now, 'levels', 'londonLow')).toMatchObject({ state: 'Swept', text: 'Taken 10:05 AM. Ran 1.00 through (4,967.00), closed that minute back over it. No five-minute close below it.' })
  })

  it('a level price is still beyond says how far, and counts only five-minute bars that are over', () => {
    expect(item(now, 'levels', 'asiaLow')).toMatchObject({
      state: 'Below',
      tone: 'down',
      text: 'Taken 1:00 AM. Price is 1.50 below it; the furthest was 7.00 through (4,967.00 at 10:05 AM). 1 five-minute close below it, the last at 10:05 AM.'
    })
    // At 10:00 the five minutes that closed under it are still running: their close is not counted yet.
    const early = read(until(MES, ct(9, 10, 1)))
    expect(item(early, 'levels', 'asiaLow').text).toBe('Taken 1:00 AM. Price is 3.00 below it; the furthest was 6.00 through (4,968.00). No five-minute close below it.')
    // Going up: the same words the other way round.
    const up = read(until(MES, ct(9, 9, 35)))
    expect(item(up, 'levels', 'asiaHigh')).toMatchObject({ state: 'Above', tone: 'up', text: 'Taken 9:31 AM. Price is 1.00 above it; the furthest was 4.50 through (4,990.50 at 9:32 AM). No five-minute close above it.' })
  })

  it('a level not taken says how far it is and when it was made; a session still running is forming', () => {
    expect(item(now, 'levels', 'pdh')).toMatchObject({ state: 'Holding', tone: 'none', text: 'Not taken. 27.50 above the last price; made Tue 8:30 AM.' })
    expect(item(now, 'levels', 'pdl').text).toBe('Not taken. 7.50 below the last price; made Tue 12:00 PM.')
    const london = read(until(MES, ct(9, 2, 0)))
    expect(item(london, 'levels', 'londonHigh')).toMatchObject({ state: 'Forming', text: 'Its session is still running, until 4:00 AM.' })
    expect(item(london, 'levels', 'asiaHigh').text).toBe('Not taken. 11.00 above the last price; made Tue 7:00 PM.')
    // The levels are listed from the highest down.
    expect(now.groups.find((group) => group.key === 'levels')?.items.map((entry) => entry.key)).toEqual(['pdh', 'asiaHigh', 'londonHigh', 'asiaLow', 'londonLow', 'pdl'])
  })

  it('names the nearest highs and lows nothing has traded through, earlier days and last week included', () => {
    // Yesterday's high is also the week's: one line, under the first name.
    expect(item(now, 'now', 'above')).toMatchObject({ label: 'Untaken highs above', value: '5,000.00', text: "PDH 5,000.00 (27.50 above); last week's high 5,010.00 (37.50 above)." })
    // Monday's session low and London low still stand; its Asia low and Tuesday's were traded through.
    expect(item(now, 'now', 'below')).toMatchObject({ value: '4,965.00', text: 'PDL 4,965.00 (7.50 below); Mon NY Low 4,960.00 (12.50 below); Mon London Low 4,948.00 (24.50 below).' })
    // A session the bars do not cover from its start is not measured: without Sunday evening, Monday's Asia and London are unknown.
    const late = read(MES.filter((entry) => entry.t >= ct(7, 8, 30)))
    expect(item(late, 'now', 'below').text).toBe("PDL 4,965.00 (7.50 below); Mon NY Low 4,960.00 (12.50 below); last week's low 4,900.00 (72.50 below).")
    // Nothing above: price at the top of everything.
    const top = read([...MES, bar(ct(9, 10, 8), 4972.5, 5020, 4972, 5020)])
    expect(item(top, 'now', 'above')).toMatchObject({ value: '', text: 'None. Price is at the top of everything measured here.' })
  })

  it('reads the week: its range, where price is in it, its open, the weekend gap and last week', () => {
    expect(item(now, 'week', 'range')).toMatchObject({ label: 'Week so far', value: '4,948.00 to 5,000.00', text: 'High Tue 8:30 AM, low Mon 1:00 AM: 52.00 points from top to bottom.' })
    expect(item(now, 'week', 'place')).toMatchObject({ value: '47%', text: "Lower half of the range (discount): 47% of the way up from the week's low. The midpoint is 4,974.00, 1.50 above the last price." })
    expect(item(now, 'week', 'open')).toMatchObject({ label: "Week's open", value: '4,960.00', text: 'Sunday 5:00 PM. Price is 12.50 above it.' })
    expect(item(now, 'week', 'gap')).toMatchObject({ label: 'Weekend gap', value: '+10.00', text: "Last week closed at 4,950.00; this week's first price was 4,960.00. Price traded back to last week's close Mon 1:00 AM." })
    expect(item(now, 'week', 'pwh')).toMatchObject({ label: "Last week's high", value: '5,010.00', state: 'Holding', text: 'Not taken this week. 37.50 above the last price.' })
    expect(item(now, 'week', 'pwl')).toMatchObject({ value: '4,900.00', state: 'Holding', text: 'Not taken this week. 72.50 below the last price.' })
  })

  it('says so when the week begins late, when the gap is still open and when last week is taken', () => {
    // The feed's first bar of the week is ten minutes after the open.
    const lateOpen = read([bar(ct(6, 17, 10), 4961, 4962, 4958, 4961), ...MES.slice(1)])
    expect(item(lateOpen, 'week', 'open')).toMatchObject({ label: "Week's first price", value: '4,961.00', text: "The feed's first bar of the week is Sun 5:10 PM, not the open itself. Price is 11.50 above it." })
    // Before 1:00 AM Monday nothing had traded back to 4,950.
    const sunday = read(until(MES, ct(7, 1, 0)))
    expect(item(sunday, 'week', 'gap').text).toBe("Last week closed at 4,950.00; this week's first price was 4,960.00. Price has not traded back to last week's close.")
    // Through last week's high.
    const through = read([...MES, bar(ct(9, 10, 8), 4972.5, 5012, 4972, 5011)])
    expect(item(through, 'week', 'pwh')).toMatchObject({ state: 'Taken', text: 'Taken Wed 10:08 AM. Price is 1.00 above it now.' })
    expect(item(through, 'now', 'above').text).toBe("This week's high 5,012.00 (1.00 above).")
    // With no hourly bars there is no last week to speak of.
    const alone = read(MES, { hourly: [] })
    expect(alone.groups.find((group) => group.key === 'week')?.items.map((entry) => entry.key)).toEqual(['range', 'place', 'open'])
  })

  it('gives an opening price only from the bar of that exact minute', () => {
    expect(now.groups.find((group) => group.key === 'opens')?.items.map((entry) => [entry.label, entry.value, entry.text])).toEqual([
      ['5:00 PM open', '4,979.00', 'Where the trading day began. Price is 6.50 below it.'],
      ['Midnight open', '4,982.00', 'Midnight in New York, 11:00 PM Chicago. Price is 9.50 below it.'],
      ['8:30 AM open', '4,976.00', 'The New York stock market opens (9:30 AM there). Price is 3.50 below it.']
    ])
    expect(note(now, 'opens')).toBe('')
    // The feed often has no 11:00 PM bar: the midnight open is then left out and said to be.
    const holed = read(MES.filter((entry) => entry.t !== ct(8, 23, 0)))
    expect(holed.groups.find((group) => group.key === 'opens')?.items.map((entry) => entry.key)).toEqual(['day', 'cash'])
    expect(note(holed, 'opens')).toBe('The feed has no bar for the midnight New York open (11:00 PM Chicago) in this trading day, so it is left out, not estimated.')
    // An open that has not happened yet is neither listed nor missing.
    const night = read(until(MES, ct(9, 2, 0)))
    expect(night.groups.find((group) => group.key === 'opens')?.items.map((entry) => entry.key)).toEqual(['day', 'midnight'])
    expect(note(night, 'opens')).toBe('')
  })

  it('measures the day against the usual day, from full trading days only', () => {
    expect(item(now, 'range', 'day')).toMatchObject({ label: 'Today so far', value: '23.50 points', text: 'High 4,990.50 at 9:32 AM (New York morning), low 4,967.00 at 10:05 AM (New York morning).' })
    // Last week's five days and this week's two: (40 + 50 + 60 + 70 + 30 + 42 + 35) / 7.
    expect(item(now, 'range', 'usual')).toMatchObject({ value: '50%', text: 'The last 7 full trading days averaged 46.71 points from high to low. Today has covered 50% of that.' })
    expect(item(now, 'range', 'previous')).toMatchObject({ value: '35.00 points', text: '4,965.00 to 5,000.00.' })
    expect(item(now, 'range', 'asia')).toMatchObject({ value: '12.00 points', text: '4,974.00 to 4,986.00.' })
    expect(item(now, 'range', 'london').text).toBe('4,968.00 to 4,984.00.')
    // A holiday's short day (it stopped at noon) is not a usual day; with it there are still seven.
    const short = hourlyDay(-3, 4960, [9, 4961], [3, 4959]).filter((entry) => entry.t < ct(-3, 12))
    expect(item(read(MES, { hourly: [...short, ...HOURLY] }), 'range', 'usual').text).toContain('The last 7 full trading days averaged 46.71 points')
    // Fewer than five full days: nothing is called usual.
    const few = read(MES, { hourly: HOURLY.slice(-46) })
    expect(few.groups.find((group) => group.key === 'range')?.items.map((entry) => entry.key)).toEqual(['day', 'previous', 'asia', 'london'])
  })

  it('never reads an hourly bar from after the one-minute bars begin', () => {
    // One that starts after them is not read; the row the feed adds for the current moment is one of those.
    const wild = [...HOURLY, bar(ct(7, 9, 0), 4970, 9999, 1, 4970), bar(ct(9, 10, 7), 4972.5, 4972.5, 4972.5, 4972.5)]
    expect(read(MES, { hourly: wild })).toEqual(now)
    // Nothing later than the last bar given changes what was read at that minute.
    const then = read(until(MES, ct(9, 9, 33)))
    expect(item(then, 'levels', 'asiaHigh').text).toBe('Taken 9:31 AM. Price is 3.00 above it; the furthest was 4.50 through (4,990.50 at 9:32 AM). No five-minute close above it.')
    expect(item(then, 'range', 'day').text).toBe('High 4,990.50 at 9:32 AM (New York morning), low 4,968.00 at 1:00 AM (London session).')
    // A moment on another day is said with its day, not with "at".
    expect(item(read(until(MES, ct(8, 19, 1))), 'range', 'day').text).toBe('High 4,986.00 at 7:00 PM (Asia session), low 4,974.00 at 7:00 PM (Asia session).')
    expect(item(read(until(MES, ct(9, 1, 1))), 'range', 'day').text).toBe('High 4,986.00 Tue 7:00 PM (Asia session), low 4,968.00 at 1:00 AM (London session).')
  })

  it('holds the other index against its own levels, both through the same moment', () => {
    const other: ReadSeries = { symbol: 'MNQ', digits: 2, bars: MNQ, minutes: 5, hourly: [], changePct: 0.21 }
    const both = read(MES, { changePct: -0.13 }, other)
    const pair = both.groups.find((group) => group.key === 'pair')
    expect(pair?.title).toBe('MES and MNQ')
    expect(item(both, 'pair', 'strength').text).toBe('MES −0.13%, MNQ +0.21%: MNQ is the stronger of the two.')
    // MNQ's last five-minute bar ends at 10:05: MES's minute under its London low at 10:05 is not in the comparison.
    expect(item(both, 'pair', 'split-Asia High')).toMatchObject({ label: 'Asia High', state: 'Split', text: 'MES took its Asia High (9:31 AM); MNQ has not taken its own (17,520.00, 25.00 away).' })
    expect(item(both, 'pair', 'split-Asia Low').text).toBe('MES took its Asia Low (1:00 AM); MNQ has not taken its own (17,430.00, 65.00 away).')
    expect(item(both, 'pair', 'both').text).toBe('London High.')
    expect(item(both, 'pair', 'neither').text).toBe('PDH, PDL, London Low.')
    expect(pair?.note).toBe('Each against its own levels, both through 10:05 AM. One index taking a level the other leaves is what ICT calls an SMT divergence.')
    // Last week's high and low are compared where both reach back to it (here the other index is far above the same made-up week).
    const weeks = read(MES, {}, { ...other, hourly: HOURLY })
    expect(item(weeks, 'pair', "split-last week's high")).toMatchObject({ label: "Last week's high", text: "MNQ took its last week's high; MES has not taken its own (5,010.00, 39.00 away)." })
    expect(item(weeks, 'pair', 'neither').text).toBe("PDH, PDL, London Low, last week's low.")
    // Moving together, and nothing split (Tuesday evening, Asia still running for both): no word about a divergence.
    const same = read(MES, { changePct: 0.2 }, { ...other, bars: MNQ.slice(0, 5), changePct: 0.22 })
    expect(item(same, 'pair', 'strength').text).toBe('MES +0.20%, MNQ +0.22%: the two are moving together.')
    expect(item(same, 'pair', 'neither').text).toBe('PDH, PDL.')
    expect(note(same, 'pair')).toBe('Each against its own levels, both through 7:05 PM.')
    // Nothing held for the other index: no such part.
    expect(read(MES, {}, { ...other, bars: [] }).groups.some((group) => group.key === 'pair')).toBe(false)
  })

  it('writes itself out as plain text', () => {
    const text = readText(now)
    expect(text.split('\n')[0]).toBe('MES, Wed, Dec 9, 10:07 AM Chicago (prices delayed 10 to 15 minutes)')
    // In the evening the trading day is tomorrow's, and the line still says the day on the calendar.
    expect(readText(read(until(MES, ct(8, 19, 1)))).split('\n')[0]).toBe('MES, Tue, Dec 8, 7:00 PM Chicago (prices delayed 10 to 15 minutes)')
    expect(text).toContain('\n\nSESSION HIGHS AND LOWS\nPDH 5,000.00 [Holding]: Not taken. 27.50 above the last price; made Tue 8:30 AM.')
    expect(text).toContain('\nWeekend gap +10.00: Last week closed at 4,950.00;')
    expect(text).toContain('\n(A week runs from Sunday 5:00 PM to Friday 4:00 PM Chicago.)')
  })
})
