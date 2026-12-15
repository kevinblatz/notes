import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import { Check, Download, Upload } from 'lucide-react'
import { isDayKey } from '@shared/trades/time'
import { appNow } from '../../state/store'
import type { Entry } from '@shared/trades/types'
import {
  CHECKIN_KEY,
  changeCheckins,
  dayKey,
  decodeCheckins,
  readCheckins,
  emptyCheckins,
  mergeBackup,
  moods,
  moveTradeCheckin,
  setCheckin,
  tradeKey,
  type Checkins,
  type DayNote,
  type TradeNote
} from './checkins'

type Change = (next: Checkins) => void
type Save = (apply: Change) => boolean
type EditorProps = { notes: Checkins; save: Save }
const levels = [1, 2, 3, 4, 5]
function Choice<T extends string>({
  label,
  options,
  value,
  choose
}: {
  label: string
  options: readonly T[]
  value?: T
  choose: (value: T | undefined) => void
}) {
  return (
    <label>
      {label}
      <select aria-label={label} value={value ?? ''} onChange={(e) => choose((e.target.value || undefined) as T | undefined)}>
        <option value="">Unmarked</option>
        {options.map((option) => (
          <option key={option} value={option}>
            {option[0]?.toUpperCase()}
            {option.slice(1)}
          </option>
        ))}
      </select>
    </label>
  )
}
export function TradeEditor({ notes, entry, save, close }: { entry: Entry; close: () => void } & EditorProps) {
  const id = tradeKey(entry)
  const [draft, edit] = useState<Omit<TradeNote, 'at'>>(notes.trades[id] ?? {})
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (save((next) => setCheckin(next.trades, id, { ...draft, at: appNow() }))) close()
  }
  return (
    <form className="qbh-form" onSubmit={submit}>
      <div className="qbh-wide">
        <strong>Confidence going in</strong>
        <div className="qbh-scale" role="group" aria-label="Confidence">
          <span>Low</span>
          {levels.map((n) => (
            <button
              type="button"
              key={n}
              aria-label={'Confidence ' + n + ' of 5'}
              aria-pressed={draft.confidence === n}
              onClick={() => edit({ ...draft, confidence: draft.confidence === n ? undefined : n })}
            >
              {n}
            </button>
          ))}
          <span>High</span>
        </div>
      </div>
      <Choice label="Feeling" value={draft.feeling} options={moods} choose={(feeling) => edit({ ...draft, feeling })} />
      <Choice
        label="Entry"
        value={draft.timing}
        options={['early', 'on plan', 'late'] as const}
        choose={(timing) => edit({ ...draft, timing })}
      />
      <Choice
        label="Exit"
        value={draft.exit}
        options={['cut early', 'stopped', 'on plan', 'other'] as const}
        choose={(exit) => edit({ ...draft, exit })}
      />
      <Choice
        label="Revenge trade"
        value={draft.revenge}
        options={['yes', 'no'] as const}
        choose={(revenge) => edit({ ...draft, revenge })}
      />
      <div className="qbh-wide qbh-row">
        <button type="submit" className="qbh-main">
          <Check size={15} /> Save check-in
        </button>
        <button type="button" onClick={close}>
          Cancel
        </button>
      </div>
      <small className="qbh-wide">
        Click a rating again to clear it. Q reads your journal tags automatically. Check-ins stay on this device.
      </small>
    </form>
  )
}
function Session({ date, zone, notes, save }: { date: string; zone: string } & EditorProps) {
  const id = dayKey(zone, date)
  const saved = notes.days[id]
  const [sleep, setSleep] = useState(saved?.sleep?.toString() ?? '')
  const [feeling, feel] = useState<DayNote['feeling']>(saved?.feeling)
  const [payout, mark] = useState(!!saved?.payout)
  const [msg, status] = useState('')
  const submit = (e: FormEvent) => {
    e.preventDefault()
    const hours = sleep.trim() ? Number(sleep) : undefined
    if (hours !== undefined && (!Number.isFinite(hours) || hours > 24 || hours < 0)) return status('Use 0–24 hours for sleep.')
    if (save((next) => setCheckin(next.days, id, { sleep: hours, feeling, payout: payout ? true : undefined, at: appNow() })))
      status('Saved for ' + date + '.')
  }
  return (
    <form className="qbh-form" onSubmit={submit} onChange={() => status('')}>
      <label>
        Hours of sleep
        <input
          type="number"
          min="0"
          max="24"
          step="any"
          inputMode="decimal"
          placeholder="e.g. 7.5"
          value={sleep}
          onChange={(e) => setSleep(e.target.value)}
        />
      </label>
      <Choice label="Going into the day" options={moods} value={feeling} choose={feel} />
      <label className="qbh-wide qbh-mark">
        <input type="checkbox" checked={payout} onChange={(e) => mark(e.target.checked)} /> I received a payout this day
      </label>
      <div className="qbh-row qbh-wide">
        <button type="submit" className="qbh-main">
          <Check size={15} /> Save day
        </button>
        {msg && <span role="status">{msg}</span>}
      </div>
    </form>
  )
}

export function CheckinEditor({ notes, zone, today, save }: { zone: string; today: string } & EditorProps) {
  const [mergeCount, merged] = useState(0)
  const [date, setDate] = useState(today)
  const [message, setMessage] = useState('')
  const file = useRef<HTMLInputElement>(null)
  const savedDays = Object.keys(notes.days)
    .filter((k) => k.startsWith(zone + '|'))
    .map((k) => k.slice(-10))
    .sort()
    .reverse()
  function download() {
    try {
      const link = document.createElement('a')
      const url = URL.createObjectURL(new Blob([JSON.stringify(notes)], { type: 'application/json' }))
      link.href = url
      link.download = 'Q-checkins-' + today + '.json'
      link.click()
      window.setTimeout(() => URL.revokeObjectURL(url), 30000)
      setMessage('Download requested. Keep this file private.')
    } catch {
      setMessage('Couldn’t create the backup. Check your disk space.')
    }
  }
  async function restore(e: ChangeEvent<HTMLInputElement>) {
    const selected = e.target.files?.[0]
    e.target.value = ''
    if (!selected) return
    try {
      if (selected.size > 6_000_000) throw Error()
      const source = decodeCheckins(await selected.text())
      if (save((next) => Object.assign(next, mergeBackup(next, source)))) {
        merged((n) => n + 1)
        setMessage('Check-ins merged. Existing entries were kept.')
      }
    } catch {
      setMessage('Choose a valid Q check-in backup up to 6 MB.')
    }
  }
  return (
    <div className="qbh-pad">
      <div className="qbh-row">
        <label>
          Trading day
          <input type="date" value={date} max={today} onChange={(e) => setDate(e.target.value)} />
        </label>
        {savedDays.length > 0 && (
          <label>
            Saved days
            <select value={savedDays.includes(date) ? date : ''} onChange={(e) => setDate(e.target.value || today)}>
              <option value="">Today</option>
              {savedDays.map((d) => (
                <option key={d} value={d}>
                  {d}
                  {notes.days[dayKey(zone, d)]?.payout ? ' · payout' : ''}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      {isDayKey(date) && date <= today ? (
        <Session key={zone + date + mergeCount} zone={zone} date={date} save={save} notes={notes} />
      ) : (
        <p>Select a past day or today.</p>
      )}
      <small>
        Select the Chicago trading day, including the prior evening from 5 PM CT. Rate individual trades in Trades. This backup
        includes both daily and trade check-ins.
      </small>
      <div className="qbh-row">
        <button type="button" onClick={download}>
          <Download size={14} /> Export
        </button>
        <button type="button" onClick={() => file.current?.click()}>
          <Upload size={14} /> Merge backup
        </button>
        <input hidden type="file" ref={file} accept="application/json,.json" onChange={(e) => void restore(e)} />
        <small>
          {savedDays.length} CT days · {Object.keys(notes.trades).length} trades
        </small>
      </div>
      {Object.keys(notes.days).length > savedDays.length && (
        <small>Days from other time zones stay in the backup. Comparisons use only Chicago day notes.</small>
      )}
      {message && <small role="status">{message}</small>}
    </div>
  )
}

// Trades can stay mounted behind Q. Keep it current after a backup merge or
// a check-in in a second window without writing a second copy of the data.
const listeners = new Set<(notes: Checkins) => void>()

/**
 * A trade's check-in moved to another trade (a said-only entry linked by hand: checkins.ts
 * `moveTradeCheckin`), saved, and shown to every open check-in. Writes nothing when there is
 * nothing to move. Resolves whether it moved; throws when the check-ins cannot be read or saved.
 */
export function moveCheckin(from: Pick<Entry, 'id' | 'createdAt'>, to: Pick<Entry, 'id' | 'createdAt'>): boolean {
  const before = readCheckins(localStorage)
  const fromKey = tradeKey(from)
  if (!moveTradeCheckin(structuredClone(before), fromKey, tradeKey(to))) return false
  const next = changeCheckins(localStorage, (notes) => void moveTradeCheckin(notes, fromKey, tradeKey(to)))
  for (const update of listeners) update(next)
  return true
}
export function useCheckins() {
  const [error, problem] = useState('')
  const [initial] = useState(() => {
    try {
      return { notes: readCheckins(localStorage), ok: true }
    } catch {
      return { notes: emptyCheckins(), ok: false }
    }
  })
  const [notes, set] = useState(initial.notes)
  useEffect(() => {
    function refresh(e: StorageEvent) {
      if (e.key !== null && e.key !== CHECKIN_KEY) return
      try {
        set(readCheckins(localStorage))
        problem('')
      } catch {
        problem('Couldn’t refresh the check-ins. Reopen this trade before editing.')
      }
    }
    window.addEventListener('storage', refresh)
    listeners.add(set)
    return () => {
      window.removeEventListener('storage', refresh)
      listeners.delete(set)
    }
  }, [])
  const save: Save = (apply) => {
    try {
      const next = changeCheckins(localStorage, apply)
      set(next)
      for (const update of listeners) if (update !== set) update(next)
      problem('')
      return true
    } catch {
      problem('Couldn’t save the check-in. Check local storage and keep this page open to retry.')
      return false
    }
  }
  return {
    notes,
    save,
    error: initial.ok ? error : 'Saved check-ins can’t be read. Reporting and writes are paused to preserve your data.',
    ok: initial.ok
  }
}
