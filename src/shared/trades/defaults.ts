/**
 * What a new journal starts with. Lists are starting points the trader edits; no statistic is
 * ever pre-filled. The word lists (setups, confluences, states, mistakes) and the rules mirror
 * the paragraph reader's vocabulary (reader/lexicon.ts), which is their single source.
 */
import * as LX from './reader/lexicon'
import type { Arrangement, JournalConfig, JournalUi, Lens, ListItem, Rule, SavedView, TimeWindow } from './types'

export const DEFAULT_TIME_ZONE = 'America/New_York'

export const DEFAULT_LENS: Lens = { scope: { type: 'all' }, period: { type: 'all' }, filters: [], unit: 'money' }

export const DEFAULT_ARRANGEMENT: Arrangement = { group: 'day', sort: [{ by: 'when', dir: 'desc' }], layout: 'table', columns: null }

const h = (hours: number, minutes = 0): number => hours * 60 + minutes

/** New York clock. The five sessions cover the trading day without overlap; 17:00 to 18:00 is the daily break. */
export const DEFAULT_WINDOWS: TimeWindow[] = [
  { id: 'asia', name: 'Asia', kind: 'session', startMin: h(18), endMin: h(2) },
  { id: 'london', name: 'London', kind: 'session', startMin: h(2), endMin: h(7) },
  { id: 'ny-am', name: 'NY AM', kind: 'session', startMin: h(7), endMin: h(12) },
  { id: 'ny-lunch', name: 'NY lunch', kind: 'session', startMin: h(12), endMin: h(13) },
  { id: 'ny-pm', name: 'NY PM', kind: 'session', startMin: h(13), endMin: h(17) },
  { id: 'kz-asia', name: 'Asia killzone', kind: 'killzone', startMin: h(20), endMin: h(0) },
  { id: 'kz-london', name: 'London killzone', kind: 'killzone', startMin: h(2), endMin: h(5) },
  { id: 'kz-ny-am', name: 'NY AM killzone', kind: 'killzone', startMin: h(8, 30), endMin: h(11) },
  { id: 'kz-ny-pm', name: 'NY PM killzone', kind: 'killzone', startMin: h(13, 30), endMin: h(16) },
  { id: 'sb-london', name: 'Silver Bullet, London', kind: 'macro', startMin: h(3), endMin: h(4) },
  { id: 'sb-am', name: 'Silver Bullet, AM', kind: 'macro', startMin: h(10), endMin: h(11) },
  { id: 'sb-pm', name: 'Silver Bullet, PM', kind: 'macro', startMin: h(14), endMin: h(15) }
]

function view(id: string, name: string, lens: Partial<Lens>, arrangement: Partial<Arrangement>): SavedView {
  return { id, name, lens: { ...DEFAULT_LENS, ...lens }, arrangement: { ...DEFAULT_ARRANGEMENT, ...arrangement }, builtIn: true }
}

/** Filter values are group keys as query.ts `groupKeysOf` gives them. */
export const BUILT_IN_VIEWS: SavedView[] = [
  view('all', 'All trades', {}, {}),
  view('week', 'This week', { period: { type: 'week' } }, {}),
  view('by-setup', 'By setup', {}, { group: 'setup' }),
  view('not-looked-at', 'Not looked at yet', { filters: [{ dim: 'reviewed', values: ['no'], not: false }] }, { sort: [{ by: 'when', dir: 'asc' }] }),
  view('needs-notes', 'Needs your notes', { filters: [{ dim: 'noted', values: ['no'], not: false }] }, { sort: [{ by: 'when', dir: 'asc' }] }),
  view('mistakes', 'Mistakes', { filters: [{ dim: 'mistake', values: ['none'], not: true }] }, { group: 'mistake' }),
  view('got-away', 'Got away with it', { filters: [{ dim: 'plan', values: ['broke'], not: false }, { dim: 'outcome', values: ['win'], not: false }] }, {}),
  view('missed', 'Missed', { filters: [{ dim: 'kind', values: ['missed'], not: false }] }, {})
]

export const DEFAULT_UI: JournalUi = {
  view: 'log',
  lens: DEFAULT_LENS,
  arrangement: DEFAULT_ARRANGEMENT,
  activeViewId: 'all',
  calendarTint: 'money',
  statsPage: 'overview'
}

/** A list of the reader's vocabulary as the journal stores it. The name always counts, so it is not repeated as an alias. */
function listFrom(items: readonly LX.ListItem[]): ListItem[] {
  return items.map((item) => {
    const aliases = (item.aliases ?? '').split('|').filter((alias) => alias && alias !== item.name.toLowerCase())
    const strong = (item.strong ?? '').split('|').filter(Boolean)
    return strong.length > 0 ? { id: item.id, name: item.name, aliases, strong, archived: false } : { id: item.id, name: item.name, aliases, archived: false }
  })
}

export const DEFAULT_SETUPS: ListItem[] = listFrom(LX.DEFAULT_SETUPS)
export const DEFAULT_CONFLUENCES: ListItem[] = listFrom(LX.DEFAULT_CONFLUENCES)
export const DEFAULT_STATES: ListItem[] = listFrom(LX.DEFAULT_MINDSET)
export const DEFAULT_MISTAKES: ListItem[] = listFrom(LX.DEFAULT_MISTAKES)

/** Five rules on, and "Inside my time window" waiting until he sets his hours. */
export const DEFAULT_RULES: Rule[] = LX.DEFAULT_RULES.map((rule) => ({
  id: rule.id,
  text: rule.text,
  aliases: (rule.aliases ?? '').split('|').filter(Boolean),
  active: rule.active,
  archived: false,
  auto: rule.auto
}))

/** A fresh config each call (callers may mutate their copy). */
export function defaultJournalConfig(): JournalConfig {
  return structuredClone({
    version: 1 as const,
    profile: { name: '', timeZone: DEFAULT_TIME_ZONE, breakevenBandR100: 10, tradingWindow: null },
    accounts: [],
    groups: [],
    rules: DEFAULT_RULES,
    setups: DEFAULT_SETUPS,
    confluences: DEFAULT_CONFLUENCES,
    states: DEFAULT_STATES,
    mistakes: DEFAULT_MISTAKES,
    windows: DEFAULT_WINDOWS,
    views: BUILT_IN_VIEWS,
    ui: DEFAULT_UI
  })
}
