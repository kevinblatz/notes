/**
 * Larger image view with zoom and pan. An overlay inside the notes window, closed with Esc.
 *
 * A note opens one picture (`openImagePreview`). A trade's page opens a list of them
 * (`openImageList`): then ← and → step through the list, the bar says "2 of 5", and closing
 * gives the keyboard back to where it was. The list lives only while one of its pictures shows.
 */
import { ChevronLeft, ChevronRight, Minus, Plus, RotateCcw, X } from 'lucide-react'
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type WheelEvent } from 'react'
import { create } from 'zustand'
import { attachmentUrl } from '@shared/types'
import { useEscape } from '../lib/escape'
import { closeImagePreview, openImagePreview } from '../state/actions'
import { useStore, type ImagePreviewState } from '../state/store'
import { IconButton, useFocusTrap } from './ui'

const MIN_ZOOM = 1
const MAX_ZOOM = 8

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
  const [zoom, setZoom] = useState(1)
  const [offset, setOffset] = useState({ x: 0, y: 0 })
  const panel = useRef<HTMLDivElement>(null)
  const stage = useRef<HTMLDivElement>(null)
  const dragging = useRef<{ x: number; y: number; ox: number; oy: number } | null>(null)
  const stepping = list !== null

  useEscape(preview !== null, closeImagePreview)
  useFocusTrap(panel, preview !== null)
  useEffect(() => {
    setZoom(1)
    setOffset({ x: 0, y: 0 })
    if (!preview) return
    // Stepping through a list keeps the keyboard on the picture, so ← → go on working.
    if (usePreviewList.getState().list && listOf(usePreviewList.getState().list, preview)) stage.current?.focus()
    else panel.current?.querySelector<HTMLElement>('button')?.focus()
  }, [preview])
  // Closed: a list is done with, and the keyboard goes back to the picture it was opened from.
  useEffect(() => {
    if (preview) return
    const done = usePreviewList.getState().list
    if (!done) return
    usePreviewList.setState({ list: null })
    if (done.returnTo?.isConnected) done.returnTo.focus({ preventScroll: true })
  }, [preview])

  if (!preview) return null

  const applyZoom = (next: number): void => {
    const clamped = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, next))
    setZoom(clamped)
    if (clamped === 1) setOffset({ x: 0, y: 0 })
  }
  const onWheel = (event: WheelEvent): void => applyZoom(zoom * (event.deltaY < 0 ? 1.15 : 1 / 1.15))
  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>): void => {
    if (zoom === 1 || event.button !== 0) return
    event.currentTarget.setPointerCapture(event.pointerId)
    dragging.current = { x: event.clientX, y: event.clientY, ox: offset.x, oy: offset.y }
  }
  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>): void => {
    const start = dragging.current
    if (start) setOffset({ x: start.ox + event.clientX - start.x, y: start.oy + event.clientY - start.y })
  }
  const endDrag = (): void => {
    dragging.current = null
  }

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
        <IconButton label="Zoom out" hint="-" disabled={zoom <= MIN_ZOOM} onClick={() => applyZoom(zoom / 1.4)}><Minus size={16} /></IconButton>
        <span className="preview-zoom" aria-live="polite">{Math.round(zoom * 100)}%</span>
        <IconButton label="Zoom in" hint="+" disabled={zoom >= MAX_ZOOM} onClick={() => applyZoom(zoom * 1.4)}><Plus size={16} /></IconButton>
        <IconButton label="Fit to window" disabled={zoom === 1} onClick={() => applyZoom(1)}><RotateCcw size={15} /></IconButton>
        <IconButton label="Close preview" hint="Esc" onClick={closeImagePreview}><X size={16} /></IconButton>
      </div>
      <div
        ref={stage}
        className={`preview-stage${zoom > 1 ? ' is-zoomed' : ''}`}
        role={stepping ? 'group' : undefined}
        aria-label={stepping ? 'Picture: ← and → step through the pictures' : undefined}
        onWheel={onWheel}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onClick={(event) => {
          if (event.target === event.currentTarget && zoom === 1) closeImagePreview()
        }}
        onKeyDown={(event) => {
          if (event.key === '+' || event.key === '=') applyZoom(zoom * 1.4)
          else if (event.key === '-') applyZoom(zoom / 1.4)
          else if (event.key === '0') applyZoom(1)
        }}
        tabIndex={0}
      >
        <img
          src={attachmentUrl(preview.attachmentId, 'full')}
          alt={preview.caption}
          draggable={false}
          style={{ transform: `translate(${offset.x}px, ${offset.y}px) scale(${zoom})` }}
          onDoubleClick={() => applyZoom(zoom === 1 ? 2.5 : 1)}
        />
      </div>
    </div>
  )
}
