import { playbackChoice, spokenIntro, type PlaybackChoice } from '@shared/qSpeak'

const STORAGE = 'q.speech.v1'
let current = 0
let cancel: (() => void) | undefined
let state = { playing: '', problem: '' }
const listeners = new Set<() => void>()

export function observeAudio(callback: () => void): () => void {
  listeners.add(callback)
  return () => {
    listeners.delete(callback)
  }
}

export function audioState() {
  return state
}

function setAudio(playing = '', problem = '') {
  state = { playing, problem }
  for (const listener of listeners) listener()
}

export function choice(): PlaybackChoice {
  try {
    return playbackChoice(JSON.parse(localStorage.getItem(STORAGE) ?? 'null'))
  } catch {
    return playbackChoice(null)
  }
}

export function saveChoice(next: PlaybackChoice): PlaybackChoice {
  stopSpeaking()
  const valid = playbackChoice(next)
  try {
    localStorage.setItem(STORAGE, JSON.stringify(valid))
  } catch {
    setAudio('', 'Could not save this voice preference on your device.')
  }
  return choice()
}

export function isSpeechEnabled() {
  return choice().enabled
}

export function stopSpeaking() {
  ++current
  cancel?.()
  cancel = undefined
  setAudio()
}

/** The voices Windows has on this PC: the natural ones first, then the English ones. */
export function installed(): SpeechSynthesisVoice[] {
  const weight = (voice: SpeechSynthesisVoice) =>
    (/^en/i.test(voice.lang) ? 0 : 10) + (/natural/i.test(voice.name) ? 0 : 5) + (/en[-_]GB/i.test(voice.lang) ? (/george/i.test(voice.name) ? 0 : 1) : 2)
  return (window.speechSynthesis?.getVoices() ?? [])
    .filter((v) => v.localService && v.voiceURI)
    .sort((a, b) => weight(a) - weight(b) || a.name.localeCompare(b.name))
}

export const audition =
  'Good morning. I’m Q. Your trade is logged. Would you like me to pull up the last time you took this setup?'

/** Windows tells its voices a moment after they are first asked for. */
function told(): Promise<SpeechSynthesisVoice[]> {
  const now = installed()
  if (now.length || !window.speechSynthesis) return Promise.resolve(now)
  return new Promise((resolve) => {
    const done = () => {
      window.clearTimeout(timer)
      window.speechSynthesis.removeEventListener('voiceschanged', done)
      resolve(installed())
    }
    const timer = window.setTimeout(done, 1_500)
    window.speechSynthesis.addEventListener('voiceschanged', done)
  })
}

/** In his voice, or while that one is not on this PC in the first one that is. */
async function sayLocally(uri: string, text: string, rate: number, token: number): Promise<void> {
  const voices = await told()
  if (token !== current) return
  const voice = voices.find((v) => v.voiceURI === uri) ?? voices[0]
  if (!voice) throw new Error('This PC has no voice to read with.')
  return new Promise((resolve, reject) => {
    const speech = new SpeechSynthesisUtterance(text)
    speech.voice = voice
    speech.lang = voice.lang
    speech.rate = rate
    speech.onend = () => resolve()
    speech.onerror = () => reject(new Error('The local voice could not play. Check Windows speech settings.'))
    cancel = () => {
      speech.onend = speech.onerror = null
      window.speechSynthesis.cancel()
      resolve()
    }
    window.speechSynthesis.speak(speech)
  })
}

/** On a busy PC a sound now and then does not load at the first go: it is asked for again before he hears of it. */
function play(src: string, rate: number, tries = 3): Promise<void> {
  return new Promise((resolve, reject) => {
    const audio = new Audio(src)
    audio.playbackRate = rate
    let stopped = false
    const failed = () => reject(new Error('Unable to play this recording. Check your audio device.'))
    audio.onended = () => resolve()
    cancel = () => {
      stopped = true
      audio.onended = audio.onerror = null
      audio.pause()
      resolve()
    }
    audio.play().then(
      () => {
        if (!stopped) audio.onerror = failed
      },
      () => {
        if (stopped) return
        if (tries > 1) resolve(play(src, rate, tries - 1))
        else failed()
      }
    )
  })
}

async function perform(id: string, fn: (token: number) => Promise<void>) {
  stopSpeaking()
  const token = current
  setAudio(id)
  let error = ''
  try {
    await fn(token)
  } catch (err) {
    error =
      err && typeof err === 'object' && 'message' in err && typeof err.message === 'string'
        ? err.message
        : 'Unable to play this voice.'
  } finally {
    if (token === current) {
      cancel = undefined
      setAudio('', error)
    }
  }
}

export function preview(id: string, url?: string) {
  if (state.playing === id) return stopSpeaking()
  const rate = choice().rate
  void perform(id, (token) => (url ? play(url, rate) : sayLocally(id, audition, rate, token)))
}

/** A voice that does not answer now is stood in for by one of this PC's own, never by another service.
 * An interrupted request may complete, but its audio cannot displace newer playback and its URL is
 * always released. */
export async function speak(text: string): Promise<void> {
  const prefs = choice()
  if (!prefs.enabled || !text.trim()) return
  const words = spokenIntro(text)
  if (!words) return
  await perform('reply', async (token) => {
    if (!prefs.voice) return sayLocally(prefs.local ?? '', words, prefs.rate, token)
    const voice = prefs.composed && prefs.voice !== 'bm_george' ? 'uk:' + prefs.voice : prefs.voice
    const bytes = await window.tn.qSpeak(voice, words).catch(() => null)
    if (token !== current) return
    if (!bytes) return sayLocally('', words, prefs.rate, token)
    const url = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: 'audio/mpeg' }))
    try {
      await play(url, prefs.rate)
    } finally {
      URL.revokeObjectURL(url)
    }
  })
}
