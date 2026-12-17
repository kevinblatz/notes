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
import { useConfig, useEntry } from '../trades/select'
import { ctClockLabel } from '@shared/bias/clock'
import { momentsOf } from '@shared/trades/import/entry'
import { zoneName } from '../trades/format'
import { issue, intent, send } from './coach'
import { useEscape } from '../lib/escape'
import { stopSpeaking } from './voice/playback'
import { navigate, patch, q, useQ, type Lane } from './memory'
import { transcribe, type QStatus } from './QProvider'
import { recordUtterance } from './localRecorder'
import { speechCorrections } from './capture/spoken'
import { handleSpeech } from './speech'
import { voiceOnOpen } from './activation'
import './localRecorder.css'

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
    // Silent chart capture can keep timers active while the app is hidden.
    const unsubscribe = window.qVoice?.onHidden?.(cancel)
    return () => {
      unsubscribe?.()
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
        warning: status.cloud
          ? 'Press Win + H to dictate into the box with Windows. For built-in mic recording, select OpenAI under Settings → AI.'
          : 'Use the mic button: Q transcribes on this PC. Win + H also dictates into the box with Windows.'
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

function needsReview() {
  const { draft, images, flow } = q()
  return Boolean(draft.trim() || images.length || flow)
}

function useLocalMic(cloudActive: boolean) {
  const [phase, setPhase] = useState<'' | 'Starting mic' | 'Listening' | 'Transcribing locally'>('')
  const meter = useRef<HTMLProgressElement>(null)
  type Session = { recorder?: ReturnType<typeof recordUtterance> }
  const current = useRef<Session | null>(null)

  function cancel() {
    const session = current.current
    if (!session) return
    current.current = null
    session.recorder?.cancel()
    setPhase('')
    patch({ busy: '' })
  }
  useEscape(!!phase, cancel)

  async function start(automatic = false) {
    if (current.current || q().busy || cloudActive || document.hidden || document.querySelector('[role=dialog]')) return
    if (automatic && !voiceOnOpen()) return
    const session: Session = {}
    current.current = session
    const valid = () => current.current === session && !document.hidden
    const review = needsReview()
    setPhase('Starting mic')
    patch({ busy: 'Starting mic' })
    let words = ''
    try {
      const available = await window.qVoice?.available()
      if (!valid()) return
      if (!available) {
        if (!automatic) {
          patch({ warning: 'Local speech is unavailable. Press Win + H to dictate into the box.' })
          focus()
        }
        return
      }
      patch({ warning: '' })
      stopSpeaking()
      session.recorder = recordUtterance(
        () => setPhase('Listening'),
        (value) => {
          if (meter.current) meter.current.value = value
        }
      )
      const wav = await session.recorder.result
      if (!valid()) return
      if (wav) {
        setPhase('Transcribing locally')
        words = (await window.qVoice.transcribe(wav)).trim()
      }
      if (!valid()) return
      if (!words) {
        patch({ warning: 'No speech detected. Try the mic again or press Ctrl + M.' })
        return
      }
    } catch (error) {
      if (valid()) patch({ warning: issue(error) })
      return
    } finally {
      if (current.current === session) cancel()
    }
    // Release the microphone and clear the busy guard before dispatching a
    // command. handleSpeech may immediately start another job or change views.
    if (review || needsReview()) {
      patch({ draft: [q().draft, words].filter(Boolean).join(' '), warning: 'Review the transcript, then press Enter.' })
      focus()
      return
    }
    try {
      await handleSpeech(words)
    } catch (error) {
      patch({ warning: issue(error) })
    }
  }

  useEffect(() => {
    const hidden = () => {
      if (document.hidden) cancel()
    }
    document.addEventListener('visibilitychange', hidden)
    // Silent chart capture can keep timers active while the app is hidden.
    const unsubscribe = window.qVoice?.onHidden?.(cancel)
    return () => {
      unsubscribe?.()
      document.removeEventListener('visibilitychange', hidden)
      cancel()
    }
  }, [])

  useEffect(() => {
    function listen() {
      if (q().listenRequested) patch({ listenRequested: false })
      void start(true)
    }
    window.addEventListener('q-listen', listen)
    // Defer through mount so the shell can register Q's active window and
    // StrictMode can finish its development-only mount/cleanup cycle.
    const frame = q().listenRequested
      ? requestAnimationFrame(() => {
          if (q().listenRequested) listen()
        })
      : 0
    return () => {
      window.removeEventListener('q-listen', listen)
      cancelAnimationFrame(frame)
    }
  })
  function toggle() {
    if (current.current) current.current.recorder?.stop()
    else void start()
  }
  return { phase, meter, toggle, cancel }
}
export function Composer({ status }: { status: QStatus }) {
  const { lane, draft, busy, images, warning, flow, pendingVoice, link } = useQ()
  const [menu, setMenu] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const area = useRef<HTMLTextAreaElement>(null)
  const { toggle: cloud, active: cloudActive, cancel, held, seconds } = useRecording(status)
  const mic = useLocalMic(cloudActive)
  const active = cloudActive || !!mic.phase
  const toggle = cloudActive ? cloud : mic.toggle
  const mode = intent(draft, lane).lane
  const journalZone = useConfig().profile.timeZone
  const linked = useEntry(lane === 'followup' ? link : null)?.data
  const at = linked && momentsOf(linked, journalZone)?.tIn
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
        if (event.repeat || (q().busy && !mic.phase)) return
        setMenu(false)
        void toggle()
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })
  const disabled = !!busy || active
  const corrections =
    !disabled && pendingVoice?.draft === draft && pendingVoice.lane === 'log' && lane === 'log' ? speechCorrections(draft) : []
  const canInterrupt = mic.phase === 'Starting mic' || mic.phase === 'Listening'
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
              ? zoneName(journalZone) + ' time'
              : mode === 'remember'
                ? 'Save as a rule on this device'
                : linked
                  ? [linked.day, linked.instrument, linked.direction, at == null ? '' : ctClockLabel(at) + ' CT']
                      .filter(Boolean)
                      .join(' · ')
                  : 'Choose a saved trade first'}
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
          readOnly={disabled && !canInterrupt}
          placeholder={
            mic.phase
              ? mic.phase === 'Listening'
                ? lane === 'log'
                  ? 'Tell me the market, long or short, and what you saw.'
                  : 'Pause when finished or press Stop.'
                : mic.phase + '…'
              : cloudActive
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
          onChange={(e) => {
            if (canInterrupt) mic.cancel()
            patch({ draft: e.target.value, warning: '', pendingVoice: undefined })
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault()
              submit()
            }
          }}
        />
        {mic.phase ? (
          <div className="qc-tools qc-record qc-local">
            <span role="status" className="qc-listening">
              {mic.phase}
              {mic.phase === 'Listening' && <progress ref={mic.meter} max={1} value={0} aria-label="Microphone level" />}
            </span>
            <div className="qb-spacer" />
            <button type="button" className="qb-action" onClick={mic.cancel} title="Discard recording · Esc">
              Discard
            </button>
            {mic.phase === 'Listening' && (
              <button type="button" className="qc-send" onClick={mic.toggle} title="Finish speaking · Ctrl+M">
                <Square size={11} fill="currentColor" /> Stop
              </button>
            )}
          </div>
        ) : cloudActive ? (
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
                {status.canTranscribe && (
                  <button onClick={() => void cloud()}>
                    <Mic />
                    Dictate via OpenAI
                  </button>
                )}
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
              title="Speak to Q · On-device transcription · Ctrl+M"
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
      {!mic.phase && (warning || busy) && (
        <div className={'qc-feedback' + (warning ? ' warn' : '')} role="status">
          {busy ? busy + '…' : warning}
        </div>
      )}
      {corrections.length > 0 && pendingVoice && (
        <div className="q-row q-next">
          {corrections.map((correction) => (
            <button
              key={correction.label}
              type="button"
              className="qb-action"
              onClick={() => {
                patch({ draft: correction.text, pendingVoice: { ...pendingVoice, draft: correction.text } })
                focus()
              }}
            >
              {correction.label}
            </button>
          ))}
        </div>
      )}
      {mic.phase ? (
        <div className="qc-disclosure">
          On-device mic · 45s max · Esc discards.{' '}
          {needsReview()
            ? 'Text goes into your draft.'
            : status.provider === 'openai'
              ? 'Review questions before sending to OpenAI.'
              : 'Q responds after a pause.'}
        </div>
      ) : cloudActive ? (
        <div className="qc-disclosure">90s max · Transcribe or Ctrl+M sends audio to OpenAI. Esc discards.</div>
      ) : (
        status.provider === 'openai' && (
          <div className="qc-disclosure">
            {mode === 'ask'
              ? 'OpenAI · Sends questions, attachments and enabled context. Mic audio stays local.'
              : 'Local save · Enabled cloud speech uses OpenAI.'}
          </div>
        )
      )}
    </div>
  )
}
