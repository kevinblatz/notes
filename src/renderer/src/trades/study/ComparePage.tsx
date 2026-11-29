/**
 * STUB (shell). Stage B3 "Study and links" replaces this file; the name and the props are the contract.
 *
 * Side by side (spec 6.7): the entry `pinnedId` stays, the entries of `otherIds` flip against it.
 * Opened over the strip by `openCompare(pinnedId, otherIds)`. It fills
 * <Page testId="compare" bar={<PageBar … />}>.
 */
import '../../styles/trades-study.css'
import { Page } from '../ui/Page'
import { PageBar } from '../ui/PageBar'

export interface ComparePageProps {
  pinnedId: string
  otherIds: string[]
}

export function ComparePage(_props: ComparePageProps) {
  return (
    <Page testId="compare" bar={<PageBar backLabel="Back">Side by side</PageBar>}>
      {null}
    </Page>
  )
}
