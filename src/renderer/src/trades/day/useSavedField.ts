/**
 * A multi-line field of the day page that saves itself: uncontrolled (typing never re-renders
 * the page), stored while he types (lib/soon.ts), when the keyboard leaves it and when the page is
 * left with the keyboard still in it, so nothing typed is lost. When the stored words change under
 * it (an Undo, his other computer) the field shows them, the caret staying in its words; what he has
 * typed since is put together with them.
 *
 *   stored   the words as stored
 *   save     write them. A write that fails keeps them where they are and is tried again (actions.ts `hold`).
 *   inside   the caret is in it: what the page draws around it waits until he is out
 */
import { useEffect, useRef, useState, type FocusEvent, type RefObject } from 'react'
import { mergeText } from '@shared/sync/blocks'
import { leftForGood } from '../../lib/leaving'
import { useSoon } from '../../lib/soon'

export interface SavedField {
  field: { ref: RefObject<HTMLTextAreaElement | null>; defaultValue: string; onInput: () => void; onFocus: () => void; onBlur: (event: FocusEvent) => void }
  inside: boolean
}

/** Where a place in `was` is in `now`: in the words that stayed around it. */
function sameSpot(was: string, now: string, at: number): number {
  const least = Math.min(was.length, now.length)
  let front = 0
  while (front < least && was[front] === now[front]) front++
  if (at <= front) return at
  let back = 0
  while (back < least - front && was[was.length - 1 - back] === now[now.length - 1 - back]) back++
  return at >= was.length - back ? at - was.length + now.length : front
}

export function useSavedField(stored: string, save: (text: string) => Promise<boolean>): SavedField {
  const ref = useRef<HTMLTextAreaElement>(null)
  const latest = useRef(save)
  latest.current = save
  const [inside, setInside] = useState(false)
  /** What the field held when it was last in step with the store. */
  const base = useRef(stored)
  /** The element outlives its ref while the page is being taken down. */
  const element = useRef<HTMLTextAreaElement | null>(null)

  const soon = useSoon(async () => {
    const field = element.current
    if (!field || field.value === base.current) return true
    base.current = field.value
    return latest.current(field.value)
  })

  // The stored words changed elsewhere: show them, together with what he is typing here.
  useEffect(() => {
    const field = ref.current
    element.current = field
    if (!field || stored === base.current) return
    const next = field.value === base.current ? stored : mergeText(base.current, stored, field.value)
    base.current = stored
    if (field.value === next) return
    if (document.activeElement !== field) field.value = next
    else {
      const [from, to] = [field.selectionStart, field.selectionEnd].map((at) => sameSpot(field.value, next, at)) as [number, number]
      field.value = next
      field.setSelectionRange(from, to)
    }
    if (next !== stored) soon.touch()
  })

  return {
    inside,
    field: {
      ref,
      defaultValue: stored,
      onInput: () => soon.touch(),
      onFocus: () => setInside(true),
      onBlur: (event) => {
        void soon.now()
        if (leftForGood(event)) setInside(false)
      }
    }
  }
}
