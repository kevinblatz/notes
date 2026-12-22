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
  // Q never locks its box any more, so there is no request in flight to leave alone: `busy` is a picture
  // or a file on its way, and words said meanwhile wait beside it. This test asked for them to be dropped.
  it('keeps what he says while a picture is on its way to the box, beside it', async () => {
    state.busy = 'Reading chart'
    await handleSpeech('Q log a trade long MES')
    expect(send).not.toHaveBeenCalled()
    expect(state).toMatchObject({ busy: 'Reading chart', draft: 'Q log a trade long MES', lane: 'ask' })
    expect(state.warning).toMatch(/transcript/i)
  })
})

describe('What is heard because Q was opened, with no press on the mic', () => {
  const open = handleSpeech as (raw: string, opened: boolean) => Promise<void>
  it.each(['I’m in the kitchen', 'What time is dinner', 'yeah bro I went short at the open and got stopped out', 'Can you pass the salt', 'record high today on the S&P', 'I’ll be out in five minutes'])(
    'lets talk that was not for Q wait in the box: %s',
    async (raw) => {
      await open(raw, true)
      expect(send).not.toHaveBeenCalled()
      expect(state).toMatchObject({ draft: raw, lane: 'ask', warning: 'Review the transcript, then press Enter.' })
    }
  )
  it.each(['How was today', 'What is my win rate', 'Why did I lose today', 'Hey Q, what’s up', 'Explain order blocks', 'What happened between 9:30 and 10:15', 'Should I take this', 'What does the news say'])(
    'sends what he asks Q: %s',
    async (raw) => {
      await open(raw, true)
      expect(send).toHaveBeenCalledOnce()
    }
  )
  it.each([
    ['Log a trade, short MES at 7,104', 'log'],
    ['I took a short on MES', 'log'],
    ['I’m in', 'ask'],
    ['I’m passing', 'ask']
  ])('sends a trade and a decision he tells: %s', async (raw, lane) => {
    await open(raw, true)
    expect(send).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ lane, raw }))
  })
  it.each(['[BLANK_AUDIO]', 'Thank you for watching.', ' '])('says nothing about noise: %s', async (raw) => {
    await open(raw, true)
    expect(send).not.toHaveBeenCalled()
    expect(state).toMatchObject({ draft: '', warning: '' })
  })
  it('sends the same talk when he pressed the mic himself', async () => {
    await handleSpeech('What time is dinner')
    expect(send).toHaveBeenCalledOnce()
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
    expect(state.warning).toMatch(provider === 'off' ? /local AI/ : /preview/i)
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
