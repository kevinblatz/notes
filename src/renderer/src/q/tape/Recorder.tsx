import { useState } from 'react'
import { CalendarClock, ChevronDown, FolderOpen, MonitorPlay, RefreshCw, Settings2, Square, Video, X } from 'lucide-react'
import type { ReplaySource } from '@shared/qReplay'
import { MAC } from '../../lib/platform'
import { busy, chooseSource, endCapture, moveFolder, setPrefs, startCapture, useTape, withProblem } from './controller'
import { bytes, duration, gib } from './timeline'
import { quality, rateLabel, scheduleLabel, schedulePresets, type RecorderPrefs } from './preferences'

function SelectWindow({ close }: { close: () => void }) {
  const [sources, list] = useState<ReplaySource[] | null>(null)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  async function refresh() {
    setPending(true)
    try {
      const available = await window.qReplay.sources()
      list(available)
      setError('')
    } catch (e) {
      setError(withProblem(e))
    } finally {
      setPending(false)
    }
  }
  return (
    <div className="qt-picker">
      <div className="qt-row">
        <b>Choose one window</b>
        <div className="qt-space" />
        <button className="qt-action" onClick={close} aria-label="Close window picker">
          <X size={14} />
        </button>
      </div>
      <p>
        Open TradingView in a dedicated window first. Q records the whole window including browser tabs, alerts and pop-ups. It
        never records audio or switches to a monitor.
      </p>
      <button className="qt-action" disabled={pending} onClick={() => void refresh()}>
        <RefreshCw size={15} />
        {pending ? 'Looking…' : sources ? 'Check again' : 'Find TradingView windows'}
      </button>
      {sources?.length === 0 && <small>No matching window. Keep your chart visible with TradingView in the title.</small>}
      {error && (
        <p className="qt-warning" role="alert">
          {error}
        </p>
      )}
      {sources && (
        <div className="qt-choices">
          {sources.map((s) => (
            <button
              key={s.id}
              disabled={pending}
              onClick={async () => {
                setPending(true)
                await chooseSource(s)
                close()
              }}
            >
              {s.thumbnail && <img alt="Window preview" src={s.thumbnail} />}
              <span>{s.title}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

function NumberBox({
  label,
  value,
  min,
  max,
  apply
}: {
  label: string
  value: number
  min: number
  max: number
  apply: (n: number) => void
}) {
  return (
    <label>
      {label}
      <input
        type="number"
        key={value}
        min={min}
        max={max}
        defaultValue={value}
        onBlur={(e) => {
          const v = e.target.valueAsNumber
          if (Number.isInteger(v) && v >= min && v <= max) apply(v)
          else e.target.value = String(value)
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur()
        }}
      />
    </label>
  )
}

export function Recorder() {
  const {
    source,
    phase,
    problem,
    message,
    warning,
    test,
    quality: observed,
    info,
    format,
    prefs,
    seconds,
    bytes: written,
    updating,
    scheduled
  } = useTape()
  const [picker, pick] = useState(false)
  const [advanced, expand] = useState(false)
  const recording = busy(phase)
  const locked = recording || updating || scheduled
  const label =
    phase === 'armed'
      ? 'Waiting for session hours'
      : phase === 'starting'
        ? 'Opening the chart'
        : phase === 'stopping'
          ? 'Saving video'
          : phase === 'recording'
            ? test
              ? 'Capture test'
              : 'Recording'
            : 'Recorder off'
  const short = prefs.zone === 'America/New_York' ? 'ET' : prefs.zone === 'America/Chicago' ? 'CT · Chicago' : 'local'
  const enough = info ? info.freeBytes > gib && info.usedBytes < prefs.quota * gib : true
  const invalidHours = prefs.from === prefs.to
  return (
    <section className="qt-card qt-recorder" aria-label="Recording controls">
      <div className="qt-row qt-wrap">
        <div className="qt-rec-status" data-active={phase === 'recording'}>
          <i />
          <b>{label}</b>
          {recording && <time>{duration(1000 * seconds)}</time>}
        </div>
        <div className="qt-space" />
        {scheduled || recording ? (
          <button className="qt-action qt-red" disabled={phase === 'stopping'} onClick={() => void endCapture()}>
            <Square size={12} fill="currentColor" />
            {phase === 'armed' ? 'Disarm' : 'Stop'}
          </button>
        ) : source ? (
          <button className="qt-action qt-primary" disabled={locked || !enough} onClick={() => void startCapture('now')}>
            <Video size={15} />
            Record now
          </button>
        ) : (
          <button className="qt-action qt-primary" disabled={locked} onClick={() => pick((x) => !x)}>
            <MonitorPlay size={16} />
            Choose chart
          </button>
        )}
        <button
          className="qt-action"
          aria-expanded={advanced}
          aria-label="Recording settings"
          title="Recording settings"
          onClick={() => expand((v) => !v)}
        >
          <Settings2 size={16} />
        </button>
      </div>
      {!source && !picker && <p>Choose your chart after each launch. Record now runs until you stop or quit the app.</p>}
      {picker && <SelectWindow close={() => pick(false)} />}
      {source && !picker && (
        <div className="qt-row">
          <span className="qt-window" title={source.title}>
            {source.title}
          </span>
          <div className="qt-space" />
          {!locked && (
            <>
              <button className="qt-link" onClick={() => pick(true)}>
                Change
              </button>
              <button className="qt-link" onClick={() => void chooseSource()} aria-label="Clear source">
                <X size={15} />
              </button>
            </>
          )}
        </div>
      )}
      {!picker && (!recording || scheduled) && (
        <div className="qt-row qt-wrap">
          {source && !scheduled && (
            <button
              className="qt-action"
              onClick={() => void startCapture('schedule')}
              disabled={locked || !enough || invalidHours}
            >
              <CalendarClock size={15} />
              Enable schedule
            </button>
          )}
          <button className="qt-link" onClick={() => expand(true)}>
            {scheduled ? 'Schedule on' : 'Schedule off'} · {scheduleLabel(prefs)}
            <ChevronDown size={14} />
          </button>
        </div>
      )}
      {!picker && !recording && invalidHours && (
        <p className="qt-warning">Choose different start and stop times to enable scheduling.</p>
      )}
      {source && !picker && !recording && !invalidHours && (
        <small>
          {scheduled
            ? 'Q will start and stop at these times while the app is open. Keep the selected window on TradingView.'
            : 'Enable the schedule to record during these hours, starting immediately if you’re already inside them. Record now runs until you stop or quit.'}
        </small>
      )}
      {recording && (
        <>
          <p>
            Silent video · {observed || 'Checking frames'} · {format} · {bytes(written)}
          </p>
          <small>
            {phase === 'stopping'
              ? 'Finishing the current video file.'
              : scheduled
                ? 'Stops at ' + prefs.to + ' ' + short + '. Stop also disables the schedule.'
                : test
                  ? 'The test stops automatically after 12 seconds.'
                  : 'Recording continues in the background until you stop or quit.'}{' '}
            {phase !== 'stopping' && `Stop here or from the ${MAC ? 'menu bar' : 'system tray'}.`}
          </small>
        </>
      )}
      <p className="qt-retention">
        Q saves the whole recording, even when you’re just watching. It stays on this computer until you approve a trim or delete
        it.
      </p>
      {!!warning && (
        <p role="status" className="qt-warning">
          {warning}
        </p>
      )}
      {!!problem && (
        <div role="alert" className="qt-warning qt-row">
          <span>{problem}</span>
          {phase === 'error' && (
            <button className="qt-link" onClick={() => useTape.setState({ phase: 'idle', problem: '' })}>
              Dismiss
            </button>
          )}
        </div>
      )}
      {!!message && <p role="status">{message}</p>}
      {!enough && (
        <p className="qt-warning">Check your limit and keep at least 1 GB free. Q stops before it overwrites any footage.</p>
      )}
      {advanced && (
        <div className="qt-advanced">
          <div className="qt-row">
            <b>Video and schedule</b>
            <div className="qt-space" />
            <button className="qt-action" disabled={locked || !source || !enough} onClick={() => void startCapture('test')}>
              Record 12s test
            </button>
          </div>
          <div className="qt-row qt-wrap qt-presets" role="group" aria-label="Chicago schedule presets">
            {schedulePresets.map(({ label, value }) => (
              <button
                key={label}
                type="button"
                className="qt-action"
                aria-pressed={
                  prefs.from === value.from && prefs.to === value.to && prefs.zone === value.zone && prefs.days === value.days
                }
                disabled={locked}
                onClick={() => setPrefs(value)}
              >
                {label}
              </button>
            ))}
          </div>
          <small>
            {locked
              ? 'Stop or disarm to edit.'
              : 'Presets save weekday hours in Chicago. To start, choose a chart and select Enable schedule.'}
          </small>
          <fieldset disabled={locked} className="qt-fields">
            <label>
              Resolution
              <select value={prefs.quality} onChange={(e) => setPrefs({ quality: e.target.value as RecorderPrefs['quality'] })}>
                {Object.entries(quality).map(([id, s]) => (
                  <option key={id} value={id}>
                    {s.label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Frame cap
              <select value={prefs.fps} onChange={(e) => setPrefs({ fps: Number(e.target.value) as RecorderPrefs['fps'] })}>
                {[10, 15, 24].map((rate) => (
                  <option key={rate} value={rate}>
                    {rate} fps
                  </option>
                ))}
              </select>
            </label>
            <label>
              WebM codec
              <select value={prefs.codec} onChange={(e) => setPrefs({ codec: e.target.value as RecorderPrefs['codec'] })}>
                <option value="auto">Auto</option>
                <option value="vp8">VP8</option>
                <option value="vp9">VP9</option>
                <option value="h264">H.264</option>
              </select>
            </label>
            <label>
              Start
              <input
                type="time"
                value={prefs.from}
                onChange={(e) => {
                  if (e.target.value) setPrefs({ from: e.target.value })
                }}
              />
            </label>
            <label>
              Stop
              <input
                type="time"
                value={prefs.to}
                onChange={(e) => {
                  if (e.target.value) setPrefs({ to: e.target.value })
                }}
              />
            </label>
            <label>
              Clock for replay and recording
              <select value={prefs.zone} onChange={(e) => setPrefs({ zone: e.target.value as RecorderPrefs['zone'] })}>
                <option value="America/Chicago">Chicago • CT</option>
                <option value="America/New_York">New York • ET</option>
                <option value="local">Computer</option>
              </select>
            </label>
            <label>
              Start days
              <select value={prefs.days} onChange={(e) => setPrefs({ days: e.target.value as RecorderPrefs['days'] })}>
                <option value="weekdays">Mon–Fri</option>
                <option value="all">Every day</option>
              </select>
            </label>
            <NumberBox label="Before entry · min" value={prefs.before} min={1} max={30} apply={(v) => setPrefs({ before: v })} />
            <NumberBox label="After exit · min" value={prefs.after} min={1} max={30} apply={(v) => setPrefs({ after: v })} />
          </fieldset>
          <small>
            {rateLabel(prefs)}. Q prefers an efficient encoder if your hardware supports it. Actual size and frame rate vary by
            source.
          </small>
          <b>Local storage</b>
          {info && (
            <>
              <div className="qt-row qt-wrap">
                <span>{bytes(info.usedBytes)} recorded</span>
                <div className="qt-space" />
                <span>{bytes(info.freeBytes)} free</span>
              </div>
              <progress aria-label="Recording storage used" max={prefs.quota * gib} value={info.usedBytes} />
            </>
          )}
          <fieldset className="qt-fields" disabled={locked}>
            <NumberBox label="Limit · GB" value={prefs.quota} min={1} max={4096} apply={(v) => setPrefs({ quota: v })} />
            <label>
              After trim approval
              <select
                value={prefs.keepDays}
                onChange={(e) => setPrefs({ keepDays: Number(e.target.value) as RecorderPrefs['keepDays'] })}
              >
                <option value="0">Trim now</option>
                {[2, 7, 30].map((n) => (
                  <option value={n} key={n}>
                    Wait {n} days
                  </option>
                ))}
              </select>
            </label>
          </fieldset>
          <p>
            Only approved spare footage can be trimmed. Choosing a delay schedules cleanup for the next idle period after it
            expires. Select Trim now to pause pending jobs.
          </p>
          <small className="qt-path">{info?.folder}</small>
          <div className="qt-row qt-wrap">
            <button
              className="qt-action"
              onClick={() => void window.qReplay.reveal().catch((e) => useTape.setState({ problem: withProblem(e) }))}
            >
              <FolderOpen size={14} />
              Open folder
            </button>
            <button className="qt-action" disabled={locked} onClick={() => void moveFolder()}>
              Choose drive or folder
            </button>
            <button className="qt-link" disabled={locked} onClick={() => void moveFolder(true)}>
              Default
            </button>
          </div>
          <small>
            Changing folders switches the active archive and leaves earlier files where they are. Back up video separately from
            your journal.
          </small>
        </div>
      )}
    </section>
  )
}
