import { CT } from '@shared/bias/clock'
import { useEffect, useMemo, useState } from 'react'
import { ArrowLeft, ChevronDown, Trash2, Image as Picture, Play, Link, Search } from 'lucide-react'
import { useAllEntries, useTradesOnce } from '../../trades/select'
import { tradeTitle } from '../../trades/format'
import { openEntry } from '../../trades/actions'
import { useMoments, readMomentImage, removeMoment, linkMoment, type Moment } from './moments'
import { names, receiptOf, receiptText } from './decisions'
import { goLab } from './routes'
import { issue } from '../coach'

function Details({ row, openTrades }: { row: Moment; openTrades: () => void }) {
  const stored = useAllEntries()
  const once = useTradesOnce()
  // Each trade once; the one linked is there whichever calendar's copy it is.
  const all = useMemo(() => (row.entryId === undefined || once.some((e) => e.id === row.entryId) ? once : [...once, ...stored.filter((e) => e.id === row.entryId)]), [stored, once, row.entryId])
  const [filter, setFilter] = useState('')
  const [confirm, arm] = useState(false)
  const [image, show] = useState('')
  const [error, report] = useState('')
  const [busy, setBusy] = useState(false)
  const options = useMemo(
    () =>
      all
        .filter(
          (e) =>
            e.data.kind === 'trade' &&
            (e.id === row.entryId ||
              (filter
                ? (tradeTitle(e.data) + ' ' + e.data.day + ' ' + e.data.rawText).toLowerCase().includes(filter.toLowerCase())
                : Math.abs((e.data.imported?.tIn ?? e.data.loggedAt) - row.at) < 86400000))
        )
        .sort(
          (a, b) =>
            Number(b.id === row.entryId) - Number(a.id === row.entryId) ||
            Math.abs((a.data.imported?.tIn ?? a.data.loggedAt) - row.at) -
              Math.abs((b.data.imported?.tIn ?? b.data.loggedAt) - row.at)
        )
        .slice(0, 80),
    [all, filter, row]
  )
  useEffect(() => {
    let live = true
    if (row.image)
      void readMomentImage(row.id)
        .then((img) => {
          if (live) show(img ?? '')
        })
        .catch((e) => report(issue(e)))
    return () => {
      live = false
    }
  }, [row.id, row.image])
  async function action(fn: () => Promise<void>) {
    setBusy(true)
    report('')
    try {
      await fn()
    } catch (e) {
      report(issue(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="lab-detail">
      <p>{row.text}</p>
      {image && <img src={image} alt="Chart saved at the decision" />}
      <div className="lab-actions">
        <button className="qb-action" onClick={() => goLab('replay', { entryId: row.entryId, at: row.at })}>
          <Play size={14} /> Find footage
        </button>
        {row.entryId && (
          <button
            className="qb-action"
            onClick={() => {
              openEntry(row.entryId!)
              openTrades()
            }}
          >
            View trade
          </button>
        )}
        {image && (
          <button
            className="qb-action"
            onClick={() => goLab('matches', { query: row.text, image, at: row.imageAt ?? row.at, excludeId: row.entryId })}
          >
            <Search size={14} /> Compare
          </button>
        )}
        <button className="qb-icon" aria-label="Remove bookmark" onClick={() => arm(!confirm)}>
          <Trash2 size={15} />
        </button>
      </div>
      {confirm && (
        <div className="lab-actions">
          <button className="qb-action" disabled={busy} onClick={() => void action(() => removeMoment(row.id))}>
            Delete bookmark and frame
          </button>
          <button className="qb-link" onClick={() => arm(false)}>
            Cancel
          </button>
        </div>
      )}
      <details>
        <summary>
          <Link size={13} /> {row.auto ? 'Check automatic link' : row.entryId ? 'Change trade link' : 'Link a trade'}
        </summary>
        <p>A manual choice releases automatic links for this group. Your trade numbers stay as saved.</p>
        <input
          type="search"
          aria-label="Find a trade to link"
          placeholder="Nearby trades or search by date, market, note…"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        />
        <select
          aria-label="Linked trade"
          disabled={busy}
          value={row.entryId ?? ''}
          onChange={(e) => void action(() => linkMoment(row.id, e.target.value || undefined))}
        >
          <option value="">Unlinked</option>
          {options.map((e) => (
            <option value={e.id} key={e.id}>
              {e.data.day} · {tradeTitle(e.data)} · {e.data.rawText.slice(0, 65)}
            </option>
          ))}
        </select>
      </details>
      {error && (
        <p role="alert" className="lab-warn">
          {error}
        </p>
      )}
    </div>
  )
}
export default function Decisions({
  openTrades,
  onBack,
  entryId
}: {
  entryId?: string
  openTrades: () => void
  onBack: () => void
}) {
  const rows = useMoments()
  const [linked, scope] = useState(!!entryId)
  const [kind, change] = useState('')
  const [search, type] = useState('')
  const [selected, select] = useState('')
  const [limit, more] = useState(30)
  const filtered = useMemo(
    () =>
      [...rows]
        .reverse()
        .filter(
          (row) =>
            (!linked || row.entryId === entryId) &&
            (!kind || kind === row.kind) &&
            [row.text, row.symbol, row.direction].join(' ').toLowerCase().includes(search.toLowerCase())
        ),
    [rows, kind, search, linked, entryId]
  )
  return (
    <div className="qlab">
      <button className="qb-link" onClick={onBack}>
        <ArrowLeft size={16} /> Lab
      </button>
      <div className="lab-top">
        <div>
          <div className="lab-eyebrow">From Q · Chicago time</div>
          <h1>Decisions</h1>
        </div>
      </div>
      <p>
        Say “Looking at an MNQ long”, “I’m in”, “I’m out” or “I’m passing”. Each bookmark keeps the moment it marks and when you
        wrote it. One written after its moment, like a note added while watching the replay, says Hindsight. Older notes
        without a written time say so, and never count as live; older ideas, entries, exits and passes were saved as you said
        them, so they count as live. Check automatic links after importing your fills.
      </p>
      <p>
        During recording, bookmarks can include a chart frame. These copies stay here until removed, even if you delete a clip.
      </p>
      {entryId && (
        <label className="lab-actions">
          <input type="checkbox" checked={linked} onChange={(e) => scope(e.target.checked)} /> Only bookmarks linked to this trade
        </label>
      )}
      <div className="lab-actions">
        <input
          type="search"
          aria-label="Search decisions"
          value={search}
          placeholder="Search your notes"
          onChange={(e) => type(e.target.value)}
        />
        <select aria-label="Filter decisions" value={kind} onChange={(e) => change(e.target.value)}>
          <option value="">All decisions</option>
          {Object.entries(names).map(([k, name]) => (
            <option value={k} key={k}>
              {name}
            </option>
          ))}
        </select>
      </div>
      {!filtered.length && (
        <p>{rows.length ? 'No decisions match this search.' : 'A timestamped note appears here after your first bookmark.'}</p>
      )}
      {filtered.slice(0, limit).map((m) => (
        <section className="lab-decision" key={m.id}>
          <button className="lab-wide" aria-expanded={selected === m.id} onClick={() => select(m.id === selected ? '' : m.id)}>
            <span>
              {names[m.kind]} ·{' '}
              {new Date(m.at).toLocaleString('en-US', {
                timeZone: CT,
                month: 'short',
                day: 'numeric',
                year: 'numeric',
                hour: 'numeric',
                minute: '2-digit',
                second: '2-digit',
                timeZoneName: 'short'
              })}{' '}
              {m.image && <Picture size={13} />} {m.entryId && <Link size={13} />} {m.auto ? 'Auto' : ''}
              <ChevronDown size={15} />
            </span>
            <small data-receipt={receiptOf(m)}>{receiptText(m)}</small>
            <strong>{m.text}</strong>
          </button>
          {selected === m.id && <Details row={m} openTrades={openTrades} />}
        </section>
      ))}
      {filtered.length > limit && (
        <button className="qb-link" onClick={() => more(limit + 30)}>
          More decisions
        </button>
      )}
    </div>
  )
}
