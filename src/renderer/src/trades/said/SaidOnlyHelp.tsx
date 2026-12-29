/**
 * The one-time help for "said only" on a trade he typed himself (math.ts `isSaidOnly`): one plain
 * line where he first meets such a trade, the day page, with "Got it". It shows once in all: the
 * first page that shows it marks it seen, so it never comes back, there or anywhere, whether he
 * pressed "Got it" or not. The mark is kept in this window's own storage, as the day's unsent words
 * are (day/writeUp.ts): nothing in his journal is changed for it.
 */
import { useEffect, useState } from 'react'
import { SAID_ONLY_HELP } from './model'

/** Set once the help has shown (the moment, in ms). */
export const SAID_ONLY_HELP_KEY = 'tn.trades.saidOnlyHelp'


/** Whether the help has shown before. Storage that cannot be read counts as seen: never nag. */
function seenBefore(): boolean {
  try {
    return window.localStorage.getItem(SAID_ONLY_HELP_KEY) !== null
  } catch {
    return true
  }
}

function markSeen(): void {
  try {
    if (window.localStorage.getItem(SAID_ONLY_HELP_KEY) === null) window.localStorage.setItem(SAID_ONLY_HELP_KEY, String(Date.now()))
  } catch {
    // Then it may show once more another day; nothing else depends on it.
  }
}

export function SaidOnlyHelp() {
  // Decided once, as the page opens: a later page finds it seen.
  const [shown, setShown] = useState(() => !seenBefore())
  useEffect(() => {
    if (shown) markSeen()
  }, [shown])
  if (!shown) return null
  return (
    <p className="said-help" role="note" data-testid="said-only-help">
      <span>{SAID_ONLY_HELP}</span>
      <button type="button" className="link-button" onClick={() => setShown(false)} data-testid="said-only-help-close">
        Got it
      </button>
    </p>
  )
}
