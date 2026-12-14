import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// Exercise real transcript parsing and routing without recording audio,
// capturing a browser, contacting an AI provider or writing to the journal.
const { state, send, listen, enabled, capture, status } = vi.hoisted(() => ({
  state: {
    lane: 'ask',
    link: '',
    busy: '',
    draft: '',
    images: [] as string[],
    flow: '',
    warning: '',
    screen: 'home'
  },
  send: vi.fn(),
  listen: vi.fn(),
  enabled: vi.fn(),
  capture: vi.fn(),
  status: vi.fn()
}))

vi.mock('../../src/renderer/src/q/coach', () => ({ send, issue: (e: Error) => e.message }))
vi.mock('../../src/renderer/src/q/memory', () => ({
  q: () => state,
  patch: (p: Partial<typeof state>) => Object.assign(state, p)
}))
vi.mock('../../src/renderer/src/q/activation', () => ({ requestListen: listen, voiceOnOpen: enabled }))
vi.mock('../../src/renderer/src/q/QProvider', () => ({ getStatus: status }))

const { handleSpeech } = await vi.importActual<{
  handleSpeech: (raw: string) => Promise<void>
}>('../../src/renderer/src/q/speech')

let now = Date.UTC(2026, 11, 12)
const page = { ok: true, pageOnly: true, dataUrl: 'data:image/png;base64,example' }
beforeEach(() => {
  vi.resetAllMocks()
  vi.useFakeTimers({ now: (now += 120000) })
  vi.stubGlobal('window', { tn: { qChart: capture }, setTimeout })
  vi.stubGlobal('document', { hidden: false, getElementById: (id: string) => (id === 'q-input' ? {} : null) })
  Object.assign(state, { lane: 'ask', link: '', busy: '', draft: '', images: [], flow: '', warning: '', screen: 'home' })
  enabled.mockReturnValue(true)
  status.mockResolvedValue({ provider: 'ollama' })
  capture.mockResolvedValue(page)
})

afterEach(() => {
  vi.clearAllTimers()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('Q voice logging', () => {
  it('prompts once for details, then saves the normalized reply with the original transcript', async () => {
    state.link = 'old-entry'
    await handleSpeech('Hey Q, log a trade.')
    expect(state).toMatchObject({ lane: 'log', link: '', draft: '' })
    expect(state.warning).toMatch(/market/i)
    expect(send).not.toHaveBeenCalled()
    vi.advanceTimersByTime(450)
    expect(listen).toHaveBeenCalledOnce()
    const raw = 'M E S long at nine thirty on an F V G'
    await handleSpeech(raw)
    expect(send).toHaveBeenCalledExactlyOnceWith({ lane: 'log', body: 'MES long at 9:30 on an FVG', raw })
  })
  it('never loops on a second empty log command', async () => {
    await handleSpeech('log a trade')
    vi.advanceTimersByTime(500)
    await handleSpeech('log a trade')
    vi.advanceTimersByTime(500)
    expect(listen).toHaveBeenCalledOnce()
    expect(send).not.toHaveBeenCalled()
  })
  it.each(['disabled', 'hidden', 'left home', 'started typing'])('does not reopen the mic if %s', async (why) => {
    enabled.mockReturnValue(why !== 'disabled')
    await handleSpeech('Q log this trade')
    if (why === 'hidden') vi.stubGlobal('document', { hidden: true })
    if (why === 'left home') state.screen = 'settings'
    if (why === 'started typing') state.draft = 'I will type it'
    vi.advanceTimersByTime(1000)
    expect(listen).not.toHaveBeenCalled()
    expect(send).not.toHaveBeenCalled()
  })
  it('routes an explicit one-shot command once without changing a loss into a gain', async () => {
    const raw = 'Q, log trade -2R, short M N Q'
    await handleSpeech(raw)
    expect(send).toHaveBeenCalledExactlyOnceWith({ lane: 'log', body: '-2R, short MNQ', raw })
    expect(listen).not.toHaveBeenCalled()
  })
  it.each(['MES long', 'Log a trade MES long or short', 'Log trade NQ short at 942', 'Log a trade MES long and ES long'])(
    'keeps uncertain speech editable: %s',
    async (raw) => {
      state.link = 'previous'
      await handleSpeech(raw)
      expect(send).not.toHaveBeenCalled()
      expect(state).toMatchObject({ lane: 'log', link: '' })
      expect(state.warning).toMatch(/check/i)
      expect(state.draft).not.toBe('')
    }
  )
  it('links a clear answer to a pending journal question', async () => {
    state.lane = 'followup'
    state.link = 'trade1'
    const raw = 'My stop was below the low'
    await handleSpeech(raw)
    expect(send).toHaveBeenCalledExactlyOnceWith({ lane: 'followup', body: raw, raw })
    expect(state.link).toBe('trade1')
  })
  it.each(['What was my MES win rate?', 'Explain this order block', 'I might go short on MNQ'])(
    'keeps follow-up questions and hypothetical plans out of saved notes: %s',
    async (raw) => {
      state.lane = 'followup'
      state.link = 'trade1'
      await handleSpeech(raw)
      expect(send).toHaveBeenCalledExactlyOnceWith({ lane: 'ask', body: raw, raw })
    }
  )
  it.each(['   ', '[BLANK_AUDIO]', 'Thank you for watching.'])('does not send empty or noisy input: %s', async (raw) => {
    await handleSpeech(raw)
    expect(send).not.toHaveBeenCalled()
    expect(state.warning).not.toBe('')
    expect(state.draft).toBe('')
  })
  it('leaves an in-flight request untouched', async () => {
    state.busy = 'Saving'
    await handleSpeech('Q log a trade long MES')
    expect(send).not.toHaveBeenCalled()
    expect(state).toMatchObject({ busy: 'Saving', draft: '', lane: 'ask' })
  })
})

describe('Speech with existing drafts and charts', () => {
  it.each([{ draft: 'Unsent thought' }, { flow: 'Candle review' }, { images: ['prior screenshot'] }, { lane: 'remember' }])(
    'requires review before combining a command with %o',
    async (existing) => {
      Object.assign(state, existing)
      const before = { ...state }
      const raw = 'Analyze this chart'
      await handleSpeech(raw)
      expect(send).not.toHaveBeenCalled()
      expect(capture).not.toHaveBeenCalled()
      expect(state).toMatchObject({
        ...before,
        draft: [before.draft, raw].filter(Boolean).join(' '),
        warning: expect.stringMatching(/transcript/i)
      })
    }
  )
  it('sends a page-only screenshot directly to the local provider after clearing busy state', async () => {
    const raw = 'Review my TradingView chart'
    send.mockImplementation(() => expect(state).toMatchObject({ busy: '', lane: 'ask', images: [page.dataUrl] }))
    await handleSpeech(raw)
    expect(capture).toHaveBeenCalledOnce()
    expect(status).toHaveBeenCalledOnce()
    expect(send).toHaveBeenCalledExactlyOnceWith({ lane: 'ask', body: raw, raw })
  })
  it.each(['openai', 'off'])('keeps the chart local for preview when provider is %s', async (provider) => {
    status.mockResolvedValue({ provider })
    const raw = 'Check this chart'
    await handleSpeech(raw)
    expect(state).toMatchObject({ draft: raw, images: [page.dataUrl], busy: '' })
    expect(state.warning).toMatch(provider === 'off' ? /model/i : /preview/i)
    expect(send).not.toHaveBeenCalled()
  })
  it('requires review of full browser captures even with local AI', async () => {
    capture.mockResolvedValue({ ...page, pageOnly: false })
    await handleSpeech('Look at my chart')
    expect(state).toMatchObject({ images: [page.dataUrl], busy: '' })
    expect(state.warning).toMatch(/preview/i)
    expect(send).not.toHaveBeenCalled()
  })
  it.each(['unavailable', 'rejected'])('retains the request when chart capture is %s', async (refusal) => {
    const raw = 'Analyze the chart'
    if (refusal === 'unavailable') capture.mockResolvedValue({ ok: false, message: 'Chart unavailable' })
    else capture.mockRejectedValue(new Error('Chart unavailable'))
    await handleSpeech(raw)
    expect(state).toMatchObject({ draft: raw, busy: '', images: [], warning: 'Chart unavailable' })
    expect(send).not.toHaveBeenCalled()
  })
})

describe('Changing your mind after a log cue', () => {
  it('asks a question verbatim without adding a synthetic log command', async () => {
    await handleSpeech('Q log a trade')
    vi.advanceTimersByTime(500)
    const raw = 'What is my win rate?'
    await handleSpeech(raw)
    expect(send).toHaveBeenCalledExactlyOnceWith({ lane: 'ask', body: raw, raw })
    expect(capture).not.toHaveBeenCalled()
  })

  it.each(['Look at my chart', 'Mark up my chart with FVG', 'Read my MES chart', 'Scan the NQ chart'])(
    'handles a chart command instead of writing a trade: %s',
    async (raw) => {
      await handleSpeech('Q log a trade')
      vi.advanceTimersByTime(500)
      await handleSpeech(raw)
      expect(send).toHaveBeenCalledExactlyOnceWith({ lane: 'ask', body: raw, raw })
      expect(capture).toHaveBeenCalledOnce()
    }
  )

  it.each(['Mark up my chart with FVG', 'Read my MES chart'])('keeps chart commands out of follow-up notes: %s', async (raw) => {
    state.lane = 'followup'
    state.link = 'prior-trade'
    await handleSpeech(raw)
    expect(send).toHaveBeenCalledExactlyOnceWith({ lane: 'ask', body: raw, raw })
    expect(capture).toHaveBeenCalledOnce()
  })
})
