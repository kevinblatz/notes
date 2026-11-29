/**
 * STUB (shell). Stage B3 "Study and links" replaces this file; the name and the props are the contract.
 *
 * The study player (spec 6.7) over the entries `ids`, showing the one at `index`. Opened over the
 * strip by `openStudy(ids, index)`; moving on calls it again with the next index (the page is
 * replaced, not stacked). It fills <Page testId="study-player" bar={<PageBar … />}>.
 */
import '../../styles/trades-study.css'
import { openStudy } from '../actions'
import { Page } from '../ui/Page'
import { PageBar } from '../ui/PageBar'

export interface StudyPlayerProps {
  ids: string[]
  index: number
}

export function StudyPlayer({ ids, index }: StudyPlayerProps) {
  const position = {
    index,
    total: ids.length,
    onPrevious: index > 0 ? () => openStudy(ids, index - 1) : null,
    onNext: index < ids.length - 1 ? () => openStudy(ids, index + 1) : null
  }
  return (
    <Page testId="study-player" bar={<PageBar backLabel="Study" position={position} />}>
      {null}
    </Page>
  )
}
