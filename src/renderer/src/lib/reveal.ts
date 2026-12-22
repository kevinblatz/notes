/** Room kept around a note that is brought into view: what is next to it can be seen. */
const ROOM = 56
/** How long the cards around it may still be taking their size. */
const SETTLE_MS = 400

/** The one under way: a later one takes its place. */
let latest = 0

/** Where a card comes to rest: one that glides (lib/flip.ts) is still drawn on its way there. */
function restOf(card: HTMLElement): { top: number; bottom: number; height: number } {
  const top = (card.offsetParent?.getBoundingClientRect().top ?? 0) + card.offsetTop
  return { top, bottom: top + card.offsetHeight, height: card.offsetHeight }
}

/**
 * Bring a note of the board into view with room around it. A long way off, at once: nothing to
 * watch go by. A card out of view has no size yet, only a guess (`contain-intrinsic-size`): the
 * place is looked at again for a moment, while the cards around it are drawn.
 */
export function reveal(scroller: HTMLElement, card: HTMLElement, smooth: boolean): void {
  const mine = ++latest
  let settled = performance.now()
  let at = scroller.scrollTop
  const go = (): void => {
    // A scroll of his own meanwhile stands.
    if (mine !== latest || !card.isConnected || Math.abs(scroller.scrollTop - at) > 2) return
    const view = scroller.getBoundingClientRect()
    const box = restOf(card)
    const room = Math.min(ROOM, Math.max(0, (view.height - box.height) / 2))
    const above = box.top - view.top - room
    const below = box.bottom - view.bottom + room
    // One taller than the window: its foot, where its last words are, unless its top is what is out of sight.
    const wanted = above < 0 ? (box.height > view.height ? Math.min(0, below) : above) : Math.max(0, below)
    const by = Math.max(-scroller.scrollTop, Math.min(wanted, scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop))
    if (smooth && Math.abs(by) >= 1 && Math.abs(by) <= view.height * 2) {
      at = scroller.scrollTop + by
      scroller.addEventListener('scrollend', go, { once: true })
      scroller.scrollBy({ top: by, behavior: 'smooth' })
      return
    }
    if (Math.abs(by) >= 1) {
      scroller.scrollBy({ top: by, behavior: 'instant' })
      at = scroller.scrollTop
      settled = performance.now()
    } else if (performance.now() - settled > SETTLE_MS) return
    requestAnimationFrame(go)
  }
  go()
}
