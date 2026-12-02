/**
 * "My clock" (DAY.md 5.11): the journal's clock is the clock of his chart. Choosing another zone,
 * or "Use this computer's clock", goes through the shell's `switchClock`: the sessions, killzones
 * and macros move so they stay at their New York hours, trades a file supplied get their times on
 * the new clock, and what he typed stays as typed. One Undo takes all of it back.
 */
import { ChevronDown } from 'lucide-react'
import { useMemo, useRef, useState } from 'react'
import { computerZone, journalClock, sameClock } from '@shared/trades/time'
import { appNow } from '../../state/store'
import { switchClock } from '../actions'
import { clock, zoneName } from '../format'
import { useConfig } from '../select'
import { Picker, type PickerOption } from '../ui/Picker'
import { knownZones, zonePlace, zoneRegion } from './model'
import { track } from './save'

/** "UTC−5" for a zone now (daylight saving included); '' when the runtime cannot say. */
function offsetOf(zone: string, at: number): string {
  try {
    const part = new Intl.DateTimeFormat('en-US', { timeZone: zone, timeZoneName: 'shortOffset' }).formatToParts(at).find((each) => each.type === 'timeZoneName')
    return (part?.value ?? '').replace('GMT', 'UTC').replace('-', '−') || 'UTC'
  } catch {
    return ''
  }
}

function supportedZones(): string[] {
  try {
    return Intl.supportedValuesOf('timeZone')
  } catch {
    return []
  }
}

export function MyClock() {
  const zone = useConfig().profile.timeZone
  const [open, setOpen] = useState(false)
  const button = useRef<HTMLButtonElement>(null)
  const now = appNow()
  // Worked out when the list is opened, not on every render of the sheet.
  const options = useMemo<PickerOption[]>(
    () => (open ? knownZones(supportedZones(), zone).map((id) => ({ id, label: zonePlace(id), hint: [zoneRegion(id), offsetOf(id, now)].filter(Boolean).join(' · ') })) : []),
    [open, zone]
  )
  const there = journalClock(now, zone)
  const computer = computerZone()
  const differs = computer !== null && !sameClock(zone, computer, now)
  const change = (next: string): void => void track(switchClock(next))
  return (
    <div className="setup-block setup-zone" data-testid="setup-zone">
      <span className="setup-label" id="setup-zone-label">
        My clock
      </span>
      <div className="setup-zone-line">
        <button ref={button} type="button" className="setup-zone-button" aria-haspopup="dialog" aria-expanded={open} aria-labelledby="setup-zone-label setup-zone-value" onClick={() => setOpen(!open)} data-testid="setup-zone-button">
          <span id="setup-zone-value">{zonePlace(zone)}</span>
          <span className="setup-zone-hint">{[zoneRegion(zone), offsetOf(zone, now)].filter(Boolean).join(' · ')}</span>
          <ChevronDown size={13} aria-hidden="true" />
        </button>
        {differs ? (
          <button type="button" className="ghost-button setup-quiet-button" onClick={() => change(computer)} data-testid="setup-zone-computer">
            Use this computer’s clock ({zoneName(computer)})
          </button>
        ) : null}
      </div>
      <p className="setup-help" data-testid="setup-zone-help">
        Every time in the journal is on this clock, the one your chart shows. It is <span className="num">{clock(there.minutes)}</span> there now. When you change it, sessions and killzones keep their New York hours.
      </p>
      <Picker
        anchor={button.current}
        open={open}
        onClose={() => setOpen(false)}
        label="My clock"
        options={options}
        selected={[zone]}
        lead={0}
        onChange={(ids) => {
          setOpen(false)
          button.current?.focus()
          const id = ids[0]
          if (id && id !== zone) change(id)
        }}
      />
    </div>
  )
}
