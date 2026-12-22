/**
 * Import, Undo, Trash and Restore as he clicks them, in every order: the window's actions
 * (trades/actions.ts) on a real journal file. A trade is there once, its money counts once, and
 * his words are never lost. Made-up files only.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { orderKeys } from '@shared/trades/import'
import type { Entry, EntryData, JournalConfig } from '@shared/trades/types'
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
  undoBatchStep: Doors['undoBatchStep']
  undoJournal: () => Promise<void>
  trashEntry: (id: string) => Promise<boolean>
  restoreEntry: (id: string) => Promise<boolean>
  trashedTrades: () => Promise<Entry[]>
  updateEntry: (id: string, recipe: Recipe, options?: { undoLabel?: string; hold?: boolean }) => Promise<boolean>
}
const actions = await vi.importActual<Actions>('../../../src/renderer/src/trades/actions')
const { clearTrades, getTrades } = await import('../../../src/renderer/src/trades/store')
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
  const journal = { config, entries: [...inWindow(), ...(await actions.trashedTrades())] }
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
