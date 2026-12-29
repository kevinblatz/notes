/**
 * The rows of a list of what he wrote, in every place that lists it ("Your notes" on a day's page,
 * "Your notes around this trade", Q's cards): a picture and the words under it are one row
 * (shared/pictureWords.ts, asked through collect.ts `itemOf`), which stands at the picture's time.
 *
 * A line of another `part` of the list (another day; before the entry, in the trade, after the exit)
 * stands there, at its own time, and never with what he wrote earlier. Its picture is beside it
 * (`under`) when that was there before it: nothing shows from before it existed.
 *
 *   itemRows(list, of)         the rows of a list, made last of all, from what the list shows
 *   picturesOver(id, entry)    the pictures a line stands under, of those that were there before it
 *   underSaid(pictures, at)    "Under your 8:52 AM chart you wrote"
 */
import { ctParts } from '@shared/bias/clock'
import type { NoteEntry } from '@shared/noteEntries'
import type { NoteItem } from '@shared/pictureWords'
import { ctStamp, ctTime } from '@shared/timeWindow'
import { itemOf } from './collect'

export interface ItemRow<T> {
  /** What of the list stands in it, as in the note: his pictures, then the words under them. The row stands where the first of them does. */
  all: [T, ...T[]]
  /** On words without a picture in the row: the pictures they stand under. */
  under: NoteEntry[]
}

const thereBefore = (item: NoteItem, line: NoteEntry): NoteEntry[] =>
  line.kind === 'picture' ? [] : item.pictures.filter((picture) => picture.at !== null && line.at !== null && picture.at <= line.at)

/** `of`: the entry of his notes that one of the list is, with the part of the list it is of; null for anything else, which is a row by itself. */
export function itemRows<T>(list: readonly T[], of: (one: T) => { noteId: string; entry: NoteEntry; part: string } | null): Array<ItemRow<T>> {
  type Held = { one: T; at: number; entry: NoteEntry | null }
  const rows: Array<{ item: NoteItem | null; held: [Held, ...Held[]] }> = []
  const started = new Map<NoteItem, Map<string, (typeof rows)[number]>>()
  for (const [at, one] of list.entries()) {
    const found = of(one)
    const item = found && itemOf(found.noteId, found.entry)
    const held: Held = { one, at, entry: found?.entry ?? null }
    const parts = item && (started.get(item) ?? new Map<string, (typeof rows)[number]>())
    const row = parts?.get(found!.part)
    if (row) {
      row.held.push(held)
      continue
    }
    const made: (typeof rows)[number] = { item, held: [held] }
    rows.push(made)
    if (item && parts) started.set(item, parts.set(found!.part, made))
  }
  return rows
    .map(({ item, held }) => {
      if (item && held.length > 1) {
        const place = new Map([...item.pictures, ...item.words].map((entry, i) => [entry, i]))
        held.sort((a, b) => place.get(a.entry!)! - place.get(b.entry!)!)
      }
      const [first] = held
      return { at: first.at, all: held.map(({ one }) => one) as [T, ...T[]], under: item && first.entry ? thereBefore(item, first.entry) : [] }
    })
    .sort((a, b) => a.at - b.at)
}

export function picturesOver(noteId: string, entry: NoteEntry): NoteEntry[] {
  const item = itemOf(noteId, entry)
  return item ? thereBefore(item, entry) : []
}

/** "8:52 AM", "10:11 AM and 10:12 AM"; with its date when that is another day than `at`. */
function chartsNamed(pictures: readonly NoteEntry[], at: number): string {
  const times = [...new Set(pictures.flatMap((picture) => (picture.at === null ? [] : [(ctParts(picture.at).day === ctParts(at).day ? ctTime(picture.at) : ctStamp(picture.at)).replace(/ CT$/, '')])))]
  return `${times.length > 1 ? `${times.slice(0, -1).join(', ')} and ${times.at(-1)}` : times[0]} ${pictures.length > 1 ? 'charts' : 'chart'}`
}

/** `at`: when the words were written. Only that they stand under it, never what a picture shows. */
export const underSaid = (pictures: readonly NoteEntry[], at: number): string => `Under your ${chartsNamed(pictures, at)} you wrote`

/** The same inside a sentence: ", under your 8:52 AM chart"; '' for words under none. */
export const underNamed = (pictures: readonly NoteEntry[], at: number): string => (pictures.length > 0 ? `, under your ${chartsNamed(pictures, at)}` : '')
