/**
 * "Not saved · Try again" on the entry page. What he wrote or set himself stays in the window when
 * its write fails (actions.ts `hold`): "Try again" only writes it now instead of a little later.
 * A step the app takes back when its write fails (a move to the other calendar) would be gone:
 * this keeps, for the entry the page shows, the data that was last on screen before such a roll
 * back, so "Try again" can save that once more. It reads the store and never sets it.
 *
 * Any change counts, from the page itself or from the fact sheet and the legs editor inside it.
 */
import type { EntryData } from '@shared/trades/types'
import { isHeld, updateEntry, whenSaved } from '../actions'
import { entryById, useTrades } from '../store'

interface Watch {
  /** The data before the latest change the store showed. */
  before: EntryData | null
  current: EntryData | null
  /** What was on screen when the last write failed: "Try again" saves it. */
  lost: EntryData | null
}

const watches = new Map<string, Watch>()

/** Watch one entry while its page is open. Returns the function that stops watching. */
export function watchAttempts(id: string): () => void {
  const watch: Watch = { before: null, current: entryById(id)?.data ?? null, lost: null }
  watches.set(id, watch)
  let failed = useTrades.getState().failed[id] === true
  const off = useTrades.subscribe((state) => {
    const data = entryById(id, state)?.data ?? null
    if (data !== watch.current) {
      watch.before = watch.current
      watch.current = data
    }
    const nowFailed = state.failed[id] === true
    // The roll back lands just before the failure is flagged: what came before it is what he had.
    if (nowFailed && !failed) watch.lost = isHeld(id) ? null : watch.before
    if (!nowFailed) watch.lost = null
    failed = nowFailed
  })
  return () => {
    off()
    if (watches.get(id) === watch) watches.delete(id)
  }
}

/** Save again what the failed write held. Resolves true once it is stored. */
export function tryAgain(id: string): Promise<boolean> {
  if (isHeld(id)) return whenSaved(id)
  const lost = watches.get(id)?.lost ?? null
  // Nothing kept (the page opened after the failure): writing what is shown clears the state once it goes through.
  // Both are the whole trade, the calendars its accounts are in with it: a move that failed is made again.
  return updateEntry(id, (data) => (lost ? { ...lost, draft: data.draft } : { ...data }), { rebook: true })
}
