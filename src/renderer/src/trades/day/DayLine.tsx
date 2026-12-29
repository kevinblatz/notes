/**
 * The day's line (DAY.md 5.3.1): the day's money, large and coloured; under it the counts,
 * "8 trades · 4 W 3 L 1 BE", and the accounts, which open to each account's own
 * figure. On the right: Import trades, the main action while the day has no trades. "Nothing on
 * this day yet." stands there only when that is so: a day he wrote on or put a picture on has something,
 * and when its trades are the other calendar's, one dim line opens them there (Elsewhere.tsx).
 *
 * The money is query.ts `summarize` over the day's trades under the lens's accounts; with the
 * lens on R the same place shows the day's R and no dollar figure. Nothing is added up here.
 */
import { ChevronDown } from 'lucide-react'
import { useId, useMemo, useState } from 'react'
import { summarize } from '@shared/trades/query'
import type { Book, DayKey, Entry } from '@shared/trades/types'
import { openImport } from '../actions'
import { SummaryFigure } from '../calendar/Figure'
import { count, dayLine, daySaid, scopeLabel, tallyOf } from '../format'
import { useQueryContext, useUnit } from '../select'
import { Money } from '../ui/Money'
import { Elsewhere } from './Elsewhere'
import { accountFigures, accountsOfDay } from './model'

export function DayLine({ day, trades, nothing, elsewhere }: { day: DayKey; trades: readonly Entry[]; nothing: boolean; elsewhere: { what: string; book: Book } | null }) {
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
          elsewhere ? (
            <Elsewhere day={day} {...elsewhere} testId="day-trades-elsewhere" />
          ) : nothing ? (
            <p className="dp-line-none" data-testid="day-empty">
              Nothing on this day yet.
            </p>
          ) : null
        ) : (
          <>
            <SummaryFigure summary={summary} unit={unit} size="xl" fees testId="day-figure" />
            {/* The dots between the parts are drawn by the sheet, which drops one that would start a line. */}
            <p className="dp-counts">
              <span className="dp-counts-in">
                <span className="dp-num" data-testid="day-counts" aria-label={daySaid(tallyOf(summary, unit))}>
                  {dayLine(tallyOf(summary, unit))}
                </span>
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
                {scoped ? <span className="dp-scope">showing {scopeLabel(ctx.scope, ctx.config)}</span> : null}
              </span>
            </p>
          </>
        )}
      </div>
      <button type="button" className={empty && !elsewhere ? 'primary-button dp-import' : 'ghost-button dp-import'} onClick={() => openImport()} data-testid="day-import">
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
