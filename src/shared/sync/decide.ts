import type { Verdict, VersionMark } from './types'

/**
 * What to do with an item, from the marks of its two versions alone (docs/SYNC.md, "Versions").
 * One that a computer does not know is `undefined`: it comes in here, or goes over with our next state.
 */
export function decide(here: VersionMark | undefined, theirs: VersionMark | undefined): Verdict {
  if (!theirs) return here ? 'keep' : 'same'
  if (!here) return 'take'
  if (here.h === theirs.h) return 'same'
  const theyKnowOurs = theirs.seen.includes(here.v)
  const weKnowTheirs = here.seen.includes(theirs.v)
  if (theyKnowOurs !== weKnowTheirs) return theyKnowOurs ? 'take' : 'keep'
  if (!theyKnowOurs) return 'clash'
  // Each was made from the other (something was put back): both computers must pick the same one.
  return theirs.v > here.v ? 'take' : 'keep'
}
