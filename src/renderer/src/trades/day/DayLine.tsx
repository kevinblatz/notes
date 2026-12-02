/**
 * The day's line (DAY.md 5.3.1): the day's money, large and coloured; under it the counts,
 * "8 trades · 4 wins · 3 losses · 1 flat", and the accounts, which open to each account's own
 * figure. On the right: Import trades, the main action while the day has no trades.
 *
 * The money is query.ts `summarize` over the day's trades under the lens's accounts; with the
 * lens on R the same place shows the day's R and no dollar figure. Nothing is added up here.
 */
import { ChevronDown } from 'lucide-react'
import { useId, useMemo, useState } from 'react'
import { summarize } from '@shared/trades/query'
import type { DayKey, Entry } from '@shared/trades/types'
import { openImport } from '../actions'
import { Figure } from '../calendar/Figure'
import { count, dayLine, scopeLabel, tallyOf } from '../format'
import { useQueryContext, useUnit } from '../select'
import { Money } from '../ui/Money'
import { accountFigures, accountsOfDay } from './model'

/** The dot between the parts of the counts line (not read out). */
const Dot = () => (
  <span className="dp-dot" aria-hidden="true">
    ·
  </span>
)

export function DayLine({ day, trades }: { day: DayKey; trades: readonly Entry[] }) {
  const ctx = useQueryContext()
  const unit = useUnit()
  const [open, setOpen] = useState(false)
  const listId = useId()
  const summary = useMemo(() => summarize(trades, ctx), [trades, ctx])
  const accounts = useMemo(() => accountsOfDay(trades, ctx), [trades, ctx])
  const figures = useMemo(() => (open ? accountFigures(trades, ctx) : []), [open, trades, ctx])
  const empty = trades.length === 0
  const scoped = ctx.scope.type !== 'all'

  return (
    <div className="dp-line" data-testid="day-line" data-day={day}>
      <div className="dp-line-main">
        {empty ? (
          <p className="dp-line-none" data-testid="day-empty">
            Nothing on this day yet.
          </p>
        ) : (
          <>
            <Figure cents={summary.netEntries > 0 ? summary.net : null} r={summary.rTrades > 0 ? summary.r : null} unit={unit} size="xl" beforeFees={summary.beforeFees} testId="day-figure" />
            <p className="dp-counts">
              <span className="dp-num" data-testid="day-counts">
                {dayLine(tallyOf(summary))}
              </span>
              {accounts > 0 ? <Dot /> : null}
              {accounts > 0 ? (
                unit === 'money' ? (
                  <button type="button" className="dp-accounts" aria-expanded={open} aria-controls={listId} onClick={() => setOpen(!open)} data-testid="day-accounts">
                    on {count(accounts, 'account', 'accounts')}
                    <ChevronDown size={13} aria-hidden="true" />
                  </button>
                ) : (
                  <span data-testid="day-accounts">on {count(accounts, 'account', 'accounts')}</span>
                )
              ) : null}
              {scoped ? <Dot /> : null}
              {scoped ? <span className="dp-scope">showing {scopeLabel(ctx.scope, ctx.config)}</span> : null}
            </p>
          </>
        )}
      </div>
      <button type="button" className={empty ? 'primary-button dp-import' : 'ghost-button dp-import'} onClick={() => openImport()} data-testid="day-import">
        Import trades
      </button>
      {open && unit === 'money' ? (
        <ul id={listId} className="dp-account-list" aria-label="Each account’s result" data-testid="day-account-list">
          {figures.map((figure) => (
            <li key={figure.key} data-account={figure.key}>
              <span className="dp-account-name">{figure.name}</span>
              {figure.cents === null ? <span className="dp-account-none">no result yet</span> : <Money cents={figure.cents} size="sm" />}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  )
}
