/**
 * What he types in a box is stored while he types, as an open note is: after a short pause, and at
 * least every MAX_WAIT_MS when he types on. So a crash, a kill or a power cut costs the last second
 * and never the box. Until it is stored the main process knows that something is not (Windows
 * shutting down goes by that), and hiding, quitting and a backup store it at once.
 */
import { useEffect, useRef } from 'react'
import { registerFlusher, reportUnsavedFrom } from '../state/actions'
import { DEBOUNCE_MS, MAX_WAIT_MS } from '../state/saver'

let boxes = 0

export class Soon {
  private timer: number | null = null
  private since: number | null = null
  private readonly source = `box-${++boxes}` as const

  /** `store` resolves false when it could not be stored; it is then tried again at the next key or flush. */
  constructor(private readonly store: () => Promise<boolean>) {}

  /** He typed. */
  touch(): void {
    const now = Date.now()
    this.since ??= now
    if (this.timer !== null) window.clearTimeout(this.timer)
    this.timer = window.setTimeout(() => void this.now(), Math.max(0, Math.min(DEBOUNCE_MS, this.since + MAX_WAIT_MS - now)))
    reportUnsavedFrom(this.source, true)
  }

  /** Something typed is still waiting. */
  get waiting(): boolean {
    return this.timer !== null
  }

  /** Store it now if anything is waiting. */
  async now(): Promise<boolean> {
    if (this.timer === null) return true
    window.clearTimeout(this.timer)
    this.timer = null
    const stored = this.store()
    // Typed on while that began: still waiting.
    if (this.timer === null) this.settled()
    return stored
  }

  /** It has been stored another way, or is not his any more. */
  settled(): void {
    if (this.timer !== null) window.clearTimeout(this.timer)
    this.timer = this.since = null
    reportUnsavedFrom(this.source, false)
  }
}

/** A `Soon` for as long as the box is there. Whatever still waits when it goes is stored then. */
export function useSoon(store: () => Promise<boolean>): Soon {
  const latest = useRef(store)
  latest.current = store
  const held = useRef<Soon | null>(null)
  held.current ??= new Soon(() => latest.current())
  const soon = held.current
  useEffect(() => {
    const off = registerFlusher(() => soon.now())
    return () => {
      off()
      void soon.now()
    }
  }, [soon])
  return soon
}
