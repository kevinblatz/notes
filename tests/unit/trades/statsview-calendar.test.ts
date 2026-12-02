/**
 * The Calendar's month (trades/calendar/month.ts) and the day's review in its session log
 * (trades/day/review.ts): every figure a cell shows is query.ts `summarize` over its entries.
 */
import { describe, expect, it } from 'vitest'
import { summarize } from '@shared/trades/query'
import type { RichDoc } from '@shared/types'
import { addMonths, cellDayOf, entriesByCell, entriesOfDay, moneyStep, monthOf, moveDay, planStep, startDayOf, tintCap } from '../../../src/renderer/src/trades/calendar/month'
import { hasWords, reviewBlocks, reviewOf, withoutReview, withReview } from '../../../src/renderer/src/trades/day/review'
import { contextFor, entry, rules, trade } from './fixtures'

describe('the cell an entry is drawn in', () => {
  const at = (day: string, entryMin: number | null = null) => ({ day, entryMin, windowStartMin: null, kind: 'trade' as const })

  it('a weekday is its own cell', () => {
    expect(cellDayOf(at('2026-11-25'))).toBe('2026-11-25')
  })
  it('Saturday and Sunday before 18:00 are the Friday before; Sunday from 18:00 is Monday', () => {
    expect(cellDayOf(at('2026-11-28', 600))).toBe('2026-11-27')
    expect(cellDayOf(at('2026-11-29', 17 * 60 + 59))).toBe('2026-11-27')
    expect(cellDayOf(at('2026-11-29'))).toBe('2026-11-27')
    expect(cellDayOf(at('2026-11-29', 18 * 60))).toBe('2026-11-30')
    expect(cellDayOf({ day: '2026-11-29', entryMin: null, windowStartMin: 19 * 60, kind: 'run' })).toBe('2026-11-30')
  })
})

describe('the entries of a day page', () => {
  it('a weekday holds its cell; a weekend date set by hand holds the entries the Log heads with it', () => {
    const friday = entry('fri', { day: '2026-11-27' })
    const saturday = entry('sat', { day: '2026-11-28' })
    expect(entriesOfDay('2026-11-27', [friday, saturday]).map((item) => item.id)).toEqual(['fri', 'sat'])
    expect(entriesOfDay('2026-11-28', [friday, saturday]).map((item) => item.id)).toEqual(['sat'])
  })
})

describe('a month', () => {
  const config = contextFor([]).config
  const a = trade('a', 200, 40_000, { day: '2026-11-25', entryMin: 600, rules: rules('followed', 'followed') })
  const b = trade('b', -100, -20_000, { day: '2026-11-25', entryMin: 570, rules: rules('followed', 'broken') })
  const c = trade('c', 0, 0, { day: '2026-11-24' })
  const sunday = trade('d', 100, 10_000, { day: '2026-11-29', entryMin: 19 * 60 })
  const missed = entry('e', { day: '2026-11-23', missed: true, r: 300 })
  const all = [a, b, c, sunday, missed]
  const ctx = contextFor(all, config)
  const page = monthOf('2026-11', entriesByCell(all), ctx)

  it('has every week with a weekday in it, Monday to Friday', () => {
    expect(page.weeks.map((week) => week.days[0]!.day)).toEqual(['2026-11-02', '2026-11-09', '2026-11-16', '2026-11-23', '2026-11-30'])
    expect(page.weeks.every((week) => week.days.length === 5)).toBe(true)
    expect(page.weeks[0]!.days[0]!.inMonth).toBe(true)
    expect(page.weeks[4]!.days[1]).toMatchObject({ day: '2026-12-01', inMonth: false })
  })

  it('a cell is summarize over its entries, in the order he took them, with marks and plan dots', () => {
    const wed = page.weeks[3]!.days[2]!
    expect(wed.day).toBe('2026-11-25')
    expect(wed.entries.map((item) => item.id)).toEqual(['b', 'a'])
    expect(wed.summary).toEqual(summarize([a, b], ctx))
    expect(wed.marks.map((item) => item.mark)).toEqual(['down', 'up'])
    expect(wed.plan).toEqual(['broke', 'followed'])
  })

  it('something not taken has a mark and no plan dot; the week adds its five days', () => {
    const mon = page.weeks[3]!.days[0]!
    expect(mon.marks.map((item) => item.mark)).toEqual(['none'])
    expect(mon.plan).toEqual([])
    expect(page.weeks[3]!.summary).toEqual(summarize([missed, c, b, a], ctx))
  })

  it('Sunday evening is on Monday', () => {
    expect(page.weeks[4]!.days[0]!.entries.map((item) => item.id)).toEqual(['d'])
    expect(page.entries).toBe(5)
  })
})

describe('the tint', () => {
  it('caps at the 90th-percentile day by size, leaving out days that did not move', () => {
    expect(tintCap([])).toBe(0)
    expect(tintCap([0, 0])).toBe(0)
    expect(tintCap([100, -300, 200, 0])).toBe(300)
    const days = Array.from({ length: 20 }, (_, index) => (index + 1) * 100)
    expect(tintCap(days)).toBe(1800)
    expect(tintCap([...days, -50_000])).toBe(1900)
  })
  it('three steps each way, the cap and beyond it the deepest', () => {
    expect(moneyStep(null, 900)).toBe(0)
    expect(moneyStep(0, 900)).toBe(0)
    expect(moneyStep(100, 0)).toBe(0)
    expect(moneyStep(300, 900)).toBe(1)
    expect(moneyStep(301, 900)).toBe(2)
    expect(moneyStep(600, 900)).toBe(2)
    expect(moneyStep(601, 900)).toBe(3)
    expect(moneyStep(-5000, 900)).toBe(-3)
    expect(moneyStep(-1, 900)).toBe(-1)
  })
  it('plan in neutral steps: none answered, some, at least half, all followed', () => {
    expect(planStep([])).toBe(0)
    expect(planStep(['none', 'none'])).toBe(0)
    expect(planStep(['broke'])).toBe(0)
    expect(planStep(['broke', 'broke', 'followed'])).toBe(1)
    expect(planStep(['broke', 'followed', 'none'])).toBe(2)
    expect(planStep(['followed', 'none'])).toBe(3)
  })
})

describe('moving about', () => {
  it('months', () => {
    expect(addMonths('2026-11', 1)).toBe('2026-12')
    expect(addMonths('2026-12', 1)).toBe('2027-01')
    expect(addMonths('2026-01', -1)).toBe('2025-12')
    expect(addMonths('2026-11', -23)).toBe('2024-12')
  })
  it('days: ← → step over the weekend, ↑ ↓ a week', () => {
    expect(moveDay('2026-11-27', 'ArrowRight')).toBe('2026-11-30')
    expect(moveDay('2026-11-30', 'ArrowLeft')).toBe('2026-11-27')
    expect(moveDay('2026-11-25', 'ArrowDown')).toBe('2026-12-02')
    expect(moveDay('2026-11-25', 'ArrowUp')).toBe('2026-11-18')
  })
  it('the day the keyboard starts on: today in its month, else the first weekday', () => {
    expect(startDayOf('2026-11', '2026-11-27')).toBe('2026-11-27')
    expect(startDayOf('2026-11', '2026-11-28')).toBe('2026-11-27')
    expect(startDayOf('2026-08', '2026-11-27')).toBe('2026-08-03')
  })
})

describe('the review in the session log', () => {
  const log: RichDoc = {
    type: 'doc',
    content: [
      { type: 'paragraph', content: [{ type: 'text', text: '09:31:02 — waiting on the sweep' }] },
      { type: 'paragraph' }
    ]
  }

  it('goes at the end under "Review", only what he answered, and reads back', () => {
    const doc = withReview(log, ['Waited for the sweep.\nKept size.', '', 'Stop after two.'])
    const blocks = doc.content!
    expect(blocks[0]!.content![0]!.text).toBe('09:31:02 — waiting on the sweep')
    expect(blocks[1]).toEqual({ type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Review' }] })
    expect(blocks.filter((block) => block.type === 'heading')).toHaveLength(1)
    expect(blocks[blocks.length - 1]).toEqual({ type: 'paragraph' })
    expect(reviewOf(doc)).toEqual(['Waited for the sweep.\nKept size.', '', 'Stop after two.'])
    expect(reviewOf(log)).toBeNull()
  })

  it('saving again replaces it; what comes after it is kept', () => {
    const once = withReview(log, ['One.', 'Two.', 'Three.'])
    const later: RichDoc = { type: 'doc', content: [...once.content!.slice(0, -1), { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Evening' }] }, { type: 'paragraph', content: [{ type: 'text', text: 'after' }] }] }
    const twice = withReview(later, ['Again.', '', ''])
    expect(twice.content!.filter((block) => block.type === 'heading' && block.content![0]!.text === 'Review')).toHaveLength(1)
    expect(reviewOf(twice)).toEqual(['Again.', '', ''])
    expect(JSON.stringify(twice)).toContain('Evening')
    expect(JSON.stringify(twice)).toContain('after')
  })

  it('with nothing answered the review is taken out, and an empty one is never written', () => {
    expect(reviewBlocks(['', ' ', '\n'])).toEqual([])
    const cleared = withReview(withReview(log, ['One.', '', '']), ['', '', ''])
    expect(reviewOf(cleared)).toBeNull()
    expect(cleared.content![0]!.content![0]!.text).toBe('09:31:02 — waiting on the sweep')
  })

  it('the day page shows the log without it, and an empty log has no words', () => {
    const doc = withReview(log, ['One.', '', ''])
    expect(reviewOf(withoutReview(doc))).toBeNull()
    expect(hasWords(withoutReview(withReview({ type: 'doc', content: [{ type: 'paragraph' }] }, ['One.', '', ''])))).toBe(false)
    expect(hasWords(log)).toBe(true)
  })
})
