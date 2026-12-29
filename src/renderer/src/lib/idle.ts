/**
 * The window's next idle moment, or soon after where it has none. In some starts of the window the browser hands out
 * none at all while nothing on it changes, or only one each time the caret blinks: work that waited for nothing else
 * would stand still for as long as the window is open. So each piece asks through here, and is short enough to come
 * between two keys all the same.
 */
const SOON_MS = 50

/** Does `piece` then; what it returns calls it off. */
export function whenIdle(piece: () => void): () => void {
  const asked = requestIdleCallback(piece, { timeout: SOON_MS })
  return () => cancelIdleCallback(asked)
}

export const idleMoment = (): Promise<void> => new Promise((resolve) => void whenIdle(resolve))
