/**
 * A trade told after 5 PM Chicago, when the next trading day is already open: "took a long at 9:35"
 * is the day behind him, never a time that has not come yet. The same for Q, for "log ..." and for
 * the quick box, which reads through the same step. Every line, price and time here is made up.
 */
import { expect, it } from 'vitest'
import { toTrades } from '../../src/renderer/src/q/capture/tells'
import { prepareThought } from '../../src/renderer/src/q/capture/thought'
import { planQuickReading } from '../../src/renderer/src/trades/box/reading'
import { newEntryData } from '../../src/shared/trades/reader/apply'
import { chicago, speller } from './ask-made'

const config = chicago()
/** 6:10 PM Chicago on Thursday 10 December, and on Sunday 13 December. */
const THURSDAY = Date.UTC(2026, 11, 11, 0, 10)
const SUNDAY = Date.UTC(2026, 11, 14, 0, 10)
const AT_WORK = Date.UTC(2026, 11, 10, 16, 10)

const days = (line: string, now: number): Array<string | undefined> => {
  const typed = { ...newEntryData(now, config), draft: false, rawText: line }
  return [toTrades(line, [], config, 'eval', now, speller)?.day, prepareThought(line, now, config, speller).data.day, planQuickReading({ id: 'one', data: typed }, config, [], speller).data.day]
}

it('a time of the day still to come is one of the day behind him', () => {
  expect(days('took a long mes at 9:35, stopped', THURSDAY)).toEqual(['2026-12-10', '2026-12-10', '2026-12-10'])
  expect(days('took a long mes at 9:35, stopped', SUNDAY)).toEqual(['2026-12-11', '2026-12-11', '2026-12-11'])
})

it('one of the evening session is the new trading day’s, and by day nothing changes', () => {
  expect(days('took a long mes at 5:45pm, stopped', THURSDAY)).toEqual(['2026-12-11', '2026-12-11', '2026-12-11'])
  expect(days('took a long mes at 9:35, stopped', AT_WORK)).toEqual(['2026-12-10', '2026-12-10', '2026-12-10'])
})

it('a day he names is that day', () => {
  expect(days('yesterday i took a long mes at 9:35, stopped', THURSDAY)[0]).toBe('2026-12-09')
})
