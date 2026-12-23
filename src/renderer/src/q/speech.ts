import { readDecision } from './research/decisions'
import { parseSpeech, saidToQ } from './capture/spoken'
import { send, issue } from './coach'
import { patch, q } from './memory'
import { requestListen, voiceOnOpen } from './activation'
import { getStatus } from './QProvider'

let awaitingDetailsUntil = 0
// Only run against a fresh, local transcription. If the user already has
// content in the composer we must never attach it to a new voice command.
// `opened`: heard because Q was opened, not because he pressed the mic. Then talk that was not for
// Q waits in the box, and noise is no news.
export async function handleSpeech(raw: string, opened = false) {
  const state = q()
  if (!raw.trim()) {
    if (!opened) patch({ warning: 'I didn’t catch that. Tap the mic to try again.' })
    return
  }
  // A picture on its way comes into the box too.
  if (state.busy || state.draft.trim() || state.images.length || state.flow || state.lane === 'remember') {
    patch({ draft: [state.draft, raw].filter(Boolean).join(' '), warning: 'Check the transcript before sending.' })
    return
  }
  const second = state.lane === 'log' && Date.now() < awaitingDetailsUntil
  awaitingDetailsUntil = 0
  const followup = state.lane === 'followup' && !!state.link
  let intent = parseSpeech(raw, followup)
  if (
    state.lane === 'log' &&
    intent.kind !== 'empty' &&
    intent.kind !== 'log' &&
    !/^(?:hey\s+)?(?:q[, ]+)?(?:log|save|record|journal)\b/i.test(raw.trim())
  ) {
    const details = parseSpeech('log a trade ' + raw, false)
    if (details.kind === 'log') intent = details
  }
  const decision = readDecision(raw)
  if (decision) intent = { kind: 'ask', body: intent.kind === 'ask' ? intent.body : raw }
  const { kind, body } = intent
  if (kind === 'empty') {
    if (!opened) patch({ warning: 'Nothing recorded. Tap the mic to try again.' })
    return
  }
  if (kind === 'log' && !body) {
    patch({ lane: 'log', link: '', warning: 'Tell me the market, long or short, and what you saw.' })
    if (!second && voiceOnOpen()) {
      awaitingDetailsUntil = Date.now() + 60000
      window.setTimeout(() => {
        const next = q()
        if (
          !document.hidden &&
          next.screen === 'home' &&
          next.lane === 'log' &&
          !next.draft &&
          !next.flow &&
          !next.images.length &&
          document.getElementById('q-input')
        )
          requestListen()
      }, 450)
    }
    return
  }
  if (kind === 'confirm') {
    patch({
      draft: body,
      lane: 'log',
      link: '',
      pendingVoice: { raw, draft: body, lane: 'log' },
      warning: 'Check the market, side and time before saving.'
    })
    return
  }
  if (kind === 'ask' && /^(?:cancel|forget (?:it|that)|never ?mind|don['’]?t log (?:it|that|this)|stop)[.! ]*$/i.test(body)) {
    patch({ draft: '', lane: 'ask', link: '', warning: 'Cancelled. No trade saved.' })
    return
  }
  patch({ draft: body, lane: kind, warning: '', pendingVoice: kind === 'ask' ? { raw, draft: body, lane: 'ask' } : undefined })
  if (opened && kind === 'ask' && !decision && !saidToQ(raw)) {
    patch({ warning: 'Review the transcript, then press Enter.' })
    return
  }
  if (
    kind === 'ask' &&
    /^(?:(?:can|could|would) you (?:please )?)?(?:look at|check|scan|read|review|analy[sz]e|capture|mark up) (?:this |my |the )?(?:(?:tradingview|mes|es|mnq|nq) ){0,2}chart\b/i.test(
      body
    )
  ) {
    patch({ busy: 'Checking chart' })
    try {
      const snap = await window.tn.qChart()
      if (!snap.ok) {
        patch({ warning: snap.message })
        return
      }
      patch({ images: [snap.dataUrl] })
      if (!snap.pageOnly) {
        patch({ warning: 'Full browser window captured. Check the preview before sending.' })
        return
      }
      const status = await getStatus(true)
      if (status.provider !== 'ollama') {
        patch({
          warning:
            status.provider === 'off'
              ? 'I can’t read this picture without the local AI. See Q settings → AI.'
              : 'Check this preview before sending it to OpenAI.'
        })
        return
      }
    } catch (error) {
      patch({ warning: issue(error) })
      return
    } finally {
      patch({ busy: '' })
    }
  }
  await send({ lane: kind, body, raw })
}
