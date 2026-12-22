/**
 * Eval | Funded (DAY.md 5.1): the journal's two calendars, as data. A Funded entry, and a Funded
 * day page, carry `book: 'funded'`; nothing else carries the key, so everything he has from before
 * is Eval exactly as it was stored. The switch's side is `ui.book` in the config, the same way.
 *
 * A trade from a file is one trade with a part for each account, and each part is in one calendar:
 * the trade stands in every calendar one of its parts is in, and each calendar has only its own.
 */
import { describe, expect, it } from 'vitest'
import {
  BOOK_NAME,
  BOOKS,
  bookOf,
  bookOfKind,
  calendarNames,
  calendarsOf,
  changedIn,
  daySlot,
  entriesIn,
  entryIn,
  inBoth,
  inCalendarsOf,
  legBook,
  movedTo,
  otherBook,
  seenIn,
  shownIn,
  slotOfRecord,
  soleBookOf,
  standsIn,
  withBook,
  withPartBooks
} from '@shared/trades/book'
import { defaultJournalConfig } from '@shared/trades/defaults'
import { sanitizeEntryData, sanitizeJournalConfig } from '@shared/trades/sanitize'
import type { Book, EntryData, JournalUi, Leg } from '@shared/trades/types'
import { filed, entry as entryOf } from './fixtures'
import { leg } from './harness'
import { random } from './generated-days'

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

// ---------------------------------------------------------------- one trade, two calendars

/** A leg of the Funded calendar on a trade that is Eval's. */
const funded = (id: string, accountId: string | null, patch: Partial<Leg> = {}): Leg => ({ ...leg(id, accountId, patch), book: 'funded' })
/** Three evaluations and a funded account on one trade of three contracts; the funded one traded one. */
const both = (patch: Partial<EntryData> = {}): EntryData => ({
  ...trade(),
  contracts: 3,
  legs: [leg('l1', 'eval-1', { netCents: 30000 }), leg('l2', 'eval-2', { netCents: 29500 }), leg('l3', 'eval-3', { netCents: 30000 }), funded('l4', 'pa-1', { netCents: 10000, contracts: 1 })],
  ...patch
})
const ids = (data: EntryData): string[] => data.legs.map((one) => one.id)

describe('one trade, seen from both calendars', () => {
  it('an account’s kind says its calendar; his own money, sim and one not known do not', () => {
    expect((['evaluation', 'funded', 'personal', 'sim', undefined] as const).map((kind) => [bookOfKind(kind, 'eval'), bookOfKind(kind, 'funded')])).toEqual([
      ['eval', 'eval'],
      ['funded', 'funded'],
      ['eval', 'funded'],
      ['eval', 'funded'],
      ['eval', 'funded']
    ])
  })

  it('stands where its accounts are: both, or the only one', () => {
    const data = both()
    expect(data.legs.map((one) => legBook(one, data))).toEqual(['eval', 'eval', 'eval', 'funded'])
    expect([calendarsOf(data), inBoth(data), standsIn(data, 'eval'), standsIn(data, 'funded')]).toEqual([['eval', 'funded'], true, true, true])
    expect([shownIn(data, 'eval'), shownIn(data, 'funded')]).toEqual(['eval', 'funded'])
    // Without a mark on a part: the entry's own key, as every row stored before says it.
    const old = both({ legs: [leg('l1', 'eval-1'), leg('l2', 'pa-1')] })
    expect(calendarsOf(old)).toEqual(['eval'])
    expect(calendarsOf({ ...old, book: 'funded' })).toEqual(['funded'])
    expect([shownIn(old, 'funded'), shownIn({ ...old, book: 'funded' }, 'eval')]).toEqual(['eval', 'funded'])
    // An account that did not take it puts it in no calendar; with none that did, its own key says.
    expect(calendarsOf(both({ legs: [leg('l1', 'eval-1', { status: 'copier-missed' }), funded('l4', 'pa-1')] }))).toEqual(['funded'])
    expect(calendarsOf(both({ legs: [leg('l1', 'eval-1'), funded('l4', 'pa-1', { status: 'skipped' })] }))).toEqual(['eval'])
    expect(calendarsOf(both({ legs: [leg('l1', 'eval-1', { status: 'skipped' }), funded('l4', 'pa-1', { status: 'skipped' })] }))).toEqual(['eval'])
    expect([calendarNames(['funded', 'eval']), calendarNames(['funded']), calendarNames(['eval'])]).toEqual(['Eval and Funded', 'Funded', 'Eval'])
  })

  it('each calendar sees its own accounts and its own size, with the same words, prices and pictures', () => {
    const data = both({ rawText: 'long off the sweep' })
    const [inEval, inFunded] = [seenIn(data, 'eval'), seenIn(data, 'funded')]
    expect([ids(inEval), inEval.contracts, inEval.book]).toEqual([['l1', 'l2', 'l3'], 3, undefined])
    expect([ids(inFunded), inFunded.contracts, inFunded.book]).toEqual([['l4'], 1, 'funded'])
    // The marks are for storage: a view is a plain trade of its calendar.
    for (const view of [inEval, inFunded]) expect(view.legs.every((one) => !('book' in one))).toBe(true)
    const { legs: _l, contracts: _c, book: _b, ...rest } = inFunded
    const { legs: _l2, contracts: _c2, ...own } = data
    expect(rest).toEqual(own)
    // The very same answer every time, and the very same object when there is nothing to leave out.
    expect(seenIn(data, 'funded')).toBe(inFunded)
    const plain = trade()
    expect([seenIn(plain, 'eval') === plain, seenIn(plain, 'funded') === plain]).toEqual([true, true])
    // In one calendar only, all of it is seen, whichever is asked: an account that missed it included.
    const missed = both({ legs: [leg('l1', 'eval-1', { status: 'copier-missed' }), funded('l4', 'pa-1')] })
    for (const book of BOOKS) expect([ids(seenIn(missed, book)), seenIn(missed, book).book]).toEqual([['l1', 'l4'], 'funded'])
    // For the entry, the same.
    const made = filed(entryOf('one', data))
    expect(entryIn(made, 'funded')).toBe(entryIn(made, 'funded'))
    expect(entriesIn([made, entryOf('two', trade())], 'funded').map((item) => [item.id, ids(item.data)])).toEqual([['one', ['l4']]])
  })

  it('a change made in one calendar is the whole trade’s words and that calendar’s accounts: the other’s are as they were', () => {
    const data = both()
    const before = JSON.stringify(data.legs[3])
    const view = seenIn(data, 'eval')
    const next = changedIn(data, 'eval', { ...view, rawText: 'held it', setup: 'judas', legs: view.legs.map((one) => (one.id === 'l2' ? { ...one, netCents: 28000 } : one)) })
    expect([next.rawText, next.setup, next.legs.map((one) => one.netCents), next.contracts]).toEqual(['held it', 'judas', [30000, 28000, 30000, 10000], 3])
    expect(JSON.stringify(next.legs[3])).toBe(before)
    expect(calendarsOf(next)).toEqual(['eval', 'funded'])
    // Seen from Funded, its one account.
    const pa = seenIn(data, 'funded')
    const paid = changedIn(data, 'funded', { ...pa, legs: [{ ...pa.legs[0]!, netCents: 9000 }] })
    expect(paid.legs.map((one) => [one.id, one.netCents, one.book])).toEqual([['l1', 30000, undefined], ['l2', 29500, undefined], ['l3', 30000, undefined], ['l4', 9000, 'funded']])
    expect(paid.book).toBeUndefined()
    // Nothing changed: the very same trade.
    expect(changedIn(data, 'eval', view)).toBe(data)
    expect(changedIn(data, 'funded', pa)).toBe(data)
  })

  it('a size he sets is that calendar’s: the accounts of the other keep theirs', () => {
    const four = both({ legs: [leg('l1', 'eval-1'), funded('l4', 'pa-1')] })
    const view = seenIn(four, 'eval')
    const next = changedIn(four, 'eval', { ...view, contracts: 5 })
    expect([seenIn(next, 'eval').contracts, seenIn(next, 'funded').contracts]).toEqual([5, 3])
    // And the funded one's own: the trade keeps its size, or says the new one with the evaluations' put down for them.
    const own = changedIn(both(), 'funded', { ...seenIn(both(), 'funded'), contracts: 2, legs: [{ ...seenIn(both(), 'funded').legs[0]!, contracts: null }] })
    expect([seenIn(own, 'eval').contracts, seenIn(own, 'funded').contracts, seenIn(own, 'eval').legs.map((one) => one.contracts ?? seenIn(own, 'eval').contracts)]).toEqual([3, 2, [3, 3, 3]])
  })

  it('an account put on, or taken off, in one calendar', () => {
    const data = both()
    const view = seenIn(data, 'funded')
    const more = changedIn(data, 'funded', { ...view, legs: [...view.legs, leg('l5', 'pa-2')] })
    expect(more.legs.map((one) => [one.id, legBook(one, more)])).toEqual([['l1', 'eval'], ['l2', 'eval'], ['l3', 'eval'], ['l4', 'funded'], ['l5', 'funded']])
    // One the trade has in the other calendar already is not put on a second time.
    expect(ids(changedIn(data, 'funded', { ...view, legs: [...view.legs, leg('l5', 'eval-1')] }))).toEqual(['l1', 'l2', 'l3', 'l4'])
    // Its last account taken off: the trade stands in the other calendar alone, and nothing of that is lost.
    const without = changedIn(data, 'funded', { ...view, legs: [] })
    expect([calendarsOf(without), ids(without), without.rawText]).toEqual([['eval'], ['l1', 'l2', 'l3'], data.rawText])
    // All the evaluations off: it is Funded's, stored as a Funded trade always was.
    const alone = changedIn(data, 'eval', { ...seenIn(data, 'eval'), legs: [] })
    expect([alone.book, ids(alone), alone.legs.map((one) => 'book' in one)]).toEqual(['funded', ['l4'], [false]])
  })

  it('is stored one way only, moves whole, and goes back to where an earlier version of it was', () => {
    const data = both()
    expect(withPartBooks(data, (one) => legBook(one, data))).toBe(data)
    const all = withPartBooks(data, () => 'funded')
    expect([all.book, all.legs.some((one) => 'book' in one)]).toEqual(['funded', false])
    expect(movedTo(data, 'eval').legs.some((one) => 'book' in one)).toBe(false)
    expect(calendarsOf(movedTo(data, 'eval'))).toEqual(['eval'])
    expect(inCalendarsOf(all, data)).toEqual(data)
    expect(inCalendarsOf(movedTo(data, 'eval'), data)).toEqual(data)
    // A part that version has not: where that version's own key says.
    const more = { ...data, legs: [...data.legs, leg('l9', 'eval-9')] }
    expect(legBook(inCalendarsOf(movedTo(more, 'funded'), data).legs[4]!, data)).toBe('eval')
    // One without parts: its own key.
    expect([movedTo(trade(), 'funded').book, inCalendarsOf(trade(), { legs: [], book: 'funded' }).book, withPartBooks(trade(), () => 'funded').book]).toEqual(['funded', 'funded', undefined])
  })

  it('storage keeps a Funded part’s mark, drops any other value, and gives none to a part that had none', () => {
    const data = sanitizeEntryData(both(), NOW)
    expect(data.legs.map((one) => one.book)).toEqual([undefined, undefined, undefined, 'funded'])
    expect(JSON.stringify(sanitizeEntryData(JSON.parse(JSON.stringify(data)), NOW))).toBe(JSON.stringify(data))
    for (const value of JUNK) expect('book' in sanitizeEntryData({ ...both(), legs: [{ ...leg('l1', 'eval-1'), book: value }] }, NOW).legs[0]!, JSON.stringify(value)).toBe(false)
    expect(sanitizeEntryData(trade(), NOW).legs).toEqual([])
  })

  it('a day traded in one calendar only is that calendar’s; a trade in both is a day of both', () => {
    const inEval = filed(entryOf('e', trade()))
    const inFunded = filed(entryOf('f', trade({ book: 'funded' })))
    const two = filed(entryOf('b', both()))
    expect([soleBookOf([inEval], DAY), soleBookOf([inFunded], DAY), soleBookOf([two], DAY), soleBookOf([inEval, inFunded], DAY)]).toEqual(['eval', 'funded', undefined, undefined])
  })

  it('whatever is done to a trade in one calendar, the accounts of the other are neither lost nor changed (made up, 2,000 times)', () => {
    const next = random(11)
    const pick = <T,>(list: readonly T[]): T => list[Math.floor(next() * list.length)]!
    for (let round = 0; round < 2000; round++) {
      const count = 1 + Math.floor(next() * 5)
      const parts = Array.from({ length: count }, (_, index) => {
        const named = next() < 0.9
        const made = leg(`l${index}`, named ? `acct-${index}` : null, { unnamed: named ? null : { count: 1, kind: null, firm: null }, status: next() < 0.8 ? 'taken' : pick(['skipped', 'copier-missed'] as const), contracts: next() < 0.6 ? null : 1 + Math.floor(next() * 4), netCents: Math.round(next() * 5000) })
        return { made, book: pick<Book>(BOOKS) }
      })
      const books = new Map(parts.map((part) => [part.made.id, part.book]))
      const whole = withPartBooks({ ...trade({ contracts: 2 }), legs: parts.map((part) => part.made) }, (one) => books.get(one.id)!)
      // Stored and read, it is the same.
      expect(sanitizeEntryData(whole, NOW).legs.map((one) => one.book)).toEqual(whole.legs.map((one) => one.book))
      // Its size, for an account that took it: its own, else the trade's.
      const size = (one: Leg, view: EntryData): number | null => (one.status === 'taken' ? (one.contracts ?? view.contracts) : null)
      const sizes = (data: EntryData, book: Book): Array<[string, number | null, number | null]> => {
        const view = seenIn(data, book)
        return view.legs.map((one) => [one.id, size(one, view), one.netCents])
      }
      if (!inBoth(whole)) {
        for (const book of BOOKS) expect(seenIn(whole, book).legs).toHaveLength(count)
        continue
      }
      expect(sizes(whole, 'eval').length + sizes(whole, 'funded').length).toBe(count)
      const book = pick<Book>(BOOKS)
      const view = seenIn(whole, book)
      const recipe = pick<(data: EntryData) => EntryData>([
        (data) => ({ ...data, rawText: 'more words' }),
        (data) => ({ ...data, contracts: 7 }),
        (data) => ({ ...data, contracts: null }),
        (data) => ({ ...data, legs: data.legs.slice(1) }),
        (data) => ({ ...data, legs: [] }),
        (data) => ({ ...data, legs: [...data.legs, leg('new', 'acct-new', { contracts: 3 })] }),
        (data) => ({ ...data, legs: data.legs.map((one) => ({ ...one, netCents: 1, contracts: 4 })) }),
        (data) => ({ ...data, legs: [...data.legs].reverse() }),
        (data) => ({ ...data, legs: data.legs.map((one) => ({ ...one, status: 'skipped' as const })) })
      ])
      const wanted = recipe(view)
      const after = changedIn(whole, book, wanted)
      const other = otherBook(book)
      expect(sizes(after, other).filter(([id]) => whole.legs.some((one) => one.id === id && legBook(one, whole) === other)), `round ${round}`).toEqual(sizes(whole, other))
      // And his change is there, in the calendar he made it in.
      expect(after.rawText).toBe(wanted.rawText)
      if (inBoth(after)) expect(new Set(sizes(after, book).map((one) => JSON.stringify(one)))).toEqual(new Set(wanted.legs.map((one) => JSON.stringify([one.id, size(one, wanted), one.netCents]))))
    }
  })
})
