/**
 * STUB (shell). Stage B2 "Entry page" replaces this file; the name and the props are the contract.
 *
 * One entry's page (spec 6.3), opened over the strip by `openEntry(id)`. The shell wraps it in
 * the page layer (Esc is "back one level", the keyboard is moved in and given back); the page
 * fills <Page testId="entry-page" bar={<PageBar … />}>. ← → move through the Log's arrangement
 * with `openEntry(id, { replace: true })`.
 *
 * This stand-in shows the paragraph under a Back bar, with Move to Trash.
 */
import '../../styles/trades-entry.css'
import { Trash2 } from 'lucide-react'
import { IconButton } from '../../components/ui'
import { trashEntry } from '../actions'
import { day } from '../format'
import { useEntry, useToday } from '../select'
import { Page } from '../ui/Page'
import { PageBar } from '../ui/PageBar'

export interface EntryPageProps {
  entryId: string
}

export function EntryPage({ entryId }: EntryPageProps) {
  const entry = useEntry(entryId)
  const today = useToday()
  return (
    <Page
      testId="entry-page"
      bar={
        <PageBar
          backLabel="Log"
          end={
            <IconButton label="Move to Trash" onClick={() => void trashEntry(entryId)} data-testid="entry-trash">
              <Trash2 size={15} />
            </IconButton>
          }
        >
          {entry ? day(entry.data.day, today) : null}
        </PageBar>
      }
    >
      {entry ? (
        <p className="stub-words" data-testid="entry-words">
          {entry.data.rawText}
        </p>
      ) : null}
    </Page>
  )
}
