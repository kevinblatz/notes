/**
 * What you say yourself of a setup in a note: "Not a missed trade" on one Q reads there as one you let go, and
 * "Count as a missed trade" on a sentence Q sees none in. It is kept in the note's free-form `extra`, each under a key
 * of its own, since two computers' notes are put together key by key (sync/mergeNote.ts): what was said on one and what
 * was said on the other both stay. Like the q switch, it is no edit of the words, and an older version keeps it without
 * knowing what it is.
 *
 * The key is when the line was written and the first sentence it is told in, never its place: a line added above it, or
 * more said after it, changes nothing. A sentence written on in, or with a word mended, is known by how it begins or
 * ends (`saidOf`); words made into something else are asked of anew.
 */
const PREFIX = 'notMissed:'
/** What the window may ask to be stored (main/ipc.ts). */
export const NOT_MISSED_KEY = /^notMissed:[0-9a-z]{1,12}:[0-9a-f]{8}$/
export const NOT_MISSED_EDGES = /^[0-9a-f]{16}$/

export interface NotMissed {
  /** A key of `markOf`. */
  key: string
  /** False once he says it is one after all: said, not taken away, so the later word counts on both computers. */
  not: boolean
  at: number
  /** `edgesOf` the sentence. */
  edges: string
  /** "Count as a missed trade": the sentence was pointed at, so it is one even where Q sees none. */
  mine?: true
}

/** A note's free-form `extra`. */
type Extra = Record<string, unknown>

const SENTENCE = /^[\s\S]*?(?:[.!?](?=\s|$)|\n)/
/** The first sentence as he means it: capitals, marks and spaces a corrector may change leave it the same. */
function plain(words: string): string[] {
  const all = words.trim()
  const first = SENTENCE.exec(all)?.[0] ?? all
  return first.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []
}
/** The sentences of some words, as the keys take them: where each starts and ends. */
export function sentencesOf(words: string): Array<{ start: number; end: number }> {
  const found: Array<{ start: number; end: number }> = []
  let start = words.length - words.trimStart().length
  while (start < words.length) {
    const rest = words.slice(start)
    const own = SENTENCE.exec(rest)?.[0] ?? rest.trimEnd()
    found.push({ start, end: start + own.trimEnd().length })
    const next = rest.slice(own.length)
    start += own.length + next.length - next.trimStart().length
  }
  return found
}
/** FNV-1a: short, and the same on every computer. */
function hash(text: string): string {
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193)
  return (h >>> 0).toString(16).padStart(8, '0')
}
/** The key of one telling: when its line was written, and its words. */
export const markOf = (at: number, words: string): string => `${PREFIX}${at.toString(36)}:${hash(plain(words).join(''))}`

/** So many words at its beginning and at its end make a sentence known again: "missed the" begins too many of them. */
const EDGE = 3
/** How a sentence begins and how it ends, each as a number: no word of his is kept a second time. */
export function edgesOf(words: string): string {
  const own = plain(words)
  return hash(own.slice(0, EDGE).join(' ')) + hash(own.slice(-EDGE).join(' '))
}
function alike(edges: string, words: string): boolean {
  const own = plain(words)
  // One of two words that he wrote on in began with those two.
  return [1, 2, EDGE].some((n) => n <= own.length && (hash(own.slice(0, n).join(' ')) === edges.slice(0, 8) || hash(own.slice(-n).join(' ')) === edges.slice(8)))
}

/** Every one of a note's, the last said first. */
function saidIn(extra: Extra): NotMissed[] {
  const said = Object.keys(extra).flatMap((key): NotMissed[] => {
    const value = extra[key] as Partial<NotMissed> | null
    if (!key.startsWith(PREFIX) || typeof value !== 'object' || value === null) return []
    return [{ key, not: value.not === true, at: typeof value.at === 'number' ? value.at : 0, edges: typeof value.edges === 'string' ? value.edges : '', ...(value.mine === true ? { mine: true } : {}) }]
  })
  return said.sort((a, b) => b.at - a.at)
}
/**
 * What he said of each of these places in one note (`at`: when the line was written, `words`: from the sentence on). A
 * word of his stands on the very sentence it was said of; where that is nowhere any more, on the one written at that
 * moment that begins or ends as it did, and on that one alone.
 */
export function saidOf(extra: Extra, places: ReadonlyArray<{ at: number; words: string }>, mine = false): Array<NotMissed | undefined> {
  const all = saidIn(extra).filter((said) => !mine || said.mine)
  if (!all.length) return places.map(() => undefined)
  const keys = places.map(({ at, words }) => markOf(at, words))
  const found = keys.map((key) => all.find((said) => said.key === key))
  for (const said of all) {
    if (found.includes(said)) continue
    const time = said.key.slice(0, said.key.lastIndexOf(':') + 1)
    const i = places.findIndex(({ words }, i) => !found[i] && keys[i]!.startsWith(time) && alike(said.edges, words))
    if (i >= 0) found[i] = said
  }
  return found
}

/** The note's new `extra` with what he said in it, nothing else changed. */
export const setNotMissed = (extra: Extra, { key, ...said }: NotMissed): Extra => ({ ...extra, [key]: said })
