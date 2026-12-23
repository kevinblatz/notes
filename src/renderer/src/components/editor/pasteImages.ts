import type { Editor } from '@tiptap/core'
import { toast } from '../../state/actions'
import { insertImageFiles } from './extensions'

/** Pictures he pasted or dropped, or chose, into the note (at `position`, else at the caret); one that could not be read is said. */
export function pasteImageFiles(editor: Editor, files: File[], position?: number, dropped = false): void {
  void insertImageFiles(editor, files, position, dropped).then((errors) => {
    if (errors.length > 0) toast(errors[0]!, { kind: 'error', duration: 8000 })
  })
}
