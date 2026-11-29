/**
 * The pieces of the Log's table: the heading row (a click sorts), a group heading (the group's
 * own summary, and "Day page" for a day), and a row. All three lie on the same grid columns
 * (`--log-columns`, set by LogView from the width), so figures line up down the whole list.
 *
 * A row draws only what the entry has: an empty cell is not there. An entry with no market,
 * direction or setup shows its first words where those would be; one with only a picture says so.
 */
import { ArrowDown, ArrowDownRight, ArrowUp, ArrowUpRight } from 'lucide-react'
import { memo, useMemo, type ReactNode } from 'react'
import type { Group, QueryContext } from '@shared/trades/query'
import type { ColumnKey, Dimension, Entry, SortKey } from '@shared/trades/types'
import { announce } from '../../state/actions'
import { openDay, setArrangement } from '../actions'
import { money, r as rText, result, summaryLine, type Unit } from '../format'
import { AccountDots } from '../ui/AccountDots'
import { Mark, markName } from '../ui/Mark'
import { Num } from '../ui/Num'
import { COLUMNS, nextSort, sortState, stopKey, type Fit } from './arrange'
import { rowFacts, type RowFacts } from './facts'

/** The DOM id of a row or a tile: what `aria-activedescendant` points at. */
export const stopId = (id: string, group: string | null): string => `log-stop-${stopKey(id, group)}`

// ---------------------------------------------------------------- the heading row

const SORT_SAID: Record<SortKey['dir'], string> = { desc: 'descending', asc: 'ascending' }

function sortBy(sort: readonly SortKey[], key: ColumnKey, additive: boolean): void {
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
      <span role="columnheader" className="log-th is-mark" style={{ gridColumn: 1 }}>
        <span className="sr-only">How it went</span>
      </span>
      {fit.columns.map((key) => {
        const spec = COLUMNS[key]
        const state = sortState(sort, spec.sort)
        return (
          <span
            key={key}
            role="columnheader"
            className={`log-th is-${key}${spec.align === 'right' ? ' is-right' : ''}`}
            style={{ gridColumn: fit.line[key] }}
            aria-sort={spec.sort === null ? undefined : state ? SORT_SAID[state.dir] as 'ascending' | 'descending' : 'none'}
            data-column={key}
          >
            {spec.sort === null ? (
              <span title={spec.name}>{spec.label}</span>
            ) : (
              <button
                type="button"
                className={`log-sort${state ? ' is-sorted' : ''}`}
                title={`Sort by ${spec.name.toLowerCase()} (Shift adds a second key)`}
                onClick={(event) => sortBy(sort, key, event.shiftKey)}
              >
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
      {fit.words ? (
        <span role="columnheader" className="log-th is-words" style={{ gridColumn: fit.spacer }}>
          In your words
        </span>
      ) : null}
    </div>
  )
}

// ---------------------------------------------------------------- a group heading

export interface GroupRowProps {
  group: Group
  dim: Dimension
  unit: Unit
  today: string
  rowIndex?: number
  /** The selection is in this group: its "Day page" is the one Tab reaches. */
  tabbable: boolean
  /** In the pictures layout the heading is not part of a grid. */
  plain?: boolean
}

/**
 * A heading's summary in whole parts: where the line is short, the parts on its left give way
 * first ("2 entries", "6 account results"), so the result is the last to go and no figure is
 * ever cut in half ("+$1,2…"). The text is the summary line itself, separators included.
 */
function GroupSummary({ text }: { text: string }) {
  const parts = text.split(' · ')
  return (
    // At narrow widths the leftmost parts give way; the whole line is still there on hover.
    <span className="log-group-summary" title={text}>
      {parts.map((part, index) => (
        <span key={index} className="log-group-part" style={{ order: parts.length - index }}>
          {index > 0 ? <span className="log-group-sep"> · </span> : null}
          {part}
        </span>
      ))}
    </span>
  )
}

export const GroupRow = memo(function GroupRow({ group, dim, unit, today, rowIndex, tabbable, plain }: GroupRowProps) {
  const label = dim === 'day' && group.key === today ? `Today · ${group.label}` : group.label
  return (
    <div className="log-group" role={plain ? 'presentation' : 'row'} aria-rowindex={rowIndex} data-testid="log-group-head" data-group={group.key}>
      <span role={plain ? undefined : 'gridcell'} className="log-group-text">
        <span className="log-group-label">{label}</span>
        <GroupSummary text={summaryLine(group.summary, unit)} />
      </span>
      {dim === 'day' ? (
        <span role={plain ? undefined : 'gridcell'} className="log-group-end">
          <button type="button" className="log-day-link" tabIndex={tabbable ? 0 : -1} aria-label={`Day page, ${group.label}`} onClick={() => openDay(group.key)} data-testid="log-day-page">
            Day page
          </button>
        </span>
      ) : null}
    </div>
  )
})

// ---------------------------------------------------------------- a row

export interface RowProps {
  entry: Entry
  /** The key of the heading it stands under; null when the Log is not grouped. */
  group: string | null
  /** The context of that heading (inside an account's group the money is that account's). */
  ctx: QueryContext
  fit: Fit
  unit: Unit
  selected: boolean
  rowIndex: number
}

function cell(key: ColumnKey, facts: RowFacts, fit: Fit, unit: Unit): ReactNode {
  const at = { gridColumn: fit.line[key] }
  const base = `log-cell is-${key}`
  switch (key) {
    case 'date':
      return (
        <span key={key} role="gridcell" className={base} style={at}>
          {facts.date}
        </span>
      )
    case 'time':
      return facts.time ? (
        <span key={key} role="gridcell" className={base} style={at}>
          {facts.time}
        </span>
      ) : null
    case 'market':
      return facts.instrument || facts.direction || facts.trades ? (
        <span key={key} role="gridcell" className={base} style={at}>
          {facts.instrument ? <span className="log-instrument">{facts.instrument}</span> : null}
          {facts.trades ? (
            <span className="log-trades" title="Trades in this run">
              {facts.trades}
            </span>
          ) : facts.direction ? (
            <span className="log-direction">
              {facts.direction === 'long' ? <ArrowUpRight size={14} aria-hidden="true" /> : <ArrowDownRight size={14} aria-hidden="true" />}
              <span className="sr-only">{facts.direction}</span>
            </span>
          ) : null}
        </span>
      ) : null
    case 'setup':
      return facts.setup ? (
        <span key={key} role="gridcell" className={base} style={at} title={facts.setup}>
          {facts.setup}
        </span>
      ) : null
    case 'confluences':
      return facts.confluences ? (
        <span key={key} role="gridcell" className={base} style={at} title={facts.confluences}>
          {facts.confluences}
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
      return facts.mind ? (
        <span key={key} role="gridcell" className={base} style={at} title={facts.mind}>
          {facts.mind}
        </span>
      ) : null
    case 'mistakes':
      return facts.mistakes ? (
        <span key={key} role="gridcell" className={base} style={at} title={facts.mistakes}>
          {facts.mistakes}
        </span>
      ) : null
    case 'r': {
      // With dollars hidden R is the result: the strong figure, and where "Not taken" goes.
      const leads = fit.result === 'r'
      if (facts.missed) return leads ? notTaken(key, base, at) : null
      if (facts.r === null) return null
      return (
        <span key={key} role="gridcell" className={`${base}${leads ? '' : ' log-figure'}`} style={at}>
          {leads ? <Num strong>{rText(facts.r)}</Num> : rText(facts.r)}
        </span>
      )
    }
    case 'net': {
      if (facts.missed) return notTaken(key, base, at)
      // Without an R column of its own, an entry that only has an R shows it here.
      const text = fit.line.r === undefined ? result(facts.net, facts.r, unit) : facts.net.known ? money(facts.net.cents, unit) : null
      if (text === null) return null
      const note = facts.net.known ? (facts.net.partial ? 'Not every account has a result yet' : facts.net.beforeFees ? 'Before fees' : undefined) : undefined
      return (
        <span key={key} role="gridcell" className={base} style={at} title={note}>
          <Num strong>{text}</Num>
        </span>
      )
    }
  }
}

function notTaken(key: ColumnKey, base: string, at: { gridColumn: number | undefined }): ReactNode {
  return (
    <span key={key} role="gridcell" className={`${base} is-not-taken`} style={at}>
      Not taken
    </span>
  )
}

const IDEA: ReadonlySet<ColumnKey> = new Set<ColumnKey>(['market', 'setup', 'confluences'])
const AFTER_IDEA: readonly ColumnKey[] = ['accounts', 'plan', 'mind', 'mistakes']

export const TableRow = memo(function TableRow({ entry, group, ctx, fit, unit, selected, rowIndex }: RowProps) {
  const facts = useMemo(() => rowFacts(entry, ctx), [entry, ctx])
  const cells: ReactNode[] = []
  for (const key of fit.columns) {
    if (!facts.hasFacts && IDEA.has(key)) continue
    const drawn = cell(key, facts, fit, unit)
    if (drawn) cells.push(drawn)
  }
  let words: ReactNode = null
  if (!facts.hasFacts) {
    // Nothing between the words and the figures: they take the whole stretch.
    const tailEmpty = !AFTER_IDEA.some((key) => fit.line[key] !== undefined && (key === 'accounts' ? facts.accounts > 0 : key === 'plan' ? facts.plan !== '' : key === 'mind' ? facts.mind !== '' : facts.mistakes !== ''))
    const text = facts.pictureOnly ? 'Picture only' : facts.words
    if (text) {
      words = (
        <span role="gridcell" className={`log-cell is-words is-lead${facts.pictureOnly ? ' is-picture-only' : ''}`} style={{ gridColumn: `${fit.wordsFrom} / ${tailEmpty ? fit.spacer + 1 : fit.wordsTo}` }}>
          {text}
        </span>
      )
    }
  } else if (fit.words && facts.words) {
    words = (
      <span role="gridcell" className="log-cell is-words" style={{ gridColumn: fit.spacer }}>
        {facts.words}
      </span>
    )
  }
  return (
    <div
      role="row"
      id={stopId(entry.id, group)}
      className={`log-row${selected ? ' is-selected' : ''}${facts.missed ? ' is-missed' : ''}`}
      aria-selected={selected}
      aria-rowindex={rowIndex}
      data-testid="log-row"
      data-stop
      data-id={entry.id}
      data-group={group ?? ''}
    >
      <span role="gridcell" className="log-cell is-mark" style={{ gridColumn: 1 }}>
        <Mark mark={facts.mark} run={facts.run} label={facts.missed ? 'Not taken' : markName(facts.mark)} />
      </span>
      {cells}
      {words}
    </div>
  )
})
