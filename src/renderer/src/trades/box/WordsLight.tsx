/**
 * The words behind the filled values, lit inside the box's own text field (spec 6.1 item 4).
 *
 * A text field cannot draw inside itself, so a transparent copy of its text lies exactly over
 * it (the way the spelling underlines do in components/SpellInput.tsx): same box, same font,
 * same line breaks, same scroll. Only the stretches a reading came from are marked, and only
 * the ones being pointed at are drawn. The copy never takes the pointer: the field stays the
 * field, and `piecesAt` tells which words a point on screen is over.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, type RefObject } from 'react'
import type { WordPiece } from './reading'

/** Style properties that decide where each character of the field's text is drawn. */
const COPIED = [
  'fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'fontStretch', 'fontVariant', 'fontFeatureSettings', 'fontVariationSettings', 'fontKerning',
  'letterSpacing', 'wordSpacing', 'textTransform', 'textIndent', 'textAlign', 'textRendering', 'lineHeight', 'tabSize',
  'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft',
  'borderTopWidth', 'borderRightWidth', 'borderBottomWidth', 'borderLeftWidth',
  'whiteSpace', 'overflowWrap', 'wordBreak', 'lineBreak', 'hyphens'
] as const

export interface WordsLightProps {
  field: RefObject<HTMLTextAreaElement | null>
  /** The paragraph the pieces index into: exactly what the field holds. */
  text: string
  pieces: readonly WordPiece[]
  /** Reader keys lit now. */
  lit: readonly string[]
}

export function WordsLight({ field, text, pieces, lit }: WordsLightProps) {
  const copy = useRef<HTMLDivElement>(null)
  const track = useRef<HTMLDivElement>(null)

  const place = useCallback(() => {
    const input = field.current
    const mirror = copy.current
    if (!input || !mirror) return
    const style = getComputedStyle(input)
    for (const key of COPIED) mirror.style[key] = style[key]
    mirror.style.left = `${input.offsetLeft}px`
    mirror.style.top = `${input.offsetTop}px`
    // Without the scroll bar: the copy's lines must break where the field's do.
    mirror.style.width = `${input.clientWidth + parseFloat(style.borderLeftWidth) + parseFloat(style.borderRightWidth)}px`
    mirror.style.height = `${input.offsetHeight}px`
    if (track.current) track.current.style.transform = input.scrollTop ? `translateY(${-input.scrollTop}px)` : ''
  }, [field])

  useLayoutEffect(() => {
    place()
    const input = field.current
    if (!input) return
    // The field grows with its text and with the window; it scrolls inside once it is tall.
    const observer = new ResizeObserver(place)
    observer.observe(input)
    input.addEventListener('scroll', place, { passive: true })
    return () => {
      observer.disconnect()
      input.removeEventListener('scroll', place)
    }
  }, [field, place, text])
  // A font still loading moves every word.
  useEffect(() => {
    document.fonts?.addEventListener('loadingdone', place)
    return () => document.fonts?.removeEventListener('loadingdone', place)
  }, [place])

  const parts: React.ReactNode[] = []
  let cursor = 0
  for (const piece of pieces) {
    if (piece.from > cursor) parts.push(text.slice(cursor, piece.from))
    const on = piece.keys.some((key) => lit.includes(key))
    parts.push(
      <span key={piece.from} className={`words-piece${on ? ' is-lit' : ''}`} data-keys={piece.keys.join('\n')}>
        {text.slice(piece.from, piece.to)}
      </span>
    )
    cursor = piece.to
  }
  if (cursor < text.length) parts.push(text.slice(cursor))

  return (
    <div ref={copy} className="words-light" aria-hidden="true" data-testid="words-light">
      <div ref={track} className="words-light-text">
        {parts}
      </div>
    </div>
  )
}

/** The reader keys of the words under a point on screen ([] when it is over none). */
export function keysAtPoint(box: HTMLElement | null, x: number, y: number): string[] {
  for (const span of Array.from(box?.querySelectorAll<HTMLElement>('.words-piece') ?? [])) {
    // A stretch may wrap over two lines: each of its boxes counts.
    for (const rect of Array.from(span.getClientRects())) {
      if (x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom) return (span.dataset.keys ?? '').split('\n').filter(Boolean)
    }
  }
  return []
}

/** The reader keys of the words the caret is in. */
export function keysAtCaret(pieces: readonly WordPiece[], caret: number): string[] {
  return pieces.find((piece) => piece.from <= caret && caret <= piece.to)?.keys ?? []
}
