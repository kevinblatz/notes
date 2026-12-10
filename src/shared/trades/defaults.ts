/**
 * What a new journal starts with. Lists are starting points the trader edits; no statistic is
 * ever pre-filled. The word lists (setups, confluences, states, mistakes) and the rules mirror
 * the paragraph reader's vocabulary (reader/lexicon.ts), which is their single source.
 */
import * as LX from './reader/lexicon'
import { isTimeZone, shiftWindows } from './time'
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

/** The Trades tab opens on the calendar (DAY.md 5.1) until he chooses another view. */
export const DEFAULT_UI: JournalUi = {
  view: 'calendar',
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

type WordList = 'setups' | 'confluences' | 'states' | 'mistakes'
const BUILT_IN: Record<WordList, ListItem[]> = { setups: DEFAULT_SETUPS, confluences: DEFAULT_CONFLUENCES, states: DEFAULT_STATES, mistakes: DEFAULT_MISTAKES }

/** The version of the built-in word lists. A journal remembers the one it has taken in (db.ts `startJournal`). */
export const WORD_LISTS_VERSION = 1

/**
 * What each version of the built-in lists brought, for a journal stored before it: a whole item
 * ('*'), or new spellings of an item that was there ("a|b"). `moved` spellings left one item for
 * another. Every spelling named here stands in the lists above (words-lists.test.ts holds that).
 */
export const WORD_LIST_NEWS: Array<{
  version: number
  added: Partial<Record<WordList, Record<string, string>>>
  moved: Array<{ spellings: string; from: [WordList, string]; to: [WordList, string] }>
}> = [
  {
    // 0.3.0: his states of mind the way he says them (DAY.md 2, principle 6).
    version: 1,
    added: {
      states: {
        impulsive: '*',
        hesitant: 'second guess|self doubt|selfdoubt|self doubting|doubting myself|doubted myself|doubt myself|doubt in myself|unsure|unsure of myself|not sure of myself|unconfident',
        fearful: 'scared out|scared out of it|scared me out|shook out|shook me out|shaken out|got shook|spooked out',
        impatient: 'in a hurry|woke up late|waking up late|woken up late|got up late|overslept|late to the desk|late to my desk|running late',
        angry: 'anger|rage|pissed|pissed off|livid'
      },
      mistakes: { revenge: 'revenge entry|make it all back|get it all back|making it back|getting it back|get my money back' },
      confluences: {
        eqh: 'eqhs|equal high|eq high|relative equal highs',
        eql: 'eqls|equal low|eq low|relative equal lows',
        'session-hl': 'ny highs|ny lows|session highs|session lows',
        sweep: 'liquidity sweeps|sweep of liquidity',
        displacement: 'displaces|displacements'
      }
    },
    moved: [
      { spellings: 'pissed|pissed off', from: ['states', 'frustrated'], to: ['states', 'angry'] },
      { spellings: 'impulse|impulsive|impulsively', from: ['mistakes', 'no-plan'], to: ['states', 'impulsive'] }
    ]
  }
]

/**
 * A stored journal takes in what the built-in lists gained since version `from`. Once per version:
 * the caller keeps the version (WORD_LISTS_VERSION) and never asks again, so what he removes
 * afterwards stays removed.
 *
 *   A whole new item is added at the end of its list, unless he already has one of that id or name.
 *   New spellings go to the built-in item they belong to when it is still his as built: there,
 *   not archived, under its built-in name. An item he deleted, archived or renamed stays as he
 *   left it. A spelling another item of that list already answers to stays with that item.
 *   A spelling that moved leaves its old item only when the new one now holds it.
 *
 * Returns the config given when nothing changes.
 */
export function withNewWords(config: JournalConfig, from: number): JournalConfig {
  const next = structuredClone(config)
  let changed = false
  const same = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase()
  const asBuilt = (list: WordList, id: string): ListItem | null => {
    const built = BUILT_IN[list].find((item) => item.id === id)
    const own = next[list].find((item) => item.id === id)
    return built && own && !own.archived && same(own.name, built.name) ? own : null
  }
  for (const news of WORD_LIST_NEWS) {
    if (news.version <= from) continue
    for (const [list, items] of Object.entries(news.added) as Array<[WordList, Record<string, string>]>) {
      for (const [id, spellings] of Object.entries(items)) {
        const built = BUILT_IN[list].find((item) => item.id === id)
        if (!built) continue
        // Words that are moving here may still stand on the item they leave.
        const arriving = new Set(news.moved.filter((move) => move.to[0] === list && move.to[1] === id && asBuilt(move.from[0], move.from[1])).flatMap((move) => move.spellings.split('|')))
        const taken = (spelling: string, but: ListItem | null): boolean => !arriving.has(spelling) && next[list].some((item) => item !== but && [item.name, ...item.aliases].some((word) => same(word, spelling)))
        if (spellings === '*') {
          if (next[list].some((item) => item.id === id || same(item.name, built.name)) || next[list].length >= MAX_LIST) continue
          const item = structuredClone(built)
          item.aliases = item.aliases.filter((alias) => !taken(alias, null))
          if (item.strong) item.strong = item.strong.filter((alias) => item.aliases.includes(alias) || same(alias, item.name))
          next[list].push(item)
          changed = true
          continue
        }
        const own = asBuilt(list, id)
        if (!own) continue
        for (const spelling of spellings.split('|')) {
          if (!built.aliases.includes(spelling) || own.aliases.some((alias) => same(alias, spelling)) || own.aliases.length >= MAX_SPELLINGS || taken(spelling, own)) continue
          own.aliases.push(spelling)
          if (built.strong?.includes(spelling) && own.strong && !own.strong.includes(spelling)) own.strong.push(spelling)
          changed = true
        }
      }
    }
    for (const move of news.moved) {
      const to = next[move.to[0]].find((item) => item.id === move.to[1])
      const source = asBuilt(move.from[0], move.from[1])
      if (!to || to.archived || !source) continue
      for (const spelling of move.spellings.split('|')) {
        if (![to.name, ...to.aliases].some((word) => same(word, spelling)) || !source.aliases.some((alias) => same(alias, spelling))) continue
        source.aliases = source.aliases.filter((alias) => !same(alias, spelling))
        if (source.strong) source.strong = source.strong.filter((alias) => !same(alias, spelling))
        changed = true
      }
    }
  }
  return changed ? next : config
}
/** As sanitize.ts keeps them (MAX_CONFIG_LIST, MAX_ALIASES); that module builds on this one, so the figures are repeated here. */
const MAX_LIST = 500
const MAX_SPELLINGS = 40

/** Five rules on, and "Inside my time window" waiting until he sets his hours. */
export const DEFAULT_RULES: Rule[] = LX.DEFAULT_RULES.map((rule) => ({
  id: rule.id,
  text: rule.text,
  aliases: (rule.aliases ?? '').split('|').filter(Boolean),
  active: rule.active,
  archived: false,
  auto: rule.auto
}))

/**
 * A fresh config each call (callers may mutate their copy).
 *
 * Without a zone: the New York journal every stored part is measured against (the sanitiser's
 * base, and what a journal of before 0.3.0 without a stored clock runs on).
 * With `zone` (this computer's clock): what a NEW journal starts with (DAY.md 3). Its clock is
 * that zone, the sessions and killzones are moved so they keep their New York hours (by the
 * difference between the two clocks at `atMs`), and the clock counts as compared with the
 * computer's. A zone the runtime does not know is New York.
 */
export function defaultJournalConfig(zone?: string, atMs: number = Date.now()): JournalConfig {
  const config: JournalConfig = structuredClone({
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
  if (zone === undefined) return config
  if (isTimeZone(zone) && zone !== DEFAULT_TIME_ZONE) {
    config.profile.timeZone = zone
    config.windows = shiftWindows(config.windows, DEFAULT_TIME_ZONE, zone, atMs)
  }
  config.profile.clockChecked = true
  return config
}
