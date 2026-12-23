/**
 * What Q says, in its bubble. A list of more than eight (his rules, what Q keeps for him) shows the first
 * eight and how many more there are: a wall of text is not read, and some of them without a word would
 * leave out the rule he needs most. All of it is in the chat, and is read aloud.
 */
import { useState } from 'react'

const MOST = 8
/** The lines shown at first, and how many come after them. The line above a list is none of it, and one more is not worth a click. */
export function foldOf(text: string): { first: string; more: number } {
  const lines = text.split('\n')
  const items = lines.flatMap((line, at) => (at > 0 && line.trim() ? [at] : []))
  return items.length <= MOST + 1 ? { first: text, more: 0 } : { first: lines.slice(0, items[MOST]).join('\n'), more: items.length - MOST }
}

export function Said({ text }: { text: string }) {
  const [open, setOpen] = useState(false)
  const { first, more } = foldOf(text)
  return (
    <>
      <div className="q-bubble">{open ? text : first}</div>
      {!open && more > 0 && (
        <button className="qb-action q-more" onClick={() => setOpen(true)}>
          Show {more} more
        </button>
      )}
    </>
  )
}
