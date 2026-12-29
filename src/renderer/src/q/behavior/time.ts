import { CT, ctClockLabel, ctParts } from '@shared/bias/clock'
import { realStartMin } from '@shared/trades/query'
import { momentOf, tradingDayAt } from '@shared/trades/time'
import type { Entry } from '@shared/trades/types'

// Read the original wall time in the source clock exactly once. The import already
// carries an absolute timestamp. Undated notes cannot be shifted to a different day.
export function entryClock(entry: Entry, sourceZone: string) {
  const d = entry.data
  const start = realStartMin(d)
  const at = d.imported?.tIn ?? (start === null ? null : momentOf(d.day, start, sourceZone))
  return { at, day: at === null ? d.day : tradingDayAt(at, CT) }
}

export function displayTime({ day, at }: { day: string; at: number | null }) {
  if (at === null) return day + ' session'
  const date = ctParts(at).day
  return date + ' · ' + ctClockLabel(at) + ' CT' + (date === day ? '' : ' · ' + day + ' session')
}
