import { useMemo, useState, type ReactNode } from 'react'
import { ChevronDown, ChartNoAxesCombined } from 'lucide-react'
import { basisText, type Analysis, type Journal, type Observation } from './model'
import { buildPatterns, patternIntent, type Pattern } from './patterns'
import type { Finding as Found } from '../findings/level'
import { MIN_SAMPLE } from '../sample'
import './patterns.css'

interface Props {
  journal: Journal
  report: Analysis
  query: string
  /** What beat luck, when the report is of the whole journal (findings/now.ts). */
  found?: readonly Found[]
  showTrades: (items: Observation[]) => ReactNode
}

function Finding({ item, showTrades, initial }: { item: Pattern; showTrades: Props['showTrades']; initial: boolean }) {
  const [open, setOpen] = useState(initial)
  const [selected, setSelected] = useState(-1)
  const group = item.groups[selected]
  return (
    <div className="qi-finding">
      <button type="button" className="qi-finding-summary" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <span>
          <strong>{item.title}</strong>
          {item.limited ? <em>Early look</em> : null}
          <span>{item.line}</span>
        </span>
        <ChevronDown size={16} aria-hidden />
      </button>
      {open ? (
        <div className="qi-finding-body">
          <p>{item.detail}</p>
          {item.limited ? (
            <small>One or more groups have fewer than {MIN_SAMPLE} examples. A few trades can change this picture.</small>
          ) : null}
          <div className="qi-related">
            {item.groups.map((g, i) =>
              g.items.length ? (
                <button type="button" key={i} aria-expanded={i === selected} onClick={() => setSelected(i === selected ? -1 : i)}>
                  {g.name} · {g.items.length} {g.items.length === 1 ? 'trade' : 'trades'}
                </button>
              ) : null
            )}
          </div>
          {group ? <div key={selected}>{showTrades(group.items)}</div> : null}
        </div>
      ) : null}
    </div>
  )
}

export default function Patterns({ journal, report, query, found, showTrades }: Props) {
  const intent = patternIntent(query)
  const patterns = useMemo(
    () => buildPatterns(report.rows, journal.runs, report.basis, journal.today, found),
    [report, journal.runs, journal.today, found]
  )
  const [all, setAll] = useState(intent === 'all')
  const chosen = patterns.find((p) => p.id === intent)
  const priority = chosen ? [chosen, ...patterns.filter((p) => p !== chosen)] : patterns
  return (
    <section className="qi-box qi-patterns" aria-label="Patterns in your trades">
      <h3>
        <ChartNoAxesCombined size={17} aria-hidden /> Patterns in your trades
      </h3>
      {patterns.length ? (
        <>
          <p>
            Results {basisText(report.basis)} · {report.figures.measured} of {report.rows.length} trades. Open any finding to see
            the trades.
          </p>
          {(all ? priority : priority.slice(0, 2)).map((item) => (
            <Finding key={item.id} item={item} initial={intent === item.id} showTrades={showTrades} />
          ))}
          {priority.length > 2 ? (
            <button type="button" className="qi-link" aria-expanded={all} onClick={() => setAll((v) => !v)}>
              {all ? 'Show fewer' : 'Show ' + (priority.length - 2) + ' more'}
            </button>
          ) : null}
          <small>
            I skip today in day-by-day comparisons. “Early look” means fewer than {MIN_SAMPLE} examples in at least one group. Missing
            export pages can change the results.
          </small>
        </>
      ) : (
        <p>
          Log both entry and exit times, size and fees. As trades come in, I’ll compare your habits and show the trades behind
          each result.
        </p>
      )}
    </section>
  )
}
