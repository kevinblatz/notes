import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import {
  ArrowRight,
  ArrowLeft,
  ChevronRight,
  Clapperboard,
  FlaskConical,
  Focus,
  ScanSearch,
  NotebookText,
  Database,
  FolderOpen
} from 'lucide-react'
import { useQ, patch } from '../memory'
import { useTape } from '../tape/controller'
import { useJournal } from '../insights/evidence'
import { openJournal } from '../review'
import { useMoments, useMomentError, loadMoments } from './moments'
import { getSeries, type Series } from './data'
import { goLab, type LabRoute } from './routes'
import PriceLibrary, { intervalText } from './PriceLibrary'
import Decisions from './DecisionLog'
import { issue } from '../coach'
import './lab.css'
const Matches = lazy(() => import('../matches/Matches'))
const Behavior = lazy(() => import('../behavior/Behavior'))
const Tape = lazy(() => import('../tape/Tape'))
const Scenarios = lazy(() => import('../scenarios/Scenarios'))
const more = [
  ['scenarios', 'What if', 'Test an entry rule against later trading days.', FlaskConical],
  ['behavior', 'Behavior', 'Separate your read of direction from entry timing.', Focus]
] as const
const start: LabRoute = { panel: 'home' }

function Home({ series, exit, count }: { series?: Series; exit: () => void; count: number }) {
  const phase = useTape((s) => s.phase)
  const moments = useMoments()
  const last = moments.at(-1)
  return (
    <div className="qlab">
      <div className="lab-band">
        <button className="qb-link" onClick={exit}>
          <ArrowLeft size={15} /> Back to Q
        </button>
        <button className="qb-link" onClick={() => void openJournal()}>
          <FolderOpen size={15} /> Open Trades
        </button>
      </div>
      <div className="lab-top">
        <div>
          <div className="lab-eyebrow">
            Chicago time · {count} scored {count === 1 ? 'trade' : 'trades'}
          </div>
          <h1>Trading lab</h1>
          <p>Keep notes, chart pictures and videos together in Trades. Pick a review here.</p>
        </div>
      </div>
      <div className="lab-pair">
        <button className="lab-tile" onClick={() => goLab('replay')}>
          <span className="lab-icon">
            <Clapperboard /> <small data-active={phase === 'recording'}>{phase === 'idle' ? 'Recorder off' : phase}</small>
          </span>
          <strong>Session replay</strong>
          <span>Record your chart and jump to your fills.</span>
          <b>
            {phase === 'idle' ? 'Record or review' : 'View recorder'} <ArrowRight size={16} />
          </b>
        </button>
        <button className="lab-tile compare" onClick={() => goLab('matches')}>
          <span className="lab-icon">
            <ScanSearch /> <small>From Trades</small>
          </span>
          <strong>Similar setups</strong>
          <span>Compare charts, pre-entry notes and price history.</span>
          <b>
            Compare trades <ArrowRight size={16} />
          </b>
        </button>
      </div>
      <h2>Research</h2>
      <div className="lab-list">
        {more.map(([panel, label, text, Icon]) => (
          <button key={panel} className="lab-line" onClick={() => goLab(panel)}>
            <i>
              <Icon size={21} />
            </i>
            <div>
              <strong>{label}</strong>
              <small>{text}</small>
            </div>
            <ChevronRight size={18} />
          </button>
        ))}
      </div>
      <h2>Your data</h2>
      <div className="lab-list">
        <button className="lab-line" onClick={() => goLab('prices')}>
          <i>
            <Database size={20} />
          </i>
          <div>
            <strong>Price history</strong>
            <small>
              {series
                ? series.symbol +
                  ' · ' +
                  intervalText(series.intervalMs) +
                  ' · ' +
                  series.bars.length.toLocaleString() +
                  ' bars selected'
                : 'Load MNQ or MES from News, or add candle CSVs.'}
            </small>
          </div>
          <ChevronRight size={18} />
        </button>
        <button className="lab-line" onClick={() => goLab('moments')}>
          <i>
            <NotebookText size={20} />
          </i>
          <div>
            <strong>Decisions{last ? ' · ' + moments.length : ''}</strong>
            <small>{last ? last.text.slice(0, 112) : 'Save a plan, entry, exit or pass with your voice.'}</small>
          </div>
          <ChevronRight size={18} />
        </button>
      </div>
    </div>
  )
}
const returnHome = () => goLab()
const onReplay = (entryId: string) => goLab('replay', { entryId })
const onCompare = (entryId: string) => goLab('matches', { entryId })
export default function Lab({ openTrades, onExit }: { openTrades: () => void; onExit: () => void }) {
  const route = useQ((s) => s.lab) ?? start
  const { panel, entryId, at, image, query } = route
  const { journal, loaded, error } = useJournal()
  const markError = useMomentError()
  const [problem, warn] = useState('')
  const [current, set] = useState<Series>()
  const [prior, setPrior] = useState<LabRoute>(start)
  const loadKey = JSON.stringify([panel, entryId])
  const [ready, markReady] = useState('')
  const pending = ready !== loadKey
  const scrolling = useRef<HTMLDivElement>(null)
  useEffect(() => {
    scrolling.current?.scrollTo(0, 0)
  }, [route])
  useEffect(() => {
    let alive = true
    warn('')
    if (panel === 'home') setPrior(start)
    async function load() {
      await loadMoments().catch(() => {})
      const item = await getSeries()
      if (alive) set(item)
    }
    void load()
      .catch((e) => {
        if (alive) {
          warn(issue(e))
          set(undefined)
        }
      })
      .finally(() => {
        if (alive) markReady(loadKey)
      })
    return () => {
      alive = false
    }
  }, [loadKey, panel])
  const onData = () => {
    setPrior(route)
    goLab('prices')
  }
  const shared = { openTrades, entryId, onBack: returnHome, onData, onReplay, query, series: current }
  const waiting = (
    <div className="qlab" role="status">
      Opening Lab…
    </div>
  )
  return (
    <div ref={scrolling} className="q-scroll q-page lab-scroll" data-testid="q-lab">
      {(markError || problem || error) && (
        <div className="lab-warn" role="alert">
          {markError || problem || error}
        </div>
      )}
      <Suspense fallback={waiting}>
        {pending || (!loaded && !error) ? (
          waiting
        ) : panel === 'home' ? (
          <Home exit={onExit} series={current} count={journal.rows.length} />
        ) : panel === 'prices' ? (
          <PriceLibrary
            selected={current}
            returnTo={prior.panel}
            onBack={() => patch({ lab: prior })}
            onUse={(series) => {
              set(series)
              patch({
                lab: prior.panel === 'scenarios' && !prior.query ? { ...prior, query: 'What if I kept my original stop?' } : prior
              })
            }}
          />
        ) : panel === 'moments' ? (
          <Decisions entryId={entryId} openTrades={openTrades} onBack={returnHome} />
        ) : panel === 'scenarios' ? (
          <Scenarios {...shared} />
        ) : panel === 'behavior' ? (
          <Behavior {...shared} />
        ) : panel === 'matches' ? (
          <Matches {...shared} image={image} initialAt={at} excludeId={route.excludeId} />
        ) : (
          <Tape {...shared} at={at} onCompare={onCompare} />
        )}
      </Suspense>
    </div>
  )
}
