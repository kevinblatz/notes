/** Exercise the actual renderer's undoable journal store without a window or a user's files. */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { defaultJournalConfig } from '@shared/trades/defaults'
import { MAX_PARAGRAPH, sanitizeEntryData } from '@shared/trades/sanitize'
import type { EntryData } from '@shared/trades/types'
import type { TnApi } from '../../../src/preload/api'
import { clearTrades, getTrades, setTrades } from '../../../src/renderer/src/trades/store'

const now = Date.UTC(2026, 10, 18, 14, 37, 20)
const chart = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII='
const row = (id: string, data: EntryData, revision = 1) => ({
  id,
  data: sanitizeEntryData(data, now),
  revision,
  createdAt: now,
  updatedAt: now,
  deletedAt: null
})
vi.mock('../../../src/renderer/src/lib/api', () => ({
  api: {
    listImportFiles: vi.fn(async () => []),
    readImportFile: vi.fn(),
    createEntry: vi.fn(async ({ id, data }) => ({ entry: row(id, data) })),
    saveEntry: vi.fn(async ({ id, data, expectedRevision }) => ({ status: 'ok', entry: row(id, data, expectedRevision + 1) }))
  }
}))
vi.mock('../../../src/renderer/src/lib/images', () => ({
  importImageFile: vi.fn(async () => ({ attachment: { id: 'attachment-01' }, width: 1, height: 1 }))
}))
vi.mock('../../../src/renderer/src/lib/spelling', () => ({ loadSpelling: async () => null }))
vi.mock('../../../src/renderer/src/state/actions', () => ({
  announce: vi.fn(),
  reportUnsavedFrom: vi.fn(),
  toast: vi.fn(),
  switchTab: async () => true
}))
vi.mock('../../../src/renderer/src/state/hotkeys', () => ({ endInlineTyping: vi.fn() }))

// Import the renderer after replacing its window-only dependencies. Node tests have no DOM.
type Reply = Promise<{ message: string; entryId?: string }>
const { captureTrade, followupTrade, reviewDownloads } = await vi.importActual<{
  captureTrade: (text: string, images?: string[]) => Reply
  followupTrade: (id: string, text: string, images?: string[]) => Reply
  reviewDownloads: () => Reply
}>('../../../src/renderer/src/q/capture/log')
const { api } = await vi.importMock<{ api: TnApi }>('../../../src/renderer/src/lib/api')
const { importImageFile } = await vi.importMock<{ importImageFile: () => void }>('../../../src/renderer/src/lib/images')

beforeEach(() => {
  vi.clearAllMocks()
  clearTrades()
  setTrades({ loaded: true, config: defaultJournalConfig('America/Chicago', now) })
})

describe('Q capture writes through the existing journal', () => {
  it('serializes duplicate submits, keeps the quick-box draft and appends corrections to the same trade', async () => {
    const draft = row('old-draft', sanitizeEntryData({ draft: true, loggedAt: now, rawText: 'still typing' }, now))
    setTrades({ draft })
    const text = 'Long MES on London sweep, feeling rushed'
    const [one, two] = await Promise.all([captureTrade(text, [chart]), captureTrade(text, [chart])])
    expect(one.entryId).toBeTruthy()
    expect(two.entryId).toBe(one.entryId)
    expect(api.createEntry).toHaveBeenCalledTimes(1)
    expect(importImageFile).toHaveBeenCalledTimes(1)
    expect(getTrades().undo).toHaveLength(1)
    expect(getTrades().draft).toEqual(draft)
    const words = 'Stop was below London low, not 6000. Made $750.'
    const answer = await followupTrade(one.entryId!, words)
    expect(answer.entryId).toBe(one.entryId)
    expect(api.saveEntry).toHaveBeenCalledTimes(1)
    expect(Object.values(getTrades().entries)).toHaveLength(1)
    const data = getTrades().entries[one.entryId!]!.data
    expect(data.rawText).toBe(text + '\n' + words)
    expect(data.legs).toEqual([])
    expect(data.stopPrice).toBeNull()
    expect(data.shots).toHaveLength(1)
    expect(data.shots[0]!.attachmentId).toBe('attachment-01')
    expect(getTrades().undo).toHaveLength(2)
  })

  it('keeps skipped setups separate from fills and accepts a correction to a pending note', async () => {
    const words = 'I missed this trade. MES long.'
    const skipped = await captureTrade(words)
    expect(skipped.message).toContain('Excluded from results')
    expect((await captureTrade(words, [chart])).entryId).toBe(skipped.entryId)
    expect(getTrades().entries[skipped.entryId!]!.data.missed).toBe(true)
    const pending = await captureTrade('Long MES')
    expect(pending.entryId).not.toBe(skipped.entryId)
    expect(getTrades().entries[pending.entryId!]!.data.missed).toBe(false)
    await followupTrade(pending.entryId!, 'Actually I did not take it.')
    expect(getTrades().entries[pending.entryId!]!.data.missed).toBe(true)
    expect(api.createEntry).toHaveBeenCalledTimes(2)
  })

  it('avoids duplicate chart-only thoughts and never treats a remote path as image bytes', async () => {
    const first = await captureTrade('', [chart])
    expect(first.entryId).toBeTruthy()
    expect((await captureTrade('', [chart])).entryId).toBe(first.entryId)
    expect((await captureTrade('Wrong source', ['https://example.org/test.png'])).entryId).toBeUndefined()
    expect(importImageFile).toHaveBeenCalledTimes(1)
    expect(Object.values(getTrades().entries)).toHaveLength(1)
  })

  it('declines a missing followup target, empty input, and overflow without writing anything', async () => {
    expect((await followupTrade('no-such-entry', 'Amend this one')).entryId).toBeUndefined()
    expect((await captureTrade('  ')).entryId).toBeUndefined()
    expect((await captureTrade('x'.repeat(MAX_PARAGRAPH + 1))).entryId).toBeUndefined()
    expect(api.createEntry).not.toHaveBeenCalled()
    expect(api.saveEntry).not.toHaveBeenCalled()
  })

  it('reports a failed write and allows the same trade to be retried', async () => {
    vi.mocked(api.createEntry).mockRejectedValueOnce(new Error('disk full'))
    expect((await captureTrade('Long MES')).entryId).toBeUndefined()
    expect(Object.values(getTrades().entries)).toHaveLength(0)
    expect((await captureTrade('Long MES')).entryId).toBeTruthy()
    expect(Object.values(getTrades().entries)).toHaveLength(1)
  })

  it('opens an export for review without importing or replacing a pending review', async () => {
    const name = 'orders_history_1.csv'
    vi.mocked(api.listImportFiles).mockResolvedValueOnce([{ name, id: 'file-1', size: 460, modifiedAt: now }])
    vi.mocked(api.readImportFile).mockResolvedValueOnce({ name, text: 'synthetic review' })
    expect((await reviewDownloads()).message).toContain('1 export')
    expect((await reviewDownloads()).message).toContain('already open')
    expect(getTrades().importing?.files).toEqual([{ name, text: 'synthetic review' }])
    expect(api.readImportFile).toHaveBeenCalledTimes(1)
    expect(api.createEntry).not.toHaveBeenCalled()
  })
})
