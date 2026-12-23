/**
 * Which row of the Log is selected. Kept outside the view so it is still there after a visit to
 * Calendar or Stats, and named by entry (and the heading it stands under, since a grouping can
 * repeat an entry), so it survives sorting and regrouping.
 */
import { create } from 'zustand'

export interface Selected {
  id: string
  /** The key of the group heading it was selected under; null when the Log was not grouped. */
  group: string | null
}

export const useLogSelection = create<{ selected: Selected | null }>(() => ({ selected: null }))

export function selectRow(selected: Selected | null): void {
  const now = useLogSelection.getState().selected
  if (now?.id === selected?.id && now?.group === selected?.group) return
  useLogSelection.setState({ selected })
}
