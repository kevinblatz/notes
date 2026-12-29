import { useEffect, useState, useSyncExternalStore } from 'react'
import { Play, Square } from 'lucide-react'
import { isQVoice, Q_VOICES } from '@shared/qSpeak'
import type { QStatus } from '@shared/qAi'
import { HERE, MAC } from '../../lib/platform'
import { clips } from './clips'
import { audioState, choice, installed, observeAudio, preview, saveChoice, stopSpeaking } from './playback'
import './voice.css'

export { isSpeechEnabled, speak, stopSpeaking } from './playback'

const languages = new Intl.DisplayNames('en', { type: 'language' })
/** "Microsoft David - English (United States)" is "David · American English". */
function label(voice: SpeechSynthesisVoice): string {
  const name = voice.name.replace(/^Microsoft\s+/i, '').replace(/\s+-\s.*$/, '')
  try {
    return name + ' · ' + languages.of(voice.lang)
  } catch {
    return name
  }
}

/** One switch, and under it the voices that can speak on this PC now, nothing else. */
export function VoicePicker({ status }: { status: QStatus }) {
  const [prefs, set] = useState(choice)
  const [voices, setVoices] = useState(installed)
  const [george, setGeorge] = useState(false)
  const { playing, problem } = useSyncExternalStore(observeAudio, audioState)
  useEffect(() => {
    const sync = () => setVoices(installed())
    window.speechSynthesis?.addEventListener('voiceschanged', sync)
    sync()
    void window.qAi?.george().then(setGeorge, () => {})
    return () => {
      window.speechSynthesis?.removeEventListener('voiceschanged', sync)
      if (audioState().playing !== 'reply') stopSpeaking()
    }
  }, [])
  const all = [
    ...(george ? [{ id: 'bm_george', name: 'George · British English' }] : []),
    ...voices.map((voice) => ({ id: voice.voiceURI, name: label(voice) })),
    // No API key: the OpenAI voices are there only under the developer setting (shared/qAi.ts Q_CLOUD_SETTING).
    ...(status.cloud ? Q_VOICES.filter((id) => id !== 'bm_george').map((id) => ({ id, name: clips[id].name + ' · OpenAI' })) : [])
  ]
  const his = prefs.local ?? prefs.voice
  // His own is not there now: the one that stands in for it (playback.ts).
  const picked = all.find(({ id }) => id === his)?.id ?? voices[0]?.voiceURI ?? all[0]?.id ?? ''
  const pick = (id: string, enabled: boolean) =>
    set(saveChoice({ ...prefs, voice: isQVoice(id) ? id : null, local: isQVoice(id) ? null : id, enabled }))
  const clip = isQVoice(picked) ? clips[picked] : null
  const paid = !!clip && picked !== 'bm_george'
  return (
    <section className="q-voices" aria-label="Q voice options">
      <label className="qs-toggle">
        <span>
          Read answers aloud
          <small>
            {!all.length
              ? `${MAC ? 'This Mac' : 'This PC'} has no voice to read with.`
              : paid
                ? 'Sends the words to OpenAI, at a price.'
                : `On ${HERE}, in the voice you pick.`}
          </small>
        </span>
        <input
          type="checkbox"
          role="switch"
          aria-label="Read answers aloud"
          checked={prefs.enabled && !!all.length}
          disabled={!all.length}
          onChange={(e) => (his ? set(saveChoice({ ...prefs, enabled: e.target.checked })) : pick(picked, e.target.checked))}
        />
      </label>
      {prefs.enabled && !!all.length && (
        <>
          <div className="qv-row">
            <select value={picked} aria-label="Voice" onChange={(e) => pick(e.target.value, true)}>
              {all.map(({ id, name }) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
            <button type="button" className="qs-btn" onClick={() => preview(picked, clip?.src)}>
              {playing === picked ? <Square size={12} fill="currentColor" /> : <Play size={13} fill="currentColor" />}
              {playing === picked ? 'Stop' : 'Play'}
            </button>
          </div>
          <label className="qv-rate">
            Pace
            <input
              type="range"
              min="0.8"
              max="1.4"
              step="0.05"
              value={prefs.rate}
              onChange={(e) => set(saveChoice({ ...prefs, rate: e.target.valueAsNumber }))}
            />
            <span>{prefs.rate.toFixed(2)}×</span>
          </label>
          {paid && (
            <label className="qv-style">
              <input type="checkbox" checked={prefs.composed} onChange={(e) => set(saveChoice({ ...prefs, composed: e.target.checked }))} />
              British · composed delivery for live replies
            </label>
          )}
        </>
      )}
      {problem && <p role="alert">{problem}</p>}
    </section>
  )
}

export default VoicePicker
