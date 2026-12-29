import { useEffect, useRef, useState } from 'react'
import { PAGE_CAME } from '../../state/pageStore'
import { ArrowLeft, ArrowRight, ArrowUpRight, BookOpen, CheckCircle2, ChevronRight, Search } from 'lucide-react'
import { getStatus } from '../QProvider'
import { findLesson, lessons, searchLessons, tracks, type Lesson, type Track } from './catalog'
import { fieldwork } from './fieldwork'
import { simply } from './simply'
import { instruments, path, replayHelp, sources, tv } from './sources'
import './classroom.css'

interface Props {
  initialTopic?: string
  tradeContext?: string
  onAsk: (q: string) => void
  onBack: () => void
}
type Symbol = (typeof instruments)[number]
type Progress = { done: string[]; current: string; step: number; route: boolean; symbol: Symbol; notes: Record<string, string> }
const key = 'tn.q.study.v2'
function read(): Progress {
  const empty: Progress = { done: [], current: '', step: 0, route: false, symbol: 'MES', notes: {} }
  try {
    const data = JSON.parse(localStorage.getItem(key) ?? 'null')
    if (!data) return empty
    const ids = new Set(lessons.map((l) => l.id))
    return {
      done: lessons.filter((l) => data.done?.includes(l.id)).map((l) => l.id),
      current: ids.has(data.current) ? data.current : '',
      route: data.route === true,
      step: data.step === 1 ? 1 : 0,
      symbol: instruments.includes(data.symbol) ? data.symbol : 'MES',
      notes: Object.fromEntries(
        Object.entries(data.notes ?? {}).filter(([id, n]) => ids.has(id) && typeof n === 'string')
      ) as Record<string, string>
    }
  } catch {
    return empty
  }
}
function External({ url, children, primary = false }: { url: string; children: React.ReactNode; primary?: boolean }) {
  const [failed, warn] = useState(false)
  async function follow() {
    try {
      warn(!(await window.tn.openExternal(url)))
    } catch {
      warn(true)
    }
  }
  return (
    <>
      <button className={primary ? 'ql-next' : 'ql-link'} type="button" title={url} onClick={follow}>
        {children}
        <ArrowUpRight size={15} />
      </button>
      {failed && (
        <p role="alert">
          Open this address in your browser
          <br />
          {url}
        </p>
      )}
    </>
  )
}

/** The lesson in one plain line, with an example he can copy on his chart. Opens where he taps. */
function Simply({ lesson }: { lesson: Lesson }) {
  const [open, show] = useState(false)
  const words = simply[lesson.id]!
  if (!open)
    return (
      <button type="button" className="ql-link" onClick={() => show(true)}>
        Explain more simply
      </button>
    )
  return (
    <div className="ql-simply">
      <strong>{words.plain}</strong>
      <ol>
        {words.example.map((step) => (
          <li key={step}>{step}</li>
        ))}
      </ol>
      <small>Made-up MES prices. One point is $5 a contract, one tick (0.25) is $1.25.</small>
    </div>
  )
}

function ExampleLink({ lesson }: { lesson: Lesson }) {
  const example = sources[lesson.id]
  if (!example) return null
  return (
    <div className="ql-source">
      <div className="ql-overline">{new URL(example.url).hostname.replace(/^www\./, '')}</div>
      <h3>{example.title}</h3>
      <p>{example.look}</p>
      <div className="ql-actions">
        <External url={example.url} primary>
          Open example
        </External>
      </div>
    </div>
  )
}

function TradingView({ symbol, choose, minutes }: { symbol: Symbol; choose: (s: Symbol) => void; minutes: 5 | 15 | 60 }) {
  return (
    <div className="ql-tv">
      <div className="ql-actions">
        <select aria-label="TradingView instrument" value={symbol} onChange={(e) => choose(e.currentTarget.value as Symbol)}>
          {instruments.map((s) => (
            <option key={s} value={s}>
              {s}1!
            </option>
          ))}
        </select>
        <External url={tv(symbol, minutes)}>TradingView · {minutes === 60 ? '1h' : minutes + 'm'}</External>
        <External url={replayHelp}>Replay guide</External>
      </div>
      <p className="ql-notice">
        Opens a continuous futures chart in your browser. Choose a session and verify the interval. Data can be delayed. Replay
        depth, real-time CME data and some chart types may require a plan or exchange subscription.
      </p>
    </div>
  )
}
export default function Classroom({ initialTopic = '', tradeContext, onAsk, onBack }: Props) {
  const [progress, store] = useState(read)
  // Lessons and notes from his other computer: read again, or the next click here would write over them.
  useEffect(() => {
    const again = (event: Event): void => {
      if ((event as CustomEvent<string[]>).detail.includes(key)) store(read())
    }
    window.addEventListener(PAGE_CAME, again)
    return () => window.removeEventListener(PAGE_CAME, again)
  }, [])
  const [current, set] = useState(() => findLesson(initialTopic))
  const [route, follow] = useState(false)
  const [step, stage] = useState(0)
  const [query, search] = useState(current ? '' : initialTopic)
  const [track, filter] = useState<Track>()
  const [failed, warn] = useState(false)
  // Talking a lesson through takes an AI on this PC; what Q knows by itself stands here already.
  const [talks, setTalks] = useState(false)
  useEffect(() => {
    void getStatus(true).then((status) => setTalks(status.provider !== 'off'), () => {})
  }, [])
  const top = useRef<HTMLElement>(null)
  const resume = lessons.find((l) => l.id === progress.current)
  const done = progress.done
  const rows = searchLessons(query, track).filter((l) => !!sources[l.id])
  const sequence = path.findIndex((s) => s.id === current?.id)
  const item = route ? path[sequence] : undefined
  const advance = path[sequence + 1]
  const next = item
    ? advance && findLesson(advance.id)
    : lessons.find((l) => sources[l.id] && l.category === current?.category && l.id !== current?.id && !done.includes(l.id))
  const advanced = current && fieldwork[current.id]
  const notes = current ? (progress.notes[current.id] ?? '') : ''
  function write(patch: Partial<Progress>) {
    const data = { ...progress, ...patch }
    store(data)
    try {
      localStorage.setItem(key, JSON.stringify(data))
      warn(false)
    } catch {
      warn(true)
    }
  }
  function select(l: Lesson, along = false, s = 0) {
    set(l)
    stage(s)
    follow(along)
    write({ current: l.id, route: along, step: s })
  }
  function library() {
    set(undefined)
    stage(0)
    follow(false)
    search('')
    filter(undefined)
  }
  function finish() {
    if (!current) return
    const ids = [...new Set([...done, current.id])]
    if (next) {
      set(next)
      stage(0)
    } else library()
    write({ done: ids, current: next?.id ?? '', step: 0, route: !!item && !!next })
  }
  useEffect(() => {
    top.current?.scrollIntoView({ block: 'start', behavior: 'instant' })
  }, [current, step])
  function ask() {
    if (!current) return
    onAsk(
      [
        'Help me check my reading of ' + current.title + '. Ask for missing evidence before drawing a conclusion.',
        item?.question,
        notes ? 'My observation · ' + notes : '',
        tradeContext ? 'My trade · ' + tradeContext : ''
      ]
        .filter(Boolean)
        .join('\n')
    )
  }
  return (
    <section className="q-learn" aria-label="Study links" ref={top}>
      <div className="ql-bar">
        <button type="button" className="ql-link" onClick={current ? library : onBack}>
          <ArrowLeft size={15} />
          {current ? 'All topics' : 'Back to Q'}
        </button>
        <span className="ql-count">
          <CheckCircle2 size={14} />
          {done.length} / {Object.keys(sources).length} reviewed
        </span>
      </div>
      {failed && <p role="alert">This device couldn’t save your study notes.</p>}
      {!current ? (
        <>
          <h2>Learn</h2>
          {!query && !track && (
            <>
              <button
                className="ql-feature"
                onClick={() =>
                  resume && progress.route ? select(resume, true, progress.step) : select(findLesson(path[0].id)!, true)
                }
              >
                <span className="ql-feature-label">
                  <span className="ql-overline">TradingView · 6 steps</span>
                  <strong>Direction &amp; entry</strong>
                  <span>
                    Start on the hourly chart, mark two possible destinations, then check whether the entry was worth taking.
                  </span>
                  <b>
                    {progress.route && resume ? 'Continue' : 'Start with the bigger picture'} <ArrowRight size={15} />
                  </b>
                </span>
              </button>
              {resume && !progress.route && (
                <button className="ql-link" onClick={() => select(resume, false, progress.step)}>
                  <BookOpen size={15} /> Resume · {resume.title} <ChevronRight size={14} />
                </button>
              )}
            </>
          )}
          <label className="ql-search">
            <Search size={17} />
            <input
              type="search"
              placeholder="Find a topic, like IFVG or footprint"
              aria-label="Find a topic"
              value={query}
              onChange={(e) => search(e.currentTarget.value)}
            />
          </label>
          <div className="ql-tabs" role="group" aria-label="Filter topics">
            <button type="button" aria-pressed={!track} onClick={() => filter(undefined)}>
              All
            </button>
            {tracks.map((t) => (
              <button type="button" key={t} aria-pressed={track === t} onClick={() => filter(t)}>
                {t}
              </button>
            ))}
          </div>
          <p className="ql-notice">Examples open on their original websites. Q keeps your place and your notes here.</p>
          {!rows.length && (
            <button className="ql-link" onClick={library}>
              No matches · Clear filters
            </button>
          )}
          <div className="ql-catalog">
            {rows.map((l) => (
              <button key={l.id} className="ql-row" onClick={() => select(l)}>
                <span>
                  {done.includes(l.id) && <CheckCircle2 size={15} aria-label="Completed" />}
                  {l.title}
                </span>
                <small>{l.category}</small>
                <ChevronRight size={15} />
              </button>
            ))}
          </div>
        </>
      ) : (
        <>
          <div className="ql-overline">
            {item
              ? 'Direction & entry · ' + (sequence + 1) + ' / ' + path.length
              : current.category + ' · ' + (step ? 'Advanced' : 'Start here')}
          </div>
          <h2>{item?.title ?? current.title}</h2>
          <p className="ql-summary">{current.summary}</p>
          <Simply key={current.id} lesson={current} />
          {item && (
            <>
              <TradingView symbol={progress.symbol} choose={(symbol) => write({ symbol })} minutes={item.minutes} />
              <p>{item.task}</p>
            </>
          )}
          <ExampleLink key={current.id} lesson={current} />
          {!step && !item && (
            <div className="ql-actions">
              <button className="ql-next" onClick={() => select(current, false, 1)}>
                I understand · Go deeper <ArrowRight size={14} />
              </button>
            </div>
          )}
          {(!!step || item) && (
            <>
              {advanced && !item && (
                <>
                  <h3>Test it on another session</h3>
                  <p>{advanced.test}</p>
                  <p>
                    <strong>Watch for this. </strong>
                    {advanced.warning}
                  </p>
                  {current.category !== 'Order flow' && current.category !== 'Process' && (
                    <TradingView symbol={progress.symbol} choose={(symbol) => write({ symbol })} minutes={5} />
                  )}
                </>
              )}
              <label className="ql-observe">
                <strong>{item?.question ?? 'What did you see, and what would change your mind?'}</strong>
                <textarea
                  placeholder="Optional note · saved on this device"
                  maxLength={2500}
                  rows={3}
                  value={notes}
                  onChange={(e) => write({ notes: { ...progress.notes, [current.id]: e.target.value } })}
                />
              </label>
              <div className="ql-actions">
                <button className="ql-next" onClick={finish}>
                  {next ? 'Next · ' + (item ? advance?.title : next.title) : 'Finish review'} <ArrowRight size={14} />
                </button>
                {((item && sequence > 0) || !item) && (
                  <button
                    className="ql-link"
                    onClick={() => (item ? select(findLesson(path[sequence - 1]!.id)!, true) : select(current))}
                  >
                    <ArrowLeft size={15} /> Back
                  </button>
                )}
              </div>
            </>
          )}
          {talks && (
            <button className="ql-link" onClick={ask}>
              {tradeContext ? 'Apply to my trade' : 'Discuss with Q'} <ArrowRight size={14} />
            </button>
          )}
          <p className="ql-notice">
            {talks && 'Q can’t see browser tabs. Attach a screenshot or chart data for a review. '}Third-party examples illustrate one
            interpretation. Check the source, timeframe and data before relying on a level.
          </p>
        </>
      )}
    </section>
  )
}
