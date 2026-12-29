import { useState, type FormEvent } from 'react'
import { Check, ShieldCheck } from 'lucide-react'
import type { QSettings, QStatus } from '@shared/qAi'
import './provider.css'

/** Only under the developer setting (shared/qAi.ts Q_CLOUD_SETTING): nobody else is offered a cloud model or asked for a key. */
export default function CloudEngine({ status, onSave, onCheck }: { status: QStatus; onSave: (settings: QSettings) => Promise<void>; onCheck: () => Promise<void> }) {
  const [model, setModel] = useState((status.provider === 'openai' && status.model) || 'gpt-4.1-mini')
  const [key, setKey] = useState('')
  const [busy, setBusy] = useState(false)
  async function run(work: Promise<void>) {
    setBusy(true)
    await work
    setKey('')
    setBusy(false)
  }
  function submit(e: FormEvent) {
    e.preventDefault()
    void run(onSave({ provider: 'openai', model, ...(key.trim() ? { key: key.trim() } : {}) }))
  }
  return (
    <form className="q-cloud" onSubmit={submit} autoComplete="off">
      <p>
        AI questions send your prompt, recent conversation, enabled context and attachments to OpenAI. Only “Dictate via OpenAI” sends
        recorded audio. Optional cloud speech sends text. API usage is billed separately. Remove sensitive details first.
      </p>
      <label>
        Model name
        <input type="text" value={model} required maxLength={100} spellCheck={false} disabled={busy} onChange={(e) => setModel(e.target.value)} />
      </label>
      <label>
        OpenAI API key
        <input
          type="password"
          value={key}
          autoComplete="new-password"
          required={!status.hasKey}
          placeholder={status.hasKey ? 'Leave blank to keep the stored key' : 'sk-…'}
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
      <div className="qs-row">
        <button type="submit" className="qs-btn qs-primary" disabled={busy}>
          <Check size={15} />
          Use OpenAI
        </button>
        {status.provider === 'openai' && (
          <button type="button" className="qs-btn" disabled={busy} onClick={() => void run(onCheck())}>
            Check model
          </button>
        )}
        {status.hasKey && (
          <button
            type="button"
            className="qs-btn"
            disabled={busy}
            onClick={() =>
              void run(
                onSave({ provider: status.provider === 'openai' ? 'off' : status.provider, model: status.provider === 'openai' ? '' : status.model, forgetKey: true })
              )
            }
          >
            Remove saved key
          </button>
        )}
      </div>
    </form>
  )
}
