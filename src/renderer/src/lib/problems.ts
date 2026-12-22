/** An error in the page goes into the error log beside the notes (src/main/errorLog.ts). */
import { api } from './api'

export function reportProblem(where: string, error: unknown): void {
  const { name, message, stack } = error instanceof Error ? error : { name: 'Error', message: typeof error === 'string' ? error : 'Something that is not an error was thrown.', stack: '' }
  api.reportError({ where, name: name.slice(0, 100), message: message.slice(0, 4000), stack: (stack ?? '').slice(0, 20_000) })
}

/** Those nothing in the page caught. */
export function reportUncaught(): void {
  // The browser's own note that it lays the page out once more in the next frame: no error.
  window.addEventListener('error', (event) => void (event.message.startsWith('ResizeObserver loop') || reportProblem('the page', event.error ?? event.message)))
  window.addEventListener('unhandledrejection', (event) => reportProblem('the page, a promise', event.reason))
}
