import { lazy, Suspense, useEffect, useState } from 'react'
import type { QLocal, QReply, QSettings, QStatus } from '@shared/qAi'
import { HERE, MAC } from '../lib/platform'

export type { QReply, QStatus, QAnnotation } from '@shared/qAi'
const CloudEngine = lazy(() => import('./CloudEngine'))

const empty: QStatus = { provider: 'off', model: '', canTranscribe: false, hasKey: false, cloud: false, storedKey: false }

/** What answers his questions. `look`: a question needs it now, so Q looks for an AI on this PC first (main/qAi.ts). */
export async function getStatus(look = false): Promise<QStatus> {
  return window.qAi ? (look ? window.qAi.find() : window.qAi.status()) : empty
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

/** What is there, in a word or two. The model's whole name is in the tooltip. */
function state(local: QLocal | null): string {
  if (!local) return ''
  if (!local.on) return ': off'
  if (local.model) return `: ready (${local.model.split('/').at(-1)!.split(':')[0]})`
  return local.stopped ? ': not running now' : `: not on ${HERE} yet`
}

/** The AI on this PC: one line that says what is there, and his switch. It finds itself; there is nothing to type. */
export default function QProvider({ onChange }: { onChange: (status: QStatus) => void }) {
  const [local, setLocal] = useState<QLocal | null>(null)
  const [saved, setSaved] = useState<QStatus>(empty)
  const [feedback, setFeedback] = useState('')
  const [error, setError] = useState(false)
  const [opened, setOpened] = useState(false)

  async function show() {
    const next = await getStatus()
    setSaved(next)
    onChange(next)
  }
  /** Does it, then shows what is so now. What it says to him, if anything. */
  async function run(work: () => Promise<string | void>) {
    setError(false)
    try {
      const said = await work()
      await show()
      setFeedback(said ?? '')
    } catch (err) {
      setError(true)
      setFeedback(message(err))
    }
  }
  const look = (on?: boolean) =>
    run(async () => {
      if (on !== undefined) setLocal((now) => now && { ...now, on })
      try {
        setLocal(await window.qAi.local(on))
      } catch (problem) {
        setLocal(local)
        throw problem
      }
    })
  const save = (settings: QSettings) =>
    run(async () => {
      await window.qAi.configure(settings)
      setLocal(await window.qAi.local())
      return settings.forgetKey ? 'Saved key removed.' : ''
    })
  useEffect(() => {
    if (!window.qAi) return
    void look()
    // Back from the setup's window, or any other: what is there by now.
    const back = () => void window.qAi.local().then(setLocal).then(show).catch(() => undefined)
    window.addEventListener('focus', back)
    return () => window.removeEventListener('focus', back)
  }, [])

  return (
    <section className="qs-card q-provider">
      <label className="qs-toggle" title={local?.model || undefined}>
        <span>
          Local AI{state(local)}
          <small>
            {local?.model && !local.sees
              ? 'Answers open questions. This one cannot look at charts.'
              : 'Answers open questions and looks at your charts.'}{' '}
            It runs on {HERE}, free, and nothing is sent anywhere.
          </small>
        </span>
        <input type="checkbox" role="switch" aria-label="Local AI" checked={!!local?.on} disabled={!local} onChange={(e) => void look(e.target.checked)} />
      </label>
      {local?.on && !local.model && local.setup && (
        <>
          <button
            type="button"
            className="qs-btn"
            onClick={() =>
              void run(async () => {
                await window.qAi.setUp()
                setOpened(true)
              })
            }
          >
            Set it up
          </button>
          {opened && (
            <p className="qs-feedback" role="status">
              Follow the window that opened. Q finds the AI when it is done.
            </p>
          )}
        </>
      )}
      {MAC && local?.on && !local.model && !local.stopped && (
        <p className="qs-feedback">Install the free Ollama app on this Mac and download a model in it. Q finds it by itself.</p>
      )}
      {!saved.cloud && saved.storedKey && (
        <div className="qs-row" data-testid="q-leftover-key">
          <p>A key from an earlier version is still saved, encrypted, on {HERE}. Q never uses it.</p>
          <button type="button" className="qs-btn" onClick={() => void save({ provider: saved.provider, model: saved.model, forgetKey: true })}>
            Remove it
          </button>
        </div>
      )}
      {saved.cloud && (
        <Suspense>
          <CloudEngine status={saved} onSave={save} onCheck={() => run(() => window.qAi.probe())} />
        </Suspense>
      )}
      {feedback && (
        <p className={error ? 'qs-feedback warn' : 'qs-feedback'} role={error ? 'alert' : 'status'}>
          {feedback}
        </p>
      )}
    </section>
  )
}
