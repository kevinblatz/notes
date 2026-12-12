import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowRight,
  ArrowLeft,
  ChevronRight,
  Clapperboard,
  FlaskConical,
  Focus,
  History,
  ScanSearch,
  NotebookText,
  Database,
  FileDown
} from 'lucide-react'
import { momentsOf } from '@shared/trades/import/entry'
import { useAllEntries, useConfig } from '../../trades/select'
import { useQ, patch } from '../memory'
import { useTape } from '../tape/controller'
import { useJournal } from '../insights/evidence'
import { reviewDownloads } from '../capture/log'
import { useMoments, useMomentError, loadMoments } from './moments'
import { catalog, getSeries, type Series } from './data'
import { practiceBars, coversMarket } from './series'
import { goLab, type LabRoute } from './routes'
import PriceLibrary, { intervalText } from './PriceLibrary'
import Decisions from './DecisionLog'
import { issue } from '../coach'
import './lab.css'
const Machine = lazy(() => import('../machine/TimeMachine'))
const Matches = lazy(() => import('../matches/Matches'))
const Behavior = lazy(() => import('../behavior/Behavior'))
const Tape = lazy(() => import('../tape/Tape'))
const Scenarios = lazy(() => import('../scenarios/Scenarios'))
const more = [
  ['matches', 'Similar setups', 'Compare charts, price structure and your notes.', ScanSearch],
  ['scenarios', 'What if', 'Test an entry rule against later trading days.', FlaskConical],
  ['behavior', 'Behavior', 'Separate your read of direction from entry timing.', Focus]
] as const
const start: LabRoute = { panel: 'home' }

function Home({ series, exit, count }: { series?: Series; exit: () => void; count: number }) {
  const phase = useTape((s) => s.phase)
  const moments = useMoments()
  const [error, report] = useState('')
  const [busy, wait] = useState(false)
  const last = moments.at(-1)
  return (
    <div className="qlab">
      <div className="lab-band">
        <button className="qb-link" onClick={exit}>
          <ArrowLeft size={15} /> Back to Q
        </button>
        <button
          className="qb-link"
          disabled={busy}
          onClick={async () => {
            wait(true)
            try {
              await reviewDownloads()
            } catch (e) {
              report(issue(e))
            } finally {
              wait(false)
            }
          }}
        >
          <FileDown size={15} /> Import fills
        </button>
      </div>
      {error && <p className="lab-warn">{error}</p>}
      <div className="lab-top">
        <div>
          <div className="lab-eyebrow">
            Chicago time · {count} scored {count === 1 ? 'trade' : 'trades'}
          </div>
          <h1>Trading lab</h1>
        </div>
      </div>
      <div className="lab-pair">
        <button className="lab-tile" onClick={() => goLab('replay')}>
          <span className="lab-icon">
            <Clapperboard /> <small data-active={phase === 'recording'}>{phase === 'idle' ? 'Local video' : phase}</small>
          </span>
          <strong>Session replay</strong>
          <span>Watch the moments before and after a fill.</span>
          <b>
            {phase === 'idle' ? 'Record or review' : 'View recorder'} <ArrowRight size={16} />
          </b>
        </button>
        <button className="lab-tile practice" onClick={() => goLab('machine')}>
          <span className="lab-icon">
            <History /> <small>{series ? series.symbol + ' · ' + intervalText(series.intervalMs) : 'Blind practice'}</small>
          </span>
          <strong>Time Machine</strong>
          <span>Pick a direction. Find an entry. Reveal the next candle.</span>
          <b>
            Start practice <ArrowRight size={16} />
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
const onPractice = (entryId: string) => goLab('machine', { entryId })
const onReplay = (entryId: string) => goLab('replay', { entryId })
const onCompare = (entryId: string) => goLab('matches', { entryId })
const sample = practiceBars()
export default function Lab({ openTrades, onExit }: { openTrades: () => void; onExit: () => void }) {
  const route = useQ((s) => s.lab) ?? start
  const { panel, entryId, at, image, query } = route
  const { journal, loaded, error } = useJournal()
  const entries = useAllEntries()
  const config = useConfig()
  const markError = useMomentError()
  const [problem, warn] = useState('')
  const [current, set] = useState<Series>()
  const [prior, setPrior] = useState<LabRoute>(start)
  const target = useMemo(() => (entryId ? entries.find((e) => e.id === entryId)?.data : undefined), [entryId, entries])
  const replayAt = target ? momentsOf(target, config.profile.timeZone)?.tIn : undefined
  const contract = target?.imported?.contract
  const loadKey = JSON.stringify([panel, entryId, replayAt, target?.instrument, contract])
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
      let item = await getSeries()
      if (panel === 'machine' && entryId && target?.instrument && replayAt != null) {
        const fits = (s: string, first: number, last: number, step: number) =>
          coversMarket(s, target.instrument!, contract) && first <= replayAt && replayAt < last + step
        if (!item || !fits(item.symbol, item.bars[0]!.time, item.bars.at(-1)!.time, item.intervalMs)) {
          const other = (await catalog()).find((i) => fits(i.symbol, i.first, i.last, i.intervalMs))
          item = other ? await getSeries(other.id) : undefined
        }
      }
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
  }, [loadKey, panel, entryId, replayAt, target?.instrument, contract])
  const onData = () => {
    setPrior(route)
    goLab('prices')
  }
  const shared = { openTrades, entryId, onBack: returnHome, onData, onPractice, onReplay, query, series: current }
  const trial = current ?? (!entryId ? sample : undefined)
  const invalid =
    !!entryId &&
    (!target || replayAt == null || !current || !target.instrument || !coversMarket(current.symbol, target.instrument, contract))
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
                lab:
                  prior.panel === 'home'
                    ? { panel: 'machine' }
                    : prior.panel === 'scenarios' && !prior.query
                      ? { ...prior, query: 'What if I kept my original stop?' }
                      : prior
              })
            }}
          />
        ) : panel === 'moments' ? (
          <Decisions openTrades={openTrades} onBack={returnHome} />
        ) : panel === 'scenarios' ? (
          <Scenarios {...shared} />
        ) : panel === 'behavior' ? (
          <Behavior {...shared} />
        ) : panel === 'matches' ? (
          <Matches {...shared} image={image} initialAt={at} excludeId={route.excludeId} />
        ) : panel === 'replay' ? (
          <Tape {...shared} at={at} onCompare={onCompare} />
        ) : invalid || !trial ? (
          <div className="qlab">
            <button className="qb-link" onClick={returnHome}>
              <ArrowLeft size={16} /> Lab
            </button>
            <h2>Replay your entry</h2>
            <p>
              {!target || !target.instrument || replayAt == null
                ? 'This trade needs a market and an entry time. Confirm the entry in Trades.'
                : 'Load ' + target.instrument + ' candles covering ' + target.day + ' to replay this trade.'}
            </p>
            <button className="lab-solid" onClick={onData}>
              Price history
            </button>
          </div>
        ) : (
          <>
            {!current && (
              <div className="lab-source">
                Historical excerpts · MES · Four US opens, 08:30–10:00 CT · Yahoo Finance{' '}
                <button className="qb-link" onClick={onData}>
                  Load full sessions <ChevronRight size={14} />
                </button>
              </div>
            )}
            <Machine
              bars={trial.bars}
              symbol={trial.symbol}
              intervalMs={trial.intervalMs}
              replayAt={replayAt}
              entryId={entryId}
              onBack={returnHome}
              onData={onData}
            />
          </>
        )}
      </Suspense>
    </div>
  )
}
