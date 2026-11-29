/**
 * One entry's page (spec 6.3), opened over the strip by `openEntry(id)`: where one trade is
 * read, corrected and studied. The shell wraps it in the page layer (Esc is back one level, the
 * keyboard is moved in and given back); this fills <Page testId="entry-page">.
 *
 *   The bar      ← where he came from, "‹ 3 of 23 ›" over the Log's order (← → too, never while
 *                a text box has the caret), Saved, ★ model, Move to Trash, ⋯
 *   The page     the headline (day · market direction · setup; the mark, net, R, accounts); then
 *                the pictures, which lead; his words; the fact sheet with the legs editor in
 *                it; the look-alike line; the links. From 1180 px wide the fact sheet and what
 *                follows it sit in a right column that stays in view while the left scrolls.
 *
 * An entry that is gone (trashed elsewhere) closes its page quietly. Ctrl+Z takes back the last
 * journal action here too (the window's own, which counts an open page as the tab's ground).
 */
import '../../styles/trades-entry.css'
import { useEffect, useRef } from 'react'
import type { Entry } from '@shared/trades/types'
import { overlayDepth } from '../../lib/escape'
import { backPage, openEntry } from '../actions'
import { FactSheet } from '../facts/FactSheet'
import { EntryLinks } from '../links/EntryLinks'
import { LookAlikeLine } from '../links/LookAlikeLine'
import { useEntry, useLogRows, useQueryContext, useToday, useUnit } from '../select'
import { useTrades } from '../store'
import { AccountDots } from '../ui/AccountDots'
import { Mark, markName } from '../ui/Mark'
import { Page } from '../ui/Page'
import { PageBar } from '../ui/PageBar'
import { watchAttempts } from './attempts'
import { EntryBarEnd } from './EntryBar'
import { backLabel, headlineOfEntry, positionIn } from './model'
import { Pictures } from './Pictures'
import { Words } from './Words'

export interface EntryPageProps {
  entryId: string
}

/** A key pressed here belongs to the text he is typing, not to the page. */
function isTyping(target: EventTarget | null): boolean {
  const element = target as HTMLElement | null
  if (!element || !element.tagName) return false
  return element.isContentEditable || element.tagName === 'INPUT' || element.tagName === 'TEXTAREA' || element.tagName === 'SELECT'
}

/** Places where ← and → already mean something of their own: the role tabs, the picture, a radio group, a menu. */
const OWN_ARROWS = '[role="tablist"], [role="radiogroup"], [role="menu"], [role="listbox"], .entry-shot-frame'

/** ‹ or › pressed: the new page puts the keyboard back on the same button, so Enter can go on. */
let stepButton: 'Previous' | 'Next' | null = null
function step(to: string, button: 'Previous' | 'Next'): void {
  stepButton = button
  openEntry(to, { replace: true })
}

export function EntryPage({ entryId }: EntryPageProps) {
  const entry = useEntry(entryId)
  const today = useToday()
  const order = useLogRows().order
  const pages = useTrades((s) => s.pages)
  const view = useTrades((s) => s.config.ui.view)
  const root = useRef<HTMLDivElement>(null)
  const gone = entry === null

  const position = positionIn(order, entryId)
  const previous = position?.previous ?? null
  const next = position?.next ?? null

  // Trashed elsewhere, or gone with an import: the page closes without a word.
  useEffect(() => {
    if (gone) backPage()
  }, [gone])

  useEffect(() => watchAttempts(entryId), [entryId])

  // Moving to the next entry draws a new page: the keyboard stays on the page, not lost to the window.
  useEffect(() => {
    const layer = root.current?.closest<HTMLElement>('.trades-page')
    const button = stepButton
    stepButton = null
    if (!layer || !(document.activeElement === null || document.activeElement === document.body)) return
    const same = button ? layer.querySelector<HTMLButtonElement>(`.page-position button[aria-label="${button}"]:not(:disabled)`) : null
    ;(same ?? layer).focus({ preventScroll: true })
  }, [])

  // ← → walk the Log's order.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.defaultPrevented || event.altKey || event.metaKey || event.isComposing) return
      const layer = root.current?.closest('.trades-page')
      if (!layer || !(event.target instanceof Node) || !layer.contains(event.target)) return
      if (isTyping(event.target)) return
      // Only the page is open: no menu, popover or picture preview above it.
      if (overlayDepth() !== 1) return
      // Ctrl+Z is the window's (App.tsx counts the page as the tab's ground).
      if (event.ctrlKey) return
      if (event.shiftKey || (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight')) return
      if (event.target instanceof Element && event.target.closest(OWN_ARROWS)) return
      const to = event.key === 'ArrowLeft' ? previous : next
      if (!to) return
      event.preventDefault()
      openEntry(to, { replace: true })
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [previous, next])

  return (
    <Page
      testId="entry-page"
      className="entry-page"
      bar={
        <PageBar
          backLabel={backLabel(pages, view, today)}
          position={
            position
              ? {
                  index: position.index,
                  total: position.total,
                  onPrevious: previous ? () => step(previous, 'Previous') : null,
                  onNext: next ? () => step(next, 'Next') : null
                }
              : undefined
          }
          end={entry ? <EntryBarEnd entry={entry} /> : null}
        />
      }
    >
      {entry ? (
        <div ref={root} className="entry" data-entry={entryId}>
          <Headline entry={entry} />
          <div className="entry-columns">
            <div className="entry-main">
              <Pictures entryId={entryId} />
              <Words entryId={entryId} />
            </div>
            <aside className="entry-side" aria-label="Facts">
              <FactSheet entryId={entryId} mode="page" />
              <LookAlikeLine entryId={entryId} />
              <EntryLinks entryId={entryId} />
            </aside>
          </div>
        </div>
      ) : (
        <div ref={root} />
      )}
    </Page>
  )
}

/** "Wed Nov 25 · MES long · Silver Bullet", with the mark, net, R and the accounts' dots. */
function Headline({ entry }: { entry: Entry }) {
  const ctx = useQueryContext()
  const unit = useUnit()
  const head = headlineOfEntry(entry, ctx, unit)
  const said = head.missed ? 'Not taken' : markName(head.mark)
  return (
    <header className="entry-head" data-testid="entry-head">
      <h1 className="entry-title" data-testid="entry-title">
        {head.title}
      </h1>
      <div className="entry-figures" data-testid="entry-figures">
        {head.missed ? (
          <span className="entry-missed">Not taken</span>
        ) : head.noResult === 'no-trade' ? null : head.noResult === 'yet' ? (
          // Said in words: the mark alone is too small to tell "no result" from a figure.
          <span className="entry-no-result" data-testid="entry-no-result">
            <Mark mark="none" run={head.run} />
            no result yet
          </span>
        ) : (
          <Mark mark={head.mark} run={head.run} label={said} />
        )}
        {head.net ? (
          <span className="num is-strong entry-net" data-testid="entry-net">
            {head.net}
          </span>
        ) : null}
        {head.netNote ? <span className="entry-net-note">{head.netNote}</span> : null}
        {head.r ? (
          <span className="num entry-r" data-testid="entry-r">
            {head.r}
          </span>
        ) : null}
        {head.dots.length > 0 ? (
          <span className="entry-accounts" data-testid="entry-accounts">
            <AccountDots dots={head.dots} />
            {head.accounts ? <span className="entry-accounts-text">{head.accounts}</span> : null}
          </span>
        ) : null}
      </div>
    </header>
  )
}
