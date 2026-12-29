/**
 * What a hand does that is never quite still: it slips a little between down and up, and it presses
 * twice where once is enough. Where it went down is kept here for whoever has to tell a click from a
 * drag, and the second press of a double click is let go when something else has come up under it.
 */

/** So far a hand slips and still means the place where it pressed. */
export const NEAR = 10
/** Two presses are a double click as computers count them: within this, and this close. Further off the second is a press of its own, meant for what is there. */
const TWICE_MS = 500
const TWICE_NEAR = 5

export interface Press {
  x: number
  y: number
  /** What lay under it. */
  target: Element | null
}

let last: (Press & { at: number; front: string }) | null = null

/** Where the last press went down; null after one that was let go, and with another button. */
export const lastPress = (): Press | null => last

type Point = Pick<MouseEvent, 'clientX' | 'clientY'>
/** In whole pixels: the page has a press finer than a click or a drag. */
const between = ({ clientX, clientY }: Point, { x, y }: Pick<Press, 'x' | 'y'>): number => Math.hypot(Math.floor(clientX) - Math.floor(x), Math.floor(clientY) - Math.floor(y))
/** Whether this is about where that press went down. */
export const isNear = (point: Point, press: Pick<Press, 'x' | 'y'>): boolean => between(point, press) <= NEAR

/**
 * `front` says what lies in front. When that is something else than it was at the first press of a
 * double click, the second was never meant for it: a card opened his note, "Log note" brought the
 * board. Only that one press goes; the next one counts, wherever and however soon.
 */
export function installHand(front: () => string): void {
  let lettingGo = false
  const listen = <K extends keyof WindowEventMap>(kind: K, act: (event: WindowEventMap[K]) => void): void => window.addEventListener(kind, act, true)
  const stop = (event: Event): void => {
    event.preventDefault()
    event.stopImmediatePropagation()
  }
  listen('pointerdown', (event) => {
    const now = front()
    lettingGo = event.button === 0 && last !== null && last.front !== now && event.timeStamp - last.at < TWICE_MS && between(event, last) <= TWICE_NEAR
    last = event.button === 0 && !lettingGo ? { x: event.clientX, y: event.clientY, target: event.target instanceof Element ? event.target : null, at: event.timeStamp, front: now } : null
    if (lettingGo) stop(event)
  })
  for (const kind of ['mousedown', 'pointerup', 'mouseup', 'click', 'dblclick'] as const) {
    // A click with no count is a key's or the app's own.
    listen(kind, (event) => lettingGo && (kind !== 'click' || event.detail > 0) && stop(event))
  }
  // A key in between: those are two presses.
  listen('keydown', () => {
    lettingGo = false
    if (last) last.at = -Infinity
  })
}
