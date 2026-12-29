/**
 * New built-in words reach a journal that was stored before them, once: a new state, new
 * spellings of an item that is still his as built. What he deleted, archived or renamed stays as
 * he left it, and so does what he removes afterwards.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { DEFAULT_CONFLUENCES, DEFAULT_MISTAKES, DEFAULT_SETUPS, DEFAULT_STATES, defaultJournalConfig, withNewWords, WORD_LIST_NEWS, WORD_LISTS_VERSION } from '@shared/trades/defaults'
import { MAX_ALIASES, sanitizeJournalConfig } from '@shared/trades/sanitize'
import type { JournalConfig, ListItem } from '@shared/trades/types'
import { Library } from '../../../src/main/store/library'
import { cleanupTempDirs, tempDir } from '../helpers'

// Everything opened is closed before its folder goes: Windows will not unlink an open database.
const opened: Array<{ close: () => void }> = []
function open<T extends { close: () => void }>(thing: T): T {
  opened.push(thing)
  return thing
}
afterEach(() => {
  for (const thing of opened.splice(0)) thing.close()
  cleanupTempDirs()
})

const BUILT_IN = { setups: DEFAULT_SETUPS, confluences: DEFAULT_CONFLUENCES, states: DEFAULT_STATES, mistakes: DEFAULT_MISTAKES }
type WordList = keyof typeof BUILT_IN
const item = (config: JournalConfig, list: WordList, id: string): ListItem | undefined => config[list].find((other) => other.id === id)

/** The journal as it stood before the lists' news: the new items gone, the new spellings gone, the moved ones back home. */
function journalBefore(): JournalConfig {
  const config = defaultJournalConfig()
  for (const news of WORD_LIST_NEWS) {
    for (const [list, items] of Object.entries(news.added) as Array<[WordList, Record<string, string>]>) {
      for (const [id, spellings] of Object.entries(items)) {
        if (spellings === '*') config[list] = config[list].filter((other) => other.id !== id)
        else {
          const own = item(config, list, id)!
          own.aliases = own.aliases.filter((alias) => !spellings.split('|').includes(alias))
          if (own.strong) own.strong = own.strong.filter((alias) => !spellings.split('|').includes(alias))
        }
      }
    }
    for (const move of news.moved) {
      const source = item(config, move.from[0], move.from[1])!
      for (const spelling of move.spellings.split('|')) if (!source.aliases.includes(spelling)) source.aliases.push(spelling)
    }
  }
  return config
}

describe('the news of the built-in lists', () => {
  it('names only what the lists hold, and leaves no moved spelling behind', () => {
    for (const news of WORD_LIST_NEWS) {
      expect(news.version).toBeLessThanOrEqual(WORD_LISTS_VERSION)
      for (const [list, items] of Object.entries(news.added) as Array<[WordList, Record<string, string>]>) {
        for (const [id, spellings] of Object.entries(items)) {
          const built = BUILT_IN[list].find((other) => other.id === id)
          expect(built, `${list} ${id}`).toBeDefined()
          if (spellings !== '*') for (const spelling of spellings.split('|')) expect(built!.aliases, `${id}: ${spelling}`).toContain(spelling)
        }
      }
      for (const move of news.moved) {
        const from = BUILT_IN[move.from[0]].find((other) => other.id === move.from[1])!
        const to = BUILT_IN[move.to[0]].find((other) => other.id === move.to[1])!
        for (const spelling of move.spellings.split('|')) {
          expect(from.aliases, spelling).not.toContain(spelling)
          expect([to.name.toLowerCase(), ...to.aliases], spelling).toContain(spelling)
        }
      }
    }
  })

  it('a journal of before becomes the journal of now, word for word', () => {
    const before = journalBefore()
    expect(item(before, 'states', 'impulsive')).toBeUndefined()
    const after = withNewWords(before, 0)
    const now = defaultJournalConfig()
    const sorted = (config: JournalConfig, list: WordList): Array<[string, string[], string[]]> => config[list].map((other): [string, string[], string[]] => [other.id, [...other.aliases].sort(), [...(other.strong ?? [])].sort()]).sort((a, b) => a[0].localeCompare(b[0]))
    for (const list of ['setups', 'confluences', 'states', 'mistakes'] as const) expect(sorted(after, list), list).toEqual(sorted(now, list))
    // The new state stands at the end of his list, and the whole is what the journal stores unchanged.
    expect(after.states[after.states.length - 1]!.id).toBe('impulsive')
    expect(sanitizeJournalConfig(after)).toEqual(after)
    // Nothing to take in: the config given comes back.
    expect(withNewWords(after, 0)).toBe(after)
    expect(withNewWords(before, WORD_LISTS_VERSION)).toBe(before)
  })

  it('what he deleted, archived or renamed stays as he left it', () => {
    const before = journalBefore()
    before.states = before.states.filter((other) => other.id !== 'fearful')
    item(before, 'states', 'hesitant')!.archived = true
    item(before, 'states', 'angry')!.name = 'Tilt'
    item(before, 'mistakes', 'no-plan')!.name = 'Random click'
    const kept = structuredClone(before)
    const after = withNewWords(before, 0)
    expect(item(after, 'states', 'fearful')).toBeUndefined()
    expect(item(after, 'states', 'hesitant')).toEqual(item(kept, 'states', 'hesitant'))
    expect(item(after, 'states', 'angry')).toEqual(item(kept, 'states', 'angry'))
    // "pissed" stays with Frustrated: the item it was moving to is no longer the built-in one.
    expect(item(after, 'states', 'frustrated')!.aliases).toContain('pissed')
    // His renamed mistake keeps its words; the new state comes all the same.
    expect(item(after, 'mistakes', 'no-plan')).toEqual(item(kept, 'mistakes', 'no-plan'))
    expect(item(after, 'states', 'impulsive')!.aliases).toContain('adrenaline')
    expect(before).toEqual(kept)
  })

  it('a state of his own by that name, or a spelling he gave another item, is left with him', () => {
    const before = journalBefore()
    before.states.push({ id: 'mine-1', name: 'impulsive', aliases: ['yolo mood'], archived: false })
    before.states.push({ id: 'mine-2', name: 'Late', aliases: ['overslept'], archived: false })
    const after = withNewWords(before, 0)
    expect(after.states.filter((other) => other.name.toLowerCase() === 'impulsive').map((other) => other.id)).toEqual(['mine-1'])
    expect(item(after, 'states', 'impatient')!.aliases).not.toContain('overslept')
    expect(item(after, 'states', 'impatient')!.aliases).toContain('woke up late')
    // "impulse" stays on the mistake: there is no built-in state for it to move to.
    expect(item(after, 'mistakes', 'no-plan')!.aliases).toContain('impulse')
  })

  it('never fills an item past what a stored journal keeps', () => {
    const before = journalBefore()
    const hesitant = item(before, 'states', 'hesitant')!
    while (hesitant.aliases.length < MAX_ALIASES - 2) hesitant.aliases.push(`own word ${hesitant.aliases.length}`)
    const after = withNewWords(before, 0)
    expect(item(after, 'states', 'hesitant')!.aliases).toHaveLength(MAX_ALIASES)
    expect(sanitizeJournalConfig(after)).toEqual(after)
  })
})

describe('opening a stored journal', () => {
  it('takes the new words in once; what he removes afterwards stays removed', () => {
    const lib = open(new Library(tempDir()))
    lib.saveJournalConfig(journalBefore())
    const first = lib.openJournal('America/Chicago').config
    expect(item(first, 'states', 'impulsive')!.name).toBe('Impulsive')
    expect(item(first, 'states', 'hesitant')!.aliases).toContain('self doubt')
    expect(item(first, 'mistakes', 'no-plan')!.aliases).not.toContain('impulse')
    // He deletes the new state and a new spelling: neither comes back.
    const his = structuredClone(first)
    his.states = his.states.filter((other) => other.id !== 'impulsive')
    const hesitant = item(his, 'states', 'hesitant')!
    hesitant.aliases = hesitant.aliases.filter((alias) => alias !== 'self doubt')
    lib.saveJournalConfig(his)
    const second = lib.openJournal('America/Chicago').config
    expect(item(second, 'states', 'impulsive')).toBeUndefined()
    expect(item(second, 'states', 'hesitant')!.aliases).not.toContain('self doubt')
  })

  it('a new journal starts with the lists of now and is not gone over again', () => {
    const lib = open(new Library(tempDir()))
    const first = lib.openJournal('America/Chicago').config
    expect(item(first, 'states', 'impulsive')).toBeDefined()
    const his = structuredClone(first)
    his.states = his.states.filter((other) => other.id !== 'impulsive')
    lib.saveJournalConfig(his)
    expect(item(lib.openJournal('America/Chicago').config, 'states', 'impulsive')).toBeUndefined()
  })

  it('a journal that holds entries and never stored a config reads with the lists of now', () => {
    const lib = open(new Library(tempDir()))
    expect(item(lib.getJournalConfig(), 'states', 'impulsive')).toBeDefined()
  })
})
