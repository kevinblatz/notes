import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { type RecorderPrefs, validPrefs, schedulePresets } from '../../src/renderer/src/q/tape/preferences'
import type { ReplaySource } from '@shared/qReplay'
import { gib } from '../../src/renderer/src/q/tape/timeline'

// Exercise the real controller. Capture never leaves this fake video track.
interface State {
  phase: string
  scheduled: boolean
  source?: ReplaySource
  prefs: RecorderPrefs
  problem: string
  bytes: number
  seconds: number
  warning: string
  message: string
}
const { useTape, setPrefs, startCapture, endCapture, chooseSource, tickSchedule, captureTapeFrame, chooseFormat } =
  await vi.importActual<{
    useTape: { getState: () => State; setState: (state: Partial<State>) => void }
    setPrefs: (prefs: Partial<RecorderPrefs>) => void
    startCapture: (mode: 'test' | 'now' | 'schedule') => Promise<void>
    endCapture: () => Promise<void>
    chooseSource: (s?: ReplaySource) => Promise<void>
    tickSchedule: () => void
    captureTapeFrame: () => Promise<string | undefined>
    chooseFormat: (p: RecorderPrefs) => Promise<{ mime: string; hardware: boolean }>
  }>('../../src/renderer/src/q/tape/controller')
const state = useTape.getState
const windowSource = { id: 'window:31', title: 'Test TradingView', thumbnail: '' }
const start = Date.parse('2026-11-16T13:29:59Z') // Monday, 07:29:59 in Chicago
const replay = {
  arm: vi.fn(),
  select: vi.fn(),
  check: vi.fn(),
  release: vi.fn(),
  list: vi.fn(),
  begin: vi.fn(),
  append: vi.fn(),
  finish: vi.fn()
}
const track = {
  getSettings: vi.fn(),
  stop: vi.fn(),
  applyConstraints: vi.fn(),
  addEventListener: vi.fn(),
  readyState: 'live'
}
const stream = { getVideoTracks: () => [track], getTracks: vi.fn() }
const play = vi.fn()
const display = vi.fn()
const caps = vi.fn()
const supported = vi.fn()
let sequence = 0
let skipStop = false
let skipData = false
class Encoder {
  state = 'inactive'
  static isTypeSupported = supported
  timer?: ReturnType<typeof setInterval>
  ondataavailable?: (e: { data: Blob }) => void
  onstop?: () => void
  start(slice: number) {
    this.state = 'recording'
    this.timer = setInterval(() => this.send(), slice)
  }
  send() {
    if (!skipData) this.ondataavailable?.({ data: new Blob(['chart']) })
  }
  stop() {
    this.state = 'inactive'
    clearInterval(this.timer)
    if (skipStop) return
    this.send()
    this.onstop?.()
  }
}
const advance = (ms = 0) => vi.advanceTimersByTimeAsync(ms)
beforeEach(async () => {
  vi.resetAllMocks()
  vi.useFakeTimers({ now: start })
  skipData = skipStop = false
  sequence = 0
  vi.stubGlobal('window', { qReplay: replay, setInterval, setTimeout })
  vi.stubGlobal('navigator', { mediaDevices: { getDisplayMedia: display }, mediaCapabilities: { encodingInfo: caps } })
  vi.stubGlobal('MediaRecorder', Encoder)
  vi.stubGlobal('document', {
    createElement: (tag: string) =>
      tag === 'video'
        ? {
            pause: vi.fn(),
            play,
            readyState: 3,
            videoWidth: 480,
            videoHeight: 300,
            getVideoPlaybackQuality: () => ({ totalVideoFrames: 1, droppedVideoFrames: 0 })
          }
        : {
            toDataURL: () => 'data:image/jpeg;base64,example',
            getContext: () => ({ drawImage: vi.fn(), getImageData: () => ({ data: [0, 0, 0, 255] }) })
          }
  })
  useTape.setState({
    phase: 'idle',
    scheduled: false,
    source: undefined,
    prefs: validPrefs({}),
    problem: '',
    warning: '',
    message: ''
  })
  track.getSettings.mockReturnValue({ displaySurface: 'window', width: 480, height: 300 })
  stream.getTracks.mockReturnValue([track])
  play.mockResolvedValue(undefined)
  display.mockResolvedValue(stream)
  supported.mockReturnValue(true)
  replay.list.mockResolvedValue({ selectedId: windowSource.id, segments: [], usedBytes: 0, freeBytes: 20 * gib, folder: 'local' })
  replay.check.mockResolvedValue(true)
  replay.begin.mockImplementation(async () => String(++sequence))
  await chooseSource(windowSource)
})
afterEach(async () => {
  if (state().scheduled || ['starting', 'recording', 'stopping'].includes(state().phase)) {
    const stopped = endCapture()
    await advance(4200)
    await stopped
  }
  vi.clearAllTimers()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})
describe('window recorder authorization', () => {
  it('saves a selected preset without arming or starting even with an authorized chart during those hours', async () => {
    const setItem = vi.fn()
    vi.stubGlobal('localStorage', { setItem })
    vi.setSystemTime(Date.parse('2026-11-16T15:30:00Z'))
    for (const { value } of schedulePresets) {
      setPrefs(value)
      tickSchedule()
      await advance()
      expect(state().prefs).toMatchObject(value)
      expect(state()).toMatchObject({ phase: 'idle', scheduled: false })
      expect(JSON.parse(setItem.mock.calls.at(-1)![1])).toMatchObject(value)
    }
    expect(display).not.toHaveBeenCalled()
    expect(replay.arm).not.toHaveBeenCalled()
  })
  it('never starts or reads a frame without a window selected for this launch', async () => {
    await chooseSource()
    await startCapture('now')
    await startCapture('schedule')
    expect(await captureTapeFrame()).toBeUndefined()
    expect(replay.arm).not.toHaveBeenCalled()
    expect(replay.check).not.toHaveBeenCalled()
    expect(display).not.toHaveBeenCalled()
  })
  it('requests a single silent window, constrains it and only reads frames while recording', async () => {
    expect(await captureTapeFrame()).toBeUndefined()
    await startCapture('now')
    expect(replay.arm).toHaveBeenCalledExactlyOnceWith(50 * gib)
    expect(display).toHaveBeenCalledExactlyOnceWith({ video: true, audio: false })
    expect(track.applyConstraints).toHaveBeenCalledWith({ width: { max: 1920 }, height: { max: 1080 }, frameRate: { max: 15 } })
    expect(await captureTapeFrame()).toMatch(/^data:image\/jpeg/)
    await endCapture()
    expect(await captureTapeFrame()).toBeUndefined()
    expect(replay.release).toHaveBeenCalledOnce()
    expect(track.stop).toHaveBeenCalledOnce()
  })
  it.each(['monitor', 'browser', 'unknown', 'extra audio'])(
    'rejects an unexpected %s stream and stops every track',
    async (kind) => {
      const extra = { stop: vi.fn() }
      if (kind === 'extra audio') stream.getTracks.mockReturnValue([track, extra])
      else track.getSettings.mockReturnValue({ displaySurface: kind })
      await startCapture('now')
      await advance()
      expect(track.stop).toHaveBeenCalledOnce()
      if (kind === 'extra audio') expect(extra.stop).toHaveBeenCalledOnce()
      expect(replay.begin).not.toHaveBeenCalled()
      expect(replay.select).toHaveBeenLastCalledWith(null)
      expect(state()).toMatchObject({ phase: 'error', source: undefined, scheduled: false })
    }
  )
  it('cancels before a delayed reservation completes without opening capture', async () => {
    let admit!: () => void
    replay.arm.mockReturnValueOnce(
      new Promise<void>((resolve) => {
        admit = resolve
      })
    )
    const starting = startCapture('now')
    await advance()
    expect(replay.arm).toHaveBeenCalledOnce()
    const stopped = endCapture()
    admit()
    await Promise.all([starting, stopped])
    expect(state().phase).toBe('idle')
    expect(display).not.toHaveBeenCalled()
    expect(replay.release).toHaveBeenCalledOnce()
  })
  it('stops and disarms when the selected chart disappears', async () => {
    await startCapture('now')
    replay.check.mockResolvedValue(false)
    expect(await captureTapeFrame()).toBeUndefined()
    await advance(1500)
    expect(state()).toMatchObject({ phase: 'error', source: undefined, scheduled: false })
    expect(state().problem).toMatch(/no longer visible/)
    expect(track.stop).toHaveBeenCalledOnce()
  })
})

describe('capture durability and scheduling', () => {
  it('arms outside Chicago hours, starts at the boundary and re-arms only after a scheduled stop', async () => {
    await startCapture('schedule')
    expect(state()).toMatchObject({ phase: 'armed', scheduled: true })
    expect(display).not.toHaveBeenCalled()
    await advance(1000)
    tickSchedule()
    await advance()
    expect(state().phase).toBe('recording')
    vi.setSystemTime(Date.parse('2026-11-16T21:15:00Z'))
    tickSchedule()
    await advance()
    expect(state()).toMatchObject({ phase: 'armed', scheduled: true })
    await endCapture()
    vi.setSystemTime(Date.parse('2026-11-17T13:30:00Z'))
    tickSchedule()
    await advance()
    expect(display).toHaveBeenCalledOnce()
    expect(state()).toMatchObject({ phase: 'idle', scheduled: false })
  })
  it('selects power-efficient encoders when available, fails closed when unsupported', async () => {
    caps
      .mockResolvedValueOnce({ supported: true, smooth: true, powerEfficient: false })
      .mockResolvedValueOnce({ supported: true, smooth: true, powerEfficient: true })
    expect(await chooseFormat(validPrefs({}))).toEqual({ mime: 'video/webm;codecs=vp8', hardware: true })
    supported.mockReturnValue(false)
    await expect(chooseFormat(validPrefs({}))).rejects.toThrow(/codec/i)
  })
  it('saves two independently finalized segments in order from one authorized stream', async () => {
    await startCapture('now')
    await advance(33500)
    await endCapture()
    expect(display).toHaveBeenCalledOnce()
    expect(replay.begin).toHaveBeenCalledTimes(2)
    expect(replay.finish.mock.calls).toEqual([
      ['1', start + 30000],
      ['2', start + 33500]
    ])
    expect(replay.finish.mock.invocationCallOrder[0]).toBeLessThan(replay.begin.mock.invocationCallOrder[1]!)
    expect(replay.append.mock.calls[0]?.[0]).toBe('1')
    expect(replay.append.mock.calls.at(-1)?.[0]).toBe('2')
    expect(state().bytes).toBeGreaterThan(20)
    expect(replay.release).toHaveBeenCalledOnce()
  })
  it('runs a bounded 12 second legibility test', async () => {
    await startCapture('test')
    await advance(12050)
    expect(state()).toMatchObject({ phase: 'idle', scheduled: false, seconds: 12 })
    expect(state().message).toMatch(/Test saved/)
    expect(track.stop).toHaveBeenCalledOnce()
  })
  it('propagates disk failure, stops streaming and releases the reservation', async () => {
    replay.append.mockRejectedValueOnce(Error('No free space'))
    await startCapture('now')
    await advance(3000)
    expect(state()).toMatchObject({ phase: 'error', problem: 'No free space' })
    expect(track.stop).toHaveBeenCalledOnce()
    expect(replay.release).toHaveBeenCalledOnce()
  })
  it('does not hang when the encoder never emits onstop', async () => {
    await startCapture('now')
    skipStop = true
    const stop = endCapture()
    await advance(4100)
    await stop
    expect(state().problem).toMatch(/encoder stopped responding/)
    expect(track.stop).toHaveBeenCalledOnce()
    expect(replay.release).toHaveBeenCalledOnce()
  })
  it('stops a stalled stream even when the window title is unchanged', async () => {
    skipData = true
    await startCapture('now')
    await advance(18000)
    expect(state().problem).toMatch(/No video/)
    expect(track.stop).toHaveBeenCalledOnce()
  })
})
