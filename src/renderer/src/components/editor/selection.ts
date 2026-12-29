import type { Editor } from '@tiptap/core'
import { TextSelection } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'

/**
 * Bring the editor's selection in line with the caret the page shows. The browser moves the caret
 * for a click and for arrow keys itself, and the editor reads it on the next selection event, which
 * on a busy computer comes after the next key. Called before a key acts, and just before the
 * keyboard moves elsewhere, so the caret can be put back exactly where it was.
 */
export function syncSelectionFromPage(from: Editor | EditorView): void {
  if (from.isDestroyed) return
  const view = 'view' in from ? from.view : from
  const selection = view.dom.ownerDocument.getSelection()
  const { anchorNode, focusNode } = selection ?? {}
  if (!selection || !anchorNode || !focusNode || !view.dom.contains(anchorNode) || !view.dom.contains(focusNode)) return
  try {
    const { doc, selection: current, tr } = view.state
    const $anchor = doc.resolve(view.posAtDOM(anchorNode, selection.anchorOffset))
    const $head = doc.resolve(view.posAtDOM(focusNode, selection.focusOffset))
    if (current.anchor === $anchor.pos && current.head === $head.pos) return
    // A selected picture or a caret between blocks is the editor's own, till the page's caret stands in a line.
    if (!(current instanceof TextSelection) && !($anchor.parent.inlineContent && $head.parent.inlineContent)) return
    view.dispatch(tr.setSelection(TextSelection.between($anchor, $head)).setMeta('addToHistory', false))
  } catch {
    // The page's caret is somewhere the editor does not map; keep the editor's own.
  }
}
