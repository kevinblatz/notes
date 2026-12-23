import { Q_SPEAK, Q_MAX_SPEECH, Q_VOICES } from '@shared/qSpeak'
import { isMac } from '@shared/platform'
import { z } from 'zod'
import { QError } from './qAi'

const schema = z.object({ voice: z.string().max(40), text: z.string().trim().min(1).max(Q_MAX_SPEECH) }).strict()
const voiceSchema = z.enum(Q_VOICES)
const maxBytes = 4 * 1024 * 1024
/** Whether the OpenAI voices are in this build at all; written in by the build (electron.vite.config.mts). */
declare const __Q_CLOUD__: boolean
const uk =
  'Speak in a natural British English accent. Use a composed, precise, dry delivery. Never imitate any real person or character. Use subtle pauses and keep prices and times clear.'
const standard =
  'Speak clearly and conversationally as a calm, concise personal assistant. Pause briefly between sentences. Read all text as given.'

/** Whether the program that speaks as George (Kokoro) runs on this PC and has him. */
export async function georgeAnswers(): Promise<boolean> {
  try {
    const response = await fetch('http://127.0.0.1:8880/v1/audio/voices', { redirect: 'error', signal: AbortSignal.timeout(1_000) })
    return response.ok && (await response.text()).slice(0, 64 * 1024).includes('"bm_george"')
  } catch {
    return false
  }
}

type Register = (channel: string, fn: (payload: unknown) => Promise<Uint8Array>) => void

/** Mounted behind the same main-frame validation, provider and concurrency gate as chat. */
export function registerQSpeak(register: Register, getKey: () => Promise<string | null>): void {
  register(Q_SPEAK, async (payload) => {
    const parsed = schema.safeParse(payload)
    if (!parsed.success) throw new QError('Check the voice and reply length.')
    const composed = parsed.data.voice.startsWith('uk:')
    const voice = voiceSchema.safeParse(composed ? parsed.data.voice.slice(3) : parsed.data.voice)
    if (!voice.success) throw new QError('Choose an available voice.')
    const local = voice.data === 'bm_george'
    const key = local ? null : await getKey()
    if (!local && (!key || !__Q_CLOUD__)) throw new QError('Enable OpenAI in Q settings or choose an installed voice.')
    const endpoint = __Q_CLOUD__ && !local ? 'https://api.openai.com/v1/audio/speech' : 'http://127.0.0.1:8880/v1/audio/speech'
    const body = {
      voice: voice.data,
      input: parsed.data.text,
      response_format: 'mp3',
      ...(__Q_CLOUD__ && !local ? { model: 'gpt-4o-mini-tts', instructions: composed ? uk : standard } : { model: 'kokoro' })
    }
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(40_000),
        headers: { 'Content-Type': 'application/json', ...(__Q_CLOUD__ && key ? { Authorization: 'Bearer ' + key } : {}) },
        body: JSON.stringify(body)
      })
      if (!response.ok || !response.body) {
        await response.body?.cancel()
        throw new QError(
          local
            ? `George does not answer on this ${isMac(process.platform) ? 'Mac' : 'PC'}.`
            : 'OpenAI could not generate speech. Check your model access, key and usage limit.'
        )
      }
      const parts: Uint8Array[] = []
      let total = 0
      for await (const chunk of response.body) {
        total += chunk.byteLength
        if (total > maxBytes) throw new QError('Speech exceeded the playback limit.')
        parts.push(chunk)
      }
      if (!total) throw new QError('The voice returned an empty clip.')
      return new Uint8Array(Buffer.concat(parts))
    } catch (error) {
      if (error instanceof QError) throw error
      throw new QError(
        local
          ? `George does not answer on this ${isMac(process.platform) ? 'Mac' : 'PC'}.`
          : 'Speech is unavailable. Check your connection or use an installed voice.'
      )
    }
  })
}
