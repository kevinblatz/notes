/** What an open sheet or strip still has to put into a note, and what Q is still saving, in the order it is to be done. */
const finishers = new Map<() => Promise<boolean>, 'note' | 'end'>()
/**
 * Add something that belongs in a note and is not in it yet: a drawing on the sheet over the open
 * note (`note`: it goes in when that note is left, and when the app ends), a quick note not sent
 * (`end`: when the app ends). The note is saved after it. So is what he has just told Q (`end`).
 * `finish` resolves false when it could not be put there. Returns the way to take it out again.
 */
export function registerFinisher(finish: () => Promise<boolean>, when: 'note' | 'end'): () => void {
  finishers.set(finish, when)
  return () => {
    finishers.delete(finish)
  }
}

export async function finishAll(when: 'note' | 'end'): Promise<boolean> {
  let done = true
  for (const [finish, needs] of [...finishers]) if ((when === 'end' || needs === 'note') && !(await finish().catch(() => false))) done = false
  return done
}
