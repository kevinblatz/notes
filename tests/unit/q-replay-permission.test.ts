import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { SCREEN_NOT_ALLOWED } from '@shared/platform'
import { REPLAY_CHANNEL, REPLAY_STOP, REPLAY_MINUTE } from '@shared/qReplay'
import { installQReplay } from '../../src/main/qReplay'
import { installQShell } from '../../src/main/qShell'

const harness = vi.hoisted(() => ({
  home: '',
  handle: vi.fn(),
  request: vi.fn(),
  check: vi.fn(),
  display: vi.fn(),
  getSources: vi.fn(),
  identity: vi.fn(),
  power: vi.fn(),
  /** What a Mac says about Screen Recording. */
  screen: vi.fn(() => 'granted')
}))
vi.mock('electron', () => ({
  app: { getPath: () => harness.home },
  ipcMain: { handle: harness.handle },
  dialog: {},
  shell: {},
  powerMonitor: { on: harness.power },
  desktopCapturer: { getSources: harness.getSources },
  systemPreferences: { getMediaAccessStatus: harness.screen },
  session: {
    defaultSession: {
      setPermissionRequestHandler: harness.request,
      setPermissionCheckHandler: harness.check,
      setDisplayMediaRequestHandler: harness.display
    }
  }
}))
vi.mock('../../src/main/qReplayWindow', () => ({ replayIdentity: harness.identity, nativeChartPresent: () => null }))

const chart = {
  id: 'window:7754:0',
  name: 'MNQ1! TradingView',
  thumbnail: { isEmpty: () => false, toDataURL: () => 'chart preview' }
}
const nonChart = { ...chart, id: 'window:30:0', name: 'Personal mail' }
const monitor = { ...chart, id: 'screen:10:0' }
const url = 'file:///example.html'
function launch() {
  const frame = { url, isDestroyed: () => false }
  const wc = {
    mainFrame: frame,
    isDestroyed: () => false,
    getBackgroundThrottling: () => true,
    setBackgroundThrottling: vi.fn(),
    send: vi.fn()
  }
  const manager = {
    window: { webContents: wc },
    isShown: vi.fn(() => true),
    isTrustedFrameUrl: (current: string) => current === url
  }
  const indicator = vi.fn()
  const replay = installQReplay(manager as never, indicator)
  installQShell(manager as never, '', vi.fn(), vi.fn(), replay.permit)
  expect(harness.handle.mock.calls.at(-1)?.[0]).toBe(REPLAY_CHANNEL)
  const handler = harness.handle.mock.calls.at(-1)![1]
  const ipc = async (action: string, rest: Record<string, unknown> = {}, senderFrame: unknown = frame) =>
    handler({ sender: wc, senderFrame }, { action, ...rest })
  const reserve = async () => {
    expect((await ipc('sources')).value).toEqual([{ id: chart.id, title: chart.name, thumbnail: 'chart preview' }])
    expect((await ipc('select', { id: chart.id })).ok).toBe(true)
    expect((await ipc('arm')).ok).toBe(true)
  }
  const permission = (mediaTypes: string[] = ['video'], main = true, requestingUrl = url) =>
    new Promise<boolean>((resolve) => {
      harness.request.mock.calls[0]![0](wc, 'display-capture', resolve, { isMainFrame: main, requestingUrl, mediaTypes })
    })
  const display = (changes: Record<string, unknown> = {}) =>
    new Promise((resolve) => {
      harness.display.mock.calls[0]![0]({ frame, videoRequested: true, audioRequested: false, ...changes }, resolve)
    })
  return { ipc, permission, display, reserve, indicator, manager, wc, replay }
}
beforeEach(async () => {
  vi.resetAllMocks()
  vi.stubEnv('TRADING_NOTES_TEST', '0')
  harness.home = await mkdtemp(join(tmpdir(), 'q-replay-guard-'))
  harness.getSources.mockResolvedValue([monitor, nonChart, chart])
  harness.screen.mockReturnValue('granted')
  harness.identity.mockImplementation((id: string) => id + '|pid')
})
afterEach(async () => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
  await rm(harness.home, { recursive: true, force: true, maxRetries: 5 })
})

describe('Q single-window capture grant', () => {
  it('has no grant by default and requires a visible selection from the window-only list', async () => {
    const { ipc, permission, display, manager } = launch()
    expect(await permission()).toBe(false)
    expect(await display()).toBeNull()
    expect((await ipc('select', { id: chart.id })).ok).toBe(false)
    expect((await ipc('sources', {}, {})).ok).toBe(false)
    expect((await ipc('arm')).ok).toBe(false)
    expect((await ipc('sources')).value).toHaveLength(1)
    expect(harness.getSources).toHaveBeenCalledWith(expect.objectContaining({ types: ['window'] }))
    for (const id of [nonChart.id, monitor.id, '../q-config.json', 'window:72:0'])
      expect((await ipc('select', { id })).ok).toBe(false)
    manager.isShown.mockReturnValue(false)
    expect((await ipc('select', { id: chart.id })).ok).toBe(false)
    expect((await ipc('sources')).ok).toBe(false)
  })
  it('does not capture a physical source during desktop tests', async () => {
    vi.stubEnv('TRADING_NOTES_TEST', '1')
    const { ipc } = launch()
    expect((await ipc('sources')).value).toEqual([])
    expect(harness.getSources).not.toHaveBeenCalled()
  })
  it.runIf(process.platform === 'darwin')('says where a Mac allows it, and shows no window until it does', async () => {
    const { ipc } = launch()
    harness.screen.mockReturnValueOnce('denied')
    expect(await ipc('sources')).toMatchObject({ ok: false, message: SCREEN_NOT_ALLOWED })
    expect((await ipc('sources')).value).toHaveLength(1)
  })

  it('refuses audio, subframes, navigation and a reused handle, and permits a single matching grant', async () => {
    const { ipc, permission, display, reserve, wc, replay, indicator } = launch()
    await reserve()
    expect(await permission(['video', 'audio'])).toBe(false)
    expect(await permission(['audio'])).toBe(false)
    expect(await permission(['video'], false)).toBe(false)
    expect(await permission(['video'], true, 'https://external.invalid')).toBe(false)
    expect(await permission()).toBe(true)
    expect(await permission()).toBe(false)
    expect(await display({ frame: null })).toBeNull()
    await reserve()
    expect(await permission()).toBe(true)
    expect(await display({ audioRequested: true })).toBeNull()
    await reserve()
    expect(await permission()).toBe(true)
    harness.identity.mockReturnValueOnce('reused')
    expect(await display()).toBeNull()
    await reserve()
    expect(await permission()).toBe(true)
    expect(await display()).toEqual({ video: chart })
    expect(await display()).toBeNull()
    expect(wc.setBackgroundThrottling).toHaveBeenCalledWith(false)
    expect(indicator).toHaveBeenCalledWith(true)
    replay.trayStop()
    expect(wc.send).toHaveBeenCalledWith(REPLAY_STOP, 'Stopped from tray.')
    await ipc('release')
    expect(wc.setBackgroundThrottling).toHaveBeenLastCalledWith(true)
    expect(indicator).toHaveBeenLastCalledWith(false)
  })
  it('can wake a hidden schedule without granting capture while locked or asleep', async () => {
    vi.useFakeTimers({ now: new Date('2026-10-12T12:34:59.500Z'), toFake: ['Date', 'setTimeout', 'clearTimeout'] })
    const { ipc, reserve, wc, manager, permission } = launch()
    await reserve()
    await ipc('release')
    manager.isShown.mockReturnValue(false)
    vi.advanceTimersByTime(750)
    expect(wc.send).toHaveBeenCalledWith(REPLAY_MINUTE)
    expect(await permission()).toBe(false)
    for (const [begin, end] of [
      ['lock-screen', 'unlock-screen'],
      ['suspend', 'resume']
    ]) {
      harness.power.mock.calls.find((row) => row[0] === begin)![1]()
      expect((await ipc('arm')).ok).toBe(false)
      harness.power.mock.calls.find((row) => row[0] === end)![1]()
      expect((await ipc('arm')).ok).toBe(true)
      vi.advanceTimersByTime(8000)
      expect(await permission()).toBe(false)
    }
    await ipc('select', { id: null })
    wc.send.mockClear()
    vi.advanceTimersByTime(70000)
    expect(wc.send).not.toHaveBeenCalled()
  })
  it('rechecks the actual source before every write and never switches to another chart', async () => {
    const { ipc, reserve, permission, display, wc } = launch()
    const mime = 'video/webm;codecs=vp8'
    expect((await ipc('begin', { start: Date.now(), mime })).ok).toBe(false)
    await reserve()
    expect(await permission()).toBe(true)
    expect(await display()).toEqual({ video: chart })
    const { value: id } = await ipc('begin', { start: Date.now(), mime })
    const bytes = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0x81, 0x20]).buffer
    expect((await ipc('append', { id, bytes, end: Date.now() })).ok).toBe(true)
    harness.getSources.mockResolvedValue([monitor, { ...chart, name: 'Inbox' }, { ...chart, id: 'window:889:0' }])
    expect((await ipc('append', { id, bytes, end: Date.now() })).ok).toBe(false)
    expect(wc.send).toHaveBeenCalledWith(REPLAY_STOP, expect.stringMatching(/TradingView/))
    await ipc('release')
    const result = await ipc('list')
    expect(result.value.selectedId).toBe(null)
    expect(result.value.segments).toMatchObject([{ id, recovered: true, bytes: bytes.byteLength }])
    expect((await ipc('read', { id, path: '../other-data' })).ok).toBe(false)
    expect((await ipc('purge', { ids: ['../unsafe'] })).ok).toBe(false)
    expect((await ipc('arm')).ok).toBe(false)
  })
})
