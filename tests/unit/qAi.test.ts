/** Offline IPC tests. No Electron window, real credential, local model or network needed. */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Q_CHANNEL } from '@shared/qAi'
import { installQAi } from '../../src/main/qAi'

type Listener = (event: unknown, input?: unknown) => Promise<unknown>
const mocks = vi.hoisted(() => ({
  root: '',
  encrypted: true,
  key: 'sk-' + 'test_credential_1234',
  handlers: new Map<string, Listener>()
}))
vi.mock('electron', () => ({
  ipcMain: { handle: (channel: string, listener: Listener) => mocks.handlers.set(channel, listener) },
  app: { getPath: () => mocks.root },
  safeStorage: {
    isAsyncEncryptionAvailable: async () => mocks.encrypted,
    getSelectedStorageBackend: () => 'gnome_libsecret',
    encryptStringAsync: async () => Buffer.from('opaque bytes'),
    decryptStringAsync: async () => ({ result: mocks.key })
  }
}))
vi.mock('../../src/main/qSpeak', () => ({ registerQSpeak: () => undefined }))

const senderFrame = { url: 'file:///index.html' }
const event = { sender: { mainFrame: senderFrame }, senderFrame }
function install() {
  installQAi({
    window: { webContents: event.sender } as unknown as Electron.BrowserWindow,
    isTrustedFrameUrl: (url) => url === 'file:///index.html'
  })
}
const invoke = (name: keyof typeof Q_CHANNEL, input?: unknown, source: unknown = event) =>
  mocks.handlers.get(Q_CHANNEL[name])!(source, input)
const cloud = { provider: 'openai', model: 'gpt-4.1-mini', key: mocks.key }
const local = { provider: 'ollama', model: 'gemma3:4b' }
const ask = { question: 'What do you see?', context: 'Previous idea only.', images: ['data:image/png;base64,AAAA'] }
const recording = { bytes: new Uint8Array([0x1a, 0x45, 0xdf, 0xa3]).buffer, mime: 'audio/webm' }
const mark = { x: 0.3, y: 0.5, label: 'Test', image: 0 }
const call = vi.fn<typeof fetch>()
const config = () => join(mocks.root, 'q-provider.json')

beforeEach(() => {
  mocks.root = mkdtempSync(join(tmpdir(), 'q-providers-'))
  mocks.encrypted = true
  vi.stubGlobal('fetch', call.mockReset())
  install()
})
afterEach(() => {
  vi.unstubAllGlobals()
  rmSync(mocks.root, { recursive: true, force: true })
})

describe('Q private inference', () => {
  it('starts off and stays off with broken settings or a missing key', async () => {
    expect(await invoke('status')).toMatchObject({ value: { provider: 'off', hasKey: false } })
    expect(await invoke('configure', { ...cloud, key: '' })).toMatchObject({ ok: false })
    writeFileSync(config(), 'bad config')
    install()
    expect(await invoke('ask', ask)).toMatchObject({ ok: false })
    expect(await invoke('transcribe', recording)).toMatchObject({ ok: false })
    expect(call).not.toHaveBeenCalled()
  })

  it('accepts only the trusted app main frame and refuses plaintext key storage', async () => {
    for (const other of [
      { ...event, senderFrame: { ...senderFrame } },
      { ...event, sender: { mainFrame: senderFrame } }
    ]) {
      expect(await invoke('configure', local, other)).toEqual({ ok: false, message: 'Request refused.' })
    }
    mocks.encrypted = false
    expect(await invoke('configure', cloud)).toMatchObject({ ok: false })
    expect(await invoke('configure', { ...local, model: mocks.key })).toMatchObject({ ok: false })
    expect(await invoke('status')).toMatchObject({ value: { provider: 'off' } })
    expect(call).not.toHaveBeenCalled()
  })

  it('keeps credentials outside the bridge and backups, forgets on request', async () => {
    expect(await invoke('configure', cloud)).toEqual({
      ok: true,
      value: { provider: 'openai', model: cloud.model, canTranscribe: true, hasKey: true }
    })
    expect(readFileSync(config(), 'utf8')).not.toContain(mocks.key)
    install()
    expect(await invoke('status')).toMatchObject({ value: { hasKey: true } })
    expect(await invoke('configure', { provider: 'off', model: '', forgetKey: true })).toMatchObject({ value: { hasKey: false } })
    install()
    expect(await invoke('status')).toMatchObject({ value: { hasKey: false, provider: 'off' } })
    expect(call).not.toHaveBeenCalled()
  })

  it('sends only local traffic to the fixed Ollama endpoint and cleans up bad annotations', async () => {
    await invoke('configure', cloud)
    expect(await invoke('configure', { ...local, model: 'fake:cloud' })).toMatchObject({ ok: false })
    await invoke('configure', local)
    const reply = { text: 'Needs context', annotations: [mark, { ...mark, image: 3 }, { ...mark, y: 4 }, { ...mark, x: -1 }] }
    call.mockResolvedValueOnce(Response.json({ capabilities: ['completion', 'vision'] }))
    call.mockResolvedValueOnce(Response.json({ message: { content: JSON.stringify(reply) } }))
    expect(await invoke('ask', ask)).toEqual({ ok: true, value: { text: reply.text, annotations: [mark] } })
    expect(call).toHaveBeenCalledWith(
      'http://127.0.0.1:11434/api/chat',
      expect.objectContaining({
        redirect: 'error',
        headers: { 'Content-Type': 'application/json' }
      })
    )
    const body = JSON.parse(String(call.mock.calls[1]?.[1]?.body))
    expect(body.messages[1].images).toEqual(['AAAA'])
    expect(await invoke('transcribe', recording)).toMatchObject({ ok: false })
    expect(call).toHaveBeenCalledTimes(2)
  })

  it('checks local model metadata before submitting evidence or disclosing an image', async () => {
    await invoke('configure', local)
    for (const info of [{ capabilities: ['completion'] }, { capabilities: ['vision'], remote_host: 'remote' }]) {
      call.mockResolvedValueOnce(Response.json(info))
      expect(await invoke('ask', ask)).toMatchObject({ ok: false })
    }
    expect(call).toHaveBeenCalledTimes(2)
    for (const [url, init] of call.mock.calls) {
      expect(url).toBe('http://127.0.0.1:11434/api/show')
      expect(JSON.parse(String(init?.body))).toEqual({ model: local.model })
    }
  })

  it('checks model availability without sending prompts or audio', async () => {
    expect(await invoke('probe')).toMatchObject({ ok: false })
    await invoke('configure', cloud)
    call.mockResolvedValueOnce(Response.json({ id: cloud.model }))
    expect(await invoke('probe')).toMatchObject({ ok: true })
    expect(call).toHaveBeenCalledWith(
      'https://api.openai.com/v1/models/' + cloud.model,
      expect.objectContaining({
        method: 'GET',
        body: undefined,
        redirect: 'error'
      })
    )
  })

  it('uses the Responses API with no storage, no tools, no marks on missing images', async () => {
    await invoke('configure', cloud)
    const reply = { text: 'Needs context', annotations: [mark] }
    call.mockResolvedValueOnce(
      Response.json({
        status: 'completed',
        output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify(reply) }] }]
      })
    )
    expect(await invoke('ask', { ...ask, images: [] })).toEqual({ ok: true, value: { text: reply.text, annotations: [] } })
    expect(call).toHaveBeenCalledWith('https://api.openai.com/v1/responses', expect.objectContaining({ redirect: 'error' }))
    const body = JSON.parse(String(call.mock.calls[0]?.[1]?.body))
    expect(body.store).toBe(false)
    expect(body.tools).toBeUndefined()
    expect(body.text.format.strict).toBe(true)
  })

  it('rejects duplicate and conflicting requests until the current one settles', async () => {
    await invoke('configure', cloud)
    let resolve!: (r: Response) => void
    const delayed = new Promise<Response>((done) => {
      resolve = done
    })
    call.mockReturnValueOnce(delayed)
    const first = invoke('ask', ask)
    expect(await invoke('ask', ask)).toMatchObject({ ok: false })
    expect(await invoke('configure', local)).toMatchObject({ ok: false })
    expect(await invoke('status')).toMatchObject({ value: { provider: 'openai' } })
    resolve(Response.json({ status: 'incomplete', output: [] }))
    expect(await first).toMatchObject({ ok: false })
    expect(call).toHaveBeenCalledTimes(1)
    expect(await invoke('configure', local)).toMatchObject({ ok: true })
  })

  it('rejects large or malformed model responses', async () => {
    await invoke('configure', cloud)
    for (const text of ['bad data', 'x'.repeat(513 * 1024)]) {
      call.mockResolvedValueOnce(
        Response.json({ status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text }] }] })
      )
      expect(await invoke('ask', ask)).toMatchObject({ ok: false })
    }
  })

  it('prevents URLs, unsupported formats and excessive inputs before sending', async () => {
    await invoke('configure', cloud)
    for (const images of [
      ['https://example.invalid/test.png'],
      ['data:image/svg+xml;base64,AAAA'],
      Array(3).fill(ask.images[0])
    ]) {
      expect(await invoke('ask', { ...ask, images })).toMatchObject({ ok: false })
    }
    expect(await invoke('ask', { ...ask, question: 'x'.repeat(12_001) })).toMatchObject({ ok: false })
    expect(await invoke('transcribe', { ...recording, mime: 'text/html' })).toMatchObject({ ok: false })
    expect(call).not.toHaveBeenCalled()
  })

  it('uses one request per recording and keeps raw provider errors out of the page', async () => {
    await invoke('configure', cloud)
    call.mockResolvedValueOnce(Response.json({ text: '  Sample transcript.  ' }))
    expect(await invoke('transcribe', recording)).toEqual({ ok: true, value: 'Sample transcript.' })
    expect(call).toHaveBeenCalledTimes(1)
    expect(call).toHaveBeenCalledWith(
      'https://api.openai.com/v1/audio/transcriptions',
      expect.objectContaining({
        body: expect.any(FormData),
        redirect: 'error'
      })
    )
    call.mockResolvedValueOnce(new Response(mocks.key, { status: 400 }))
    expect(JSON.stringify(await invoke('ask', ask))).not.toContain(mocks.key)
    call.mockRejectedValueOnce(new Error(mocks.key))
    expect(JSON.stringify(await invoke('ask', ask))).not.toContain(mocks.key)
  })
})
