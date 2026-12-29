import { linksICT } from './linksICT'
import { linksPrice } from './linksPrice'
import { linksAuction } from './linksAuction'
import { linksFlow } from './linksFlow'

export type Example = { title: string; look: string; url: string }
export const sources: Record<string, Example> = { ...linksICT, ...linksPrice, ...linksAuction, ...linksFlow }
export const replayHelp = 'https://www.tradingview.com/support/solutions/43000474024-how-do-i-turn-bar-replay-on/'
export const instruments = ['MES', 'MNQ', 'ES', 'NQ'] as const
export function tv(symbol: (typeof instruments)[number], minutes: 5 | 15 | 60) {
  return 'https://www.tradingview.com/chart/?symbol=' + encodeURIComponent('CME_MINI:' + symbol + '1') + '%21&interval=' + minutes
}

export const path = [
  {
    id: 'higher',
    title: 'Read the bigger move',
    minutes: 60,
    task: 'Start before the cash open. On the hourly chart, mark the last clear high and low and the previous regular session’s extremes. Which side has already been tested? Write down the closest untouched level on each side.',
    question: 'What would make you drop your first read?'
  },
  {
    id: 'draw',
    title: 'Choose two possible destinations',
    minutes: 15,
    task: 'On 15 minutes, mark the nearest untested swing above and below. Measure the distance to both in points. Check for yesterday’s high or low, a gap or a busy price between you and either level. Give one reason each could be reached first.',
    question: 'Which level is more plausible and what would contradict that? “Unclear” is a valid answer.'
  },
  {
    id: 'acceptance',
    title: 'Watch a level get tested',
    minutes: 15,
    task: 'Move forward to the first attempt to leave the range. Compare the wick with the close. Use one fixed test, such as two consecutive closes outside the range. Mark where a return inside would change your view.',
    question: 'Did price stay beyond the level, reject it, or leave you waiting for another close?'
  },
  {
    id: 'sweep',
    title: 'Separate a sweep from a breakout',
    minutes: 5,
    task: 'On the five-minute chart, find the first move past a prior extreme. Mark the close relative to the old level. Track the next two bars and check for a failed reclaim or a sustained break.',
    question: 'Which closed bar changed your view? A wick alone does not tell you where stops were.'
  },
  {
    id: 'structure',
    title: 'Decide what earns an entry',
    minutes: 5,
    task: 'Pause before the move resolves. Mark the swing a candle would need to close beyond, the level that would invalidate the idea, and your destination. Compare the next open with waiting for a retest. For each, measure distance to the destination divided by distance to invalidation.',
    question: 'If confirmation arrived late, how much room was left? What is your reason to pass?'
  },
  {
    id: 'review',
    title: 'Separate direction from timing',
    minutes: 5,
    task: 'Advance one candle at a time. Record which destination was touched first and whether your trigger came before it. If both were touched on the same bar, check a lower timeframe or leave the order unknown. Include the days you would have passed.',
    question: 'Was your read wrong, was the trigger missing or late, or did the plan hold and still lose?'
  }
] as const
