/**
 * Putting a file in its place under Windows, where another program can hold it for a moment.
 * One rule for every file the app writes beside its place and then renames.
 */
import { renameSync } from 'node:fs'

/** Wait without a timer, in one go. */
export const pause = (ms: number): void => void Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)

/** Windows can hold a file that was just written (a virus scan, the search indexer) for a moment: try again then. */
export function renameRetrying(from: string, to: string): void {
  for (let attempt = 0; ; attempt++) {
    try {
      renameSync(from, to)
      return
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code
      if (attempt >= 20 || (code !== 'EPERM' && code !== 'EACCES' && code !== 'EBUSY')) throw error
      pause(50)
    }
  }
}
