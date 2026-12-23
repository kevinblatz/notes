/**
 * His tags as a row of chips under the tools (DAY.md 5.5): the confluences and setups his trades
 * carry, most used first. A click picks one, another click takes it off; several picked keep the
 * trades that have all of them, and the list's own line (LogView) says what those made.
 *
 * A chip says its own figures when pointed at ("FVG · 14 trades · 9 W 5 L · +$1,240"), so he can
 * weigh a tag before picking it. One that never stands with the tags already picked is dimmed.
 * "More" opens the rest; ← → move along the row.
 */
import { useMemo, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import { announce } from '../../state/actions'
import { setLens } from '../actions'
import { useBookEntries, useLens, useQueryContext } from '../select'
import { getTrades } from '../store'
import { holdsSaid } from './facts'
import { leadingTags, tagsOf, tagsShown, toggledTag, type Tag } from './tags'

function toggle(tag: Tag): void {
  setLens({ filters: toggledTag(getTrades().config.ui.lens.filters, tag.dim, tag.key) })
  announce(tag.picked ? `${tag.label} off.` : `${tag.label} on.`)
}

/** ← → Home End along the chips, as in any toolbar; Tab leaves the row. */
function onKeyDown(event: ReactKeyboardEvent<HTMLDivElement>): void {
  if (event.ctrlKey || event.altKey || event.metaKey) return
  const chips = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('button'))
  const at = chips.indexOf(document.activeElement as HTMLElement)
  if (at === -1) return
  const to = event.key === 'ArrowRight' ? at + 1 : event.key === 'ArrowLeft' ? at - 1 : event.key === 'Home' ? 0 : event.key === 'End' ? chips.length - 1 : null
  if (to === null) return
  event.preventDefault()
  chips[Math.max(0, Math.min(to, chips.length - 1))]?.focus()
}

export function TagRow({ width }: { width: number }) {
  // The calendar showing.
  const entries = useBookEntries()
  const lens = useLens()
  const ctx = useQueryContext()
  const [all, setAll] = useState(false)
  // Keyed on what chooses trades, never on $ | R: the tags are the same either way.
  const tags = useMemo(() => tagsOf(entries, lens, ctx), [entries, lens.scope, lens.period, lens.filters, ctx])
  if (tags.length === 0) return null
  const room = tagsShown(width)
  const leading = leadingTags(tags, room)
  const shown = all ? tags : leading
  return (
    <div className="log-tags" role="toolbar" aria-label="Your tags" onKeyDown={onKeyDown} data-testid="log-tags">
      {shown.map((tag, index) => {
        const figures = holdsSaid(tag.summary, lens.unit)
        return (
          <button
            key={`${tag.dim}:${tag.key}`}
            type="button"
            className={`log-tag${tag.picked ? ' is-on' : ''}${tag.none ? ' is-none' : ''}`}
            aria-pressed={tag.picked}
            // One Tab stop for the row: the first picked chip, else the first.
            tabIndex={index === Math.max(0, shown.findIndex((each) => each.picked)) ? 0 : -1}
            title={`${tag.label} · ${figures}`}
            onClick={() => toggle(tag)}
            data-testid="log-tag"
            data-dim={tag.dim}
            data-key={tag.key}
            data-figures={figures}
          >
            {tag.label}
          </button>
        )
      })}
      {tags.length > leading.length ? (
        <button type="button" className="log-tags-more" aria-expanded={all} tabIndex={-1} onClick={() => setAll(!all)} data-testid="log-tags-more">
          {all ? 'Less' : 'More'}
        </button>
      ) : null}
    </div>
  )
}
