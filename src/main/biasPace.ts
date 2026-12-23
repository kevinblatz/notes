/**
 * When each of the News tab's sources is asked again, and whether there is a connection at all.
 *
 * Two kinds of failure are told apart. A source that answers "no" (an error, too many requests,
 * something that cannot be read) is left alone for longer each time. A source that says nothing
 * at all may be down, or the PC may be: when several say nothing and none answers, it is the
 * connection. Then only a few are tried, often, and the first answer has the others asked again
 * at once, so a PC that wakes up is not left with last night's news for an hour.
 *
 * Pure bookkeeping: the caller does the asking and says how it went.
 */
import { MINUTE_MS } from '@shared/bias/clock'

/** How a try went: answered; said nothing; answered with something unusable; "too many requests". */
export type Outcome = 'ok' | 'silent' | 'refused' | 'limited'

interface Attempt {
  tried: number
  fails: number
  outcome: Outcome
  /** It said nothing just before something else answered: a dropped second, for all anybody can tell. */
  dropped?: true
}

/** A source the page counts on, or one that may have failed in a dropped second, is tried again this soon after it said nothing once. */
const SOON_MS = MINUTE_MS
/** The longest a failing source is left alone. */
const LONGEST_MS = 60 * MINUTE_MS
/** With no connection the few that are tried are tried this often (every turn of the timer). */
const PROBE_EVERY_MS = 14_000
/** So many different sources saying nothing, with no answer in between, may be the connection. */
const SUSPECT_COUNT = 3

export interface PaceOptions {
  /** The page counts on it: tried again within the minute after it said nothing once. */
  soon?: boolean
  /** The longest wait after a failure, "too many requests" apart. */
  most?: number
  /** The same for "too many requests". */
  mostLimited?: number
}

export class Pace {
  private readonly attempts = new Map<string, Attempt>()
  /** The sources that said nothing since the last answer from anywhere. */
  private readonly quiet = new Set<string>()
  /** When anything last answered, whatever it said; null when nothing has. */
  private answeredAt: number | null = null
  /** Set while there is no connection. */
  down: { since: number; answeredAt: number | null } | null = null

  constructor(private readonly now: () => number) {}

  /** What an earlier run left: when something last answered then. */
  remember(answeredAt: number): void {
    this.answeredAt = Math.max(this.answeredAt ?? 0, answeredAt)
  }

  /** When it was last asked; 0 when it never was. */
  tried(name: string): number {
    return Math.max(0, this.attempts.get(name)?.tried ?? 0)
  }

  /** True when it has never been asked, or not since the connection came back. */
  due(name: string, everyMs: number, options: PaceOptions = {}): boolean {
    const attempt = this.attempts.get(name)
    if (!attempt) return true
    const elapsed = this.now() - attempt.tried
    // Less than nothing has passed: the PC's clock was set back, and the old time says nothing now.
    return elapsed < 0 || elapsed >= this.wait(attempt, everyMs, options)
  }

  private wait(attempt: Attempt, everyMs: number, { soon, most, mostLimited }: PaceOptions): number {
    if (attempt.fails === 0) return everyMs
    if (attempt.outcome === 'silent' && (soon || attempt.dropped) && attempt.fails === 1) return Math.min(everyMs, SOON_MS)
    // The wait doubles each time, up to eight times the usual pace.
    const doubled = everyMs * Math.min(8, 2 ** (attempt.fails - (attempt.outcome === 'silent' && soon ? 1 : 0)))
    return Math.min(doubled, Math.max(everyMs, LONGEST_MS), (attempt.outcome === 'limited' ? mostLimited : most) ?? Number.POSITIVE_INFINITY)
  }

  /** How a source's try went. `began`: when it was asked. */
  mark(name: string, outcome: Outcome, began: number): void {
    const before = this.attempts.get(name)
    this.attempts.set(name, { tried: this.now(), fails: outcome === 'ok' ? 0 : (before?.fails ?? 0) + 1, outcome })
    // Only a try made after the last answer says anything about the connection.
    if (outcome === 'silent' && (this.answeredAt === null || began > this.answeredAt || this.answeredAt > this.now())) this.quiet.add(name)
  }

  /** Something answered. True when that ends a time without a connection. */
  heard(): boolean {
    this.answeredAt = this.now()
    const back = this.down !== null
    if (back) {
      this.down = null
      this.askAgain()
    } else {
      for (const name of this.quiet) {
        const attempt = this.attempts.get(name)
        if (attempt?.outcome === 'silent' && attempt.fails === 1) attempt.dropped = true
      }
    }
    this.quiet.clear()
    return back
  }

  /**
   * At a turn of the timer: whatever failed in a dropped second is tried again now, and once only. An
   * ask of the window leaves it for a minute: some of it is down for good, and he would wait for it.
   */
  askDropped(): void {
    for (const attempt of this.attempts.values()) if (attempt.dropped) attempt.tried = Number.NEGATIVE_INFINITY
  }

  /** Several said nothing and none has answered since: worth asking the few that would tell. */
  get suspect(): boolean {
    return this.down !== null || this.quiet.size >= SUSPECT_COUNT
  }

  /** `probes`, the sources that would answer if anything did, have all said nothing: there is no connection. */
  judge(probes: readonly string[]): void {
    if (this.down || this.quiet.size < SUSPECT_COUNT || !probes.every((name) => this.quiet.has(name))) return
    this.down = { since: this.now(), answeredAt: this.answeredAt }
  }

  probeDue(name: string): boolean {
    const elapsed = this.now() - this.tried(name)
    return elapsed < 0 || elapsed >= PROBE_EVERY_MS
  }

  /** What said nothing is asked again at once, as if it had never been. What answered goes by its pace, and what said "no" keeps its wait. */
  askAgain(): void {
    for (const [name, attempt] of this.attempts) if (attempt.outcome === 'silent') this.attempts.delete(name)
  }
}
