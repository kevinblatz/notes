/**
 * Eval | Funded (DAY.md 5.1): the journal's two calendars, as data. A Funded entry, and a Funded
 * day page, carry `book: 'funded'`; nothing else carries the key, so everything he has from before
 * is Eval exactly as it was stored. The switch's side is `ui.book` in the config, the same way.
 */
import { describe, expect, it } from 'vitest'
import { BOOK_NAME, BOOKS, bookOf, daySlot, otherBook, slotOfRecord, withBook } from '@shared/trades/book'
import { defaultJournalConfig } from '@shared/trades/defaults'
import { sanitizeEntryData, sanitizeJournalConfig } from '@shared/trades/sanitize'
import type { EntryData, JournalUi } from '@shared/trades/types'

const NOW = Date.UTC(2026, 10, 19, 15, 0) // Thu 19 Nov 2026, 10:00 in New York
const DAY = '2026-11-19'
const JUNK: readonly unknown[] = ['eval', 'Funded', 'FUNDED', 1, null, true, {}, ['funded']]

const trade = (patch: Record<string, unknown> = {}): EntryData =>
  sanitizeEntryData({ kind: 'trade', day: DAY, loggedAt: NOW, instrument: 'MES', direction: 'long', entryPrice: 610000, exitPrice: 611000, rawText: 'long off the sweep', ...patch }, NOW)
const run = (patch: Record<string, unknown> = {}): EntryData => sanitizeEntryData({ kind: 'run', day: DAY, loggedAt: NOW, tradeCountMin: 3, tradeCountMax: 4, rawText: 'took a few scalps', ...patch }, NOW)
const dayPage = (patch: Record<string, unknown> = {}): EntryData =>
  sanitizeEntryData({ kind: 'day', day: DAY, loggedAt: NOW, rawText: 'a slow day', dayNotes: { morning: 'Wait for the sweep.', writeUps: [] }, ...patch }, NOW)

describe('the two calendars', () => {
  it('are Eval and Funded, by those names', () => {
    expect(BOOKS).toEqual(['eval', 'funded'])
    expect(BOOK_NAME).toEqual({ eval: 'Eval', funded: 'Funded' })
    expect(otherBook('eval')).toBe('funded')
    expect(otherBook('funded')).toBe('eval')
  })

  it('reads everything but the one mark as Eval: missing, junk, another spelling', () => {
    expect(bookOf({ book: 'funded' })).toBe('funded')
    expect(bookOf({})).toBe('eval')
    for (const value of JUNK) expect(bookOf({ book: value }), JSON.stringify(value)).toBe('eval')
    expect(bookOf(trade())).toBe('eval')
  })

  it('withBook: the key added for Funded, taken away for Eval, and the very same object when nothing changes', () => {
    const plain = trade()
    expect(withBook(plain, 'eval')).toBe(plain)
    const funded = withBook(plain, 'funded')
    expect(funded).not.toBe(plain)
    expect(funded.book).toBe('funded')
    expect(withBook(funded, 'funded')).toBe(funded)
    const back = withBook(funded, 'eval')
    expect('book' in back).toBe(false)
    expect(JSON.stringify(back)).toBe(JSON.stringify(plain))
    // The data it was given is never changed.
    expect('book' in plain).toBe(false)
    expect(funded.book).toBe('funded')
  })

  it('withBook works on what the tab remembers too', () => {
    const ui: JournalUi = defaultJournalConfig().ui
    expect(withBook(ui, 'eval')).toBe(ui)
    const flipped = withBook(ui, 'funded')
    expect(flipped).toEqual({ ...ui, book: 'funded' })
    expect(bookOf(flipped)).toBe('funded')
    expect('book' in withBook(flipped, 'eval')).toBe(false)
    expect(withBook(flipped, 'eval')).toEqual(ui)
  })

  it('a day page sits under its bare day in Eval, and under funded|day in Funded', () => {
    expect(daySlot('eval', DAY)).toBe(DAY)
    expect(daySlot('funded', DAY)).toBe(`funded|${DAY}`)
    expect(slotOfRecord(dayPage())).toBe(DAY)
    expect(slotOfRecord(dayPage({ book: 'funded' }))).toBe(`funded|${DAY}`)
    expect(slotOfRecord({ day: DAY, book: 'Funded' })).toBe(DAY)
  })
})

describe('storage keeps the calendar, and changes nothing he had', () => {
  it('keeps Funded on a trade, a run and a day page', () => {
    expect(trade({ book: 'funded' }).book).toBe('funded')
    expect(run({ book: 'funded' }).book).toBe('funded')
    expect(dayPage({ book: 'funded' }).book).toBe('funded')
    // Through storage twice: still there.
    expect(sanitizeEntryData(dayPage({ book: 'funded' }), NOW).book).toBe('funded')
    expect(sanitizeEntryData(trade({ book: 'funded' }), NOW).book).toBe('funded')
  })

  it('drops anything else, which reads as Eval', () => {
    for (const value of JUNK) {
      expect('book' in trade({ book: value }), JSON.stringify(value)).toBe(false)
      expect('book' in run({ book: value }), JSON.stringify(value)).toBe(false)
      expect('book' in dayPage({ book: value }), JSON.stringify(value)).toBe(false)
    }
  })

  it('a trade and a day page of before come out exactly as they went in, with no key at all', () => {
    const before = trade()
    expect('book' in before).toBe(false)
    expect(JSON.stringify(sanitizeEntryData(before, NOW))).toBe(JSON.stringify(before))
    const page = dayPage()
    expect('book' in page).toBe(false)
    expect(JSON.stringify(sanitizeEntryData(page, NOW))).toBe(JSON.stringify(page))
  })

  it('the config keeps the switch on Funded, drops any other value, and a new journal has no key', () => {
    const base = defaultJournalConfig()
    expect('book' in base.ui).toBe(false)
    expect(sanitizeJournalConfig({ ...base, ui: { ...base.ui, book: 'funded' } }).ui.book).toBe('funded')
    for (const value of JUNK) expect('book' in sanitizeJournalConfig({ ...base, ui: { ...base.ui, book: value } }).ui, JSON.stringify(value)).toBe(false)
    const stored = sanitizeJournalConfig(base)
    expect('book' in stored.ui).toBe(false)
    expect(JSON.stringify(stored)).toBe(JSON.stringify(sanitizeJournalConfig(JSON.parse(JSON.stringify(base)))))
    // The rest of what the tab remembers is untouched by the key.
    const funded = sanitizeJournalConfig({ ...base, ui: { ...base.ui, view: 'stats', book: 'funded' } })
    expect(funded.ui).toEqual({ ...base.ui, view: 'stats', book: 'funded' })
  })
})
