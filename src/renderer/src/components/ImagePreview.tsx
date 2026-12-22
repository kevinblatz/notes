/**
 * Larger image view with real zoom and pan (the viewer of trades/ui/Stage.tsx: the wheel zooms
 * at the pointer, drag moves, double click goes close, + − 0 1 and the arrow keys). An overlay
 * inside the notes window, closed with Esc.
 *
 * One picture opens alone (`openImagePreview`). A trade's page opens a list of them
 * (`openImageList`): then ← and → step through the list while the picture fits (zoomed in, the
 * arrows move it), the bar says "2 of 5", and closing gives the keyboard back to where it was.
 * The list lives only while one of its pictures shows. A note with several pictures opens them
 * as such a list too (pictureMenu.tsx). Any picture can be copied (Ctrl+C) or saved from the bar.
 */
import { ChevronLeft, ChevronRight, Copy, ImageDown, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { create } from 'zustand'
import { useEscape } from '../lib/escape'
import { closeImagePreview, openImagePreview } from '../state/actions'
import { useStore, type ImagePreviewState } from '../state/store'
import { Stage, StagePicture } from '../trades/ui/Stage'
import { copyNotePicture, savePictureAs, type NotePicture } from './pictureMenu'
import { IconButton, useFocusTrap } from './ui'

interface PreviewList {
  items: ImagePreviewState[]
  index: number
  /** Where the keyboard was when the list opened; it goes back there when the preview closes. */
  returnTo: HTMLElement | null
}

const usePreviewList = create<{ list: PreviewList | null }>(() => ({ list: null }))

/** Open the preview on one picture of a list; ← and → then step through the others. */
export function openImageList(items: readonly ImagePreviewState[], index: number): void {
  const item = items[index]
  if (!item) return
  const returnTo = document.activeElement instanceof HTMLElement ? document.activeElement : null
  usePreviewList.setState({ list: { items: [...items], index, returnTo } })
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
  const stepping = list !== null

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
  // Ctrl+C wherever the keyboard is in the viewer: the picture is all there is to copy.
  useEffect(() => {
    if (!preview) return
    const onKeyDown = (event: KeyboardEvent): void => {
      if (!(event.ctrlKey || event.metaKey) || event.shiftKey || event.altKey || event.key.toLowerCase() !== 'c' || !picture.current) return
      event.preventDefault()
      void copyNotePicture(picture.current)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [preview])

  if (!preview) return null

  const size = sized && sized.id === preview.attachmentId ? { width: sized.width, height: sized.height } : null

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
        {list ? (
          <span className="preview-step">
            <IconButton label="Previous picture" hint="←" disabled={list.index === 0} onClick={() => stepList(-1)}><ChevronLeft size={16} /></IconButton>
            <span className="preview-count" aria-live="polite" data-testid="preview-count">
              {list.index + 1} of {list.items.length}
            </span>
            <IconButton label="Next picture" hint="→" disabled={list.index === list.items.length - 1} onClick={() => stepList(1)}><ChevronRight size={16} /></IconButton>
          </span>
        ) : null}
        <span className="preview-caption" title={preview.caption || undefined} data-testid="preview-caption">
          {preview.caption}
        </span>
        <IconButton label="Copy picture" hint="Ctrl+C" onClick={() => picture.current && void copyNotePicture(picture.current)}><Copy size={15} /></IconButton>
        <IconButton label="Save picture as" onClick={() => picture.current && void savePictureAs(picture.current)}><ImageDown size={16} /></IconButton>
        <IconButton label="Close preview" hint="Esc" onClick={closeImagePreview}><X size={16} /></IconButton>
      </div>
      <Stage
        label={stepping ? `Picture ${list.index + 1} of ${list.items.length}${preview.caption ? `: ${preview.caption}` : ''}. Left and right arrows step through the pictures.` : preview.caption ? `Picture: ${preview.caption}` : 'Picture'}
        size={size}
        pictureKey={preview.attachmentId}
        fullWindow={false}
        onEmptyClick={closeImagePreview}
      >
        <StagePicture key={preview.attachmentId} attachmentId={preview.attachmentId} alt={preview.caption} onSize={(next) => setSized({ id: preview.attachmentId, ...next })} />
      </Stage>
    </div>
  )
}
