/**
 * Find's Trades tab (spec 6.9): one search box over his entries' paragraphs, setups, facts and
 * days (query.ts `searchEntries`, every word must be in the entry). Choosing a result brings the
 * Trades tab forward and opens that entry's page. With nothing typed, his latest entries.
 *
 * Loaded only when the tab is chosen, as the rest of the journal is: the notes' Find does not
 * carry any of the journal's code.
 */
import { Search } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { markOf } from '@shared/trades/math'
import { searchEntries, type EntrySearchResult } from '@shared/trades/query'
import type { Segment } from '@shared/search'
import { closePanel, switchTab } from '../../state/actions'
import { ensureJournalLoaded, openEntry } from '../actions'
import { dayNear } from '../format'
import { useAllEntries, useQueryContext, useToday } from '../select'
import { useTrades } from '../store'
import { Mark, markName } from '../ui/Mark'

const RECENT_COUNT = 8
const LIMIT = 60

function Marked({ segments }: { segments: Segment[] }) {
  return (
    <>
      {segments.map((segment, index) => (segment.match ? <mark key={index}>{segment.text}</mark> : <span key={index}>{segment.text}</span>))}
    </>
  )
}

/** Trades in front, then the entry's page over whatever was showing. */
async function openFound(id: string): Promise<void> {
  closePanel()
  if (!(await switchTab('trades'))) return
  openEntry(id)
}

function ResultRow({ result, active, optionId, onHover }: { result: EntrySearchResult; active: boolean; optionId: string; onHover: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  const today = useToday()
  const entry = useTrades((s) => s.entries[result.id])
  const band = useTrades((s) => s.config.profile.breakevenBandR100)
  useEffect(() => {
    if (active) ref.current?.scrollIntoView({ block: 'nearest' })
  }, [active])
  const mark = entry ? markOf(entry.data, band) : 'none'
  return (
    <div ref={ref} id={optionId} role="option" aria-selected={active} className={`result${active ? ' is-active' : ''}`} data-testid="find-trade" data-id={result.id} onMouseMove={onHover} onClick={() => void openFound(result.id)}>
      <div className="result-main">
        <div className="result-label">
          <Marked segments={result.label} />
        </div>
        {result.snippet.length > 0 ? (
          <div className="result-snippet">
            {result.source === 'caption' ? <span className="result-source">Caption</span> : null}
            <Marked segments={result.snippet} />
          </div>
        ) : null}
      </div>
      <div className="result-meta">
        <span>{dayNear(result.day, today)}</span>
        <Mark mark={mark} run={entry?.data.kind === 'run'} label={markName(mark)} />
      </div>
    </div>
  )
}

export default function FindTrades() {
  const loaded = useTrades((s) => s.loaded)
  const loadError = useTrades((s) => s.loadError)
  const entries = useAllEntries()
  const ctx = useQueryContext()
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const input = useRef<HTMLInputElement>(null)

  useEffect(() => {
    void ensureJournalLoaded()
    input.current?.focus()
  }, [])

  const searching = query.trim().length > 0
  const results = useMemo(() => (loaded ? searchEntries(entries, query, ctx, { limit: searching ? LIMIT : RECENT_COUNT }) : []), [loaded, entries, query, ctx, searching])

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      setActive((index) => Math.min(results.length - 1, index + 1))
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      setActive((index) => Math.max(0, index - 1))
    } else if (event.key === 'Enter') {
      event.preventDefault()
      const chosen = results[active]
      if (chosen) void openFound(chosen.id)
    }
  }

  return (
    <>
      <label className="palette-input">
        <Search size={16} aria-hidden />
        <input
          ref={input}
          type="text"
          value={query}
          placeholder="Find a word, a setup or a day in your trades"
          aria-label="Find trades"
          role="combobox"
          aria-expanded="true"
          aria-controls="find-trade-results"
          aria-activedescendant={results[active] ? `find-trade-${active}` : undefined}
          spellCheck={false}
          data-testid="find-trades-input"
          onChange={(event) => {
            setQuery(event.target.value)
            setActive(0)
          }}
          onKeyDown={onKeyDown}
        />
      </label>
      <div className="palette-body" id="find-trade-results" role="listbox" aria-label="Trades found" data-testid="find-trades-results">
        {!loaded ? (
          <p className="palette-empty">{loadError ? 'Your journal could not be loaded.' : 'Opening your journal…'}</p>
        ) : results.length === 0 ? (
          <p className="palette-empty">{searching ? 'No entry has all of those words. Search reads what you wrote, the setups and facts, captions and the days.' : 'Your trades will appear here once you have logged some.'}</p>
        ) : (
          <div className="palette-section">
            {searching ? null : <div className="palette-heading">Latest</div>}
            {results.map((result, index) => (
              <ResultRow key={result.id} result={result} active={index === active} optionId={`find-trade-${index}`} onHover={() => setActive(index)} />
            ))}
          </div>
        )}
      </div>
      <div className="palette-foot">
        <span>
          <kbd>↵</kbd> open
        </span>
        <span>
          <kbd>Esc</kbd> close
        </span>
      </div>
    </>
  )
}
