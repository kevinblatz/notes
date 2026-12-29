/**
 * A setup he tells Q he passes on ("I'm passing on the short, no shift yet", "Log a setup I passed on: MES
 * short at 9:20"), as the entry the day box makes of one it reads (shared/trades/dayreader/plan.ts):
 * "Didn't take it", with the side, the level, the time and the market he said, what he saw and how he felt
 * read from his words, and nothing of a trade. What he does not say comes from what he told Q he was
 * looking at just before, and for a pass he makes now, its minute from the clock.
 */
import { passesIn, type Pass } from '@shared/reading/pass'
import type { InstrumentKey } from '@shared/risk'
import type { Speller } from '@shared/spelling'
import { dayContextFor } from '@shared/trades/dayreader'
import { readPassInto, setByHand } from '@shared/trades/reader/apply'
import { readerContext } from '@shared/trades/reader/context'
import { journalClock } from '@shared/trades/time'
import type { Entry, EntryData, JournalConfig } from '@shared/trades/types'
import { cleanSpeech, type Moment } from '../research/decisions'

/** What is known beside his words. */
export interface PassContext extends Partial<Pick<Moment, 'symbol' | 'direction'>> {
  /** When he told Q. */
  at: number
  /** The words of the idea he told Q, when this is what became of it. */
  idea?: string
}

/** "I'm passing", "pass on this one", "log a pass on the short": what he did, as he writes it afterwards and as the readers of his words know it. */
const TOLD = /^(?:(?:log|mark|save)\s+(?:(?:a|this)\s+)?|i(?:['’]?m|\s+am|\s+just)?\s+)?(?:pass(?:ing|ed)?|(skipp)ed)\b(\s+on\b)?/i
const asPassed = (words: string): string => cleanSpeech(words).replace(TOLD, (_all, skipped?: string, on?: string) => (skipped ? 'I skipped' : on ? 'I passed on' : 'I passed on it'))
/** He does it as he says it. "Skipped the short this morning" names no minute, and a wrong one is worse than none. */
const NOW = /^(?:(?:(?:log|mark|save)\s+(?:(?:a|this)\s+)?|i(?:['’]?m|\s+am)?\s+)?pass(?:ing)?\b|(?:i\s+)?just\s+(?:passed|skipped)\b)/i

const MARKETS: readonly InstrumentKey[] = ['ES', 'MES', 'NQ', 'MNQ']

/** `base`: the entry of `words` as far as it is known (a new one, or what Q read of them as of a trade). */
export function passedSetup(base: EntryData, words: string, { at, idea = '', symbol, direction }: PassContext, config: JournalConfig, entries: readonly Entry[], speller: Speller | null): EntryData {
  const context = dayContextFor(base.day, entries, config, { speller })
  const said: Partial<Pass> = passesIn([idea, asPassed(words)].filter(Boolean).join('\n'), { speller, instrument: context.instrument }).at(-1) ?? {}
  let data: EntryData = { ...base, draft: false, kind: 'trade', missed: true, legs: [], contracts: null, rules: [], rawText: [idea, words].filter(Boolean).join('\n') }
  const market = said.market ?? (data.instrument === null ? MARKETS.find((key) => key === symbol) : null)
  const side = said.side ?? (data.direction === null ? direction : null)
  const minute = said.minute ?? (data.entryMin === null && (idea || NOW.test(cleanSpeech(words))) ? journalClock(at, config.profile.timeZone).minutes : null)
  if (market) data = setByHand(data, 'instrument', market, config)
  // The day's market when he names none: a stand-in, not his word.
  else if (data.instrument === null && context.instrument) data = { ...data, instrument: context.instrument, origins: { ...data.origins, instrument: { from: 'default' } } }
  if (side) data = setByHand(data, 'direction', side, config)
  if (said.price != null) data = setByHand(data, 'entryPrice', said.price, config)
  if (minute !== null) data = setByHand(data, 'entryMin', minute, config)
  return readPassInto(data, readerContext(config, [], at, speller), config)
}
