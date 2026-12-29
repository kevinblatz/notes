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
 *   - What is dragged, cut or copied in the app keeps its time where it is dropped or pasted, in
 *     this note or another, and old writing keeps having none. Words from anywhere else are
 *     written when they are pasted.
 *   - Undo and redo bring the times back with the words and give out none. Organize
 *     (KEEP_TIMES) rewrites the note and keeps every time as it was.
 * Words written on, or taken off, a timed line more than EDIT_GRACE_MS after it was written are
 * marked with when (`editedAt`), the latest change: Q shows them as changed then, never as written
 * at the line's time. The mark goes wherever the line's time goes (split, moved, pasted, made a
 * heading) and away with it; a move is no change.
 * Only the blocks a change touched are looked at.
 *
 * The labels are decorations: an empty, non-editable span at the start of the entry whose time
 * the style sheet draws from its data attributes, so the note's text never holds it. A picture
 * draws its own (ImageNodeView), from the decoration around it. How a label reads, and which
 * entries get one, is shared/noteStamps.ts (`entryStamps`).
 */
import { combineTransactionSteps, Extension, findChildrenInRange, getChangedRanges } from '@tiptap/core'
import { isHistoryTransaction } from '@tiptap/pm/history'
import { Fragment, Slice, type Node as PMNode } from '@tiptap/pm/model'
import { Plugin, PluginKey, Selection, TextSelection, type Transaction } from '@tiptap/pm/state'
import type { Mapping } from '@tiptap/pm/transform'
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view'
import { EDIT_GRACE_MS, EDITED_AT, IMAGE_NODE, TIMED_NODES, WRITTEN_AT, writtenTime } from '@shared/content'
import { entryStamps, type EntryStamp } from '@shared/noteStamps'
import { LOG_LINE, startsWithOwnClock } from '@shared/sessionLog'
import { appNow } from '../../state/store'
import { clickAround } from './freeLine'
import { syncSelectionFromPage } from './selection'

/** Set on a transaction that rewrites the note without writing anything in it (Organize, a drawing drawn on again): every time stays as it was. */
export const KEEP_TIMES = 'entryTimes.keep'
/** Words changed on a line this long after it was written are a change, not still the writing of it (shared/content.ts). */
export { EDIT_GRACE_MS }

export interface EntryTimesOptions {
  /** When the open note was created, or null for a draft not written yet: the day its first label is read against. */
  createdAt: () => number | null
  /** The app's clock. */
  now: () => number
}

const TIMED = new Set(TIMED_NODES)

const timeIn = (node: PMNode): number | null => (typeof node.attrs[WRITTEN_AT] === 'number' ? node.attrs[WRITTEN_AT] : null)
const editedIn = (node: PMNode): number | null => (typeof node.attrs[EDITED_AT] === 'number' ? node.attrs[EDITED_AT] : null)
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

/** A line's words, whitespace aside: how a line is known again after a trip through the clipboard. */
const wordsIn = (node: PMNode): string => node.textContent.replace(/\s+/g, ' ').trim()

/** When the entries of a slice were written: its lines by their words, its pictures by their attachment; and when lines' words were changed. */
interface SliceTimes {
  lines: Map<string, number | null>
  pictures: Map<unknown, number | null>
  edits: Map<string, number>
}

/** The times the entries of a slice carry; with `all`, the entries without one too (as null). */
function timesIn(slice: Slice, all: boolean): SliceTimes {
  const times: SliceTimes = { lines: new Map(), pictures: new Map(), edits: new Map() }
  slice.content.descendants((node) => {
    if (!TIMED.has(node.type.name)) return true
    const time = timeIn(node)
    if (hasWords(node) && (all || time !== null)) {
      if (node.type.name === IMAGE_NODE) times.pictures.set(node.attrs.attachmentId, time)
      else times.lines.set(wordsIn(node), time)
      const edited = editedIn(node)
      if (edited !== null && time !== null) times.edits.set(wordsIn(node), edited)
    }
    return false
  })
  return times
}

/** What a slice says: the words of its lines and its pictures, in order. */
function wordsOf(slice: Slice): string {
  const words: string[] = []
  slice.content.descendants((node) => {
    if (!TIMED.has(node.type.name)) return true
    if (hasWords(node)) words.push(node.type.name === IMAGE_NODE ? `[${String(node.attrs.attachmentId)}]` : wordsIn(node))
    return false
  })
  return words.join('\n')
}

/**
 * What the app last copied, cut or started to drag, in any note: its words, and when each of its
 * entries was written (null for one with no time). A slice pasted or dropped with the same words
 * came from there.
 */
let copied: { words: string; times: SliceTimes } | null = null

/**
 * The slice with every line of it that has words and no time given `at`, before it lands: 3,000
 * pasted lines are one step in the note, not one for each line. The first and the last line may
 * run into the lines they are pasted between, which keep their own time (appendTransaction).
 */
function stamped(slice: Slice, at: number): Slice {
  const stamp = (fragment: Fragment): Fragment => {
    const nodes: PMNode[] = []
    fragment.forEach((node) => {
      if (node.isTextblock) nodes.push(TIMED.has(node.type.name) && hasWords(node) && timeIn(node) === null ? node.type.create({ ...node.attrs, [WRITTEN_AT]: at }, node.content, node.marks) : node)
      else nodes.push(node.childCount > 0 ? node.copy(stamp(node.content)) : node)
    })
    return Fragment.fromArray(nodes)
  }
  return new Slice(stamp(slice.content), slice.openStart, slice.openEnd)
}

const isPaste = (tr: Transaction): boolean => ['paste', 'drop'].includes(tr.getMeta('uiEvent') as string)

/**
 * The block the old words a text block holds were in: of the first character in it that was there
 * before the change (null when that was not a timed block). Undefined when every word in it is new.
 */
function oldWordsBlock(node: PMNode, pos: number, back: Mapping, before: PMNode): PMNode | null | undefined {
  let found: PMNode | null | undefined
  node.forEach((child, offset) => {
    if (found !== undefined || !child.isText) return
    const start = pos + 1 + offset
    const text = child.text ?? ''
    for (let i = 0; i < text.length && found === undefined; i++) {
      if (!text[i]!.trim()) continue
      const from = back.mapResult(start + i, 1)
      if (from.deleted || back.mapResult(start + i + 1, -1).deleted) continue
      const block = before.resolve(from.pos).parent
      found = TIMED.has(block.type.name) ? block : null
    }
  })
  return found
}

function stampPlugin(options: EntryTimesOptions): Plugin {
  // The times of the entries being pasted or dropped, read just before they land. Words copied out
  // of one line go into the line they are pasted on, which keeps its own attributes: a line whose
  // words all came that way gets the time they were written, and so does a picture.
  let pasted: SliceTimes | null = null
  /** Lines an input method started, and timed lines it changed the words of: they get their time, or their mark, when it is done. */
  let waiting: number[] = []
  let changed: number[] = []
  const follow = (transactions: readonly Transaction[]): void => {
    const mapped = (positions: number[]): number[] => positions.map((pos) => transactions.reduce((at, tr) => tr.mapping.map(at, -1), pos))
    waiting = mapped(waiting)
    changed = mapped(changed)
  }
  const noteNewLines = (transactions: readonly Transaction[], before: PMNode, after: PMNode): void => {
    follow(transactions)
    const transform = combineTransactionSteps(before, [...transactions])
    const back = transform.mapping.invert()
    for (const { newRange } of getChangedRanges(transform)) {
      for (const { node, pos } of findChildrenInRange(after, newRange, (child) => child.isTextblock && TIMED.has(child.type.name))) {
        if (waiting.includes(pos) || changed.includes(pos)) continue
        const at = back.mapResult(pos, 1)
        const was = at.deleted ? null : before.nodeAt(at.pos)
        if (timeIn(node) !== null) {
          if (!was || wordsIn(was) !== wordsIn(node)) changed.push(pos)
        } else if (hasWords(node) && (!was || !hasWords(was))) waiting.push(pos)
      }
    }
  }
  return new Plugin({
    key: new PluginKey('entryTimesStamp'),
    props: {
      handleDOMEvents: {
        compositionend: (view) => {
          window.setTimeout(() => {
            if (view.isDestroyed || view.composing || (waiting.length === 0 && changed.length === 0)) return
            const tr = view.state.tr
            const now = options.now()
            for (const pos of waiting) {
              const node = tr.doc.nodeAt(pos)
              if (node?.isTextblock && hasWords(node) && timeIn(node) === null) tr.setNodeMarkup(pos, undefined, { ...node.attrs, [WRITTEN_AT]: now })
            }
            for (const pos of changed) {
              const node = tr.doc.nodeAt(pos)
              const time = node?.isTextblock ? timeIn(node) : null
              if (!node || time === null) continue
              if (!hasWords(node)) tr.setNodeMarkup(pos, undefined, { ...node.attrs, [WRITTEN_AT]: null, [EDITED_AT]: null })
              else if (now - time > EDIT_GRACE_MS) tr.setNodeMarkup(pos, undefined, { ...node.attrs, [EDITED_AT]: now })
            }
            waiting = []
            changed = []
            if (tr.docChanged) view.dispatch(tr.setMeta(KEEP_TIMES, true))
          }, 80)
          return false
        }
      },
      transformCopied: (slice) => {
        copied = { words: wordsOf(slice), times: timesIn(slice, true) }
        return slice
      },
      transformPasted: (slice) => {
        // From the app itself, an entry without a time keeps having none. From anywhere else only
        // the times it carries count (a copy out of a note keeps them in its HTML).
        const ours = copied?.words === wordsOf(slice) ? copied.times : null
        pasted = ours ?? timesIn(slice, false)
        return ours ? slice : stamped(slice, options.now())
      }
    },
    appendTransaction(transactions, oldState, newState) {
      // Voice typing and other input methods write over their own words until they are done: marking
      // the line meanwhile makes the page write them twice. The line gets its time when they finish.
      if (transactions.some((tr) => tr.getMeta('composition') !== undefined)) {
        noteNewLines(transactions, oldState.doc, newState.doc)
        return null
      }
      follow(transactions)
      if (!writes(transactions)) return null
      const carriedIn = transactions.some(isPaste) ? pasted : null
      const transform = combineTransactionSteps(oldState.doc, [...transactions])
      const back = transform.mapping.invert()
      const tr = newState.tr
      let moment: number | null = null
      const now = (): number => (moment ??= options.now())
      /** The time a pasted or dropped entry came with (null for none), or this moment when it came with nothing. */
      const carriedOr = <K>(times: Map<K, number | null> | undefined, key: K): number | null => (times?.has(key) ? (times.get(key) ?? null) : now())
      /** The words of a block that keeps its time are not the ones it held before the change (a moved block held none here). */
      const rewritten = (node: PMNode, pos: number): boolean => {
        const at = back.mapResult(pos, 1)
        const was = at.deleted ? null : oldState.doc.nodeAt(at.pos)
        return !!was && was.isTextblock && wordsIn(was) !== wordsIn(node)
      }
      let pictures: Set<unknown> | null = null
      const seen = new Set<number>()
      for (const { newRange } of getChangedRanges(transform)) {
        for (const { node, pos } of findChildrenInRange(newState.doc, newRange, (child) => TIMED.has(child.type.name))) {
          if (seen.has(pos)) continue
          seen.add(pos)
          const time = timeIn(node)
          let next = time
          let edited = editedIn(node)
          if (node.type.name === IMAGE_NODE) {
            // New unless the note held this picture already (moved, its caption or size changed)
            // or it came with its time (cut and pasted, or copied from another note).
            pictures ??= picturesIn(oldState.doc)
            if (time === null && !pictures.has(node.attrs.attachmentId)) next = carriedOr(carriedIn?.pictures, node.attrs.attachmentId)
          } else if (!hasWords(node)) {
            next = null
          } else if (time === null) {
            // The same block, written on: its own time (none for old writing). Otherwise the time
            // of the old words it holds; when all of them are new, the time of the line they were
            // pasted or dropped from (none for old writing), or this moment.
            const at = back.mapResult(pos, 1)
            const was = at.deleted ? null : oldState.doc.nodeAt(at.pos)
            if (was && TIMED.has(was.type.name) && was.isTextblock && hasWords(was)) {
              next = timeIn(was)
              edited = editedIn(was)
            } else {
              const old = oldWordsBlock(node, pos, back, oldState.doc)
              next = old === undefined ? carriedOr(carriedIn?.lines, wordsIn(node)) : old && timeIn(old)
              edited = old === undefined ? (carriedIn?.edits.get(wordsIn(node)) ?? null) : old && editedIn(old)
            }
          } else if (node.isTextblock && now() - time > EDIT_GRACE_MS && rewritten(node, pos)) {
            edited = now()
          }
          if (next === null) edited = null
          if (next !== time || edited !== editedIn(node)) tr.setNodeMarkup(pos, undefined, { ...node.attrs, [WRITTEN_AT]: next, [EDITED_AT]: edited })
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
  label.className = 'entry-written'
  label.contentEditable = 'false'
  label.setAttribute('aria-hidden', 'true')
  for (const [name, value] of Object.entries(labelData(stamp))) label.setAttribute(name, value)
  label.title = stamp.full
  return label
}

/** Its words start with the clock it was written at, as a session log line and a snapshot's caption do: a label would say it again. */
function ownClock(node: PMNode): boolean {
  const picture = node.type.name === IMAGE_NODE
  const words = picture ? String(node.attrs.caption ?? '') : node.textContent
  return (picture || LOG_LINE.test(words)) && startsWithOwnClock(words, timeIn(node))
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
      decorations.push(Decoration.widget(pos + 1, () => labelElement(stamp), { side: -1, ignoreSelection: true, key: `entry-written ${stamp.words} ${stamp.full}` }))
    }
  })
  return DecorationSet.create(doc, decorations)
}

/** What the labels are made from, of the entries a change touched: when none of it changed, the labels only move. */
function sameEntries(before: PMNode, after: PMNode): boolean {
  const start = after.content.findDiffStart(before.content)
  if (start === null) return true
  const end = after.content.findDiffEnd(before.content)
  if (!end) return false
  const overlap = start - Math.min(end.a, end.b)
  const [toAfter, toBefore] = overlap > 0 ? [end.a + overlap, end.b + overlap] : [end.a, end.b]
  const read = (doc: PMNode, from: number, to: number): string => {
    const seen: string[] = []
    doc.nodesBetween(Math.max(0, from - 1), Math.min(doc.content.size, to + 1), (node) => {
      if (!TIMED.has(node.type.name)) return true
      seen.push(`${node.type.name}|${timeIn(node)}|${hasWords(node)}|${ownClock(node)}`)
      return false
    })
    return seen.join(';')
  }
  return read(before, start, toBefore) === read(after, start, toAfter)
}

/**
 * The labels where a change has moved them, or null when it took one away: a line written on later
 * (it gets its `editedAt`) or a picture given a caption is put in anew, and its label goes with the
 * old one.
 */
function movedLabels(labels: DecorationSet, tr: Transaction): DecorationSet | null {
  let lost = false
  const moved = labels.map(tr.mapping, tr.doc, { onRemove: () => void (lost = true) })
  return lost ? null : moved
}

/** Up from the start of a line with words: to the start of the row above it. The page goes by where the time stands that is drawn there, and passes over empty lines. */
function upFromStart(view: EditorView, event: KeyboardEvent): boolean {
  if (event.key !== 'ArrowUp' || event.ctrlKey || event.metaKey || event.altKey || event.isComposing) return false
  syncSelectionFromPage(view)
  const { doc, selection, tr } = view.state
  if (!(selection instanceof TextSelection) || selection.$head.parentOffset > 0 || selection.$head.parent.content.size === 0) return false
  const { anchor, $head } = selection
  // A picture above it is the editor's to choose.
  const above = Selection.findFrom(doc.resolve($head.before()), -1)
  if (!(above instanceof TextSelection)) return false
  const row = view.coordsAtPos(above.head, -1)
  const found = view.posAtCoords({ left: view.coordsAtPos($head.pos).left + 1, top: (row.top + row.bottom) / 2 })?.pos ?? above.head
  const to = Math.max(above.$head.start(), Math.min(found, above.head))
  view.dispatch(tr.setSelection(TextSelection.create(doc, event.shiftKey ? anchor : to, to)).scrollIntoView())
  return true
}

function labelsPlugin(options: EntryTimesOptions): Plugin<DecorationSet> {
  return new Plugin<DecorationSet>({
    key: labelsKey,
    state: {
      init: (_config, state) => labelsFor(state.doc, options),
      apply: (tr, labels, old, state) => (!tr.docChanged ? labels : ((sameEntries(old.doc, state.doc) ? movedLabels(labels, tr) : null) ?? labelsFor(state.doc, options)))
    },
    props: {
      decorations: (state) => labelsKey.getState(state),
      handleKeyDown: upFromStart,
      handleDOMEvents: {
        // A time takes the pointer, so hovering it gives the moment; a click on it puts the caret
        // where a click beside the words would: at the end of its entry's first line where it stands
        // there (a narrow window), at its start where it is in the margin before it. A picture's
        // own time is part of the picture.
        mousedown: (view, event) => {
          const label = event.target instanceof Element ? event.target.closest('.entry-written') : null
          const line = label?.parentElement
          if (!label || !line || label.closest('.image-node') || event.button !== 0) return false
          const time = label.getBoundingClientRect()
          if (time.left < line.getBoundingClientRect().left) {
            event.preventDefault()
            clickAround(view, event)
            return true
          }
          const at = view.posAtCoords({ left: time.left - 1, top: time.top + time.height / 2 })
          if (!at) return false
          event.preventDefault()
          view.dispatch(view.state.tr.setSelection(Selection.near(view.state.doc.resolve(at.pos))))
          view.focus()
          return true
        }
      }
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
          },
          [EDITED_AT]: {
            default: null,
            // It goes with the written time: a half split off gets it from the words it holds.
            keepOnSplit: false,
            parseHTML: (element: HTMLElement) => {
              const value = element.getAttribute('data-edited-at')
              return value !== null && /^\d{1,15}$/.test(value) ? writtenTime(Number(value)) : null
            },
            renderHTML: (attrs: Record<string, unknown>) => (typeof attrs[EDITED_AT] === 'number' ? { 'data-edited-at': String(attrs[EDITED_AT]) } : {})
          }
        }
      }
    ]
  },

  addProseMirrorPlugins() {
    return [stampPlugin(this.options), labelsPlugin(this.options)]
  }
})
