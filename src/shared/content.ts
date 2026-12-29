/**
 * Rich-text document helpers that work without a DOM: validation/sanitising of structured
 * content, and the derived text used for search, snippets and labels.
 *
 * `sanitizeDoc` is an allowlist. It runs in the main process on every save and on every
 * imported note, so nothing the renderer or a backup file sends can introduce an unknown
 * node, an unsafe link, or a style value outside the app's own palette.
 */
import { drawingScaleAttr } from './drawing'
import type { FontKey, Note, RichDoc, RichMark, RichNode } from './types'

export const INK_COLORS = ['muted', 'red', 'orange', 'amber', 'green', 'teal', 'blue', 'violet', 'pink'] as const
export const HIGHLIGHT_COLORS = ['amber', 'green', 'teal', 'blue', 'rose', 'violet', 'gray'] as const
export const FONT_KEYS: readonly FontKey[] = ['sans', 'serif', 'mono', 'system']
export const FONT_SIZES = [13, 15, 17, 19, 22, 26, 32] as const
export const MIN_FONT_SIZE = 10
export const MAX_FONT_SIZE = 64
export const IMAGE_NODE = 'noteImage'
export const SUGGESTED_TAGS = ['Rules', 'Setups', 'Journal'] as const

/**
 * When an entry of a note was written, as ms since 1970 (UTC): a line, a heading, a code block
 * or a picture carries it (a list or checklist entry on its own paragraph). An entry with no
 * time, everything written before times were kept included, carries no such key at all.
 */
export const WRITTEN_AT = 'writtenAt'
/**
 * When the words of a timed line were last changed, well after it was written (the editor's
 * entryTimes.ts sets it): words added later are hindsight, never what he wrote at its time. A line
 * keeps it only beside its written time.
 */
export const EDITED_AT = 'editedAt'
/**
 * Words changed on a timed line this long after it was written are a change, marked with when
 * (EDITED_AT); closer to its time they are still the writing of it, and carry no mark. So a line
 * is sure to have held no word written at or after a moment only when it was written more than
 * this long before that moment and no mark says otherwise (q/notes/collect.ts `provablyBefore`).
 */
export const EDIT_GRACE_MS = 5 * 60_000
export const TIMED_NODES: readonly string[] = ['paragraph', 'heading', 'codeBlock', IMAGE_NODE]
const EARLIEST_WRITTEN = Date.UTC(2000, 0, 1)
const LATEST_WRITTEN = Date.UTC(2100, 0, 1)
const DAY_MS = 86_400_000

export const FONT_LABELS: Record<FontKey, string> = {
  sans: 'Hyperlegible',
  serif: 'Literata',
  mono: 'JetBrains Mono',
  system: 'System'
}

export const inkVar = (name: string): string => `var(--ink-${name})`
export const highlightVar = (name: string): string => `var(--hl-${name})`
export const fontVar = (key: string): string => `var(--font-${key})`

const INK_VALUES = new Set<string>(INK_COLORS.map(inkVar))
const HIGHLIGHT_VALUES = new Set<string>(HIGHLIGHT_COLORS.map(highlightVar))
const FONT_VALUES = new Set<string>(FONT_KEYS.map(fontVar))

const ID_PATTERN = /^[A-Za-z0-9_-]{8,64}$/
const MAX_DEPTH = 60
const MAX_NODES = 200_000
const MAX_TITLE = 200
const MAX_TAG = 32
/** What he can put on one note himself. */
export const MAX_TAGS = 12
/** What a note may hold: tags put on by two computers all stay. */
const MOST_TAGS = 48
const MAX_CAPTION = 2000

export class ContentError extends Error {}

export function isValidId(value: unknown): value is string {
  return typeof value === 'string' && ID_PATTERN.test(value)
}

export function emptyDoc(): RichDoc {
  return { type: 'doc', content: [{ type: 'paragraph' }] }
}

/** Only http(s) and mailto links are kept; anything else (javascript:, file:, data:, ...) is dropped. */
export function safeLinkHref(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  if (trimmed.length === 0 || trimmed.length > 2048) return null
  let url: URL
  try {
    url = new URL(trimmed)
  } catch {
    return null
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:' && url.protocol !== 'mailto:') return null
  return url.href
}

/** One plain e-mail address. */
const EMAIL = /^[A-Za-z0-9._+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/

/**
 * The address handed to the operating system for a link he clicked, or null when it is not opened:
 * a web page, or a plain e-mail address (what a mailto: link would write for him is left off). Not
 * one with control characters in it, nor one with a user name, which makes an address look like
 * another site's ("https://broker.com@elsewhere.example").
 */
export function openableUrl(value: unknown): string | null {
  // eslint-disable-next-line no-control-regex
  if (typeof value !== 'string' || value.length > 2048 || /[\u0000-\u001f\u007f-\u009f]/.test(value)) return null
  let url: URL
  try {
    url = new URL(value)
  } catch {
    return null
  }
  if (url.protocol === 'mailto:') return EMAIL.test(url.pathname) ? `mailto:${url.pathname}` : null
  if ((url.protocol !== 'http:' && url.protocol !== 'https:') || url.username !== '' || url.password !== '') return null
  return url.href
}

export function normalizeFontSize(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const match = /^(\d{1,2}(?:\.\d)?)px$/.exec(value.trim())
  if (!match) return null
  const size = Number(match[1])
  if (size < MIN_FONT_SIZE || size > MAX_FONT_SIZE) return null
  return `${size}px`
}

export function sanitizeTitle(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const single = value.replace(/[\r\n\t]+/g, ' ').trim().slice(0, MAX_TITLE)
  return single.length > 0 ? single : null
}

export function sanitizeTags(value: unknown, most = MOST_TAGS): string[] {
  if (!Array.isArray(value)) return []
  const out: string[] = []
  const seen = new Set<string>()
  for (const raw of value) {
    if (typeof raw !== 'string') continue
    const tag = raw.replace(/\s+/g, ' ').trim().replace(/^#+\s*/, '').slice(0, MAX_TAG)
    const key = tag.toLowerCase()
    if (tag.length === 0 || seen.has(key)) continue
    seen.add(key)
    out.push(tag)
    if (out.length >= most) break
  }
  return out
}

type AttrSanitizer = (attrs: Record<string, unknown>) => Record<string, unknown> | null | undefined

interface NodeSpec {
  /** Return undefined for "no attrs", null to drop the node. */
  attrs?: AttrSanitizer
  leaf?: boolean
}

const intIn = (value: unknown, min: number, max: number, fallback: number): number => {
  const n = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(n)) return fallback
  return Math.min(max, Math.max(min, Math.round(n)))
}

/**
 * An entry's written time as a note keeps it, or null when it has none that could be one: before
 * 2000, or 2100 or later. This computer's clock plays no part, so a clock that is behind (a flat
 * battery, a date changed by hand) takes no time away from a note it loads, saves or backs up.
 */
export function storedTime(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null
  const ms = Math.round(value)
  return ms >= EARLIEST_WRITTEN && ms < LATEST_WRITTEN ? ms : null
}

/** A written time that comes in from outside a note (a paste): one a note could keep, and no more than a day ahead of this computer's clock. */
export function writtenTime(value: unknown, now = Date.now()): number | null {
  const ms = storedTime(value)
  return ms !== null && ms <= now + DAY_MS ? ms : null
}

/** The written time as the stored attributes hold it, and when its words were changed: each key only when there is a time. */
const timeOf = (a: Record<string, unknown>): { writtenAt?: number; editedAt?: number } => {
  const at = storedTime(a[WRITTEN_AT])
  const edited = storedTime(a[EDITED_AT])
  return at === null ? {} : edited === null ? { writtenAt: at } : { writtenAt: at, editedAt: edited }
}

const NODE_SPECS: Record<string, NodeSpec> = {
  // A paragraph without a time has no attributes, as before times were kept.
  paragraph: {
    attrs: (a) => {
      const time = timeOf(a)
      return time.writtenAt === undefined ? undefined : time
    }
  },
  heading: { attrs: (a) => ({ level: intIn(a.level, 1, 3, 2), ...timeOf(a) }) },
  bulletList: {},
  orderedList: { attrs: (a) => ({ start: intIn(a.start, 1, 100000, 1) }) },
  listItem: {},
  taskList: {},
  taskItem: { attrs: (a) => ({ checked: a.checked === true }) },
  blockquote: {},
  codeBlock: {
    attrs: (a) => ({ language: typeof a.language === 'string' && /^[\w+#.-]{1,40}$/.test(a.language) ? a.language : null, ...timeOf(a) })
  },
  horizontalRule: { leaf: true },
  hardBreak: { leaf: true },
  [IMAGE_NODE]: {
    leaf: true,
    attrs: (a) => {
      if (!isValidId(a.attachmentId)) return null
      const dim = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v > 0 && v < 100000 ? Math.round(v) : null)
      return {
        attachmentId: a.attachmentId,
        width: intIn(a.width, 10, 100, 100),
        caption: typeof a.caption === 'string' ? a.caption.slice(0, MAX_CAPTION) : '',
        naturalWidth: dim(a.naturalWidth),
        naturalHeight: dim(a.naturalHeight),
        // Made in the drawing space, which can reopen it: the pixel density it was saved at
        // (or `true`). Ordinary images carry no such key at all.
        ...(drawingScaleAttr(a.drawing) !== null ? { drawing: drawingScaleAttr(a.drawing) } : {}),
        ...timeOf(a)
      }
    }
  }
}

const SIMPLE_MARKS = new Set(['bold', 'italic', 'underline', 'strike', 'code'])

function sanitizeMark(raw: unknown): RichMark | null {
  if (!isRecord(raw) || typeof raw.type !== 'string') return null
  const attrs = isRecord(raw.attrs) ? raw.attrs : {}
  if (SIMPLE_MARKS.has(raw.type)) return { type: raw.type }
  if (raw.type === 'link') {
    const href = safeLinkHref(attrs.href)
    return href ? { type: 'link', attrs: { href } } : null
  }
  if (raw.type === 'highlight') {
    const color = typeof attrs.color === 'string' && HIGHLIGHT_VALUES.has(attrs.color) ? attrs.color : highlightVar('amber')
    return { type: 'highlight', attrs: { color } }
  }
  if (raw.type === 'textStyle') {
    const color = typeof attrs.color === 'string' && INK_VALUES.has(attrs.color) ? attrs.color : null
    const fontFamily = typeof attrs.fontFamily === 'string' && FONT_VALUES.has(attrs.fontFamily) ? attrs.fontFamily : null
    const fontSize = normalizeFontSize(attrs.fontSize)
    if (!color && !fontFamily && !fontSize) return null
    return { type: 'textStyle', attrs: { color, fontFamily, fontSize } }
  }
  return null
}

/** Each kind of mark once, and code text with no other: the editor cannot open words marked any other way. */
function fittingMarks(marks: RichMark[]): RichMark[] {
  const code = marks.find((mark) => mark.type === 'code')
  return code ? [code] : marks.filter((mark, index) => marks.findIndex((other) => other.type === mark.type) === index)
}

/**
 * Validate and normalise a structured document. Unknown node types are unwrapped (their
 * children are kept) so words written with a newer version of the app are not dropped;
 * unknown marks and unsafe attribute values are removed. A block where the editor cannot have one
 * (a paragraph inside a heading, words straight under the note) is moved to where it can: such a
 * note would open empty, and the first key would replace his words.
 */
export function sanitizeDoc(input: unknown): RichDoc {
  if (!isRecord(input) || input.type !== 'doc') throw new ContentError('Note content is not a document.')
  const budget = { nodes: 0 }
  const found = sanitizeChildren(input.content, 1, budget)
  const content = found.every(isPlaced) && !found.some(needsParent) ? found : placedBlocks(found)
  return { type: 'doc', content: content.length > 0 ? content : [{ type: 'paragraph' }] }
}

// ---- which block may be inside which: the editor's own rules (components/editor/extensions.ts)

const INLINE = new Set(['text', 'hardBreak'])
/** The kinds of item, and the lists that hold them. */
const ITEM_LISTS: Record<string, readonly string[]> = { listItem: ['bulletList', 'orderedList'], taskItem: ['taskList'] }
const isTextBlock = (node: RichNode): boolean => TEXT_BLOCKS.has(node.type)
const itemOf = (list: string): string | null => Object.keys(ITEM_LISTS).find((item) => ITEM_LISTS[item]!.includes(list)) ?? null
/** Words, a line break or a list's item: never a block of the note on its own. */
const needsParent = (node: RichNode): boolean => INLINE.has(node.type) || node.type in ITEM_LISTS

/** Whether everything inside this node is where the editor can have it. */
function isPlaced(node: RichNode): boolean {
  const content = node.content ?? []
  if (node.type === 'codeBlock') return content.every((child) => child.type === 'text' && !child.marks)
  if (isTextBlock(node)) return content.every((child) => INLINE.has(child.type))
  const item = itemOf(node.type)
  if (item) return content.length > 0 && content.every((child) => child.type === item && isPlaced(child))
  if (node.type in ITEM_LISTS) return content[0]?.type === 'paragraph' && content.every((child) => !needsParent(child) && isPlaced(child))
  if (node.type === 'blockquote') return content.length > 0 && content.every((child) => !needsParent(child) && isPlaced(child))
  return content.length === 0
}

/** A block around what cannot stand alone, with the attributes such a block is stored with. */
function madeBlock(type: string, child: RichNode): RichNode {
  const attrs = NODE_SPECS[type]?.attrs?.({})
  return { type, ...(attrs ? { attrs } : {}), content: [child] }
}

/** The same words, pictures and blocks in the same order, each where it can be. */
function placedBlocks(nodes: readonly RichNode[]): RichNode[] {
  const out: RichNode[] = []
  /** The block made here that the next loose words or items go on in. */
  let open: RichNode | null = null
  const into = (type: string, child: RichNode): void => {
    if (open?.type === type) open.content!.push(child)
    else out.push((open = madeBlock(type, child)))
  }
  for (const node of nodes) {
    if (INLINE.has(node.type)) into('paragraph', node)
    else if (node.type in ITEM_LISTS) into(ITEM_LISTS[node.type]![0]!, placedItem(node))
    else {
      open = null
      if (isPlaced(node)) out.push(node)
      else if (isTextBlock(node)) out.push(...placedTextBlock(node))
      else {
        const item = itemOf(node.type)
        const content = item ? (node.content ?? []).map((child) => placedItem(child.type === item ? child : madeBlock(item, child))) : placedBlocks(node.content ?? [])
        // A list or a quote with nothing in it holds no words.
        if (content.length > 0) out.push({ ...node, content })
      }
    }
  }
  return out
}

/** A list's item starts with a paragraph. */
function placedItem(item: RichNode): RichNode {
  const content = placedBlocks(item.content ?? [])
  return { ...item, content: content[0]?.type === 'paragraph' ? content : [{ type: 'paragraph' }, ...content] }
}

/** A line of text with other blocks in it: its own words stay such a line, the blocks follow in their place. */
function placedTextBlock(node: RichNode): RichNode[] {
  const code = node.type === 'codeBlock'
  const out: RichNode[] = []
  let line: RichNode[] = []
  const endLine = (): void => {
    if (line.length > 0) out.push({ ...node, content: line })
    line = []
  }
  for (const child of node.content ?? []) {
    if (!INLINE.has(child.type)) {
      endLine()
      out.push(...placedBlocks([child]))
    } else if (code) line.push({ type: 'text', text: child.text ?? '\n' })
    else line.push(child)
  }
  endLine()
  return out
}

function sanitizeChildren(raw: unknown, depth: number, budget: { nodes: number }): RichNode[] {
  if (!Array.isArray(raw)) return []
  if (depth > MAX_DEPTH) throw new ContentError('Note content is nested too deeply.')
  const out: RichNode[] = []
  for (const child of raw) {
    if (!isRecord(child) || typeof child.type !== 'string') continue
    if (++budget.nodes > MAX_NODES) throw new ContentError('Note content is too large.')

    if (child.type === 'text') {
      if (typeof child.text !== 'string' || child.text.length === 0) continue
      const node: RichNode = { type: 'text', text: child.text }
      if (Array.isArray(child.marks)) {
        const marks = fittingMarks(child.marks.map(sanitizeMark).filter((m): m is RichMark => m !== null))
        if (marks.length > 0) node.marks = marks
      }
      out.push(node)
      continue
    }

    // Its own names only: 'constructor' or 'toString' is on every object and is no node of ours.
    const spec = Object.hasOwn(NODE_SPECS, child.type) ? NODE_SPECS[child.type] : undefined
    if (!spec) {
      out.push(...sanitizeChildren(child.content, depth + 1, budget))
      continue
    }
    const node: RichNode = { type: child.type }
    if (spec.attrs) {
      const attrs = spec.attrs(isRecord(child.attrs) ? child.attrs : {})
      if (attrs === null) continue
      if (attrs !== undefined) node.attrs = attrs
    }
    if (!spec.leaf) {
      const content = sanitizeChildren(child.content, depth + 1, budget)
      if (content.length > 0) node.content = content
    }
    out.push(node)
  }
  return out
}

const TEXT_BLOCKS = new Set(['paragraph', 'heading', 'codeBlock'])

/** Nothing to read in it: spaces of every kind, and the characters that take no room at all. */
export const isBlank = (text: string): boolean => /^[\s\u200B-\u200D\u2060\uFEFF]*$/.test(text)

/**
 * The number a numbered list starts with, as he typed it ("830. "), or '' when it starts at 1. An
 * earlier version made such a list out of "830. swept the low": the number was his, a time.
 */
export function listNumber(list: RichNode): string {
  const start = list.type === 'orderedList' ? list.attrs?.start : 1
  return typeof start === 'number' && start > 1 ? `${start}. ` : ''
}

/** Body text, one line per block, with image captions left out. A list's own first number (`listNumber`) stays with its line. */
export function extractPlainText(doc: RichDoc): string {
  const lines: string[] = []
  let number = ''
  const walk = (nodes: RichNode[] | undefined): void => {
    for (const node of nodes ?? []) {
      if (TEXT_BLOCKS.has(node.type)) {
        lines.push(number + inlineText(node))
        number = ''
      } else {
        number = listNumber(node) || number
        walk(node.content)
      }
    }
  }
  walk(doc.content)
  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim()
}

function inlineText(node: RichNode): string {
  let text = ''
  for (const child of node.content ?? []) {
    if (child.type === 'text') text += child.text ?? ''
    else if (child.type === 'hardBreak') text += '\n'
    else text += inlineText(child)
  }
  return text
}

export function extractCaptions(doc: RichDoc): string {
  const captions: string[] = []
  visit(doc.content, (node) => {
    if (node.type === IMAGE_NODE && typeof node.attrs?.caption === 'string' && node.attrs.caption.trim()) {
      captions.push(node.attrs.caption.trim())
    }
  })
  return captions.join('\n')
}

/** The pictures of a note in order, each as the note holds it (its caption, width, time). */
export function imagesOf(doc: RichDoc): Array<{ attachmentId: string; caption: string } & Record<string, unknown>> {
  const images: Array<{ attachmentId: string; caption: string } & Record<string, unknown>> = []
  visit(doc.content, (node) => {
    if (node.type === IMAGE_NODE && isValidId(node.attrs?.attachmentId)) images.push({ ...node.attrs, attachmentId: node.attrs.attachmentId, caption: typeof node.attrs.caption === 'string' ? node.attrs.caption : '' })
  })
  return images
}

export function collectAttachmentIds(doc: RichDoc): string[] {
  const ids = new Set<string>()
  visit(doc.content, (node) => {
    if (node.type === IMAGE_NODE && isValidId(node.attrs?.attachmentId)) ids.add(node.attrs.attachmentId)
  })
  return [...ids]
}

export function countImages(doc: RichDoc): number {
  let count = 0
  visit(doc.content, (node) => {
    if (node.type === IMAGE_NODE) count++
  })
  return count
}

/** A note is empty only when it has no title, no visible text and no image. */
export function isContentEmpty(title: string | null | undefined, doc: RichDoc): boolean {
  if (title && title.trim().length > 0) return false
  if (countImages(doc) > 0) return false
  return extractPlainText(doc).trim().length === 0
}

export function isNoteEmpty(note: Pick<Note, 'title' | 'content'>): boolean {
  return isContentEmpty(note.title, note.content)
}

/** Title, or the first line of the note, or a neutral fallback. Never invents wording. */
export function noteLabel(note: Pick<Note, 'title' | 'plainText' | 'captions' | 'content'>, max = 80): string {
  const title = note.title?.trim()
  if (title) return truncate(title, max)
  const firstLine = note.plainText.split('\n').find((line) => line.trim().length > 0)
  if (firstLine) return truncate(firstLine.trim(), max)
  const caption = note.captions.split('\n').find((line) => line.trim().length > 0)
  if (caption) return truncate(caption.trim(), max)
  return countImages(note.content) > 0 ? 'Image note' : 'Untitled note'
}

export function truncate(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, Math.max(1, max - 1)).trimEnd()}…`
}

/** Replace the task item at `index` (document order) with the given checked state. */
export function setTaskChecked(doc: RichDoc, index: number, checked: boolean): RichDoc {
  let seen = -1
  const map = (nodes: RichNode[] | undefined): RichNode[] | undefined =>
    nodes?.map((node) => {
      if (node.type === 'taskItem') {
        seen++
        const next: RichNode = { ...node, content: map(node.content) }
        if (seen === index) next.attrs = { ...node.attrs, checked }
        return next
      }
      return node.content ? { ...node, content: map(node.content) } : node
    })
  return { type: 'doc', content: map(doc.content) }
}

/** The document with every written time taken out: what the note says, whenever it was written. */
export function withoutTimes(doc: RichDoc): RichDoc {
  const strip = (nodes: RichNode[] | undefined): RichNode[] | undefined =>
    nodes?.map((node) => {
      let next = node
      if (node.attrs && (WRITTEN_AT in node.attrs || EDITED_AT in node.attrs)) {
        const { [WRITTEN_AT]: _time, [EDITED_AT]: _edited, ...attrs } = node.attrs
        next = { ...node, attrs }
        if (Object.keys(attrs).length === 0) delete next.attrs
      }
      return next.content ? { ...next, content: strip(next.content) } : next
    })
  return { type: 'doc', content: strip(doc.content) }
}

function visit(nodes: RichNode[] | undefined, fn: (node: RichNode) => void): void {
  for (const node of nodes ?? []) {
    fn(node)
    visit(node.content, fn)
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
