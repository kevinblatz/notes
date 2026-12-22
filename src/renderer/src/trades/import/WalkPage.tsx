/**
 * Going through the day (DAY.md 5.4), opened from the day page by `openWalk(ids, index)`: the
 * trades that have no notes yet, one at a time. It is the trade page itself (entry/EntryPage
 * `TradeBody`) with the words first, open and in focus:
 *
 *   Enter          saves the words and opens the next trade (the page is replaced, not stacked)
 *   an empty Enter skips this one
 *   Shift+Enter    a new line
 *   Esc            saves and goes back to the day
 *   ‹ ›, Alt+← →   the trade before and after in the walk
 *
 * After the last one the day's page is back, with one line on what was done ("Notes on 3 trades.
 * 2 skipped."). A picture pasted or dropped meanwhile lands on the trade showing.
 * It fills <Page testId="walk-page">.
 */
import { useEffect, useRef } from 'react'
import { newId } from '../../lib/ids'
import { announce, toast } from '../../state/actions'
import { backPage, openDay, openWalk, registerPictureSink, roleOnArrival, toggleStar, updateEntry } from '../actions'
import { EntryBarEnd, TradeBar } from '../entry/EntryBar'
import { TradeBody, usePageKeys } from '../entry/EntryPage'
import { walkLine, type WalkTally } from '../entry/tradeview'
import { day as dayShort } from '../format'
import { useEntry, useToday } from '../select'
import { entryById, topPage } from '../store'
import { Page } from '../ui/Page'

export interface WalkPageProps {
  ids: string[]
  index: number
}

/** What each walk has done so far, trade by trade. The list of ids is handed on from trade to trade, so it names the walk. */
const walks = new WeakMap<string[], Map<string, boolean>>()

/** Remember one trade as written on or skipped (written wins when he comes back to it with ‹). */
function note(ids: string[], id: string, wrote: boolean): void {
  const done = walks.get(ids) ?? new Map<string, boolean>()
  walks.set(ids, done)
  done.set(id, wrote || done.get(id) === true)
}

function tallyOf(ids: string[]): WalkTally {
  const done = [...(walks.get(ids)?.values() ?? [])]
  return { written: done.filter(Boolean).length, skipped: done.filter((wrote) => !wrote).length }
}

/** Back to the day's page, saying once what the walk did. */
function leave(ids: string[], day: string | null): void {
  const tally = tallyOf(ids)
  backPage()
  if (day !== null) {
    const top = topPage()
    if (!(top?.kind === 'day' && top.day === day)) openDay(day)
  }
  if (tally.written + tally.skipped === 0) return
  const line = walkLine(tally)
  toast(line)
  announce(line)
}

export function WalkPage({ ids, index }: WalkPageProps) {
  const id = ids[index] ?? null
  const entry = useEntry(id)
  const today = useToday()
  const root = useRef<HTMLDivElement>(null)
  const day = entry?.data.day ?? null
  const last = index >= ids.length - 1

  const next = (wrote: boolean): void => {
    if (id) note(ids, id, wrote)
    if (last) leave(ids, day)
    else openWalk(ids, index + 1)
  }

  // A trade that is gone (trashed meanwhile) is passed over.
  const gone = entry === null
  useEffect(() => {
    if (!gone) return
    if (last) leave(ids, null)
    else openWalk(ids, index + 1)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gone, index])

  // A picture pasted or dropped while going through the day belongs to the trade showing.
  useEffect(() => {
    if (!id) return
    return registerPictureSink((metas) => {
      if (!entryById(id)) return false
      void updateEntry(id, (data) => {
        const role = roleOnArrival(data)
        return { ...data, shots: [...data.shots, ...metas.map((meta) => ({ id: newId(), attachmentId: meta.attachmentId, role, caption: meta.caption ?? '', width: meta.width, height: meta.height }))] }
      }, { hold: true })
      announce(metas.length === 1 ? 'Picture added.' : `${metas.length} pictures added.`)
      return true
    })
  }, [id])

  const previous = index > 0 ? () => openWalk(ids, index - 1) : null
  const onward = !last ? () => openWalk(ids, index + 1) : null
  usePageKeys(root, { onPrevious: previous, onNext: onward, onStar: id ? () => void toggleStar(id) : null })

  return (
    <Page
      testId="walk-page"
      className="entry-page"
      bar={
        <TradeBar
          backLabel={day ? dayShort(day, today) : 'Back'}
          onBack={() => leave(ids, day)}
          noun="Going through the day ·"
          position={{ index, total: ids.length, onPrevious: previous, onNext: onward }}
          end={entry ? <EntryBarEnd entry={entry} walking /> : null}
        />
      }
    >
      {entry ? (
        <TradeBody
          key={entry.id}
          ref={root}
          entry={entry}
          walk={{
            onNext: next,
            onLeave: (wrote) => {
              if (wrote && id) note(ids, id, true)
              leave(ids, day)
            }
          }}
        />
      ) : (
        <div ref={root} />
      )}
    </Page>
  )
}
