/**
 * Pictures of his other computer can come a while after the note that shows them. One that was not
 * there is asked for again once something came in; the address changes, or the window would go by
 * what it was told before.
 */
import { useEffect, useState } from 'react'

const waiting = new Set<() => void>()

/** Something came in: every picture that is missing is tried again. */
export function picturesCame(): void {
  for (const again of [...waiting]) again()
}

/** `again`: put at the end of the picture's address. */
export function useLatePicture(id: string): { missing: boolean; again: string; onError: () => void } {
  const [missing, setMissing] = useState(false)
  const [tries, setTries] = useState(0)
  useEffect(() => setMissing(false), [id])
  useEffect(() => {
    if (!missing) return
    const again = (): void => {
      setTries((n) => n + 1)
      setMissing(false)
    }
    waiting.add(again)
    return () => void waiting.delete(again)
  }, [missing])
  return { missing, again: tries > 0 ? `&again=${tries}` : '', onError: () => setMissing(true) }
}

/** The same for a picture drawn without a component of its own to hold it (components/NoteContent.tsx). */
export function whenPictureCame(run: () => void): () => void {
  const once = (): void => {
    waiting.delete(once)
    run()
  }
  waiting.add(once)
  return () => void waiting.delete(once)
}
