/**
 * Import, Undo, Trash and Restore as he clicks them, in every order: the window's actions
 * (trades/actions.ts) on a real journal file. A trade is there once, its money counts once, and
 * his words are never lost. Made-up files only.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { daySlot, entriesIn } from '@shared/trades/book'
import { orderKeys, platformName } from '@shared/trades/import'
import type { Book, Entry, EntryData, JournalConfig } from '@shared/trades/types'
import { Library } from '../../../src/main/store/library'
import type { Doors, Review } from '../../../src/renderer/src/trades/import/flow'
import { cleanupTempDirs, tempDir } from '../helpers'
import { A1, A2, market, text } from './made-files'

const held = vi.hoisted(() => ({ lib: null as unknown }))
const lib = (): Library => held.lib as Library
vi.mock('../../../src/renderer/src/lib/api', () => ({
  api: new Proxy({} as Record<string, (...args: never[]) => unknown>, {
    // Every door answers a moment later, as the real one does.
    get: (_, name: string) => async (...args: never[]) => {
      await Promise.resolve()
      const open = held.lib as Record<string, (...given: never[]) => unknown>
      if (name === 'loadJournal') return open.openJournal!(...args)
      return structuredClone(open[name]!(...args))
    }
  })
}))
vi.mock('../../../src/renderer/src/lib/images', () => ({ importImageFile: vi.fn() }))
vi.mock('../../../src/renderer/src/lib/spelling', () => ({ loadSpelling: async () => null }))
vi.mock('../../../src/renderer/src/state/actions', () => ({ announce: vi.fn(), registerFlusher: vi.fn(() => () => undefined), reportUnsavedFrom: vi.fn(), toast: vi.fn(), switchTab: async () => true }))
vi.mock('../../../src/renderer/src/state/hotkeys', () => ({ endInlineTyping: vi.fn() }))

type Recipe = (data: EntryData) => EntryData
/** Through vi.importActual, as in book-store.test.ts: the type check does not follow it into the window's code. */
interface Actions {
  ensureJournalLoaded: () => Promise<boolean>
  resetJournal: () => Promise<void>
  saveConfig: Doors['saveConfig']
  applyBatch: Doors['applyBatch']
  flipBook: (to?: Book) => void
  undoBatchStep: Doors['undoBatchStep']
  undoJournal: () => Promise<void>
  trashEntry: (id: string) => Promise<boolean>
  restoreEntry: (id: string) => Promise<boolean>
  trashedTrades: () => Promise<Entry[]>
  updateEntry: (id: string, recipe: Recipe, options?: { undoLabel?: string; hold?: boolean }) => Promise<boolean>
}
const actions = await vi.importActual<Actions>('../../../src/renderer/src/trades/actions')
const { placeWriteUp } = await vi.importActual<{ placeWriteUp: (day: string, text: string) => Promise<{ kind: string }> }>('../../../src/renderer/src/trades/day/writeUp')
const { flushDrafts } = await vi.importActual<{ flushDrafts: () => Promise<boolean> }>('../../../src/renderer/src/state/drafts')
const { clearTrades, getTrades } = await import('../../../src/renderer/src/trades/store')
const { allRecords } = await import('../../../src/renderer/src/trades/select')
const { applyImport, idBook, readFiles, reviewOf, startingChoices, stepsOf, withLine } = await import('../../../src/renderer/src/trades/import/flow')
const { toast } = await vi.importMock<{ toast: ReturnType<typeof vi.fn> }>('../../../src/renderer/src/state/actions')

let tick = 0
beforeEach(async () => {
  vi.stubGlobal('window', { setTimeout, clearTimeout, localStorage: { getItem: () => null, setItem: () => undefined, removeItem: () => undefined }, matchMedia: () => ({ matches: true }) })
  tick = Date.UTC(2026, 10, 18, 22, 0)
  held.lib = new Library(tempDir(), { now: () => (tick += 1000) })
  clearTrades()
  await actions.resetJournal()
  await actions.ensureJournalLoaded()
  vi.clearAllMocks()
})
afterEach(async () => {
  clearTrades()
  await actions.resetJournal()
  // Words an Undo put back in the day's box are on their way to the file: they arrive before the window goes.
  expect(await flushDrafts()).toBe(true)
  lib().close()
  vi.unstubAllGlobals()
  cleanupTempDirs()
})

const round = (inAt: string, outAt: string, account: string = A1): string[] => [market('long', 1, inAt, 6900, { account }), market('short', 1, outAt, 6910, { account })]
const first = round('14:35:00', '14:40:00')
const second = round('14:50:00', '14:55:00')
/** The copy of the first trade. */
const copied = round('14:35:01', '14:40:01', A2)

let made = 0
const newId = (): string => `made-${String(++made).padStart(8, '0')}`
const inWindow = (): Entry[] => Object.values(getTrades().entries).sort((a, b) => (a.data.imported?.tIn ?? 0) - (b.data.imported?.tIn ?? 0) || (a.id < b.id ? -1 : 1))
/** What the window shows; the file on disk must hold the same, each trade once. */
function shown(): Array<[string, number]> {
  const stored = lib().loadJournal().entries
  expect(stored.map((entry) => [entry.id, entry.data]).sort()).toEqual(inWindow().map((entry) => [entry.id, entry.data]).sort())
  const keys = stored.flatMap((entry) => orderKeys(entry.data))
  expect(new Set(keys).size).toBe(keys.length)
  return inWindow().map((entry) => [entry.data.rawText, entry.data.legs.reduce((sum, leg) => sum + (leg.netCents ?? 0), 0)])
}

async function sheet(rows: string[], tick: (review: Review) => Partial<ReturnType<typeof startingChoices>> = () => ({})): Promise<Review> {
  const config = getTrades().config as JournalConfig
  const read = readFiles([{ name: 'orders.csv', text: text(rows) }], config.profile.timeZone)
  const journal = { config, entries: [...allRecords(), ...(await actions.trashedTrades())] }
  const ids = idBook(newId)
  const options = { now: tick0(), newId, ids, today: '2026-11-18' }
  const review = reviewOf(read.files, journal, startingChoices(), options)
  return reviewOf(read.files, journal, { ...startingChoices(), ...tick(review) }, options)
}
const tick0 = (): number => (tick += 1000)
/** Import with everything as the sheet has it, or as `choose` leaves it. Returns the step's name. */
async function importNow(rows: string[], choose?: Parameters<typeof sheet>[1]): Promise<string> {
  const steps = stepsOf(await sheet(rows, choose), [], '2026-11-18')
  const outcome = await applyImport(steps, { saveConfig: actions.saveConfig, applyBatch: actions.applyBatch, undoBatchStep: actions.undoBatchStep, toast: () => {}, openDay: () => {} })
  expect(['done', 'nothing']).toContain(outcome)
  return steps.label
}
const write = (entry: Entry, words: string): Promise<boolean> => actions.updateEntry(entry.id, (data) => ({ ...data, rawText: words }))
const toasts = (): string[] => toast.mock.calls.map((call) => String(call[0]))
const toastUndo = async (): Promise<void> => {
  const options = toast.mock.calls.at(-1)![1] as { action: { run: () => void } }
  const steps = getTrades().undo.length
  options.action.run()
  await vi.waitFor(() => expect(getTrades().undo.length).toBeLessThan(steps))
  await new Promise((resolve) => setTimeout(resolve, 50))
}

describe('Undo of an import, and the same file again', () => {
  it('comes in as new, as if the first time had not been', async () => {
    const label = await importNow([...first, ...second])
    expect(shown()).toEqual([['', 5000], ['', 5000]])
    expect(await actions.undoBatchStep(label)).toBe(true)
    expect(shown()).toEqual([])
    const again = await sheet([...first, ...second])
    expect(again.days[0]!.lines.map((line) => [line.note, line.included])).toEqual([['New', true], ['New', true]])
    await importNow([...first, ...second])
    expect(shown()).toEqual([['', 5000], ['', 5000]])
    // What the Undo left in Trash cannot come back beside them.
    for (const { id } of lib().listTrash()) expect(await actions.restoreEntry(id)).toBe(false)
    expect(shown()).toEqual([['', 5000], ['', 5000]])
  })

  it('a trade he had written on comes back with his words, ticked: he undid the import, he did not throw it away', async () => {
    const label = await importNow(first)
    await write(inWindow()[0]!, 'took the sweep')
    await actions.undoBatchStep(label)
    expect(shown()).toEqual([])
    const again = await sheet(first)
    expect(again.days[0]!.lines.map((line) => [line.note, line.included])).toEqual([['Back from Trash', true]])
    await importNow(first)
    expect(shown()).toEqual([['took the sweep', 5000]])
    expect(lib().listTrash()).toHaveLength(0)
  })
})

describe('a trade he threw away, and the same file again', () => {
  beforeEach(async () => {
    await importNow([...first, ...second])
    await write(inWindow()[0]!, 'revenge')
    await actions.trashEntry(inWindow()[0]!.id)
    expect(shown()).toEqual([['', 5000]])
  })

  it('is shown as in Trash, unticked, and nothing changes unless he ticks it', async () => {
    const again = await sheet([...first, ...second])
    expect(again.days[0]!.lines.map((line) => [line.note, line.included])).toEqual([['In Trash', false], ['Already here', false]])
    expect(again.count).toBe(0)
    await importNow([...first, ...second])
    expect(shown()).toEqual([['', 5000]])
  })

  it('ticked, it is back with his words; Undo puts it in Trash again', async () => {
    const label = await importNow([...first, ...second], (review) => withLine(startingChoices(), review.days[0]!.lines[0]!, true))
    expect(shown()).toEqual([['revenge', 5000], ['', 5000]])
    expect(lib().listTrash()).toHaveLength(0)
    expect(await actions.undoBatchStep(label)).toBe(true)
    expect(shown()).toEqual([['', 5000]])
    expect(lib().trashedTrades().map((entry) => [entry.data.rawText, entry.data.imported?.undone])).toEqual([['revenge', undefined]])
  })
})

describe('his count of the day ("2 trades so far 1w 1l"), and the file with its trades', () => {
  const DAY = '2026-11-18'
  const COUNT = '2 trades so far 1w 1l'
  /** What the day holds, in order: a trade from the file by its words, his count; and whether the count's words are on the day itself. */
  const day = (): [string[], boolean] => [inWindow().map((entry) => (entry.data.kind === 'run' ? 'count' : `trade ${entry.data.rawText}`.trim())).sort(), getTrades().days[DAY]!.data.rawText.includes(COUNT)]
  beforeEach(async () => {
    expect(await placeWriteUp(DAY, COUNT)).toMatchObject({ kind: 'placed' })
    expect(day()).toEqual([['count'], false])
  })

  it('goes with the file that has them one by one, its words stay on the day, and one Undo brings it back', async () => {
    const label = await importNow([...first, ...second])
    expect(day()).toEqual([['trade', 'trade'], true])
    expect(await actions.undoBatchStep(label)).toBe(true)
    expect(day()).toEqual([['count'], false])
    await importNow([...first, ...second])
    expect(day()).toEqual([['trade', 'trade'], true])
  })

  it('goes with a later file too, that has the trades here already and the rest', async () => {
    await importNow(first)
    expect(day()).toEqual([['count', 'trade'], false])
    await importNow([...first, ...second])
    expect(day()).toEqual([['trade', 'trade'], true])
  })

  it('stays when he leaves one of them out', async () => {
    await importNow([...first, ...second], (review) => withLine(startingChoices(), review.days[0]!.lines[1]!, false))
    expect(day()).toEqual([['count', 'trade'], false])
  })

  it('goes with the trades an Undo put in Trash with his words on them, when they come back', async () => {
    const label = await importNow([...first, ...second])
    await write(inWindow()[0]!, 'took the sweep')
    await write(inWindow()[1]!, 'revenge')
    await actions.undoBatchStep(label)
    expect(day()).toEqual([['count'], false])
    await importNow([...first, ...second])
    expect(day()).toEqual([['trade revenge', 'trade took the sweep'], true])
  })

  it('a trade he threw away is one of them only when he brings it back', async () => {
    await importNow(first)
    await write(inWindow().find((entry) => entry.data.kind === 'trade')!, 'revenge')
    await actions.trashEntry(inWindow().find((entry) => entry.data.kind === 'trade')!.id)
    await importNow([...first, ...second])
    expect(day()).toEqual([['count', 'trade'], false])
    await importNow([...first, ...second], (review) => withLine(startingChoices(), review.days[0]!.lines[0]!, true))
    expect(day()).toEqual([['trade', 'trade revenge'], true])
  })
})

describe('his count of the day, with trades in both calendars', () => {
  const DAY = '2026-11-18'
  const COUNT = '2 trades so far 1w 1l'
  const own = round('14:35:00', '14:40:00', A2)
  const later = round('14:50:00', '14:55:00', A2)
  /** The second account is a funded one: its trades go to Funded, though Eval shows. */
  const funded = (review: Review): Partial<ReturnType<typeof startingChoices>> => ({ kinds: Object.fromEntries(review.newAccounts.filter((account) => account.platform === A2).map((account) => [platformName(A2), 'funded' as const])) })
  const showing = (book: Book): void => actions.flipBook(book)
  /** What each calendar shows of the day: his count, how many trades, and whether the count's words are on its page. */
  const seen = (book: Book): { count: boolean; trades: number; words: boolean } => {
    const here = entriesIn(inWindow(), book)
    return { count: here.some((entry) => entry.data.kind === 'run'), trades: here.filter((entry) => entry.data.kind === 'trade').length, words: (getTrades().days[daySlot(book, DAY)]?.data.rawText ?? '').includes(COUNT) }
  }
  const tell = async (book: Book): Promise<void> => {
    showing(book)
    expect(await placeWriteUp(DAY, COUNT)).toMatchObject({ kind: 'placed' })
    expect(seen(book)).toMatchObject({ count: true, words: false })
    showing('eval')
  }

  it('the count in Eval stays when the trades go to Funded', async () => {
    await tell('eval')
    await importNow([...own, ...later], funded)
    expect(seen('eval')).toEqual({ count: true, trades: 0, words: false })
    expect(seen('funded')).toEqual({ count: false, trades: 2, words: false })
  })

  it('the count in Funded goes with them, its words onto the page of Funded, and one Undo brings it back', async () => {
    await tell('funded')
    const label = await importNow([...own, ...later], funded)
    expect(seen('funded')).toEqual({ count: false, trades: 2, words: true })
    expect(seen('eval')).toEqual({ count: false, trades: 0, words: false })
    expect(await actions.undoBatchStep(label)).toBe(true)
    expect(seen('funded')).toEqual({ count: true, trades: 0, words: false })
  })

  it('a copied trade is one of each: the count of a calendar goes once that calendar has them all', async () => {
    await tell('eval')
    await tell('funded')
    // Both trades on the first account, only the first of them copied onto the funded one.
    await importNow([...first, ...second, ...copied], funded)
    expect(seen('eval')).toEqual({ count: false, trades: 2, words: true })
    expect(seen('funded')).toEqual({ count: true, trades: 1, words: false })
    // The rest of the funded account's file: now Funded has both.
    await importNow([...copied, ...later], funded)
    expect(seen('funded')).toEqual({ count: false, trades: 2, words: true })
    expect(seen('eval')).toEqual({ count: false, trades: 2, words: true })
  })
})

describe('Restore when the trade came in again since', () => {
  /** An older version brought it as new, though it was in Trash: that is how it came to be twice. */
  async function asOlder(words: string): Promise<string> {
    await importNow(first)
    const { id } = inWindow()[0]!
    if (words !== '') await write(inWindow()[0]!, words)
    await actions.trashEntry(id)
    const fresh = stepsOf(await sheet([...first, ...copied], (review) => withLine(startingChoices(), review.days[0]!.lines[0]!, true)), [], '2026-11-18')
    const data = structuredClone(fresh.back[0]!.data)
    await actions.saveConfig(fresh.config)
    await actions.applyBatch({ create: [{ ...data, rawText: '' }] }, 'Import')
    expect(shown()).toEqual([['', 10000]])
    return id
  }

  it('his words are on it again, its money once; Undo gives both back as they were', async () => {
    const id = await asOlder('took the sweep')
    expect(await actions.restoreEntry(id)).toBe(true)
    expect(shown()).toEqual([['took the sweep', 10000]])
    expect(toasts().at(-1)).toBe('This trade was in your journal already, without notes. Yours are on it again.')
    await toastUndo()
    expect(shown()).toEqual([['', 10000]])
    expect(lib().trashedTrades().map((entry) => [entry.id, entry.data.rawText, orderKeys(entry.data).length])).toEqual([[id, 'took the sweep', 1]])
  })

  it('stays in Trash when both have words, and says so', async () => {
    const id = await asOlder('old words')
    await write(inWindow()[0]!, 'new words')
    expect(await actions.restoreEntry(id)).toBe(false)
    expect(toasts().at(-1)).toBe('This trade is in your journal already, so the old copy stays in Trash.')
    expect(shown()).toEqual([['new words', 10000]])
    expect(lib().listTrash()).toHaveLength(1)
  })

  it('words on the one here that could not be stored yet are stored first, and count as his', async () => {
    const id = await asOlder('old words')
    const save = vi.spyOn(lib(), 'saveEntry').mockImplementationOnce(() => {
      throw new Error('the disk is full')
    })
    expect(await actions.updateEntry(inWindow()[0]!.id, (data) => ({ ...data, rawText: 'new words' }), { hold: true })).toBe(false)
    expect(await actions.restoreEntry(id)).toBe(false)
    save.mockRestore()
    expect(shown()).toEqual([['new words', 10000]])
  })
})
