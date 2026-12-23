/** Offline IPC tests. No Electron window, real credential, local model or network needed. */
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Q_CHANNEL, Q_CLOUD_SETTING } from '@shared/qAi'
import { installQAi } from '../../src/main/qAi'
import { checkCopy, finishForgettingKey, listCopies, makeCopy } from '../../src/main/store/upgradeCopy'

type Listener = (event: unknown, input?: unknown) => Promise<unknown>
const mocks = vi.hoisted(() => ({
  root: '',
  encrypted: true,
  key: 'sk-' + 'test_credential_1234',
  /** What Windows says when the setup is opened: '' when it opened. */
  opening: '',
  handlers: new Map<string, Listener>()
}))
vi.mock('electron', () => ({
  ipcMain: { handle: (channel: string, listener: Listener) => mocks.handlers.set(channel, listener) },
  app: { getPath: () => mocks.root },
  shell: { openPath: async () => mocks.opening },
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
  // The OpenAI path is kept behind the developer setting, off by default (no API key). These tests
  // cover that path, so they run with the setting on; the default is checked in its own block below.
  vi.stubEnv(Q_CLOUD_SETTING, '1')
  install()
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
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
      value: { provider: 'openai', model: cloud.model, canTranscribe: true, hasKey: true, cloud: true, storedKey: true }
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

  it('gives a local model that says nothing up after a while, so that Q can answer by itself', async () => {
    const limits = vi.spyOn(AbortSignal, 'timeout')
    await invoke('configure', local)
    limits.mockReturnValueOnce(new AbortController().signal).mockReturnValueOnce(AbortSignal.abort())
    call.mockResolvedValueOnce(Response.json({ capabilities: ['completion'] })).mockRejectedValueOnce(new DOMException('late', 'TimeoutError'))
    expect(await invoke('ask', { ...ask, images: [] })).toEqual({ ok: false, message: expect.stringContaining('timed out') })
    expect(limits.mock.calls).toEqual([[4_000], [75_000]])
    // And the next question is taken.
    limits.mockRestore()
    call.mockResolvedValueOnce(Response.json({ capabilities: ['completion'] }))
    call.mockResolvedValueOnce(Response.json({ message: { content: '{"text":"Here again","annotations":[]}' } }))
    expect(await invoke('ask', { ...ask, images: [] })).toMatchObject({ ok: true })
  })

  it('refuses a cloud model from the saved settings before contacting Ollama', async () => {
    writeFileSync(config(), JSON.stringify({ ...local, model: 'server:Cloud', encrypted: '' }))
    install()
    expect(await invoke('probe')).toMatchObject({ ok: false })
    expect(await invoke('ask', ask)).toMatchObject({ ok: false })
    expect(call).not.toHaveBeenCalled()
  })

  it('blocks remote and unverified models before sending any text or chart evidence', async () => {
    await invoke('configure', local)
    const blocked = [
      { remote_host: 'remote' },
      { remote_model: 'remote' },
      { cloud: true },
      { model: 'remote:Cloud' },
      { name: 'CLOUD-large' },
      { capabilities: ['completion', 'vision', 'Cloud-hosted'] },
      { error: 'private diagnostic' },
      { capabilities: [] },
      { capabilities: undefined }
    ]
    for (const metadata of blocked) {
      for (const images of [[], ask.images]) {
        call.mockResolvedValueOnce(Response.json({ capabilities: ['completion', 'vision'], ...metadata }))
        expect(await invoke('ask', { ...ask, images })).toMatchObject({ ok: false })
      }
    }
    expect(call).toHaveBeenCalledTimes(2 * blocked.length)
    for (const [url, init] of call.mock.calls) {
      expect(url).toBe('http://127.0.0.1:11434/api/show')
      expect(JSON.parse(String(init?.body))).toEqual({ model: local.model })
    }
  })

  it('rechecks vision after a probe and allows text-only chat without forwarding the chart', async () => {
    await invoke('configure', local)
    call.mockResolvedValueOnce(Response.json({ capabilities: ['completion', 'vision'] }))
    expect(await invoke('probe')).toMatchObject({ ok: true })
    const textOnly = { model: local.model, cloud: false, capabilities: ['completion'] }
    call.mockResolvedValueOnce(Response.json(textOnly))
    expect(await invoke('ask', ask)).toMatchObject({ ok: false, message: expect.stringContaining('vision') })
    expect(call).toHaveBeenCalledTimes(2)
    expect(call.mock.calls[1]?.[0]).toBe('http://127.0.0.1:11434/api/show')
    expect(JSON.parse(String(call.mock.calls[1]?.[1]?.body))).toEqual({ model: local.model })
    call.mockResolvedValueOnce(Response.json(textOnly))
    call.mockResolvedValueOnce(Response.json({ message: { content: '{"text":"Text only","annotations":[]}' } }))
    expect(await invoke('ask', { ...ask, images: [] })).toMatchObject({ ok: true })
    expect(call.mock.calls[3]?.[0]).toBe('http://127.0.0.1:11434/api/chat')
    expect(JSON.parse(String(call.mock.calls[3]?.[1]?.body)).messages[1].images).toEqual([])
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

describe('No API key: the developer setting off, as everyone has it', () => {
  beforeEach(() => {
    vi.stubEnv(Q_CLOUD_SETTING, '')
    install()
  })

  it('offers no cloud engine and takes no key', async () => {
    expect(await invoke('status')).toEqual({ ok: true, value: { provider: 'off', model: '', hasKey: false, canTranscribe: false, cloud: false, storedKey: false } })
    for (const settings of [cloud, { ...cloud, key: undefined }, { provider: 'off', model: '', key: mocks.key }, { ...local, key: mocks.key }]) {
      expect(await invoke('configure', settings), JSON.stringify(settings)).toEqual({ ok: false, message: expect.stringContaining('no API key') })
    }
    expect(() => readFileSync(config(), 'utf8')).toThrow()
    expect(call).not.toHaveBeenCalled()
  })

  it('reads an OpenAI engine saved earlier as the built-in one, and never calls OpenAI', async () => {
    writeFileSync(config(), JSON.stringify({ provider: 'openai', model: cloud.model, encrypted: Buffer.from('opaque bytes').toString('base64') }))
    install()
    // The key is still there (encrypted), and Q says so, so it can be removed; it is never used.
    expect(await invoke('status')).toEqual({ ok: true, value: { provider: 'off', model: '', hasKey: false, canTranscribe: false, cloud: false, storedKey: true } })
    expect(await invoke('ask', ask)).toMatchObject({ ok: false })
    expect(await invoke('transcribe', recording)).toMatchObject({ ok: false, message: expect.stringContaining('no API key') })
    expect(await invoke('probe')).toMatchObject({ ok: false })
    expect(call).not.toHaveBeenCalled()
  })

  it('drops a key an earlier version left on any save, and removes it on request with the engine kept', async () => {
    const leftover = (provider: string, model: string) => {
      writeFileSync(config(), JSON.stringify({ provider, model, encrypted: Buffer.from('opaque bytes').toString('base64') }))
      install()
    }
    const stored = () => JSON.parse(readFileSync(config(), 'utf8')) as { provider: string; model: string; encrypted: string }
    // Picking an engine: Built-in or Ollama, the key goes.
    leftover('openai', cloud.model)
    expect(await invoke('configure', local)).toMatchObject({ ok: true, value: { provider: 'ollama', storedKey: false } })
    expect(stored()).toEqual({ provider: 'ollama', model: local.model, encrypted: '' })
    leftover('openai', cloud.model)
    expect(await invoke('configure', { provider: 'off', model: '' })).toMatchObject({ ok: true, value: { provider: 'off', storedKey: false } })
    expect(stored()).toEqual({ provider: 'off', model: '', encrypted: '' })
    // "Remove it" in Q settings: the engine he has stays, the key goes.
    leftover('ollama', local.model)
    expect(await invoke('status')).toMatchObject({ value: { provider: 'ollama', storedKey: true, hasKey: false } })
    expect(await invoke('configure', { provider: 'ollama', model: local.model, forgetKey: true })).toMatchObject({ ok: true, value: { provider: 'ollama', storedKey: false } })
    expect(stored()).toEqual({ provider: 'ollama', model: local.model, encrypted: '' })
    install()
    expect(await invoke('status')).toMatchObject({ value: { storedKey: false } })
    expect(call).not.toHaveBeenCalled()
  })

  it('still runs a local Ollama model, on this PC only', async () => {
    expect(await invoke('configure', local)).toEqual({ ok: true, value: { provider: 'ollama', model: local.model, hasKey: false, canTranscribe: false, cloud: false, storedKey: false } })
    const reply = { text: 'Local answer', annotations: [] }
    call.mockResolvedValueOnce(Response.json({ capabilities: ['completion', 'vision'] }))
    call.mockResolvedValueOnce(Response.json({ message: { content: JSON.stringify(reply) } }))
    expect(await invoke('ask', ask)).toEqual({ ok: true, value: reply })
    for (const [url] of call.mock.calls) expect(String(url)).toMatch(/^http:\/\/127\.0\.0\.1:11434\//)
  })
})

describe('the AI on this PC finds itself', () => {
  const COMPLETE = ['completion']
  const SEES = ['completion', 'vision']
  /** What is installed: name to what it can do. `null`: nothing answers at all. */
  let installed: Array<{ name: string; capabilities?: string[]; [more: string]: unknown }> | null
  const asked = () => call.mock.calls.map(([url, init]) => String(url).replace('http://127.0.0.1:11434/api/', '') + (init?.body ? ' ' + String((JSON.parse(String(init.body)) as { model: string }).model) : ''))
  const stored = () => (existsSync(config()) ? (JSON.parse(readFileSync(config(), 'utf8')) as unknown) : null)
  const off = { provider: 'off', model: '', hasKey: false, canTranscribe: false, cloud: false, storedKey: false }
  beforeEach(() => {
    vi.stubEnv(Q_CLOUD_SETTING, '')
    installed = null
    call.mockImplementation(async (input, init) => {
      if (!installed) throw new TypeError('fetch failed')
      const path = String(input).split('/api/')[1]
      if (path === 'tags') return Response.json({ models: installed.map(({ capabilities: _, ...model }) => model) })
      const named = (JSON.parse(String(init?.body)) as { model: string }).model
      const model = installed.find((each) => each.name === named)
      if (!model) return new Response('', { status: 404 })
      if (path === 'show') return Response.json({ capabilities: model.capabilities })
      return Response.json({ message: { content: '{"text":"From ' + named + '","annotations":[]}' } })
    })
    install()
  })

  it('when a question needs it: the one that sees pictures first, none in a cloud, and nothing is written down', async () => {
    installed = [
      { name: 'big:cloud', capabilities: SEES },
      { name: 'passed-on:1', capabilities: SEES, remote_host: 'https://elsewhere.invalid' },
      { name: 'index:1', capabilities: ['embedding'] },
      { name: 'reads:1', capabilities: COMPLETE },
      { name: 'sees:2', capabilities: SEES },
      { name: 'sees:1', capabilities: SEES }
    ]
    expect(await invoke('status')).toEqual({ ok: true, value: off })
    expect(call).not.toHaveBeenCalled()
    expect(await invoke('find')).toEqual({ ok: true, value: { ...off, provider: 'ollama', model: 'sees:2' } })
    expect(asked()).toEqual(['tags', 'show index:1', 'show reads:1', 'show sees:2'])
    expect(await invoke('ask', ask)).toMatchObject({ ok: true, value: { text: 'From sees:2' } })
    // Known from here on: the next question looks for nothing.
    call.mockClear()
    expect(await invoke('find')).toMatchObject({ value: { model: 'sees:2' } })
    expect(call).not.toHaveBeenCalled()
    expect(stored()).toBeNull()
    // Only words to go by when there is no other.
    installed = installed.slice(0, 4)
    expect(await invoke('local')).toEqual({ ok: true, value: { on: true, model: 'reads:1', sees: false, stopped: false, setup: false } })
  })

  it('nothing there: Q answers by itself at once, and does not ask the PC again at every question', async () => {
    const clock = vi.spyOn(Date, 'now').mockReturnValue(1_000_000)
    for (let i = 0; i < 3; i++) expect(await invoke('find')).toEqual({ ok: true, value: off })
    expect(asked()).toEqual(['tags'])
    // He put one there: Q settings shows it at once, a question sees it after a while.
    installed = [{ name: 'sees:1', capabilities: SEES }]
    expect(await invoke('find')).toMatchObject({ value: { provider: 'off' } })
    clock.mockReturnValue(1_000_000 + 600_001)
    expect(await invoke('find')).toMatchObject({ value: { provider: 'ollama', model: 'sees:1' } })
    installed = null
    expect(await invoke('local')).toEqual({ ok: true, value: { on: true, model: '', sees: false, stopped: false, setup: false } })
    clock.mockRestore()
  })

  it('once he has opened its setup, the first question after it is done finds it', async () => {
    const clock = vi.spyOn(Date, 'now').mockReturnValue(1_000_000)
    expect(await invoke('local')).toMatchObject({ value: { on: true, model: '' } })
    mocks.opening = 'Failed to open path'
    expect(await invoke('setUp')).toMatchObject({ ok: false, message: expect.stringContaining('Start menu') })
    mocks.opening = ''
    installed = [{ name: 'sees:1', capabilities: SEES }]
    expect(await invoke('find')).toMatchObject({ value: { provider: 'off' } })
    installed = null
    expect(await invoke('setUp')).toMatchObject({ ok: true })
    for (let i = 0; i < 2; i++) expect(await invoke('find')).toMatchObject({ value: { provider: 'off' } })
    installed = [{ name: 'sees:1', capabilities: SEES }]
    expect(await invoke('find')).toMatchObject({ value: { provider: 'ollama', model: 'sees:1' } })
    clock.mockRestore()
  })

  it('the one he set up is used while it is installed, whatever else there is; gone, the best one is', async () => {
    writeFileSync(config(), JSON.stringify({ provider: 'ollama', model: 'small:1b', encrypted: '' }))
    install()
    installed = [{ name: 'sees:9', capabilities: SEES }, { name: 'small:1b', capabilities: COMPLETE }]
    expect(await invoke('find')).toMatchObject({ value: { provider: 'ollama', model: 'small:1b' } })
    installed = [{ name: 'sees:9', capabilities: SEES }]
    expect(await invoke('ask', { ...ask, images: [] })).toMatchObject({ ok: false })
    // It failed him, so the next question looks again.
    expect(await invoke('find')).toMatchObject({ value: { provider: 'ollama', model: 'sees:9' } })
    expect(await invoke('ask', { ...ask, images: [] })).toMatchObject({ ok: true, value: { text: 'From sees:9' } })
    expect(stored()).toEqual({ provider: 'ollama', model: 'small:1b', encrypted: '' })
    // Its program is closed: Q settings says that, not that he never had one.
    installed = null
    expect(await invoke('local')).toMatchObject({ value: { on: true, model: '', stopped: true } })
  })

  it('off stays off: nothing is looked for, after a restart too, until he turns it on again', async () => {
    installed = [{ name: 'sees:1', capabilities: SEES }]
    expect(await invoke('local', false)).toEqual({ ok: true, value: { on: false, model: '', sees: false, stopped: false, setup: false } })
    expect(stored()).toEqual({ provider: 'off', model: '', encrypted: '' })
    for (let i = 0; i < 2; i++) {
      expect(await invoke('find')).toEqual({ ok: true, value: off })
      expect(await invoke('local')).toMatchObject({ value: { on: false, model: '' } })
      expect(await invoke('ask', ask)).toMatchObject({ ok: false })
      install()
    }
    expect(call).not.toHaveBeenCalled()
    // On: in the file as an older version and the setup program read it, the same three words.
    expect(await invoke('local', true)).toEqual({ ok: true, value: { on: true, model: 'sees:1', sees: true, stopped: false, setup: false } })
    expect(stored()).toEqual({ provider: 'ollama', model: 'sees:1', encrypted: '' })
    // On with nothing there is no file: Q goes on looking when a question needs it.
    installed = null
    expect(await invoke('local', false)).toMatchObject({ ok: true })
    expect(await invoke('local', true)).toMatchObject({ value: { on: true, model: '' } })
    expect(stored()).toBeNull()
  })

  it('a file that cannot be read, or one with OpenAI in it, never makes Q look; turning it on takes the old key away', async () => {
    installed = [{ name: 'sees:1', capabilities: SEES }]
    for (const file of ['bad config', JSON.stringify({ provider: 'openai', model: cloud.model, encrypted: 'b3BhcXVl' })]) {
      writeFileSync(config(), file)
      install()
      expect(await invoke('find')).toMatchObject({ value: { provider: 'off' } })
      expect(await invoke('local')).toMatchObject({ value: { on: false } })
      expect(call).not.toHaveBeenCalled()
      expect(readFileSync(config(), 'utf8')).toBe(file)
    }
    expect(await invoke('local', true)).toMatchObject({ value: { on: true, model: 'sees:1' } })
    expect(await invoke('status')).toEqual({ ok: true, value: { ...off, provider: 'ollama', model: 'sees:1' } })
    expect(stored()).toEqual({ provider: 'ollama', model: 'sees:1', encrypted: '' })
  })

  it('turned off while it is answering, its answer is not taken', async () => {
    installed = [{ name: 'sees:1', capabilities: SEES }]
    await invoke('find')
    let resolve!: (response: Response) => void
    const slow = new Promise<Response>((done) => (resolve = done))
    call.mockImplementation(async (input) => (String(input).endsWith('/chat') ? slow : Response.json({ capabilities: SEES })))
    const answer = invoke('ask', ask)
    // The next question can still be told what there is.
    expect(await invoke('find')).toMatchObject({ value: { model: 'sees:1' } })
    expect(await invoke('local', false)).toMatchObject({ value: { on: false } })
    resolve(Response.json({ message: { content: '{"text":"Too late","annotations":[]}' } }))
    expect(await answer).toEqual({ ok: false, message: 'The local AI was turned off.' })
  })
})

describe('a removed key and the copies of the profile', () => {
  const saved = JSON.stringify({ provider: 'openai', model: 'gpt-4.1-mini', encrypted: Buffer.from('made-up encrypted key').toString('base64') })
  const inCopies = () => listCopies(mocks.root).map((copy) => JSON.parse(readFileSync(join(copy.dir, 'q-provider.json'), 'utf8')) as unknown)

  it('no copy still holds it, and each copy can still be put back', async () => {
    vi.stubEnv(Q_CLOUD_SETTING, '')
    writeFileSync(config(), saved, { mode: 0o600 })
    for (const kind of ['upgrade', 'daily', 'before-restore'] as const) makeCopy({ profile: mocks.root, kind, from: '0.8.1', to: '1.0.0', now: Date.UTC(2026, 11, 14, 15) })
    install()
    expect(await invoke('status')).toMatchObject({ value: { storedKey: true } })
    expect(await invoke('configure', { provider: 'openai', model: 'gpt-4.1-mini', forgetKey: true })).toMatchObject({ ok: false })
    expect(inCopies()).toHaveLength(3)
    expect(await invoke('configure', { provider: 'off', model: '', forgetKey: true })).toMatchObject({ ok: true, value: { storedKey: false } })
    expect(inCopies()).toEqual(Array(3).fill({ provider: 'openai', model: 'gpt-4.1-mini', encrypted: '' }))
    for (const copy of listCopies(mocks.root)) expect(checkCopy(copy, true)).toBeNull()
  })

  it('one that could not be written then is done with the next day’s copy, but never while the key is still kept here', () => {
    writeFileSync(config(), saved, { mode: 0o600 })
    makeCopy({ profile: mocks.root, kind: 'upgrade', from: '0.8.1', to: '1.0.0', now: Date.UTC(2026, 11, 14, 15) })
    finishForgettingKey(mocks.root)
    expect(inCopies()).toEqual([JSON.parse(saved)])
    writeFileSync(config(), JSON.stringify({ provider: 'off', model: '', encrypted: '' }))
    finishForgettingKey(mocks.root)
    expect(inCopies()).toEqual([{ provider: 'openai', model: 'gpt-4.1-mini', encrypted: '' }])
  })
})
