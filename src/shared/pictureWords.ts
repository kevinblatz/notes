/**
 * Which words of a note stand with which picture: the one place that says so. The open note, the
 * card, the large view, Find, Organize, "Log as a trade", a day's page, a trade's page and Q all
 * ask here. It is read from the order of the note alone, so nothing is stored for it, every note
 * has it already, and an older version of the app loses nothing.
 *
 *  1. A picture's words are the blocks straight under it (lines, lists, checklists, quotes, code),
 *     down to the first empty line, heading, line across or next picture. When they were written
 *     plays no part.
 *  2. One empty line straight under a picture is the place kept for its words: it ends nothing.
 *  3. Pictures with nothing between them are one set and share the words under the last.
 *  4. Everything else stands with no picture: the words above one, a quote or a list with a picture
 *     inside, and the lines the app itself puts in a session log. A log's snapshot never joins the
 *     picture above it.
 */
import { IMAGE_NODE, isBlank } from './content'
import type { NoteEntry } from './noteEntries'
import type { RichDoc, RichNode } from './types'

/**
 * What a top-level block is to the rule: a picture, a snapshot the app took for the log, words that
 * can stand under a picture, an empty line, or something that stands alone and ends the words above it.
 */
export type BlockKind = 'picture' | 'snapshot' | 'words' | 'empty' | 'alone'

/** Pictures and the words that stand with them, as numbers of the note's top-level blocks. */
export interface PictureSet {
  /** One, or several with nothing between them. */
  pictures: number[]
  /** The words under the last of them; none when he wrote none yet. */
  words: number[]
  /** The first block after the set, the empty line kept for its words counted in. */
  end: number
}

/** Pictures with their words, or one entry that stands with none: how a list of what he wrote is made. */
export interface NoteItem {
  pictures: NoteEntry[]
  words: NoteEntry[]
}

/** A line the app itself put in a log, exactly as sessionLog.ts `quickNoteLine` writes it. */
const isQuickNoteLine = (text: string): boolean => /^\d{2}:\d{2}:\d{2} — /.test(text)
/** The caption of a picture the app itself put there, exactly as sessionLog.ts `snapshotCaption` writes it. */
const isSnapshotCaption = (caption: unknown): boolean => typeof caption === 'string' && /^\d{2}:\d{2}:\d{2}(?: · |$)/.test(caption)

/** `text`: a paragraph's words. `holdsPicture`: a picture is somewhere inside the block. `caption`: a picture's own. */
export function kindOf(type: string, text: string, holdsPicture: boolean, caption: unknown): BlockKind {
  if (type === IMAGE_NODE) return isSnapshotCaption(caption) ? 'snapshot' : 'picture'
  if (holdsPicture || type === 'heading' || type === 'horizontalRule') return 'alone'
  if (type !== 'paragraph') return 'words'
  return isBlank(text) ? 'empty' : isQuickNoteLine(text) ? 'alone' : 'words'
}

export function pictureSets(kinds: readonly BlockKind[]): PictureSet[] {
  const sets: PictureSet[] = []
  for (let at = 0; at < kinds.length; at++) {
    if (kinds[at] !== 'picture' && kinds[at] !== 'snapshot') continue
    const pictures = [at]
    while (kinds[at + 1] === 'picture') pictures.push(++at)
    let end = at + 1
    if (kinds[end] === 'empty') end++
    const words: number[] = []
    while (kinds[end] === 'words') words.push(end++)
    sets.push({ pictures, words, end })
  }
  return sets
}

const textOf = (node: RichNode): string => (node.type === 'text' ? (node.text ?? '') : (node.content ?? []).map(textOf).join(''))
const holdsPicture = (node: RichNode): boolean => (node.content ?? []).some((child) => child.type === IMAGE_NODE || holdsPicture(child))
const picturesIn = (node: RichNode): RichNode[] => (node.type === IMAGE_NODE ? [node] : (node.content ?? []).flatMap(picturesIn))

export const kindsOf = (doc: RichDoc): BlockKind[] => (doc.content ?? []).map((node) => kindOf(node.type, node.type === 'paragraph' ? textOf(node) : '', holdsPicture(node), node.attrs?.caption))

export const setsOf = (doc: RichDoc): PictureSet[] => pictureSets(kindsOf(doc))

/** The note's entries (noteEntries.ts `entriesOf`) as items, in the note's order: every entry is in exactly one. */
export function itemsOf(doc: RichDoc, entries: readonly NoteEntry[]): NoteItem[] {
  const setOfBlock = new Map<number, number>()
  setsOf(doc).forEach(({ pictures, words }, n) => [...pictures, ...words].forEach((index) => setOfBlock.set(index, n)))
  const items: NoteItem[] = []
  const bySet = new Map<number, NoteItem>()
  for (const entry of entries) {
    const n = setOfBlock.get(entry.index)
    let item = n === undefined ? undefined : bySet.get(n)
    if (!item) {
      items.push((item = { pictures: [], words: [] }))
      if (n !== undefined) bySet.set(n, item)
    }
    item[entry.kind === 'picture' ? 'pictures' : 'words'].push(entry)
  }
  return items
}

/**
 * The nth picture of a note (as `imagesOf` counts them) by itself: the blocks of the set it stands in,
 * its pictures and its words apart. One inside a quote or a list is alone, and has no words. Null
 * when the note has no such picture.
 */
export function setOfPicture(doc: RichDoc, nth: number): { pictures: RichNode[]; words: RichNode[] } | null {
  const blocks = doc.content ?? []
  let before = 0
  for (const [at, block] of blocks.entries()) {
    const inside = picturesIn(block)
    before += inside.length
    if (nth < 0 || nth >= before) continue
    const set = setsOf(doc).find(({ pictures }) => pictures.includes(at))
    const pick = (indexes: readonly number[]): RichNode[] => indexes.map((index) => blocks[index]!)
    return set ? { pictures: pick(set.pictures), words: pick(set.words) } : { pictures: [inside[nth - before + inside.length]!], words: [] }
  }
  return null
}

/**
 * Where he writes on under the nth picture of a note, as the number of a top-level block: the last of
 * its words, else the empty line kept for them, else the picture itself. Null when the note has no
 * such picture.
 */
export function writesUnder(doc: RichDoc, nth: number): number | null {
  let before = 0
  for (const [at, block] of (doc.content ?? []).entries()) {
    before += picturesIn(block).length
    if (nth < 0 || nth >= before) continue
    const set = setsOf(doc).find(({ pictures }) => pictures.includes(at))
    return set?.words.at(-1) ?? (set && at === set.pictures.at(-1) && set.end > at + 1 ? at + 1 : at)
  }
  return null
}

/** The lines of a block as they read: a list's items, one by one. */
const linesOf = (node: RichNode): string[] =>
  (node.content ?? []).some((child) => child.type === 'text') ? (node.content ?? []).map((child) => (child.type === 'hardBreak' ? '\n' : textOf(child))).join('').split('\n') : (node.content ?? []).flatMap(linesOf)

/** A picture's own caption and the words under it as one caption, for a place that keeps pictures and no note: at most `most` letters, whole lines, "…" when there were more. */
export function captionWith(caption: string, words: readonly RichNode[], most: number): string {
  const lines = [caption, ...words.flatMap(linesOf)].map((line) => line.replace(/\s+/g, ' ').trim()).filter(Boolean)
  const all = lines.join(' · ')
  if (all.length <= most) return all
  let said = ''
  for (const line of lines) {
    const next = said ? `${said} · ${line}` : line
    if (next.length > most - 2) break
    said = next
  }
  return `${said || lines[0]!.slice(0, most - 2).trimEnd()} …`
}

/**
 * Up to where the end of a note is his last picture's: its words, or the empty line kept for them.
 * What the app adds by itself goes after it. 0 when his last picture is a snapshot of the app's own,
 * or there is none.
 */
export function keptUnder(kinds: readonly BlockKind[]): number {
  const last = pictureSets(kinds).at(-1)
  return last && kinds[last.pictures[0]!] === 'picture' ? last.end : 0
}
