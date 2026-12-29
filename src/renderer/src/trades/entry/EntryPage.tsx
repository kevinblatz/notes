/**
 * One trade's page (DAY.md 5.4), opened over the strip by `openEntry(id)`: where a trade is
 * studied. The shell wraps it in the page layer (Esc is back one level, the keyboard is moved in
 * and given back); this fills <Page testId="entry-page">.
 *
 *   The bar      ← where he came from, "Trade 3 of 11" with ‹ › through its day (Alt+← and Alt+→),
 *                Saved, the star (S), Move to Trash, ⋯
 *   The hero     the chart of this one trade on a stage with real zoom (two thirds from 900 px,
 *                on top when narrower), and beside it the trade's numbers, the money first
 *   Under it     its name; confluences and setup as chips he ticks; what he wrote, with the key
 *                ideas marked; the review; his notes around the trade (q/notes/AroundTrade.tsx);
 *                the look-alike line; the notes linked with it
 *
 * `TradeBody` is the page without its frame: going through the day (import/WalkPage.tsx) draws
 * the same body with the words first and in focus.
 *
 * An entry that is gone (trashed elsewhere) closes its page quietly. Ctrl+Z takes back the last
 * journal action here too (the window's own, which counts an open page as the tab's ground).
 */
import '../../styles/trades-entry.css'
import '../../styles/trades-trade.css'
import { lazy, Suspense, useEffect, useMemo, useRef } from 'react'
import { bookOf } from '@shared/trades/book'
import { tradeNumbers } from '@shared/trades/query'
import type { Entry } from '@shared/trades/types'
import { NotesAroundTrade } from '../../q/notes/AroundTrade'
import { backPage, openEntry, toggleStar } from '../actions'
import { EntryLinks } from '../links/EntryLinks'
import { LookAlikeLine } from '../links/LookAlikeLine'
import { SaidOnly } from '../said/SaidOnly'
import { useDayTrades, useEntry, useToday } from '../select'
import { useTrades } from '../store'
import { Page } from '../ui/Page'
import { watchAttempts } from './attempts'
import { EntryBarEnd, TradeBar } from './EntryBar'
import { backLabel, placeInDay, positionIn } from './model'
import { Numbers } from './Numbers'
import { Pictures } from './Pictures'
import { Tags } from './Tags'
import { Words, type WalkWords } from './Words'

const TradeReview = lazy(() => import('./TradeReview'))

export interface EntryPageProps {
  entryId: string
}

/** A key pressed here belongs to the text he is typing, not to the page. */
function isTyping(target: EventTarget | null): boolean {
  const element = target as HTMLElement | null
  if (!element || !element.tagName) return false
  return element.isContentEditable || element.tagName === 'INPUT' || element.tagName === 'TEXTAREA' || element.tagName === 'SELECT'
}

/** A menu, a popover, the picture in Full window: the page's own keys wait until it is closed. */
const overlayOpen = (): boolean => document.querySelector('[data-overlay]') !== null

/**
 * The page's keys, heard on the window while the page is the one showing:
 *   Alt+← Alt+→   the trade before and after (also while typing: they mean nothing in a text box)
 *   S             the star, unless he is typing
 */
export function usePageKeys(root: React.RefObject<HTMLElement | null>, keys: { onPrevious: (() => void) | null; onNext: (() => void) | null; onStar: (() => void) | null }): void {
  const latest = useRef(keys)
  latest.current = keys
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.isComposing) return
      const layer = root.current?.closest<HTMLElement>('.trades-page')
      if (!layer || !(event.target instanceof Node) || overlayOpen()) return
      // Inside the page; or nowhere at all (what had the keyboard was just removed) while the page shows.
      if (!layer.contains(event.target) && !(event.target === document.body && layer.offsetParent !== null)) return
      const now = latest.current
      if (event.altKey && !event.shiftKey && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
        const go = event.key === 'ArrowLeft' ? now.onPrevious : now.onNext
        event.preventDefault()
        go?.()
      } else if (!event.altKey && !event.shiftKey && (event.key === 's' || event.key === 'S') && now.onStar && !isTyping(event.target)) {
        event.preventDefault()
        now.onStar()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [root])
}

/** ‹ or › pressed: the new page puts the keyboard back on the same button, so Enter can go on. */
let stepButton: 'trade-previous' | 'trade-next' | null = null
function step(to: string, button: 'trade-previous' | 'trade-next' | null): void {
  stepButton = button
  openEntry(to, { replace: true })
}

export function EntryPage({ entryId }: EntryPageProps) {
  const entry = useEntry(entryId)
  const today = useToday()
  // Its day's trades in its own calendar: "Trade 3 of 11" and ‹ › walk them.
  const dayTrades = useDayTrades(entry?.data.day ?? '', entry ? bookOf(entry.data) : undefined)
  const pages = useTrades((s) => s.pages)
  const way = useTrades((s) => s.cameFrom[s.cameFrom.length - 1])
  const view = useTrades((s) => s.config.ui.view)
  const root = useRef<HTMLDivElement>(null)
  const gone = entry === null

  // ‹ › step through every entry of the day; the bar numbers the trades that count (query.ts `tradeNumbers`).
  const position = positionIn(dayTrades.map((trade) => trade.id), entryId)
  const previous = position?.previous ?? null
  const next = position?.next ?? null
  const numbers = useMemo(() => tradeNumbers(dayTrades), [dayTrades])
  const place = entry ? placeInDay(entry.data, numbers.get(entryId) ?? null, numbers.size) : null

  // Trashed elsewhere, or gone with an import: the page closes without a word.
  useEffect(() => {
    if (gone) backPage()
  }, [gone])

  // Moving to the next trade draws a new page: the keyboard stays on the page, not lost to the window.
  useEffect(() => {
    const layer = root.current?.closest<HTMLElement>('.trades-page')
    const button = stepButton
    stepButton = null
    if (!layer || !(document.activeElement === null || document.activeElement === document.body)) return
    const same = button ? layer.querySelector<HTMLButtonElement>(`[data-testid="${button}"]:not(:disabled)`) : null
    ;(same ?? layer).focus({ preventScroll: true })
  }, [])

  usePageKeys(root, {
    onPrevious: previous ? () => step(previous, null) : null,
    onNext: next ? () => step(next, null) : null,
    onStar: entry ? () => void toggleStar(entryId) : null
  })

  return (
    <Page
      testId="entry-page"
      className="entry-page"
      bar={
        <TradeBar
          backLabel={backLabel(pages, view, today, way)}
          noun="Trade"
          position={position && place ? { ...place, label: place.label ?? undefined, onPrevious: previous ? () => step(previous, 'trade-previous') : null, onNext: next ? () => step(next, 'trade-next') : null } : null}
          end={entry ? <EntryBarEnd entry={entry} /> : null}
        />
      }
    >
      {entry ? <TradeBody ref={root} entry={entry} /> : <div ref={root} />}
    </Page>
  )
}

/** The page under its bar. With `walk` the words come first, open and in focus. */
export function TradeBody({ entry, walk, ref }: { entry: Entry; walk?: WalkWords; ref?: React.Ref<HTMLDivElement> }) {
  useEffect(() => watchAttempts(entry.id), [entry.id])
  return (
    <div ref={ref} className={`entry trade${walk ? ' is-walk' : ''}`} data-entry={entry.id} data-kind={entry.data.kind}>
      {walk ? <Words entryId={entry.id} walk={walk} /> : null}
      <div className="trade-hero">
        <Pictures entryId={entry.id} />
        <Numbers entry={entry} />
      </div>
      <div className="trade-body">
        <SaidOnly entry={entry} />
        <Tags entry={entry} />
        {walk ? null : <Words entryId={entry.id} />}
        {!walk && entry.data.kind === 'trade' && !entry.data.missed && !entry.data.draft && (
          <Suspense fallback={null}>
            <TradeReview key={entry.id} entry={entry} />
          </Suspense>
        )}
        <NotesAroundTrade entry={entry} />
        <LookAlikeLine entryId={entry.id} />
        <EntryLinks entryId={entry.id} />
      </div>
    </div>
  )
}
