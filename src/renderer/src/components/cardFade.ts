import type { Place } from '@shared/search'
import { textRange } from '../lib/glow'

/** Where on the screen a card that is cut short stops being readable: from there down is its fade. Infinity when all of it shows. */
export function fadeOf(card: HTMLElement): number {
  const body = card.querySelector('.note-body')
  const prose = body?.querySelector('.prose')
  if (!body || !prose || prose.getBoundingClientRect().height <= body.getBoundingClientRect().height + 1) return Infinity
  const fade = parseFloat(getComputedStyle(prose, '::after').height) || 0
  // The top of the fade is as good as clear: those lines can be read, and clicked.
  return body.getBoundingClientRect().bottom - fade * 0.66
}

/** A place of a note on its card: the words there, and whether they can be seen. */
export function placeOnCard(card: HTMLElement, place: Place): { box: DOMRect; range: Range | null; seen: boolean } | null {
  const block = card.querySelector('.prose')?.childNodes[place.blockIndex]
  if (!(block instanceof HTMLElement)) return null
  const range = place.length > 0 ? textRange(block, place.textOffset, place.length) : null
  const box = (range ?? block).getBoundingClientRect()
  return { box, range, seen: box.bottom <= fadeOf(card) }
}
