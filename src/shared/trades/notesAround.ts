/**
 * How far around a trade his notes count with it (Journal setup → Times → Notes around a trade):
 * the entries of his notes written from `beforeMin` minutes before the trade's entry to `afterMin`
 * minutes after its exit are shown on the trade's page and go into Q's review drafts. Similar setups
 * is apart from it: it reads his market reads written before the entry since the session before
 * closed, whatever this setting (renderer q/notes/collect.ts `readsBefore`). A journal of before
 * keeps no setting: it reads the default, 30 minutes each side.
 */
import type { Profile } from './types'

export interface NotesAround {
  /** Minutes before the entry. */
  beforeMin: number
  /** Minutes after the exit. */
  afterMin: number
}

export const NOTES_AROUND_DEFAULT: NotesAround = { beforeMin: 30, afterMin: 30 }

/** The most either side may be: four hours. */
export const MAX_NOTES_AROUND_MIN = 240

/** The minutes he can choose from, either side. */
export const NOTES_AROUND_CHOICES: readonly number[] = [0, 5, 10, 15, 30, 45, 60, 90, 120, 180, 240]

/** His setting, or the default when he has none. */
export function notesAroundOf(profile: Pick<Profile, 'notesAround'>): NotesAround {
  return profile.notesAround ?? NOTES_AROUND_DEFAULT
}
