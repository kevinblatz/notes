/** A trade or a day's page changed on two computers (shared/sync/mergeEntry.ts). Made-up words and numbers only. */
import { describe, expect, test } from 'vitest'
import { canon } from '@shared/sync/canon'
import { mergeEntry } from '@shared/sync/mergeEntry'
import type { EntryValue, PictureRef } from '@shared/sync/values'
import { sanitizeEntryData } from '@shared/trades/sanitize'
import type { EntryData, Leg, Shot } from '@shared/trades/types'

const NOW = Date.UTC(2026, 11, 17, 15, 0)
const leg = (id: string, more: Partial<Leg> = {}): Leg => ({ id, accountId: null, unnamed: null, contracts: null, instrument: null, status: 'taken', netCents: null, netFrom: null, feesCents: null, ...more })
const shot = (id: string, attachmentId: string, more: Partial<Shot> = {}): Shot => ({ id, attachmentId, role: 'before', caption: '', width: null, height: null, ...more })

const data = (more: Partial<EntryData> = {}): EntryData =>
  sanitizeEntryData({ kind: 'trade', day: '2026-12-17', loggedAt: NOW, instrument: 'MES', direction: 'long', entryPrice: 600000, stopPrice: 599500, contracts: 1, rawText: 'long from the low', ...more }, NOW)
const ref = (id: string): PictureRef => ({ sha256: `sha-${id}`, preview: null, mime: 'image/png', byteSize: 1, originalName: null, width: null, height: null, createdAt: 1 })
const value = (from: EntryData, more: Partial<EntryValue> = {}): EntryValue => ({ data: from, createdAt: NOW, deletedAt: null, pictures: Object.fromEntries(from.shots.map((one) => [one.attachmentId, ref(one.attachmentId)])), ...more })

/** Both ways round the same. `here` is the older one. */
function merge(base: EntryValue | null, here: EntryValue, theirs: EntryValue): { value: EntryValue; spare?: EntryValue } {
  const found = mergeEntry({ base, here, hereAt: 1, theirs, theirsAt: 2 })
  expect(canon(mergeEntry({ base, here: theirs, hereAt: 2, theirs: here, theirsAt: 1 }))).toBe(canon(found))
  expect(canon(sanitizeEntryData(found.value.data, NOW)), 'the app stores it as it is').toBe(canon(found.value.data))
  return found
}
const mergeData = (base: Partial<EntryData> | null, here: Partial<EntryData>, theirs: Partial<EntryData>): { data: EntryData; spare: boolean } => {
  const found = merge(base && value(data(base)), value(data({ ...base, ...here })), value(data({ ...base, ...theirs })))
  return { data: found.value.data, spare: found.spare !== undefined }
}

describe('a trade', () => {
  test('two fields changed, one on each side', () => {
    const found = mergeData({}, { exitPrice: 601000 }, { setup: 'fvg', rawText: 'long from the low, held' })
    expect(found.data).toMatchObject({ exitPrice: 601000, setup: 'fvg', rawText: 'long from the low, held' })
    expect(found.spare).toBe(false)
  })
  test('one field changed on both: the later stands, the older version is kept as it was', () => {
    const [base, here, theirs] = [value(data()), value(data({ exitPrice: 601000, contracts: 3 })), value(data({ exitPrice: 602000 }))]
    const found = merge(base, here, theirs)
    expect(found.value.data).toMatchObject({ exitPrice: 602000, contracts: 3 })
    expect(found.spare).toEqual(here)
  })
  test('cleared there and changed here: the changed one', () => {
    expect(mergeData({ exitPrice: 601000 }, { exitPrice: 602000 }, { exitPrice: null })).toMatchObject({ data: { exitPrice: 602000 }, spare: false })
  })
  test('what the app put there gives way to what he set, with where it came from', () => {
    const found = mergeData({}, { entryMin: 600 }, { entryMin: 615, origins: { entryMin: { from: 'default' } } })
    expect(found).toMatchObject({ data: { entryMin: 600 }, spare: false })
    expect(found.data.origins.entryMin).toBeUndefined()
  })
  test('a paragraph that goes on is the longer one; two others both stand, the older first', () => {
    expect(mergeData({ rawText: 'long' }, { rawText: 'long from' }, { rawText: 'long from the low' })).toMatchObject({ data: { rawText: 'long from the low' }, spare: false })
    expect(mergeData({ rawText: 'long' }, { rawText: 'long here' }, { rawText: 'long there' })).toMatchObject({ data: { rawText: 'long here\nlong there' }, spare: false })
    expect(mergeData({ rawText: 'size open' }, { rawText: '1 contract' }, { rawText: '11 contracts' })).toMatchObject({ data: { rawText: '1 contract\n11 contracts' } })
  })
  test('the reader’s marks are of the paragraph that stands', () => {
    const read = (key: string, from: number): Partial<EntryData> => ({ reader: { applied: [key], dismissed: [], spans: { [key]: [{ from, to: from + 4 }] } } })
    const found = mergeData({}, { ...read('direction', 0) }, { rawText: 'ok, long from the low', ...read('setup', 4) })
    expect(found.data.reader.applied.sort()).toEqual(['direction', 'setup'])
    expect(found.data.reader.spans).toEqual({ setup: [{ from: 4, to: 8 }] })
  })
  test('accounts: by id, and one that each computer put there by itself by its account', () => {
    const found = mergeData({}, { legs: [leg('leg-b', { accountId: 'one', netCents: 100, netFrom: 'typed' })] }, { legs: [leg('leg-a', { accountId: 'one' }), leg('leg-c', { accountId: 'two' })] })
    expect(found.data.legs.map(({ id, accountId, netCents, netFrom }) => [id, accountId, netCents, netFrom])).toEqual([['leg-a', 'one', 100, 'typed'], ['leg-c', 'two', null, null]])
    expect(found.spare).toBe(false)
    expect(mergeData({ legs: [leg('leg-a', { accountId: 'one' })] }, { legs: [leg('leg-a', { accountId: 'one', netCents: 5, netFrom: 'typed' })] }, { legs: [leg('leg-a', { accountId: 'one', netCents: 7, netFrom: 'file' })] })).toMatchObject({ data: { legs: [{ netCents: 7, netFrom: 'file' }] }, spare: true })
  })
  test('pictures of both, one taken out stays out', () => {
    const [p1, p2, p3] = [shot('s1', 'picture-1'), shot('s2', 'picture-2'), shot('s3', 'picture-3')]
    const found = merge(value(data({ shots: [p1] })), value(data({ shots: [p1, p2] })), value(data({ shots: [p3] })))
    expect(found.value.data.shots.map((one) => one.id).sort()).toEqual(['s2', 's3'])
    expect(Object.keys(found.value.pictures).sort()).toEqual(['picture-2', 'picture-3'])
  })
  test('a file’s numbers on one side and his words on the other', () => {
    const imported = { source: 'tradovate' as const, at: NOW, contract: 'MESZ6', trades: [{ account: 'A', key: 'a-1' }], tIn: NOW, tOut: null }
    const found = mergeData({}, { imported, exitPrice: 603000 }, { rawText: 'long from the low, felt calm', label: 'low' })
    expect(found).toMatchObject({ data: { imported, exitPrice: 603000, label: 'low', rawText: 'long from the low, felt calm' }, spare: false })
    const more = mergeData({ imported }, { imported: { ...imported, at: NOW + 5, trades: [...imported.trades, { account: 'B', key: 'b-1' }] } }, { imported: { ...imported, at: NOW + 1, trades: [...imported.trades, { account: 'C', key: 'c-1' }] } })
    expect(more.data.imported!.trades.map((trade) => trade.account).sort()).toEqual(['A', 'B', 'C'])
    expect(mergeData({ imported }, { imported: null }, { label: 'x' }).data.imported).toBeUndefined()
  })
  test('in Trash there and changed here lives', () => {
    expect(merge(value(data()), value(data(), { deletedAt: 9 }), value(data({ label: 'x' }))).value.deletedAt).toBeNull()
  })
})

describe('a day’s page', () => {
  const day = (morning: string, texts: string[], rawText = ''): EntryValue => value(sanitizeEntryData({ kind: 'day', day: '2026-12-17', loggedAt: NOW, rawText, dayNotes: { morning, writeUps: texts.map((text, index) => ({ id: `write-up-${text}`, at: NOW + index, text })) } }, NOW))
  test('the writing of both', () => {
    const found = merge(day('plan', ['one']), day('plan\nhere', ['one', 'here'], 'good day'), day('plan\nthere', ['one', 'there'], 'slow day'))
    expect(found.value.data.dayNotes!.morning).toBe('plan\nhere\nthere')
    expect(found.value.data.dayNotes!.writeUps.map((item) => item.text)).toEqual(['one', 'here', 'there'])
    expect(found.value.data.rawText).toBe('good day\nslow day')
    expect(found.spare).toBeUndefined()
  })
  test('two pages of one day made by themselves', () => {
    expect(merge(null, day('same', ['x']), day('same', ['x', 'y'])).value.data.dayNotes!.writeUps.map((item) => item.text)).toEqual(['x', 'y'])
  })
})

test('random changes: the same both ways, and laid beside either side again it stays', () => {
  let state = 7
  const roll = (below: number): number => {
    state = (Math.imul(state, 1103515245) + 12345) & 0x7fffffff
    return (state >> 8) % below
  }
  const changes: Array<() => Partial<EntryData> | ((from: EntryData) => Partial<EntryData>)> = [
    () => ({ entryPrice: 600000 + roll(4) }),
    () => ({ exitPrice: roll(3) === 0 ? null : 601000 + roll(4) }),
    () => ({ outcome: (['win', 'loss', null] as const)[roll(3)]!, origins: roll(2) === 0 ? {} : { outcome: { from: 'default' } } }),
    () => ({ entryMin: 600 + roll(3), origins: roll(2) === 0 ? {} : { entryMin: { from: 'words', key: 'entry' } } }),
    () => ({ rawText: ['long', 'long from the low', 'short', '', 'long, then out'][roll(5)]! }),
    () => (from) => ({ legs: [...from.legs, leg(`leg-${roll(5)}`, { accountId: `account-${roll(3)}`, netCents: roll(3), netFrom: 'typed' })] }),
    () => (from) => ({ legs: from.legs.map((one) => (roll(2) === 0 ? { ...one, netCents: roll(9), netFrom: 'typed' as const, contracts: roll(3) + 1 } : one)) }),
    () => (from) => ({ legs: from.legs.slice(1) }),
    () => (from) => ({ shots: [...from.shots, shot(`shot-${roll(5)}`, `picture-${roll(4)}`, { caption: roll(2) === 0 ? 'x' : '' })] }),
    () => (from) => ({ shots: from.shots.slice(1).map((one) => ({ ...one, caption: `c${roll(3)}` })) }),
    () => ({ confluences: [{ id: 'fvg', tf: roll(2) === 0 ? null : '5m' }, { id: `c${roll(3)}`, tf: null, ...(roll(2) === 0 ? { origin: { from: 'default' as const } } : {}) }] }),
    () => ({ noteIds: [`note-000${roll(4)}`, `note-000${4 + roll(4)}`] }),
    () => (from) => ({ review: { ...from.review, lesson: ['a', 'b', ''][roll(3)]!, lookedAt: roll(2) === 0 ? null : NOW + roll(9), model: roll(2) === 0 } }),
    () => ({ label: ['', 'a', 'b'][roll(3)]! }),
    () => ({ starredAt: roll(2) === 0 ? null : NOW + roll(3), book: roll(2) === 0 ? 'funded' : undefined }),
    () => ({ rules: [{ ruleId: 'r1', text: 'wait', answer: (['followed', 'broken', null] as const)[roll(3)]!, ...(roll(2) === 0 ? { origin: { from: 'default' as const } } : {}) }] })
  ]
  const change = (from: EntryData): EntryData => {
    let next = from
    for (let left = roll(5); left > 0; left--) {
      const found = changes[roll(changes.length)]!()
      next = sanitizeEntryData({ ...next, ...(typeof found === 'function' ? found(next) : found) }, NOW)
    }
    return next
  }
  for (let round = 0; round < 4000; round++) {
    const common = change(change(data()))
    const [here, theirs] = [value(change(common)), value(change(common))]
    const base = roll(3) === 0 ? null : value(common)
    const found = merge(base, here, theirs)
    for (const side of [here, theirs]) expect(canon(mergeEntry({ base, here: found.value, hereAt: 9, theirs: side, theirsAt: 2 }).value), `round ${round}`).toBe(canon(found.value))
    // A paragraph is never gone: it is in the entry or in its spare.
    const kept = `${found.value.data.rawText}\n${found.spare?.data.rawText ?? ''}`
    for (const side of [here, theirs]) if (!base || side.data.rawText !== base.data.rawText) expect(kept, `round ${round}`).toContain(side.data.rawText)
  }
})
