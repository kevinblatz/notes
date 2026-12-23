/** The moment the window says that something may come in from his other computer (state/sync.ts). */
const runs: Array<() => void> = []

/** Q's side notes what it has at that moment: what he tells Q after it is not the other computer's to take away. */
export const whenSettled = (run: () => void): void => void runs.push(run)
export const sayAllSettled = (): void => runs.forEach((run) => run())
