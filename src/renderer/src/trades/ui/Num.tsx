/**
 * A figure: tabular numerals, right-aligned in a column, always in ink (colour sits on the mark,
 * never on the number). `strong` is for net (weight 600); `muted` for an early or worked-out value.
 * Renders nothing for null, so a caller can pass a formatter's answer straight in.
 */
import type { ReactNode } from 'react'

export function Num({ children, strong, muted, className }: { children: ReactNode; strong?: boolean; muted?: boolean; className?: string }) {
  if (children === null || children === undefined || children === '') return null
  return <span className={`num${strong ? ' is-strong' : ''}${muted ? ' is-muted' : ''}${className ? ` ${className}` : ''}`}>{children}</span>
}
