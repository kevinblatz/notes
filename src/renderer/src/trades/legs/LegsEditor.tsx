/**
 * STUB (shell). Stage B2 "Entry page" replaces this file; the name and the props are the contract.
 *
 * The legs editor of one entry (spec 6.3): accounts with contract steppers, statuses, net and
 * fees, unnamed legs with "Name them". Opened from the fact sheet's Accounts row; `onClose`
 * closes it. Every change goes through `updateEntry`.
 */
import '../../styles/trades-entry.css'

export interface LegsEditorProps {
  entryId: string
  onClose: () => void
}

export function LegsEditor({ entryId }: LegsEditorProps) {
  return <div className="trades-stub" data-testid="legs-editor" data-entry={entryId} />
}
