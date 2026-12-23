/** An image inside the editor: resizable from its corner (aspect ratio kept), with an optional caption. Any of them opens bigger or on the drawing sheet. */
import { NodeViewWrapper, type NodeViewProps } from '@tiptap/react'
import { Maximize2, Pencil } from 'lucide-react'
import { useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { drawingScaleAttr } from '@shared/drawing'
import { attachmentUrl } from '@shared/types'
import type { RichDoc } from '@shared/types'
import { picturesToPaste } from '../../lib/images'
import { useLatePicture } from '../../lib/latePictures'
import { PictureMissing } from '../PictureMissing'
import { openNotePictures } from '../pictureMenu'
import { getState } from '../../state/store'
import { SpellTextArea } from '../SpellInput'
import { openDrawing } from './drawingSession'
import { labelData, pictureLabel } from './entryTimes'
import { pasteImageFiles } from './pasteImages'
import { afterItsWords, picturesBefore } from './pictureWords'

const MIN_WIDTH = 10

export function ImageNodeView({ node, updateAttributes, selected, editor, getPos, decorations }: NodeViewProps) {
  const attachmentId = String(node.attrs.attachmentId ?? '')
  const caption = String(node.attrs.caption ?? '')
  const drawing = drawingScaleAttr(node.attrs.drawing)
  const storedWidth = Number(node.attrs.width ?? 100)
  const [dragWidth, setDragWidth] = useState<number | null>(null)
  const { missing, again, onError } = useLatePicture(attachmentId)
  const wrapper = useRef<HTMLDivElement>(null)
  const width = dragWidth ?? storedWidth
  // When it was put in the note, faint beside it, as each line of the note shows (entryTimes.ts).
  const written = pictureLabel(decorations)

  const at = (): number | undefined => (typeof getPos === 'function' ? getPos() : undefined)
  const openBigger = (): void => {
    const { view } = getState()
    if (view.mode === 'note') openNotePictures(editor.getJSON() as RichDoc, picturesBefore(editor.state.doc, at() ?? 0), view.noteId)
  }

  const startResize = (event: ReactPointerEvent<HTMLSpanElement>): void => {
    event.preventDefault()
    event.stopPropagation()
    const frame = wrapper.current
    const container = frame?.parentElement
    if (!frame || !container) return
    const handle = event.currentTarget
    handle.setPointerCapture(event.pointerId)
    const startX = event.clientX
    const startPx = frame.getBoundingClientRect().width
    const containerPx = container.getBoundingClientRect().width || 1
    let latest = storedWidth
    const onMove = (move: PointerEvent): void => {
      latest = Math.round(Math.min(100, Math.max(MIN_WIDTH, ((startPx + move.clientX - startX) / containerPx) * 100)))
      setDragWidth(latest)
    }
    const onUp = (): void => {
      handle.removeEventListener('pointermove', onMove)
      handle.removeEventListener('pointerup', onUp)
      handle.removeEventListener('pointercancel', onUp)
      setDragWidth(null)
      if (latest !== storedWidth) updateAttributes({ width: latest })
    }
    handle.addEventListener('pointermove', onMove)
    handle.addEventListener('pointerup', onUp)
    handle.addEventListener('pointercancel', onUp)
  }

  const resizeByKey = (delta: number): void => updateAttributes({ width: Math.min(100, Math.max(MIN_WIDTH, storedWidth + delta)) })

  return (
    <NodeViewWrapper
      className={`image-node${selected ? ' is-selected' : ''}${missing ? ' is-missing' : ''}`}
      style={{ width: `${width}%` }}
      ref={wrapper}
      data-drag-handle
      data-drawing={drawing === null ? undefined : ''}
      data-picture={attachmentId}
    >
      <div className="image-frame">
        {written && !missing ? <span className="entry-written" contentEditable={false} aria-hidden="true" title={written.full} {...labelData(written)} /> : null}
        {missing ? (
          <div className="image-missing"><PictureMissing /></div>
        ) : (
          <img
            src={attachmentUrl(attachmentId, 'preview') + again}
            alt={caption}
            width={Number(node.attrs.naturalWidth) || undefined}
            height={Number(node.attrs.naturalHeight) || undefined}
            draggable={false}
            onError={onError}
            onDoubleClick={openBigger}
          />
        )}
        <button type="button" className="image-zoom" aria-label="Open larger preview" title="Open larger preview" onClick={openBigger} contentEditable={false}>
          <Maximize2 size={15} />
        </button>
        {editor.isEditable && !missing ? (
          // A drawing goes back into the drawing space, and Done replaces it here. Any other picture lies
          // under the sheet and stays as it is: a copy with the ink on it goes in under it.
          <button
            type="button"
            className="image-edit"
            aria-label={drawing === null ? 'Draw on this' : 'Edit drawing'}
            title={drawing === null ? 'Draw on this' : 'Edit drawing'}
            onClick={() => openDrawing(drawing === null ? { kind: 'mark', attachmentId, getPos: at } : { kind: 'edit', attachmentId, scale: drawing === true ? null : drawing, getPos: at })}
            contentEditable={false}
          >
            <Pencil size={15} />
          </button>
        ) : null}
        {editor.isEditable ? (
          <span
            className="image-resize"
            role="slider"
            tabIndex={0}
            aria-label="Image width"
            aria-valuemin={MIN_WIDTH}
            aria-valuemax={100}
            aria-valuenow={width}
            aria-valuetext={`${width}% of the note width`}
            title="Drag to resize. Arrow keys also work."
            onPointerDown={startResize}
            onKeyDown={(event) => {
              if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') {
                event.preventDefault()
                event.stopPropagation()
                resizeByKey(-5)
              } else if (event.key === 'ArrowRight' || event.key === 'ArrowUp') {
                event.preventDefault()
                event.stopPropagation()
                resizeByKey(5)
              }
            }}
          />
        ) : null}
        {dragWidth !== null ? <span className="image-size-badge">{dragWidth}%</span> : null}
      </div>
      {/* One line of text that wraps onto as many lines as it needs. */}
      <SpellTextArea
        fieldClassName="image-caption-field"
        className="image-caption"
        value={caption}
        placeholder="Add a caption"
        aria-label="Image caption"
        maxLength={2000}
        onChange={(event) => updateAttributes({ caption: event.target.value })}
        onPaste={(event) => {
          // A picture goes in the note under this one; words go in the caption.
          const files = picturesToPaste(event.clipboardData)
          const pos = at()
          if (files.length === 0 || pos === undefined) return
          event.preventDefault()
          pasteImageFiles(editor, files, afterItsWords(editor.state.doc, pos))
        }}
        onKeyDown={(event) => {
          // Ctrl+Enter logs the note from here too: let it through to the note view.
          if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) return
          // Keep typing keys in the caption field instead of handing them to the editor.
          event.stopPropagation()
          // Enter that picks a word in an input method (Japanese, Chinese ...) stays in the caption.
          if (event.nativeEvent.isComposing) return
          if (event.key === 'Enter') {
            event.preventDefault()
            // On with the note, under this picture (extensions.ts KeepPictures). The keyboard goes there
            // now: `commands.focus` gives it a frame later, and a quick first letter would be lost.
            const at = getPos()
            if (at !== undefined) editor.commands.setNodeSelection(at)
            editor.view.focus()
          }
        }}
      />
    </NodeViewWrapper>
  )
}
