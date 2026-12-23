import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { playbackChoice, type PlaybackChoice } from '@shared/qSpeak'
import { audioState, installed, preview, saveChoice, speak, stopSpeaking } from '../../src/renderer/src/q/voice/playback'

/** The voices of a made-up PC, and what each was given to say. */
interface Voice {
  name: string
  lang: string
  voiceURI: string
  localService: boolean
}
const voice = (name: string, lang: string, localService = true): Voice => ({ name, lang, voiceURI: name, localService })
const DAVID = voice('Microsoft David - English (United States)', 'en-US')
const HAZEL = voice('Microsoft Hazel - English (Great Britain)', 'en-GB')
const ARIA = voice('Microsoft Aria (Natural) - English (United States)', 'en-US')
const KATJA = voice('Microsoft Katja (Natural) - German (Germany)', 'de-DE')
const ONLINE = voice('Google US English', 'en-US', false)

let there: Voice[]
let said: string[]
let tell: Array<() => void>
const qSpeak = vi.fn<(voice: string, text: string) => Promise<Uint8Array>>()
const stored = new Map<string, string>()

class Utterance {
  voice: Voice | null = null
  lang = ''
  rate = 1
  onend: (() => void) | null = null
  onerror: (() => void) | null = null
  constructor(readonly text: string) {}
}
beforeEach(() => {
  there = [DAVID, HAZEL, ARIA, KATJA, ONLINE]
  said = []
  tell = []
  stored.clear()
  qSpeak.mockReset()
  vi.stubGlobal('localStorage', { getItem: (key: string) => stored.get(key) ?? null, setItem: (key: string, value: string) => void stored.set(key, value) })
  vi.stubGlobal('SpeechSynthesisUtterance', Utterance)
  vi.stubGlobal('window', {
    tn: { qSpeak },
    setTimeout: setTimeout,
    clearTimeout: clearTimeout,
    speechSynthesis: {
      getVoices: () => there,
      cancel: () => {},
      speak: (one: Utterance) => {
        said.push(`${one.voice?.name}: ${one.text}`)
        one.onend?.()
      },
      addEventListener: (_: string, told: () => void) => void tell.push(told),
      removeEventListener: (_: string, told: () => void) => void (tell = tell.filter((each) => each !== told))
    }
  })
})
afterEach(() => {
  stopSpeaking()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})
const choose = (choice: Partial<PlaybackChoice>): PlaybackChoice => saveChoice({ voice: null, local: null, enabled: true, composed: false, rate: 1, ...choice })

describe('reading answers aloud', () => {
  it('offers what Windows has on this PC: the natural voices first, English before the others, none that needs the internet', () => {
    expect(installed().map(({ name }) => name)).toEqual([ARIA.name, HAZEL.name, DAVID.name, KATJA.name])
  })

  it('is silent until he turns it on, and reads in the voice he picked', async () => {
    await speak('Your trade is logged.')
    choose({ local: DAVID.voiceURI, enabled: false })
    await speak('Your trade is logged.')
    expect(said).toEqual([])
    choose({ local: DAVID.voiceURI })
    await speak('Your trade is logged.')
    expect(said).toEqual([`${DAVID.name}: Your trade is logged.`])
  })

  it('George does not answer, or his voice is gone from the PC: another voice of this PC reads, and his choice stays', async () => {
    choose({ voice: 'bm_george' })
    qSpeak.mockRejectedValue(new Error('George does not answer on this PC.'))
    await speak('One.')
    choose({ local: 'A voice he removed' })
    await speak('Two.')
    expect(said).toEqual([`${ARIA.name}: One.`, `${ARIA.name}: Two.`])
    expect(qSpeak).toHaveBeenCalledExactlyOnceWith('bm_george', 'One.')
    expect(audioState()).toEqual({ playing: '', problem: '' })
    // As the version before this one reads it.
    expect(playbackChoice(JSON.parse(stored.get('q.speech.v1')!))).toMatchObject({ local: 'A voice he removed', enabled: true })
  })

  it('Windows tells its voices a moment later: the first answer after a start waits for them, and stopped meanwhile nothing is said', async () => {
    choose({ local: HAZEL.voiceURI })
    there = []
    const first = speak('Good morning.')
    there = [DAVID, HAZEL]
    for (const told of [...tell]) told()
    await first
    expect(said).toEqual([`${HAZEL.name}: Good morning.`])
    there = []
    const second = speak('Not this one.')
    stopSpeaking()
    there = [HAZEL]
    for (const told of [...tell]) told()
    await second
    expect(said).toHaveLength(1)
  })

  it('a PC without any voice says so, once it is sure', async () => {
    vi.useFakeTimers()
    there = []
    choose({ local: HAZEL.voiceURI })
    const nothing = speak('Good morning.')
    await vi.advanceTimersByTimeAsync(1_600)
    await nothing
    expect(audioState().problem).toBe('This PC has no voice to read with.')
  })

  it('a sound that does not load at the first go is asked for again; he hears of it only when it never does', async () => {
    let refusals = 2
    const made: Sound[] = []
    class Sound {
      playbackRate = 1
      onended: (() => void) | null = null
      onerror: (() => void) | null = null
      paused = false
      constructor(readonly src: string) {
        made.push(this)
      }
      play(): Promise<void> {
        return refusals-- > 0 ? Promise.reject(new Error('Failed to load because no supported source was found.')) : Promise.resolve()
      }
      pause(): void {
        this.paused = true
      }
    }
    vi.stubGlobal('Audio', Sound)
    const settled = (): Promise<void> => new Promise((done) => setTimeout(done))
    choose({ voice: 'bm_george', rate: 1.2 })
    preview('bm_george', 'george.wav')
    await settled()
    expect(made.map(({ src, playbackRate }) => src + ' ' + playbackRate)).toEqual(Array(3).fill('george.wav 1.2'))
    expect(audioState()).toEqual({ playing: 'bm_george', problem: '' })
    made[2]!.onended!()
    await settled()
    expect(audioState()).toEqual({ playing: '', problem: '' })
    // It never loads: he is told, once it is sure.
    refusals = 3
    preview('bm_george', 'george.wav')
    await settled()
    expect(audioState()).toEqual({ playing: '', problem: 'Unable to play this recording. Check your audio device.' })
    expect(made).toHaveLength(6)
    // Stopped while it still tries: that was the last try, and nothing is wrong.
    refusals = 3
    preview('bm_george', 'george.wav')
    stopSpeaking()
    await settled()
    expect(made).toHaveLength(7)
    expect(made[6]!.paused).toBe(true)
    expect(audioState()).toEqual({ playing: '', problem: '' })
  })
})
