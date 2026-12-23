/**
 * The spoken-reply channel as it really runs (qSpeak.ts not mocked), with no API key: a profile an
 * earlier version left, with an OpenAI engine and an encrypted key saved, and the developer setting
 * off, as everyone has it. A cloud voice chosen back then asks for another voice and sends nothing
 * anywhere; George, the local voice, speaks through this PC only. No window, credential or network.
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Q_CLOUD_SETTING } from '@shared/qAi'
import { Q_SPEAK } from '@shared/qSpeak'
import { installQAi } from '../../src/main/qAi'

type Listener = (event: unknown, input?: unknown) => Promise<unknown>
const mocks = vi.hoisted(() => ({ root: '', decrypted: 0, handlers: new Map<string, Listener>() }))
vi.mock('electron', () => ({
  ipcMain: { handle: (channel: string, listener: Listener) => mocks.handlers.set(channel, listener) },
  app: { getPath: () => mocks.root },
  safeStorage: {
    isAsyncEncryptionAvailable: async () => true,
    getSelectedStorageBackend: () => 'gnome_libsecret',
    encryptStringAsync: async () => Buffer.from('opaque bytes'),
    decryptStringAsync: async () => {
      mocks.decrypted++
      return { result: 'sk-' + 'made_up_credential_1234' }
    }
  }
}))

const senderFrame = { url: 'file:///index.html' }
const event = { sender: { mainFrame: senderFrame }, senderFrame }
const call = vi.fn<typeof fetch>()
const speak = (voice: string) => mocks.handlers.get(Q_SPEAK)!(event, { voice, text: 'Your last two trades were losses.' })

beforeEach(() => {
  mocks.root = mkdtempSync(join(tmpdir(), 'q-speak-'))
  mocks.decrypted = 0
  vi.stubGlobal('fetch', call.mockReset())
  vi.stubEnv(Q_CLOUD_SETTING, '')
  writeFileSync(join(mocks.root, 'q-provider.json'), JSON.stringify({ provider: 'openai', model: 'gpt-4.1-mini', encrypted: Buffer.from('opaque bytes').toString('base64') }))
  installQAi({ window: { webContents: event.sender } as unknown as Electron.BrowserWindow, isTrustedFrameUrl: (url) => url === 'file:///index.html' })
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  rmSync(mocks.root, { recursive: true, force: true })
})

describe('a spoken reply with a key an earlier version left, and no API key in use', () => {
  it('a cloud voice asks for another voice: no request is made and the key is never unlocked', async () => {
    for (const voice of ['fable', 'onyx', 'echo', 'ash', 'nova', 'uk:fable']) {
      expect(await speak(voice), voice).toEqual({ ok: false, message: expect.stringContaining(`Choose George or an installed ${process.platform === 'darwin' ? '' : 'Windows '}voice`) })
    }
    expect(call).not.toHaveBeenCalled()
    expect(mocks.decrypted).toBe(0)
  })

  it('George speaks through this PC only, with no key sent', async () => {
    call.mockResolvedValueOnce(new Response(new Uint8Array([1, 2, 3])))
    expect(await speak('bm_george')).toMatchObject({ ok: true })
    expect(call).toHaveBeenCalledTimes(1)
    const [url, init] = call.mock.calls[0]!
    expect(String(url)).toBe('http://127.0.0.1:8880/v1/audio/speech')
    expect(JSON.stringify(init?.headers)).not.toContain('Authorization')
    expect(mocks.decrypted).toBe(0)
  })
})
