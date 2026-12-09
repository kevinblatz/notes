/**
 * The Bias view's data and its clock. Both run only while the view is on screen: the view is
 * unmounted behind the Notes tab and on every other view of the strip, and a hidden or minimized
 * window is not refreshed.
 */
import { useEffect, useRef, useState } from 'react'
import { isMapSymbol, type BiasSnapshot, type MapSymbol } from '@shared/bias/types'
import { appNow } from '../../state/store'

/** How often the main process is asked. It decides what is due: most asks fetch nothing. */
const ASK_EVERY_MS = 20_000

const SYMBOL_KEY = 'tn.bias.symbol'
const LIVE_KEY = 'tn.bias.live'

export function storedSymbol(): MapSymbol {
  try {
    const found = localStorage.getItem(SYMBOL_KEY)
    return isMapSymbol(found) ? found : 'MES'
  } catch {
    return 'MES'
  }
}

export function storedLive(): boolean {
  try {
    return localStorage.getItem(LIVE_KEY) !== '0'
  } catch {
    return true
  }
}

export function storeChoice(symbol: MapSymbol, live: boolean): void {
  try {
    localStorage.setItem(SYMBOL_KEY, symbol)
    localStorage.setItem(LIVE_KEY, live ? '1' : '0')
  } catch {
    // Not remembered this time; nothing else changes.
  }
}

export interface BiasFeed {
  snapshot: BiasSnapshot | null
  /** True until the first answer for this contract has come. */
  waiting: boolean
}

/**
 * The snapshot for a contract. What is held is shown at once; with `live` on, the sources are
 * then refreshed now and every twenty seconds while the window can be seen.
 */
export function useBias(symbol: MapSymbol, live: boolean): BiasFeed {
  const [snapshot, setSnapshot] = useState<BiasSnapshot | null>(null)
  const [waiting, setWaiting] = useState(true)
  const busy = useRef(false)

  useEffect(() => {
    let stopped = false
    let timer: number | undefined
    setWaiting(true)
    const ask = async (mode: 'cached' | 'fresh'): Promise<void> => {
      try {
        const next = await window.tn.bias({ symbol, mode })
        if (!stopped) setSnapshot(next)
      } catch {
        // What is on screen stays; the next ask tries again.
      }
    }
    const turn = async (): Promise<void> => {
      if (stopped || busy.current) return
      window.clearTimeout(timer)
      if (document.visibilityState === 'visible') {
        busy.current = true
        await ask('fresh')
        busy.current = false
        if (!stopped) setWaiting(false)
      }
      if (!stopped) timer = window.setTimeout(() => void turn(), ASK_EVERY_MS)
    }
    void ask('cached').then(() => {
      if (stopped) return
      if (live) void turn()
      else setWaiting(false)
    })
    const onVisible = (): void => {
      if (live && document.visibilityState === 'visible') void turn()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      stopped = true
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [symbol, live])

  // A snapshot for the other contract is not shown under this one's name.
  return {
    snapshot: snapshot && snapshot.symbol === symbol ? snapshot : null,
    waiting
  }
}

/** The app's clock, read again every `everyMs` while the window can be seen. */
export function useNow(everyMs: number): number {
  const [now, setNow] = useState(appNow)
  useEffect(() => {
    const tick = (): void => {
      if (document.visibilityState === 'visible') setNow(appNow())
    }
    const timer = window.setInterval(tick, everyMs)
    document.addEventListener('visibilitychange', tick)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', tick)
    }
  }, [everyMs])
  return now
}
