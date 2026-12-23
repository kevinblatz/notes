import type { Entry, JournalConfig } from '@shared/trades/types'
import { importedRoot, momentsOf } from '@shared/trades/import/entry'
import type { Journal } from '../insights/model'
import type { History } from './structure'
import { indexMarks, keyOf, savedSetup, type NotesBefore, type Picture, type Setup, type VoiceMark } from './model'
import { stamp } from './context'

export interface Reference {
  entry: Entry
  at: number
  starred: boolean
  title: string
}

/** Keep the picker on the journal's original entries. A specific route may
 * request a pass for study, but it can never be the automatic selection. */
export function references(entries: readonly Entry[], zone: string, now: number, routed?: string): Reference[] {
  const list: Reference[] = []
  for (const entry of entries) {
    const d = entry.data
    if (d.kind !== 'trade' || d.draft || entry.deletedAt !== null) continue
    const passed = d.missed || (d.legs.length > 0 && !d.legs.some((l) => l.status === 'taken'))
    if (passed && entry.id !== routed) continue
    const at = momentsOf(d, zone)?.tIn
    if (at === undefined || !Number.isFinite(at) || at > now) continue
    const starred = !!d.starredAt || d.review.model
    const symbol = importedRoot(d) || (d.origins.instrument?.from === 'default' ? '' : d.instrument)
    const side = d.origins.direction?.from === 'default' ? '' : d.direction
    const title = [starred ? '★' : '', [symbol, side].filter(Boolean).join(' ') || 'Trade', stamp(at), passed ? 'Passed' : '']
      .filter(Boolean)
      .join(' · ')
    list.push({ entry, at, starred, title })
  }
  return list.sort((a, b) => b.at - a.at || b.entry.createdAt - a.entry.createdAt || a.entry.id.localeCompare(b.entry.id))
}

export function hasEvidence(setup?: Setup | null) {
  return !!setup && !!(setup.charts.length || setup.tags.length || setup.geometry)
}

/** Resolve only as far back as the first usable trade. An explicit choice,
 * even a trade needing a picture, must never turn into another trade. A trade's pre-entry
 * evidence is what the comparison itself reads (search.ts): its Before pictures, its candles,
 * its linked ideas, and his market reads and charts in his notes before its entry (`notesBefore`),
 * so a trade whose only evidence is in his notes is ready, chosen and compared like any other. */
export function chooseReference(
  list: Reference[],
  requested: string | undefined,
  journal: Journal,
  config: JournalConfig,
  history: History | undefined,
  marks: readonly VoiceMark[],
  notesBefore?: NotesBefore
) {
  const indexed = indexMarks(marks)
  const inspect = (ref: Reference) => ({ ref, setup: savedSetup(ref.entry, journal, config, history, indexed, notesBefore) })
  if (requested) {
    const chosen = list.find((r) => r.entry.id === requested)
    return chosen ? inspect(chosen) : undefined
  }
  const latest = list[0]
  if (!latest) return
  const first = inspect(latest)
  if (hasEvidence(first.setup)) return first
  for (let i = 1; i < list.length; i++) {
    const choice = inspect(list[i]!)
    if (hasEvidence(choice.setup)) return choice
  }
  return first
}

/** A picture on the trade itself takes precedence over an automatic capture and
 * one in his notes. Keep all other eligible picture IDs to avoid matching a different copy of one. */
export function referencePictures(charts: readonly Picture[], selected?: string) {
  const unique = Array.from(new Map(charts.map((pic) => [keyOf(pic), pic])).values())
  const score = (p: Picture) => (keyOf(p) === selected ? 2 : p.kind === 'shot' && p.noteAt === undefined ? 1 : 0)
  return unique.sort((a, b) => score(b) - score(a))
}

export function initialSource(entryId?: string, query?: string, image?: string) {
  return entryId || (!query?.trim() && !image) ? 'trade' : 'quick'
}
