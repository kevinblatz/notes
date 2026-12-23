/**
 * Where a drawn trade's tags go (pure). A tag sits beside its box at the height of its line:
 * on the side it prefers when there is room, else on the other side, else inside the view. Tags
 * that would cover each other are moved apart, the later one down (or up when the view ends
 * there), and none leaves the view.
 */

export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

export interface TagSpec {
  key: string
  width: number
  height: number
  /** The height of its line: the tag's centre aims there. */
  y: number
  /** The box it belongs to, left and right edges. */
  x0: number
  x1: number
  prefer: 'left' | 'right'
}

export interface PlacedTag {
  key: string
  x: number
  y: number
  width: number
  height: number
  side: 'left' | 'right' | 'inside'
}

const overlaps = (a: Rect, b: Rect, pad: number): boolean =>
  a.x < b.x + b.width + pad && b.x < a.x + a.width + pad && a.y < b.y + b.height + pad && b.y < a.y + a.height + pad

/**
 * Place the tags inside `bounds`. `gap` is the room between a box and its tag and between two tags,
 * in the same units as everything else (picture pixels).
 */
export function placeTags(tags: readonly TagSpec[], bounds: Rect, gap: number): PlacedTag[] {
  const right = bounds.x + bounds.width
  const bottom = bounds.y + bounds.height
  const placed: PlacedTag[] = []
  // Top to bottom by the line they aim at: moving the later one down keeps their order.
  const order = [...tags].sort((a, b) => a.y - b.y || a.key.localeCompare(b.key))
  for (const tag of order) {
    const onRight = tag.x1 + gap
    const onLeft = tag.x0 - gap - tag.width
    const fitsRight = onRight + tag.width <= right
    const fitsLeft = onLeft >= bounds.x
    let side: PlacedTag['side']
    let x: number
    if (tag.prefer === 'right' ? fitsRight : !fitsLeft && fitsRight) {
      side = 'right'
      x = onRight
    } else if (fitsLeft) {
      side = 'left'
      x = onLeft
    } else {
      side = 'inside'
      x = Math.max(bounds.x, Math.min(right - tag.width, tag.prefer === 'right' ? onRight : onLeft))
    }
    const clampY = (y: number): number => Math.max(bounds.y, Math.min(bottom - tag.height, y))
    const want = clampY(tag.y - tag.height / 2)
    const box = { key: tag.key, x, y: want, width: tag.width, height: tag.height, side }
    // Down past whatever it covers; when that leaves the view, up above the first one instead.
    const settle = (direction: 1 | -1): boolean => {
      box.y = want
      for (let round = 0; round <= placed.length; round++) {
        const hit = placed.find((other) => overlaps(box, other, gap / 2))
        if (!hit) return true
        box.y = direction === 1 ? hit.y + hit.height + gap / 2 : hit.y - box.height - gap / 2
        if (box.y + box.height > bottom || box.y < bounds.y) return false
      }
      return !placed.some((other) => overlaps(box, other, gap / 2))
    }
    if (!settle(1) && !settle(-1)) box.y = clampY(box.y)
    placed.push(box)
  }
  return tags.map((tag) => placed.find((each) => each.key === tag.key)!)
}

/** Whether any two placed tags cover each other (for tests and for a last check). */
export function anyOverlap(tags: readonly Rect[]): boolean {
  for (let a = 0; a < tags.length; a++) for (let b = a + 1; b < tags.length; b++) if (overlaps(tags[a]!, tags[b]!, 0)) return true
  return false
}
