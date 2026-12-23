/** Exercise the actual renderer's undoable journal store without a window or a user's files. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defaultJournalConfig } from '@shared/trades/defaults'
import { MAX_PARAGRAPH, sanitizeEntryData } from '@shared/trades/sanitize'
import type { EntryData } from '@shared/trades/types'
import type { TnApi } from '../../../src/preload/api'
import { setState } from '../../../src/renderer/src/state/store'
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
    trashEntry: vi.fn(async () => ({ trashCount: 1 })),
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
const { captureTrade, followupTrade, reviewDownloads, canUndoCapture, undoCapture } = await vi.importActual<{
  captureTrade: (text: string, images?: string[], via?: 'voice' | 'typed') => Reply
  followupTrade: (id: string, text: string, images?: string[]) => Reply
  reviewDownloads: () => Reply
  canUndoCapture: (entryId: string) => boolean
  undoCapture: (entryId: string) => Promise<boolean>
}>('../../../src/renderer/src/q/capture/log')
const { updateEntry } = await vi.importActual<{
  updateEntry: (id: string, recipe: (d: EntryData) => EntryData, options?: { undoLabel: string }) => Promise<boolean>
}>('../../../src/renderer/src/trades/actions')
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

  it('keeps a reported trade as said only, typed or spoken, and a follow-up keeps it so', async () => {
    const typed = await captureTrade('Long MES after the London sweep')
    expect(typed.message).toContain('Saved in Trades as said only')
    expect(getTrades().entries[typed.entryId!]!.data.said).toEqual({ at: expect.any(Number), via: 'typed' })
    const spoken = await captureTrade('Short MNQ after the opening range retest', [], 'voice')
    expect(getTrades().entries[spoken.entryId!]!.data.said?.via).toBe('voice')
    const more = await followupTrade(typed.entryId!, 'My stop was under the low.')
    expect(more.entryId).toBe(typed.entryId)
    expect(more.message).toContain('stays said only')
    expect(getTrades().entries[typed.entryId!]!.data.said?.via).toBe('typed')
    // Words of a setup he did not take make a missed setup, never a said-only trade.
    const passed = await captureTrade('sat out the london long')
    const data = getTrades().entries[passed.entryId!]!.data
    expect(data.missed).toBe(true)
    expect(passed.message).toContain('Excluded from results')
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

  it('a follow-up that says he never took it makes the trade he told a setup he did not take, by the journal’s own reading', async () => {
    for (const [i, words] of ['Never got filled', 'Liked the long at 7302, never got filled', 'Couldn’t pull the trigger', 'Ended up not taking it', 'Never got in, it left', 'Limit never filled', 'Hypothetical only'].entries()) {
      const told = await captureTrade(`Long MES at 7302 off the ob, look ${i}`)
      await followupTrade(told.entryId!, words)
      expect(getTrades().entries[told.entryId!]!.data.missed, words).toBe(true)
    }
  })

  it('a follow-up about another setup, another person or the trade he is in leaves it his trade', async () => {
    for (const [i, words] of [
      'Limit for the runner never filled', 'Then I passed on a short at 7330', 'Froze on the second one', 'Passed on the next one', 'My buddy chickened out of the 7318 long',
      'Froze and let it hit my stop', 'Chickened out early', 'Liked a short up at 7330, never got filled', 'Didn’t take the NQ one', 'Did I ever get filled?', 'No trades after that', 'Had 7310 as my target, missed it'
    ].entries()) {
      const told = await captureTrade(`Long MES at 7302 off the ob, look ${i}`)
      await followupTrade(told.entryId!, words)
      expect(getTrades().entries[told.entryId!]!.data.missed, words).toBe(false)
    }
  })

  it('his notes quoted in the trade’s words are no part of what he says of it now', async () => {
    const told = await captureTrade('Long MES at 7302 off the ob')
    await updateEntry(told.entryId!, (data) => ({ ...data, rawText: `${data.rawText}\nNotes I wrote around this trade, Chicago time:\n9:20 AM CT, before entry: wanted to long 7302 off the ob` }))
    // "Wanted to long 7302" and then "froze" would be a setup let go, had he said both now.
    await followupTrade(told.entryId!, 'Froze')
    expect(getTrades().entries[told.entryId!]!.data.missed).toBe(false)
    const said = await captureTrade('Long MES, wanted to long 7306 off the ob')
    await followupTrade(said.entryId!, 'Froze')
    expect(getTrades().entries[said.entryId!]!.data.missed).toBe(true)
  })

  it.each([
    ['MES short 9:43', 'market'],
    ['MES', 'market'],
    ['Short MNQ', 'direction'],
    ['Entered at 9:43', 'entry time'],
    ['On 11/17/2024 I went long MNQ at 9:34', 'date']
  ])('keeps a conflicting follow-up in the draft without changing the journal (%s)', async (text, field) => {
    const id = (await captureTrade('Long MNQ, entered at 9:34')).entryId!
    const original = structuredClone(getTrades().entries[id])
    const reply = await followupTrade(id, text, text === 'MES' ? [chart] : [])
    expect(reply.entryId).toBeUndefined()
    expect(reply.message).toContain(field)
    expect(reply.message).toContain('Log trade')
    expect(getTrades().entries[id]).toEqual(original)
    expect(getTrades().undo).toHaveLength(1)
    expect(api.saveEntry).not.toHaveBeenCalled()
    expect(importImageFile).not.toHaveBeenCalled()
    expect(api.createEntry).toHaveBeenCalledTimes(1)
  })

  it('adds a direct market answer and a missing entry time without confusing exits or comparisons with entries', async () => {
    const id = (await captureTrade('I went long after the sweep')).entryId!
    expect((await followupTrade(id, 'MNQ.')).entryId).toBe(id)
    expect(getTrades().entries[id]!.data.instrument).toBe('MNQ')
    for (const words of ['I was watching MES rip.', 'I exited at 9:42', 'I should have entered at 9:12', 'Entered around 9:31']) {
      expect((await followupTrade(id, words)).entryId, words).toBe(id)
      expect(getTrades().entries[id]!.data.entryMin, words).toBeNull()
    }
    const before = getTrades().entries[id]!.data
    expect((await followupTrade(id, 'Entered at 9:31')).entryId).toBe(id)
    const saved = getTrades().entries[id]!.data
    expect(saved).toMatchObject({ instrument: 'MNQ', direction: 'long', entryMin: 571, exitMin: null })
    expect(saved.reader.spans['entryTime:09:31']![0]!.from).toBeGreaterThan(before.rawText.length)
    expect(await undoCapture(id)).toBe(true)
    expect(getTrades().entries[id]!.data).toEqual(before)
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

  it('with the Funded calendar showing, a trade told to Q is kept there, and the reply says so on its last line', async () => {
    setTrades((state) => ({ config: { ...state.config, ui: { ...state.config.ui, book: 'funded' } } }))
    const told = await captureTrade('Log this trade. Long MES at 8:35 after the London sweep.')
    expect(told.entryId).toBeTruthy()
    expect((vi.mocked(api.createEntry).mock.calls.at(-1)![0] as { data: EntryData }).data.book).toBe('funded')
    expect(getTrades().entries[told.entryId!]!.data.book).toBe('funded')
    expect(told.message).toContain('Saved in Trades as said only')
    expect(told.message.split('\n').at(-1)).toBe('In your Funded calendar.')
    // More words for it: still Funded, still said.
    const more = await followupTrade(told.entryId!, 'My stop was under the low.')
    expect(getTrades().entries[told.entryId!]!.data.book).toBe('funded')
    expect(more.message.split('\n').at(-1)).toBe('In your Funded calendar.')
  })

  it('with the Funded calendar showing, the question Q still asks stays the last line, so the chat waits for his answer and it goes onto that trade', async () => {
    setTrades((state) => ({ config: { ...state.config, ui: { ...state.config.ui, book: 'funded' } } }))
    const told = await captureTrade('Log this trade. Long at 8:35 after the London sweep.')
    // coach.ts keeps the trade open for his answer while the reply ends with a question.
    expect(told.message.split('\n').slice(-2)).toEqual(['In your Funded calendar.', 'Which market was this?'])
    const market = await followupTrade(told.entryId!, 'MES')
    expect(market.entryId).toBe(told.entryId)
    expect(getTrades().entries[told.entryId!]!.data).toMatchObject({ instrument: 'MES', direction: 'long', book: 'funded' })
    expect(market.message.split('\n').at(-1)).toBe('In your Funded calendar.')
    const side = await captureTrade('Took one MNQ at 8:20 off the sweep.')
    expect(side.message.split('\n').slice(-2)).toEqual(['In your Funded calendar.', 'Were you long or short?'])
  })

  it('with Eval showing, an Eval trade’s reply is word for word as before: no calendar named', async () => {
    const told = await captureTrade('Long MES after the London sweep')
    expect('book' in getTrades().entries[told.entryId!]!.data).toBe(false)
    expect(told.message).not.toContain('calendar')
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

describe('a trade told to Q once that day’s file is in', () => {
  /** Wednesday 18 November 2026, 16:30 in Chicago: after the day's file was imported. */
  const evening = Date.UTC(2026, 10, 18, 22, 30)
  /** A trade the file brought that day, in at `hour:minute:second` Chicago time and out four minutes later. */
  const fromFile = (id: string, minutes: number, patch: Partial<EntryData> = {}, seconds = 0, contract = 'MESZ6') => {
    const tIn = Date.UTC(2026, 10, 18, 6, 0, seconds) + minutes * 60_000
    return row(
      id,
      sanitizeEntryData(
        {
          kind: 'trade',
          draft: false,
          day: '2026-11-18',
          loggedAt: evening - 3_600_000,
          instrument: 'MES',
          direction: 'long',
          entryMin: minutes,
          exitMin: minutes + 4,
          entryPrice: 741_200,
          exitPrice: 742_125,
          rawText: '',
          imported: { source: 'tradesyncer', at: evening - 3_600_000, contract, trades: [{ account: 'DEMO-000000-01', key: id }], tIn, tOut: tIn + 240_000 },
          ...patch
        },
        evening
      )
    )
  }
  const seed = (...rows: ReturnType<typeof row>[]) => setTrades({ entries: Object.fromEntries(rows.map((item) => [item.id, item])) })
  beforeEach(() => setState({ clockOffsetMs: evening - Date.now() }))
  afterEach(() => setState({ clockOffsetMs: 0 }))

  it('puts his words on the one trade of the file that fits, never a number of the file’s, and keeps no said-only twin', async () => {
    const onFile = fromFile('file-1', 10 * 60 + 10, {}, 40)
    seed(onFile)
    const reply = await captureTrade('Long MES after the London low sweep, I felt rushed')
    expect(reply.entryId).toBe('file-1')
    expect(reply.message).toContain('Added to your 10:10 MES long from your file.')
    expect(reply.message).not.toContain('said only')
    expect(api.createEntry).not.toHaveBeenCalled()
    expect(Object.keys(getTrades().entries)).toEqual(['file-1'])
    const data = getTrades().entries['file-1']!.data
    expect(data.rawText).toBe('Long MES after the London low sweep, I felt rushed')
    // Never a number of the file's.
    for (const field of ['instrument', 'direction', 'entryMin', 'exitMin', 'entryPrice', 'exitPrice', 'legs', 'imported'] as const) expect(data[field], field).toEqual(onFile.data[field])
    expect(data.said).toEqual({ at: expect.any(Number), via: 'typed' })
    // The same words again add nothing.
    expect((await captureTrade('Long MES after the London low sweep, I felt rushed')).message).toContain('Already saved')
    expect(getTrades().entries['file-1']!.data.rawText).toBe('Long MES after the London low sweep, I felt rushed')
    expect(api.saveEntry).toHaveBeenCalledTimes(1)
  })

  it('finds the trade on file in the other calendar: his words go onto it, it stays where it is, and the reply says which calendar', async () => {
    const onFile = fromFile('file-eval', 10 * 60 + 10, {}, 40)
    seed(onFile)
    setTrades((state) => ({ config: { ...state.config, ui: { ...state.config.ui, book: 'funded' } } }))
    const reply = await captureTrade('Long MES after the London low sweep, I felt rushed')
    expect(reply.entryId).toBe('file-eval')
    expect(api.createEntry).not.toHaveBeenCalled()
    expect(Object.keys(getTrades().entries)).toEqual(['file-eval'])
    const data = getTrades().entries['file-eval']!.data
    expect(data.rawText).toBe('Long MES after the London low sweep, I felt rushed')
    expect('book' in data).toBe(false)
    expect(reply.message).toContain('Added to your 10:10 MES long from your file.')
    expect(reply.message.split('\n').at(-1)).toBe('In your Eval calendar.')
  })

  const showFunded = (): void => setTrades((state) => ({ config: { ...state.config, ui: { ...state.config.ui, book: 'funded' } } }))

  it('on my funded: with only the evals’ file in, his words make a said-only Funded trade, and never go onto the Eval one', async () => {
    const onFile = fromFile('file-eval', 10 * 60 + 10, {}, 40)
    seed(onFile)
    showFunded()
    const reply = await captureTrade('Log this trade. Long MES at 10:11 on my funded, swept the London low.')
    expect(reply.entryId).not.toBe('file-eval')
    const made = getTrades().entries[reply.entryId!]!.data
    expect(made).toMatchObject({ book: 'funded', instrument: 'MES', direction: 'long', entryMin: 10 * 60 + 11, said: { via: 'typed' } })
    expect(getTrades().entries['file-eval']!.data).toEqual(onFile.data)
    // The funded accounts' file is still to come, and can confirm it.
    expect(reply.message).toContain('until your Tradesyncer import confirms the fill')
    expect(reply.message).not.toContain('choose Link')
    expect(reply.message.split('\n').at(-1)).toBe('In your Funded calendar.')
    const more = await followupTrade(reply.entryId!, 'My stop was under the low.')
    expect(more.message).not.toContain('choose Link')
    // The calendar he names wins over the one showing, both ways.
    const evals = await captureTrade('Short MES at 11:30 on my eval, faded the high')
    expect('book' in getTrades().entries[evals.entryId!]!.data).toBe(false)
    expect(evals.message.split('\n').at(-1)).toBe('In your Eval calendar.')
    const named = await captureTrade('Long MES at 10:12 on my eval, felt calm')
    expect(named.entryId).toBe('file-eval')
  })

  it('a trade that fits in both calendars is the one of the calendar showing', async () => {
    const both = () => seed(fromFile('file-eval', 10 * 60 + 10, {}, 40), fromFile('file-funded', 10 * 60 + 10, { book: 'funded' }, 42))
    both()
    expect((await captureTrade('Long MES at 10:11 off the 5m gap')).entryId).toBe('file-eval')
    both()
    showFunded()
    const reply = await captureTrade('Long MES at 10:11 off the 5m gap')
    expect(reply.entryId).toBe('file-funded')
    expect(reply.message.split('\n').at(-1)).toBe('In your Funded calendar.')
    expect(getTrades().entries['file-eval']!.data.rawText).toBe('')
    // The same for the exact minute, which is matched before the file's own rule.
    both()
    showFunded()
    expect((await captureTrade('Long MES at 10:10, took the retest')).entryId).toBe('file-funded')
  })

  it('takes the import’s own five minutes for a time he gives, and Undo puts the trade back as the file left it', async () => {
    const onFile = fromFile('file-near', 10 * 60 + 10, {}, 40)
    seed(onFile)
    const reply = await captureTrade('Long MES at 10:11 off the 5m gap')
    expect(reply.entryId).toBe('file-near')
    expect(reply.message).toContain('Added to your 10:10 MES long from your file.')
    expect(getTrades().entries['file-near']!.data.entryMin).toBe(10 * 60 + 10)
    expect(await undoCapture('file-near')).toBe(true)
    expect(getTrades().entries['file-near']!.data).toEqual(onFile.data)
    // Twenty minutes off is not the import's rule: said only, and Link is named.
    const far = await captureTrade('Long MES at 10:30 off the 5m gap')
    expect(far.entryId).not.toBe('file-near')
    expect(getTrades().entries[far.entryId!]!.data.said?.via).toBe('typed')
    expect(far.message).toContain('Your file already has 1 MES long that day: open this trade in Trades and choose Link.')
    expect(far.message).not.toContain('until your')
  })

  it('keeps it said only and names Link when several trades of the file fit, and says so when none does', async () => {
    seed(fromFile('file-a', 10 * 60 + 10), fromFile('file-b', 11 * 60 + 5), fromFile('mnq', 12 * 60, { instrument: 'MNQ', direction: 'short' }, 0, 'MNQZ6'))
    const several = await captureTrade('Long MES after the London low sweep')
    expect(several.entryId).toBeTruthy()
    expect(['file-a', 'file-b']).not.toContain(several.entryId)
    expect(several.message).toContain('Saved in Trades as said only')
    expect(several.message).toContain('Your file already has 2 MES longs that day: open this trade in Trades and choose Link.')
    expect(several.message).not.toContain('until your')
    expect(getTrades().entries['file-a']!.data.rawText).toBe('')
    // A follow-up on it says the same.
    const more = await followupTrade(several.entryId!, 'My stop was under the low.')
    expect(more.message).toContain('It stays said only. Your file already has 2 MES longs that day')
    const none = await captureTrade('Short MES after the New York open')
    expect(none.message).toContain('Saved in Trades as said only. It counts in no stat. Your file for that day has no trade that fits it.')
    // A trade told before the day's file is in waits for the import, as before.
    clearTrades()
    setTrades({ loaded: true, config: defaultJournalConfig('America/Chicago', now) })
    const early = await captureTrade('Long MES after the London low sweep')
    expect(early.message).toContain('until your Tradesyncer import confirms the fill')
  })
})

describe('Undo the latest Q capture', () => {
  it('takes back only the newest creation through journal Trash and never repeats', async () => {
    const first = (await captureTrade('Long MES')).entryId!
    const second = (await captureTrade('Short MNQ')).entryId!
    expect(canUndoCapture(second)).toBe(true)
    expect(await undoCapture(first)).toBe(false)
    const undo = undoCapture(second)
    expect(await undoCapture(second)).toBe(false)
    expect(await undo).toBe(true)
    expect(api.trashEntry).toHaveBeenCalledExactlyOnceWith(second)
    expect(getTrades().entries[second]).toBeUndefined()
    expect(getTrades().entries[first]).toBeDefined()
    expect(getTrades().undo).toHaveLength(1)
    expect(canUndoCapture(first)).toBe(false)
  })

  it('undoes an appended follow-up without removing the original entry or its chart', async () => {
    const id = (await captureTrade('Long MES', [chart])).entryId!
    const original = getTrades().entries[id]!.data
    await followupTrade(id, 'Actually I did not take it.')
    expect(getTrades().entries[id]!.data.missed).toBe(true)
    expect(await undoCapture(id)).toBe(true)
    expect(api.trashEntry).not.toHaveBeenCalled()
    expect(getTrades().entries[id]!.data).toEqual(original)
    expect(getTrades().undo).toHaveLength(1)
    expect(canUndoCapture(id)).toBe(false)
  })

  it('cannot take back an older write after a duplicate submission or restart', async () => {
    const id = (await captureTrade('Long MES')).entryId!
    const duplicate = captureTrade('Long MES')
    expect(canUndoCapture(id)).toBe(false)
    expect((await duplicate).entryId).toBe(id)
    expect(await undoCapture(id)).toBe(false)
    await followupTrade(id, 'I saw a sweep')
    expect(canUndoCapture(id)).toBe(true)
    const saved = structuredClone(getTrades().entries)
    clearTrades()
    setTrades({ loaded: true, entries: saved })
    expect(await undoCapture(id)).toBe(false)
    expect(api.trashEntry).not.toHaveBeenCalled()
  })

  it.each([true, false])('protects later user edits (new undo step = %s)', async (ownStep) => {
    const id = (await captureTrade('Long MES')).entryId!
    await updateEntry(id, (d) => ({ ...d, label: 'Preserve this' }), ownStep ? { undoLabel: 'Name the trade' } : undefined)
    expect(canUndoCapture(id)).toBe(false)
    expect(await undoCapture(id)).toBe(false)
    expect(getTrades().entries[id]!.data.label).toBe('Preserve this')
    expect(api.trashEntry).not.toHaveBeenCalled()
  })

  it('protects an unrelated top step even if its label is identical', async () => {
    const other = (await captureTrade('Long MES')).entryId!
    const id = (await captureTrade('Short MNQ')).entryId!
    await updateEntry(other, (d) => ({ ...d, label: 'Mine' }), { undoLabel: 'Log a trade with Q' })
    const stack = getTrades().undo
    expect(await undoCapture(id)).toBe(false)
    expect(getTrades().undo).toBe(stack)
    expect(getTrades().entries[other]!.data.label).toBe('Mine')
  })

  it('rejects undo when a manual edit was merged while Q was saving', async () => {
    vi.mocked(api.createEntry).mockImplementationOnce(async ({ id, data }) => {
      await Promise.resolve()
      void updateEntry(id, (d) => ({ ...d, label: 'Typed during save' }))
      return { entry: row(id, data) }
    })
    const id = (await captureTrade('Long MES')).entryId!
    expect(getTrades().entries[id]!.data.label).toBe('Typed during save')
    expect(await undoCapture(id)).toBe(false)
    expect(api.trashEntry).not.toHaveBeenCalled()
  })

  it('reports a failed follow-up rollback and leaves the saved version in place', async () => {
    const id = (await captureTrade('Long MES')).entryId!
    await followupTrade(id, 'I saw a sweep')
    const saved = getTrades().entries[id]
    vi.mocked(api.saveEntry).mockRejectedValueOnce(new Error('disk full'))
    expect(await undoCapture(id)).toBe(false)
    expect(getTrades().entries[id]).toEqual(saved)
    expect(canUndoCapture(id)).toBe(false)
    expect(api.trashEntry).not.toHaveBeenCalled()
  })

  it('reports a failed journal undo without trying another step', async () => {
    const id = (await captureTrade('Long MES')).entryId!
    vi.mocked(api.trashEntry).mockRejectedValueOnce(new Error('disk full'))
    expect(await undoCapture(id)).toBe(false)
    expect(getTrades().entries[id]).toBeDefined()
    expect(canUndoCapture(id)).toBe(false)
  })
})

const { saveFrames } = await vi.importActual<{
  saveFrames: (id: string, frames: readonly { role: 'before' | 'entry' | 'exit'; at: number; file: File }[]) => Promise<number>
}>('../../../src/renderer/src/q/clip/saveFrames')

describe('Replay pictures stay on the verified journal trade', () => {
  const imported = { source: 'tradesyncer', contract: 'MNQH7', at: now, tIn: now - 90_000, tOut: now, trades: [] }
  const frame = (role: 'entry' | 'before' | 'exit') => ({
    at: role === 'before' ? now - 150_000 : role === 'entry' ? now - 90_000 : now,
    role,
    file: new File(['synthetic test frame'], 'test.jpeg', { type: 'image/jpeg' })
  })
  function setup() {
    const entry = row(
      'verified',
      sanitizeEntryData({ kind: 'trade', draft: false, loggedAt: now, imported, rawText: 'My notes' }, now)
    )
    setTrades({ entries: { [entry.id]: entry } })
    return entry
  }
  it('attaches all confirmed frames once in a single undoable change while preserving fills and the note', async () => {
    const entry = setup()
    const frames = [frame('before'), frame('entry'), frame('exit')]
    expect(await saveFrames(entry.id, frames)).toBe(3)
    expect(await saveFrames(entry.id, frames)).toBe(0)
    expect(api.saveEntry).toHaveBeenCalledTimes(1)
    expect(importImageFile).toHaveBeenCalledTimes(3)
    const data = getTrades().entries[entry.id]!.data
    expect(data.imported).toEqual(imported)
    expect(data.rawText).toBe('My notes')
    expect(data.shots.map((s) => s.role)).toEqual(['before', 'entry', 'exit'])
    expect(data.shots[0]!.caption).toContain('08:34:50 CT')
    expect(getTrades().undo).toHaveLength(1)
    expect(api.createEntry).not.toHaveBeenCalled()
  })
  it('rejects stale entry times and images for a missing trade before creating attachments', async () => {
    const entry = setup()
    await expect(saveFrames(entry.id, [{ ...frame('before'), at: now }])).rejects.toThrow('fill times changed')
    await expect(saveFrames('missing', [frame('entry')])).rejects.toThrow('imported trade')
    expect(importImageFile).not.toHaveBeenCalled()
    expect(api.saveEntry).not.toHaveBeenCalled()
  })
  it('refuses to attach a preview if a fill changes during image decoding', async () => {
    const entry = setup()
    const pending = saveFrames(entry.id, [frame('entry')])
    setTrades({
      entries: { [entry.id]: row(entry.id, { ...entry.data, imported: { ...entry.data.imported!, tIn: now - 95_000 } }) }
    })
    await expect(pending).rejects.toThrow('fill times changed')
    expect(api.saveEntry).not.toHaveBeenCalled()
  })
})
