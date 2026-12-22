import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, ArrowUpRight, Bookmark, ChevronRight, Clapperboard, Clock3, Search, ShieldCheck, Video } from 'lucide-react'
import { bookOf, inBoth } from '@shared/trades/book'
import type { Entry } from '@shared/trades/types'
import { entryNet, inNoFigure, isSaidOnly, realizedR } from '@shared/trades/math'
import { TradeVideos } from '../clip/TradeVideos'
import { openJournal } from '../review'
import { attachmentUrl } from '@shared/types'
import { ensureJournalLoaded, openEntry } from '../../trades/actions'
import { BookTag } from '../../trades/BookSwitch'
import { useAllEntries, useConfig, useEntry, useShowingBook } from '../../trades/select'
import { useTrades } from '../../trades/store'
import { money, price, r, tradeTitle } from '../../trades/format'
import { readMomentImage, useMoments, loadMoments, useMomentError } from '../research/moments'
import { receiptText } from '../research/decisions'
import { refresh, useTape, withProblem } from './controller'
import { approveCleanup, cancelCleanup, useCleanups } from './cleanup'
import { Recorder } from './Recorder'
import { replayZone } from './preferences'
import { Player } from './Player'
import {
  bytes,
  clipFor,
  clock,
  momentPlans,
  playable,
  reviewForCleanup,
  searchClip,
  sessions,
  sessionMarkers,
  tradePlans,
  type Clip,
  type Mark,
  type Plan
} from './timeline'
import './tape.css'

interface Props {
  entryId?: string
  at?: number
  query?: string
  onBack?: () => void
  openTrades: () => void
  onCompare?: (entryId: string) => void
}
type Category = 'trades' | 'moments' | 'sessions'
function title(clip: Clip) {
  if (clip.entry) return tradeTitle(clip.entry.data)
  if (clip.basis === 'session') return 'TradingView recording'
  const mark = clip.marks[0]
  return mark ? [mark.symbol, mark.kind[0]!.toUpperCase() + mark.kind.slice(1)].filter(Boolean).join(' · ') : 'Bookmark'
}
function timestamp(clip: Clip) {
  if (clip.basis === 'session') return clip.start
  return (
    clip.entryAt ??
    clip.marks.find((mark) => mark.kind === 'entry')?.at ??
    clip.entry?.data.loggedAt ??
    clip.marks[0]?.at ??
    clip.start
  )
}
function Receipt({ entry, props }: { entry?: Entry; props: Props }) {
  const config = useConfig()
  const showing = useShowingBook()
  // Its money is that of the calendar showing in Trades, else of the one it is in: said when that is not plain.
  const seen = useEntry(entry?.id ?? '') ?? entry
  if (!entry || !seen) return null
  const d = seen.data
  const book = bookOf(d)
  const net = entryNet(d, { config })
  const R = inNoFigure(d) ? null : realizedR(d, { config })
  const items = [
    isSaidOnly(d) ? 'Said only' : null,
    net.known ? money(net.cents) + (net.partial ? ' partial' : '') + (net.beforeFees ? ' gross' : '') : null,
    R !== null ? r(R) : null,
    d.entryPrice !== null ? 'In ' + price(d.entryPrice) : null,
    d.exitPrice !== null ? 'Out ' + price(d.exitPrice) : null,
    d.setup && config.setups.find((s) => s.id === d.setup)?.name,
    ...d.confluences.map((c) => config.confluences.find((s) => s.id === c.id)?.name)
  ].filter(Boolean)
  return (
    <>
      {entry.data.kind === 'trade' && !entry.data.draft && <TradeVideos key={entry.id} entryId={entry.id} readOnly />}
      <div className="qt-receipt">
        <div className="qt-row qt-wrap">
          {(book !== showing || inBoth(entry.data)) && <BookTag book={book} testId="qt-book" />}
          {items.map((item, i) => (
            <span key={i}>{item}</span>
          ))}
        </div>
        {d.rawText && <p>{d.rawText}</p>}
        <div className="qt-row qt-wrap">
          <button
            className="qt-action"
            onClick={() => {
              openEntry(entry.id)
              props.openTrades()
            }}
          >
            Open trade <ArrowUpRight size={14} />
          </button>
          {props.onCompare && (
            <button className="qt-action" onClick={() => props.onCompare?.(entry.id)}>
              Similar setups
            </button>
          )}
        </div>
      </div>
    </>
  )
}

function Charts({ clip, zone }: { clip: Clip; zone: string }) {
  const [frames, set] = useState<{ src: string; label: string }[]>([])
  const [active, select] = useState('')
  const modal = useRef<HTMLDialogElement>(null)
  const ids = clip.marks
    .filter((m) => m.image)
    .slice(0, 8)
    .map((m) => m.id)
    .join(' ')
  useEffect(() => {
    let live = true
    const rows = clip.marks.filter((m) => m.image).slice(0, 8)
    if (!rows.length) {
      set([])
      return
    }
    void Promise.all(
      rows.map(async (m) => ({
        src: (await readMomentImage(m.id).catch(() => undefined)) ?? '',
        label: m.kind + ' · ' + clock(m.imageAt ?? m.at, zone)
      }))
    ).then((rows) => {
      if (live) set(rows.filter((r) => r.src))
    })
    return () => {
      live = false
    }
  }, [ids, zone])
  const charts = [
    ...frames,
    ...(clip.entry?.data.shots.map((s) => ({ src: attachmentUrl(s.attachmentId, 'full'), label: s.caption || s.role })) ?? [])
  ]
  if (!charts.length) return null
  return (
    <div className="qt-charts">
      {charts.map(({ src, label }, i) => (
        <button
          key={i}
          onClick={() => {
            select(src)
            modal.current?.showModal()
          }}
        >
          <img src={src} alt={label} loading="lazy" />
          <small>{label}</small>
        </button>
      ))}
      <dialog className="qt-picture" ref={modal}>
        <button className="qt-action" onClick={() => modal.current?.close()}>
          Close
        </button>
        {active && <img src={active} alt="Saved trade chart" />}
      </dialog>
    </div>
  )
}

function SessionReview({ clip, plans }: { clip: Clip; plans: Plan[] }) {
  const { saved, remove, open, completed } = useMemo(() => reviewForCleanup(clip, plans), [clip, plans])
  const scheduled = useCleanups((s) => s.jobs.find((j) => j.session === clip.id))
  const [action, setAction] = useState<'trim' | 'delete' | ''>('')
  const [warning, alert] = useState('')
  const delay = useTape((s) => s.prefs.keepDays)
  const zone = useTape((s) => replayZone(s.prefs))
  const locked = useTape((s) => s.updating || s.phase !== 'idle')
  useEffect(() => setAction(''), [clip.pieces, delay, locked])
  const ready = !!completed && !!saved.length && !!remove.length && !open
  const total = bytes(remove.reduce((s, f) => s + f.bytes, 0))
  async function confirm() {
    if (locked) return
    alert('')
    try {
      if (action === 'trim' && ready) {
        await approveCleanup(
          clip,
          remove.map((f) => f.id),
          saved.map((f) => f.id)
        )
      } else if (action === 'delete') {
        useTape.setState({ updating: true })
        try {
          const ids = clip.pieces.map((p) => p.segment.id)
          for (let i = 0; i < ids.length; i += 1000) await window.qReplay.purge(ids.slice(i, i + 1000))
          cancelCleanup(clip.id)
        } finally {
          await refresh()
          useTape.setState({ updating: false })
        }
      }
      setAction('')
    } catch (e) {
      alert(withProblem(e))
    }
  }
  return (
    <details className="qt-review">
      <summary>
        <ShieldCheck size={15} /> Review storage
      </summary>
      <p>Video files are shared across matching clips. Trimming keeps every segment needed by your trades and bookmarks.</p>
      <p>
        {open
          ? 'An imported trade still has no exit. Wait for the final export.'
          : completed
            ? completed + ' closed in this recording · ' + saved.length + ' files protected · ' + total + ' outside clips.'
            : 'Import your closed trades before trimming.'}
      </p>
      {scheduled && (
        <div className="qt-row qt-wrap">
          <small>
            Trim approved for {new Date(scheduled.after).toLocaleDateString('en-US', { timeZone: zone })}
            {delay ? '' : ' · paused'}
          </small>
          <button className="qt-action" disabled={locked} onClick={() => cancelCleanup(clip.id)}>
            Cancel trim
          </button>
        </div>
      )}
      {locked && <small>Finish recording and disarm the schedule before changing files.</small>}
      {warning && (
        <p className="qt-warning" role="alert">
          {warning}
        </p>
      )}
      {action ? (
        <div className="qt-confirm">
          <p>
            {action === 'delete'
              ? 'Permanently delete this entire recording, including linked video clips? Your journal and still images will remain.'
              : 'Have you imported all the trades? Verify the retained files and permanently remove ' +
                total +
                ' of unmatched video ' +
                (delay ? 'after ' + delay + ' days' : 'now') +
                '?'}
          </p>
          <div className="qt-row qt-wrap">
            <button disabled={locked} className="qt-action" onClick={() => setAction('')}>
              Cancel
            </button>
            <button disabled={locked} className="qt-action qt-red" onClick={() => void confirm()}>
              {action === 'delete' ? 'Delete recording' : delay ? 'Schedule trim' : 'Verify and trim'}
            </button>
          </div>
        </div>
      ) : (
        <div className="qt-row qt-wrap">
          {ready && !scheduled && (
            <button disabled={locked} className="qt-action" onClick={() => setAction('trim')}>
              Review trim · {total}
            </button>
          )}
          <button disabled={locked} className="qt-link qt-danger" onClick={() => setAction('delete')}>
            Delete whole recording
          </button>
        </div>
      )}
    </details>
  )
}

function Library({
  props,
  entries,
  marks,
  zone: journalZone
}: {
  props: Props
  entries: ReturnType<typeof useAllEntries>
  marks: Mark[]
  zone: string
}) {
  const info = useTape((s) => s.info)
  const prefs = useTape((s) => s.prefs)
  const zone = replayZone(prefs)
  const [selected, choose] = useState<string>()
  const [tab, setTab] = useState<Category>()
  const [query, filter] = useState(props.entryId || props.at !== undefined ? '' : (props.query ?? ''))
  const [limit, more] = useState(40)
  const sorted = useMemo(() => playable(info?.segments ?? []), [info?.segments])
  const plans = useMemo(
    () => ({
      trades: tradePlans(entries, marks, journalZone, prefs.before, prefs.after),
      moments: momentPlans(marks, prefs.before, prefs.after)
    }),
    [entries, marks, journalZone, prefs.before, prefs.after]
  )
  const archive = useMemo(() => {
    const covered = (plan: Plan) => clipFor(plan, sorted)
    const hasVideo = (clip: Clip) => !!clip.pieces.length
    return {
      trades: plans.trades.map(covered).filter((c) => hasVideo(c) || c.entry?.id === props.entryId),
      moments: plans.moments.map(covered).filter((c) => hasVideo(c) || c.marks[0]?.at === props.at),
      sessions: sessions(sorted, sessionMarkers(plans.trades, marks))
    }
  }, [plans, sorted, marks, props.entryId, props.at])
  const { entryId, at } = props
  const routedTrade = entryId ? archive.trades.find((c) => c.id === entryId) : undefined
  const routedNote =
    at !== undefined
      ? archive.moments.find((c) => c.marks[0]?.at === at && (!entryId || c.marks[0]?.entryId === entryId))
      : undefined
  const target = entryId
    ? routedTrade && (at === undefined || (routedTrade.start <= at && at < routedTrade.end))
      ? routedTrade
      : (routedNote ?? routedTrade)
    : (routedNote ??
      archive.trades.find((c) => at !== undefined && c.start <= at && c.end > at) ??
      archive.sessions.find((c) => at !== undefined && c.start <= at && c.end > at))
  const lane =
    tab ??
    (target
      ? target.entry
        ? 'trades'
        : target.basis === 'session'
          ? 'sessions'
          : 'moments'
      : archive.trades.length
        ? 'trades'
        : archive.moments.length
          ? 'moments'
          : 'sessions')
  // Stay on the current session when the first bookmark is added.
  useEffect(() => {
    if (tab === undefined && info && archive[lane].length && (!props.at || target)) setTab(lane)
  }, [lane, tab, info, archive, props.at, target])
  const rows = useMemo(
    () => archive[lane].filter((c) => !query.trim() || searchClip(c, query, zone)),
    [archive, lane, query, zone]
  )
  const clip = rows.find((c) => c.id === (selected ?? target?.id)) ?? rows[0]
  const related =
    clip?.entry ??
    (clip?.basis === 'bookmark' && clip.marks[0]?.entryId ? entries.find((e) => e.id === clip.marks[0]!.entryId) : undefined)
  const visible = rows.slice(0, limit)
  if (clip && !visible.includes(clip)) visible.unshift(clip)
  const categories = [
    ['trades', 'Trades', Clapperboard],
    ['moments', 'Bookmarks', Bookmark],
    ['sessions', 'Sessions', Clock3]
  ] as const
  if (entryId && !target) {
    // A direct link must never fall through to the first unrelated recording.
    const entry = entries.find((e) => e.id === entryId && e.deletedAt === null)
    return (
      <section className="qt-detail">
        <h3>{entry ? tradeTitle(entry.data) : 'Trade unavailable'}</h3>
        <p>{entry ? 'No automatic recording matches this entry.' : 'Open Trades to check this entry.'}</p>
        <Receipt entry={entry} props={props} />
      </section>
    )
  }
  if (!sorted.length && !target)
    return (
      <div className="qt-card qt-intro">
        <h3>
          <Video size={18} />
          {info ? 'How your first replay works' : 'Checking the recording folder…'}
        </h3>
        <ol>
          <li>
            <b>Record before you enter</b>
            <p>
              Keep TradingView open in the chosen window. Q saves video every 30 seconds. Say “Q, bookmark this” to mark a moment.
            </p>
          </li>
          <li>
            <b>Import the day’s fills</b>
            <p>Approve the Tradesyncer export in Trades. Q matches entry and exit times to the saved video automatically.</p>
          </li>
          <li>
            <b>Watch the trade</b>
            <p>
              Replay includes up to {prefs.before} min before entry and {prefs.after} min after exit. Stripes show time with no
              saved video.
            </p>
          </li>
        </ol>
        <button className="qt-link" onClick={() => void openJournal()}>
          Open Trades <ArrowUpRight size={14} />
        </button>
      </div>
    )
  return (
    <>
      <div className="qt-row qt-wrap qt-filters">
        <div role="group" aria-label="Browse recordings" className="qt-tabs">
          {categories.map(([id, name, Icon]) => (
            <button
              key={id}
              aria-pressed={lane === id}
              onClick={() => {
                setTab(id)
                choose('')
                more(40)
              }}
            >
              <Icon size={15} />
              {name} <small>{archive[id].length}</small>
            </button>
          ))}
        </div>
        <label className="qt-search">
          <Search size={15} />
          <input
            type="search"
            aria-label="Search recordings"
            placeholder="Symbol, date or notes"
            value={query}
            onChange={(e) => {
              filter(e.target.value)
              more(40)
            }}
          />
        </label>
      </div>
      {!clip ? (
        <div className="qt-empty">
          <h3>
            {query
              ? 'No matching recordings'
              : lane === 'trades'
                ? 'No trades overlap this footage'
                : lane === 'moments'
                  ? 'No bookmarks in this footage'
                  : 'No sessions in this folder'}
          </h3>
          <p>
            {query
              ? 'Try a symbol or a few words you used.'
              : lane === 'trades'
                ? 'Approve your Tradesyncer export in Trades. Q matches fills by time. Check the export time zone and the recording folder if a match is missing.'
                : 'Open a session and use the bookmark button to add a note.'}
          </p>
        </div>
      ) : (
        <div className="qt-layout">
          <div className="qt-list">
            {visible.map((c) => (
              <button key={c.id} aria-pressed={clip.id === c.id} onClick={() => choose(c.id)}>
                <span>
                  <b>{title(c)}</b>
                  <small>{clock(timestamp(c), zone, true)}</small>
                  {lane === 'moments' && <small>{c.marks[0]?.text}</small>}
                  {lane === 'moments' && c.marks[0] && <small>{receiptText(c.marks[0])}</small>}
                </span>
                <ChevronRight size={15} />
              </button>
            ))}
            {rows.length > limit && (
              <button className="qt-link" onClick={() => more(limit + 40)}>
                More recordings
              </button>
            )}
          </div>
          <section className="qt-detail">
            <div className="qt-row qt-wrap qt-detail-head">
              <h3>{title(clip)}</h3>
              <div className="qt-space" />
              <small>{clock(timestamp(clip), zone, true)}</small>
            </div>
            <small>
              {clip.basis === 'import'
                ? 'Q uses the fill times in your export. Check that the chart shows the right symbol.'
                : clip.basis === 'journal'
                  ? 'Based on journal time, to the minute.'
                  : clip.basis === 'session'
                    ? 'The selected window, including any visible tabs and alerts.'
                    : 'Based on note time. No execution inferred.'}
            </small>
            {clip.pieces.length ? (
              <Player key={clip.id + '-' + clip.start + '-' + at} clip={clip} zone={zone} at={clip === target ? at : undefined} />
            ) : (
              <p>
                {info
                  ? 'Q has no saved video at this time in the current folder. Importing fills can only match existing recordings.'
                  : 'Checking the recording folder…'}
              </p>
            )}
            {clip.basis !== 'session' && <Charts key={clip.id} zone={zone} clip={clip} />}
            <Receipt props={props} entry={related} />
            {clip.basis === 'session' && <SessionReview key={clip.id} clip={clip} plans={[...plans.trades, ...plans.moments]} />}
          </section>
        </div>
      )}
    </>
  )
}

export default function Tape(props: Props) {
  const loaded = useTrades((s) => s.loaded)
  const error = useTrades((s) => s.loadError)
  const problem = useMomentError()
  const entries = useAllEntries()
  const marks = useMoments()
  const zone = useConfig().profile.timeZone
  useEffect(() => {
    void ensureJournalLoaded()
    void loadMoments().catch(() => {})
    void refresh()
  }, [])
  return (
    <div
      className="qt-replay"
      onKeyDown={(e) => {
        if (e.key !== 'Escape') e.stopPropagation()
      }}
      onPlayCapture={(e) => {
        // Only one video plays at a time when a trade includes both sources.
        e.currentTarget.querySelectorAll('video').forEach((video) => {
          if (video !== e.target && !video.paused) video.pause()
        })
      }}
      onPaste={(e) => e.stopPropagation()}
    >
      {props.onBack && (
        <button className="qt-link" onClick={props.onBack}>
          <ArrowLeft size={15} /> Lab
        </button>
      )}
      <div className="qt-heading">
        <h2>Session replay</h2>
        <span>Local video</span>
      </div>
      <p className="qt-about">
        Q records the TradingView window you choose and saves silent video on this computer. No video upload needed.
      </p>
      <Recorder />
      {issueText(error, problem, loaded)}
      <Library key={[props.entryId, props.at, props.query].join('/')} props={props} entries={entries} marks={marks} zone={zone} />
    </div>
  )
}
function issueText(error: string | null, problem: string, loaded: boolean) {
  if (error || problem) return <p className="qt-warning">{error || problem}</p>
  if (!loaded) return <small>Loading journal timestamps…</small>
  return null
}
