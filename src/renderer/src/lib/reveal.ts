/** Room kept around a note that is brought into view: what is next to it can be seen. */
const ROOM = 56
/** How long after the last card took its size the place is still looked after. */
const SETTLE_MS = 400

/** Ends the one under way: a later one takes its place. */
let stop = (): void => {}

/** Where a card comes to rest: one that glides (lib/flip.ts) is still drawn on its way there. */
function restOf(card: HTMLElement): { top: number; bottom: number; height: number } {
  const top = (card.offsetParent?.getBoundingClientRect().top ?? 0) + card.offsetTop
  return { top, bottom: top + card.offsetHeight, height: card.offsetHeight }
}

/**
 * Scroll as far as `off` says, at once and again whenever a card takes its size: one out of view has
 * none yet, only a guess (`contain-intrinsic-size`). That is before the picture is painted, so he sees
 * the board come to rest and nothing on its way there.
 */
function settle(scroller: HTMLElement, card: HTMLElement, off: () => number, smooth: boolean): void {
  stop()
  let at = scroller.scrollTop
  let timer = 0
  let gliding = false
  const go = (): void => {
    if (gliding) return
    const furthest = scroller.scrollHeight - scroller.clientHeight
    // A scroll of his own meanwhile stands.
    if (!card.isConnected || Math.abs(scroller.scrollTop - Math.min(at, furthest)) > 2) return stop()
    const by = Math.max(-scroller.scrollTop, Math.min(off(), furthest - scroller.scrollTop))
    window.clearTimeout(timer)
    // A long way off, at once: nothing to watch go by.
    if (smooth && Math.abs(by) >= 1 && Math.abs(by) <= scroller.clientHeight * 2) {
      at = scroller.scrollTop + by
      gliding = true
      scroller.scrollBy({ top: by, behavior: 'smooth' })
      return
    }
    if (Math.abs(by) >= 1) scroller.scrollBy({ top: by, behavior: 'instant' })
    at = scroller.scrollTop
    timer = window.setTimeout(stop, SETTLE_MS)
  }
  const glided = (): void => {
    gliding = false
    go()
  }
  const sizes = new ResizeObserver(go)
  stop = () => {
    sizes.disconnect()
    window.clearTimeout(timer)
    scroller.removeEventListener('scrollend', glided)
  }
  scroller.addEventListener('scrollend', glided)
  sizes.observe(scroller)
  if (card.parentElement) sizes.observe(card.parentElement)
  go()
}

/** Bring a note of the board into view with room around it. */
export function reveal(scroller: HTMLElement, card: HTMLElement, smooth: boolean): void {
  settle(
    scroller,
    card,
    () => {
      const view = scroller.getBoundingClientRect()
      const box = restOf(card)
      const room = Math.min(ROOM, Math.max(0, (view.height - box.height) / 2))
      const above = box.top - view.top - room
      const below = box.bottom - view.bottom + room
      // One taller than the window: its foot, where its last words are, unless its top is what is out of sight.
      return above < 0 ? (box.height > view.height ? Math.min(0, below) : above) : Math.max(0, below)
    },
    smooth
  )
}

/** Keep a note of the board where it was drawn (its top in the window) while others are put around it. */
export function hold(scroller: HTMLElement, card: HTMLElement, top: number): void {
  settle(scroller, card, () => restOf(card).top - top, false)
}
