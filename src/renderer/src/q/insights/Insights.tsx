import { useMemo, useState } from 'react'
import { ArrowLeft, ArrowUpRight, ChevronDown, Clock3, Import, Search, Sparkles } from 'lucide-react'
import { clockText } from '@shared/trades/time'
import { ensureJournalLoaded, openEntry, openImport } from '../../trades/actions'
import { BookTag } from '../../trades/BookSwitch'
import { zoneName } from '../../trades/format'
import { verdict } from '../findings/level'
import { useFindings } from '../findings/now'
import { useAsked, useJournal } from './evidence'
import {
  analyze,
  basisText,
  cuesOf,
  findMatches,
  minimum,
  ranges,
  rangeOf,
  rowResult,
  valueText,
  winsAndLosses,
  type Analysis,
  type Basis,
  type Bucket,
  type Journal,
  type Observation,
  type Range
} from './model'
import './insights.css'
import Scenarios from './Scenarios'
import Patterns from './PatternPanel'
import LetGo from './LetGo'

interface Props {
  query?: string
  onAsk: (question: string) => void
  onBack: () => void
  openTrades: () => void
}
const tone = (value: number | null) => (value === null || value === 0 ? 'quiet' : value > 0 ? 'up' : 'down')
type Sources = Pick<Props, 'onAsk' | 'openTrades'> & { unit: Journal['unit'] }
function TradeList({ items, unit, openTrades, onAsk }: Sources & { items: Observation[] }) {
  const [limit, setLimit] = useState(5)
  return (
    <div className="qi-trades">
      {items.slice(0, limit).map((t) => {
        const when = t.day + (t.minute === null ? '' : ' · ' + clockText(t.minute))
        return (
          <div className="qi-line" key={t.id}>
            <button
              type="button"
              className="qi-trade"
              onClick={() => {
                openEntry(t.id)
                openTrades()
              }}
              title="Open this trade"
            >
              <span>
                <strong>{t.title}</strong>
                <small>{when}</small>
                {t.tags.length > 0 ? <small>{t.tags.slice(0, 4).join(' · ')}</small> : null}
              </span>
              <span>
                <strong>{rowResult(t, unit)}</strong>
                <small>
                  {t.fromFile ? 'Imported' : 'Journal'}
                  {t.accounts > 1 ? ` · ${t.accounts} accounts` : ''}
                </small>
              </span>
              <ArrowUpRight size={15} aria-hidden />
            </button>
            <button
              type="button"
              className="qi-coach"
              aria-label={'Ask Q to review ' + t.title + ' ' + when}
              title="Ask Q about this trade"
              onClick={() =>
                onAsk(
                  `Review my ${t.title} on ${t.day}${t.minute === null ? '' : ' at ' + clockText(t.minute)}. What stands out?`
                )
              }
            >
              <Sparkles size={15} aria-hidden />
            </button>
          </div>
        )
      })}
      {items.length > limit ? (
        <button type="button" className="qi-link" onClick={() => setLimit((n) => n + 20)}>
          Show more ({items.length - limit} left)
        </button>
      ) : null}
    </div>
  )
}
function Groups({ buckets, basis, src }: { buckets: Bucket[]; basis: Basis; src: Sources }) {
  const [chosen, setChosen] = useState<string | null>(null)
  const [limit, setLimit] = useState(6)
  const max = buckets.reduce((m, h) => Math.max(m, Math.abs(h.mean ?? 0)), 0)
  return (
    <div className="qi-groups">
      <div className="qi-grid qi-label">
        <span>Group</span>
        <span>Used</span>
        <span />
        <span>Average</span>
        <span />
      </div>
      {buckets.slice(0, limit).map((g) => {
        const value = g.mean
        const width = value === null || max === 0 ? 0 : (48 * Math.abs(value)) / max
        const selected = chosen === g.label
        return (
          <div key={g.label}>
            <button
              type="button"
              className="qi-grid"
              aria-expanded={selected}
              onClick={() => setChosen(selected ? null : g.label)}
            >
              <span>{g.label}</span>
              <span>
                {g.measured}/{g.n}
              </span>
              <span className="qi-bar" aria-hidden>
                <i
                  className={tone(value)}
                  style={{ width: width + '%', left: (value !== null && value < 0 ? 50 - width : 50) + '%' }}
                />
              </span>
              <span className={tone(value)}>{valueText(value, basis)}</span>
              <ChevronDown size={14} aria-hidden />
            </button>
            {selected ? (
              <div className="qi-expanded">
                <p>
                  {g.total === null
                    ? 'I don’t have enough detail to total these trades.'
                    : `${valueText(g.total, basis)} ${basisText(basis)} on ${g.measured} of ${g.n}.`}{' '}
                  {g.measured < minimum ? 'Too few trades to call it a pattern.' : ''}
                </p>
                <TradeList items={g.items} {...src} />
              </div>
            ) : null}
          </div>
        )
      })}
      {buckets.length > limit ? (
        <button type="button" className="qi-link" onClick={() => setLimit((n) => n + 12)}>
          Show more groups
        </button>
      ) : null}
    </div>
  )
}

const views = { hours: 'Hours', setups: 'Setups', mistakes: 'Mistakes', rules: 'Rules' }
type View = keyof typeof views
function Readout({
  report,
  src,
  zone,
  trackRules,
  query,
  clock
}: {
  report: Analysis
  src: Sources
  zone: string
  trackRules: boolean
  query: string
  /** Which part of the day does better, when one beat luck; else ''. */
  clock: string
}) {
  const [view, setView] = useState<View>(() =>
    /mistakes?/i.test(query)
      ? 'mistakes'
      : trackRules && /rules?|plan/i.test(query)
        ? 'rules'
        : /setups?|model/i.test(query)
          ? 'setups'
          : 'hours'
  )
  const { basis, figures: f, rows } = report
  const names: Record<View, string> = {
    hours: 'How did each hour go?',
    setups: 'How did my setups do?',
    mistakes: 'Which mistakes keep showing up?',
    rules: 'Did I follow my plan?'
  }
  const notes: Record<View, string> = {
    hours: `${clock} By entry time in ${zoneName(zone)}.`.trim(),
    setups: 'Open a tag to see the trades. One trade can have several tags.',
    mistakes: 'One trade can have several tags. A tag alone can’t tell us why a trade lost.',
    rules: 'I count only the rules you marked. One miss puts the trade under “Rule broken”.'
  }
  const empty: Record<View, string> = {
    hours: 'Import your trades or add entry times to see results by hour.',
    setups: 'Tag a setup in Trades to see its results here.',
    mistakes: 'No mistakes tagged yet. Open a trade and choose More to add one.',
    rules: 'No rules marked yet. Check one on your next trade.'
  }
  return (
    <>
      <div className="qi-metrics" aria-live="polite">
        <span>
          <small>Trades</small>
          <strong>{f.n}</strong>
        </span>
        <span>
          <small>Won and lost</small>
          <strong>{f.known ? winsAndLosses(f) : '—'}</strong>
        </span>
        <span>
          <small>Total {basisText(basis)}</small>
          <strong className={tone(f.total)}>{valueText(f.total, basis)}</strong>
        </span>
      </div>
      <p className="qi-note">
        I have {basis === 'net' ? 'net P/L' : basis === 'gross' ? 'P/L before fees' : 'R'} for {f.measured} of {f.n} trades.{' '}
        {basis === 'gross'
          ? 'Add fees in Journal setup to see net P/L.'
          : basis === 'r'
            ? 'R uses the risk you logged. I skip default stops.'
            : 'I keep trades with missing fees separate.'}
      </p>
      <div className="qi-options" role="group" aria-label="Breakdown">
        {(Object.keys(views) as View[])
          .filter((key) => key !== 'rules' || trackRules)
          .map((key) => (
            <button type="button" key={key} aria-pressed={view === key} onClick={() => setView(key)}>
              {views[key]}
            </button>
          ))}
      </div>
      <h3>{names[view]}</h3>
      {report[view].length ? (
        <>
          <p>{notes[view]}</p>
          <Groups key={view + report.range} buckets={report[view]} basis={basis} src={src} />
          <small>
            “Used” shows how many trades went into each average. Watch for small groups, changes in size or extra accounts.
          </small>
        </>
      ) : (
        <p>{empty[view]}</p>
      )}
      <details className="qi-all">
        <summary>Review all {rows.length} trades</summary>
        <TradeList items={rows} {...src} />
      </details>
    </>
  )
}

export default function Insights({ query: asked = '', onAsk, onBack, openTrades }: Props) {
  const { book, query } = useAsked(asked)
  const { journal, loaded, error } = useJournal(book)
  const [period, setPeriod] = useState<Range>(() => rangeOf(query))
  const [selected, setSelected] = useState<Basis | undefined>()
  const [input, setInput] = useState(() =>
    cuesOf(query, journal.lists).length || findMatches(journal, [], query).timedStats ? query : ''
  )
  const all = useMemo(() => analyze(journal, period, selected), [journal, period, selected])
  const match = useMemo(() => findMatches(journal, all.rows, input), [journal, all.rows, input])
  const report = useMemo(
    () => (match.timedStats ? analyze({ ...journal, rows: match.items }, period, selected) : all),
    [match, journal, period, selected, all]
  )
  // What beat luck is of the whole calendar: a week or a few hours have no pattern of their own.
  const patterns = useFindings(book)
  const found = period === 'all' && report === all ? patterns : undefined
  const { best = null, worst = null } = found?.rank('clock') ?? {}
  const lead = best ?? worst
  const src = { unit: journal.unit, openTrades, onAsk }
  return (
    <section className="qi" aria-label="Q journal insights">
      <div className="qi-head">
        <button type="button" className="qi-link" onClick={onBack}>
          <ArrowLeft size={15} aria-hidden /> Q
        </button>
        <h2>Trade insights</h2>
        <BookTag book={book} testId="insights-book" />
        {loaded && journal.rows.length > 0 ? (
          <div className="qi-filters">
            <select
              value={period}
              aria-label="Period"
              onChange={(e) => {
                setPeriod(e.target.value as Range)
                setSelected(undefined)
              }}
            >
              {(Object.keys(ranges) as Range[]).map((key) => (
                <option key={key} value={key}>
                  {ranges[key]}
                </option>
              ))}
            </select>
            {journal.unit === 'money' ? (
              <select value={report.basis} aria-label="Result type" onChange={(e) => setSelected(e.target.value as Basis)}>
                <option value="net">Net</option>
                <option value="gross">Before fees</option>
                <option value="r">R</option>
              </select>
            ) : null}
          </div>
        ) : null}
      </div>
      {!loaded ? (
        <div className="qi-box">
          {error ? (
            <>
              <p role="alert">{error}</p>
              <button type="button" className="qi-link" onClick={() => void ensureJournalLoaded()}>
                Try again
              </button>
            </>
          ) : (
            <p>Reading your journal…</p>
          )}
        </div>
      ) : !journal.rows.length ? (
        <div className="qi-box qi-welcome">
          <Clock3 size={26} aria-hidden />
          <h3>Start with one trading day</h3>
          <p>Import your Tradesyncer file to see results by hour, find similar setups and review trades after a loss.</p>
          <button
            type="button"
            className="qi-link"
            onClick={() => {
              openImport()
              openTrades()
            }}
          >
            <Import size={15} aria-hidden /> Open Trades to import
          </button>
          <small>I count single trades with a result. Drafts, missed trades and trades logged as a group stay out.</small>
        </div>
      ) : (
        <>
          <label className="qi-search">
            <Search size={15} aria-hidden />
            <input
              type="search"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              aria-label="Find similar trades"
              placeholder="Find similar trades · MES long, sweep, IFVG"
              maxLength={2000}
            />
          </label>
          {input.trim() ? (
            <div className="qi-box">
              <h3>Setup history</h3>
              <p>{match.title}</p>
              {match.items.length ? <TradeList items={match.items} {...src} /> : null}
            </div>
          ) : null}
          {(!match.timedStats || report.rows.length > 0) && (
            <div className="qi-box">
              {report.rows.length ? (
                <Readout query={query} report={report} src={src} zone={journal.zone} trackRules={journal.trackRules} clock={lead ? verdict(lead) : ''} />
              ) : (
                <>
                  <p>I couldn’t find any trades with results for these dates.</p>
                  <button type="button" className="qi-link" onClick={() => setPeriod('all')}>
                    See all dates
                  </button>
                </>
              )}
            </div>
          )}
          {!match.timedStats && report.rows.length > 0 && (
            <Scenarios journal={journal} period={period} basis={report.basis} query={query} />
          )}
          {!match.timedStats && report.rows.length > 0 ? (
            <Patterns
              key={period + report.basis + query}
              journal={journal}
              report={report}
              query={query}
              found={found?.list}
              showTrades={(items) => <TradeList items={items} {...src} />}
            />
          ) : null}
          <small>
            {journal.scope}. Copied trades count once. P/L includes every account of this calendar that took the trade. I use your breakeven
            setting and leave missing values blank. I skip drafts, missed trades and trades logged as a group.
          </small>
        </>
      )}
      {loaded && <LetGo openTrades={openTrades} />}
    </section>
  )
}
