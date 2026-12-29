/**
 * Which way a trade went in: an arrow and the word. Up and "Long", down and "Short". Drawn in
 * ink: the side is not the result, so it never wears the gain or loss colour.
 *
 *   direction   'long' | 'short'; null or undefined draws nothing
 *   short       the arrow alone (a narrow column); the word is still read out
 */
import { ArrowDown, ArrowUp } from 'lucide-react'
import type { Direction } from '@shared/trades/types'

const WORDS: Record<Direction, string> = { long: 'Long', short: 'Short' }

export function sideName(direction: Direction): string {
  return WORDS[direction]
}

export function Side({ direction, short = false, className }: { direction: Direction | null | undefined; short?: boolean; className?: string }) {
  if (!direction) return null
  const Arrow = direction === 'long' ? ArrowUp : ArrowDown
  return (
    <span className={`side is-${direction}${className ? ` ${className}` : ''}`} data-side={direction} role={short ? 'img' : undefined} aria-label={short ? WORDS[direction] : undefined}>
      <Arrow className="side-arrow" size={13} strokeWidth={2.4} aria-hidden="true" />
      {short ? null : <span className="side-word">{WORDS[direction]}</span>}
    </span>
  )
}
