/**
 * A trade with no picture of its own shows the one he put in his notes nearest its entry (around.ts
 * `pictureFor`), from the stretch its page lists as his notes around it. A link, never a copy: the
 * picture stays the note's, so with q off, or the picture or the note deleted, the trade has none
 * again, and the first picture he puts on the trade itself takes its place.
 *
 *   notePictureOf(entry)      that picture and the note it stands in, or null
 *   useNotePicture(entryId)   the same for a view
 *   notedShot(picture)        as one of the pictures the Trades tab can show
 */
import { BOOKS } from '@shared/trades/book'
import type { Entry, Shot } from '@shared/trades/types'
import { dayTradesOf } from '../../trades/select'
import { entryById, getTrades, useTrades, type TradesState } from '../../trades/store'
import { pictureFor, tradeSpan, type AroundItem } from './around'
import { notesAroundTrade, notesVersion, useShared } from './collect'

/** By trade, as good as the notes, the day's trades and the settings are the same: a list asks for every trade it shows. */
const known = new WeakMap<Entry, { version: number; days: ReadonlyArray<readonly Entry[]>; profile: unknown; picture: AroundItem | null }>()

export function notePictureOf(entry: Entry | null, state: TradesState = getTrades()): AroundItem | null {
  if (!entry || entry.data.shots.length > 0) return null
  const version = notesVersion()
  const { profile } = state.config
  const days = BOOKS.map((book) => dayTradesOf(entry.data.day, state, book))
  const was = known.get(entry)
  if (was && was.version === version && was.profile === profile && was.days.every((day, i) => day === days[i])) return was.picture
  const span = tradeSpan(entry.data, profile.timeZone)
  const others = days.flat().flatMap((other) => (other.id === entry.id ? [] : (tradeSpan(other.data, profile.timeZone) ?? [])))
  const picture = span ? pictureFor(notesAroundTrade(entry.data, state.config), span, others) : null
  known.set(entry, { version, days, profile, picture })
  return picture
}

export function useNotePicture(entryId: string): AroundItem | null {
  useShared()
  return useTrades((state) => notePictureOf(entryById(entryId, state), state))
}

export const notedShot = ({ noteId, entry }: AroundItem): Shot => ({
  id: `note:${noteId}:${entry.at}`,
  attachmentId: entry.attachmentId ?? '',
  role: 'entry',
  caption: entry.caption ?? '',
  width: null,
  height: null
})
