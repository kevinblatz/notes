/**
 * The writing of a note changed on two computers, put together: by blocks (lines, pictures, lists,
 * quotes), and inside a list or a quote again by its own blocks.
 *
 *  1. What each side did is read by laying it beside the version both had: which block is still the
 *     same, which was changed, which is new, which is gone.
 *  2. A block both still have is one block: the side that changed it has it. Where both changed it,
 *     a line that was only made longer is the longer one, a picture is one picture with both
 *     captions, a list goes on inside. Anything else stands twice, the older version first.
 *  3. What is left between two such blocks was written by one side only. It all stays, in the order
 *     it was written where every line knows its time, else the older side's first.
 *  4. The words under a picture stay under that picture and no others come to stand there
 *     (shared/pictureWords.ts says which they are).
 *
 * With no version both had, 1. falls away: what both have is once, what one has besides stays in its
 * place, and nothing is taken for deleted.
 *
 * `a` is the older side and `b` the later one (three.ts `inOrder`), so the result is the same whichever
 * computer works it out. Laid beside either of its sides again, the result stays as it is.
 */
import { EDITED_AT, IMAGE_NODE, isBlank, storedTime, withoutTimes, WRITTEN_AT } from '../content'
import { kindsOf, pictureSets, type BlockKind } from '../pictureWords'
import type { RichNode } from '../types'
import { canon } from './canon'
import { holds } from './holds'
import { pick, pickEach, same } from './three'

/** What a caption may hold (content.ts). */
const MAX_CAPTION = 2000
/** Two lists of blocks are laid beside each other pair by pair up to this many pairs; longer ones are first cut at the blocks that stand in both once. */
const MAX_PAIRS = 400_000

const ITEMS = new Set(['listItem', 'taskItem'])
const HOLDERS = new Set(['bulletList', 'orderedList', 'taskList', 'blockquote', ...ITEMS])
const LINES = new Set(['paragraph', 'heading'])

/** A block, and what is asked of it again and again. */
interface Block {
  node: RichNode
  /** What it says, whenever it was written. */
  key: string
  words: string[]
  bag: ReadonlySet<string>
  blank: boolean
  kind: BlockKind | null
  /** The pictures it stands with, as a number of its own note's sets; -1: none. */
  set: number
  /** The pictures of that set. */
  pictures: readonly string[]
  /** For words: the pictures they are under. */
  under: readonly string[] | null
  /** Every picture among the blocks beside it. */
  beside: ReadonlySet<string>
  /** What the block before it says. */
  after: string
  at: number | null
  edited: number | null
  /** The block it was in the version both had, when it is known. */
  was: Block | null
  /** No other block beside it has its time. */
  onlyAt: boolean
}

const textOf = (node: RichNode): string => (node.type === 'text' ? (node.text ?? '') : node.type === 'hardBreak' ? '\n' : (node.content ?? []).map(textOf).join(node.content?.some((child) => child.type === 'text') ? '' : '\n'))
const holdsPicture = (node: RichNode): boolean => node.type === IMAGE_NODE || (node.content ?? []).some(holdsPicture)
const timesIn = (node: RichNode): number[] => (node.content ?? []).flatMap((child) => [storedTime(child.attrs?.[WRITTEN_AT]) ?? [], timesIn(child)].flat())
const wordsIn = (text: string): string[] => text.split(/\s+/).filter((word) => !isBlank(word))
const pictureOf = (node: RichNode): string => String(node.attrs?.attachmentId)

/** `top`: the note's own blocks, where words stand under pictures. */
function blocksOf(nodes: readonly RichNode[], top: boolean): Block[] {
  const bare = withoutTimes({ type: 'doc', content: [...nodes] }).content ?? []
  const kinds = top ? kindsOf({ type: 'doc', content: [...nodes] }) : null
  const beside = new Set(top ? nodes.filter((node) => node.type === IMAGE_NODE).map(pictureOf) : [])
  const blocks = nodes.map((node, index): Block => {
    const words = wordsIn(textOf(node))
    const at = storedTime(node.attrs?.[WRITTEN_AT])
    return {
      node,
      key: canon(bare[index]),
      words,
      bag: new Set(words),
      blank: words.length === 0 && node.type !== 'horizontalRule' && !holdsPicture(node),
      kind: kinds?.[index] ?? null,
      set: -1,
      pictures: [],
      under: null,
      beside,
      after: index > 0 ? canon(bare[index - 1]) : '',
      at,
      edited: at === null ? null : storedTime(node.attrs?.[EDITED_AT]),
      onlyAt: true,
      was: null
    }
  })
  pictureSets(kinds ?? []).forEach(({ pictures, words, end }, set) => {
    const ids = pictures.map((picture) => pictureOf(nodes[picture]!))
    for (let index = pictures[0]!; index < end; index++) Object.assign(blocks[index]!, { set, pictures: ids })
    for (const index of words) blocks[index]!.under = ids
  })
  const times = new Map<number, number>()
  for (const { at } of blocks) if (at !== null) times.set(at, (times.get(at) ?? 0) + 1)
  for (const block of blocks) block.onlyAt = block.at !== null && times.get(block.at) === 1
  return blocks
}

// ---------------------------------------------------------------- one block of two

const isPicture = (block: Block): boolean => block.node.type === IMAGE_NODE

/** How much two blocks say the same, 0 to 1: of all their words, or nearly all the words of the shorter one. */
function likeness(x: Block, y: Block): number {
  const [few, many] = x.bag.size <= y.bag.size ? [x.bag, y.bag] : [y.bag, x.bag]
  if (few.size === 0) return 0
  let shared = 0
  for (const word of few) if (many.has(word)) shared++
  const all = (2 * shared) / (few.size + many.size)
  return shared / few.size >= 0.75 ? Math.max(all, 0.5) : all
}

/** Whether `long` is `short` with more words: before it, after it or in between, and nothing taken out. `o`: the version both had, when it is known. */
function onlyLonger(short: Block, long: Block, o: Block | null = null): boolean {
  const [few, many] = [short.words, long.words]
  if (few.length === 0 || few.length > many.length) return false
  const from = (start: number): boolean => few.every((word, index) => many[start + index] === word)
  for (let start = 0; start + few.length <= many.length; start++) if (from(start)) return true
  const text = few.join(' ')
  const more = many.join(' ')
  // "at the low" and "at the low, then out"; a word broken off only where it is surely the same line
  // he was still writing. A number never is: "risk 1" and "risk 15" are two things he said.
  if (more.startsWith(text)) {
    const rest = more.slice(text.length)
    const number = /\d$/.test(text) && /^[.,:]?\d/.test(rest)
    const written = short.at !== null && short.at === long.at && (o === null || text.startsWith(o.words.join(' ')))
    if (!number && (!/^[\p{L}\p{N}]/u.test(rest) || written)) return true
  }
  if (few.length < 3 || few.length < 0.6 * many.length) return false
  let next = 0
  for (const word of many) if (word === few[next]) next++
  return next === few.length
}

const withTimes = (node: RichNode, at: number | null, edited: number | null): RichNode => {
  const { [WRITTEN_AT]: _at, [EDITED_AT]: _edited, ...attrs } = node.attrs ?? {}
  const next: RichNode = { ...node, attrs: { ...attrs, ...(at === null ? {} : { [WRITTEN_AT]: at }), ...(at === null || edited === null ? {} : { [EDITED_AT]: edited }) } }
  if (Object.keys(next.attrs!).length === 0) delete next.attrs
  return next
}

/** The same words have the earlier of their times. */
function earlier(node: RichNode, a: Block, b: Block): RichNode {
  const known = [a, b].filter((block) => block.at !== null).sort((x, y) => x.at! - y.at! || (x.edited ?? 0) - (y.edited ?? 0))
  return withTimes(node, known[0]?.at ?? null, known[0]?.edited ?? null)
}

const attrsOf = (block: Block): Record<string, unknown> => withTimes(block.node, null, null).attrs ?? {}
/** With its attributes; none at all when there are none, as the app stores it. */
const made = (type: string, attrs: Record<string, unknown>, content: RichNode[] | undefined): RichNode => ({ type, ...(Object.keys(attrs).length > 0 ? { attrs } : {}), ...(content && content.length > 0 ? { content } : {}) })

function onePicture(o: Block | null, a: Block, b: Block): RichNode | null {
  const [was, one, two] = [o && attrsOf(o), attrsOf(a), attrsOf(b)]
  const attrs = pickEach(was, one, two)
  const caption = (from: Record<string, unknown> | null): string => String(from?.caption ?? '')
  const [first, second] = [caption(one), caption(two)]
  if (pick(was ? caption(was) : undefined, first, second).lost) {
    attrs.caption = holds(second, first) ? second : holds(first, second) ? first : `${first} · ${second}`
    if (String(attrs.caption).length > MAX_CAPTION) return null
  }
  return earlier({ type: IMAGE_NODE, attrs }, a, b)
}

/** A line, a heading: what kind it is and what it says are each from the side that changed it. */
function oneLine(o: Block | null, a: Block, b: Block): RichNode | null {
  const shape = (block: Block): unknown => ({ type: block.node.type, attrs: attrsOf(block) })
  const says = (block: Block): string => textOf(block.node)
  const { type, attrs } = pick(o ? shape(o) : undefined, shape(a), shape(b)).value as { type: string; attrs: Record<string, unknown> }
  const put = (from: Block): RichNode => withTimes(made(type, attrs, from.node.content), from.at, from.edited)
  if (says(a) === says(b)) return earlier(made(type, attrs, pick(o ? (o.node.content ?? []) : undefined, a.node.content ?? [], b.node.content ?? []).value), a, b)
  if (o && says(a) === says(o)) return put(b)
  if (o && says(b) === says(o)) return put(a)
  // Emptied there and changed here: the words live.
  if (o && (a.blank || b.blank)) return put(a.blank ? b : a)
  if (onlyLonger(a, b, o)) return put(b)
  if (onlyLonger(b, a, o)) return put(a)
  return null
}

/** A list, a quote, or an item of a list. */
function oneHolder(o: Block | null, a: Block, b: Block): RichNode[] | null {
  const [was, one, two] = [o?.node.content ?? null, a.node.content ?? [], b.node.content ?? []]
  if (ITEMS.has(a.node.type)) {
    // Two versions of an item's own line are two items, unless something under it would then stand twice.
    const line = join(was?.[0] ? blocksOf([was[0]], false)[0]! : null, blocksOf(one.slice(0, 1), false)[0], blocksOf(two.slice(0, 1), false)[0])
    const [under, others] = [blocksOf(one.slice(1), false), new Set(blocksOf(two.slice(1), false).flatMap((block) => [...block.bag]))]
    if (line === null && !under.some((block) => [...block.bag].some((word) => others.has(word)))) return null
  }
  const content = mergeBlocks(was, one, two, false)
  if (content.length === 0) return []
  if (ITEMS.has(a.node.type) && content[0]!.type !== 'paragraph') content.unshift({ type: 'paragraph' })
  return [made(a.node.type, pickEach(o ? attrsOf(o) : null, attrsOf(a), attrsOf(b)), content)]
}

/** The one block two versions of it make, none when nothing of it is left, or null when both have to stand. `o`: the version both had, when it is known. */
function join(o: Block | null, a: Block | undefined, b: Block | undefined): RichNode[] | null {
  if (!a || !b) return a ? [a.node] : b ? [b.node] : []
  if (a.key === b.key) return [a.at === null && b.at === null && !HOLDERS.has(a.node.type) ? a.node : sameWords(a, b)]
  if (o && a.key === o.key) return [b.node]
  if (o && b.key === o.key) return [a.node]
  const [type, other] = [a.node.type, b.node.type]
  if (type === IMAGE_NODE && other === IMAGE_NODE) return pictureOf(a.node) === pictureOf(b.node) ? listed(onePicture(o, a, b)) : null
  if (HOLDERS.has(type)) return type === other ? oneHolder(o, a, b) : null
  if (LINES.has(type) && LINES.has(other)) return listed(oneLine(o, a, b))
  if (type === 'codeBlock' && type === other && same(attrsOf(a), attrsOf(b))) return onlyLonger(a, b, o) ? [b.node] : onlyLonger(b, a, o) ? [a.node] : null
  return null
}
const listed = (node: RichNode | null): RichNode[] | null => (node ? [node] : null)

/** Two blocks that say the same, with the earlier time on every line in them. */
function sameWords(a: Block, b: Block): RichNode {
  if (!HOLDERS.has(a.node.type)) return earlier(a.node, a, b)
  const [one, two] = [blocksOf(a.node.content ?? [], false), blocksOf(b.node.content ?? [], false)]
  return { ...a.node, ...(one.length > 0 ? { content: one.map((block, index) => sameWords(block, two[index]!)) } : {}) }
}

/** Two versions of one line without the version before them: only the one he changed later says so. */
const changedLater = (before: Block, after: Block): boolean => before.onlyAt && after.onlyAt && before.at === after.at && before.edited === null && after.edited !== null && likeness(before, after) >= 0.5

/** As `join`, for two blocks nobody knows a common version of: only where they are surely one. */
function joinNew(a: Block, b: Block): RichNode[] | null {
  if (a.key === b.key) return join(null, a, b)
  if (a.blank || b.blank) return null
  if (LINES.has(a.node.type) || a.node.type === 'codeBlock') {
    if (changedLater(a, b)) return [b.node]
    if (changedLater(b, a)) return [a.node]
    // Each has a time of its own: two lines, however alike.
    if (a.at !== null && b.at !== null && a.at !== b.at) return null
  } else if (HOLDERS.has(a.node.type)) {
    if (a.node.type !== b.node.type || !shareABlock(a, b)) return null
  }
  return join(HOLDERS.has(a.node.type) ? (a.was ?? b.was) : null, a, b)
}

/** Whether two lists have an item in common, or a line one of them only made longer. */
function shareABlock(a: Block, b: Block): boolean {
  const theirs = blocksOf(b.node.content ?? [], false)
  return blocksOf(a.node.content ?? [], false).some((one) => !one.blank && theirs.some((two) => !two.blank && (one.key === two.key || (one.node.type === two.node.type && joinNew(one, two) !== null))))
}

// ---------------------------------------------------------------- two lists of blocks side by side

/** For each of `x` its partner in `y`, or -1: never crossing, and the most said the same. */
function align(x: readonly Block[], y: readonly Block[], weigh: (one: Block, two: Block) => number): number[] {
  const found = new Array<number>(x.length).fill(-1)
  const between = (fromX: number, toX: number, fromY: number, toY: number, cut: boolean): void => {
    while (fromX < toX && fromY < toY && x[fromX]!.key === y[fromY]!.key && weigh(x[fromX]!, y[fromY]!) > 0) found[fromX++] = fromY++
    // Not by an empty line: one is like another, and which one it is shows by what is before it.
    while (fromX < toX && fromY < toY && !x[toX - 1]!.blank && x[toX - 1]!.key === y[toY - 1]!.key && weigh(x[toX - 1]!, y[toY - 1]!) > 0) found[--toX] = --toY
    const [rows, width] = [toX - fromX, toY - fromY]
    if (rows === 0 || width === 0) return
    if (rows * width > MAX_PAIRS) {
      if (!cut) return
      let [lastX, lastY] = [fromX, fromY]
      for (const [atX, atY] of [...onceInBoth(x, y, fromX, toX, fromY, toY).filter(([atX, atY]) => weigh(x[atX]!, y[atY]!) > 0), [toX, toY] as const]) {
        between(lastX, atX, lastY, atY, false)
        if (atX < toX) found[atX] = atY
        ;[lastX, lastY] = [atX + 1, atY + 1]
      }
      return
    }
    const best = new Float64Array((rows + 1) * (width + 1))
    const weight = new Float64Array(rows * width)
    for (let i = rows - 1; i >= 0; i--) {
      for (let j = width - 1; j >= 0; j--) {
        const w = (weight[i * width + j] = weigh(x[fromX + i]!, y[fromY + j]!))
        const skip = Math.max(best[(i + 1) * (width + 1) + j]!, best[i * (width + 1) + j + 1]!)
        best[i * (width + 1) + j] = w > 0 ? Math.max(skip, w + best[(i + 1) * (width + 1) + j + 1]!) : skip
      }
    }
    for (let i = 0, j = 0; i < rows && j < width; ) {
      const now = best[i * (width + 1) + j]!
      const w = weight[i * width + j]!
      if (w > 0 && now === w + best[(i + 1) * (width + 1) + j + 1]!) found[fromX + i++] = fromY + j++
      else if (now === best[(i + 1) * (width + 1) + j]!) i++
      else j++
    }
  }
  between(0, x.length, 0, y.length, true)
  return found
}

/** The blocks that stand once in each, the longest run of them that is in the same order in both. */
function onceInBoth(x: readonly Block[], y: readonly Block[], fromX: number, toX: number, fromY: number, toY: number): Array<readonly [number, number]> {
  const once = (list: readonly Block[], from: number, to: number): Map<string, number> => {
    const at = new Map<string, number>()
    for (let index = from; index < to; index++) if (!list[index]!.blank) at.set(list[index]!.key, at.has(list[index]!.key) ? -1 : index)
    return at
  }
  const inY = once(y, fromY, toY)
  const pairs = [...once(x, fromX, toX)].map(([key, at]) => [at, inY.get(key) ?? -1] as const).filter(([atX, atY]) => atX >= 0 && atY >= 0)
  const ends: number[] = []
  const before = new Array<number>(pairs.length).fill(-1)
  pairs.forEach(([, atY], index) => {
    let [low, high] = [0, ends.length]
    while (low < high) {
      const middle = (low + high) >> 1
      if (pairs[ends[middle]!]![1] < atY) low = middle + 1
      else high = middle
    }
    before[index] = low > 0 ? ends[low - 1]! : -1
    ends[low] = index
  })
  const run: Array<readonly [number, number]> = []
  for (let index = ends.at(-1) ?? -1; index >= 0; index = before[index]!) run.unshift(pairs[index]!)
  return run
}

const near = (x: Block, y: Block): number => (x.at !== null && x.at === y.at ? 6 : 0) + (x.after === y.after ? 1 : 0)
/** Two empty lines say little: which one it is shows by what is before it. One kept for a picture's words is no other. */
const emptyLines = (x: Block, y: Block): number => (x.set < 0 && y.set < 0) || x.pictures.some((id) => y.pictures.includes(id)) ? 2 + (x.after === y.after ? 1 : 0) : 0

const oneLineOf = (x: Block, y: Block): boolean => x.at === null || y.at === null || x.at === y.at
/**
 * The same words on both sides: one line? Few words under two pictures the other side has never seen
 * ("long" and "long") are two, unless they were written in the same moment or after the same line.
 */
function oneOfBoth(a: Block, b: Block): boolean {
  if (!a.under || !b.under || a.under.some((id) => b.under!.includes(id))) return true
  if (a.at !== null && b.at !== null) return a.at === b.at
  // A list has no time of its own, the lines in it have.
  const inside = HOLDERS.has(a.node.type) ? timesIn(a.node) : []
  if (inside.length > 0 && same(inside, timesIn(b.node))) return true
  if (a.words.length >= 4 || (a.after === b.after && a.after.includes('"text":'))) return true
  return a.under.some((id) => b.beside.has(id)) || b.under.some((id) => a.beside.has(id))
}

/** A block of the version both had and one of a side: the same one, or that one changed? */
function asBefore(o: Block, now: Block): number {
  if (o.key === now.key) return o.blank ? emptyLines(o, now) : 100 + near(o, now)
  if (isPicture(o) || isPicture(now)) return isPicture(o) && isPicture(now) && pictureOf(o.node) === pictureOf(now.node) ? 90 : 0
  const [type, other] = [o.node.type, now.node.type]
  if (type !== other && !(LINES.has(type) && LINES.has(other))) return 0
  const like = likeness(o, now)
  return like >= (o.onlyAt && now.onlyAt && o.at === now.at ? 0.25 : 0.5) ? 20 + 60 * like + near(o, now) : 0
}

/** Two blocks of the two sides: surely one? Words under two different pictures never are. */
function asEachOther(a: Block, b: Block): number {
  if (!oneOfBoth(a, b)) return 0
  if (a.key === b.key) return a.blank ? emptyLines(a, b) : 100 + near(a, b)
  if (a.blank || b.blank || (!isPicture(a) && likeness(a, b) === 0)) return 0
  return joinNew(a, b) === null ? 0 : 50 + near(a, b)
}

// ---------------------------------------------------------------- the whole

/** A block of the result, with the blocks it was made from. */
interface Placed {
  nodes: RichNode[]
  a: Block | null
  b: Block | null
  /** Put beside the picture before it on purpose: they share their words. */
  joins?: true
}

/** `top`: these are a note's own blocks. */
export function mergeBlocks(base: readonly RichNode[] | null, older: readonly RichNode[], later: readonly RichNode[], top: boolean): RichNode[] {
  const [o, a, b] = [blocksOf(base ?? [], top), blocksOf(older, top), blocksOf(later, top)]
  if (base === null) {
    // One history is the other and more.
    const whole = withAllOf(b, a) ?? withAllOf(a, b)
    if (whole) return whole
  }
  const inA = align(o, a, asBefore)
  const inB = align(o, b, asBefore)
  o.forEach((block, index) => {
    if (inA[index]! >= 0) a[inA[index]!]!.was = block
    if (inB[index]! >= 0) b[inB[index]!]!.was = block
  })

  // The blocks all three have, as one block each.
  const anchors: Array<{ a: number; b: number; nodes: RichNode[] }> = []
  /** What one side deleted and the other never touched. */
  const gone = { a: new Set<number>(), b: new Set<number>() }
  o.forEach((block, index) => {
    const [i, j] = [inA[index]!, inB[index]!]
    if (i >= 0 && j >= 0) {
      const nodes = join(block, a[i], b[j])
      if (nodes) anchors.push({ a: i, b: j, nodes })
    } else if (i >= 0 && a[i]!.key === block.key) gone.a.add(i)
    else if (j >= 0 && b[j]!.key === block.key) gone.b.add(j)
  })
  const before = new Set(o.map((block) => block.key))
  keepPicturesOfNewWords(a, gone.a, (block, index) => !before.has(block.key) && !anchors.some((anchor) => anchor.a === index))
  keepPicturesOfNewWords(b, gone.b, (block, index) => !before.has(block.key) && !anchors.some((anchor) => anchor.b === index))

  const out: Placed[] = []
  let [fromA, fromB] = [0, 0]
  for (const anchor of [...anchors, { a: a.length, b: b.length, nodes: [] }]) {
    const restA = range(fromA, anchor.a).filter((index) => !gone.a.has(index))
    const restB = range(fromB, anchor.b).filter((index) => !gone.b.has(index))
    const partner = align(restA.map((index) => a[index]!), restB.map((index) => b[index]!), asEachOther)
    let [lastA, lastB] = [0, 0]
    const upTo = (endA: number, endB: number, next: Placed | null): void => {
      out.push(...inBetween(restA.slice(lastA, endA).map((index) => a[index]!), restB.slice(lastB, endB).map((index) => b[index]!), out.at(-1) ?? null, next))
      if (next) out.push(next)
      ;[lastA, lastB] = [endA + 1, endB + 1]
    }
    partner.forEach((at, index) => {
      if (at < 0) return
      const [one, two] = [a[restA[index]!]!, b[restB[at]!]!]
      upTo(index, at, { nodes: joinNew(one, two)!, a: one, b: two })
    })
    upTo(restA.length, restB.length, anchor.a < a.length ? { nodes: anchor.nodes, a: a[anchor.a]!, b: b[anchor.b]! } : null)
    ;[fromA, fromB] = [anchor.a + 1, anchor.b + 1]
  }
  const once = withoutMoved(out, o, a, b, movedAndChanged(o, inA, inB, a, b))
  return asOneSideHasIt(top ? withWordsApart(once) : once.flatMap((placed) => placed.nodes), o, a, b)
}

/** `side` as it is, with the earlier times, when it has every block of the other; else null. */
function withAllOf(side: readonly Block[], other: readonly Block[]): RichNode[] | null {
  const by = new Map<string, number[]>()
  side.forEach((block, index) => by.set(block.key, [...(by.get(block.key) ?? []), index]))
  const nodes = side.map((block) => block.node)
  for (const block of other) {
    if (block.blank) continue
    const same = by.get(block.key) ?? []
    const at = same.findIndex((index) => side[index]!.at === block.at)
    const found = same.splice(at >= 0 ? at : same.findIndex((index) => oneLineOf(side[index]!, block)), 1)[0]
    if (found === undefined || !oneLineOf(side[found]!, block)) return null
    nodes[found] = sameWords(side[found]!, block)
  }
  return nodes
}

/**
 * When the other side brought nothing this one lacks, the note stays the way this one has it: its
 * order, its empty lines. That is also what keeps a finished merge as it is beside either of its sides.
 */
function asOneSideHasIt(merged: RichNode[], o: readonly Block[], a: readonly Block[], b: readonly Block[]): RichNode[] {
  const said = (blocks: readonly Block[]): string[] => blocks.filter((block) => !block.blank).map((block) => block.key)
  const found = blocksOf(merged, false).filter((block) => !block.blank)
  const whole = said(found).sort().join('\n')
  const has = (side: readonly Block[]): boolean => said(side).sort().join('\n') === whole
  const [older, later] = [has(a), has(b)]
  if (!older && !later) return merged
  const all = (blocks: readonly Block[]): string => blocks.map((block) => block.key).join('\n')
  const inOrder = (blocks: readonly Block[]): string => said(blocks).join('\n')
  const laterIsAsBefore = o.length > 0 && (all(b) === all(o) || (inOrder(b) === inOrder(o) && inOrder(a) !== inOrder(o)))
  const side = later && !(older && laterIsAsBefore) ? b : a
  // With the times the merge found for the same words.
  const nodes = new Map<string, RichNode[]>()
  for (const { key, node } of found) nodes.set(key, [...(nodes.get(key) ?? []), node])
  return side.map((block) => (block.blank ? block.node : nodes.get(block.key)!.shift()!))
}

const range = (from: number, to: number): number[] => Array.from({ length: Math.max(0, to - from) }, (_, index) => from + index)

/** A picture one side deleted while the other wrote straight under it: the picture stays with those words. */
function keepPicturesOfNewWords(side: readonly Block[], gone: Set<number>, isNew: (block: Block, index: number) => boolean): void {
  const seen = new Set<number>()
  const kept = new Set<number>()
  side.forEach((block, index) => {
    if (!block.under || seen.has(block.set) || gone.has(index)) return
    seen.add(block.set)
    if (isNew(block, index)) kept.add(block.set)
  })
  for (const index of [...gone]) if (kept.has(side[index]!.set) && !side[index]!.under) gone.delete(index)
}

/**
 * What each side alone has between two blocks both have. What goes on with the picture before comes
 * first and what leads to the words after comes last, so that nothing lands between a picture and
 * its words.
 */
function inBetween(a: Block[], b: Block[], before: Placed | null, after: Placed | null): Placed[] {
  if (a.length === 0 && b.length === 0) return []
  const parts = (side: 'a' | 'b', blocks: Block[]): { head: Block[]; middle: Block[]; tail: Block[] } => {
    const [last, next] = [before?.[side]?.set ?? -1, after?.[side]?.set ?? -1]
    let [start, end] = [0, blocks.length]
    while (last >= 0 && start < end && blocks[start]!.set === last) start++
    while (next >= 0 && end > start && blocks[end - 1]!.set === next) end--
    return { head: blocks.slice(0, start), middle: blocks.slice(start, end), tail: blocks.slice(end) }
  }
  const [one, two] = [parts('a', a), parts('b', b)]
  const placed = (side: 'a' | 'b', block: Block): Placed => ({ nodes: [block.node], a: side === 'a' ? block : null, b: side === 'b' ? block : null })
  /** The blocks of one set from both sides: the pictures, the one empty line kept under them, the words. */
  const together = (first: Block[], second: Block[], hasLine: boolean): Placed[] => {
    const all = [...first.map((block) => placed('a', block)), ...second.map((block) => placed('b', block))]
    const of = (wanted: (block: Block) => boolean): Placed[] => all.filter((item) => wanted((item.a ?? item.b)!))
    const words = inTime(of((block) => block.under !== null).filter((item) => item.a), of((block) => block.under !== null).filter((item) => item.b))
    return [...of(isPicture).map((item) => ({ ...item, joins: true as const })), ...(hasLine ? [] : of((block) => block.blank).slice(0, 1)), ...words]
  }
  /** Under a picture both have: the words of the side that only wrote there first, straight under it; pictures the other put after it bring their own words. */
  const under = (): Placed[] => {
    const hasLine = isLine(before) || isLine(after) || (before?.a ?? before?.b)?.under != null
    if (!one.head.some(isPicture) && !two.head.some(isPicture)) return together(one.head, two.head, hasLine)
    const [first, second] = two.head.some(isPicture) ? [one.head, two.head] : [two.head, one.head]
    const from = (blocks: Block[]): Placed[] => (blocks === one.head ? together(blocks, [], false) : together([], blocks, false))
    return [...from(first), ...from(second)]
  }
  const isLine = (item: Placed | null): boolean => (item?.a ?? item?.b)?.kind === 'empty'
  const tail = together(one.tail, two.tail, isLine(after))
  // The first picture over the words after opens its own set.
  if (tail[0]?.joins) tail[0] = { nodes: tail[0].nodes, a: tail[0].a, b: tail[0].b }
  return [
    ...under(),
    ...inTime(one.middle.map((block) => placed('a', block)), two.middle.map((block) => placed('b', block))),
    ...tail
  ]
}

/** What both sides wrote in one place: by its time where every line has one and each side is in order, else the older side's first. */
function inTime(a: Placed[], b: Placed[]): Placed[] {
  if (a.length === 0 || b.length === 0) return [...a, ...b]
  interface Unit { at: number; items: Placed[] }
  /** Pictures with their words, or a line with the empty lines after it; null when one has no time. */
  const units = (items: Placed[]): Unit[] | null => {
    const found: Unit[] = []
    for (const item of items) {
      const block = (item.a ?? item.b)!
      const unit = found.at(-1)
      const lastSet = unit ? (unit.items.at(-1)!.a ?? unit.items.at(-1)!.b)!.set : -1
      const at = block.at ?? firstTime(block.node)
      if (unit && (block.blank || (block.set >= 0 && block.set === lastSet && block.under === null) || (block.set >= 0 && lastSet === block.set && isPicture((unit.items[0]!.a ?? unit.items[0]!.b)!)))) unit.items.push(item)
      else if (block.blank) found.push({ at: 0, items: [item] })
      else if (at === null) return null
      else found.push({ at, items: [item] })
    }
    return found.every((unit, index) => index === 0 || found[index - 1]!.at <= unit.at) ? found : null
  }
  const [one, two] = [units(a), units(b)]
  if (!one || !two) return [...a, ...b]
  const out: Placed[] = []
  for (let i = 0, j = 0; i < one.length || j < two.length; ) {
    const older = j >= two.length || (i < one.length && one[i]!.at <= two[j]!.at)
    out.push(...(older ? one[i++]! : two[j++]!).items)
  }
  return out
}

/** The first written time inside a list or a quote. */
function firstTime(node: RichNode): number | null {
  for (const child of node.content ?? []) {
    const at = storedTime(child.attrs?.[WRITTEN_AT]) ?? firstTime(child)
    if (at !== null) return at
  }
  return null
}

/** Blocks one side only moved, and the other changed where they were or deleted: that is what counts. */
function movedAndChanged(o: Block[], inA: number[], inB: number[], a: Block[], b: Block[]): Set<Block> {
  const moved = new Set<Block>()
  const look = (side: Block[], here: number[], there: number[], other: Block[]): void => {
    const known = new Set(here)
    const before = new Set(o.map((block) => block.key))
    const withNews = new Set(side.filter((block) => block.under && !before.has(block.key)).map((block) => block.set))
    o.forEach((block, index) => {
      if (block.blank || here[index]! >= 0) return
      const now = other[there[index]!]
      const deleted = !now && !other.some((one) => one.key === block.key || (isPicture(one) && isPicture(block) && pictureOf(one.node) === pictureOf(block.node)))
      if (!deleted && (!now || now.key === block.key || isPicture(block))) return
      const at = side.findIndex((found, place) => found.key === block.key && !known.has(place) && !moved.has(found) && oneLineOf(found, block) && !(isPicture(found) && withNews.has(found.set)))
      if (at >= 0) moved.add(side[at]!)
    })
  }
  look(a, inA, inB, b)
  look(b, inB, inA, a)
  return moved
}

/** A block that stands in two places because one side moved it, or both did: once, where the later side has it. */
function withoutMoved(out: Placed[], o: Block[], a: Block[], b: Block[], moved: ReadonlySet<Block>): Placed[] {
  const name = (block: Block): string | null => (isPicture(block) ? pictureOf(block.node) : block.blank || block.node.type === 'horizontalRule' ? null : block.key)
  const count = (blocks: readonly Block[]): Map<string, number> => {
    const by = new Map<string, number>()
    for (const block of blocks) if (name(block) !== null) by.set(name(block)!, (by.get(name(block)!) ?? 0) + 1)
    return by
  }
  const [ofA, ofB, found] = [count(a), count(b), new Map<string, Placed[]>()]
  for (const item of out) {
    const key = name((item.a ?? item.b)!)
    if (key !== null) found.set(key, [...(found.get(key) ?? []), item])
  }
  const drop = new Set<Placed>(out.filter((item) => moved.has((item.a ?? item.b)!) && !(item.a && item.b)))
  /** The older side's picture that went, and where the picture is now. */
  const nowAt = new Map<number, Placed>()
  for (const [key, items] of found) {
    let over = items.length - Math.max(ofA.get(key) ?? 0, ofB.get(key) ?? 0)
    for (const item of items) {
      if (over <= 0) break
      if (!item.a || item.b || drop.has(item)) continue
      const other = items.find((there) => there.b && !there.a && !drop.has(there) && (isPicture(item.a!) || (oneLineOf(item.a!, there.b) && oneOfBoth(item.a!, there.b))))
      if (!other) continue
      if (isPicture(item.a)) {
        const one = onePicture(o.find((block) => name(block) === key) ?? null, item.a, other.b!)
        if (!one) continue
        other.nodes = [one]
        if (item.a.set >= 0) nowAt.set(item.a.set, other)
      }
      drop.add(item)
      over--
    }
  }
  if (drop.size === 0) return out
  let left = out.filter((item) => !drop.has(item))
  // The words the older side has under a picture that stands elsewhere now go there with it.
  for (const [set, picture] of nowAt) {
    if (left.some((item) => item.a && isPicture(item.a) && item.a.set === set)) continue
    const words = left.filter((item) => item.a && !item.b && item.a.set === set && item.a.under !== null)
    left = left.filter((item) => !(item.a && !item.b && item.a.set === set))
    let end = left.indexOf(picture)
    while (left[end + 1]?.b && left[end + 1]!.b!.set === picture.b!.set && picture.b!.set >= 0) end++
    left.splice(end + 1, 0, ...words)
  }
  return left
}

/** Words that stood under no picture get an empty line before them where they would come to stand under one; so does a picture that would share another's words. */
function withWordsApart(items: Placed[]): RichNode[] {
  const out: RichNode[] = []
  /** What the end of the note is to a picture's words. */
  let end: 'free' | 'picture' | 'line' | 'words' = 'free'
  let sets = { a: -1, b: -1 }
  for (const { nodes, a, b, joins } of items) {
    const kind = kindsOf({ type: 'doc', content: nodes })[0]
    if (!kind) continue
    const sameSet = joins === true || (a !== null && a.set >= 0 && a.set === sets.a) || (b !== null && b.set >= 0 && b.set === sets.b)
    if (kind === 'words' && end !== 'free' && !(a?.under ?? b?.under)) {
      if (end === 'picture') out.push({ type: 'paragraph' })
      out.push({ type: 'paragraph' })
      end = 'free'
    } else if (kind === 'picture' && end === 'picture' && !sameSet) out.push({ type: 'paragraph' })
    out.push(...nodes)
    if (kind === 'picture' || kind === 'snapshot') {
      sets = { a: a?.set ?? (sameSet ? sets.a : -1), b: b?.set ?? (sameSet ? sets.b : -1) }
      end = 'picture'
    } else if (kind === 'empty') end = end === 'picture' ? 'line' : 'free'
    else if (kind === 'alone') end = 'free'
    else if (end !== 'free') end = 'words'
  }
  return out
}

// ---------------------------------------------------------------- plain text

/** Words he typed in a plain field, by lines, as the blocks of a note. */
export function mergeText(base: string | null, older: string, later: string): string {
  const lines = (text: string): RichNode[] => (text === '' ? [] : text.split('\n').map((line) => ({ type: 'paragraph', ...(line === '' ? {} : { content: [{ type: 'text', text: line }] }) })))
  return mergeBlocks(base === null ? null : lines(base), lines(older), lines(later), false).map(textOf).join('\n')
}
