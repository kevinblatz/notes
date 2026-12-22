/**
 * A multi-line field of the day page that saves itself: uncontrolled (typing never re-renders
 * the page), saved when the keyboard leaves it and when the page is left with the keyboard still
 * in it, so nothing typed is lost. When the stored words change under it (an Undo) and he is not
 * typing in it, the field shows them.
 *
 *   stored   the words as stored
 *   save     write them (resolves false when the write failed: the field then keeps what he typed)
 */
import { useEffect, useRef, type RefObject } from 'react'
import { registerFlusher } from '../../state/actions'

export function useSavedField(stored: string, save: (text: string) => Promise<boolean>): { ref: RefObject<HTMLTextAreaElement | null>; defaultValue: string; onBlur: () => void } {
  const ref = useRef<HTMLTextAreaElement>(null)
  const latest = useRef({ stored, save })
  latest.current = { stored, save }
  /** What the field held when it was last in step with the store. */
  const base = useRef(stored)

  const flush = (): void => {
    const field = ref.current
    if (!field || field.value === base.current) return
    const text = field.value
    base.current = text
    void latest.current.save(text).then((ok) => {
      // Not stored: his words stay in the field, and the next blur tries again.
      if (!ok) base.current = latest.current.stored
    })
  }

  useEffect(() => registerFlusher(async () => {
    const field = ref.current
    if (!field || field.value === base.current) return true
    const text = field.value
    base.current = text
    const ok = await latest.current.save(text)
    if (!ok) base.current = latest.current.stored
    return ok
  }), [])

  // The stored words changed elsewhere: show them, unless he is in the middle of typing here.
  useEffect(() => {
    const field = ref.current
    if (!field || stored === base.current) return
    const untouched = field.value === base.current
    base.current = stored
    if (untouched || document.activeElement !== field) field.value = stored
  }, [stored])

  // Leaving the page with the keyboard still in the field: no blur comes, so save here.
  useEffect(() => {
    const field = ref.current
    return () => {
      if (!field || field.value === base.current) return
      void latest.current.save(field.value)
    }
  }, [])

  return { ref, defaultValue: stored, onBlur: flush }
}
