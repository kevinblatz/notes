/**
 * The pieces of the list's table (DAY.md 5.5): the heading row (a click sorts), a group heading
 * (a day with what it made, and a click through to its page), and a row. All three lie on the
 * same grid columns (`--log-columns`, set by LogView from the width), so the money of a day
 * stands right above the money of its trades and every figure lines up down the list.
 *
 * A row reads left to right as the trade went: its star, when, which way, how big, in and out,
 * his tags and name, and at the end what it made with its W / L mark. Its left edge wears the
 * colour of the result. A row draws only what the entry has: an empty cell is not there, and an
 * entry that says nothing about a trade shows its first words instead.
 */
import { ArrowDown, ArrowUp, ChevronRight, Star as StarIcon } from 'lucide-react'
import { memo, useMemo, type MouseEvent as ReactMouseEvent, type ReactNode } from 'react'
import type { Group, QueryContext } from '@shared/trades/query'
import type { Dimension, Entry, SortKey } from '@shared/trades/types'
import { announce } from '../../state/actions'
import { openDay, setArrangement, toggleStar } from '../actions'
import { pts, r as rText, type Unit } from '../format'
import { AccountDots } from '../ui/AccountDots'
import { SummaryFigure } from '../calendar/Figure'
import { Money } from '../ui/Money'
import { Num } from '../ui/Num'
import { ResultMark } from '../ui/ResultMark'
import { Side } from '../ui/Side'
import { COLUMNS, nextSort, sortState, stopKey, type Fit, type LogColumn } from './arrange'
import { saidTitle } from '../said/model'
import { holds, rowFacts, type RowFacts } from './facts'

/** The DOM id of a row or a tile: what `aria-activedescendant` points at. */
export const stopId = (id: string, group: string | null): string => `log-stop-${stopKey(id, group)}`

// ---------------------------------------------------------------- the heading row

const SORT_SAID: Record<SortKey['dir'], string> = { desc: 'descending', asc: 'ascending' }

function sortBy(sort: readonly SortKey[], key: LogColumn, additive: boolean): void {
  const by = COLUMNS[key].sort
  if (by === null) return
  const next = nextSort(sort, by, additive)
  setArrangement({ sort: next })
  const now = next.find((each) => each.by === by)
  announce(now ? `Sorted by ${COLUMNS[key].name.toLowerCase()}, ${SORT_SAID[now.dir]}.` : next.length === 0 ? 'Sorting off: newest first.' : `${COLUMNS[key].name} no longer sorts.`)
}

export function TableHead({ fit, sort }: { fit: Fit; sort: readonly SortKey[] }) {
  return (
    <div className="log-head" role="row" aria-rowindex={1} data-log-sticky data-testid="log-head">
      {fit.columns.map((key) => {
        const spec = COLUMNS[key]
        const state = sortState(sort, spec.sort)
        return (
          <span
            key={key}
            role="columnheader"
            className={`log-th is-${key}${spec.align === 'right' ? ' is-right' : ''}`}
            style={{ gridColumn: fit.line[key] }}
            aria-sort={spec.sort === null ? undefined : state ? (SORT_SAID[state.dir] as 'ascending' | 'descending') : 'none'}
            data-column={key}
          >
            {spec.label === '' ? (
              <span className="sr-only">{spec.name}</span>
            ) : spec.sort === null ? (
              <span>{spec.label}</span>
            ) : (
              <button type="button" className={`log-sort${state ? ' is-sorted' : ''}`} title={`Sort by ${spec.name.toLowerCase()} (Shift adds a second key)`} onClick={(event) => sortBy(sort, key, event.shiftKey)}>
                <span>{spec.label}</span>
                {state ? state.dir === 'desc' ? <ArrowDown size={12} aria-hidden="true" /> : <ArrowUp size={12} aria-hidden="true" /> : null}
                {state?.place ? (
                  <span className="log-sort-place" aria-hidden="true">
                    {state.place}
                  </span>
                ) : null}
              </button>
            )}
          </span>
        )
      })}
      <span role="columnheader" className="log-th is-mark" style={{ gridColumn: fit.mark }}>
        <span className="sr-only">How it went</span>
      </span>
    </div>
  )
}

// ---------------------------------------------------------------- a group heading

export interface GroupRowProps {
  group: Group
  dim: Dimension
  unit: Unit
  today: string
  /** Where the result column starts on the table's grid; null when there is none (the pictures layout, or both figures hidden). */
  figureLine: number | null
  /** In the pictures layout the heading is not a row of a grid. */
  plain?: boolean
  /** A narrow window: only how many trades, so nothing is cut in half. */
  compact?: boolean
  rowIndex?: number
  /** The selection is in this group: its heading is the one Tab reaches. */
  tabbable: boolean
}

/**
 * A heading: what the group is, how many trades and how they went, and what they made, set
 * right above the money of its rows. A day's heading is the way to that day's page.
 */
export const GroupRow = memo(function GroupRow({ group, dim, unit, today, figureLine, rowIndex, tabbable, plain = false, compact = false }: GroupRowProps) {
  const label = dim === 'day' && group.key === today ? `Today · ${group.label}` : group.label
  const held = holds(group.summary, unit)
  const onGrid = figureLine !== null
  const text = (
    <>
      <span className="log-group-label">{label}</span>
      <span className="log-group-summary" title={held.text}>
        {compact ? held.text.split(' · ')[0] : held.text}
      </span>
    </>
  )
  return (
    <div className={`log-group${onGrid ? '' : ' is-plain'}`} role={plain ? 'presentation' : 'row'} aria-rowindex={rowIndex} data-testid="log-group-head" data-group={group.key}>
      <span role={plain ? undefined : 'gridcell'} className="log-group-text" style={onGrid ? { gridColumn: `1 / ${figureLine}` } : undefined}>
        {dim === 'day' ? (
          <button type="button" className="log-day-link" tabIndex={tabbable ? 0 : -1} aria-label={`Open the day, ${group.label}`} title="Open the day" onClick={() => openDay(group.key)} data-testid="log-day-page">
            {text}
            <ChevronRight className="log-day-go" size={14} aria-hidden="true" />
          </button>
        ) : (
          text
        )}
      </span>
      <span role={plain ? undefined : 'gridcell'} className="log-group-figure" style={onGrid ? { gridColumn: `${figureLine} / -2` } : undefined} data-testid="log-group-figure">
        <SummaryFigure summary={group.summary} unit={unit} />
      </span>
    </div>
  )
})

// ---------------------------------------------------------------- a row

export interface RowProps {
  entry: Entry
  /** The key of the heading it stands under; null when the list is not grouped. */
  group: string | null
  /** The context of that heading (inside an account's group the money is that account's). */
  ctx: QueryContext
  fit: Fit
  unit: Unit
  selected: boolean
  rowIndex: number
}

/**
 * The star of a row. The shell's star in look (its classes), but never a Tab stop: the list is
 * one stop, and S stars the selected row. While off it shows only when the row is pointed at or
 * selected, so a list of trades is not a column of grey outlines.
 */
function RowStar({ id, on }: { id: string; on: boolean }) {
  const press = (event: ReactMouseEvent): void => {
    // The row opens on a click: this press is the star's alone.
    event.stopPropagation()
    void toggleStar(id)
  }
  return (
    <button type="button" className={`star log-star${on ? ' is-on' : ''}`} tabIndex={-1} aria-pressed={on} aria-label={on ? 'Starred' : 'Star this trade'} title={on ? 'Starred. Press to remove the star (S)' : 'Star this trade (S)'} onClick={press} data-testid="log-star">
      <StarIcon size={14} strokeWidth={1.8} aria-hidden="true" />
    </button>
  )
}

function text(key: LogColumn, value: string, at: { gridColumn: number | undefined }, title = false): ReactNode {
  return value ? (
    <span key={key} role="gridcell" className={`log-cell is-${key}`} style={at} title={title ? value : undefined}>
      {value}
    </span>
  ) : null
}

function notTaken(key: LogColumn, at: { gridColumn: number | undefined }): ReactNode {
  return (
    <span key={key} role="gridcell" className={`log-cell is-${key} is-not-taken`} style={at}>
      Not taken
    </span>
  )
}

/** A trade only said (typed, or told to Q): no result until his file confirms it (said/model.ts `saidTitle`). */
function saidOnly(key: LogColumn, at: { gridColumn: number | undefined }, facts: Pick<RowFacts, 'toldQ' | 'run'>): ReactNode {
  return (
    <span key={key} role="gridcell" className={`log-cell is-${key} is-not-taken is-said-only`} style={at} title={saidTitle(facts.toldQ, facts.run)} data-testid="log-said-only">
      Said only
    </span>
  )
}

function cell(key: LogColumn, id: string, facts: RowFacts, fit: Fit, unit: Unit): ReactNode {
  const at = { gridColumn: fit.line[key] }
  const base = `log-cell is-${key}`
  switch (key) {
    case 'star':
      return (
        <span key={key} role="gridcell" className={base} style={at}>
          <RowStar id={id} on={facts.starred} />
        </span>
      )
    case 'date':
      return text(key, facts.date, at)
    case 'time':
      return text(key, facts.time, at)
    case 'side':
      return facts.direction ? (
        <span key={key} role="gridcell" className={base} style={at}>
          <Side direction={facts.direction} />
        </span>
      ) : null
    case 'size':
      return text(key, facts.size, at)
    case 'in':
      return text(key, facts.priceIn, at)
    case 'out':
      return text(key, facts.priceOut, at)
    case 'setup':
      return text(key, facts.setup, at, true)
    case 'confluences':
      return text(key, facts.confluences, at, true)
    case 'name':
      // His own name for the trade; without one, the first of what he wrote about it, quietly.
      return facts.name ? (
        <span key={key} role="gridcell" className={base} style={at} title={facts.name} data-testid="log-name">
          {facts.name}
        </span>
      ) : facts.words ? (
        <span key={key} role="gridcell" className={`${base} is-words`} style={at}>
          {facts.words}
        </span>
      ) : null
    case 'accounts':
      return facts.accounts > 0 ? (
        <span key={key} role="gridcell" className={base} style={at} title={facts.accountsSaid}>
          <AccountDots dots={facts.dots} />
          <span className="log-accounts-count">{facts.accounts}</span>
          <span className="sr-only">{facts.accounts === 1 ? 'account' : 'accounts'}</span>
        </span>
      ) : null
    case 'plan':
      return facts.plan ? (
        <span key={key} role="gridcell" className={base} style={at} title={facts.planSaid}>
          <span aria-hidden="true">{facts.plan}</span>
          {/* Rules not answered yet: a quiet mark, never a colour; the sentence says how many. */}
          {facts.planOpen > 0 ? <span className="log-plan-open" aria-hidden="true" data-testid="log-plan-open">*</span> : null}
          <span className="sr-only">{facts.planSaid}</span>
        </span>
      ) : null
    case 'mind':
      return text(key, facts.mind, at, true)
    case 'mistakes':
      return text(key, facts.mistakes, at, true)
    case 'r': {
      // With dollars hidden R is the result: the strong figure, and where "Not taken" goes.
      const leads = fit.result === 'r'
      if (facts.missed) return leads ? notTaken(key, at) : null
      if (facts.saidOnly) return leads ? saidOnly(key, at, facts) : null
      // A trade with no stop has no R: where R is the result, its points say how it went.
      const said = facts.r !== null ? rText(facts.r) : leads && facts.points !== null ? pts(facts.points) : null
      if (said === null) return null
      return (
        <span key={key} role="gridcell" className={`${base}${leads ? '' : ' log-figure'}`} style={at}>
          {leads ? <Num strong>{said}</Num> : said}
        </span>
      )
    }
    case 'net': {
      if (facts.missed) return notTaken(key, at)
      if (facts.saidOnly) return saidOnly(key, at, facts)
      const note = facts.net.known ? (facts.net.partial ? 'Not every account has a result yet' : facts.net.beforeFees ? 'Before fees' : undefined) : undefined
      if (facts.net.known && unit === 'money') {
        return (
          <span key={key} role="gridcell" className={base} style={at} title={note}>
            <Money cents={facts.net.cents} size="sm" />
          </span>
        )
      }
      // Without an R column of its own, a trade that only has an R shows it here; with dollars hidden, one with no R its points.
      const said = fit.line.r !== undefined ? null : facts.r !== null ? rText(facts.r) : unit === 'r' && facts.points !== null ? pts(facts.points) : null
      return said !== null ? (
        <span key={key} role="gridcell" className={base} style={at}>
          <Num strong>{said}</Num>
        </span>
      ) : null
    }
  }
}

/** The columns a row's first words lie over when it has no trade to tell. */
const WORDLESS: ReadonlySet<LogColumn> = new Set<LogColumn>(['side', 'size', 'in', 'out', 'setup', 'confluences', 'name'])

export const TableRow = memo(function TableRow({ entry, group, ctx, fit, unit, selected, rowIndex }: RowProps) {
  const facts = useMemo(() => rowFacts(entry, ctx), [entry, ctx])
  const cells: ReactNode[] = []
  for (const key of fit.columns) {
    if (!facts.hasFacts && WORDLESS.has(key)) continue
    const drawn = cell(key, entry.id, facts, fit, unit)
    if (drawn) cells.push(drawn)
  }
  let words: ReactNode = null
  if (!facts.hasFacts) {
    // Nothing about a trade: his name for it, else his first words, take the whole stretch.
    const lead = facts.name || (facts.pictureOnly ? 'Picture only' : facts.words)
    if (lead) {
      words = (
        <span role="gridcell" className={`log-cell is-lead${facts.name ? '' : ' is-words'}${facts.pictureOnly && !facts.name ? ' is-picture-only' : ''}`} style={{ gridColumn: `${fit.wordsFrom} / ${fit.spacer + 1}` }}>
          {lead}
        </span>
      )
    }
  }
  return (
    <div
      role="row"
      id={stopId(entry.id, group)}
      className={`log-row result-edge${selected ? ' is-selected' : ''}${facts.missed ? ' is-missed' : ''}${facts.saidOnly ? ' is-said-only' : ''}${facts.starred ? ' is-starred' : ''}`}
      aria-selected={selected}
      aria-rowindex={rowIndex}
      data-tone={facts.tone ?? undefined}
      data-testid="log-row"
      data-stop
      data-id={entry.id}
      data-group={group ?? ''}
    >
      {cells}
      {words}
      <span role="gridcell" className="log-cell is-mark" style={{ gridColumn: fit.mark }}>
        <ResultMark outcome={facts.outcome} size="sm" />
      </span>
    </div>
  )
})
