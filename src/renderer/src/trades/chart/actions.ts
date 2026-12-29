/**
 * The day's chart pictures and their fits (DAY.md 3, IMPORT.md 4 and 5.2). A chart picture lives
 * on the day's own record (role 'chart'); its fit is `Shot.chart`. Nothing is copied onto the
 * trades: every view draws a trade on the day's chart pictures whose fit holds its time.
 *
 *   readDayChart(day, shotId)   reads the picture's scales once, off the main paint (a worker; an
 *                               idle callback when a worker cannot start), with the day's fills as
 *                               hints. A fit is stored on the picture (no undo step of its own: it
 *                               belongs with the paste, whose Undo takes the picture away). The
 *                               chart clock that worked goes first in config.importing.chartOffsets.
 *   setFit / clearFit           a fit set by hand (Done) and forgetting one: one undo step each.
 *   removeChart                 the picture off the day: one undo step.
 *
 * A refusal is remembered too, so a picture is not read again on every view: the data keeps a
 * fit only (sanitize drops anything else on a Shot), so the refusal is kept by this window, keyed
 * by the picture's file and by the day's fills it was read with, in memory and in this window's
 * localStorage. New trades on the day (other fills) read it again; the same ones never do.
 */
import { create } from 'zustand'
import { readChart, type ChartFit, type ChartHints, type ChartImage, type ChartReading, type ChartRefusal } from '@shared/trades/chart'
import type { Book, DayKey, ImportPrefs, Shot } from '@shared/trades/types'
import { announce } from '../../state/actions'
import { saveConfig, updateDay } from '../actions'
import { dayRecordOf, dayTradesOf, showingBook } from '../select'
import { getTrades } from '../store'
import { fillsOf, fingerprint, offsetsFor, refusalWords, withFit } from './hints'
import { loadPixels } from './pixels'

export { fillsOf, fingerprint, offsetsFor, refusalWords, withFit } from './hints'

export type ChartStatus = { kind: 'reading' } | { kind: 'refused'; refusal: ChartRefusal } | { kind: 'failed' }

interface ChartState {
  /** By picture (Shot.id): what is happening to a picture that has no fit. */
  status: Record<string, ChartStatus>
  /** By picture: the last reading made in this window (the line under the chart says how many fills sat on candles). */
  readings: Record<string, Pick<ChartReading, 'covered' | 'onCandles' | 'price'>>
}

export const useChartState = create<ChartState>(() => ({ status: {}, readings: {} }))

const setStatus = (shotId: string, status: ChartStatus | null): void =>
  useChartState.setState((s) => {
    const { [shotId]: _was, ...rest } = s.status
    return { status: status ? { ...rest, [shotId]: status } : rest }
  })

// ---------------------------------------------------------------- the hints

export function hintsFor(day: DayKey): ChartHints {
  const state = getTrades()
  const zone = state.config.profile.timeZone
  return {
    fills: fillsOf(dayTradesOf(day, state), zone),
    offsets: offsetsFor(day, zone, state.config.importing?.chartOffsets ?? []),
    date: day
  }
}

// ---------------------------------------------------------------- refusals remembered

const REFUSALS_KEY = 'tn.chart.refusals'
const MAX_REFUSALS = 80
const REFUSALS: readonly ChartRefusal[] = ['no-price-scale', 'no-time-scale', 'prices-do-not-fit', 'times-do-not-fit', 'not-sure']

let refusals: Map<string, ChartRefusal> | null = null

function refusalMemory(): Map<string, ChartRefusal> {
  if (refusals) return refusals
  refusals = new Map()
  try {
    const stored = JSON.parse(window.localStorage.getItem(REFUSALS_KEY) ?? '[]') as unknown
    if (Array.isArray(stored))
      for (const item of stored)
        if (Array.isArray(item) && typeof item[0] === 'string' && REFUSALS.includes(item[1] as ChartRefusal)) refusals.set(item[0], item[1] as ChartRefusal)
  } catch {
    // Nothing remembered: the picture is read again once.
  }
  return refusals
}

function rememberRefusal(key: string, refusal: ChartRefusal | null): void {
  const memory = refusalMemory()
  memory.delete(key)
  if (refusal) memory.set(key, refusal)
  while (memory.size > MAX_REFUSALS) memory.delete(memory.keys().next().value as string)
  try {
    window.localStorage.setItem(REFUSALS_KEY, JSON.stringify([...memory]))
  } catch {
    // Kept for this session only.
  }
}

const refusalKey = (shot: Pick<Shot, 'attachmentId'>, hints: Pick<ChartHints, 'fills' | 'date'>): string => `${shot.attachmentId}|${fingerprint(hints)}`

/** The refusal remembered for this picture with these fills, or null (read it). */
export function knownRefusal(shot: Pick<Shot, 'attachmentId'>, hints: Pick<ChartHints, 'fills' | 'date'>): ChartRefusal | null {
  return refusalMemory().get(refusalKey(shot, hints)) ?? null
}

// ---------------------------------------------------------------- reading

let worker: Worker | null = null
let workerBroken = false

/** One reading, in the worker when it starts, else in an idle moment of this window. */
function runReader(image: ChartImage, hints: ChartHints): Promise<ChartReading> {
  if (!workerBroken) {
    try {
      worker ??= new Worker(new URL('./read.worker.ts', import.meta.url), { type: 'module', name: 'chart-reader' })
      const running = worker
      return new Promise<ChartReading>((resolve, reject) => {
        const done = (): void => {
          running.removeEventListener('message', onMessage)
          running.removeEventListener('error', onError)
        }
        const onMessage = (event: MessageEvent<{ ok: boolean; reading?: ChartReading; message?: string }>): void => {
          done()
          if (event.data.ok && event.data.reading) resolve(event.data.reading)
          else reject(new Error(event.data.message ?? 'The chart could not be read.'))
        }
        const onError = (event: ErrorEvent): void => {
          event.preventDefault()
          done()
          // The worker cannot start here: read in this window from now on.
          workerBroken = true
          worker?.terminate()
          worker = null
          resolve(readHere(image, hints))
        }
        running.addEventListener('message', onMessage)
        running.addEventListener('error', onError)
        running.postMessage({ image, hints }, [image.data.buffer as ArrayBuffer])
      })
    } catch {
      workerBroken = true
    }
  }
  return readHere(image, hints)
}

function readHere(image: ChartImage, hints: ChartHints): Promise<ChartReading> {
  return new Promise((resolve, reject) => {
    const go = (): void => {
      try {
        resolve(readChart(image, hints))
      } catch (error) {
        reject(error instanceof Error ? error : new Error(String(error)))
      }
    }
    if (typeof window.requestIdleCallback === 'function') window.requestIdleCallback(go, { timeout: 400 })
    else window.setTimeout(go, 0)
  })
}

/** Pictures being read now: a picture is never read twice at once. */
const inFlight = new Map<string, Promise<ChartReading | null>>()

/** A chart picture on a day's page (in the calendar showing unless named). */
const findShot = (day: DayKey, shotId: string, book: Book = showingBook()): Shot | null => dayRecordOf(day, undefined, book)?.data.shots.find((shot) => shot.id === shotId && shot.role === 'chart') ?? null

/**
 * Read one chart picture of a day. A fit is stored on the picture; a refusal is remembered (see
 * above). Resolves the reading, or null when the picture is not there or already has a fit. The
 * page it is on (its calendar) is read first: a flip while the picture is read never moves its fit.
 */
export function readDayChart(day: DayKey, shotId: string): Promise<ChartReading | null> {
  const running = inFlight.get(shotId)
  if (running) return running
  const book = showingBook()
  const shot = findShot(day, shotId, book)
  if (!shot || shot.chart) return Promise.resolve(null)
  const hints = hintsFor(day)
  const key = refusalKey(shot, hints)
  setStatus(shotId, { kind: 'reading' })
  const work = (async (): Promise<ChartReading | null> => {
    let reading: ChartReading
    try {
      reading = await runReader(await loadPixels(shot.attachmentId), hints)
    } catch {
      setStatus(shotId, { kind: 'failed' })
      return null
    }
    useChartState.setState((s) => ({ readings: { ...s.readings, [shotId]: { covered: reading.covered, onCandles: reading.onCandles, price: reading.price } } }))
    const fit = reading.fit
    if (fit) {
      rememberRefusal(key, null)
      const stored = await updateDay(day, (data) => withFit(data, shotId, fit), { book })
      if (stored) {
        setStatus(shotId, null)
        void rememberOffset(fit.offsetMin)
        announce('The chart is read. Your trades are drawn on it.')
      } else setStatus(shotId, { kind: 'failed' })
    } else {
      const refusal = reading.refusal ?? 'not-sure'
      rememberRefusal(key, refusal)
      setStatus(shotId, { kind: 'refused', refusal })
      announce(refusalWords(refusal, reading))
    }
    return reading
  })().finally(() => inFlight.delete(shotId))
  inFlight.set(shotId, work)
  return work
}

/** The chart's clock that worked goes first next time. */
function rememberOffset(offsetMin: number): Promise<boolean> {
  return saveConfig((config) => {
    const prefs: ImportPrefs = config.importing ?? { copyTo: null, zone: null, chartOffsets: [], dismissed: [] }
    if (prefs.chartOffsets[0] === offsetMin) return config
    return { ...config, importing: { ...prefs, chartOffsets: [offsetMin, ...prefs.chartOffsets.filter((each) => each !== offsetMin)].slice(0, 8) } }
  })
}

// ---------------------------------------------------------------- changing a picture

/** A fit he set by hand (Set the scales by hand, Adjust): one undo step. */
export async function setFit(day: DayKey, shotId: string, fit: ChartFit): Promise<boolean> {
  const ok = await updateDay(day, (data) => withFit(data, shotId, fit), { undoLabel: 'Set the chart’s scales' })
  if (ok) {
    setStatus(shotId, null)
    void rememberOffset(fit.offsetMin)
    announce('The chart’s scales are set. Your trades are drawn on it.')
  }
  return ok
}

/** Forget a picture's fit: it is shown as a plain picture until its scales are set again. One undo step. */
export function clearFit(day: DayKey, shotId: string): Promise<boolean> {
  const shot = findShot(day, shotId)
  if (shot) rememberRefusal(refusalKey(shot, hintsFor(day)), 'not-sure')
  setStatus(shotId, { kind: 'refused', refusal: 'not-sure' })
  return updateDay(day, (data) => withFit(data, shotId, null), { undoLabel: 'Forget the chart’s scales' })
}

/** The picture off the day, with its fit: one undo step (Ctrl+Z brings both back). */
export async function removeChart(day: DayKey, shotId: string): Promise<boolean> {
  const ok = await updateDay(day, (data) => (data.shots.some((shot) => shot.id === shotId) ? { ...data, shots: data.shots.filter((shot) => shot.id !== shotId) } : data), {
    undoLabel: 'Remove the chart'
  })
  if (ok) {
    setStatus(shotId, null)
    announce('Chart removed. Ctrl+Z brings it back.')
  }
  return ok
}
