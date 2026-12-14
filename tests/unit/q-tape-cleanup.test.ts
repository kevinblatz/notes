import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defaultJournalConfig } from '@shared/trades/defaults'
import { newEntryData } from '@shared/trades/reader/apply'
import type { Entry } from '@shared/trades/types'
import type { ReplaySegment } from '@shared/qReplay'
import { type RecorderPrefs, validPrefs } from '../../src/renderer/src/q/tape/preferences'
import { type Mark, type Clip, minute, sessions } from '../../src/renderer/src/q/tape/timeline'

const { journal, notes } = vi.hoisted(() => ({ journal: vi.fn(), notes: vi.fn() }))
vi.mock('../../src/renderer/src/trades/store', () => ({ getTrades: journal }))
vi.mock('../../src/renderer/src/trades/actions', () => ({ ensureJournalLoaded: async () => {} }))
vi.mock('../../src/renderer/src/q/research/moments', () => ({ loadMoments: async () => {}, readMoments: notes }))
interface State {
  phase: string
  updating: boolean
  prefs: RecorderPrefs
  problem: string
}
const { useTape } = await vi.importActual<{
  useTape: { getState: () => State; setState: (s: Partial<State>) => void }
}>('../../src/renderer/src/q/tape/controller')
const { approveCleanup, cancelCleanup, runDue } = await vi.importActual<{
  approveCleanup: (clip: Clip, ids: string[], keep: string[]) => Promise<void>
  cancelCleanup: (id: string) => void
  runDue: () => Promise<void>
}>('../../src/renderer/src/q/tape/cleanup')
const now = Date.parse('2026-11-16T14:30:00Z')
const day = 86400000
const segments: ReplaySegment[] = Array.from({ length: 40 }, (_, i) => ({
  start: now + minute * i,
  end: now + minute * (i + 1),
  mime: 'video/webm',
  bytes: 400,
  recovered: false,
  id: String(i)
}))
const session = sessions(segments, [])[0]!
const keep = segments.slice(5, 17).map((s) => s.id)
const approve = () => approveCleanup(session, ['0', '18', '39'], keep)
const api = { list: vi.fn(), verify: vi.fn(), purge: vi.fn() }
const config = defaultJournalConfig('America/Chicago', now)
function trade(): Entry {
  const data = newEntryData(now, config)
  data.draft = false
  data.imported = {
    source: 'tradesyncer',
    contract: 'ESZ6',
    at: now,
    trades: [],
    tIn: now + minute * 10,
    tOut: now + minute * 12
  }
  return { id: 'trade', data, revision: 1, createdAt: now, updatedAt: now, deletedAt: null }
}
let marks: Mark[] = []
let entries = { trade: trade() }
function setDelay(keepDays: RecorderPrefs['keepDays']) {
  useTape.setState({ prefs: validPrefs({ keepDays }) })
}
beforeEach(() => {
  vi.resetAllMocks()
  vi.useFakeTimers({ now: now + day })
  entries = { trade: trade() }
  marks = []
  const store = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    setItem: (k: string, v: string) => store.set(k, v),
    getItem: (k: string) => store.get(k),
    removeItem: (k: string) => store.delete(k)
  })
  vi.stubGlobal('window', { qReplay: api })
  useTape.setState({ phase: 'idle', updating: false, prefs: validPrefs({}), problem: '' })
  journal.mockImplementation(() => ({ entries, config, loaded: true, saving: {}, failed: {} }))
  notes.mockImplementation(() => marks)
  api.list.mockResolvedValue({ segments })
  api.verify.mockResolvedValue(true)
  api.purge.mockResolvedValue(3)
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})
describe('retention jobs operate only on reviewed files', () => {
  it('verifies retained footage before purging only the approved spare IDs', async () => {
    await approve()
    expect(api.verify).toHaveBeenCalledExactlyOnceWith(keep)
    expect(api.purge).toHaveBeenCalledExactlyOnceWith(['0', '18', '39'])
    expect(api.verify.mock.invocationCallOrder[0]).toBeLessThan(api.purge.mock.invocationCallOrder[0]!)
  })
  it('protects a new bookmark added after the approval and never trims during recording', async () => {
    setDelay(2)
    await approve()
    await runDue()
    expect(api.verify).not.toHaveBeenCalled()
    marks = [{ id: 'n', at: now + 38 * minute, kind: 'idea', text: 'wait' }]
    vi.advanceTimersByTime(3 * day)
    useTape.setState({ phase: 'recording' })
    await runDue()
    expect(api.verify).not.toHaveBeenCalled()
    useTape.setState({ phase: 'idle' })
    await runDue()
    expect(api.purge).toHaveBeenCalledExactlyOnceWith(['0', '18'])
    await runDue()
    expect(api.purge).toHaveBeenCalledOnce()
  })
  it('pauses when the delay is switched off and respects cancellation', async () => {
    setDelay(7)
    await approve()
    setDelay(0)
    vi.advanceTimersByTime(8 * day)
    await runDue()
    cancelCleanup(session.id)
    setDelay(7)
    await runDue()
    expect(api.purge).not.toHaveBeenCalled()
  })
  it('aborts when a new import leaves a trade open', async () => {
    setDelay(2)
    await approve()
    entries.trade.data.imported!.tOut = null
    vi.advanceTimersByTime(3 * day)
    await runDue()
    expect(api.verify).not.toHaveBeenCalled()
    expect(api.purge).not.toHaveBeenCalled()
    expect(useTape.getState().problem).toMatch(/Automatic trim skipped/)
  })
  it.each(['digest failure', 'journal edit', 'new note', 'missing clip'])('preserves every file on %s', async (reason) => {
    if (reason === 'digest failure') api.verify.mockResolvedValue(false)
    if (reason === 'journal edit')
      api.verify.mockImplementation(async () => {
        entries = { ...entries }
        return true
      })
    if (reason === 'new note')
      api.verify.mockImplementation(async () => {
        marks.push({ at: now, id: 'n', kind: 'note', text: 'new' })
        return true
      })
    if (reason === 'missing clip') api.list.mockResolvedValue({ segments: segments.filter((s) => s.id !== '9') })
    await expect(approve()).rejects.toThrow()
    expect(api.purge).not.toHaveBeenCalled()
    expect(useTape.getState().updating).toBe(false)
  })
})
