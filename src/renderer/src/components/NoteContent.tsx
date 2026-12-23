/**
 * Read-only rendering of a note's structured content for the board. This is plain React
 * output (no editor instance per note), which is what keeps a board of several hundred
 * notes light. Checklists stay tickable, links stay clickable. On a card a picture is part of the note,
 * as its words are: a click on it is the card's own, and the button in its corner opens it bigger.
 *
 * A note's air (empty lines, the extra line breaks of a run) is drawn like everything else and
 * marked `is-gap`: a compact card on the board hides what is marked, in the style sheet alone.
 * So the blocks here are always the note's own blocks, in the note's own order.
 */
import { Maximize2 } from 'lucide-react'
import { createContext, memo, useContext, type CSSProperties, type ReactNode } from 'react'
import { blockPlaces, gapInlines, isGapBlock } from '@shared/compactCard'
import { IMAGE_NODE } from '@shared/content'
import type { RichDoc, RichMark, RichNode } from '@shared/types'
import { whenPictureCame } from '../lib/latePictures'
import { pictureIn } from '../lib/smallPictures'
import { PictureMissing } from './PictureMissing'

/** The most height the cards around here give a picture (a compact board); as much as it needs elsewhere. */
export const PictureHeight = createContext(Infinity)

export interface NoteContentHandlers {
  /** Left out: the boxes show how they stand and cannot be ticked. */
  onToggleTask?: (taskIndex: number, checked: boolean) => void
  onOpenLink: (href: string) => void
  /** `nth`: which of the note's pictures it is, from 0; the same one may stand in it twice. */
  onOpenImage: (attachmentId: string, caption: string, nth: number) => void
}

interface Context extends NoteContentHandlers {
  taskCounter: { value: number }
  pictureCounter: { value: number }
}

const GAP = 'is-gap'

function applyMarks(text: ReactNode, marks: RichMark[] | undefined, key: number, context: Context, gap: boolean): ReactNode {
  let node = text
  const className = gap ? GAP : undefined
  if (!marks) return <span key={key} className={className}>{node}</span>
  for (const mark of marks) {
    switch (mark.type) {
      case 'bold':
        node = <strong>{node}</strong>
        break
      case 'italic':
        node = <em>{node}</em>
        break
      case 'underline':
        node = <u>{node}</u>
        break
      case 'strike':
        node = <s>{node}</s>
        break
      case 'code':
        node = <code>{node}</code>
        break
      case 'highlight':
        node = <mark style={{ backgroundColor: String(mark.attrs?.color ?? 'var(--hl-amber)') }}>{node}</mark>
        break
      case 'textStyle': {
        const style: CSSProperties = {}
        if (mark.attrs?.color) style.color = String(mark.attrs.color)
        if (mark.attrs?.fontFamily) style.fontFamily = String(mark.attrs.fontFamily)
        if (mark.attrs?.fontSize) style.fontSize = String(mark.attrs.fontSize)
        node = <span style={style}>{node}</span>
        break
      }
      case 'link': {
        const href = String(mark.attrs?.href ?? '')
        node = (
          <a
            href={href}
            data-interactive
            title={href}
            onClick={(event) => {
              event.preventDefault()
              event.stopPropagation()
              context.onOpenLink(href)
            }}
          >
            {node}
          </a>
        )
        break
      }
    }
  }
  return <span key={key} className={className}>{node}</span>
}

function renderInline(nodes: RichNode[] | undefined, context: Context): ReactNode {
  if (!nodes || nodes.length === 0) return <br />
  const gaps = gapInlines(nodes)
  return nodes.map((node, index) => {
    if (node.type === 'text') return applyMarks(node.text ?? '', node.marks, index, context, gaps[index]!)
    if (node.type === 'hardBreak') return <br key={index} className={gaps[index] ? GAP : undefined} />
    return null
  })
}

function renderBlocks(nodes: RichNode[] | undefined, context: Context): ReactNode {
  return nodes?.map((node, index) => renderBlock(node, index, context))
}

function renderBlock(node: RichNode, key: number, context: Context, place = ''): ReactNode {
  // Nothing to read in it: a compact card leaves it out (see the note at the top).
  const gap = [isGapBlock(node) ? GAP : '', place].filter(Boolean).join(' ') || undefined
  switch (node.type) {
    case 'paragraph':
      return <p key={key} className={gap}>{renderInline(node.content, context)}</p>
    case 'heading': {
      const level = Number(node.attrs?.level ?? 2)
      const Tag = level === 1 ? 'h1' : level === 2 ? 'h2' : 'h3'
      return <Tag key={key} className={gap}>{renderInline(node.content, context)}</Tag>
    }
    case 'bulletList':
      return <ul key={key} className={gap}>{renderBlocks(node.content, context)}</ul>
    case 'orderedList':
      return (
        <ol key={key} className={gap} start={Number(node.attrs?.start ?? 1)}>
          {renderBlocks(node.content, context)}
        </ol>
      )
    case 'listItem':
      return <li key={key} className={gap}>{renderBlocks(node.content, context)}</li>
    case 'taskList':
      return (
        <ul key={key} className={gap} data-type="taskList">
          {renderBlocks(node.content, context)}
        </ul>
      )
    case 'taskItem': {
      const taskIndex = context.taskCounter.value++
      const checked = node.attrs?.checked === true
      return (
        <li key={key} className={gap} data-type="taskItem" data-checked={checked}>
          <label data-interactive contentEditable={false}>
            <input type="checkbox" checked={checked} disabled={!context.onToggleTask} onChange={(event) => context.onToggleTask?.(taskIndex, event.target.checked)} aria-label="Done" />
          </label>
          <div>{renderBlocks(node.content, context)}</div>
        </li>
      )
    }
    case 'blockquote':
      return <blockquote key={key} className={gap}>{renderBlocks(node.content, context)}</blockquote>
    case 'codeBlock':
      return (
        <pre key={key} className={gap}>
          <code>{node.content?.map((child) => child.text ?? '').join('')}</code>
        </pre>
      )
    case 'horizontalRule':
      return <hr key={key} />
    case IMAGE_NODE: {
      const id = String(node.attrs?.attachmentId ?? '')
      const caption = typeof node.attrs?.caption === 'string' ? node.attrs.caption : ''
      const width = Number(node.attrs?.width ?? 100)
      const naturalWidth = Number(node.attrs?.naturalWidth) || undefined
      const naturalHeight = Number(node.attrs?.naturalHeight) || undefined
      const nth = context.pictureCounter.value++
      return (
        // The width is also given as a value of its own: a compact card sizes a picture by its
        // height and keeps the note's width only as the most it may take (style sheet).
        <figure key={key} className={`note-image ${place}`.trim()} data-picture={id} style={{ width: `${width}%`, '--picture-width': `${width}%` } as CSSProperties}>
          <div className="note-image-frame">
            <NotePicture id={id} caption={caption} width={naturalWidth} height={naturalHeight} />
            <span className="note-image-missing"><PictureMissing /></span>
            <button type="button" className="note-image-zoom" data-interactive title="Open bigger" aria-label={caption ? `Open bigger: ${caption}` : 'Open bigger'} onClick={() => context.onOpenImage(id, caption, nth)}>
              <Maximize2 size={14} />
            </button>
          </div>
          {caption ? <figcaption>{caption}</figcaption> : null}
        </figure>
      )
    }
    default:
      return null
  }
}

function NotePicture({ id, caption, width, height }: { id: string; caption: string; width?: number; height?: number }) {
  const down = useContext(PictureHeight)
  return (
    <img
      {...pictureIn({ across: Infinity, down }, id, { width, height })}
      alt={caption}
      width={width}
      height={height}
      loading="lazy"
      decoding="async"
      draggable={false}
      onError={({ currentTarget: picture }) => {
        picture.closest('figure')?.setAttribute('data-missing', 'true')
        // It may still be on its way from his other computer.
        whenPictureCame(() => {
          if (!picture.isConnected) return
          picture.closest('figure')?.removeAttribute('data-missing')
          picture.src = `${picture.src.replace(/&again=.*$/, '')}&again=${Date.now()}`
        })
      }}
    />
  )
}

interface Props extends NoteContentHandlers {
  doc: RichDoc
}

export const NoteContent = memo(
  function NoteContent({ doc, onToggleTask, onOpenLink, onOpenImage }: Props) {
    const context: Context = { onToggleTask, onOpenLink, onOpenImage, taskCounter: { value: 0 }, pictureCounter: { value: 0 } }
    // The editor keeps an empty paragraph at the end for the caret; the board does not show it.
    let blocks = doc.content ?? []
    while (blocks.length > 1 && blocks[blocks.length - 1]!.type === 'paragraph' && !blocks[blocks.length - 1]!.content?.length) blocks = blocks.slice(0, -1)
    const places = blockPlaces(blocks)
    return <div className="prose">{blocks.map((node, index) => renderBlock(node, index, context, places[index]))}</div>
  },
  // The handlers only close over the note's ID, so the content needs re-rendering only when
  // the document itself changes. This keeps typing in one note from re-rendering the rest.
  (previous, next) => previous.doc === next.doc
)
