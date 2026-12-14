import { useEffect, useState, useSyncExternalStore } from 'react'
import { Check, Play, Square, Volume2, VolumeX } from 'lucide-react'
import { Q_VOICES, type PlaybackChoice } from '@shared/qSpeak'
import type { QStatus } from '@shared/qAi'
import { getStatus } from '../QProvider'
import { clips } from './clips'
import { audioState, audition, choice, installed, observeAudio, preview, saveChoice, speak, stopSpeaking } from './playback'
import './voice.css'

export { isSpeechEnabled, speak, stopSpeaking } from './playback'

export function VoicePicker({ status }: { status?: QStatus | null }) {
  const [prefs, set] = useState(choice)
  const [locals, setLocals] = useState(installed)
  const [device, setDevice] = useState(prefs.local ?? '')
  const [cloud, setCloud] = useState(false)
  const [allowed, setAllowed] = useState(false)
  const { playing, problem } = useSyncExternalStore(observeAudio, audioState)
  useEffect(() => {
    const sync = () => setLocals(installed())
    window.speechSynthesis?.addEventListener('voiceschanged', sync)
    sync()
    return () => {
      window.speechSynthesis?.removeEventListener('voiceschanged', sync)
      if (audioState().playing !== 'reply') stopSpeaking()
    }
  }, [])
  useEffect(() => {
    if (status) return
    let active = true
    const sync = () =>
      void getStatus()
        .then((s) => {
          if (active) {
            setCloud(s.provider === 'openai' && s.hasKey)
            setAllowed(s.cloud)
          }
        })
        .catch(() => {})
    sync()
    const timer = window.setInterval(sync, 4500)
    return () => {
      active = false
      clearInterval(timer)
    }
  }, [status])
  // No API key: the OpenAI voices are offered only under the developer setting (shared/qAi.ts Q_CLOUD_SETTING).
  const cloudOffered = status ? status.cloud : allowed
  const voices = Q_VOICES.filter((id) => id === 'bm_george' || cloudOffered)
  const ready = cloudOffered && (status ? status.provider === 'openai' && status.hasKey : cloud)
  const useCloud = !!prefs.voice && prefs.voice !== 'bm_george'
  const deviceReady = locals.some((v) => v.voiceURI === device)
  const canPlay = prefs.local ? locals.some((v) => v.voiceURI === prefs.local) : useCloud ? ready : prefs.voice === 'bm_george'
  const update = (change: Partial<PlaybackChoice>) => set(saveChoice({ ...prefs, ...change }))
  const language = deviceReady ? locals.find((v) => v.voiceURI === device)?.name : null
  return (
    <section className="q-voices" aria-label="Q voice options">
      <div className="qv-row">
        <strong>Q’s voice</strong>
        {playing ? (
          <button type="button" className="qv-action" onClick={stopSpeaking}>
            <Square size={12} />
            Stop playback
          </button>
        ) : (
          <span>{prefs.enabled && canPlay ? 'Speech on' : 'Muted'}</span>
        )}
      </div>
      <p>
        Listen before choosing. {voices.length === 1 ? 'The sample plays' : 'These AI voice samples play'} offline. Live delivery may
        vary.{cloudOffered ? '' : ' Installed Windows voices speak on this PC too.'}
      </p>
      <div className="qv-grid">
        {voices.map((id) => {
          const clip = clips[id]
          return (
            <div key={id} className="qv-card" data-active={prefs.voice === id}>
              <button
                type="button"
                aria-label={(playing === id ? 'Stop ' : 'Preview ') + clip.name}
                className="qv-play"
                onClick={() => preview(id, clip.src)}
              >
                {playing === id ? <Square size={12} fill="currentColor" /> : <Play size={13} fill="currentColor" />}
              </button>
              <button
                type="button"
                aria-label={'Choose ' + clip.name}
                aria-pressed={prefs.voice === id}
                className="qv-pick"
                onClick={() => update({ voice: prefs.voice === id ? null : id, local: null, enabled: false })}
              >
                <span>
                  <b>{clip.name}</b>
                  <small>{id === 'bm_george' ? 'Kokoro · UK' : id === 'fable' ? 'OpenAI · UK' : 'OpenAI'}</small>
                </span>
                <svg viewBox="0 0 96 22" aria-hidden="true">
                  {clip.peaks.map((v, index) => (
                    <rect key={index} x={index * 3} y={11 - v / 2} width={2} height={v} rx={1} />
                  ))}
                </svg>
                {prefs.voice === id && <Check size={15} />}
              </button>
            </div>
          )
        })}
      </div>
      {!!locals.length && (
        <div className="qv-device">
          <select
            value={deviceReady ? device : ''}
            aria-label="Installed voice"
            onChange={(e) => {
              stopSpeaking()
              setDevice(e.target.value)
            }}
          >
            <option value="">Installed voices · offline</option>
            {locals.map((v) => (
              <option key={v.voiceURI} value={v.voiceURI}>
                {v.name} · {v.lang}
              </option>
            ))}
          </select>
          <button className="qv-action" type="button" disabled={!deviceReady} onClick={() => preview(device)}>
            {playing === device && device ? 'Stop' : 'Preview'}
          </button>
          <button
            className="qv-action"
            type="button"
            disabled={!deviceReady}
            aria-pressed={prefs.local === device}
            onClick={() => update({ local: prefs.local === device ? null : device, voice: null, enabled: false })}
          >
            {prefs.local === device ? 'Selected' : 'Choose'}
          </button>
        </div>
      )}
      <label className="qv-rate">
        Pace
        <input
          type="range"
          min="0.8"
          max="1.4"
          step="0.05"
          value={prefs.rate}
          onChange={(e) => update({ rate: e.target.valueAsNumber })}
        />
        <span>{prefs.rate.toFixed(2)}×</span>
      </label>
      {useCloud && cloudOffered && (
        <label className="qv-style">
          <input type="checkbox" checked={prefs.composed} onChange={(e) => update({ composed: e.target.checked })} />
          British · composed delivery for live replies
        </label>
      )}
      <p>
        {useCloud
          ? !cloudOffered
            ? 'That voice needed a paid cloud service, which Q does not use. Choose George or an installed Windows voice.'
            : ready
              ? 'Enabling speech sends reply and reminder text to OpenAI for paid speech generation.'
              : 'Save an OpenAI key and choose OpenAI above to use this voice. Speech sends text to OpenAI and incurs API costs.'
          : prefs.voice === 'bm_george'
            ? 'George requires Kokoro-FastAPI running locally with bm_george on port 8880. Spoken text goes to this local service.'
            : prefs.local
              ? canPlay
                ? 'Windows reads replies and reminders aloud on this device.'
                : 'Selected voice unavailable. Choose another installed voice.'
              : 'Use Play to audition. Choose a name, then enable speech. No voice is selected.'}
      </p>
      {(prefs.voice || prefs.local) && (
        <div className="qv-row">
          <button
            type="button"
            className="qv-action"
            aria-pressed={prefs.enabled}
            onClick={() => update({ enabled: !prefs.enabled })}
            disabled={!canPlay && !prefs.enabled}
          >
            {prefs.enabled ? <VolumeX size={15} /> : <Volume2 size={15} />}
            {prefs.enabled ? 'Mute' : 'Enable'}{' '}
            {prefs.voice
              ? clips[prefs.voice].name
              : (locals.find((v) => v.voiceURI === prefs.local)?.name ?? language ?? 'speech')}
          </button>
          {prefs.enabled && canPlay && (
            <button className="qv-action" disabled={!!playing} type="button" onClick={() => void speak(audition)}>
              {useCloud ? 'Test live · billed' : 'Test live'}
            </button>
          )}
          <button type="button" className="qv-action" onClick={() => update({ voice: null, local: null, enabled: false })}>
            Clear choice
          </button>
        </div>
      )}
      {problem && <p role="alert">{problem}</p>}
    </section>
  )
}

export default VoicePicker
