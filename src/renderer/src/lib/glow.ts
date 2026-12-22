/** The words he looked for glow for a moment where they stand. Nothing on the page or in the note is changed for it. */
const GLOW_MS = 1800
let timer = 0

export function glow(range: Range | null): void {
  window.clearTimeout(timer)
  CSS.highlights.delete('found')
  if (!range || range.collapsed) return
  CSS.highlights.set('found', new Highlight(range))
  timer = window.setTimeout(() => CSS.highlights.delete('found'), GLOW_MS)
}

/** `length` characters of an element's text, from `offset` on. */
export function textRange(element: Node, offset: number, length: number): Range | null {
  const range = document.createRange()
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT)
  let at = 0
  let started = false
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const size = node.textContent?.length ?? 0
    if (!started && offset < at + size) {
      range.setStart(node, offset - at)
      started = true
    }
    if (started && offset + length <= at + size) {
      range.setEnd(node, offset + length - at)
      return range
    }
    at += size
  }
  return null
}
