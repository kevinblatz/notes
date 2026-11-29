/**
 * Journal setup's pure changes (trades/setup/model.ts): names for "Add several", "also written
 * as", words two items would both answer to, resets that never drop what an entry uses, rules
 * and the time-window rule, sizes, groups and the time zone list.
 */
import { describe, expect, it } from 'vitest'
import { defaultJournalConfig, DEFAULT_SETUPS, DEFAULT_WINDOWS } from '@shared/trades/defaults'
import { sanitizeJournalConfig } from '@shared/trades/sanitize'
import type { Account, Entry, JournalConfig, ListItem } from '@shared/trades/types'
import {
  accountUse,
  activeRuleCount,
  aliasText,
  bandChoices,
  bandText,
  isStartingList,
  isStartingTimes,
  itemNamed,
  knownZones,
  listClashes,
  moved,
  namesFor,
  openingList,
  nextColor,
  parseSize,
  readKey,
  resetList,
  resetWindows,
  sessionsInUse,
  sizeText,
  splitAliases,
  windowLength,
  withAccount,
  withAccountAliases,
  withItem,
  withMember,
  withMemberSize,
  withNewAccount,
  withNewItem,
  withNewRule,
  withNewWindow,
  withoutAccount,
  withoutGroup,
  withoutMember,
  withRule,
  withSeveralAccounts,
  withTradingWindow,
  zonePlace,
  zoneRegion
} from '../../../src/renderer/src/trades/setup/model'
import { entry } from './fixtures'

const account = (id: string, patch: Partial<Account> = {}): Account => ({ id, name: id, firm: '', kind: 'evaluation', sizeCents: null, color: 'blue', archived: false, ...patch })

function ids(): () => string {
  let n = 0
  return () => `id-${++n}`
}

describe('names for Add several', () => {
  it('numbers from 1 with the firm and the kind', () => {
    expect(namesFor('Apex', 'evaluation', 5, [])).toEqual(['Apex Eval 1', 'Apex Eval 2', 'Apex Eval 3', 'Apex Eval 4', 'Apex Eval 5'])
    expect(namesFor('', 'funded', 2, [])).toEqual(['Funded 1', 'Funded 2'])
    expect(namesFor('  Top  step ', 'sim', 1, [])).toEqual(['Top step Sim 1'])
  })

  it('skips names already taken, whatever their case', () => {
    expect(namesFor('Apex', 'evaluation', 3, [{ name: 'apex eval 1' }, { name: 'Apex Eval 3' }])).toEqual(['Apex Eval 2', 'Apex Eval 4', 'Apex Eval 5'])
  })

  it('adds the accounts with the firm, kind and size, and stops at 200 accounts', () => {
    const config = defaultJournalConfig()
    const made = withSeveralAccounts(config, { firm: 'Apex', kind: 'evaluation', sizeCents: 5_000_000, count: 5 }, ids())
    expect(made.accounts.map((a) => a.name)).toEqual(['Apex Eval 1', 'Apex Eval 2', 'Apex Eval 3', 'Apex Eval 4', 'Apex Eval 5'])
    expect(made.accounts.every((a) => a.firm === 'Apex' && a.kind === 'evaluation' && a.sizeCents === 5_000_000 && !a.archived)).toBe(true)
    // Six colours, so five new accounts wear five different ones.
    expect(new Set(made.accounts.map((a) => a.color)).size).toBe(5)

    const nearlyFull = { ...config, accounts: Array.from({ length: 198 }, (_, i) => account(`a${i}`)) }
    expect(withSeveralAccounts(nearlyFull, { firm: '', kind: 'sim', sizeCents: null, count: 5 }, ids()).accounts).toHaveLength(200)
    const full = { ...config, accounts: Array.from({ length: 200 }, (_, i) => account(`a${i}`)) }
    expect(withSeveralAccounts(full, { firm: '', kind: 'sim', sizeCents: null, count: 5 }, ids())).toBe(full)
    expect(withSeveralAccounts(config, { firm: '', kind: 'sim', sizeCents: null, count: 0 }, ids())).toBe(config)
  })

  it('what it makes survives sanitising unchanged', () => {
    const made = withSeveralAccounts(defaultJournalConfig(), { firm: 'Apex', kind: 'funded', sizeCents: 15_000_000, count: 3 }, () => crypto.randomUUID())
    expect(sanitizeJournalConfig(made).accounts).toEqual(made.accounts)
  })
})

describe('accounts', () => {
  it('a new account takes a free name and the least worn colour', () => {
    const config = { ...defaultJournalConfig(), accounts: [account('a', { name: 'Account 2', color: 'blue' })] }
    const made = withNewAccount(config, 'new')
    expect(made.accounts[1]).toMatchObject({ id: 'new', name: 'Account 3', color: 'violet', kind: 'evaluation', archived: false })
    expect(nextColor([])).toBe('blue')
    expect(nextColor(['blue', 'violet', 'pink', 'amber', 'orange', 'gray', 'blue'].map((color) => ({ color: color as Account['color'] })))).toBe('violet')
  })

  it('removing a group or an account the lens is on puts the lens back where it shows his entries', () => {
    const base: JournalConfig = {
      ...defaultJournalConfig(),
      accounts: [account('a'), account('b')],
      groups: [{ id: 'g', name: 'G', members: [{ accountId: 'a', contracts: null }] }]
    }
    const onGroup: JournalConfig = { ...base, ui: { ...base.ui, lens: { ...base.ui.lens, scope: { type: 'group', groupId: 'g' } } } }
    expect(withoutGroup(onGroup, 'g').ui.lens.scope).toEqual({ type: 'all' })
    const onAccounts: JournalConfig = { ...base, ui: { ...base.ui, lens: { ...base.ui.lens, scope: { type: 'accounts', accountIds: ['a', 'b'] } } } }
    expect(withoutAccount(onAccounts, 'a').ui.lens.scope).toEqual({ type: 'accounts', accountIds: ['b'] })
    const onOne: JournalConfig = { ...base, ui: { ...base.ui, lens: { ...base.ui.lens, scope: { type: 'accounts', accountIds: ['a'] } } } }
    expect(withoutAccount(onOne, 'a').ui.lens.scope).toEqual({ type: 'all' })
    expect(withoutGroup(base, 'g').ui).toBe(base.ui)
  })

  it('removing one takes it out of its groups too; editing leaves the rest alone', () => {
    const config: JournalConfig = {
      ...defaultJournalConfig(),
      accounts: [account('a'), account('b')],
      groups: [{ id: 'g', name: 'G', members: [{ accountId: 'a', contracts: 2 }, { accountId: 'b', contracts: null }] }]
    }
    const without = withoutAccount(config, 'a')
    expect(without.accounts.map((a) => a.id)).toEqual(['b'])
    expect(without.groups[0]!.members).toEqual([{ accountId: 'b', contracts: null }])
    expect(withoutAccount(config, 'nope')).toBe(config)
    const renamed = withAccount(config, 'b', { name: 'Apex PA', archived: true })
    expect(renamed.accounts[1]).toMatchObject({ name: 'Apex PA', archived: true })
    expect(renamed.accounts[0]).toBe(config.accounts[0])
  })

  it('also written as: split like a list item’s, never the name, and stored only when there are some', () => {
    const config: JournalConfig = { ...defaultJournalConfig(), accounts: [account('a', { name: 'Apex Eval 1' }), account('b')] }
    const taught = withAccountAliases(config, 'a', 'e1,  eval one , E1, apex eval 1')
    expect(taught.accounts[0]!.aliases).toEqual(['e1', 'eval one'])
    expect(taught.accounts[1]).toBe(config.accounts[1])
    expect(sanitizeJournalConfig(taught).accounts[0]!.aliases).toEqual(['e1', 'eval one'])
    const emptied = withAccountAliases(taught, 'a', ' , ')
    expect('aliases' in emptied.accounts[0]!).toBe(false)
    expect(withAccountAliases(config, 'nope', 'x')).toBe(config)
  })

  it('counts each entry once per account it has a leg on', () => {
    const one = entry(crypto.randomUUID(), { legs: [leg('a'), leg('a'), leg('b')] })
    const two = entry(crypto.randomUUID(), { legs: [leg('a'), leg(null)] })
    const use = accountUse([one, two])
    expect(use.get('a')).toBe(2)
    expect(use.get('b')).toBe(1)
    expect(use.has('null')).toBe(false)
  })
})

function leg(accountId: string | null): Entry['data']['legs'][number] {
  return { id: crypto.randomUUID(), accountId, unnamed: accountId ? null : { count: 2, kind: null, firm: null }, contracts: null, instrument: null, status: 'taken', netCents: null, netFrom: null, feesCents: null }
}

describe('sizes', () => {
  it('reads sizes the way traders say them, in whole cents', () => {
    expect(parseSize('50k')).toBe(5_000_000)
    expect(parseSize('150K')).toBe(15_000_000)
    expect(parseSize('$50,000')).toBe(5_000_000)
    expect(parseSize('50000')).toBe(5_000_000)
    expect(parseSize('1.5m')).toBe(150_000_000)
    expect(parseSize('2500.50')).toBe(250_050)
    expect(parseSize('1.5k')).toBe(150_000)
    for (const bad of ['', 'big', '-50k', '0', '50kk', '1,00']) expect(parseSize(bad), bad).toBeNull()
  })

  it('shows whole thousands as "50k", anything else in dollars', () => {
    expect(sizeText(5_000_000)).toBe('50k')
    expect(sizeText(150_000)).toBe('$1,500')
    expect(sizeText(250_050)).toBe('$2,500.5')
    expect(sizeText(null)).toBe('')
    for (const text of ['50k', '150k', '$2,500', '25k']) expect(parseSize(sizeText(parseSize(text)!))).toBe(parseSize(text))
  })
})

describe('groups', () => {
  it('adds a member once, sizes it (empty or under 1 is the entry’s size), takes it out', () => {
    const group = { id: 'g', name: 'G', members: [] as Array<{ accountId: string; contracts: number | null }> }
    const one = withMember(group, 'a')
    expect(withMember(one, 'a')).toBe(one)
    expect(withMemberSize(one, 'a', 3).members).toEqual([{ accountId: 'a', contracts: 3 }])
    expect(withMemberSize(one, 'a', 0).members).toEqual([{ accountId: 'a', contracts: null }])
    expect(withMemberSize(one, 'a', null).members).toEqual([{ accountId: 'a', contracts: null }])
    expect(withoutMember(one, 'a').members).toEqual([])
    expect(withoutMember(group, 'a')).toBe(group)
  })
})

describe('also written as', () => {
  it('splits on commas, each word once, never the name itself', () => {
    expect(splitAliases('fvg,  fair value   gap , FVG, imbalance,,', 'Fair value gap')).toEqual(['fvg', 'imbalance'])
    expect(splitAliases('', 'x')).toEqual([])
    expect(splitAliases(Array.from({ length: 60 }, (_, i) => `w${i}`).join(','), 'x')).toHaveLength(40)
    expect(aliasText(['a', 'b c'])).toBe('a, b c')
  })

  it('reads words as the reader does: case, curly apostrophes and punctuation do not matter', () => {
    expect(readKey('Didn’t  wait!')).toBe("didn't wait!")
    expect(readKey('Silver-Bullet')).toBe('silver bullet')
    expect(readKey('  ')).toBe('')
  })

  it('points out a word two items would both answer to, in one list or across lists', () => {
    const config = defaultJournalConfig()
    expect(listClashes(config).size).toBe(0)
    const setups = config.setups.map((item, index) => (index === 0 ? { ...item, aliases: [...item.aliases, 'Judas'] } : item))
    const clashes = listClashes({ ...config, setups })
    const first = clashes.get(`setups:${setups[0]!.id}`)!
    expect(first[0]).toMatchObject({ word: 'Judas', otherList: 'setups', otherName: 'Judas Swing' })
    expect(clashes.get(`setups:${setups.find((s) => s.name === 'Judas Swing')!.id}`)![0]).toMatchObject({ otherName: setups[0]!.name })

    const across = listClashes({ ...config, mistakes: [...config.mistakes, { id: 'm-x', name: 'Unicorn', aliases: [], archived: false }] })
    expect(across.get('mistakes:m-x')![0]).toMatchObject({ otherList: 'setups', otherName: 'Unicorn' })
  })

  it('an archived item is not read, so it clashes with nothing', () => {
    const config = defaultJournalConfig()
    const mistakes: ListItem[] = [...config.mistakes, { id: 'm-x', name: 'Unicorn', aliases: [], archived: true }]
    expect(listClashes({ ...config, mistakes }).size).toBe(0)
  })
})

describe('list items', () => {
  it('Lists opens on the list a picker named, else on the one seen last', () => {
    expect(openingList('confluences', 'setups')).toBe('confluences')
    expect(openingList(null, 'mistakes')).toBe('mistakes')
  })

  it('adds a new name; a name already there is not added twice, and an archived one comes back', () => {
    const config = defaultJournalConfig()
    const added = withNewItem(config, 'setups', 'mine', '  breaker   retest ')
    expect(added.existing).toBeNull()
    expect(added.config.setups.at(-1)).toEqual({ id: 'mine', name: 'breaker retest', aliases: [], archived: false })

    const unicorn = config.setups.find((s) => s.name === 'Unicorn')!
    const again = withNewItem(config, 'setups', 'dup', 'unicorn')
    expect(again.existing?.id).toBe(unicorn.id)
    expect(again.config).toBe(config)

    const archived = withItem(config, 'setups', unicorn.id, { archived: true })
    const back = withNewItem(archived, 'setups', 'dup', 'UNICORN')
    expect(back.config.setups.find((s) => s.id === unicorn.id)!.archived).toBe(false)
    expect(back.config.setups).toHaveLength(config.setups.length)
    expect(itemNamed(config.setups, '')).toBeNull()
  })

  it('renaming keeps the id', () => {
    const config = defaultJournalConfig()
    const id = config.setups[0]!.id
    expect(withItem(config, 'setups', id, { name: 'SB' }).setups[0]).toMatchObject({ id, name: 'SB' })
  })

  it('reset puts the starting items back as they were and archives his own, never dropping one', () => {
    const config = defaultJournalConfig()
    expect(isStartingList(config.setups, DEFAULT_SETUPS)).toBe(true)
    let setups = withItem(config, 'setups', DEFAULT_SETUPS[0]!.id, { name: 'SB', aliases: ['bullet'] }).setups
    setups = withItem({ ...config, setups }, 'setups', DEFAULT_SETUPS[1]!.id, { archived: true }).setups
    setups = withNewItem({ ...config, setups }, 'setups', 'mine', 'Breaker retest').config.setups
    expect(isStartingList(setups, DEFAULT_SETUPS)).toBe(false)

    const reset = resetList(setups, DEFAULT_SETUPS)
    expect(reset.slice(0, DEFAULT_SETUPS.length)).toEqual(DEFAULT_SETUPS)
    expect(reset.at(-1)).toEqual({ id: 'mine', name: 'Breaker retest', aliases: [], archived: true })
    expect(isStartingList(reset, DEFAULT_SETUPS)).toBe(true)
    // A fresh copy: changing the reset list never changes the defaults.
    reset[0]!.aliases.push('x')
    expect(DEFAULT_SETUPS[0]!.aliases).not.toContain('x')
  })
})

describe('rules', () => {
  it('five are on to begin with, and the time-window rule waits for his hours', () => {
    const config = defaultJournalConfig()
    expect(activeRuleCount(config.rules)).toBe(5)
    const timeRule = config.rules.find((rule) => rule.auto === 'time-window')!
    expect(timeRule.active).toBe(false)
    expect(withRule(config, timeRule.id, { active: true }).rules.find((r) => r.id === timeRule.id)!.active).toBe(false)

    const withHours = withTradingWindow(config, { startMin: 570, endMin: 690 })
    const on = withRule(withHours, timeRule.id, { active: true })
    expect(on.rules.find((r) => r.id === timeRule.id)!.active).toBe(true)
    expect(activeRuleCount(on.rules)).toBe(6)
    // Clearing the hours switches it off again.
    const cleared = withTradingWindow(on, null)
    expect(cleared.profile.tradingWindow).toBeNull()
    expect(cleared.rules.find((r) => r.id === timeRule.id)!.active).toBe(false)
  })

  it('an archived rule is off; a new one is on; empty text adds nothing', () => {
    const config = defaultJournalConfig()
    const first = config.rules[0]!
    expect(withRule(config, first.id, { archived: true }).rules[0]).toMatchObject({ archived: true, active: false })
    const added = withNewRule(config, 'r-new', '  wait for   displacement ')
    expect(added.rules.at(-1)).toEqual({ id: 'r-new', text: 'wait for displacement', aliases: [], active: true, archived: false, auto: null })
    expect(withNewRule(config, 'r-x', '   ')).toBe(config)
  })

  it('moves among the shown items only, and not past either end', () => {
    const items = [{ id: 'a' }, { id: 'x', hidden: true }, { id: 'b' }, { id: 'c' }]
    const shown = (item: { hidden?: boolean }): boolean => !item.hidden
    expect(moved(items, 'b', -1, shown).map((i) => i.id)).toEqual(['b', 'x', 'a', 'c'])
    expect(moved(items, 'c', 1, shown)).toBe(items)
    expect(moved(items, 'a', -1, shown)).toBe(items)
    expect(moved(items, 'nope', 1, shown)).toBe(items)
  })
})

describe('times', () => {
  it('a window crossing midnight lasts across it', () => {
    expect(windowLength({ startMin: 18 * 60, endMin: 2 * 60 })).toBe(8 * 60)
    expect(windowLength({ startMin: 20 * 60, endMin: 0 })).toBe(4 * 60)
    expect(windowLength({ startMin: 570, endMin: 660 })).toBe(90)
  })

  it('reset puts the starting windows back and keeps a session of his that an entry names', () => {
    let config = defaultJournalConfig()
    expect(isStartingTimes(config.windows, DEFAULT_WINDOWS)).toBe(true)
    config = withNewWindow(config, 'my-session', 'session')
    config = withNewWindow(config, 'my-kz', 'killzone')
    expect(config.windows.at(-2)).toMatchObject({ name: 'New session', kind: 'session' })
    config = { ...config, windows: config.windows.map((w) => (w.id === 'kz-ny-am' ? { ...w, startMin: 9 * 60 } : w)) }
    const used = sessionsInUse([entry(crypto.randomUUID(), { session: 'my-session' }), entry(crypto.randomUUID(), { session: null })])
    expect([...used]).toEqual(['my-session'])
    const reset = resetWindows(config.windows, DEFAULT_WINDOWS, used)
    expect(reset.slice(0, DEFAULT_WINDOWS.length)).toEqual(DEFAULT_WINDOWS)
    expect(reset.slice(DEFAULT_WINDOWS.length).map((w) => w.id)).toEqual(['my-session'])
  })

  it('names a new window freely', () => {
    const once = withNewWindow(defaultJournalConfig(), 'a', 'macro')
    const twice = withNewWindow(once, 'b', 'macro')
    expect(twice.windows.slice(-2).map((w) => w.name)).toEqual(['New macro', 'New macro 2'])
  })

  it('lists zones by place, New York and the one in use always there', () => {
    expect(zonePlace('America/New_York')).toBe('New York')
    expect(zonePlace('America/Indiana/Knox')).toBe('Indiana / Knox')
    expect(zonePlace('UTC')).toBe('UTC')
    expect(zoneRegion('Europe/London')).toBe('Europe')
    expect(zoneRegion('UTC')).toBe('')
    const zones = knownZones(['Europe/London', 'Asia/Tokyo'], 'Europe/Berlin')
    expect(zones).toEqual(['Europe/Berlin', 'Europe/London', 'America/New_York', 'Asia/Tokyo'])
  })
})

describe('the breakeven band', () => {
  it('offers 0 to 0.50R by 0.05, with his own value in its place', () => {
    expect(bandChoices(10)).toEqual([0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50])
    expect(bandChoices(12)).toContain(12)
    expect(bandChoices(80).at(-1)).toBe(80)
    expect(bandText(10)).toBe('0.10R')
    expect(bandText(0)).toBe('0.00R')
  })
})
