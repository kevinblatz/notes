/**
 * "Columns…": which columns the table has, and in which order of priority. The table shows as
 * many as fit the window, taken from the top of this list, so the order here is what survives
 * a narrow window; where a column sits on screen does not change (figures always end the row).
 *
 * Stored in the arrangement (`columns`; null while it is the usual order), so a saved view keeps it.
 */
import { ArrowDown, ArrowUp } from 'lucide-react'
import type { ColumnKey } from '@shared/trades/types'
import { IconButton, Popover } from '../../components/ui'
import { announce } from '../../state/actions'
import { setArrangement } from '../actions'
import { useArrangement } from '../select'
import { COLUMNS, DEFAULT_COLUMNS, isDefaultColumns, moveColumn } from './arrange'

function store(columns: ColumnKey[]): void {
  setArrangement({ columns: isDefaultColumns(columns) ? null : columns })
}

export function ColumnsPanel({ anchor, onClose }: { anchor: HTMLElement | null; onClose: () => void }) {
  const chosen = useArrangement().columns
  const shown = chosen ?? [...DEFAULT_COLUMNS]
  const hidden = DEFAULT_COLUMNS.filter((key) => !shown.includes(key))

  const toggle = (key: ColumnKey): void => {
    const on = !shown.includes(key)
    store(on ? [...shown, key] : shown.filter((each) => each !== key))
    announce(`${COLUMNS[key].name}: ${on ? 'shown' : 'hidden'}.`)
  }
  const move = (key: ColumnKey, by: -1 | 1): void => {
    const next = moveColumn(shown, key, by)
    if (next.indexOf(key) === shown.indexOf(key)) return
    store(next)
    announce(`${COLUMNS[key].name}: place ${next.indexOf(key) + 1} of ${next.length}.`)
  }
  const row = (key: ColumnKey, place: number | null) => (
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
            announce('Columns back to the usual order.')
          }}
        >
          Back to the usual order
        </button>
      ) : null}
    </Popover>
  )
}
