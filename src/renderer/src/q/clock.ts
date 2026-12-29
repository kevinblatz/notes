/** The clock the times he types are on, which need not be the journal's. */
import { CT } from '@shared/bias/clock'
import { computerZone, sameClock } from '@shared/trades/time'
import type { JournalConfig } from '@shared/trades/types'

/**
 * His computer's, where that one is Chicago's: "9:05" typed there is 9:05 in Chicago, also in a journal that was never
 * moved off New York's clock. On any other computer it is the journal's, as the journal's own pages take it.
 */
export const typedOn = (zone: string): string => (zone === CT || onChicago() ? CT : zone)

let known: boolean | null = null
/** Asked anew each time something is worked out, for he may take his computer along, and once for all of its trades. */
function onChicago(): boolean {
  if (known === null) {
    const computer = computerZone()
    known = computer !== null && sameClock(computer, CT, Date.now())
    queueMicrotask(() => {
      known = null
    })
  }
  return known
}

const kept = new WeakMap<JournalConfig, JournalConfig>()
/** The journal's settings as his notes are read by: on the clock he types on. The same object for the same settings. */
export function asTyped(config: JournalConfig): JournalConfig {
  const { profile } = config
  const zone = typedOn(profile.timeZone)
  if (zone === profile.timeZone) return config
  let own = kept.get(config)
  if (!own) kept.set(config, (own = { ...config, profile: { ...profile, timeZone: zone } }))
  return own
}
