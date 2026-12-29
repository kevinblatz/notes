import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defaultJournalConfig } from '@shared/trades/defaults'
import { newEntryData } from '@shared/trades/reader/apply'
import type { Entry } from '@shared/trades/types'
import type { ReplaySegment } from '@shared/qReplay'
import { framePlan, presentedAt, frameKey, type FrameTarget } from '../../src/renderer/src/q/tape/framePlan'
import { clipFor, tradePlans, minute } from '../../src/renderer/src/q/tape/timeline'

const zone = 'America/Chicago'
const start = Date.parse('2026-11-02T14:29:30.000Z')
const entered = start + minute + 1500
const exited = entered + 9000
const source = (at: number): ReplaySegment => ({
  start: at,
  end: at + 30000,
  id: 'video-' + at,
  mime: 'video/webm;codecs=vp9',
  recovered: false,
  bytes: 2048
})
const files = [source(start), source(start + 30000), source(start + 60000)]
function imported(): Entry {
  const data = newEntryData(exited, defaultJournalConfig(zone, entered))
  data.draft = false
  data.imported = { source: 'tradesyncer', at: exited, contract: 'MESZ6', trades: [], tIn: entered, tOut: exited }
  return { id: 'only', createdAt: entered, updatedAt: exited, deletedAt: null, revision: 1, data }
}
function recording(entry = imported(), segments = files) {
  return clipFor(tradePlans([entry], [], zone)[0]!, segments)
}
describe('exported fill chart times', () => {
  it('requests exactly one minute before, the entry and exit, including two frames in one file', () => {
    const plan = framePlan(recording(), files)
    expect(plan.map((p) => [p.role, p.at, p.source?.id])).toEqual([
      ['before', entered - minute, files[0]!.id],
      ['entry', entered, files[2]!.id],
      ['exit', exited, files[2]!.id]
    ])
  })
  it('never substitutes a nearest file across a missing interval', () => {
    const missing = files.slice(1)
    const result = framePlan(recording(imported(), missing), missing)
    expect(result[0]?.source).toBeUndefined()
    expect(result[0]?.reason).toMatch(/No recording/)
    expect(result[1]?.source?.id).toBe(files[2]!.id)
    expect(result[2]?.source?.id).toBe(files[2]!.id)
  })
  it('never uses a guessed, typed, stale, or missing fill', () => {
    const trade = imported()
    trade.data.imported!.tOut = null
    expect(framePlan(recording(trade), files).map((p) => p.role)).toEqual(['before', 'entry'])
    delete trade.data.imported
    trade.data.entryMin = 8 * 60 + 30
    expect(framePlan(recording(trade), files)).toEqual([])
    trade.data.entryMin = null
    expect(framePlan(recording(trade), files)).toEqual([])
    const clip = recording()
    clip.entry!.data.imported!.tIn++
    expect(framePlan(clip, files)).toEqual([])
  })
  it('excludes recovered, overlapping, changed and unavailable source files', () => {
    const clip = recording()
    const replaced = (patch: Partial<ReplaySegment>) => framePlan(clip, [{ ...files[0]!, ...patch }, ...files.slice(1)])[0]
    expect(replaced({ recovered: true })?.source).toBeUndefined()
    expect(replaced({ bytes: 4096 })?.source).toBeUndefined()
    expect(replaced({ id: 'changed' })?.source).toBeUndefined()
    expect(framePlan(clip, [...files, source(start + 800)])[0]?.source).toBeUndefined()
    expect(framePlan(clip, []).every((p) => !p.source)).toBe(true)
  })
  it('detects a different archive and ignores unrelated additions while recording', () => {
    const clip = recording()
    const plan = framePlan(clip, files)
    const first = frameKey('local', plan)
    expect(frameKey('elsewhere', plan)).not.toBe(first)
    expect(frameKey('local', framePlan(clip, [...files, source(exited + 2 * minute)]))).toBe(first)
    expect(frameKey('local', framePlan(clip, files.slice(1)))).not.toBe(first)
  })
  it('requires a fresh rendered frame as well as an accurate player position', () => {
    const item = framePlan(recording(), files)[1]!
    expect(presentedAt(item, 1.5, 1.46)).toBe(entered - 40)
    expect(presentedAt(item, 1.5, 0)).toBeUndefined()
    expect(presentedAt(item, 1.5, 1.9)).toBeUndefined()
    expect(presentedAt(item, 1.1, 1.5)).toBeUndefined()
    expect(presentedAt(item, 1.5, NaN)).toBeUndefined()
    expect(presentedAt({ ...item, at: item.source!.end }, 30, 29.999)).toBeUndefined()
  })
})

// Minimal decoder fixture. The Electron integration additionally exercises
// real VP9 frames. Node unit tests never capture a desktop or touch files.
const { extractFrame } = await vi.importActual<{
  extractFrame: (target: FrameTarget, signal: AbortSignal) => Promise<{ role: string; at: number; observed: number; file: File }>
}>('../../src/renderer/src/q/tape/frameCapture')
const read = vi.fn()
let issue: 'stale' | 'blank' | 'timeout' | 'error' | '' = ''
let trigger: ((now: number, metadata: { mediaTime: number }) => void) | undefined
const revoke = vi.fn()
const pause = vi.fn()
const draw = vi.fn()
const target = framePlan(recording(), files)[1]!
function decoder() {
  return {
    videoWidth: 200,
    videoHeight: 140,
    currentTime: 0,
    readyState: 4,
    seeking: false,
    pause,
    removeAttribute: vi.fn(),
    requestVideoFrameCallback: (fn: typeof trigger) => {
      trigger = fn
      return 1
    },
    cancelVideoFrameCallback: vi.fn(),
    onloadedmetadata: null as (() => void) | null,
    onseeked: null as (() => void) | null,
    onerror: null as (() => void) | null,
    load() {
      if (issue === 'error') {
        this.onerror?.()
        return
      }
      this.onloadedmetadata?.()
      if (issue === 'timeout' || !this.onseeked) return
      trigger?.(0, { mediaTime: issue === 'stale' ? 0 : 1.46 })
      this.onseeked()
    }
  }
}
beforeEach(() => {
  trigger = undefined
  issue = ''
  vi.resetAllMocks()
  vi.stubGlobal('window', { qReplay: { read } })
  vi.stubGlobal('URL', { createObjectURL: () => 'blob:test', revokeObjectURL: revoke })
  vi.stubGlobal('document', {
    createElement: (tag: string) =>
      tag === 'video'
        ? decoder()
        : {
            getContext: () => ({
              drawImage: draw,
              getImageData: () => ({ data: [0, 0, 0, 255, issue === 'blank' ? 0 : 230, 0, 0, 255] })
            }),
            toBlob: (resolve: (b: Blob) => void) => resolve(new Blob(['preview'], { type: 'image/jpeg' }))
          }
  })
  read.mockResolvedValue(new ArrayBuffer(2048))
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})
describe('local on-demand decoder', () => {
  it('keeps the exact import time separate from the observed video timestamp, and releases resources', async () => {
    const frame = await extractFrame(target, new AbortController().signal)
    expect(frame.at).toBe(entered)
    expect(frame.observed).toBe(entered - 40)
    expect(frame.file.type).toBe('image/jpeg')
    expect(frame.file.lastModified).toBe(entered)
    expect(frame.role).toBe('entry')
    expect(read).toHaveBeenCalledExactlyOnceWith(target.source!.id)
    expect(draw).toHaveBeenCalledOnce()
    expect(revoke).toHaveBeenCalledExactlyOnceWith('blob:test')
    expect(pause).toHaveBeenCalledOnce()
  })
  it.each(['stale', 'blank', 'error'] as const)('rejects %s video instead of making a preview', async (reason) => {
    issue = reason
    await expect(extractFrame(target, new AbortController().signal)).rejects.toThrow()
    expect(revoke).toHaveBeenCalledOnce()
    expect(pause).toHaveBeenCalledOnce()
  })
  it('releases the decoder after a seek timeout', async () => {
    issue = 'timeout'
    const deadline = new AbortController()
    vi.spyOn(AbortSignal, 'timeout').mockReturnValue(deadline.signal)
    const waiting = extractFrame(target, new AbortController().signal)
    await vi.waitFor(() => expect(trigger).toBeDefined())
    deadline.abort(Error('Timeout'))
    await expect(waiting).rejects.toThrow('Timeout')
    expect(revoke).toHaveBeenCalledOnce()
    expect(draw).not.toHaveBeenCalled()
  })
  it('cancels a pending disk read and drops late results', async () => {
    let finish!: (data: ArrayBuffer) => void
    read.mockReturnValueOnce(
      new Promise<ArrayBuffer>((resolve) => {
        finish = resolve
      })
    )
    const request = new AbortController()
    const waiting = extractFrame(target, request.signal)
    request.abort(Error('closed'))
    finish(new ArrayBuffer(2048))
    await expect(waiting).rejects.toThrow('closed')
    expect(draw).not.toHaveBeenCalled()
    expect(revoke).not.toHaveBeenCalled()
  })
  it('refuses unverified and incomplete files before starting any decode', async () => {
    await expect(
      extractFrame({ ...target, source: { ...target.source!, recovered: true } }, new AbortController().signal)
    ).rejects.toThrow()
    expect(read).not.toHaveBeenCalled()
    read.mockResolvedValue(new ArrayBuffer(8))
    await expect(extractFrame(target, new AbortController().signal)).rejects.toThrow(/changed/)
    expect(draw).not.toHaveBeenCalled()
  })
})
