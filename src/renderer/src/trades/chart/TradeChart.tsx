/**
 * STUB (shell). The chart package replaces this file; the names and the props are the contract.
 *
 * One entry drawn on the day's chart (DAY.md 3 and 5.4, IMPORT.md 5.2). The day's chart pictures
 * live on the day's own record, each with its fit (how its pixels map to prices and moments).
 * The picture is never changed: the trade is drawn over it, live, from the entry's own numbers.
 *
 *   'trade'   the picture cropped around this trade with room around it: entry, exit, stop and target drawn
 *   'before'  cropped the same way and cut at the entry candle: what he saw when he took it
 *
 * Renders nothing when the day has no chart picture with a fit that holds this trade's time, or
 * when the entry has no In price to draw. The trade page then shows the trade's own pictures.
 */
export interface EntryChartProps {
  /** The entry's id: the component reads the entry and the day's record itself and redraws when either changes. */
  entryId: string
  view: 'trade' | 'before'
  /** Makes the picture a button (the trade page's stage opens it large). */
  onOpen?: () => void
  /** Width over height the crop aims for. Default 16 / 10. */
  aspect?: number
  className?: string
  testId?: string
}

export function EntryChart(_props: EntryChartProps) {
  return null
}

/** Whether EntryChart would draw something for this entry (so a page can lay itself out before it does). Stub: never. */
export function useHasEntryChart(_entryId: string): boolean {
  return false
}
