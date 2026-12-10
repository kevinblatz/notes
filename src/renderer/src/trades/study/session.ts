/**
 * Which door the player was opened from, for its bar ("Not looked at yet · 3 of 11"). A page in
 * the shell's store holds only the ids and the place; the door's name is kept here, beside it.
 * Not stored: after a restart the bar just says "Study".
 */
let title = 'Study'

export function studyFrom(door: string): void {
  title = door
}

export function studyTitle(): string {
  return title
}
