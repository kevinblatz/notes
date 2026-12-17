import { useEffect, useState, type FormEvent } from 'react'
import { Check, HardDrive, ShieldCheck } from 'lucide-react'
import type { QEngine, QReply, QSettings, QStatus } from '@shared/qAi'
import './provider.css'

export type { QReply, QStatus, QAnnotation } from '@shared/qAi'

const empty: QStatus = { provider: 'off', model: '', canTranscribe: false, hasKey: false, cloud: false, storedKey: false }
const choices: Record<QEngine, { label: string; model: string }> = {
  off: { label: 'Built-in', model: '' },
  ollama: { label: 'Ollama', model: 'gemma3:4b' },
  openai: { label: 'OpenAI', model: 'gpt-4.1-mini' }
}

export async function getStatus(): Promise<QStatus> {
  return window.qAi ? window.qAi.status() : empty
}

export async function ask(question: string, context: string, images: string[] = []): Promise<QReply> {
  if (!window.qAi) throw new Error('AI conversations require the Q desktop app.')
  return window.qAi.ask({ question, context, images })
}

export async function transcribe(blob: Blob): Promise<string> {
  if (!window.qAi) throw new Error('Transcription requires the Q desktop app.')
  if (!blob.size || blob.size > 12 * 1024 * 1024) throw new Error('Use a short recording under 12 MB.')
  return window.qAi.transcribe({ bytes: await blob.arrayBuffer(), mime: blob.type.split(';')[0] || 'audio/webm' })
}

function message(error: unknown): string {
  // A contextBridge error may come from another JavaScript realm.
  return error && typeof error === 'object' && 'message' in error && typeof error.message === 'string'
    ? error.message
    : 'Could not save settings. Try again.'
}

export function QProvider({ onChange }: { onChange: (status: QStatus) => void }) {
  const [saved, setSaved] = useState<QStatus>(empty)
  const [provider, setProvider] = useState<QEngine>('off')
  const [model, setModel] = useState('')
  const [key, setKey] = useState('')
  const [busy, setBusy] = useState(true)
  const [feedback, setFeedback] = useState('')
  const [error, setError] = useState(false)

  function refresh(next: QStatus) {
    setSaved(next)
    setProvider(next.provider)
    setModel(next.model)
    setKey('')
  }
  useEffect(() => {
    let current = true
    void getStatus()
      .then(
        (next) => {
          if (current) refresh(next)
        },
        (err) => {
          if (current) {
            setFeedback(message(err))
            setError(true)
          }
        }
      )
      .finally(() => {
        if (current) setBusy(false)
      })
    return () => {
      current = false
    }
  }, [])

  async function commit(settings: QSettings) {
    setBusy(true)
    setFeedback('')
    setError(false)
    try {
      const next = await window.qAi.configure(settings)
      refresh(next)
      onChange(next)
      setFeedback(
        settings.forgetKey
          ? 'Saved key removed.'
          : next.provider === 'off'
            ? 'AI connections disabled.'
            : 'Saved. Your next AI question will use ' + choices[next.provider].label + '.'
      )
    } catch (err) {
      setError(true)
      setFeedback(message(err))
    } finally {
      setBusy(false)
    }
  }
  async function checkSaved() {
    setBusy(true)
    setFeedback('')
    setError(false)
    try {
      setFeedback(await window.qAi.probe())
    } catch (err) {
      setError(true)
      setFeedback(message(err))
    } finally {
      setBusy(false)
    }
  }
  function submit(e: FormEvent) {
    e.preventDefault()
    void commit({ provider, model, ...(provider === 'openai' && key.trim() ? { key: key.trim() } : {}) })
  }
  function choose(next: QEngine) {
    if (provider === next) return
    setProvider(next)
    setModel(saved.provider === next ? saved.model : choices[next].model)
    setKey('')
    setFeedback('')
  }

  const unchanged = saved.provider === provider && saved.model === model && !key
  return (
    <form
      className="q-provider"
      onSubmit={submit}
      onKeyDown={(e) => {
        if (e.key !== 'Escape') e.stopPropagation()
      }}
      onPaste={(e) => e.stopPropagation()}
      autoComplete="off"
    >
      <div className="qp-head">
        <strong>AI connection</strong>
        <span>
          <HardDrive size={14} /> {choices[saved.provider].label} selected
        </span>
      </div>
      <div className="qp-options" role="group" aria-label="AI connection">
        {/* No API key: OpenAI is offered only under the developer setting (shared/qAi.ts Q_CLOUD_SETTING). */}
        {(Object.keys(choices) as QEngine[]).filter((id) => id !== 'openai' || saved.cloud).map((id) => (
          <button key={id} type="button" aria-pressed={provider === id} disabled={busy} onClick={() => choose(id)}>
            {choices[id].label}
          </button>
        ))}
      </div>
      {provider === 'off' && (
        <p>
          Q runs on this PC with no account and no API key: logging, stats, the chart reader, candle and tick checks, and lessons.
          For local conversation and screenshot review, open Q - Local AI Setup from the Windows Start menu after installing
          Trading Notes. It installs Ollama and a free model on this PC.
        </p>
      )}
      {provider === 'ollama' && (
        <p>
          Use Ollama on this PC for conversation. Install a model with vision for chart review. Q sends prompts, journal context
          and attached charts to 127.0.0.1:11434. The mic works separately on this PC.
        </p>
      )}
      {provider === 'openai' && (
        <p>
          AI questions send your prompt, recent conversation, enabled context and attachments to OpenAI. Only “Dictate via OpenAI”
          sends recorded audio. Optional cloud speech sends text. API usage is billed separately. Remove sensitive details first.
        </p>
      )}
      {provider !== 'off' && (
        <label>
          Model name
          <input
            type="text"
            value={model}
            required
            maxLength={100}
            placeholder={choices[provider].model}
            spellCheck={false}
            disabled={busy}
            onChange={(e) => setModel(e.target.value)}
          />
        </label>
      )}
      {provider === 'openai' && (
        <>
          <label>
            OpenAI API key
            <input
              type="password"
              value={key}
              autoComplete="new-password"
              required={!saved.hasKey}
              placeholder={saved.hasKey ? 'Leave blank to keep the stored key' : 'sk-…'}
              disabled={busy}
              spellCheck={false}
              maxLength={500}
              onChange={(e) => setKey(e.target.value)}
            />
          </label>
          <small>
            <ShieldCheck size={15} />
            Encrypted on this device and excluded from journal backups.
          </small>
        </>
      )}
      <div className="qp-actions">
        <button type="submit" disabled={busy || !window.qAi}>
          <Check size={15} />
          Save engine
        </button>
        {provider !== 'off' && unchanged && (
          <button
            type="button"
            disabled={busy}
            title="Look up the saved model without sending a prompt, recording or chart"
            onClick={() => void checkSaved()}
          >
            Check model
          </button>
        )}
        {saved.hasKey && (
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              void commit({
                provider: saved.provider === 'openai' ? 'off' : saved.provider,
                model: saved.model,
                forgetKey: true
              })
            }
          >
            Remove saved key
          </button>
        )}
      </div>
      {!saved.cloud && saved.storedKey && (
        <p className="qp-leftover" data-testid="q-leftover-key">
          <span>A key from an earlier version is still saved, encrypted, on this PC. Q never uses it.</span>
          <button type="button" disabled={busy} onClick={() => void commit({ provider: saved.provider, model: saved.model, forgetKey: true })}>
            Remove it
          </button>
        </p>
      )}
      {!window.qAi && <p>Configure AI in the desktop app.</p>}
      {feedback && (
        <p className={error ? 'qp-error' : 'qp-ok'} role="status">
          {feedback}
        </p>
      )}
    </form>
  )
}

export default QProvider
