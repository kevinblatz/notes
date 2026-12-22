/**
 * Times: the sessions, killzones and macros with their hours on the journal's clock (the clock
 * itself is "My clock" under You: DAY.md 5.11). A window may cross midnight. Sessions are used
 * when the words name none; killzones and macros are always worked out from the time. "Reset to
 * the starting times" asks first, and puts the starting windows back at their New York hours as
 * they read on his clock.
 *
 * Last, "Notes around a trade": how long before the entry and after the exit what he writes in his
 * notes counts with the trade (shared/trades/notesAround.ts), 30 minutes each side until he changes it.
 */
import { Plus, X } from 'lucide-react'
import { useMemo } from 'react'
import { DEFAULT_WINDOWS } from '@shared/trades/defaults'
import { NOTES_AROUND_CHOICES, notesAroundOf, type NotesAround } from '@shared/trades/notesAround'
import { shiftWindows } from '@shared/trades/time'
import type { TimeWindow, WindowKind } from '@shared/trades/types'
import { IconButton } from '../../components/ui'
import { newId } from '../../lib/ids'
import { appNow } from '../../state/store'
import { openSetup } from '../actions'
import { zoneName } from '../format'
import { useAllEntries, useConfig } from '../select'
import { ClockField } from '../ui/fields'
import { isStartingTimes, oneLine, resetWindows, sessionsInUse, WINDOW_KINDS, WINDOW_NAMES, windowLength, withNewWindow, withoutWindow, withWindow } from './model'
import { change } from './save'
import { MenuSelect, ResetLine, SectionHead, SetupText } from './parts'

function lengthText(minutes: number): string {
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  return hours === 0 ? `${rest} min` : rest === 0 ? `${hours} h` : `${hours} h ${rest} min`
}

/** The clock these hours are on, said once, with the way to change it (it lives under You). */
function ClockNote() {
  const zone = useConfig().profile.timeZone
  return (
    <p className="setup-help setup-clock-note" data-testid="setup-times-clock">
      These hours are on your clock, {zoneName(zone)} time.{' '}
      <button type="button" className="link-button" onClick={() => openSetup('you')}>
        Change my clock
      </button>
    </p>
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

const minutesText = (minutes: number): string => (minutes === 0 ? 'None' : minutes < 60 ? `${minutes} min` : lengthText(minutes))

/**
 * How long before the entry and after the exit his notes count with a trade: on its page and in Q's
 * review drafts. Similar setups reads his market reads written before the entry since the session
 * before closed, whatever this is (q/notes/collect.ts `readsBefore`).
 */
function NotesAroundTrade() {
  const setting = notesAroundOf(useConfig().profile)
  const set = (patch: Partial<NotesAround>): void => void change((config) => ({ ...config, profile: { ...config.profile, notesAround: { ...notesAroundOf(config.profile), ...patch } } }))
  const options = NOTES_AROUND_CHOICES.map((value) => ({ value, label: minutesText(value) }))
  return (
    <div className="setup-block" role="group" aria-labelledby="setup-notes-around-label" data-testid="setup-notes-around">
      <span className="setup-label" id="setup-notes-around-label">
        Notes around a trade
      </span>
      <div className="setup-pairs">
        <span className="setup-pair">
          <MenuSelect value={setting.beforeMin} options={options} label="Notes before the entry" testId="setup-notes-before" onChange={(beforeMin) => set({ beforeMin })} />
          <span className="setup-pair-unit">before the entry</span>
        </span>
        <span className="setup-pair">
          <MenuSelect value={setting.afterMin} options={options} label="Notes after the exit" testId="setup-notes-after" onChange={(afterMin) => set({ afterMin })} />
          <span className="setup-pair-unit">after the exit</span>
        </span>
      </div>
      <p className="setup-help">
        What you write in your notes from this long before a trade’s entry to this long after its exit shows on the trade’s page and goes into Q’s review drafts. Similar setups has a stretch of
        its own, whatever you set here: your market reads from the last session’s close (4 PM CT) up to the entry. Only notes with the q switch on.
      </p>
    </div>
  )
}

export function TimesSection() {
  const config = useConfig()
  const entries = useAllEntries()
  const inUse = useMemo(() => sessionsInUse(entries), [entries])
  const zone = config.profile.timeZone
  // The starting windows are New York's: on another clock they start at the same moments of the day.
  const starting = useMemo(() => shiftWindows(DEFAULT_WINDOWS, 'America/New_York', zone, appNow()), [zone])
  return (
    <section className="setup-section" aria-labelledby="setup-times-title" data-testid="setup-times">
      <SectionHead id="setup-times-title" title="Times">
        The stretches of the day you trade by. A session is used when your words name none; killzones and macros are worked out from the time.
      </SectionHead>
      <ClockNote />
      {WINDOW_KINDS.map((kind) => (
        <WindowGroup key={kind} kind={kind} windows={config.windows.filter((window) => window.kind === kind)} inUse={inUse} />
      ))}
      <ResetLine
        label="Reset to the starting times"
        disabled={isStartingTimes(config.windows, starting)}
        question="Put the starting sessions, killzones and macros back with their first hours? A session of yours that an entry names stays. Your clock stays as it is."
        testId="setup-times-reset"
        onReset={() => void change((now) => ({ ...now, windows: resetWindows(now.windows, starting, sessionsInUse(entries)) }))}
      />
      <NotesAroundTrade />
    </section>
  )
}
