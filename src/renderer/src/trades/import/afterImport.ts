/**
 * What an import leaves on screen after it: its toast ("8 trades imported for Wed Nov 18 · Undo")
 * lasts only until the page changes. The import opens the day's page, and that page shows what
 * came in (Ctrl+Z still takes the import back), so a second Undo beside the day's own never
 * stays over it, nor over a trade he opens later. No timer: the shell ends it on a page change
 * (TradesRoot), and a new review ends it too (its button is where the toast sits).
 */
import { dismissToast } from '../../state/actions'

let held: number | null = null

/** The import's toast, just shown. */
export function holdImportToast(id: number): void {
  held = id
}

/** The page changed, or a new review opened: the import's toast goes. */
export function endImportToast(): void {
  if (held === null) return
  dismissToast(held)
  held = null
}
