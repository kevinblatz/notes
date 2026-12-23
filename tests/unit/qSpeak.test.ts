import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { playbackChoice, Q_MAX_SPEECH, Q_SPEAK, Q_VOICES, spokenIntro } from '@shared/qSpeak'
import { georgeAnswers, registerQSpeak } from '../../src/main/qSpeak'

vi.mock('../../src/main/qAi', () => ({ QError: class QError extends Error {} }))
const key = vi.fn(async (): Promise<string | null> => 'fakeKey')
const fetchMock = vi.fn<typeof fetch>()

function bind() {
  let api: (input: unknown) => Promise<Uint8Array> = () => Promise.reject(new Error('Not registered'))
  vi.stubGlobal('fetch', fetchMock)
  registerQSpeak((channel, fn) => {
    expect(channel).toEqual(Q_SPEAK)
    api = fn
  }, key)
  return api
}

afterEach(() => {
  vi.unstubAllGlobals()
  key.mockReset()
  fetchMock.mockReset()
})

describe('voice setup', () => {
  it('is silent with no selection and ignores ambiguous or damaged settings', () => {
    for (const val of [
      null,
      {},
      { enabled: true },
      { voice: 'ash', local: 'George', enabled: true },
      { voice: 'other', local: null, enabled: true }
    ]) {
      expect(playbackChoice(val)).toMatchObject({ voice: null, local: null, enabled: false })
    }
    expect(playbackChoice({ voice: 'fable', local: null, rate: 4 })).toMatchObject({ voice: 'fable', rate: 1, enabled: false })
    expect(playbackChoice({ voice: null, local: 'Windows', rate: 0.9, enabled: true })).toMatchObject({
      local: 'Windows',
      rate: 0.9,
      enabled: true
    })
  })

  it('limits long spoken text and omits code, URLs and embedded data', () => {
    const text = '[Look here](https://example.com) **first**. data:image/png;base64,AAAA ```js code```'
    expect(spokenIntro(text)).toEqual('Look here first.')
    expect(spokenIntro('Very long answer. '.repeat(100))).toMatch(/answer\.$/)
    expect(spokenIntro('Z'.repeat(5000)).length).toBeLessThanOrEqual(Q_MAX_SPEECH)
  })

  it.each(Q_VOICES)('has a complete offline WAV recording for %s', (name) => {
    const file = readFileSync(join(import.meta.dirname, '../../src/renderer/src/q/voice/samples', name + '.wav'))
    expect(file.toString('ascii', 8, 12)).toEqual('WAVE')
    expect(file.readUInt32LE(4)).toEqual(file.length - 8)
    expect(file.length).toBeGreaterThan(100_000)
  })
})

describe('speech IPC', () => {
  it('refuses unrecognized voices, excessive text and missing credentials without a request', async () => {
    const speak = bind()
    await expect(speak({ voice: 'http://example.com', text: 'Hi' })).rejects.toThrow()
    await expect(speak({ voice: 'ash', text: 'x'.repeat(Q_MAX_SPEECH + 1) })).rejects.toThrow()
    key.mockResolvedValueOnce(null)
    await expect(speak({ voice: 'ash', text: 'Hi' })).rejects.toThrow('Enable OpenAI')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('calls only the fixed loopback endpoint without reading or sending the API key for George', async () => {
    const speak = bind()
    fetchMock.mockResolvedValueOnce(new Response(new Uint8Array([1, 2])))
    expect(await speak({ voice: 'bm_george', text: 'Hi' })).toEqual(new Uint8Array([1, 2]))
    expect(key).not.toHaveBeenCalled()
    expect(fetchMock).toHaveBeenCalledWith(
      'http://127.0.0.1:8880/v1/audio/speech',
      expect.objectContaining({ headers: { 'Content-Type': 'application/json' }, redirect: 'error' })
    )
  })

  it('George is offered only when his program answers on this PC and has him', async () => {
    vi.stubGlobal('fetch', fetchMock)
    fetchMock.mockResolvedValueOnce(Response.json({ voices: ['af_heart', 'bm_george'] }))
    expect(await georgeAnswers()).toBe(true)
    fetchMock.mockResolvedValueOnce(Response.json({ voices: ['af_heart'] }))
    expect(await georgeAnswers()).toBe(false)
    fetchMock.mockResolvedValueOnce(new Response('"bm_george"', { status: 404 }))
    expect(await georgeAnswers()).toBe(false)
    fetchMock.mockRejectedValueOnce(new TypeError('fetch failed'))
    expect(await georgeAnswers()).toBe(false)
    for (const [url, opts] of fetchMock.mock.calls) {
      expect(url).toBe('http://127.0.0.1:8880/v1/audio/voices')
      expect(opts?.redirect).toBe('error')
      expect(opts?.headers).toBeUndefined()
    }
  })

  it('keeps provider errors private and sends only the explicit British delivery instruction', async () => {
    const speak = bind()
    fetchMock.mockResolvedValueOnce(new Response('private error', { status: 429 }))
    await expect(speak({ voice: 'uk:fable', text: 'Entry saved.' })).rejects.toThrow('OpenAI could not generate speech')
    const [url, opts] = fetchMock.mock.calls[0]!
    expect(url).toEqual('https://api.openai.com/v1/audio/speech')
    expect(opts?.redirect).toEqual('error')
    expect(JSON.parse(String(opts?.body))).toMatchObject({
      voice: 'fable',
      instructions: expect.stringMatching(/British/),
      input: 'Entry saved.'
    })
  })
})
