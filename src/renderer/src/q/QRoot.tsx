import { Fragment, useMemo, useState, useEffect, useLayoutEffect, useRef, lazy, Suspense } from 'react'
import {
  ArrowUpRight,
  ArrowLeft,
  PanelsTopLeft,
  BookOpen,
  ChevronRight,
  History,
  Settings2,
  NotebookPen,
  ChartColumn,
  FileDown,
  ScanLine,
  X,
  AudioLines,
  Trash2,
  Undo2,
  ZoomIn,
  Plus
} from 'lucide-react'
import { useTradesOnce } from '../trades/select'
import { tradeTitle } from '../trades/format'
import { isSaidOnly } from '@shared/trades/math'
import { withoutQuotedNotes } from '@shared/trades/quotedNotes'
import { ErrorBoundary } from '../components/ErrorBoundary'
import { appNow, useStore } from '../state/store'
import { toast } from '../state/actions'
import { openEntry } from '../trades/actions'
import { openJournal } from './review'
import { entryById } from '../trades/store'
import { addLine, forget, hasDraft, navigate, newDay, patch, preference, q, save, startThread, toToday, useQ, type Navigation, type Line } from './memory'
import { takeLines, wholeChat } from './notesFile'
import { issue, send } from './coach'
import { useEvidence } from './insights/evidence'
import { Composer, focus, prompt } from './Composer'
import { getStatus, type QStatus } from './QProvider'
import { findLesson } from './learn/catalog'
import { requestListen } from './activation'
import { canUndoCapture, undoCapture, reviewDownloads } from './capture/log'
import { stopSpeaking } from './voice/VoicePicker'
import { audioState, observeAudio } from './voice/playback'
import { useSyncExternalStore } from 'react'
import { Mark, Signal } from './Signal'
import { CT, ctParts, tradeDay } from '@shared/bias/clock'
import { dayLabel } from '@shared/trades/query'
import type { DayKey } from '@shared/trades/types'
import { goLab, panelNames } from './research/routes'
import { NoteAnswerCard } from './notes/NoteCards'
import './coach.css'
const Lab = lazy(() => import('./research/Lab'))
const CandleReview = lazy(() => import('./candles/CandleReview'))
const Insights = lazy(() => import('./insights/Insights'))
const Classroom = lazy(() => import('./learn/Classroom'))
const Settings = lazy(() => import('./QSettings'))
const OrderFlow = lazy(() => import('./orderflow/OrderFlow').then((m) => ({ default: m.OrderFlow })))
function back() {
  navigate('home')
  focus()
}
function goLesson(topic = '', study = '') {
  navigate('learn', { topic, study })
}
function goInsights(query = '') {
  navigate('insights', { query })
}
function propose(question: string) {
  if (hasDraft()) {
    navigate('home', { warning: 'Finish or clear your current draft before starting a different question.' })
    focus()
    return
  }
  prompt(question)
}
function askNow(question: string, local: boolean) {
  if (hasDraft()) return
  prompt(question)
  if (local) void send()
}
function settings(settings: ReturnType<typeof q>['settings']) {
  navigate('settings', { settings })
}
function showDate(at: number) {
  return new Date(at).toLocaleString('en-US', {
    timeZone: CT,
    timeZoneName: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit'
  })
}

function Charts({ line }: { line: Line }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [selected, set] = useState(0)
  const [hide, toggle] = useState(false)
  const marks = (i: number) => line.marks?.filter((m) => m.image === i) ?? []
  function picture(img: string, i: number) {
    return (
      <div className="q-picture">
        <img src={img} alt={'Submitted chart ' + (i + 1)} />
        {!hide &&
          marks(i).map((m, j) => (
            <span key={j} title={m.label} style={{ left: m.x * 100 + '%', top: m.y * 100 + '%' }}>
              {j + 1}
            </span>
          ))}
      </div>
    )
  }
  function labels(i: number) {
    return (
      !hide &&
      marks(i).length > 0 && (
        <div className="q-labels">
          {marks(i).map((m, j) => (
            <span key={j}>
              <b>{j + 1}</b>
              {m.label}
            </span>
          ))}
        </div>
      )
    )
  }
  const current = line.images?.[selected]
  if (!current) return null
  return (
    <div className="q-charts">
      {line.images?.map((img, i) => (
        <div key={i}>
          <button
            title="Enlarge"
            className="q-enlarge"
            onClick={() => {
              set(i)
              dialog.current?.showModal()
            }}
          >
            {picture(img, i)}
            <ZoomIn size={20} />
          </button>
          {labels(i)}
        </div>
      ))}
      <div className="q-caption">
        Charts stay in this session. {line.marks?.length ? 'Check model marks against the original.' : ''}
      </div>
      <dialog ref={dialog} className="q-modal">
        <div className="q-row">
          <b>Chart {selected + 1}</b>
          <div className="qb-spacer" />
          <button className="qb-action" onClick={() => toggle(!hide)}>
            {hide ? 'Show marks' : 'Hide marks'}
          </button>
          <button className="qb-icon" aria-label="Close chart" onClick={() => dialog.current?.close()}>
            <X size={20} />
          </button>
        </div>
        {picture(current, selected)}
        {labels(selected)}
      </dialog>
    </div>
  )
}
async function undoNote(line: Line) {
  if (q().busy || !line.entry) return
  patch({ busy: 'Undoing', warning: '' })
  try {
    if (!(await undoCapture(line.entry))) {
      patch({ warning: 'I couldn’t undo this change. Check the entry in Trades.' })
      return
    }
    stopSpeaking()
    if (line.decision)
      await import('./research/moments')
        .then((m) => m.removeMoment(line.decision!))
        .catch(() => patch({ warning: 'Removed from Trades. Your words to Q could not be taken back: they still stand on that day.' }))
    const state = q()
    patch({
      lines: state.lines.map((item) =>
        item.id === line.id ? { ...item, entry: undefined, source: 'Undone', text: 'Removed this change from Trades.' } : item
      ),
      ...(state.link === line.entry ? { link: '', lane: state.lane === 'followup' ? 'ask' : state.lane } : {})
    })
    save()
  } catch (error) {
    patch({ warning: issue(error) })
  } finally {
    patch({ busy: '' })
  }
}
function unremember(line: Line) {
  forget(line.fact!)
  patch({ lines: q().lines.map((item) => (item.id === line.id ? { ...item, fact: undefined, source: 'Undone', text: 'Taken out of memory.' } : item)) })
  save()
}
function Bubble({ line, nav, latest, last }: { line: Line; nav: Navigation; latest: boolean; last: boolean }) {
  const you = line.who === 'You'
  const undoFact = useQ((s) => last && !!line.fact && s.facts.some((fact) => fact.id === line.fact))
  const lesson = line.topic ? findLesson(line.topic) : undefined
  return (
    <article className={you ? 'q-line you' : 'q-line'}>
      <div className="q-by">
        {!you && <Mark size={17} />}
        <b>{line.who}</b>
        <span title={line.engineModel || undefined}>{line.engine === 'ollama' && line.source === line.engineModel ? 'Local AI' : line.source}</span>
        {you && !!line.chartCount && (
          <span>
            {' '}
            · {line.chartCount} chart{line.chartCount === 1 ? '' : 's'}
          </span>
        )}
        <time>{showDate(line.at)}</time>
      </div>
      <div className="q-bubble">{line.shown ?? line.text}</div>
      {/* A model's answer to his notes around a trade: shown here, never kept (shared/trades/quotedNotes.ts NOTES_ANSWER). */}
      {line.shown !== undefined && <p className="q-caption">{line.text}</p>}
      {!you && <NoteAnswerCard timeline={line.timeline} reads={line.reads} nav={nav} />}
      {line.heard && line.heard !== line.text && (
        <details className="q-caption q-heard">
          <summary>What Q heard</summary>
          {line.heard}
        </details>
      )}
      {!!line.images?.length && <Charts line={line} />}
      {!you && (
        <div className="q-row q-next">
          {line.entry && (
            <>
              <button
                className="qb-action"
                onClick={() => {
                  if (!entryById(line.entry!)) {
                    patch({ warning: 'This trade is no longer in the journal.' })
                    return
                  }
                  openEntry(line.entry!)
                  nav.openTrades()
                }}
              >
                View trade <ArrowUpRight size={13} />
              </button>
              <button
                className="qb-action"
                onClick={() => {
                  patch({ lane: 'followup', link: line.entry! })
                  focus()
                }}
              >
                <Plus size={14} />
                Add to trade
              </button>
              {latest && canUndoCapture(line.entry) && (
                <button className="qb-action" disabled={!!q().busy} onClick={() => void undoNote(line)}>
                  <Undo2 size={14} /> Undo
                </button>
              )}
            </>
          )}
          {undoFact && (
            <button className="qb-action" onClick={() => unremember(line)}>
              <Undo2 size={14} /> Undo
            </button>
          )}
          {line.research && (
            <button
              className="qb-action"
              onClick={() => goLab(line.research!, { query: line.researchQuery, image: line.images?.[0] })}
            >
              {panelNames[line.research]} <ChevronRight size={14} />
            </button>
          )}
          {line.evidence && (
            <button className="qb-action" onClick={() => goInsights(line.evidence)}>
              View matches <ChevronRight size={14} />
            </button>
          )}
          {lesson && (
            <button
              className="qb-action"
              onClick={() =>
                // The trade's own words: his notes quoted onto it stay in his notes, out of Learn's draft and Q's chat.
                goLesson(lesson.id, line.entry ? withoutQuotedNotes(entryById(line.entry)?.data.rawText ?? '').slice(0, 450) : line.evidence?.slice(0, 450))
              }
            >
              <BookOpen size={14} />
              {lesson.title}
            </button>
          )}
          {line.images && (
            <button
              className="qb-action"
              onClick={() => {
                if (q().images.length) {
                  patch({ warning: 'Remove the current image before reusing this chart.' })
                  return
                }
                patch({ images: line.images!.slice(0, 1) })
                focus()
              }}
            >
              Reuse first chart
            </button>
          )}
        </div>
      )}
    </article>
  )
}
/** One chat of History: its lines in the order they were said, under the trading day of the last. */
interface Chat {
  id: string
  said: Line[]
  day: DayKey
}
function chatsOf(lines: Line[]): Chat[] {
  const threads = new Map<string, Line[]>()
  for (const line of lines) {
    const said = threads.get(line.thread)
    if (said) said.push(line)
    else threads.set(line.thread, [line])
  }
  return [...threads]
    .map(([id, said]) => ({ id, said, at: said.at(-1)!.at }))
    .sort((a, b) => b.at - a.at)
    .map(({ id, said, at }) => ({ id, said, day: tradeDay(at) }))
}
function Threads() {
  const lines = useQ((s) => s.lines)
  const today = tradeDay(appNow())
  const [query, set] = useState('')
  const [short, setShort] = useState(false)
  useEffect(() => void wholeChat().catch(() => setShort(true)), [])
  const chats = useMemo(() => chatsOf(lines), [lines])
  const words = query.trim().toLowerCase()
  const found = chats.flatMap(({ id, said, day }) => {
    const first = said.find((line) => line.text.toLowerCase().includes(words))
    return first ? [{ id, first, day, last: said.at(-1)!, count: said.length }] : []
  })
  async function remove(id: string) {
    try {
      const back = await takeLines((line) => line.thread === id)
      toast('Chat deleted', { action: { label: 'Undo', run: back } })
    } catch {
      toast('This chat could not be deleted. Try again.', { kind: 'error' })
    }
  }
  return (
    <div className="q-history">
      <button className="qb-link" onClick={back}>
        <ArrowLeft size={16} /> Log
      </button>
      <h2>Conversations</h2>
      <input
        value={query}
        onChange={(e) => set(e.target.value)}
        placeholder="Find a conversation"
        aria-label="Find conversation"
      />
      {short && <p className="q-caption">Your earlier chats could not be read just now. Open History again.</p>}
      {found.map(({ id, first, day, last, count }, n) => (
        <Fragment key={id}>
          {day !== found[n - 1]?.day && <h3>{dayLabel(day, today)}</h3>}
          <div className="q-row">
            <button
              className="q-thread"
              onClick={() => {
                startThread(id)
                back()
              }}
            >
              <b>{first.text.slice(0, 104)}</b>
              <small>
                {showDate(last.at)} · {count} messages
              </small>
            </button>
            <button className="qb-icon" title="Delete chat" onClick={() => void remove(id)}>
              <Trash2 size={16} />
            </button>
          </div>
        </Fragment>
      ))}
      {!found.length && <p>{chats.length ? 'Nothing found.' : 'Your first question will appear here.'}</p>}
      <p className="q-caption">Deleting a chat keeps your trade entries and saved rules.</p>
    </div>
  )
}
function Home({ status, nav }: { status: QStatus; nav: Navigation }) {
  const { lines, thread, reminders, busy } = useQ()
  const all = useTradesOnce()
  const recent = useMemo(
    () =>
      [...all]
        .filter((t) => t.data.kind === 'trade' && !t.data.missed)
        .sort(
          (a, b) =>
            b.data.day.localeCompare(a.data.day) ||
            (b.data.imported?.tIn ?? b.data.loggedAt) - (a.data.imported?.tIn ?? a.data.loggedAt)
        )
        .slice(0, 4),
    [all]
  )
  const ev = useEvidence('')
  const audio = useSyncExternalStore(observeAudio, audioState)
  const receipt = lines.findLast((line) => line.who === 'Q' && !!line.entry)
  const chat = lines.filter((l) => l.thread === thread)
  const scroller = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = scroller.current
    if (el) el.scrollTop = chat.length ? el.scrollHeight : 0
  }, [chat.length, thread])
  const last = reminders[0]
  const [dismiss, clear] = useState('')
  const note =
    last &&
    last !== dismiss &&
    (last.startsWith(ctParts(appNow()).day) || (/^event-/.test(last) && Number(last.split('|')[0]?.slice(6)) > appNow()))
      ? last.split('|').slice(1).join('|')
      : ''
  const onImport = async () => {
    if (busy) return
    patch({ busy: 'Finding exports' })
    try {
      const r = await reviewDownloads()
      addLine('Q', r.message, { source: 'Tradesyncer' })
    } catch (e) {
      patch({ warning: issue(e) })
    } finally {
      patch({ busy: '' })
    }
  }
  const badge = status.provider === 'openai' ? 'OpenAI' : 'Local'
  return (
    <div className="q-home">
      <div className="q-sub">
        <button className="qb-link" title="AI and privacy" onClick={() => settings('model')}>
          <i className="q-dot" />
          {badge} <ChevronRight size={13} />
        </button>
        <div className="qb-spacer" />
        {chat.length > 0 && (
          <button className="qb-link" onClick={() => void openJournal()}>
            Trades <ArrowUpRight size={14} />
          </button>
        )}
        {audio.playing === 'reply' && (
          <button className="qb-link" onClick={stopSpeaking}>
            Stop audio
          </button>
        )}
        <button className="qb-link" onClick={() => navigate('history')}>
          <History size={16} /> History
        </button>
        <button className="qb-link" onClick={() => settings('voice')}>
          <AudioLines size={16} /> Voices
        </button>
      </div>
      {audio.problem && <div className="qc-feedback warn">{audio.problem}</div>}
      <div ref={scroller} className="q-scroll q-conversation">
        {chat.length ? (
          <div className="q-feed">
            {chat.map((line) => (
              <ErrorBoundary key={line.id} where="a line in Q" instead={<p className="note-words">{line.shown ?? line.text}</p>}>
                <Bubble line={line} nav={nav} latest={line.id === receipt?.id} last={line === chat.at(-1)} />
              </ErrorBoundary>
            ))}
          </div>
        ) : (
          <div className="q-landing">
            <div className="q-log-head">
              <div>
                <div className="q-kicker">
                  {new Date(appNow()).toLocaleDateString('en-US', {
                    timeZone: CT,
                    weekday: 'long',
                    month: 'long',
                    day: 'numeric'
                  })}
                </div>
                <h1>Trade log</h1>
              </div>
              <Signal />
            </div>
            {note && (
              <div className="q-note">
                {note}
                <button onClick={() => clear(last!)} aria-label="Dismiss reminder">
                  <X size={15} />
                </button>
              </div>
            )}
            <Composer status={status} />
            <div className="q-suggestions">
              <button onClick={() => goLab('matches')}>
                <ScanLine />
                Similar trades
              </button>
              <button
                disabled={hasDraft()}
                onClick={() =>
                  askNow(
                    recent.length ? 'What stands out in my trading history?' : 'When am I most profitable by entry hour?',
                    status.provider !== 'openai'
                  )
                }
              >
                <ChartColumn />
                {recent.length ? 'What stands out?' : 'Best hours'}
              </button>
              <button disabled={!!busy} onClick={() => void onImport()}>
                <FileDown />
                Import CSV
              </button>
            </div>
            <div className="q-recent">
              <div className="q-row">
                <h2>Recent trades</h2>
                <div className="qb-spacer" />
                <button className="qb-link" onClick={() => void openJournal()}>
                  View all <ChevronRight size={14} />
                </button>
              </div>
              {recent.map(({ id, data: d }) => (
                <button
                  key={id}
                  className="q-recent-row"
                  onClick={() => {
                    openEntry(id)
                    nav.openTrades()
                  }}
                >
                  <div>
                    <b>{tradeTitle(d)}</b>
                    <small>{d.rawText.trim() || 'No note yet'}</small>
                  </div>
                  <span>
                    {d.day}
                    {isSaidOnly(d) ? ' · Said only' : !d.imported && d.entryPrice === null && d.outcome === null ? ' · Note' : ''}
                  </span>
                  <ArrowUpRight size={15} />
                </button>
              ))}
              {!recent.length && (
                <p>
                  {ev.error ||
                    (!ev.loaded
                      ? 'Loading trades…'
                      : 'Try “Hey Q, log a trade. Long MES after a sweep of the London low.” Import your fills later.')}
                </p>
              )}
            </div>
          </div>
        )}
      </div>
      {chat.length > 0 && (
        <div className="q-dock">
          <Composer status={status} />
        </div>
      )}
      <div className="q-foot">
        {!!chat.length && (
          <>
            <button onClick={() => void onImport()} disabled={!!busy}>
              Import CSV
            </button>
            <span>·</span>
          </>
        )}
        <button onClick={() => settings('memory')}>Memory</button>
        <span>·</span>
        <button onClick={() => settings('reminders')}>Reminders</button>
        <span>·</span>
        <button onClick={nav.openNews}>News</button>
      </div>
    </div>
  )
}
export default function QRoot(nav: Navigation) {
  const { screen, query, topic, study, error, told } = useQ()
  const [status, setStatus] = useState<QStatus>({ provider: 'off', hasKey: false, canTranscribe: false, model: '', cloud: false, storedKey: false })
  const shortcut = useStore((s) => s.prefs.hotkeys.askQ)
  useEffect(() => {
    if (!q().prefs.activatedAt) preference({ activatedAt: appNow() })
    getStatus()
      .then(setStatus)
      .catch((e) => patch({ warning: issue(e) }))
    window.addEventListener('q-focus', back)
    return () => {
      window.removeEventListener('q-focus', back)
      stopSpeaking()
    }
  }, [])
  // A new trading day starts on a clean page, before he sees yesterday's; left open overnight, when he comes back to it.
  useLayoutEffect(() => {
    newDay()
    window.addEventListener('focus', newDay)
    document.addEventListener('visibilitychange', newDay)
    return () => {
      window.removeEventListener('focus', newDay)
      document.removeEventListener('visibilitychange', newDay)
    }
  }, [])
  useEffect(() => {
    document.querySelector('.q-page')?.scrollTo(0, 0)
  }, [screen, topic])
  return (
    <section className="q-root" data-testid="q-root" aria-label="Q trading assistant">
      <header className="q-header">
        <button
          title={shortcut.enabled ? shortcut.accelerator : 'Q log'}
          className="q-logo"
          aria-label="Open Q log"
          onClick={() => {
            back()
            requestListen()
          }}
        >
          <Mark size={26} />
        </button>
        <nav>
          <button
            aria-current={screen === 'home' ? 'page' : undefined}
            onClick={() => {
              if (screen === 'home') toToday()
              back()
              document.querySelector('.q-conversation')?.scrollTo(0, 0)
            }}
          >
            <NotebookPen /> Log
          </button>
          <button aria-current={screen === 'insights' ? 'page' : undefined} onClick={() => goInsights()}>
            <ChartColumn /> Stats
          </button>
          <button aria-current={screen === 'lab' ? 'page' : undefined} onClick={() => goLab()}>
            <PanelsTopLeft /> Lab
          </button>
          <button aria-current={screen === 'learn' ? 'page' : undefined} onClick={() => goLesson()}>
            <BookOpen /> Learn
          </button>
        </nav>
        <button className="qb-icon" aria-label="Q settings" title="Q settings" onClick={() => settings('model')}>
          <Settings2 size={19} />
        </button>
      </header>
      {error && (
        <div role="alert" className="qc-feedback warn">
          {error}
        </div>
      )}
      {told && (
        <div role="status" className="q-note">
          {told}
          <button
            aria-label="Dismiss"
            onClick={() => {
              patch({ told: '' })
              save()
            }}
          >
            <X size={15} />
          </button>
        </div>
      )}
      <ErrorBoundary key={screen} where={`Q, ${screen}`}>
        {screen === 'home' ? (
          <Home status={status} nav={nav} />
        ) : screen === 'lab' ? (
          <Suspense fallback={<div className="q-width">Opening Lab…</div>}>
            <Lab openTrades={nav.openTrades} onExit={back} />
          </Suspense>
        ) : (
          <div className="q-scroll q-page">
            <div className="q-width">
              <Suspense fallback={<p>Opening…</p>}>
                {screen === 'insights' && <Insights query={query} onAsk={propose} onBack={back} openTrades={nav.openTrades} />}
                {screen === 'learn' && <Classroom initialTopic={topic} tradeContext={study} onAsk={propose} onBack={back} />}
                {screen === 'settings' && <Settings status={status} onChange={setStatus} onBack={back} />}
                {screen === 'history' && <Threads />}
                {screen === 'candles' && (
                  <CandleReview
                    onBack={back}
                    onUse={(flow) => {
                      patch({ flow, lane: 'ask' })
                      back()
                    }}
                  />
                )}
                {screen === 'flow' && (
                  <OrderFlow
                    onBack={back}
                    onUse={(flow) => {
                      patch({ flow, lane: 'ask' })
                      back()
                    }}
                  />
                )}
              </Suspense>
            </div>
          </div>
        )}
      </ErrorBoundary>
    </section>
  )
}
