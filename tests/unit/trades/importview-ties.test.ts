/**
 * The file's accounts tied to the ones he already has (flow.ts, `Choices.ties`): a journal whose
 * accounts were named in Journal setup before any file named them. Made-up files and accounts.
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { defaultJournalConfig } from '@shared/trades/defaults'
import { sanitizeEntryData, sanitizeJournalConfig } from '@shared/trades/sanitize'
import type { Account, Entry, JournalConfig } from '@shared/trades/types'
import { applyImport, idBook, NEW_ACCOUNT, readFiles, reviewOf, startingChoices, stepsOf, tieOffers, type Choices, type Doors, type GivenFile } from '../../../src/renderer/src/trades/import/flow'

const ZONE = 'America/Chicago'
const NOW = Date.UTC(2026, 10, 20, 22, 0, 0)
const TODAY = '2026-11-20'

const given = (file: string): GivenFile => ({ name: file, text: readFileSync(resolve(__dirname, '../../fixtures/tradesyncer', file), 'utf8') })
const account = (id: string, name: string, patch: Partial<Account> = {}): Account => ({ id, name, firm: '', kind: 'evaluation', sizeCents: null, color: 'blue', archived: false, ...patch })
const FOUR = [account('acct-e1', 'Eval 1'), account('acct-e2', 'Eval 2'), account('acct-e3', 'Eval 3'), account('acct-e4', 'Eval 4')]

function ids(prefix: string): () => string {
  let n = 0
  return () => `${prefix}-${String(++n).padStart(6, '0')}`
}

function harness(accounts: Account[]) {
  const config: JournalConfig = { ...defaultJournalConfig(ZONE, NOW), accounts }
  const book = idBook(ids('kept'))
  const newId = ids('id')
  const review = (file: string, choices: Partial<Choices> = {}) => reviewOf(readFiles([given(file)], ZONE).files, { entries: [], config }, { ...startingChoices(), ...choices }, { now: NOW, newId, ids: book, today: TODAY })
  return { config, review }
}

function journal(start: JournalConfig) {
  const state = { config: start, entries: [] as Entry[] }
  const entryId = ids('entry')
  const doors: Doors = {
    saveConfig: async (recipe) => {
      state.config = sanitizeJournalConfig(recipe(state.config))
      return true
    },
    applyBatch: async (batch) => {
      const made = (batch.create ?? []).map((data): Entry => ({ id: entryId(), revision: 1, createdAt: NOW, updatedAt: NOW, deletedAt: null, data: sanitizeEntryData(data, NOW) }))
      state.entries = [...state.entries, ...made]
      return { ok: true, made: made.map((entry) => entry.id) }
    },
    undoBatchStep: async () => true,
    toast: () => undefined,
    openDay: () => undefined
  }
  return { state, doors }
}

describe('his accounts with no platform name yet', () => {
  it('a four-account file offers each of his four accounts, none chosen; chosen, each is offered to one file account only', () => {
    const { review } = harness(FOUR)
    const got = review('day-four-accounts.csv')
    expect(got.newAccounts.map((item) => [item.platform, item.tie, item.offers.map((offer) => offer.name)])).toEqual([
      ['APEX-000000-01', null, ['Eval 1', 'Eval 2', 'Eval 3', 'Eval 4']],
      ['APEX-000000-02', null, ['Eval 1', 'Eval 2', 'Eval 3', 'Eval 4']],
      ['APEX-000000-03', null, ['Eval 1', 'Eval 2', 'Eval 3', 'Eval 4']],
      ['APEX-000000-04', null, ['Eval 1', 'Eval 2', 'Eval 3', 'Eval 4']]
    ])
    // Not chosen: new accounts, under names he does not use yet.
    expect(got.newAccounts.map((item) => item.name)).toEqual(['Eval 5', 'Eval 6', 'Eval 7', 'Eval 8'])

    const one = review('day-four-accounts.csv', { ties: { 'apex-000000-01': 'acct-e1' } })
    expect(one.newAccounts.map((item) => [item.tie, item.name, item.offers.map((offer) => offer.name)])).toEqual([
      ['acct-e1', 'Eval 1', ['Eval 1', 'Eval 2', 'Eval 3', 'Eval 4']],
      [null, 'Eval 5', ['Eval 2', 'Eval 3', 'Eval 4']],
      [null, 'Eval 6', ['Eval 2', 'Eval 3', 'Eval 4']],
      [null, 'Eval 7', ['Eval 2', 'Eval 3', 'Eval 4']]
    ])
    // The same account chosen twice: the first file account has it, the second is a new one.
    const twice = review('day-four-accounts.csv', { ties: { 'apex-000000-01': 'acct-e1', 'apex-000000-02': 'acct-e1' } })
    expect(twice.newAccounts.map((item) => item.tie)).toEqual(['acct-e1', null, null, null])
  })

  it('all four tied: the plan puts every leg on his own accounts, Import stores the platform names on them and makes no account', async () => {
    const { review, config } = harness(FOUR)
    const ties = { 'apex-000000-01': 'acct-e1', 'apex-000000-02': 'acct-e2', 'apex-000000-03': 'acct-e3', 'apex-000000-04': 'acct-e4' }
    const got = review('day-four-accounts.csv', { ties })
    expect(got.config.accounts.map((item) => [item.id, item.platformIds])).toEqual([
      ['acct-e1', ['APEX-000000-01']],
      ['acct-e2', ['APEX-000000-02']],
      ['acct-e3', ['APEX-000000-03']],
      ['acct-e4', ['APEX-000000-04']]
    ])
    expect(got.totals.map((total) => total.name)).toEqual(['Eval 1', 'Eval 2', 'Eval 3', 'Eval 4'])
    const lines = got.days.flatMap((day) => day.lines)
    expect(lines).toHaveLength(8)
    for (const line of lines) expect(line.planned.data.legs.map((leg) => leg.accountId).sort()).toEqual(['acct-e1', 'acct-e2', 'acct-e3', 'acct-e4'])

    const { state, doors } = journal(config)
    expect(await applyImport(stepsOf(got, [], TODAY), doors)).toBe('done')
    expect(state.config.accounts.map((item) => [item.id, item.name, item.platformIds])).toEqual([
      ['acct-e1', 'Eval 1', ['APEX-000000-01']],
      ['acct-e2', 'Eval 2', ['APEX-000000-02']],
      ['acct-e3', 'Eval 3', ['APEX-000000-03']],
      ['acct-e4', 'Eval 4', ['APEX-000000-04']]
    ])
    expect(state.entries).toHaveLength(8)
    expect(state.entries.every((entry) => entry.data.legs.length === 4 && entry.data.legs.every((leg) => leg.accountId?.startsWith('acct-e')))).toBe(true)
  })

  it('some tied and some new: the new ones are added beside his, and names follow the new ones only', async () => {
    const { review, config } = harness(FOUR.slice(0, 2))
    const got = review('day-four-accounts.csv', { ties: { 'apex-000000-01': 'acct-e1', 'apex-000000-03': 'acct-e2' } })
    expect(got.newAccounts.map((item) => [item.platform, item.name, item.tie])).toEqual([
      ['APEX-000000-01', 'Eval 1', 'acct-e1'],
      ['APEX-000000-02', 'Eval 3', null],
      ['APEX-000000-03', 'Eval 2', 'acct-e2'],
      ['APEX-000000-04', 'Eval 4', null]
    ])
    const { state, doors } = journal(config)
    await applyImport(stepsOf(got, [], TODAY), doors)
    expect(state.config.accounts.map((item) => [item.name, item.platformIds])).toEqual([
      ['Eval 1', ['APEX-000000-01']],
      ['Eval 2', ['APEX-000000-03']],
      ['Eval 3', ['APEX-000000-02']],
      ['Eval 4', ['APEX-000000-04']]
    ])
  })

  it('a file of one account and his one account with no platform name: chosen already, named by his name; two such accounts: none chosen', () => {
    const one = harness([account('acct-e1', 'Eval 1')]).review('leader-alone.csv')
    expect(one.newAccounts.map((item) => [item.platform, item.tie])).toEqual([['APEX-000000-01', 'acct-e1']])
    expect(one.source).toBe('Tradesyncer orders · Eval 1 · Wed Nov 18')
    expect(one.sourceParts.account).toEqual({ name: 'Eval 1', platform: 'APEX-000000-01' })
    // A new account then, if he says so.
    const fresh = harness([account('acct-e1', 'Eval 1')]).review('leader-alone.csv', { ties: { 'apex-000000-01': NEW_ACCOUNT } })
    expect(fresh.newAccounts.map((item) => [item.tie, item.name])).toEqual([[null, 'Eval 2']])

    const two = harness(FOUR.slice(0, 2)).review('leader-alone.csv')
    expect(two.newAccounts.map((item) => [item.tie, item.offers.length])).toEqual([[null, 2]])
  })

  it('his one free account is not taken for the file’s when the platform’s name says it is of the other kind', () => {
    const offered = (platform: string, kind: Account['kind']): string | null => tieOffers([platform], 1, [account('a', 'Eval 1', { kind })], {})[0]!.tie
    expect([offered('PA-APEX-000000-04', 'evaluation'), offered('PA-APEX-000000-04', 'funded'), offered('APEX-000000-04', 'evaluation'), offered('APEX-000000-04', 'funded')]).toEqual([null, 'a', 'a', 'a'])
    // Still offered, for him to say.
    expect(tieOffers(['PA-APEX-000000-04'], 1, [account('a', 'Eval 1')], {})[0]!.offers).toEqual([{ id: 'a', name: 'Eval 1' }])
  })

  it('an account he named as the platform does is chosen; archived accounts and ones with a platform name are not offered', () => {
    const offers = tieOffers(['APEX-000000-01', 'APEX-000000-02'], 2, [account('a', 'apex-000000-02'), account('b', 'Old', { archived: true }), account('c', 'Known', { platformIds: ['OTHER-1'] }), account('d', 'Eval 9')], {})
    expect(offers.map((item) => [item.platform, item.tie, item.offers.map((offer) => offer.id)])).toEqual([
      ['APEX-000000-01', null, ['d']],
      ['APEX-000000-02', 'a', ['a', 'd']]
    ])
  })
})
