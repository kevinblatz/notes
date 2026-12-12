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

export function installed(): SpeechSynthesisVoice[] {
  const weight = (voice: SpeechSynthesisVoice) =>
    /en[-_]GB/i.test(voice.lang) ? (/george/i.test(voice.name) ? 0 : 1) : /^en/i.test(voice.lang) ? 2 : 3
  return (window.speechSynthesis?.getVoices() ?? [])
    .filter((v) => v.localService && v.voiceURI)
    .sort((a, b) => weight(a) - weight(b) || a.name.localeCompare(b.name))
}

export const audition =
  'Good morning. I’m Q. Your trade is logged. Would you like me to pull up the last time you took this setup?'

function sayLocally(uri: string, text: string, rate: number): Promise<void> {
  const voice = installed().find((v) => v.voiceURI === uri)
  if (!voice) throw new Error('That local voice is unavailable. Choose an installed voice.')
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

function play(src: string, rate: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const audio = new Audio(src)
    audio.playbackRate = rate
    const failed = () => reject(new Error('Unable to play this recording. Check your audio device.'))
    audio.onended = () => resolve()
    audio.onerror = failed
    cancel = () => {
      audio.onended = audio.onerror = null
      audio.pause()
      resolve()
    }
    void audio.play().catch(failed)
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
  void perform(id, () => (url ? play(url, rate) : sayLocally(id, audition, rate)))
}

/** Playback never silently falls back to another service. An interrupted request may complete,
 * but its audio cannot displace newer playback and its URL is always released. */
export async function speak(text: string): Promise<void> {
  const prefs = choice()
  if (!prefs.enabled || !text.trim()) return
  const words = spokenIntro(text)
  if (!words) return
  await perform('reply', async (token) => {
    if (prefs.local) return sayLocally(prefs.local, words, prefs.rate)
    if (!prefs.voice) return
    if (!window.tn?.qSpeak) throw new Error('Generated speech requires the Q desktop app.')
    const voice = prefs.composed && prefs.voice !== 'bm_george' ? 'uk:' + prefs.voice : prefs.voice
    const bytes = await window.tn.qSpeak(voice, words)
    if (token !== current) return
    const url = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: 'audio/mpeg' }))
    try {
      await play(url, prefs.rate)
    } finally {
      URL.revokeObjectURL(url)
    }
  })
}
