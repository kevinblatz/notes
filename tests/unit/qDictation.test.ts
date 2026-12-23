import { join } from 'node:path'
import { EventEmitter } from 'node:events'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  app: { isPackaged: false, getAppPath: () => 'app' },
  statSync: vi.fn(),
  execFile: vi.fn()
}))
vi.mock('electron', () => ({ app: mocks.app }))
vi.mock('node:fs', () => ({ statSync: mocks.statSync }))
vi.mock('node:child_process', () => ({ execFile: mocks.execFile }))

import { DictationError, dictationReady, transcribeLocal } from '../../src/main/qDictation'

function wav(samples = 16000) {
  const data = new ArrayBuffer(44 + 2 * samples)
  const b = Buffer.from(data)
  b.write('RIFF')
  b.writeUInt32LE(b.length - 8, 4)
  b.write('WAVEfmt ', 8)
  b.writeUInt32LE(16, 16)
  b.writeUInt16LE(1, 20)
  b.writeUInt16LE(1, 22)
  b.writeUInt32LE(16000, 24)
  b.writeUInt32LE(32000, 28)
  b.writeUInt16LE(2, 32)
  b.writeUInt16LE(16, 34)
  b.write('data', 36)
  b.writeUInt32LE(samples * 2, 40)
  b.fill(Buffer.from([0, 1, 0, 255]), 44)
  return data
}

function simulate(output: string, error: unknown = null) {
  const stdin = Object.assign(new EventEmitter(), { end: vi.fn() })
  mocks.execFile.mockImplementationOnce((_exe, _args, _options, cb) => {
    queueMicrotask(() => cb(error, output))
    return { stdin }
  })
  return stdin
}

const descriptors = Object.getOwnPropertyDescriptors(process)
beforeEach(() => {
  vi.resetAllMocks()
  Object.defineProperties(process, {
    platform: { value: 'win32', configurable: true },
    arch: { value: 'x64', configurable: true },
    resourcesPath: { value: 'extra', configurable: true }
  })
  mocks.app.isPackaged = false
  mocks.statSync.mockReturnValue({ size: 190098681, isFile: () => true })
})
afterEach(() => {
  for (const field of ['platform', 'arch', 'resourcesPath'] as const) {
    const old = descriptors[field]
    if (old) Object.defineProperty(process, field, old)
    else Reflect.deleteProperty(process, field)
  }
})

describe('offline dictation', () => {
  it('requires the packaged engine, correct model size and Windows x64', async () => {
    expect(dictationReady()).toBe(true)
    mocks.app.isPackaged = true
    mocks.statSync.mockReturnValueOnce({ size: 7000 })
    expect(dictationReady()).toBe(false)
    expect(mocks.statSync).toHaveBeenCalledWith(join('extra', 'q-dictation', 'ggml-small.en-q5_1.bin'))
    mocks.statSync.mockImplementation(() => { throw Error('missing') })
    expect(dictationReady()).toBe(false)
    await expect(transcribeLocal(wav())).rejects.toThrow(DictationError)
    expect(mocks.execFile).not.toHaveBeenCalled()
    mocks.statSync.mockReturnValue({ size: 190098681, isFile: () => true })
    Object.defineProperty(process, 'platform', { value: 'linux' })
    expect(dictationReady()).toBe(false)
  })

  it('sends exactly the WAV over stdin and captures the normal segment callback', async () => {
    const audio = wav(45 * 16000)
    const stdin = simulate(' Long MES\r\nafter   a sweep.\n')
    await expect(transcribeLocal(audio)).resolves.toBe('Long MES after a sweep.')
    expect(stdin.end).toHaveBeenCalledWith(Buffer.from(audio))
    const [exe, args, options] = mocks.execFile.mock.calls[0]!
    const dir = join('app', 'resources', 'q-dictation')
    expect(exe).toBe(join(dir, 'whisper-cli.exe'))
    expect(options).toMatchObject({ shell: false, windowsHide: true, cwd: dir, timeout: 90_000, maxBuffer: 32768 })
    expect(args.slice(-4)).toEqual(['-of', 'q-memory', '-f', '-'])
    expect(args).not.toContain('-otxt')
    expect(args).toContain('--prompt')
    expect(args).not.toContain('-ac')
    simulate('What is VWAP?')
    await transcribeLocal(wav(8 * 16000))
    expect(mocks.execFile.mock.calls[1]![1]).toContain('-ac')
  })

  it('blocks truncated or noncanonical WAV and enforces the 45 second limit', async () => {
    for (const sample of [wav(45 * 16000 + 1), new ArrayBuffer(0), new ArrayBuffer(55), wav().slice(0, -2)])
      await expect(transcribeLocal(sample)).rejects.toThrow(DictationError)
    for (const offset of [0, 4, 8, 12, 16, 20, 22, 24, 28, 32, 34, 36, 40]) {
      const bytes = wav()
      const b = Buffer.from(bytes)
      b[offset] = b[offset]! ^ 1
      await expect(transcribeLocal(bytes)).rejects.toThrow(DictationError)
    }
    expect(mocks.execFile).not.toHaveBeenCalled()
  })

  it('rejects silence, constant offsets and isolated clicks before launching Whisper', async () => {
    const bytes = wav()
    const b = Buffer.from(bytes)
    for (const fill of [0, 127]) {
      b.fill(fill, 44)
      await expect(transcribeLocal(bytes)).rejects.toThrow(/clear speech/)
    }
    b.writeInt16LE(0, 3600)
    await expect(transcribeLocal(bytes)).rejects.toThrow(/clear speech/)
    expect(mocks.execFile).not.toHaveBeenCalled()
  })

  it('keeps process diagnostics private and rejects spurious empty transcripts', async () => {
    for (const output of [' ', '[Music]', 'Thanks for watching!', 'x'.repeat(4001)]) {
      simulate(output)
      await expect(transcribeLocal(wav())).rejects.toThrow(/clear speech/)
    }
    simulate('', { message: 'private stderr', code: -1073741515 })
    // The runtime comes with the app, so a missing file means a damaged installation, not a download at Microsoft's.
    await expect(transcribeLocal(wav())).rejects.toThrow(/Install Trading Notes again/)
    simulate('partial', { message: 'private stderr', killed: true })
    await expect(transcribeLocal(wav())).rejects.toThrow(/too long/)
    const stdin = simulate('partial')
    const result = transcribeLocal(wav())
    stdin.emit('error', new Error('private EPIPE'))
    await expect(result).rejects.toThrow(/interrupted/)
  })
})
