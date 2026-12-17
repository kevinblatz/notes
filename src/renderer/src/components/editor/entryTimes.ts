/**
 * When each entry of a note was written. A line, a heading, a code block or a picture keeps the
 * moment it first held something (`writtenAt`, ms UTC; a list or checklist entry keeps it on its
 * own paragraph), and the open note shows it faintly beside the entry.
 *
 * How a block gets its time:
 *   - The app's clock, when it first holds words or a picture: a new line, a line that was empty,
 *     a pasted or dropped picture, a drawing. Everything one change writes gets one moment.
 *   - A block made out of old words (a line split in two, a line turned into a heading or a code
 *     block) keeps the time of those words. Words written before times were kept have none, and
 *     keep having none: nothing old is ever given today's time.
 *   - A block that is emptied loses its time, so whatever is written on it next is new.
 *   - A line copied in the app keeps its time when it is pasted; words from anywhere else are
 *     written when they are pasted.
 *   - Undo and redo bring the times back with the words and give out none. Organize
 *     (KEEP_TIMES) rewrites the note and keeps every time as it was.
 * Only the blocks a change touched are looked at.
 *
 * The labels are decorations: an empty, non-editable span at the start of the entry whose time
 * the style sheet draws from its data attributes, so the note's text never holds it. A picture
 * draws its own (ImageNodeView), from the decoration around it. How a label reads, and which
 * entries get one, is shared/noteStamps.ts (`entryStamps`).
 */
import { combineTransactionSteps, Extension, findChildrenInRange, getChangedRanges } from '@tiptap/core'
import { isHistoryTransaction } from '@tiptap/pm/history'
import type { Node as PMNode, Slice } from '@tiptap/pm/model'
import { Plugin, PluginKey, type Transaction } from '@tiptap/pm/state'
import type { Mapping } from '@tiptap/pm/transform'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import { IMAGE_NODE, TIMED_NODES, WRITTEN_AT, writtenTime } from '@shared/content'
import { entryStamps, type EntryStamp } from '@shared/noteStamps'
import { leadingClock, LOG_LINE } from '@shared/sessionLog'
import { appNow } from '../../state/store'

/** Set on a transaction that rewrites the note without writing anything in it (Organize): every time stays as it was. */
export const KEEP_TIMES = 'entryTimes.keep'

export interface EntryTimesOptions {
  /** When the open note was created, or null for a draft not written yet: the day its first label is read against. */
  createdAt: () => number | null
  /** The app's clock. */
  now: () => number
}

const TIMED = new Set(TIMED_NODES)

const timeIn = (node: PMNode): number | null => (typeof node.attrs[WRITTEN_AT] === 'number' ? node.attrs[WRITTEN_AT] : null)
const hasWords = (node: PMNode): boolean => node.type.name === IMAGE_NODE || node.textContent.trim() !== ''

/** Whether a change writes: not undo or redo, and not a rewrite that keeps the times, nor anything that follows one. */
function writes(transactions: readonly Transaction[]): boolean {
  if (!transactions.some((tr) => tr.docChanged)) return false
  return !transactions.some((tr) => {
    const root = (tr.getMeta('appendedTransaction') as Transaction | undefined) ?? tr
    return isHistoryTransaction(root) || root.getMeta(KEEP_TIMES) === true
  })
}

/** The pictures a document holds, by attachment. */
function picturesIn(doc: PMNode): Set<unknown> {
  const ids = new Set<unknown>()
  doc.descendants((node) => {
    if (node.type.name === IMAGE_NODE) ids.add(node.attrs.attachmentId)
    return !node.isTextblock
  })
  return ids
}

/** The times of the lines in a pasted or dropped slice, by their words. */
function timesIn(slice: Slice): Map<string, number> {
  const times = new Map<string, number>()
  slice.content.descendants((node) => {
    const time = TIMED.has(node.type.name) && node.isTextblock ? timeIn(node) : null
    if (time !== null && hasWords(node)) times.set(node.textContent, time)
    return !node.isTextblock
  })
  return times
}

const isPaste = (tr: Transaction): boolean => ['paste', 'drop'].includes(tr.getMeta('uiEvent') as string)

/**
 * The time of the old words a text block holds: of the first character in it that was there
 * before the change, in the block it was in then. Undefined when every word in it is new.
 */
function oldWordsTime(node: PMNode, pos: number, back: Mapping, before: PMNode): number | null | undefined {
  let found: number | null | undefined
  node.forEach((child, offset) => {
    if (found !== undefined || !child.isText) return
    const start = pos + 1 + offset
    const text = child.text ?? ''
    for (let i = 0; i < text.length && found === undefined; i++) {
      if (!text[i]!.trim()) continue
      const from = back.mapResult(start + i, 1)
      if (from.deleted || back.mapResult(start + i + 1, -1).deleted) continue
      const block = before.resolve(from.pos).parent
      found = TIMED.has(block.type.name) ? timeIn(block) : null
    }
  })
  return found
}

function stampPlugin(options: EntryTimesOptions): Plugin {
  // The times of the lines being pasted or dropped, read just before they land. Words copied out
  // of one line go into the line they are pasted on, which keeps its own attributes: a line whose
  // words all came that way gets the time they were written.
  let pasted = new Map<string, number>()
  return new Plugin({
    key: new PluginKey('entryTimesStamp'),
    props: {
      transformPasted: (slice) => {
        pasted = timesIn(slice)
        return slice
      }
    },
    appendTransaction(transactions, oldState, newState) {
      if (!writes(transactions)) return null
      const carriedIn = transactions.some(isPaste) ? pasted : null
      const transform = combineTransactionSteps(oldState.doc, [...transactions])
      const back = transform.mapping.invert()
      const tr = newState.tr
      let moment: number | null = null
      const now = (): number => (moment ??= options.now())
      let pictures: Set<unknown> | null = null
      const seen = new Set<number>()
      for (const { newRange } of getChangedRanges(transform)) {
        for (const { node, pos } of findChildrenInRange(newState.doc, newRange, (child) => TIMED.has(child.type.name))) {
          if (seen.has(pos)) continue
          seen.add(pos)
          const time = timeIn(node)
          let next = time
          if (node.type.name === IMAGE_NODE) {
            // New unless the note held this picture already (moved, its caption or size changed).
            pictures ??= picturesIn(oldState.doc)
            if (time === null && !pictures.has(node.attrs.attachmentId)) next = now()
          } else if (!hasWords(node)) {
            next = null
          } else if (time === null) {
            // The same block, written on: its own time (none for old writing). Otherwise the time
            // of the old words it holds; when all of them are new, the time of the line they were
            // pasted from, or this moment.
            const at = back.mapResult(pos, 1)
            const was = at.deleted ? null : oldState.doc.nodeAt(at.pos)
            if (was && TIMED.has(was.type.name) && was.isTextblock && hasWords(was)) {
              next = timeIn(was)
            } else {
              const carried = oldWordsTime(node, pos, back, oldState.doc)
              next = carried === undefined ? (carriedIn?.get(node.textContent) ?? now()) : carried
            }
          }
          if (next !== time) tr.setNodeMarkup(pos, undefined, { ...node.attrs, [WRITTEN_AT]: next })
        }
      }
      return tr.docChanged ? tr : null
    }
  })
}

// ---------------------------------------------------------------- labels

const labelsKey = new PluginKey<DecorationSet>('entryTimeLabels')

/** What a picture's label is, on the decoration the labels put around it. */
interface PictureLabel {
  entryDay: string | null
  entryDated: boolean
  entryTime: string
  entryFull: string
}

export type LabelParts = Pick<EntryStamp, 'day' | 'dated' | 'time' | 'full'>

/** The label of a picture, from the decorations around it (its node view draws it). */
export function pictureLabel(decorations: readonly Decoration[]): LabelParts | null {
  for (const { spec } of decorations) {
    const label = spec as Partial<PictureLabel>
    if (typeof label.entryTime === 'string') return { day: label.entryDay ?? null, dated: label.entryDated === true, time: label.entryTime, full: label.entryFull ?? '' }
  }
  return null
}

/** The data attributes the style sheet draws a label from. */
export function labelData(label: LabelParts): Record<string, string> {
  return { ...(label.day ? { 'data-day': label.day } : {}), ...(label.dated ? { 'data-dated': '' } : {}), 'data-time': label.time }
}

/** The label beside a text entry: an empty span the style sheet draws from its data attributes. */
function labelElement(stamp: EntryStamp): HTMLElement {
  const label = document.createElement('span')
  label.className = 'entry-time'
  label.contentEditable = 'false'
  label.setAttribute('aria-hidden', 'true')
  for (const [name, value] of Object.entries(labelData(stamp))) label.setAttribute(name, value)
  label.title = stamp.full
  return label
}

/**
 * Its words start with the clock it was written at, as a session log line and a snapshot's caption
 * do: a label would say it again. A clock it does not know the time of is taken at its word.
 */
function ownClock(node: PMNode): boolean {
  const picture = node.type.name === IMAGE_NODE
  const words = picture ? String(node.attrs.caption ?? '') : node.textContent
  const clock = picture || LOG_LINE.test(words) ? leadingClock(words) : null
  const at = timeIn(node)
  if (!clock || at === null) return clock !== null
  const written = new Date(at)
  return written.getHours() === clock.hours && written.getMinutes() === clock.minutes
}

function labelsFor(doc: PMNode, options: EntryTimesOptions): DecorationSet {
  const entries: Array<{ node: PMNode; pos: number }> = []
  doc.descendants((node, pos) => {
    if (!TIMED.has(node.type.name)) return true
    if (hasWords(node)) entries.push({ node, pos })
    return false
  })
  const now = options.now()
  const stamps = entryStamps(
    entries.map(({ node }) => ({ at: timeIn(node), ownClock: ownClock(node) })),
    options.createdAt() ?? now,
    now
  )
  const decorations: Decoration[] = []
  stamps.forEach((stamp, index) => {
    const entry = entries[index]
    if (!stamp || !entry) return
    const { node, pos } = entry
    if (node.type.name === IMAGE_NODE) {
      const label: PictureLabel = { entryDay: stamp.day, entryDated: stamp.dated, entryTime: stamp.time, entryFull: stamp.full }
      decorations.push(Decoration.node(pos, pos + node.nodeSize, {}, label))
    } else {
      decorations.push(Decoration.widget(pos + 1, () => labelElement(stamp), { side: -1, ignoreSelection: true, key: `entry-time ${stamp.words} ${stamp.full}` }))
    }
  })
  return DecorationSet.create(doc, decorations)
}

function labelsPlugin(options: EntryTimesOptions): Plugin<DecorationSet> {
  return new Plugin<DecorationSet>({
    key: labelsKey,
    state: {
      init: (_config, state) => labelsFor(state.doc, options),
      apply: (tr, labels, _old, state) => (tr.docChanged ? labelsFor(state.doc, options) : labels)
    },
    props: {
      decorations: (state) => labelsKey.getState(state)
    }
  })
}

export const EntryTimes = Extension.create<EntryTimesOptions>({
  name: 'entryTimes',

  addOptions() {
    return { createdAt: () => null, now: appNow }
  },

  addGlobalAttributes() {
    return [
      {
        types: [...TIMED_NODES],
        attributes: {
          [WRITTEN_AT]: {
            default: null,
            // A line split off at its end is a new line: it gets a time of its own when written on.
            keepOnSplit: false,
            parseHTML: (element: HTMLElement) => {
              const value = element.getAttribute('data-written-at')
              return value !== null && /^\d{1,15}$/.test(value) ? writtenTime(Number(value)) : null
            },
            renderHTML: (attrs: Record<string, unknown>) => (typeof attrs[WRITTEN_AT] === 'number' ? { 'data-written-at': String(attrs[WRITTEN_AT]) } : {})
          }
        }
      }
    ]
  },

  addProseMirrorPlugins() {
    return [stampPlugin(this.options), labelsPlugin(this.options)]
  }
})
