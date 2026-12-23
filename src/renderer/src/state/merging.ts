/**
 * Putting two versions together (together.ts) is only loaded once something came in from his other
 * computer: the window starts without it. Who needs it waits for `mergingReady` first.
 */
type Merging = typeof import('./together')

let merging: Merging | null = null
export const mergingReady = async (): Promise<Merging> => (merging ??= await import('./together'))

export const wordsTogether: Merging['wordsTogether'] = (...sides) => {
  if (!merging) throw new Error('The merging is not loaded yet.')
  return merging.wordsTogether(...sides)
}
