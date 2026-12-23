import { afterEach, describe, expect, it, vi } from 'vitest'

const { recordUtterance } = await vi.importActual<{
  recordUtterance(
    ready: () => void,
    level: (value: number) => void,
    wait?: number
  ): {
    result: Promise<ArrayBuffer | null>
    stop(): void
    cancel(): void
  }
}>('../../src/renderer/src/q/localRecorder')

function microphone(wait?: number) {
  const closed = vi.fn(async () => {})
  const stop = vi.fn()
  const stream = { getTracks: () => [{ stop }], getAudioTracks: () => [] }
  const level = vi.fn()
  const input = {
    onaudioprocess: null as null | ((event: { inputBuffer: { getChannelData(channel: number): Float32Array } }) => void),
    connect() {},
    disconnect() {}
  }
  vi.stubGlobal('document', { hidden: false })
  vi.stubGlobal('window', globalThis)
  vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: async () => stream } })
  vi.stubGlobal(
    'AudioContext',
    class {
      constructor(options: { sampleRate: number }) {
        expect(options.sampleRate).toBe(16000)
      }
      createMediaStreamSource() {
        return { connect() {} }
      }
      createScriptProcessor() {
        return input
      }
      async resume() {}
      close = closed
    }
  )
  let ready!: () => void
  const started = new Promise<void>((resolve) => {
    ready = resolve
  })
  const audio = recordUtterance(ready, level, wait)
  function feed(frames: number, quiet = false) {
    const data = Float32Array.from({ length: 1024 }, (_, i) => (quiet ? 0 : Math.sin(i)))
    for (let i = 0; i < frames; i++) input.onaudioprocess?.({ inputBuffer: { getChannelData: () => data } })
  }
  return { audio, started, feed, stop, closed, level }
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('local microphone', () => {
  it('stops on the first 1.8s trailing pause, releases the input, and emits 16kHz mono PCM', async () => {
    const { audio, started, feed, stop, closed, level } = microphone()
    await started
    feed(3)
    expect(level).toHaveBeenLastCalledWith(1)
    feed(28, true)
    expect(stop).not.toHaveBeenCalled()
    feed(1, true)
    const clip = Buffer.from((await audio.result)!)
    expect(clip.toString('ascii', 0, 4)).toBe('RIFF')
    expect(clip.toString('ascii', 8, 16)).toBe('WAVEfmt ')
    expect(clip.readUInt32LE(4)).toBe(clip.length - 8)
    expect([20, 22, 32, 34].map((offset) => clip.readUInt16LE(offset))).toEqual([1, 1, 2, 16])
    expect(clip.readUInt32LE(24)).toBe(16000)
    expect(clip.readUInt32LE(40)).toBe(32 * 1024 * 2)
    expect(clip.readInt16LE(46)).toBe(Math.round(32767 * Math.sin(1)))
    expect(stop).toHaveBeenCalledOnce()
    expect(closed).toHaveBeenCalledOnce()
  })
  it('limits continuous speech to exactly 45 seconds', async () => {
    const { audio, started, feed } = microphone()
    await started
    feed(720)
    expect((await audio.result)?.byteLength).toBe(44 + 45 * 16000 * 2)
  })
  it('ignores an isolated bump followed by silence', async () => {
    const { audio, started, feed, stop } = microphone()
    await started
    feed(1)
    feed(190, true)
    expect(await audio.result).toBeNull()
    expect(stop).toHaveBeenCalledOnce()
  })
  it('lets go after the silence it was given: 12 seconds when he asked for it, 5 when he only opened Q', async () => {
    for (const [wait, seconds] of [[undefined, 12], [5, 5]] as const) {
      const { audio, started, feed, stop } = microphone(wait)
      await started
      const blocks = Math.ceil((seconds * 16_000) / 1024)
      feed(blocks - 1, true)
      expect(stop).not.toHaveBeenCalled()
      feed(1, true)
      expect(await audio.result).toBeNull()
      expect(stop).toHaveBeenCalledOnce()
    }
    // A word in time, and it hears him out.
    const { audio, started, feed, stop } = microphone(5)
    await started
    feed(60, true)
    feed(3)
    feed(20, true)
    expect(stop).not.toHaveBeenCalled()
    feed(9, true)
    expect(await audio.result).not.toBeNull()
  })
  it('drops captured audio on cancellation and closes late microphone permission grants', async () => {
    const a = microphone()
    a.audio.cancel()
    expect(await a.audio.result).toBeNull()
    expect(a.stop).toHaveBeenCalledOnce()
    const b = microphone()
    await b.started
    b.feed(5)
    b.audio.cancel()
    b.audio.stop()
    expect(await b.audio.result).toBeNull()
    expect(b.stop).toHaveBeenCalledOnce()
  })
})
