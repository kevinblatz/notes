/**
 * Larger image view with real zoom and pan (the viewer of trades/ui/Stage.tsx: the wheel zooms
 * at the pointer, drag moves, double click goes close, + − 0 1 and the arrow keys). An overlay
 * inside the notes window, closed with Esc.
 *
 * One picture opens alone (`openImagePreview`). A trade's page opens a list of them
 * (`openImageList`): then ← and → step through the list while the picture fits (zoomed in, the
 * arrows move it), the bar says "2 of 5", and closing gives the keyboard back to where it was.
 * The list lives only while one of its pictures shows. A note with several pictures opens them
 * as such a list too (pictureMenu.tsx), and from there he writes on under the one he sees: the words
 * under it, or the pencil in the bar, take him into the note at that place. Any picture can be copied
 * (Ctrl+C) or saved from the bar.
 */
import { ChevronLeft, ChevronRight, Copy, ImageDown, PencilLine, X } from 'lucide-react'
import { useEffect, useRef, useState, type MouseEvent } from 'react'
import { create } from 'zustand'
import { storedTime } from '@shared/content'
import { entryStamps, type EntryStamp } from '@shared/noteStamps'
import { startsWithOwnClock } from '@shared/sessionLog'
import type { RichNode } from '@shared/types'
import { useEscape } from '../lib/escape'
import { closeImagePreview, openImagePreview, openLink } from '../state/actions'
import { appNow, useStore, type ImagePreviewState } from '../state/store'
import { Stage, StagePicture } from '../trades/ui/Stage'
import { NoteContent } from './NoteContent'
import { copyNotePicture, savePictureAs, type NotePicture } from './pictureMenu'
import { IconButton, useFocusTrap } from './ui'

/** A picture of a list. One of a note brings when it was put in and the words that stand with it. */
type ListItem = ImagePreviewState & { writtenAt?: unknown; words?: readonly RichNode[] }

/** When a block was written: its own time, or its first line's (a list keeps them on its items). */
function writtenIn(node: RichNode): number | null {
  const own = storedTime(node.attrs?.writtenAt)
  if (own !== null) return own
  for (const child of node.content ?? []) {
    const at = writtenIn(child)
    if (at !== null) return at
  }
  return null
}

/** A list as its items, one row each, so each shows its own time. */
const rowsOf = (node: RichNode): RichNode[] =>
  ['bulletList', 'orderedList', 'taskList'].includes(node.type)
    ? (node.content ?? []).map((item, n) => ({ ...node, ...(node.type === 'orderedList' ? { attrs: { ...node.attrs, start: (Number(node.attrs?.start) || 1) + n } } : {}), content: [item] }))
    : [node]

/** The times of the picture and of each row of its words, as the note shows them; the first says its day when that is not today. */
function stampsOf(item: ListItem | undefined, rows: readonly RichNode[]): Array<EntryStamp | null> {
  const now = appNow()
  const at = storedTime(item?.writtenAt)
  return entryStamps([{ at, ownClock: startsWithOwnClock(item?.caption ?? '', at) }, ...rows.map((node) => ({ at: writtenIn(node) }))], now, now)
}

/** The words that stand with the picture, each with its own time, as the note has them. `onWrite`: he clicked them, to write on in the note. */
function PictureWords({ rows, stamps, onWrite }: { rows: readonly RichNode[]; stamps: ReadonlyArray<EntryStamp | null>; onWrite: (() => void) | null }) {
  const onClick = (event: MouseEvent<HTMLDivElement>): void => {
    // A link opens, and words he marks are to be copied.
    if ((event.target as HTMLElement).closest('a, button') || !window.getSelection()?.isCollapsed) return
    onWrite?.()
  }
  return (
    <div className={`preview-words${onWrite ? ' is-his' : ''}`} data-testid="preview-words" onClick={onClick}>
      {rows.map((node, index) => {
        const when = stamps[index]
        return (
          <div className="preview-word" key={index}>
            <NoteContent doc={{ type: 'doc', content: [node] }} onOpenLink={(href) => void openLink(href)} onOpenImage={() => undefined} />
            {when ? <time className="preview-word-when" dateTime={when.iso} title={when.full}>{when.words}</time> : null}
          </div>
        )
      })}
    </div>
  )
}

interface PreviewList {
  items: ListItem[]
  index: number
  /** Where the keyboard was when the list opened; it goes back there when the preview closes. */
  returnTo: HTMLElement | null
  /** The pictures of a note: writes on under one of them, in the note. */
  write: ((index: number) => void) | null
}

const usePreviewList = create<{ list: PreviewList | null }>(() => ({ list: null }))

/** Open the preview on one picture of a list; ← and → then step through the others. */
export function openImageList(items: readonly ListItem[], index: number, write: ((index: number) => void) | null = null): void {
  const item = items[index]
  if (!item) return
  const returnTo = document.activeElement instanceof HTMLElement ? document.activeElement : null
  usePreviewList.setState({ list: { items: [...items], index, returnTo, write } })
  openImagePreview(item.attachmentId, item.caption)
}

/** The list the preview steps through, while the picture showing is one of it. */
function listOf(list: PreviewList | null, preview: ImagePreviewState | null): PreviewList | null {
  return list && preview && list.items[list.index]?.attachmentId === preview.attachmentId ? list : null
}

function stepList(delta: -1 | 1): void {
  const list = listOf(usePreviewList.getState().list, useStore.getState().preview)
  if (!list) return
  const index = list.index + delta
  const item = list.items[index]
  if (!item) return
  usePreviewList.setState({ list: { ...list, index } })
  openImagePreview(item.attachmentId, item.caption)
}

export function ImagePreview() {
  const preview = useStore((s) => s.preview)
  const list = listOf(usePreviewList((s) => s.list), preview)
  /** The picture's own size, read from the file once it has loaded. */
  const [sized, setSized] = useState<{ id: string; width: number; height: number } | null>(null)
  const panel = useRef<HTMLDivElement>(null)
  const stepping = list !== null && list.items.length > 1
  const rows = (list?.items[list.index]?.words ?? []).flatMap(rowsOf)
  const [when, ...stamps] = stampsOf(list?.items[list.index], rows)

  useEscape(preview !== null, closeImagePreview)
  useFocusTrap(panel, preview !== null)
  // The keyboard goes onto the picture: + − 0 zoom at once, and ← → step through a list.
  useEffect(() => {
    if (preview) panel.current?.querySelector<HTMLElement>('.viewer-frame')?.focus()
  }, [preview])
  // Closed: a list is done with, and the keyboard goes back to the picture it was opened from.
  useEffect(() => {
    if (preview) return
    const done = usePreviewList.getState().list
    if (!done) return
    usePreviewList.setState({ list: null })
    if (done.returnTo?.isConnected) done.returnTo.focus({ preventScroll: true })
  }, [preview])

  const picture = useRef<NotePicture | null>(null)
  picture.current = preview && ((list?.items[list.index] as NotePicture | undefined) ?? { ...preview })
  // Ctrl+C wherever the keyboard is in the viewer copies the picture; words of it he has marked copy as words.
  useEffect(() => {
    if (!preview) return
    const onKeyDown = (event: KeyboardEvent): void => {
      if (!(event.ctrlKey || event.metaKey) || event.shiftKey || event.altKey || event.key.toLowerCase() !== 'c' || !picture.current) return
      const marked = window.getSelection()
      if (marked && !marked.isCollapsed && panel.current?.contains(marked.anchorNode)) return
      event.preventDefault()
      void copyNotePicture(picture.current)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [preview])

  if (!preview) return null

  /** Out of here and into the note, under this picture: the keyboard goes with him. */
  const write = list?.write
    ? (): void => {
        const { index } = list
        usePreviewList.setState({ list: null })
        closeImagePreview()
        list.write!(index)
      }
    : null
  const size = sized && sized.id === preview.attachmentId ? { width: sized.width, height: sized.height } : null
  /** The same picture may stand in the note twice, each time with other words. */
  const pictureKey = `${list?.index ?? ''} ${preview.attachmentId}`

  return (
    <div
      className="preview-layer"
      ref={panel}
      role="dialog"
      aria-modal="true"
      aria-label="Image preview"
      data-overlay
      data-testid="image-preview"
      onKeyDown={
        stepping
          ? (event) => {
              if ((event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') || event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return
              event.preventDefault()
              stepList(event.key === 'ArrowLeft' ? -1 : 1)
            }
          : undefined
      }
    >
      <div className="preview-bar">
        {list && stepping ? (
          <span className="preview-step">
            <IconButton label="Previous picture" hint="←" disabled={list.index === 0} onClick={() => stepList(-1)}><ChevronLeft size={16} /></IconButton>
            <span className="preview-count" aria-live="polite" data-testid="preview-count">
              {list.index + 1} of {list.items.length}
            </span>
            <IconButton label="Next picture" hint="→" disabled={list.index === list.items.length - 1} onClick={() => stepList(1)}><ChevronRight size={16} /></IconButton>
          </span>
        ) : null}
        {when ? <time className="preview-when" dateTime={when.iso} title={when.full} data-testid="preview-when">{when.words}</time> : null}
        <span className="preview-caption" title={preview.caption || undefined} data-testid="preview-caption">
          {preview.caption}
        </span>
        {write ? <IconButton label="Write under it" onClick={write} data-testid="preview-write"><PencilLine size={15} /></IconButton> : null}
        <IconButton label="Copy picture" hint="Ctrl+C" onClick={() => picture.current && void copyNotePicture(picture.current)}><Copy size={15} /></IconButton>
        <IconButton label="Save picture as" onClick={() => picture.current && void savePictureAs(picture.current)}><ImageDown size={16} /></IconButton>
        <IconButton label="Close preview" hint="Esc" onClick={closeImagePreview}><X size={16} /></IconButton>
      </div>
      <Stage
        label={stepping ? `Picture ${list.index + 1} of ${list.items.length}${preview.caption ? `: ${preview.caption}` : ''}. Left and right arrows step through the pictures.` : preview.caption ? `Picture: ${preview.caption}` : 'Picture'}
        size={size}
        pictureKey={pictureKey}
        fullWindow={false}
        onEmptyClick={closeImagePreview}
        under={rows.length > 0 ? <PictureWords rows={rows} stamps={stamps} onWrite={write} /> : undefined}
      >
        <StagePicture key={preview.attachmentId} attachmentId={preview.attachmentId} alt={preview.caption} onSize={(next) => setSized({ id: preview.attachmentId, ...next })} />
      </Stage>
    </div>
  )
}
