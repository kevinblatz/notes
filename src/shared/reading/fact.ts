/**
 * A fact Q works out of his own words: a setup he passed on, a plan, a lesson, how he slept. It is
 * read from the words each time it is asked for and never stored, so words he changes change it, and
 * a fact holds no copy of them: `span` says where they stand. Words about other people give none.
 */
import type { NoteEntry } from '../noteEntries'
import type { InstrumentKey } from '../risk'
import type { DayKey, Direction } from '../trades/types'

export type FactType =
  | 'pass' | 'after' | 'plan' | 'condition' | 'limit' | 'lesson' | 'level' | 'bias' | 'state' | 'urge' | 'mistake'
  | 'sleep' | 'rating' | 'dayResult' | 'account' | 'stopped'

/** An entry inside a note, as an answer keeps it (renderer q/notes/collect.ts `EntryRef`): its kind, its moment, its picture, its place among those of that moment. */
export interface FactRef {
  kind: NoteEntry['kind']
  at: number
  attachmentId?: string
  n?: number
}

export interface Fact<T extends FactType = FactType, V = unknown> {
  type: T
  value: V
  /** did: he did it. saw: he watched it. plans: he means to. expects: he thinks it will come. denied: he says it was not so. says: he holds it so. */
  stance: 'did' | 'saw' | 'plans' | 'expects' | 'denied' | 'says'
  /** said: in his words. workedOut: follows from what he said. likely: offered only. */
  sure: 'said' | 'workedOut' | 'likely'
  day: DayKey
  market: InstrumentKey | null
  side: Direction | null
  /** What of the market it names, as notes are read: sweep:pdh, fib:0.79@5m, fvg@4h. */
  keys: string[]
  from: { shelf: 'note' | 'plan' | 'about' | 'trade' | 'writeUp'; id: string; ref?: FactRef }
  /** When he wrote it, ms UTC, where the shelf knows. */
  at: number | null
  /** Where in his words it stands. A quote is read from here, live. */
  span: { from: number; to: number }
  /** The rule that read it, for tests. */
  why: string
}
