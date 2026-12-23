/** Names of versions, the setup, the board, the pins and the candles of two computers (shared/sync). Made-up names only. */
import { describe, expect, test } from 'vitest'
import { isValidId } from '@shared/content'
import { canon } from '@shared/sync/canon'
import { sessionLogId } from '@shared/sync/dayLog'
import { decide } from '@shared/sync/decide'
import { mergeBoard, mergeCandles, mergeConfig, mergePins } from '@shared/sync/mergeLists'
import type { Merged, Sides, VersionMark } from '@shared/sync/types'
import { defaultJournalConfig } from '@shared/trades/defaults'
import { sanitizeJournalConfig } from '@shared/trades/sanitize'
import type { Account, JournalConfig } from '@shared/trades/types'

/** `here` is the older one; both ways round the same, and laid beside either side again it stays. */
function merged<T>(merge: (sides: Sides<T>) => Merged<T>, base: T | null, here: T, theirs: T): T {
  const { value } = merge({ base, here, hereAt: 1, theirs, theirsAt: 2 })
  expect(canon(merge({ base, here: theirs, hereAt: 2, theirs: here, theirsAt: 1 }).value)).toBe(canon(value))
  for (const side of [here, theirs]) expect(canon(merge({ base, here: value, hereAt: 9, theirs: side, theirsAt: 2 }).value)).toBe(canon(value))
  return value
}

test('canon: keys in order, what is undefined left out, bytes by what they are', () => {
  expect(canon({ b: 1, a: [undefined, { d: null, c: undefined }] })).toBe('{"a":[null,{"d":null}],"b":1}')
  expect(canon(Buffer.from([1, 255]))).toBe(canon(new Uint8Array([1, 255])))
})

test('a session log’s id is one the app takes', () => {
  expect(sessionLogId('2026-12-17', 1)).toBe('session-log-2026-12-17')
  expect(sessionLogId('2026-12-17', 2)).toBe('session-log-2026-12-17-2')
  expect(isValidId(sessionLogId('2026-12-17', 12))).toBe(true)
})

test('decide', () => {
  const mark = (v: string, seen: string[] = [], h = v): VersionMark => ({ v, h, at: 1, seen })
  expect(decide(undefined, mark('a'))).toBe('take')
  expect(decide(mark('a'), undefined)).toBe('keep')
  expect(decide(mark('a', [], 'h'), mark('b', [], 'h'))).toBe('same')
  expect(decide(mark('a'), mark('b', ['a']))).toBe('take')
  expect(decide(mark('b', ['a']), mark('a'))).toBe('keep')
  expect(decide(mark('a'), mark('b'))).toBe('clash')
  expect([decide(mark('a', ['b']), mark('b', ['a'])), decide(mark('b', ['a']), mark('a', ['b']))]).toEqual(['take', 'keep'])
})

describe('the setup', () => {
  const account = (id: string, more: Partial<Account> = {}): Account => ({ id, name: id, firm: '', kind: 'evaluation', sizeCents: null, color: 'blue', archived: false, ...more })
  const start = defaultJournalConfig()
  const merge = (base: JournalConfig | null, here: JournalConfig, theirs: JournalConfig): JournalConfig => {
    const value = merged(mergeConfig, base, here, theirs)
    expect(canon(sanitizeJournalConfig(value))).toBe(canon(value))
    return value
  }
  test('accounts of both, each field from the side that changed it', () => {
    const base = { ...start, accounts: [account('one'), account('gone')] }
    const value = merge(base, { ...base, accounts: [account('one', { firm: 'Firm' }), account('here')] }, { ...base, accounts: [account('one', { archived: true, aliases: ['big'] }), account('gone'), account('there')] })
    expect(value.accounts.map((item) => item.id).sort()).toEqual(['here', 'one', 'there'])
    expect(value.accounts.find((item) => item.id === 'one')).toMatchObject({ firm: 'Firm', archived: true, aliases: ['big'] })
  })
  test('what he took out of the starting lists does not come back from a computer he never set up', () => {
    const his = { ...start, setups: start.setups.slice(2), profile: { ...start.profile, name: 'Trader' }, accounts: [account('one')] }
    const value = merge(null, start, his)
    expect(value.setups).toEqual(his.setups)
    expect(value.profile.name).toBe('Trader')
    expect(merge(null, his, start)).toEqual(value)
  })
  test('an account taken out there leaves the group changed here', () => {
    const base = { ...start, accounts: [account('one'), account('two')], groups: [{ id: 'g', name: 'All', members: [{ accountId: 'one', contracts: null }, { accountId: 'two', contracts: null }] }] }
    const value = merge(base, { ...base, accounts: [account('one')], groups: [{ ...base.groups[0]!, members: [{ accountId: 'one', contracts: null }] }] }, { ...base, groups: [{ ...base.groups[0]!, name: 'Both' }] })
    expect(value.groups).toEqual([{ id: 'g', name: 'Both', members: [{ accountId: 'one', contracts: null }] }])
  })
})

test('the board: the later arrangement, what it lacks after the neighbour it had', () => {
  const merge = (here: string[][], theirs: string[][]): string[][] => merged(mergeBoard, null, here, theirs)
  expect(merge([['a'], ['here'], ['b']], [['b'], ['there'], ['a']])).toEqual([['b'], ['there'], ['a'], ['here']])
  expect(merge([['new'], ['a']], [['a']])).toEqual([['new'], ['a']])
  expect(merge([['a', 'x'], ['b']], [['a'], ['b']])).toEqual([['a', 'x'], ['b']])
  expect(merge([['a', 'b']], [['b', 'c'], ['a']])).toEqual([['b', 'c'], ['a']])
  expect(merge([], [['a']])).toEqual([['a']])
})

test('pins: of both, without what one of them unpinned', () => {
  expect(merged(mergePins, ['a', 'b'], ['a', 'b', 'here'], ['there', 'b'])).toEqual(['there', 'b', 'here'])
  expect(merged(mergePins, null, ['a'], ['b', 'a'])).toEqual(['b', 'a'])
  expect(merged(mergePins, ['a', 'b', 'c'], ['c', 'a', 'b'], ['a', 'b', 'c', 'd'])).toEqual(['c', 'd', 'a', 'b'])
})

test('candles: the fuller day', () => {
  const day = (minutes: number, byte: number): { day: string; symbol: string; minutes: number; bytes: Uint8Array } => ({ day: '2026-12-17', symbol: 'ES', minutes, bytes: new Uint8Array([byte]) })
  expect(merged(mergeCandles, null, day(1300, 1), day(900, 2)).minutes).toBe(1300)
  expect(merged(mergeCandles, null, day(900, 1), day(900, 2)).bytes[0]).toBe(2)
})

test('random boards and pins: every note once', () => {
  let state = 3
  const roll = (below: number): number => (((state = (Math.imul(state, 1103515245) + 12345) & 0x7fffffff) >> 8) % below)
  for (let round = 0; round < 3000; round++) {
    const board = (): string[][] => {
      const ids = [...'abcdefgh'].filter(() => roll(3) > 0).sort(() => roll(3) - 1)
      const rows: string[][] = []
      while (ids.length > 0) rows.push(ids.splice(0, 1 + roll(2)))
      return rows
    }
    const [here, theirs] = [board(), board()]
    const value = merged(mergeBoard, null, here, theirs)
    expect(value.flat().sort()).toEqual([...new Set([...here.flat(), ...theirs.flat()])].sort())
    expect(value.every((row) => row.length === 1 || row.length === 2)).toBe(true)
    merged(mergePins, roll(2) === 0 ? null : board().flat(), here.flat(), theirs.flat())
  }
})
