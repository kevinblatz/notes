/**
 * The id of a day's session log: the same on every computer, so two that make today's log on their
 * own make the same note. `n` is 1, or the next free number when the log before it is in Trash.
 * Only letters, digits and dashes: an id with a colon is no id to the app (content.ts `isValidId`).
 */
export function sessionLogId(day: string, n: number): string {
  return `session-log-${day}${n > 1 ? `-${n}` : ''}`
}
