/**
 * "Earlier versions" of the open note (main/store/history.ts keeps them): a short list in the
 * note's menu, each with the time it is from and how it starts. Picking one puts it in the note as
 * one step, so Ctrl+Z (or Undo) is back to what was there; and what was there is kept as an
 * earlier version too, as it is before every big change.
 */
import type { Editor } from '@tiptap/core'
import { closeHistory, undoDepth } from '@tiptap/pm/history'
import { Selection } from '@tiptap/pm/state'
import { extractPlainText } from '@shared/content'
import { noteStamps } from '@shared/noteStamps'
import type { NoteVersion } from '@shared/types'
import { api } from '../../lib/api'
import { announce, toast } from '../../state/actions'
import { cleanMessage } from '../../state/saver'
import { appNow } from '../../state/store'
import type { MenuEntry } from '../ui'
import { KEEP_TIMES } from './entryTimes'
import { openable } from './extensions'
import type { TitleAccess } from './organizeAction'

/** How much of a version's first line its entry shows: the menu must fit a narrow window. */
const START_LENGTH = 26

function startOf(version: NoteVersion): string {
  const line = (version.title ?? version.text.split('\n').find((part) => part.trim() !== '') ?? '').replace(/\s+/g, ' ').trim()
  if (line === '') return version.pictures > 0 ? 'Picture only' : ''
  return line.length > START_LENGTH ? `${line.slice(0, START_LENGTH - 1).trimEnd()}…` : line
}

/** The list as menu entries. `versions` null: still being read. */
export function versionEntries(versions: NoteVersion[] | null, pick: (version: NoteVersion) => void): MenuEntry[] {
  if (versions === null) return []
  if (versions.length === 0) return [{ label: 'No earlier versions yet', disabled: true, onSelect: () => undefined }]
  return versions.map((version) => {
    const when = noteStamps(version.at, version.at, appNow())[0]?.words ?? ''
    const start = startOf(version)
    return { label: start ? `${when} · ${start}` : when, hint: `${version.words} ${version.words === 1 ? 'word' : 'words'}`, onSelect: () => pick(version) }
  })
}

/** Put a version back in the open note, in place of what is there. */
export async function bringBack(editor: Editor, title: TitleAccess, noteId: string, version: NoteVersion): Promise<void> {
  try {
    const found = await api.noteVersion(noteId, version.id)
    if (!found || editor.isDestroyed) return
    const { state, view } = editor
    const content = state.schema.nodeFromJSON(openable({ content: found.content, plainText: extractPlainText(found.content) }))
    const tr = closeHistory(state.tr.replaceWith(0, state.doc.content.size, content.content)).setMeta(KEEP_TIMES, true)
    tr.setSelection(Selection.atEnd(tr.doc)).scrollIntoView()
    const before = undoDepth(state)
    view.dispatch(tr)
    view.dispatch(closeHistory(view.state.tr))
    // His title stays; a note without one gets the version's.
    if (title.get().trim() === '' && found.title) title.set(found.title)
    view.focus()
    const back = undoDepth(view.state)
    toast('Brought back', {
      action: {
        label: 'Undo',
        run: () => {
          // Only while it is the last thing that was done; after that Ctrl+Z goes step by step.
          if (editor.isDestroyed || undoDepth(editor.state) !== back || back === before) return
          editor.commands.undo()
          editor.view.focus()
        }
      }
    })
    announce('Brought back.')
  } catch (error) {
    toast(`That version could not be opened. ${cleanMessage(error)}`, { kind: 'error', duration: 9000 })
  }
}
