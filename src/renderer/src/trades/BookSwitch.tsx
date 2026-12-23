/**
 * Eval | Funded (DAY.md 5.1): the tiny switch at the start of the strip that flips the whole tab
 * between his two calendars, and the quiet tag that says which calendar a page is in where the
 * strip is covered (a day's page, a trade's page, the hotkey's box, the import sheet).
 *
 * One native button with role="switch": both words always show, a click anywhere on it flips (it
 * is a flip, not a choice that ignores a click on the side already showing), Space and Enter work
 * as on any button (once each, however long they are held), ← and Home choose Eval, → and End Funded. Ctrl+Shift+E does the same from
 * anywhere in Trades (App.tsx). Screen readers hear "Funded calendar, switch, on/off", and every
 * flip says "Funded calendar." or "Eval calendar." (actions.ts `flipBook`).
 *
 * Funded is the step up, and looks it (styles/trades.css "Eval | Funded"): Eval is a plain knob in
 * the app's calm accent; Funded is gold turning to money green, with a soft glow. The knob squishes
 * under the press and springs across. Flipping to Funded lights the pill once (a shimmer, a few
 * glints that pop and fade, all inside 600 ms); flipping back to Eval is calm: the metal fades out
 * as gold and green, and never passes through another colour.
 */
import { useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { BOOK_NAME } from '@shared/trades/book'
import type { Book } from '@shared/trades/types'
import { motionReduced } from '../lib/flip'
import { keys } from '../lib/platform'
import { flipBook } from './actions'
import { useShowingBook } from './select'
import { topPage } from './store'

/** How long the flourish stays in the page: a little longer than its last glint (trades.css: 180 + 400 ms). */
const LIT_MS = 600

/**
 * Lit for a moment after a flip to Funded that he can see, and only then: a number that is new each
 * time, or 0. Never on mount (the switch remembered on Funded, a restart), never with Reduce motion,
 * never under an open page (a trade opened from Q flips the switch while the strip is covered). The
 * shimmer and the glints are in the page only while lit: `.trades` is hidden behind the other tabs,
 * and a CSS animation left on an element would play again each time the tab came back.
 */
function useLit(book: Book): number {
  const [lit, setLit] = useState(0)
  const last = useRef(book)
  // Before paint, so the light starts in the same frame as the knob.
  useLayoutEffect(() => {
    if (last.current === book) return
    last.current = book
    if (book !== 'funded' || motionReduced() || topPage()) return
    setLit((before) => before + 1)
    const done = window.setTimeout(() => setLit(0), LIT_MS)
    return () => {
      window.clearTimeout(done)
      setLit(0)
    }
  }, [book])
  return lit
}

/** A four-pointed glint, 10 across, around 0,0. */
const STAR = 'M0-5C.5-1.2 1.2-.5 5 0 1.2.5.5 1.2 0 5-.5 1.2-1.2.5-5 0-1.2-.5-.5-1.2 0-5Z'

/** Each glint: where it starts on Funded's side of the pill, how far it drifts, its size, when it pops (ms). */
const GLINTS: ReadonlyArray<{ coin?: true; x: number; y: number; dx: number; dy: number; size: number; at: number }> = [
  { x: 8, y: 6, dx: -5, dy: -7, size: 0.72, at: 70 },
  { x: 45, y: 6, dx: 9, dy: -6, size: 1, at: 110 },
  { x: 48, y: 18, dx: 10, dy: 5, size: 0.62, at: 180 },
  { x: 20, y: 19, dx: -4, dy: 8, size: 0.6, at: 150 },
  { coin: true, x: 32, y: 5, dx: 3, dy: -8, size: 1, at: 130 },
  { coin: true, x: 36, y: 19, dx: 4, dy: 8, size: 0.8, at: 90 }
]

/** The glints over Funded's side. Decoration only: no words, never in the way of the pointer. */
function Glints() {
  return (
    <svg className="book-glints" width="54" height="24" viewBox="0 0 54 24" aria-hidden="true" data-testid="book-glints">
      {GLINTS.map(({ coin, x, y, dx, dy, size, at }) => (
        <g key={`${x}|${y}`} transform={`translate(${x} ${y})`}>
          <g className="book-glint" style={{ '--dx': `${dx}px`, '--dy': `${dy}px`, '--size': size, '--at': `${at}ms` } as CSSProperties}>
            {coin ? (
              <>
                <circle className="book-coin" r="2.4" />
                <path className="book-coin-edge" d="M-1.1-.9A1.4 1.4 0 0 1 .5-1.3" />
              </>
            ) : (
              <path className="book-star" d={STAR} />
            )}
          </g>
        </g>
      ))}
    </svg>
  )
}

/** Eval | Funded: which calendar the whole tab shows. One click flips it (or Ctrl+Shift+E); ← → choose a side. */
export function BookSwitch() {
  const book = useShowingBook()
  const lit = useLit(book)
  return (
    <button
      type="button"
      role="switch"
      aria-checked={book === 'funded'}
      aria-label="Funded calendar"
      title={keys('Eval or Funded calendar (Ctrl+Shift+E)')}
      className="book-switch"
      data-book={book}
      data-testid="book-switch"
      onClick={() => flipBook()}
      onKeyDown={(event) => {
        // Held down, Enter clicks a button again and again: here one press is one flip, as Space's is.
        if (event.key === 'Enter' && event.repeat) {
          event.preventDefault()
          return
        }
        if (event.altKey || event.ctrlKey || event.metaKey) return
        const to: Book | null = event.key === 'ArrowLeft' || event.key === 'Home' ? 'eval' : event.key === 'ArrowRight' || event.key === 'End' ? 'funded' : null
        if (!to) return
        event.preventDefault()
        flipBook(to)
      }}
    >
      {/* The track clips the knob's little overshoot and the shimmer; the glints may leave the pill. */}
      <span className="book-track" aria-hidden="true">
        <span className="book-knob" />
        {lit > 0 ? <span key={lit} className="book-shine" data-testid="book-shine" /> : null}
      </span>
      <span className="book-side" data-side="eval" aria-hidden="true">
        Eval
      </span>
      <span className="book-side" data-side="funded" aria-hidden="true">
        Funded
      </span>
      {lit > 0 ? <Glints key={lit} /> : null}
    </button>
  )
}

/** "Eval" or "Funded", quietly, where the strip is covered (a page, the hotkey's box, the import sheet). */
export function BookTag({ book, testId, className = '' }: { book: Book; testId: string; className?: string }) {
  return (
    <span className={`book-tag ${className}`.trim()} data-book={book} data-testid={testId} title={`In your ${BOOK_NAME[book]} calendar`}>
      {BOOK_NAME[book]}
    </span>
  )
}
