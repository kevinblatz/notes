/**
 * When each line and picture of a note was written, kept beside the note. Q 0.8.1 and before know
 * no such times: saving a note there (a line added, the card folded) drops every one in it. So the
 * settings row `times.<note id>` holds them as `{ version: 1, revision, lines }`, written with the
 * note (db.ts `keepTimes`), and `restoreLineTimes` puts them back at the next start of this version.
 *
 * Never guessed: a time goes back only to the same words or the same picture. Words changed there
 * have no time, and of words that stand in the note more often or less often than before, none has.
 */
import { EDITED_AT, IMAGE_NODE, storedTime, TIMED_NODES, WRITTEN_AT } from '@shared/content'
import type { RichDoc, RichNode } from '@shared/types'

export const TIMES_ROW = 'times.'

/** One line or picture: what it says, short, when it was written (0: not known) and when its words were changed. */
export type LineTime = [says: string, writtenAt: number, editedAt?: number]

const wordsOf = (node: RichNode): string => node.text ?? (node.type === 'hardBreak' ? '\n' : (node.content ?? []).map(wordsOf).join(''))

/** What tells one line from another in a note, in a few letters: this row is written with every save. */
function shortOf(words: string): string {
  let hash = 0x811c9dc5
  for (let at = 0; at < words.length; at++) hash = Math.imul(hash ^ words.charCodeAt(at), 0x01000193)
  return `${(hash >>> 0).toString(36)}.${words.length.toString(36)}`
}

/** What a line says, or null for one that has no words. */
function saysOf(node: RichNode): string | null {
  if (node.type === IMAGE_NODE) return `[${String(node.attrs?.attachmentId)}]`
  const words = wordsOf(node).trim()
  return words === '' ? null : shortOf(words)
}

/** The times of a note's lines in their order, or null when none of them has one. */
export function lineTimes(doc: RichDoc): LineTime[] | null {
  const lines: LineTime[] = []
  let any = false
  const walk = (nodes: RichNode[] | undefined): void => {
    for (const node of nodes ?? []) {
      const says = TIMED_NODES.includes(node.type) ? saysOf(node) : null
      if (says !== null) {
        const at = storedTime(node.attrs?.[WRITTEN_AT])
        const edited = storedTime(node.attrs?.[EDITED_AT])
        any ||= at !== null
        lines.push(at === null ? [says, 0] : edited === null ? [says, at] : [says, at, edited])
      }
      walk(node.content)
    }
  }
  walk(doc.content)
  return any ? lines : null
}

const countOf = (lines: readonly LineTime[]): Map<string, LineTime[]> => {
  const by = new Map<string, LineTime[]>()
  for (const line of lines) by.set(line[0], [...(by.get(line[0]) ?? []), line])
  return by
}

/** The note with the times its lines had before, where they have none now; null when there is none to put back. */
export function withLineTimes(doc: RichDoc, kept: readonly LineTime[]): RichDoc | null {
  const before = countOf(kept)
  const now = new Map<string, number>()
  const count = (nodes: RichNode[] | undefined): void => {
    for (const node of nodes ?? []) {
      const says = TIMED_NODES.includes(node.type) ? saysOf(node) : null
      if (says !== null) now.set(says, (now.get(says) ?? 0) + 1)
      count(node.content)
    }
  }
  count(doc.content)
  const passed = new Map<string, number>()
  let changed = false
  const put = (nodes: RichNode[] | undefined): RichNode[] | undefined =>
    nodes?.map((node) => {
      const says = TIMED_NODES.includes(node.type) ? saysOf(node) : null
      let next = node
      if (says !== null) {
        const nth = passed.get(says) ?? 0
        passed.set(says, nth + 1)
        const lines = before.get(says)
        const line = lines?.length === now.get(says) ? lines![nth]! : null
        if (line && line[1] !== 0 && storedTime(node.attrs?.[WRITTEN_AT]) === null) {
          next = { ...node, attrs: { ...node.attrs, [WRITTEN_AT]: line[1], ...(line[2] === undefined ? {} : { [EDITED_AT]: line[2] }) } }
          changed = true
        }
      }
      return next.content ? { ...next, content: put(next.content) } : next
    })
  const content = put(doc.content)
  return changed ? { type: 'doc', content } : null
}

/** The lines of a stored row, those that can be read. */
export function readLineTimes(stored: unknown): LineTime[] {
  const lines = (stored as { lines?: unknown } | null)?.lines
  if (!Array.isArray(lines)) return []
  return lines.filter((line): line is LineTime => Array.isArray(line) && typeof line[0] === 'string' && typeof line[1] === 'number' && (line[2] === undefined || typeof line[2] === 'number'))
}
