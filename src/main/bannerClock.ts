/**
 * The daily banner's timer. It looks at the clock at 8:30 AM Chicago exactly, and once a minute
 * besides, so a clock that was changed, a timer that slept with the computer or a day that began
 * with the app closed costs a minute at most. Nothing here knows about windows: it only says when
 * the banner belongs on screen (see src/shared/dailyBanner.ts for the rule).
 */
import { bannerDue, nextBannerAt } from '@shared/dailyBanner'

/** The longest the timer waits before it looks again. */
export const BANNER_RECHECK_MS = 60_000

export interface BannerClockOptions {
  now: () => number
  /** The switch in Settings. */
  enabled: () => boolean
  /** The day of the banner last closed with its X (YYYY-MM-DD, Chicago), or null. */
  closedDay: () => string | null
  /** Put this day's banner on screen. Asked again at every look while it is due, so it must not mind. */
  show: (day: string) => void
  /** Take the banner away without counting it as closed: the switch went off. */
  hide: () => void
}

export interface BannerClockState {
  started: boolean
  /** When the timer is set to look next (the app's clock), or null while there is no timer. */
  nextCheckAt: number | null
  /** Looks so far. */
  checks: number
}

export class BannerClock {
  private timer: NodeJS.Timeout | null = null
  private started = false
  private nextCheckAt: number | null = null
  private checks = 0

  constructor(private readonly options: BannerClockOptions) {}

  start(): void {
    this.started = true
    this.check()
  }

  /**
   * Look now and set the timer for the next look. Also called from outside whenever something
   * the answer depends on has changed: the switch, the clock, the computer waking up, the X.
   */
  check(): void {
    this.clear()
    if (!this.started) return
    this.checks++
    if (!this.options.enabled()) {
      // Off: nothing on screen and no timer. Switching it on asks for a look.
      this.options.hide()
      return
    }
    const now = this.options.now()
    const day = bannerDue(now, this.options.closedDay())
    if (day !== null) this.options.show(day)
    const until = nextBannerAt(now) - now
    // A timer can wake a millisecond early: the look then finds nothing due and waits out the rest.
    const wait = until > 0 && until < BANNER_RECHECK_MS ? until : BANNER_RECHECK_MS
    this.nextCheckAt = now + wait
    this.timer = setTimeout(() => this.check(), wait)
  }

  state(): BannerClockState {
    return { started: this.started, nextCheckAt: this.nextCheckAt, checks: this.checks }
  }

  dispose(): void {
    this.clear()
    this.started = false
  }

  private clear(): void {
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    this.nextCheckAt = null
  }
}
