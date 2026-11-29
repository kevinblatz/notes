/**
 * STUB (shell). Stage B1 "Capture" replaces this file; the name and the props are the contract.
 *
 * The fact sheet of one entry (spec 6.2): one component for the receipt, the entry page and compare.
 *   mode 'receipt'   only what was filled, in the box after Enter
 *   mode 'page'      everything, editable, on the entry page
 *   mode 'compare'   read-only, one of two side by side
 */
import '../../styles/trades-box.css'

export interface FactSheetProps {
  entryId: string
  mode: 'receipt' | 'page' | 'compare'
}

export function FactSheet({ entryId, mode }: FactSheetProps) {
  return <div className="trades-stub" data-testid="fact-sheet" data-mode={mode} data-entry={entryId} />
}
