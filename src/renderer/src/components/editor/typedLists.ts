/**
 * Lists started from the keyboard. TipTap makes one out of "- ", "+ ", "* ", "830. " and a quote
 * out of "> " the moment the space is typed, and takes the sign away: "- 2R" would read 2R, and
 * "830. swept the low" would lose its time. Here a list starts only when a letter follows the
 * sign, or a chart's time frame ("- 1H triple top"), as an undo step of its own ("- long" typed,
 * one Ctrl+Z puts the dash back), and a numbered one only from "1." or with the next number of the
 * list right above it. "+" and ">" stay as typed: on a trade they are a gain and "above".
 */
import { Extension, InputRule } from '@tiptap/core'
import type { Node as PMNode, NodeType } from '@tiptap/pm/model'
import type { EditorState } from '@tiptap/pm/state'
import { canJoin, findWrapping } from '@tiptap/pm/transform'
import StarterKit from '@tiptap/starter-kit'

const WITHOUT_RULES = new Set(['bulletList', 'orderedList', 'blockquote'])

/** TipTap's own set, without its rules for lists and quotes, and without strikethrough on Ctrl+Shift+S, which is no key for text in the charts beside the note. */
export const Kit = StarterKit.extend({
  addExtensions() {
    return (this.parent?.() ?? []).map((extension) => {
      if (WITHOUT_RULES.has(extension.name)) return extension.extend({ addInputRules: () => [] })
      return extension.name === 'strike' ? extension.extend({ addKeyboardShortcuts: () => ({}) }) : extension
    })
  }
})

/** Make the line a list item, its sign gone and its words kept; `attrs` are the new list's. Null when a list cannot go there. */
function startList({ tr }: EditorState, at: { from: number; to: number }, type: NodeType, attrs: Record<string, unknown>, joins: (list: PMNode) => boolean): void | null {
  tr.delete(at.from, at.to)
  const block = tr.doc.resolve(at.from).blockRange()
  const wrapping = block && findWrapping(block, type, attrs)
  if (!wrapping) return null
  tr.wrap(block, wrapping)
  const above = tr.doc.resolve(at.from - 1).nodeBefore
  if (above?.type === type && canJoin(tr.doc, at.from - 1) && joins(above)) tr.join(at.from - 1)
}

export const TypedLists = Extension.create({
  name: 'typedLists',
  addInputRules() {
    const { bulletList, orderedList } = this.editor.schema.nodes
    return [
      new InputRule({
        find: /^\s*[-*] (\p{L}|\d{1,3}(?:m|min|h|hr|d|w) )$/iu,
        undoable: false,
        handler: ({ state, range, match }) => startList(state, { from: range.from, to: range.to - match[1]!.length }, bulletList!, {}, () => true)
      }),
      new InputRule({
        find: /^\s*(\d{1,3})\. (\p{L})$/u,
        undoable: false,
        handler: ({ state, range, match }) => {
          const number = Number(match[1])
          const line = state.tr.doc.resolve(range.from)
          const above = line.depth > 0 ? state.tr.doc.resolve(line.before()).nodeBefore : null
          const next = above && above.type === orderedList ? Number(above.attrs.start ?? 1) + above.childCount : null
          if (number !== 1 && number !== next) return null
          return startList(state, { from: range.from, to: range.to - match[2]!.length }, orderedList!, { start: number }, () => number === next)
        }
      })
    ]
  }
})
