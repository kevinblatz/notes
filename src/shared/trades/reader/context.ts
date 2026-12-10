/**
 * What the reader is told about the trader before it reads: the journal's own lists, accounts and
 * rules, turned into the small shapes the reader works on. This is the only place that knows both
 * the stored config and the reader's vocabulary tables.
 */
import type { Speller } from '../../spelling'
import { journalClock } from '../time'
import type { Entry, JournalConfig, ListItem, Rule } from '../types'
import * as LX from './lexicon'
import type { ReaderContext } from './read'

/** An alias as the reader's tables hold it: lower case, straight apostrophes, and never the separator. */
function aliasText(text: string): string {
  return text.replace(/[’‘]/g, "'").replace(/\|/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase()
}

function joined(texts: readonly string[] | undefined): string | undefined {
  const list = (texts ?? []).map(aliasText).filter(Boolean)
  return list.length > 0 ? list.join('|') : undefined
}

/** Archived items stay on old entries; the reader no longer matches them. */
function listFor(items: readonly ListItem[]): LX.ListItem[] {
  return items.filter((item) => !item.archived).map((item) => ({ id: item.id, name: item.name, aliases: joined(item.aliases), strong: joined(item.strong) }))
}

/** Only the rules a new entry carries can be answered from words: active and not archived. */
function rulesFor(rules: readonly Rule[]): LX.RuleItem[] {
  return rules.filter((rule) => rule.active && !rule.archived).map((rule) => ({ id: rule.id, text: rule.text, aliases: joined(rule.aliases) }))
}

/** The instrument of the latest logged entry that has one: it settles "micros", and never fills by itself. */
export function lastInstrumentOf(history: readonly Entry[]): string | null {
  let latest: Entry | null = null
  for (const entry of history) {
    if (entry.deletedAt !== null || entry.data.draft || entry.data.instrument === null) continue
    if (!latest || entry.data.loggedAt > latest.data.loggedAt) latest = entry
  }
  return latest?.data.instrument ?? null
}

/**
 * The reader's context for one reading.
 *   history     the journal's entries (drafts and trashed ones are passed over);
 *   now         the moment of logging;
 *   speller     the app's corrector, or null before the word list has loaded;
 *   refPrices   a recent chart price per instrument in hundredths (from a snapshot caption), when there is one.
 */
export function readerContext(config: JournalConfig, history: readonly Entry[], now: number, speller: Speller | null, refPrices: Readonly<Record<string, number>> | null = null): ReaderContext {
  const context: ReaderContext = {
    now,
    today: journalClock(now, config.profile.timeZone).date,
    speller,
    instruments: LX.DEFAULT_INSTRUMENTS,
    lastInstrument: lastInstrumentOf(history),
    // Archived accounts are passed along marked as such: the reader matches no name of theirs and counts none of them.
    accounts: config.accounts.map((account) => ({
      id: account.id,
      name: account.name,
      firm: account.firm.trim() ? account.firm.trim() : null,
      kind: account.kind,
      size: account.sizeCents === null ? null : Math.round(account.sizeCents / 100),
      archived: account.archived,
      // His own words for it are read as its name.
      ...(joined(account.aliases) ? { aliases: joined(account.aliases) } : {})
    })),
    groups: config.groups.map((group) => ({ id: group.id, name: group.name, accountIds: group.members.map((member) => member.accountId) })),
    setups: listFor(config.setups),
    confluences: listFor(config.confluences),
    mindset: listFor(config.states),
    mistakes: listFor(config.mistakes),
    rules: rulesFor(config.rules)
  }
  if (refPrices && Object.keys(refPrices).length > 0) context.refPrice100 = { ...refPrices }
  return context
}
