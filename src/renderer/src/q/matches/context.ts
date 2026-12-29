import { clockText, isDayKey } from '@shared/trades/time'
import { CT, ctParts, ctMoment, ctMinutes } from '@shared/bias/clock'

export const intervalLabel = (ms: number) =>
  ms % 3600000 === 0 ? ms / 3600000 + 'h' : ms % 60000 === 0 ? ms / 60000 + 'm' : ms / 1000 + 's'
const dateFormat = new Intl.DateTimeFormat('en-US', { timeZone: CT, year: 'numeric', month: 'short', day: 'numeric' })
export function wall(at: number, seconds = false) {
  return clockText(ctMinutes(at)) + (seconds ? ':' + String(new Date(at).getUTCSeconds()).padStart(2, '0') : '')
}
export const stamp = (at: number) => dateFormat.format(at) + ' · ' + wall(at) + ' CT'
export const localInput = (at: number) => ctParts(at).day + 'T' + wall(at)

/** Treat datetime-local as a wall time in Chicago even on a computer overseas.
 * Reject both a DST gap and the repeated hour. Neither has a unique instant. */
export function decisionTime(value: string) {
  const [date, time] = value.split('T')
  if (!date || !time || !isDayKey(date) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time))
    throw Error('Check the date and time in Chicago.')
  const [hour, minute] = time.split(':').map(Number)
  const at = ctMoment(date, hour! * 60 + minute!)
  if (localInput(at) !== value || localInput(at + 3600000) === value)
    throw Error('That time is skipped or repeated when Chicago changes clocks. Choose a different minute.')
  return at
}

export function spanLabel(start: number, end: number, step: number) {
  const seconds = step < 60_000
  const dates = dateFormat.format(start) === dateFormat.format(end)
  const first = (dates ? '' : dateFormat.format(start) + ' ') + wall(start, seconds)
  const last = (dates ? '' : dateFormat.format(end) + ' ') + wall(end, seconds)
  return intervalLabel(step) + ' · ' + first + '–' + last + ' CT'
}
