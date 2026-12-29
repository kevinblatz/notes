/**
 * Q's check-ins as he saved them before: Q no longer asks for one. A trade's page and a day's page
 * in Trades hold what they asked (how he felt, his mistakes and rules, the plan before the open
 * and what he wrote about the day), and Behavior reads them there (report.ts). What he saved stays
 * readable and is never deleted: a trade's on its page (TradeCheckin.tsx), the days here, with
 * Export and Merge backup so the file he keeps still works. A said-only trade linked by hand
 * carries its check-in to the trade from the file (`moveCheckin`). Where one and its page differ,
 * his later word is decided at first sight and kept with it (`seeEarlierCheckins`).
 */
import { useEffect, useRef, useState, type ChangeEvent } from 'react'
import { Download, Upload } from 'lucide-react'
import { CT } from '@shared/bias/clock'
import { tradingDayAt } from '@shared/trades/time'
import type { Entry } from '@shared/trades/types'
import { HERE } from '../../lib/platform'
import {
  backupText,
  CHECKIN_KEY,
  changeCheckins,
  decodeCheckins,
  readCheckins,
  emptyCheckins,
  keepSight,
  mergeBackup,
  moveTradeCheckin,
  SEEN_KEY,
  tidyCheckins,
  tradeKey,
  type Checkins
} from './checkins'

type Change = (next: Checkins) => void
type Save = (apply: Change) => boolean

/** "7.5h sleep · Calm · payout": a saved day as he gave it. */
function dayText(day: Checkins['days'][string]): string {
  return [day.sleep !== undefined ? day.sleep + 'h sleep' : '', day.feeling ?? '', day.payout ? 'payout' : ''].filter(Boolean).join(' · ')
}

/**
 * The day check-ins he saved before, read only, newest first: on Chicago days, as Behavior counts
 * them. Always there, so a backup he exported can be merged back on a new PC or a fresh profile,
 * where none are saved yet. `unreadable`: the saved check-ins cannot be read, so nothing is shown,
 * exported or merged over them (the read error says why).
 */
export function EarlierCheckins({ notes, zone, today, save, unreadable }: { notes: Checkins; zone: string; today: string; save: Save; unreadable?: string }) {
  const [message, setMessage] = useState('')
  const file = useRef<HTMLInputElement>(null)
  const savedDays = Object.keys(notes.days)
    .filter((k) => k.startsWith(zone + '|'))
    .map((k) => k.slice(-10))
    .sort()
    .reverse()
  const trades = Object.keys(notes.trades).length
  function download() {
    try {
      const link = document.createElement('a')
      const url = URL.createObjectURL(new Blob([backupText(notes)], { type: 'application/json' }))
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
        setMessage('Check-ins merged. Existing entries were kept.')
        // The ones it brought back are seen now, before a page changes for anything else.
        void seeEarlierCheckins()
      }
    } catch {
      setMessage('Choose a valid Q check-in backup up to 6 MB.')
    }
  }
  const none = trades === 0 && Object.keys(notes.days).length === 0
  return (
    <div className="qbh-pad" data-testid="earlier-checkins">
      <p>
        Q no longer asks for check-ins. Write how you slept and felt, and a payout, in the day’s plan before the open or About
        the day in Trades; Behavior reads them there. What you saved here before stays: it counts where a day’s page says
        nothing, and where both say something different, the later of the two counts.
      </p>
      {unreadable ? (
        <p role="alert">{unreadable}</p>
      ) : savedDays.length > 0 ? (
        <ul className="qbh-days">
          {savedDays.map((d) => (
            <li key={d}>
              <b>{d}</b> {dayText(notes.days[zone + '|' + d]!)}
            </li>
          ))}
        </ul>
      ) : none ? (
        <p data-testid="earlier-checkins-none">
          No earlier check-ins on {HERE}. If you exported them before, choose Merge backup to bring them back.
        </p>
      ) : null}
      {unreadable ? null : (
        <div className="qbh-row">
          {none ? null : (
            <button type="button" onClick={download}>
              <Download size={14} /> Export
            </button>
          )}
          <button type="button" onClick={() => file.current?.click()}>
            <Upload size={14} /> Merge backup
          </button>
          <input hidden type="file" ref={file} accept="application/json,.json" onChange={(e) => void restore(e)} />
          <small>
            {savedDays.length} CT days · {trades} {trades === 1 ? 'trade' : 'trades'}
          </small>
        </div>
      )}
      {!unreadable && Object.keys(notes.days).length > savedDays.length && (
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
/** The check-ins as his other computer has them; null: none. */
export function replaceCheckins(raw: string | null): void {
  const theirs = raw === null ? null : decodeCheckins(raw)
  const next = changeCheckins(localStorage, (notes) => {
    for (const list of ['days', 'trades'] as const) {
      const was = notes[list] as Record<string, { at: number; seen?: unknown }>
      const now = { ...theirs?.[list] } as typeof was
      // What the trade's own page said when it was first compared is worked out here.
      for (const [key, note] of Object.entries(now)) if (was[key]?.seen && was[key].at === note.at) now[key] = { ...note, seen: was[key].seen }
      Object.assign(notes, { [list]: now })
    }
  })
  for (const update of listeners) update(next)
  void seeEarlierCheckins()
}
/** Check-ins from a backup, with the ones here: where both have one, the one here stays. */
export function addCheckins(raw: string): void {
  const next = changeCheckins(localStorage, (notes) => Object.assign(notes, mergeBackup(notes, decodeCheckins(raw))))
  for (const update of listeners) update(next)
  void seeEarlierCheckins()
}
/**
 * First sight of the check-ins he saved before (report.ts `firstSight`): for each one not compared
 * yet with its trade's or its day's page, what the page says now and which of the two counts where
 * they differ, kept with it (checkins.ts `keepSight`) and shown to every open check-in. Run as soon
 * as the journal and the bookmarks are read (research/watch.tsx), and after Merge backup, so a page
 * that later changes for anything else moves none of their answers. Writes nothing when nothing is
 * new, and never over check-ins it cannot read. Resolves whether it kept any.
 */
export async function seeEarlierCheckins(): Promise<boolean> {
  try {
    tidyCheckins(localStorage)
    const notes = readCheckins(localStorage)
    if (!Object.values(notes.trades).some((note) => !note.seen) && !Object.values(notes.days).some((note) => !note.seen && note.sleep !== undefined)) return false
    const [{ ensureJournalLoaded }, { getTrades }, { allEntries }, moments, { indexJournal }, { firstSight }, { appNow }] = await Promise.all([
      import('../../trades/actions'),
      import('../../trades/store'),
      import('../../trades/select'),
      import('../research/moments'),
      import('../insights/model'),
      import('./report'),
      import('../../state/store')
    ])
    if (!(await ensureJournalLoaded())) return false
    await moments.loadMoments()
    // Linked to the trades as they are now that the journal is read.
    moments.relinkMoments()
    const now = appNow()
    const entries = allEntries()
    const { config, days } = getTrades()
    const sight = firstSight({ journal: indexJournal(entries, config, tradingDayAt(now, CT), now, CT), entries, days, config, notes, moments: moments.readMoments(), now })
    if (!Object.keys(sight.trades).length && !Object.keys(sight.days).length) return false
    let kept = false
    const next = changeCheckins(localStorage, (latest) => void (kept = keepSight(latest, sight)))
    for (const update of listeners) update(next)
    return kept
  } catch {
    return false
  }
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
      if (e.key !== null && e.key !== CHECKIN_KEY && e.key !== SEEN_KEY) return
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
