import {
  ChartCandlestick,
  ArrowUp,
  AudioLines,
  Camera,
  ChartNoAxesColumn,
  CircleCheck,
  ImagePlus,
  Mic,
  Plus,
  Square,
  X
} from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { issue, intent, send } from './coach'
import { useEscape } from '../lib/escape'
import { stopSpeaking } from './voice/playback'
import { navigate, patch, q, useQ, type Lane } from './memory'
import { transcribe, type QStatus } from './QProvider'

export function focus() {
  requestAnimationFrame(() => document.querySelector<HTMLTextAreaElement>('#q-input')?.focus({ preventScroll: true }))
}
export function prompt(draft: string, lane: Lane = 'ask') {
  if (q().busy) return
  navigate('home', { draft, lane })
  focus()
}
const names: Record<Lane, string> = { ask: 'Ask Q', log: 'Log trade', followup: 'Add to trade', remember: 'Remember' }
async function attachFiles(files: File[]) {
  if (!files.length || q().busy) return
  patch({ busy: 'Reading chart', warning: '' })
  try {
    if (q().images.length + files.length > 2)
      throw new Error('Attach up to two charts, for example the entry and a higher timeframe.')
    const items = await Promise.all(
      files.map(async (file) => {
        if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 6 * 1024 * 1024)
          throw new Error('Use a JPEG, PNG or WebP up to 6 MB.')
        return await new Promise<string>((ok, fail) => {
          const r = new FileReader()
          r.onload = () => ok(String(r.result))
          r.onerror = () => fail(new Error('Could not open that image.'))
          r.readAsDataURL(file)
        })
      })
    )
    patch({ images: [...q().images, ...items] })
    focus()
  } catch (e) {
    patch({ warning: issue(e) })
  } finally {
    patch({ busy: '' })
  }
}
export async function capture() {
  if (q().busy || q().images.length >= 2) return
  patch({ busy: 'Capturing chart', warning: '' })
  try {
    const snap = await window.tn.qChart()
    if (!snap.ok) throw new Error(snap.message)
    patch({
      images: [...q().images, snap.dataUrl],
      warning: snap.pageOnly
        ? ''
        : 'This preview includes the full browser window. Check the tabs and address bar before sending.'
    })
    focus()
  } catch (e) {
    patch({ warning: issue(e) + ' You can also paste an image.' })
  } finally {
    patch({ busy: '' })
  }
}

function useRecording(status: QStatus) {
  const recording = useRef<MediaRecorder | null>(null)
  const alive = useRef(true)
  const opening = useRef(false)
  const clip = useRef<Blob | null>(null)
  const authorized = useRef<MediaRecorder | null>(null)
  const [held, setHeld] = useState(false)
  const [seconds, setSeconds] = useState(90)
  const [active, set] = useState(false)
  function cancel() {
    opening.current = false
    authorized.current = null
    clip.current = null
    const r = recording.current
    recording.current = null
    if (r) {
      if (r.state !== 'inactive') r.stop()
      r.stream.getTracks().forEach((t) => t.stop())
    }
    setHeld(false)
    set(false)
  }
  useEscape(active || q().busy === 'Opening microphone', cancel)
  useEffect(() => {
    alive.current = true
    const hidden = () => {
      if (document.hidden) cancel()
    }
    document.addEventListener('visibilitychange', hidden)
    return () => {
      alive.current = false
      cancel()
      document.removeEventListener('visibilitychange', hidden)
    }
  }, [])
  async function upload(audio: Blob) {
    clip.current = null
    setHeld(false)
    set(false)
    patch({ busy: 'Transcribing' })
    try {
      const words = await transcribe(audio)
      patch({ draft: [q().draft, words].filter(Boolean).join(' '), warning: 'Review the transcript, then press Enter.' })
      focus()
    } catch (e) {
      patch({ warning: issue(e) })
    } finally {
      patch({ busy: '' })
    }
  }
  async function toggle() {
    if (document.hidden || !alive.current || q().busy) return
    if (clip.current) return upload(clip.current)
    if (recording.current) {
      const r = recording.current
      if (r.state === 'recording') {
        authorized.current = r
        r.stop()
      }
      return
    }
    if (!status.canTranscribe) {
      focus()
      patch({
        warning:
          'Press Win + H to dictate into the box with Windows. For built-in mic recording, select OpenAI under Settings → AI.'
      })
      return
    }
    let stream: MediaStream | undefined
    try {
      stopSpeaking()
      opening.current = true
      patch({ busy: 'Opening microphone', warning: '' })
      stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      if (!alive.current || document.hidden || !opening.current) {
        stream.getTracks().forEach((t) => t.stop())
        return
      }
      const r = new MediaRecorder(stream, { mimeType: 'audio/webm' })
      const chunks: Blob[] = []
      recording.current = r
      r.ondataavailable = (e) => {
        if (e.data.size) chunks.push(e.data)
      }
      // Only an explicit stop can authorize an upload. A device stop or the time
      // limit leaves a local clip for review. Hiding Q discards pending audio.
      r.start()
      const started = performance.now()
      setSeconds(90)
      const clock = window.setInterval(() => {
        if (recording.current === r) setSeconds(Math.max(0, 90 - Math.floor((performance.now() - started) / 1000)))
      }, 500)
      const timeout = window.setTimeout(() => {
        if (r.state === 'recording') r.stop()
      }, 90_000)
      r.onstop = async () => {
        window.clearTimeout(timeout)
        window.clearInterval(clock)
        r.stream.getTracks().forEach((t) => t.stop())
        if (r !== recording.current) return
        recording.current = null
        if (!alive.current || document.hidden) return cancel()
        const audio = new Blob(chunks, { type: 'audio/webm' })
        if (authorized.current === r) {
          authorized.current = null
          await upload(audio)
        } else {
          clip.current = audio
          setHeld(true)
        }
      }
      set(true)
    } catch {
      stream?.getTracks().forEach((t) => t.stop())
      recording.current = null
      patch({ warning: 'Microphone unavailable. Check Windows permissions or press Win + H to dictate.' })
    } finally {
      patch({ busy: '' })
    }
  }
  return { toggle, active, cancel, held, seconds }
}
export function Composer({ status }: { status: QStatus }) {
  const { lane, draft, busy, images, warning, flow } = useQ()
  const [menu, setMenu] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const area = useRef<HTMLTextAreaElement>(null)
  const { toggle, active, cancel, held, seconds } = useRecording(status)
  const mode = intent(draft, lane).lane
  const submit = () => {
    if (!active) {
      setMenu(false)
      void send().then(focus)
    }
  }
  useEffect(() => {
    if (!area.current) return
    area.current.style.height = 'auto'
    area.current.style.height = Math.min(154, Math.max(48, area.current.scrollHeight)) + 'px'
  }, [draft])
  useEffect(() => {
    function key(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setMenu(false)
      }
      if (event.key === 'm' && event.ctrlKey && !event.altKey && !event.isComposing && !document.querySelector('[role=dialog]')) {
        event.preventDefault()
        if (event.repeat || q().busy) return
        setMenu(false)
        void toggle()
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })
  const disabled = !!busy || active
  return (
    <div
      className="qc"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault()
        if (!disabled) void attachFiles(Array.from(e.dataTransfer.files))
      }}
    >
      <div className="qc-panel">
        {mode !== 'ask' && (
          <div className="qc-label">
            {names[mode]} ·{' '}
            {mode === 'log'
              ? 'Match fills later'
              : mode === 'remember'
                ? 'Save as a rule on this device'
                : 'Append to the previous entry'}
            <button
              aria-label="Cancel mode"
              disabled={disabled}
              onClick={() => {
                patch({ lane: 'ask', draft: intent(draft, lane).body })
                focus()
              }}
            >
              <X size={14} />
            </button>
          </div>
        )}
        {!!images.length && (
          <div className="qc-images">
            {images.map((img, i) => (
              <div key={i}>
                <img alt={'Attachment ' + (i + 1)} src={img} />
                <button
                  disabled={disabled}
                  aria-label="Remove chart"
                  onClick={() => patch({ images: images.filter((_, j) => i !== j) })}
                >
                  <X size={14} />
                </button>
              </div>
            ))}
          </div>
        )}
        {flow && (
          <button className="qc-label" onClick={() => patch({ flow: '' })}>
            {flow.startsWith('Candle review') ? 'Candle analysis' : 'Order flow'} attached <X size={14} />
          </button>
        )}
        <textarea
          id="q-input"
          rows={1}
          aria-label="Message Q"
          maxLength={12000}
          ref={area}
          readOnly={disabled}
          placeholder={
            active
              ? held
                ? 'Recording stopped. Nothing sent.'
                : 'Listening… 90-second limit'
              : lane === 'log'
                ? 'Long MES after a London sweep. My trigger was…'
                : lane === 'followup'
                  ? 'Add details to the same trade…'
                  : lane === 'remember'
                    ? 'A rule or preference to remember…'
                    : 'Type a trade or ask Q…'
          }
          value={draft}
          onPaste={(e) => {
            if (e.clipboardData.files.length) {
              e.preventDefault()
              e.stopPropagation()
              if (!disabled) void attachFiles(Array.from(e.clipboardData.files))
            }
          }}
          onChange={(e) => patch({ draft: e.target.value, warning: '' })}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault()
              submit()
            }
          }}
        />
        {active ? (
          <div className="qc-tools qc-record">
            <span className="qc-listening">
              <AudioLines size={17} /> {held ? 'Ready' : seconds + 's left'}
            </span>
            <div className="qb-spacer" />
            <button type="button" className="qb-action" onClick={cancel} title="Discard recording · Esc">
              Discard
            </button>
            <button
              type="button"
              className="qc-send"
              onClick={() => void toggle()}
              aria-label={held ? 'Transcribe recording' : 'Stop and transcribe'}
            >
              {!held && <Square size={12} fill="currentColor" />}Transcribe
            </button>
          </div>
        ) : (
          <div className="qc-tools">
            <button
              type="button"
              className="qb-icon"
              aria-label="More input options"
              disabled={disabled}
              aria-expanded={menu}
              onClick={() => setMenu(!menu)}
            >
              <Plus size={19} />
            </button>
            <input
              ref={input}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              multiple
              hidden
              onChange={(e) => {
                void attachFiles(Array.from(e.target.files ?? []))
                e.target.value = ''
              }}
            />
            {menu && (
              <div className="qc-menu" onClick={() => setMenu(false)}>
                <button onClick={() => input.current?.click()}>
                  <ImagePlus />
                  Attach chart
                </button>
                <button onClick={() => navigate('candles')}>
                  <ChartCandlestick />
                  Check candle CSV
                </button>
                <button onClick={() => navigate('flow')}>
                  <ChartNoAxesColumn />
                  Analyze tick CSV
                </button>
                <button
                  onClick={() => {
                    patch({ lane: 'remember' })
                    focus()
                  }}
                >
                  <CircleCheck />
                  Remember a rule
                </button>
              </div>
            )}
            <button
              type="button"
              className="qb-action"
              title="Preview the active TradingView chart"
              disabled={disabled || images.length >= 2 || mode === 'remember'}
              onClick={() => void capture()}
            >
              <Camera size={16} />
              Chart
            </button>
            <button
              className="qb-action"
              disabled={disabled}
              aria-pressed={mode === 'log'}
              onClick={() => {
                patch({ lane: lane === 'log' ? 'ask' : 'log' })
                focus()
              }}
            >
              Log trade
            </button>
            <div className="qb-spacer" />
            <button
              type="button"
              className="qb-icon qc-mic"
              disabled={!!busy}
              aria-label="Voice input"
              title={status.canTranscribe ? 'Record up to 90s · Ctrl+M' : 'Windows dictation · Win+H'}
              onClick={() => {
                setMenu(false)
                void toggle()
              }}
            >
              <Mic size={18} />
            </button>
            <button
              type="button"
              className="qc-send"
              disabled={disabled || (!draft.trim() && !images.length && !flow)}
              aria-label="Send"
              onClick={submit}
            >
              {mode === 'ask' ? 'Ask' : 'Save'}
              <ArrowUp size={15} strokeWidth={2.5} />
            </button>
          </div>
        )}
      </div>
      {(warning || busy) && (
        <div className={'qc-feedback' + (warning ? ' warn' : '')} role="status">
          {busy ? busy + '…' : warning}
        </div>
      )}
      {status.provider === 'openai' && (
        <div className="qc-disclosure">
          {active
            ? '90s max · Transcribe or Ctrl+M sends audio to OpenAI. Esc discards.'
            : mode === 'ask'
              ? 'OpenAI · Sends your question, attachments and enabled context. Mic sends audio.'
              : 'Local save · Mic transcription and enabled cloud speech use OpenAI.'}
        </div>
      )}
    </div>
  )
}
