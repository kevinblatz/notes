import { lessons, type Bar, type LessonKey } from './practice'

export type Tape = LessonKey
export const tapeKeys = Object.keys(lessons) as Tape[]
const minuteOfDay = (at: number) => {
  const { hour, minute } = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Chicago', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      .formatToParts(at)
      .map((p) => [p.type, Number(p.value)])
  )
  return hour! * 60 + minute!
}

/** One made-up practice session. Its prices are drawn by practice.ts and say nothing about any market. */
export function exercise(key: Tape) {
  const lesson = lessons[key]
  const flow = lesson.bars.some((b) => b[6] !== undefined)
  return {
    flow,
    bars: lesson.bars,
    title: lesson.title,
    first: lesson.start,
    /** Chicago minutes of the first bar. */
    start: minuteOfDay(lesson.start),
    zone: 'Chicago',
    method:
      'Made-up practice bars, not market data. ' +
      lesson.look +
      ' Each bar is five minutes and its time marks the open, in Chicago time.' +
      (flow
        ? ' Volume at price uses one-point rows. TPO counts one visit per row per bar. Delta is buyers lifting offers minus sellers hitting bids.'
        : ' No bid, ask or volume at price is drawn for these candles.')
  }
}

export function clock(minutes: number): string {
  return [Math.floor(minutes / 60), minutes % 60].map((n) => String(n).padStart(2, '0')).join(':')
}

export function profile(bars: Bar[]) {
  const map = new Map<number, { price: number; volume: number; visits: number; buy: number }>()
  for (const bar of bars) {
    for (const [price, volume, buy] of bar[6] ?? []) {
      const row = map.get(price) ?? { price, volume: 0, visits: 0, buy: 0 }
      row.volume += volume
      row.buy += buy
      row.visits++
      map.set(price, row)
    }
  }
  return [...map.values()].sort((a, b) => a.price - b.price)
}
