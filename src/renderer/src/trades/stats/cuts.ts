/**
 * The cuts of the Edge page's breakdown (DAY.md 5.8) in words: what the picker offers and how it
 * is grouped, what each cut is called, and what the page says when a cut has nothing to show yet.
 * Pure, so the wording is tested where it is decided. The figures are stats.ts `cutBreakdown`.
 */
import { inNoFigure } from '@shared/trades/math'
import type { Cut, CutBreakdown } from '@shared/trades/stats'
import type { Entry } from '@shared/trades/types'
import { count } from '../format'

/** The control reads "Break my results down by" and then the cut he picked. */
export const CUT_LEAD = 'Break my results down by'
/** The one line under the control: what the rows are. */
export const CUT_LINE = 'Each row is the trades that share it, and what they made.'

const CUT_NAMES: Partial<Record<Cut, string>> = {
  session: 'Session',
  killzone: 'Killzone',
  hour: 'Hour of the day',
  weekday: 'Day of the week',
  setup: 'Setup',
  confluence: 'Confluence',
  together: 'Confluences together',
  direction: 'Direction',
  market: 'Market',
  state: 'State of mind',
  mistake: 'Mistake',
  starred: 'Starred',
  name: 'Name',
  plan: 'Plan',
  rule: 'Rule',
  account: 'Account'
}

/** What a cut is called in the control, in the picker and at the head of its column. */
export function cutName(cut: Cut): string {
  return CUT_NAMES[cut] ?? cut
}

export interface CutGroup {
  name: string
  cuts: Cut[]
}

/** The picker's groups, in order. The plan and the rules are offered only when he tracks rules. */
export function cutGroups(showRules: boolean): CutGroup[] {
  return [
    { name: 'When', cuts: ['session', 'killzone', 'hour', 'weekday'] },
    { name: 'What', cuts: ['setup', 'confluence', 'together', 'direction', 'market'] },
    { name: 'Me', cuts: ['state', 'mistake', 'starred', 'name', ...(showRules ? (['plan', 'rule'] as Cut[]) : [])] },
    { name: 'Accounts', cuts: ['account'] }
  ]
}

/** Whether the picker offers the cut. */
export function offersCut(cut: Cut, showRules: boolean): boolean {
  return cutGroups(showRules).some((group) => group.cuts.includes(cut))
}

/**
 * The cut the page opens on before he has picked one: his setups when a trade has one, else his
 * confluences, else the session (which every timed trade has), so the first table is never empty
 * when there are trades.
 */
export function firstCut(entries: readonly Entry[]): Cut {
  const taken = entries.filter((entry) => entry.deletedAt === null && !entry.data.draft && !inNoFigure(entry.data) && entry.data.kind !== 'day')
  if (taken.some((entry) => entry.data.setup !== null)) return 'setup'
  if (taken.some((entry) => entry.data.confluences.length > 0)) return 'confluence'
  return 'session'
}

const NO_TAGS: Partial<Record<Cut, string>> = {
  setup: 'No trade here has a setup yet. Pick one on a trade’s page and it shows up here.',
  confluence: 'No trade here has a confluence yet. Write about a day on its page: the confluences you mention go on its trades and show up here.',
  together: 'No trade here has two confluences yet. Write about a day on its page: the confluences you mention go on its trades and show up here.',
  state: 'No trade here has a state of mind yet. Write how you felt in a day’s write-up and it goes on the trade.',
  mistake: 'No trade here has a mistake marked yet.',
  starred: 'No starred trade here yet. Star the ones you want to come back to.',
  name: 'No trade here has a name yet. Give trades of the same idea the same name on their pages.',
  plan: 'No trade here has a rule answered yet.',
  rule: 'No trade here has a rule answered yet.'
}

/** What the page says in place of an empty table: what is missing and what to do about it. Null when there are rows. */
export function emptyText(table: Pick<CutBreakdown, 'cut' | 'empty' | 'atLeast'>): string | null {
  if (table.empty === null) return null
  if (table.empty === 'no-trades') return 'No trades in this view yet.'
  if (table.empty === 'no-tags') return NO_TAGS[table.cut] ?? 'Nothing to break down by yet.'
  if (table.cut === 'together') return `No two confluences are on ${count(table.atLeast, 'trade', 'trades')} together yet. A combination shows up from ${table.atLeast}.`
  if (table.cut === 'name') return `No name is on ${count(table.atLeast, 'trade', 'trades')} yet. Give trades of the same idea the same name and it shows up here.`
  return 'Nothing to break down by yet.'
}

/** The quiet line under a table that leaves rows out: what a row needs to be shown. Null when every row is. */
export function atLeastText(table: Pick<CutBreakdown, 'cut' | 'atLeast'>): string | null {
  if (table.atLeast <= 1) return null
  return table.cut === 'together'
    ? `Pairs and threes of confluences that at least ${table.atLeast} trades share. A trade is in every combination it holds.`
    : `Names that at least ${table.atLeast} trades share.`
}
