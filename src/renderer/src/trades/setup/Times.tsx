/**
 * Times: the journal's clock (its time zone: the times he types are read on it, and the trading
 * day turns over at 18:00 on it), then the sessions, killzones and macros with their hours on
 * that clock. A window may cross midnight. Sessions are used when the words name none; killzones
 * and macros are always worked out from the time. "Reset to the starting times" asks first.
 */
import { ChevronDown, Plus, X } from 'lucide-react'
import { useMemo, useRef, useState } from 'react'
import { DEFAULT_WINDOWS } from '@shared/trades/defaults'
import { journalClock } from '@shared/trades/time'
import type { TimeWindow, WindowKind } from '@shared/trades/types'
import { IconButton } from '../../components/ui'
import { newId } from '../../lib/ids'
import { appNow } from '../../state/store'
import { clock } from '../format'
import { useAllEntries, useConfig } from '../select'
import { ClockField } from '../ui/fields'
import { Picker, type PickerOption } from '../ui/Picker'
import { isStartingTimes, knownZones, oneLine, resetWindows, sessionsInUse, WINDOW_KINDS, WINDOW_NAMES, windowLength, withNewWindow, withoutWindow, withWindow, zonePlace, zoneRegion } from './model'
import { change } from './save'
import { ResetLine, SectionHead, SetupText } from './parts'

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

function lengthText(minutes: number): string {
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  return hours === 0 ? `${rest} min` : rest === 0 ? `${hours} h` : `${hours} h ${rest} min`
}

function ZoneChoice() {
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
  return (
    <div className="setup-zone" data-testid="setup-zone">
      <div className="setup-zone-line">
        <span className="setup-label" id="setup-zone-label">
          Time zone
        </span>
        <button ref={button} type="button" className="setup-zone-button" aria-haspopup="dialog" aria-expanded={open} aria-labelledby="setup-zone-label setup-zone-value" onClick={() => setOpen(!open)} data-testid="setup-zone-button">
          <span id="setup-zone-value">{zonePlace(zone)}</span>
          <span className="setup-zone-hint">{[zoneRegion(zone), offsetOf(zone, now)].filter(Boolean).join(' · ')}</span>
          <ChevronDown size={13} aria-hidden="true" />
        </button>
      </div>
      <p className="setup-help" data-testid="setup-zone-help">
        The times you type, like 942, are read on this clock, and each trading day turns over at 18:00 on it. It is <span className="num">{clock(there.minutes)}</span> there now.
      </p>
      <Picker
        anchor={button.current}
        open={open}
        onClose={() => setOpen(false)}
        label="Time zone"
        options={options}
        selected={[zone]}
        lead={0}
        onChange={(ids) => {
          setOpen(false)
          button.current?.focus()
          const id = ids[0]
          if (id && id !== zone) void change((config) => ({ ...config, profile: { ...config.profile, timeZone: id } }))
        }}
      />
    </div>
  )
}

function WindowRow({ window, removable }: { window: TimeWindow; removable: boolean }) {
  const set = (patch: Partial<TimeWindow>): void => void change((config) => withWindow(config, window.id, patch))
  const name = window.name || `this ${WINDOW_NAMES[window.kind].one}`
  const crosses = window.startMin > window.endMin
  return (
    <div className="setup-row setup-window" data-testid="setup-window" data-id={window.id}>
      <SetupText className="setup-window-name" value={window.name} label={`Name of ${name}`} required tidy={oneLine} testId="setup-window-name" onCommit={(text) => set({ name: oneLine(text) })} />
      <span className="setup-window-hours">
        <ClockField value={window.startMin} label={`${name} from`} className="setup-clock" testId="setup-window-from" onCommit={(start) => start !== null && start !== window.endMin && set({ startMin: start })} />
        <span className="setup-to" aria-hidden="true">
          to
        </span>
        <ClockField value={window.endMin} label={`${name} to`} className="setup-clock" testId="setup-window-to" onCommit={(end) => end !== null && end !== window.startMin && set({ endMin: end })} />
        <span className={`setup-meta num setup-window-length${crosses ? ' is-crossing' : ''}`}>
          {lengthText(windowLength(window))}
          {crosses ? ', past midnight' : ''}
        </span>
      </span>
      <span className="setup-row-end">
        {removable ? (
          <IconButton label={`Remove ${name}`} data-testid="setup-window-remove" onClick={() => void change((config) => withoutWindow(config, window.id))}>
            <X size={14} />
          </IconButton>
        ) : null}
      </span>
    </div>
  )
}

function WindowGroup({ kind, windows, inUse }: { kind: WindowKind; windows: TimeWindow[]; inUse: ReadonlySet<string> }) {
  const names = WINDOW_NAMES[kind]
  return (
    <div className="setup-windows" data-testid="setup-windows" data-kind={kind}>
      <h3 className="setup-subhead">{names.title}</h3>
      {windows.length === 0 ? <p className="setup-empty is-inline">No {names.title.toLowerCase()}.</p> : null}
      <div className="setup-rows">
        {windows.map((window) => (
          <WindowRow key={window.id} window={window} removable={!(kind === 'session' && inUse.has(window.id))} />
        ))}
      </div>
      <button type="button" className="ghost-button setup-quiet-button" data-testid={`setup-add-${kind}`} onClick={() => void change((config) => withNewWindow(config, newId(), kind))}>
        <Plus size={13} aria-hidden="true" />
        Add a {names.one}
      </button>
    </div>
  )
}

export function TimesSection() {
  const config = useConfig()
  const entries = useAllEntries()
  const inUse = useMemo(() => sessionsInUse(entries), [entries])
  return (
    <section className="setup-section" aria-labelledby="setup-times-title" data-testid="setup-times">
      <SectionHead id="setup-times-title" title="Times">
        The journal’s clock, and the stretches of it you trade by. A session is used when your words name none; killzones and macros are worked out from the time.
      </SectionHead>
      <ZoneChoice />
      {WINDOW_KINDS.map((kind) => (
        <WindowGroup key={kind} kind={kind} windows={config.windows.filter((window) => window.kind === kind)} inUse={inUse} />
      ))}
      <ResetLine
        label="Reset to the starting times"
        disabled={isStartingTimes(config.windows, DEFAULT_WINDOWS)}
        question="Put the starting sessions, killzones and macros back with their first hours? A session of yours that an entry names stays. The time zone stays as it is."
        testId="setup-times-reset"
        onReset={() => void change((now) => ({ ...now, windows: resetWindows(now.windows, DEFAULT_WINDOWS, sessionsInUse(entries)) }))}
      />
    </section>
  )
}
