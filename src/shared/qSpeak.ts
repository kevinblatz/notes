/** A closed list of voices for which Q has a bundled audition clip. */
export const Q_VOICES = ['fable', 'bm_george', 'onyx', 'echo', 'ash', 'nova'] as const
export type QVoice = (typeof Q_VOICES)[number]
export const Q_SPEAK = 'q:audio:speak'
export const Q_MAX_SPEECH = 950

export function isQVoice(value: unknown): value is QVoice {
  return Q_VOICES.some((voice) => voice === value)
}

export type PlaybackChoice = {
  voice: QVoice | null
  /** Native speech is restricted to voices advertised as local by the OS. */
  local: string | null
  enabled: boolean
  composed: boolean
  rate: number
}

/** Fail closed on incomplete or inconsistent preferences. Auditioning never writes a choice. */
export function playbackChoice(value: unknown): PlaybackChoice {
  const raw = value && typeof value === 'object' ? (value as Record<string, unknown>) : {}
  const voice = isQVoice(raw.voice) ? raw.voice : null
  const local = typeof raw.local === 'string' && raw.local.trim().length > 0 && raw.local.length <= 512 ? raw.local : null
  const rate = typeof raw.rate === 'number' && raw.rate >= 0.8 && raw.rate <= 1.4 ? raw.rate : 1
  if ((raw.voice !== null && !voice) || (raw.local !== null && !local) || (voice === null) === (local === null)) {
    return { voice: null, local: null, rate, enabled: false, composed: false }
  }
  return { voice, local, rate, composed: raw.composed === true, enabled: raw.enabled === true }
}

/** Keep a long reply on screen while speaking only its opening sentences. */
export function spokenIntro(text: string): string {
  const plain = text
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/(?:https?:\/\/|data:\w+\/|blob:)\S+/gi, ' ')
    .replace(/[\u0000-\u001F#*`|_]+/g, ' ')
    // The invisible character that keeps a minus with its dollars (trades/minus.ts) is not said.
    .replace(/\u2060/g, '')
    .replace(/\s+/g, ' ')
    .replace(/ ([.,?!])/g, '$1')
    .trim()
  if (plain.length <= Q_MAX_SPEECH) return plain
  const excerpt = plain.slice(0, Q_MAX_SPEECH - 1)
  const lastSentence = Math.max(...['. ', '? ', '! '].map((punctuation) => excerpt.lastIndexOf(punctuation)))
  if (lastSentence > 90) return excerpt.slice(0, lastSentence + 1)
  const lastSpace = excerpt.lastIndexOf(' ')
  return excerpt.slice(0, lastSpace > 0 ? lastSpace : undefined) + '…'
}
