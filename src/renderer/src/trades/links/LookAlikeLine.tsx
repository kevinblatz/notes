/**
 * The look-alike line of one entry (spec 4.2), on the receipt and the entry page: what it shares
 * with an earlier trade and how that one went, with "Side by side" (`openCompare`, this entry
 * pinned, its look-alikes best first). The sentence is similar.ts's own (`lookAlikeLine`): it
 * names what is shared and never says how this one will go.
 *
 * Renders nothing when `useLookAlikes(entryId)` finds none, so it takes no room. The look-alikes
 * are remembered by select.ts until an entry or the lists change; the sentence follows them and
 * the $ | R choice.
 */
import '../../styles/trades-study.css'
import { useMemo } from 'react'
import { lookAlikeLine } from '@shared/trades/similar'
import { openCompare } from '../actions'
import { useConfig, useEntry, useLookAlikes, useUnit } from '../select'

export interface LookAlikeLineProps {
  entryId: string
}

export function LookAlikeLine({ entryId }: LookAlikeLineProps) {
  const found = useLookAlikes(entryId)
  const entry = useEntry(entryId)
  const config = useConfig()
  const unit = useUnit()
  const best = found[0] ?? null
  const text = useMemo(() => (entry && best ? lookAlikeLine(entry, best, config, unit) : null), [entry, best, config, unit])
  if (!text || !best) return null
  const more = found.length - 1
  return (
    <p className="look-alike" data-testid="look-alike" data-match={best.entry.id}>
      <span className="look-alike-text">
        {text}
        {more > 0 ? <span className="look-alike-more"> And {more} more like this.</span> : null}
      </span>
      <button
        type="button"
        className="link-button look-alike-open"
        data-testid="look-alike-compare"
        onClick={() =>
          openCompare(
            entryId,
            found.map((each) => each.entry.id)
          )
        }
      >
        Side by side
      </button>
    </p>
  )
}
