/**
 * One quiet line that offers the copier's export waiting in Downloads (IMPORT.md 5.1):
 * "New in Downloads: orders_history_1.csv, 2 min ago · Import · Not now". Drawn only when there
 * is something to offer. Import reads the files (by their ids) into the review sheet; Not now
 * remembers them so they are not offered again. The time is as it was when the folder was last
 * looked at: nothing here ticks.
 */
import '../../styles/trades-import.css'
import { useState } from 'react'
import { dismissOffers, importOffers, useDownloads, useOffers } from './downloads'
import { agoText } from './offers'

export function DownloadsLine() {
  const offers = useOffers()
  const at = useDownloads((s) => s.at)
  const [busy, setBusy] = useState(false)
  if (offers.length === 0) return null
  const newest = offers.reduce((a, b) => (b.modifiedAt > a.modifiedAt ? b : a))
  const more = offers.length - 1
  return (
    <div className="downloads-line" role="group" aria-label="New in Downloads" data-testid="downloads-line">
      <span className="downloads-line-text" role="status">
        New in Downloads: <span className="downloads-line-name">{newest.name}</span>
        {more > 0 ? ` and ${more} more` : ''}, {agoText(at - newest.modifiedAt)}
      </span>
      <button
        type="button"
        className="small-button"
        disabled={busy}
        data-testid="downloads-import"
        onClick={() => {
          setBusy(true)
          void importOffers(offers).finally(() => setBusy(false))
        }}
      >
        Import
      </button>
      <button
        type="button"
        className="ghost-button"
        data-testid="downloads-dismiss"
        onClick={(event) => {
          // The line goes: the keyboard moves to what it sat on.
          const home = event.currentTarget.closest<HTMLElement>('.trades-page') ?? event.currentTarget.closest<HTMLElement>('.trades')
          dismissOffers(offers)
          home?.focus({ preventScroll: true })
        }}
      >
        Not now
      </button>
    </div>
  )
}
