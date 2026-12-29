/**
 * "Columns…": which columns the table has besides the ones every row carries (its star, side,
 * size, In, Out and name), and in which order of priority. The table shows as many as fit the
 * window, taken from the top of this list, so the order here is what survives a narrow window;
 * where a column sits on screen does not change (the figures always end the row).
 *
 * Stored in the arrangement (`columns`; null while it is the usual set), so a saved view keeps
 * it, and an arrangement he made before keeps what he chose. The plan is offered only while he
 * tracks his rules.
 */
import { ArrowDown, ArrowUp } from 'lucide-react'
import type { ColumnKey } from '@shared/trades/types'
import { IconButton, Popover } from '../../components/ui'
import { announce } from '../../state/actions'
import { setArrangement } from '../actions'
import { useArrangement, useShowRules } from '../select'
import { CHOOSABLE, COLUMNS, DEFAULT_COLUMNS, isDefaultColumns, moveColumn } from './arrange'

function store(columns: ColumnKey[]): void {
  setArrangement({ columns: isDefaultColumns(columns) ? null : columns })
}

export function ColumnsPanel({ anchor, onClose }: { anchor: HTMLElement | null; onClose: () => void }) {
  const chosen = useArrangement().columns
  const showRules = useShowRules()
  type Offered = Exclude<ColumnKey, 'market'>
  const offered = (key: ColumnKey): key is Offered => key !== 'market' && (key !== 'plan' || showRules)
  // What he stored stays stored as it is; only what the table can draw is listed.
  const all = chosen ?? [...DEFAULT_COLUMNS]
  const shown = all.filter(offered)
  const hidden = CHOOSABLE.filter(offered).filter((key) => !all.includes(key))

  const toggle = (key: Offered): void => {
    const on = !shown.includes(key)
    store(on ? [...all, key] : all.filter((each) => each !== key))
    announce(`${COLUMNS[key].name}: ${on ? 'shown' : 'hidden'}.`)
  }
  const move = (key: Offered, by: -1 | 1): void => {
    // Moved among the columns listed here; one he stored that the table no longer draws keeps its place after them.
    const next = moveColumn(shown, key, by)
    if (next.indexOf(key) === shown.indexOf(key)) return
    store([...next, ...all.filter((each) => !offered(each))])
    announce(`${COLUMNS[key].name}: place ${next.indexOf(key) + 1} of ${next.length}.`)
  }
  const row = (key: Offered, place: number | null) => (
    <li key={key} className="log-columns-row" data-testid="log-column" data-column={key}>
      <label>
        <input type="checkbox" checked={place !== null} onChange={() => toggle(key)} />
        <span>{COLUMNS[key].name}</span>
      </label>
      {place !== null ? (
        <span className="log-columns-move">
          {/* Dimmed, not disabled, at either end: a disabled button would drop the keyboard's place in the list. */}
          <IconButton label={`Move ${COLUMNS[key].name} up`} aria-disabled={place === 0} onClick={() => move(key, -1)}>
            <ArrowUp size={14} />
          </IconButton>
          <IconButton label={`Move ${COLUMNS[key].name} down`} aria-disabled={place === shown.length - 1} onClick={() => move(key, 1)}>
            <ArrowDown size={14} />
          </IconButton>
        </span>
      ) : null}
    </li>
  )
  return (
    <Popover anchor={anchor} open onClose={onClose} align="end" label="Columns" className="log-columns">
      <p className="log-columns-help">The table shows as many as fit, from the top of this list.</p>
      <ul>
        {shown.map((key, index) => row(key, index))}
        {hidden.map((key) => row(key, null))}
      </ul>
      {chosen !== null ? (
        <button
          type="button"
          className="link-button log-columns-reset"
          onClick={() => {
            setArrangement({ columns: null })
            announce('Columns back to the usual ones.')
          }}
        >
          Back to the usual columns
        </button>
      ) : null}
    </Popover>
  )
}
