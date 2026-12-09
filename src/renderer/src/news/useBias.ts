/**
 * The News tab's data and its clock. The page asks only while it is on screen (behind another tab
 * or in a hidden window it does not); the main process keeps the sources fresh on its own.
 */
import { useEffect, useRef, useState } from 'react'
import { isMapSymbol, type BiasSnapshot, type MapSymbol } from '@shared/bias/types'
import { appNow } from '../state/store'

/** How often the main process is asked. It decides what is due: most asks fetch nothing. */
const ASK_EVERY_MS = 20_000

const SYMBOL_KEY = 'tn.bias.symbol'

export function storedSymbol(): MapSymbol {
  try {
    const found = localStorage.getItem(SYMBOL_KEY)
    return isMapSymbol(found) ? found : 'MES'
  } catch {
    return 'MES'
  }
}

export function storeChoice(symbol: MapSymbol): void {
  try {
    localStorage.setItem(SYMBOL_KEY, symbol)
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
 * The snapshot for a contract. What is held is shown at once; while `active` (the tab is in
 * front), it is asked for again now and every twenty seconds while the window can be seen.
 */
export function useBias(symbol: MapSymbol, active: boolean): BiasFeed {
  const [snapshot, setSnapshot] = useState<BiasSnapshot | null>(null)
  const [waiting, setWaiting] = useState(true)
  const busy = useRef(false)

  useEffect(() => {
    if (!active) return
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
      if (!stopped) void turn()
    })
    const onVisible = (): void => {
      if (document.visibilityState === 'visible') void turn()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      stopped = true
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [symbol, active])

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
