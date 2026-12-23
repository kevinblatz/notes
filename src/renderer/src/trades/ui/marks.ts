/**
 * The marks on his words, as data (the drawing is ui/Marked.tsx): the kinds, the order in which
 * they speak when they overlap, and the text cut at every mark's edge. Pure: no React here.
 */
export type MarkKind = 'confluence' | 'setup' | 'state' | 'mistake' | 'why'

export interface TextMark {
  start: number
  end: number
  kind: MarkKind
  /** The list item it names (a confluence, setup, state or mistake id); null for a mark that names none. */
  id: string | null
}

export interface MarkSegment {
  start: number
  end: number
  text: string
  /** Every kind of mark over this stretch, each once, in the fixed order below; empty for plain words. */
  kinds: MarkKind[]
  /** The mark a press on this stretch stands for: the first by that order that has an id. Null when none has. */
  mark: TextMark | null
}

/** Which mark speaks when several lie over the same words. */
export const MARK_ORDER: readonly MarkKind[] = ['setup', 'confluence', 'mistake', 'state', 'why']

const KIND_NAMES: Record<MarkKind, string> = { confluence: 'Confluence', setup: 'Setup', state: 'State of mind', mistake: 'Mistake', why: 'Why' }

export function markKindName(kind: MarkKind): string {
  return KIND_NAMES[kind]
}

/**
 * The text cut at every mark's edge. The segments, joined, are the text exactly; marks are
 * clamped to it, ones that cover nothing or are not numbers are dropped, and marks of a kind this
 * file does not know are ignored.
 */
export function markSegments(text: string, marks: readonly TextMark[]): MarkSegment[] {
  if (text === '') return []
  const usable: TextMark[] = []
  for (const mark of marks) {
    if (!mark || !MARK_ORDER.includes(mark.kind) || !Number.isFinite(mark.start) || !Number.isFinite(mark.end)) continue
    const start = Math.max(0, Math.min(text.length, Math.floor(mark.start)))
    const end = Math.max(0, Math.min(text.length, Math.floor(mark.end)))
    if (end > start) usable.push({ ...mark, start, end })
  }
  const rank = (mark: TextMark): number => MARK_ORDER.indexOf(mark.kind)
  usable.sort((a, b) => a.start - b.start || a.end - b.end || rank(a) - rank(b))
  const cuts = [...new Set([0, text.length, ...usable.flatMap((mark) => [mark.start, mark.end])])].sort((a, b) => a - b)
  const segments: MarkSegment[] = []
  for (let index = 0; index < cuts.length - 1; index++) {
    const start = cuts[index]!
    const end = cuts[index + 1]!
    const over = usable.filter((mark) => mark.start <= start && mark.end >= end).sort((a, b) => rank(a) - rank(b))
    segments.push({ start, end, text: text.slice(start, end), kinds: MARK_ORDER.filter((kind) => over.some((mark) => mark.kind === kind)), mark: over.find((mark) => mark.id !== null) ?? null })
  }
  return segments
}
