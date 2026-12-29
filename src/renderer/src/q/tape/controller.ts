import { create } from 'zustand'
import type { ReplayInfo, ReplaySource } from '@shared/qReplay'
import { activeHours, quality, validPrefs, type RecorderPrefs } from './preferences'
import { gib, segmentMs } from './timeline'

const KEY = 'tn.q.recorder.1'
type Phase = 'idle' | 'armed' | 'starting' | 'recording' | 'stopping' | 'error'
interface TapeState {
  prefs: RecorderPrefs
  info?: ReplayInfo
  source?: ReplaySource
  phase: Phase
  scheduled: boolean
  warning: string
  problem: string
  message: string
  start: number
  bytes: number
  seconds: number
  format: string
  quality: string
  test: boolean
  updating: boolean
}
function load() {
  try {
    return validPrefs(JSON.parse(localStorage.getItem(KEY) ?? '{}'))
  } catch {
    return validPrefs({})
  }
}
export const useTape = create<TapeState>(() => ({
  prefs: load(),
  phase: 'idle',
  scheduled: false,
  problem: '',
  message: '',
  warning: '',
  start: 0,
  bytes: 0,
  seconds: 0,
  format: '',
  quality: '',
  test: false,
  updating: false
}))
const get = useTape.getState
const show = useTape.setState
export const busy = (phase: Phase) => phase === 'starting' || phase === 'recording' || phase === 'stopping'
export function withProblem(e: unknown) {
  return e instanceof Error
    ? e.message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '').slice(0, 240)
    : 'Could not complete that recording request.'
}

export function setPrefs(change: Partial<RecorderPrefs>) {
  const prefs = validPrefs({ ...get().prefs, ...change })
  try {
    localStorage.setItem(KEY, JSON.stringify(prefs))
    show({ prefs })
  } catch {
    show({ problem: 'Could not save the recorder settings. Check free disk space.' })
  }
}

let lastRefresh = 0
export async function refresh() {
  const id = ++lastRefresh
  try {
    const info = await window.qReplay.list()
    if (id !== lastRefresh) return
    const source = get().source
    show({ info, ...(source && source.id !== info.selectedId ? { source: undefined } : {}) })
  } catch (e) {
    if (id === lastRefresh) show({ problem: withProblem(e) })
  }
}

export async function chooseSource(source?: ReplaySource) {
  if (busy(get().phase) || get().updating) return
  show({ updating: true, scheduled: false, phase: 'idle', problem: '', message: '' })
  try {
    await window.qReplay.select(source?.id ?? null)
    show({ source, warning: '' })
    await refresh()
  } catch (e) {
    show({ source: undefined, problem: withProblem(e) })
  } finally {
    show({ updating: false })
  }
}

export async function moveFolder(reset = false) {
  if (busy(get().phase) || get().updating || get().scheduled) return
  show({ updating: true, problem: '', message: '' })
  try {
    await window.qReplay.chooseFolder(reset)
    await refresh()
  } catch (e) {
    show({ problem: withProblem(e) })
  } finally {
    show({ updating: false })
  }
}

type Format = { mime: string; hardware: boolean }
const codecs = { vp8: 'video/webm;codecs=vp8', vp9: 'video/webm;codecs=vp9', h264: 'video/webm;codecs=h264' }
export async function chooseFormat(prefs: RecorderPrefs): Promise<Format> {
  const { width, height, mbps } = quality[prefs.quality]
  const options = prefs.codec === 'auto' ? [codecs.vp9, codecs.vp8, codecs.h264] : [codecs[prefs.codec]]
  let fallback: Format | undefined
  for (const mime of options) {
    if (!MediaRecorder.isTypeSupported(mime)) continue
    fallback ??= { mime, hardware: false }
    try {
      const caps = await navigator.mediaCapabilities?.encodingInfo({
        type: 'record',
        video: { contentType: mime, width, height, bitrate: mbps * 1e6, framerate: prefs.fps }
      })
      if (caps?.supported && caps.powerEfficient && caps.smooth) return { mime, hardware: true }
    } catch {
      /* Chromium may not expose power information for recording. */
    }
  }
  if (!fallback) throw Error('This codec is unavailable. Choose Auto or VP8 and try again.')
  return fallback
}

// Main process reserves one identified window. Never ask for a desktop,
// camera, microphone or OS picker fallback when a reservation fails.
async function openStream(prefs: RecorderPrefs) {
  await window.qReplay.arm(prefs.quota * gib)
  if (get().phase !== 'starting') throw Error('Recording canceled.')
  const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false })
  try {
    const [track] = stream.getVideoTracks()
    if (!track || stream.getTracks().length !== 1 || track.getSettings().displaySurface !== 'window')
      throw Error('Q could not verify window-only capture.')
    const { width, height } = quality[prefs.quality]
    track.contentHint = 'detail'
    await track.applyConstraints({ width: { max: width }, height: { max: height }, frameRate: { max: prefs.fps } })
    if (!(await window.qReplay.check())) throw Error('The selected chart window has changed. Select it again.')
    return { track, stream }
  } catch (e) {
    stream.getTracks().forEach((t) => t.stop())
    throw e
  }
}

const maxPending = 24 * 1024 ** 2
const transferSize = 4 * 1024 ** 2
class ActiveCapture {
  private writer?: MediaRecorder
  private finish?: Promise<void>
  private abort?: () => void
  private timer?: number
  private rotation?: number
  private watchdog?: number
  private sink = Promise.resolve()
  private queued = 0
  private failed = false
  private stopped = false
  private written = 0
  private checking = false
  private heartbeat = Date.now()
  private lastChunk = Date.now()
  private changed = Date.now()
  private fingerprint?: number
  private probe = document.createElement('canvas')
  readonly video = document.createElement('video')
  readonly start = Date.now()
  constructor(
    readonly stream: MediaStream,
    readonly track: MediaStreamTrack,
    readonly mime: string,
    readonly prefs: RecorderPrefs,
    readonly test: boolean
  ) {}
  run() {
    const { video, track } = this
    video.muted = true
    video.playsInline = true
    video.srcObject = this.stream
    void video.play().catch(() => {})
    this.probe.width = 72
    this.probe.height = 42
    track.addEventListener('ended', () => this.fail('The selected window stopped sharing. Choose the chart again.'))
    track.addEventListener('mute', () =>
      this.fail('Chart capture was interrupted. Restore TradingView and select its window again.')
    )
    this.writeSegment()
    if (this.stopped) return
    this.timer = window.setInterval(() => void this.tick(), 1250)
    if (this.test) this.watchdog = window.setTimeout(() => void endCapture('', 'test'), 12_000)
  }
  private fail(reason: string) {
    if (!this.stopped && this === live) void endCapture(reason, 'error')
  }
  private queue(task: () => Promise<void>) {
    this.sink = this.sink
      .then(async () => {
        if (!this.failed) await task()
      })
      .catch((e) => {
        this.failed = true
        show({ problem: withProblem(e) })
        this.fail(withProblem(e))
      })
  }
  // Stop and re-open the encoder on the *same* verified track. A timeslice
  // by itself is not a playable file. Each segment must have its own header.
  private writeSegment() {
    if (this.stopped) return
    let rec: MediaRecorder
    try {
      rec = new MediaRecorder(this.stream, { mimeType: this.mime, videoBitsPerSecond: quality[this.prefs.quality].mbps * 1e6 })
      this.writer = rec
    } catch (e) {
      this.fail(withProblem(e))
      return
    }
    const start = Date.now()
    let finish = 0
    let id = ''
    let sealed = false
    let done!: () => void
    this.finish = new Promise<void>((resolve) => {
      done = resolve
    })
    this.abort = () => {
      if (sealed) return
      sealed = true
      done()
      show({ problem: 'The encoder stopped responding. Review the last file for missing frames.' })
    }
    rec.ondataavailable = (event) => {
      if (sealed || this.failed || !event.data.size) return
      const payload = event.data
      if (this.queued + payload.size > maxPending) {
        this.fail('Saving cannot keep up. Use a local drive or lower quality.')
        return
      }
      this.queued += payload.size
      const at = finish || Date.now()
      this.lastChunk = at
      this.queue(async () => {
        for (let pos = 0; pos < payload.size; pos += transferSize) {
          const chunk = await payload.slice(pos, pos + transferSize).arrayBuffer()
          await window.qReplay.append(id, chunk, at)
          this.written += chunk.byteLength
        }
        this.queued -= payload.size
      })
    }
    rec.onerror = () => this.fail('The video encoder failed. Try VP8 or lower the resolution.')
    rec.onstop = () => {
      if (sealed) return
      sealed = true
      const end = finish || Date.now()
      this.queue(async () => {
        await window.qReplay.finish(id, end)
        if (!this.stopped) void refresh()
      })
      done()
      if (!this.stopped) {
        if (!finish || this.track.readyState !== 'live') this.fail('Recording was interrupted. Check the chart window.')
        else this.writeSegment()
      }
    }
    try {
      rec.start(2_000)
      this.queue(async () => {
        id = await window.qReplay.begin(start, this.mime)
      })
      this.rotation = window.setTimeout(() => {
        if (this.stopped || rec.state !== 'recording') return
        finish = Date.now()
        rec.stop()
      }, segmentMs)
    } catch (e) {
      sealed = true
      done()
      this.fail(withProblem(e))
    }
  }
  private async tick() {
    if (this.stopped) return
    const now = Date.now()
    const gap = now - this.heartbeat
    this.heartbeat = now
    if (gap > 10_000 || gap < 0)
      return this.fail('The computer paused or changed clocks. Verify the recording before continuing.')
    if (now - this.lastChunk > 15_000) return this.fail('No video has arrived for 15 seconds. Check TradingView and try again.')
    if (this.checking) return
    this.checking = true
    try {
      if (!(await window.qReplay.check()))
        return this.fail('TradingView is no longer visible in the chosen window. Capture stopped.')
      if (this.stopped) return
      const settings = this.track.getSettings()
      const v = this.video
      if (v.readyState >= 2 && v.videoWidth) {
        const ctx = this.probe.getContext('2d', { willReadFrequently: true })
        if (ctx) {
          ctx.drawImage(v, 0, 0, 72, 42)
          const image = ctx.getImageData(0, 0, 72, 42).data
          let hash = 0
          for (let i = 0; i < image.length; i += 4) hash = (Math.imul(hash, 31) + image[i]! + image[i + 1]! + image[i + 2]!) | 0
          if (hash !== this.fingerprint) this.changed = now
          this.fingerprint = hash
        }
      }
      const quality = v.getVideoPlaybackQuality()
      const dropped = quality.totalVideoFrames > 90 && quality.droppedVideoFrames / quality.totalVideoFrames > 0.1
      const stale = now - this.changed > 25_000
      const warning =
        this.queued > 8 * 1024 ** 2
          ? 'Disk writes are slow. Lower the bitrate.'
          : stale
            ? 'The chart looks unchanged. Check that the right window is visible.'
            : dropped
              ? 'The preview is dropping frames. Try fewer frames per second.'
              : ''
      show({
        bytes: this.written,
        seconds: Math.round((now - this.start) / 1000),
        quality: [settings.width + ' × ' + settings.height, Math.round(settings.frameRate ?? this.prefs.fps) + ' fps cap'].join(
          ' · '
        ),
        warning
      })
    } catch (e) {
      this.fail(withProblem(e))
    } finally {
      this.checking = false
    }
  }
  async close() {
    this.stopped = true
    clearInterval(this.timer)
    clearTimeout(this.rotation)
    clearTimeout(this.watchdog)
    try {
      if (this.writer && this.writer.state !== 'inactive') this.writer.stop()
    } catch {
      this.abort?.()
    } finally {
      this.stream.getTracks().forEach((t) => t.stop())
      this.video.pause()
      this.video.srcObject = null
    }
    if (this.finish) {
      const timeout = window.setTimeout(() => this.abort?.(), 4000)
      await this.finish
      clearTimeout(timeout)
    }
    await this.sink
    show({ bytes: this.written, seconds: Math.max(1, Math.round((Date.now() - this.start) / 1000)) })
  }
}

let live: ActiveCapture | undefined
let startup: Promise<void> | undefined
let stopping: Promise<void> | undefined

export async function captureTapeFrame(): Promise<string | undefined> {
  const capture = live
  if (!capture || get().phase !== 'recording' || capture.video.readyState < 2) return
  try {
    if (!(await window.qReplay.check()) || live !== capture || get().phase !== 'recording') return
    const video = capture.video
    if (!video.videoWidth || !video.videoHeight) return
    const canvas = document.createElement('canvas')
    canvas.width = video.videoWidth
    canvas.height = video.videoHeight
    canvas.getContext('2d')!.drawImage(video, 0, 0)
    return canvas.toDataURL('image/jpeg', 0.91)
  } catch {
    return
  }
}

export async function startCapture(mode: 'now' | 'schedule' | 'test') {
  if (stopping || startup || get().updating || busy(get().phase) || !get().source) return
  const scheduled = mode === 'schedule'
  const test = mode === 'test'
  const prefs = get().prefs
  if (scheduled && prefs.from === prefs.to) {
    show({ problem: 'Choose a different start and end time.' })
    return
  }
  if (scheduled && !activeHours(Date.now(), prefs)) {
    show({ scheduled, phase: 'armed', problem: '', warning: '', message: '' })
    return
  }
  show({
    phase: 'starting',
    scheduled,
    problem: '',
    message: '',
    warning: '',
    test,
    bytes: 0,
    seconds: 0,
    format: '',
    quality: ''
  })
  startup = (async () => {
    const format = await chooseFormat(prefs)
    if (get().phase !== 'starting') return
    const { stream, track } = await openStream(prefs)
    if (get().phase !== 'starting') {
      stream.getTracks().forEach((t) => t.stop())
      return
    }
    live = new ActiveCapture(stream, track, format.mime, prefs, test)
    show({
      phase: 'recording',
      start: live.start,
      format: format.mime.split('=').at(-1)!.toUpperCase() + (format.hardware ? ' · efficient encoder' : '')
    })
    live.run()
  })()
  try {
    await startup
  } catch (e) {
    if (!stopping) void endCapture(withProblem(e), 'error')
  } finally {
    startup = undefined
  }
}

export function endCapture(reason = '', mode: 'manual' | 'scheduled' | 'test' | 'error' = 'manual'): Promise<void> {
  if (stopping) return stopping
  const scheduled = mode === 'scheduled' && get().scheduled
  show({ phase: 'stopping', scheduled, problem: reason, message: '' })
  const capture = live
  live = undefined
  const prior = startup
  stopping = (async () => {
    try {
      await prior?.catch(() => {})
      await capture?.close()
    } catch (e) {
      show({ problem: withProblem(e) })
    } finally {
      try {
        await window.qReplay.release()
      } catch (e) {
        show({ problem: withProblem(e) })
      }
      if (mode === 'error') {
        try {
          await window.qReplay.select(null)
        } catch {}
        show({ source: undefined })
      }
      await refresh()
      const status = get()
      const canResume = scheduled && !!status.source && !status.problem
      const message = status.problem
        ? ''
        : mode === 'test'
          ? 'Test saved. ' +
            status.quality +
            ' · ' +
            status.format +
            ' · ' +
            ((status.bytes * 8) / Math.max(1, status.seconds) / 1e6).toFixed(2) +
            ' Mbps measured. Review legibility in Sessions.'
          : mode === 'manual' && capture
            ? 'Recording stopped. Your video is in Sessions.'
            : ''
      show({
        phase: status.problem ? 'error' : canResume ? 'armed' : 'idle',
        scheduled: canResume,
        message,
        test: false,
        warning: ''
      })
    }
  })().finally(() => {
    stopping = undefined
  })
  return stopping
}

export function tickSchedule() {
  const { phase, scheduled, prefs } = get()
  if (!scheduled) return
  const inHours = activeHours(Date.now(), prefs)
  if (phase === 'armed' && inHours) void startCapture('schedule')
  if (phase === 'recording' && !inHours) void endCapture('', 'scheduled')
}
