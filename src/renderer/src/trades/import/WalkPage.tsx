/**
 * STUB (shell). The import package replaces this file; the name and the props are the contract.
 *
 * Going through trades that need notes, one at a time (IMPORT.md 5.3). Opened over the strip by
 * `openWalk(ids, index)`; moving on calls it again with the next index (the page is replaced, not
 * stacked). It fills <Page testId="walk-page" bar={<PageBar … />}>.
 */
import { openWalk } from '../actions'
import { Page } from '../ui/Page'
import { PageBar } from '../ui/PageBar'

export interface WalkPageProps {
  ids: string[]
  index: number
}

export function WalkPage({ ids, index }: WalkPageProps) {
  const position = {
    index,
    total: ids.length,
    onPrevious: index > 0 ? () => openWalk(ids, index - 1) : null,
    onNext: index < ids.length - 1 ? () => openWalk(ids, index + 1) : null
  }
  return (
    <Page testId="walk-page" bar={<PageBar backLabel="Back" position={position} />}>
      {null}
    </Page>
  )
}
