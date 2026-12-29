/**
 * Side by side (spec 6.7): the entry `pinnedId` stays on the left, the entries of `otherIds`
 * (best first, as the look-alike line found them) flip against it on the right with ‹ › and
 * ← →. Each side shows its picture (the same role where both have one), how it went and its plan;
 * above them "In common: …", and under each "Only here: …", in words from similar.ts, never as a
 * score. Each side's heading opens its entry page, and names its calendar when the two are in
 * different ones (Eval | Funded). Under 760 px the two sides stack.
 *
 * Opened over the strip by `openCompare(pinnedId, otherIds)`.
 */
import '../../styles/trades-study.css'
import { useEffect, useMemo, useRef, useState } from 'react'
import { bookOf } from '@shared/trades/book'
import type { Entry } from '@shared/trades/types'
import { backPage, openEntry } from '../actions'
import { BookTag } from '../BookSwitch'
import { EntryChart, useDrawnOn, useHasEntryChart } from '../chart/TradeChart'
import { FactSheet } from '../facts/FactSheet'
import { useConfig, useEntry, useToday } from '../select'
import { useTrades } from '../store'
import { Page } from '../ui/Page'
import { PageBar } from '../ui/PageBar'
import { ShotImage } from '../ui/ShotImage'
import { arrowsAreOwn, usePageKeys } from './keys'
import { compareFacts, pairedPictures, titleOf } from './model'
import { ResultLine } from './ResultLine'

export interface ComparePageProps {
  pinnedId: string
  otherIds: string[]
}

export function ComparePage({ pinnedId, otherIds }: ComparePageProps) {
  const pinned = useEntry(pinnedId)
  const entries = useTrades((s) => s.entries)
  const config = useConfig()
  const root = useRef<HTMLDivElement>(null)
  const others = useMemo(() => otherIds.filter((id) => id !== pinnedId && entries[id]), [otherIds, pinnedId, entries])
  const [at, setAt] = useState(0)
  const index = Math.max(0, Math.min(at, others.length - 1))
  const other = useEntry(others[index] ?? '')
  const gone = pinned === null || other === null

  // Moved to Trash elsewhere, or gone with an import: the page closes without a word.
  useEffect(() => {
    if (gone) backPage()
  }, [gone])

  const facts = useMemo(() => (pinned && other ? compareFacts(pinned, other, config) : null), [pinned, other, config])
  const pictures = useMemo(() => (pinned && other ? pairedPictures(pinned.data, other.data) : null), [pinned, other])

  // The one page where both calendars can show at once: two of one calendar need no tag.
  const tagged = pinned !== null && other !== null && bookOf(pinned.data) !== bookOf(other.data)

  // With no picture on either side no frame is drawn; with one, the other side keeps its place.
  const leftDrawn = useHasEntryChart(pinned?.id ?? '')
  const rightDrawn = useHasEntryChart(other?.id ?? '')
  const hasPictures = pictures !== null && (pictures.left !== null || pictures.right !== null || leftDrawn || rightDrawn)

  const previous = index > 0 ? () => setAt(index - 1) : null
  const next = index < others.length - 1 ? () => setAt(index + 1) : null
  usePageKeys(root, (event) => {
    if (event.shiftKey || (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') || arrowsAreOwn(event.target)) return false
    const step = event.key === 'ArrowLeft' ? previous : next
    step?.()
    return step !== null
  })

  return (
    <Page
      testId="compare"
      className="compare-page"
      bar={
        <PageBar backLabel="Back" position={others.length > 1 ? { index, total: others.length, onPrevious: previous, onNext: next } : undefined}>
          Side by side
        </PageBar>
      }
    >
      <div ref={root} className="compare">
        {pinned && other && facts && pictures ? (
          <>
            <p className="compare-common" data-testid="compare-common">
              <span className="compare-label">In common</span>
              <span className="compare-facts">{facts.common.length > 0 ? facts.common.join(' · ') : 'Nothing in particular'}</span>
            </p>
            <div className="compare-sides">
              <CompareSide entry={pinned} pinned tagged={tagged} only={facts.onlyLeft} picture={pictures.left} pictures={hasPictures} testId="compare-left" />
              <CompareSide key={other.id} entry={other} pinned={false} tagged={tagged} only={facts.onlyRight} picture={pictures.right} pictures={hasPictures} testId="compare-right" />
            </div>
          </>
        ) : null}
      </div>
    </Page>
  )
}

interface CompareSideProps {
  entry: Entry
  pinned: boolean
  only: string[]
  picture: ReturnType<typeof pairedPictures>['left']
  /** The two are in different calendars (Eval | Funded): each side then says which it is in. */
  tagged: boolean
  /** Either side has a picture: a side without one shows a quiet frame in its place. */
  pictures: boolean
  testId: string
}

function CompareSide({ entry, pinned, tagged, only, picture, pictures, testId }: CompareSideProps) {
  const config = useConfig()
  const today = useToday()
  const title = titleOf(entry.data, config, today)
  // The trade drawn on his chart of the day comes first: both sides then show the same kind of view.
  // Drawn on the kept candles it stands in for a picture he did not make.
  const drawn = useDrawnOn(entry.id)
  return (
    <section className={`compare-side${pinned ? ' is-pinned' : ''}`} data-testid={testId} data-entry={entry.id} aria-label={pinned ? `${title}, pinned` : title}>
      <header className="compare-side-head">
        <button type="button" className="compare-open" onClick={() => openEntry(entry.id)} title={`Open ${title}`}>
          {title}
        </button>
        {tagged ? <BookTag book={bookOf(entry.data)} testId={`${testId}-book`} /> : null}
        {pinned ? <span className="compare-pinned">pinned</span> : null}
      </header>
      {drawn === 'his' || (drawn && !picture) ? (
        <EntryChart entryId={entry.id} view="trade" className="compare-shot compare-drawn" testId={`${testId}-chart`} />
      ) : picture ? (
        <ShotImage shot={picture} className="compare-shot" />
      ) : pictures ? (
        <p className="compare-no-shot">No picture on this one</p>
      ) : null}
      <ResultLine entry={entry} testId={`${testId}-result`} />
      <p className="compare-only" data-testid={`${testId}-only`}>
        <span className="compare-label">Only here</span>
        <span className="compare-facts">{only.length > 0 ? only.join(' · ') : 'Nothing else'}</span>
      </p>
      <FactSheet entryId={entry.id} mode="compare" />
    </section>
  )
}
