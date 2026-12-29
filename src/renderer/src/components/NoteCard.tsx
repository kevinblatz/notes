/**
 * One note on the board. Controls appear only on hover or keyboard focus: a drag handle,
 * pin, and a small menu. Clicking the note opens it; links, checkboxes, images and text
 * selection keep their normal behaviour. Pinning gives a small "pressed in" pop. At its foot,
 * tiny: when it was written down and when its words last changed.
 *
 * With "Compact cards" on (the board's `is-compact`), a card shows the note without its empty
 * lines and cuts a long one short with a fade. That is all done in the style sheet, on what is
 * rendered here either way: nothing is measured and nothing is left out of the document.
 */
import { useDraggable } from '@dnd-kit/core'
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, ChartCandlestick, ChevronsDownUp, ChevronsUpDown, Ellipsis, GripVertical, History, Pencil, Pin, PinOff, Trash2 } from 'lucide-react'
import { memo, useCallback, useEffect, useMemo, useRef, useState, type AnimationEvent, type KeyboardEvent, type MouseEvent } from 'react'
import { createPortal } from 'react-dom'
import { hasPicture } from '@shared/compactCard'
import { noteLabel } from '@shared/content'
import type { MoveDirection } from '@shared/layout'
import { qReads } from '@shared/qSwitch'
import type { Note, RichDoc } from '@shared/types'
import { motionReduced } from '../lib/flip'
import { isNear, lastPress } from '../lib/hand'
import { moveNoteByKeyboard, openLink, openNote, setCollapsed, setNoteQ, togglePin, toggleTask, trashNote } from '../state/actions'
import { useStore, type CaretHint } from '../state/store'
import { fadeOf } from './cardFade'
import { NoteContent } from './NoteContent'
import { NoteStamps } from './NoteStamps'
import { openNotePictures, pictureEntries, picturesWithWords, under } from './pictureMenu'
import { IconButton, MenuList, Popover, type MenuEntry } from './ui'

interface Props {
  note: Note
  rowId: string
  slot: number
  paired: boolean
  pinned: boolean
  placeholder: boolean
  spotlit: boolean
}

/** Which block and character of the note's text sits under the pointer. */
function caretHintAt(card: HTMLElement, x: number, y: number): CaretHint | null {
  const prose = card.querySelector('.prose')
  if (!prose) return null
  const position = document.caretPositionFromPoint?.(x, y)
  const node = position?.offsetNode
  if (!position || !node || !prose.contains(node)) return null
  let block: Node = node
  while (block.parentNode && block.parentNode !== prose) block = block.parentNode
  const blockIndex = Array.prototype.indexOf.call(prose.childNodes, block)
  if (blockIndex < 0) return null
  try {
    const range = document.createRange()
    range.setStart(block, 0)
    range.setEnd(node, position.offset)
    return { blockIndex, textOffset: range.toString().length }
  } catch {
    return { blockIndex, textOffset: 0 }
  }
}

/** Where he writes on after a click on the card: under the picture he clicked or clicked beside, or in the words; beside them all, by the nearest of them. Null off the note's text. */
function placeOf(card: HTMLElement, content: RichDoc, target: HTMLElement, x: number, y: number): CaretHint | null {
  const prose = target.closest('.note-body') ? card.querySelector('.prose') : null
  const underIt = (picture: Element): CaretHint | null => under(content, [...card.querySelectorAll('.note-image')].indexOf(picture))
  const clicked = target.closest('.note-image')
  if (clicked) return underIt(clicked)
  let nearest: { block: Element; box: DOMRect; away: number } | null = null
  for (const block of prose?.children ?? []) {
    const box = block.getBoundingClientRect()
    if (box.height === 0) continue
    // By height alone: a small picture has room beside it, and a line above is as wide as the card. Above its top edge a picture is not meant while there is a line.
    const away: number = y < box.top && nearest && block.matches('.note-image') ? Infinity : Math.max(box.top - y, y - box.bottom, 0)
    if (!nearest || away < nearest.away) nearest = { block, box, away }
  }
  if (!nearest) return null
  const { block, box } = nearest
  if (block.matches('.note-image')) return underIt(block)
  const within = (value: number, from: number, to: number): number => Math.max(from + 1, Math.min(value, to - 1))
  const blockIndex = [...prose!.childNodes].indexOf(block as ChildNode)
  const hint = caretHintAt(card, within(x, box.left, box.right), within(y, box.top, box.bottom))
  return hint?.blockIndex === blockIndex ? hint : { blockIndex, textOffset: x < box.left ? 0 : Number.MAX_SAFE_INTEGER }
}

/** The note after this card, or before it when it is the last, has the keyboard: the next Delete is for that one. */
function focusNeighbour(card: HTMLElement | null): void {
  const next = [card?.nextElementSibling, card?.previousElementSibling].find((element) => element?.matches('[data-note-id]'))
  if (next instanceof HTMLElement) next.focus({ preventScroll: true })
}

const ARROWS: Record<string, MoveDirection> = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' }

export const NoteCard = memo(function NoteCard({ note, rowId, slot, paired, pinned, placeholder, spotlit }: Props) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef } = useDraggable({ id: note.id })
  /** The menu, at its button (`{}`) or where he right-clicked, on a picture maybe. */
  const [menu, setMenu] = useState<{ at?: { x: number; y: number }; picture?: number } | null>(null)
  const menuOpen = menu !== null
  const [point, setPoint] = useState<HTMLElement | null>(null)
  const [pinPop, setPinPop] = useState(false)
  const menuAnchor = useRef<HTMLButtonElement>(null)
  const card = useRef<HTMLElement | null>(null)
  const label = noteLabel(note)
  const qOn = qReads(note)

  const setRefs = useCallback(
    (element: HTMLElement | null) => {
      card.current = element
      setNodeRef(element)
    },
    [setNodeRef]
  )

  const refocus = (): void => {
    // From the menu the focus was in the menu; the note he moved has it, so the arrows go on from there.
    requestAnimationFrame(() => card.current?.focus({ preventScroll: true }))
  }

  const pin = (): void => {
    // Only pinning pops (not unpinning), and only when the user did it, so it never replays.
    setPinPop(!pinned && !motionReduced())
    togglePin(note.id)
  }

  const onPinAnimationEnd = (event: AnimationEvent<HTMLButtonElement>): void => {
    if (event.animationName === 'pin-pop') setPinPop(false)
  }

  // Opening a note hides the board, which cuts a pop short; it ends there too, so it does not
  // play again when the board comes back. (Subscribed only while the pop is running.)
  useEffect(() => {
    if (!pinPop) return
    return useStore.subscribe((state) => {
      if (state.view.mode !== 'board') setPinPop(false)
    })
  }, [pinPop])

  const trash = (): void => {
    // Only when this card has the keyboard, and only once the note is gone.
    const held = card.current?.contains(document.activeElement) || menuOpen
    const element = card.current
    if (held) focusNeighbour(element)
    void trashNote(note.id)
  }

  const move = (direction: MoveDirection): void => {
    moveNoteByKeyboard(note.id, direction)
    refocus()
  }

  const onClick = (event: MouseEvent<HTMLElement>): void => {
    if (placeholder || event.button !== 0) return
    const target = event.target as HTMLElement
    if (target.closest('[data-interactive], button, a, input, .note-tools')) return
    // Where he pressed is what counts: a hand slips a little before it lets go, over a letter too.
    const press = event.detail > 0 ? lastPress() : null
    const from = press && !event.shiftKey && isNear(event, press) ? press : null
    // Finishing a text selection inside the note is not a request to open it.
    const selection = window.getSelection()
    if (!from && selection && !selection.isCollapsed && selection.toString().trim().length > 0 && event.currentTarget.contains(selection.anchorNode)) return
    const { x, y, on } = from ? { x: from.x, y: from.y, on: from.target ?? target } : { x: event.clientX, y: event.clientY, on: target }
    // On the fade the note goes on, and he wants its end; on a picture he writes on under it.
    const place = placeOf(event.currentTarget, note.content, on as HTMLElement, x, y)
    openNote(note.id, note.collapsed || y >= fadeOf(event.currentTarget) ? null : place)
  }

  const onKeyDown = (event: KeyboardEvent<HTMLElement>): void => {
    if (event.target !== event.currentTarget) return
    const direction = ARROWS[event.key]
    if (event.altKey && direction) {
      event.preventDefault()
      move(direction)
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      openNote(note.id)
    } else if (event.key === 'Delete') {
      event.preventDefault()
      trash()
    } else if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
      event.preventDefault()
      setMenu({})
    }
  }

  const nth = menu?.picture ?? -1
  const clicked = useMemo(() => (nth < 0 ? undefined : picturesWithWords(note.content)[nth]), [nth, note.content])
  const entries: MenuEntry[] = !menuOpen ? [] : [
    ...(clicked ? [...pictureEntries(clicked, () => openNotePictures(note.content, nth, note.id)), { kind: 'separator' as const }] : []),
    { label: 'Open', icon: <Pencil size={15} />, hint: 'Enter', onSelect: () => openNote(note.id) },
    { label: pinned ? 'Unpin' : 'Pin', icon: pinned ? <PinOff size={15} /> : <Pin size={15} />, onSelect: pin },
    {
      label: note.collapsed ? 'Expand' : 'Collapse',
      icon: note.collapsed ? <ChevronsUpDown size={15} /> : <ChevronsDownUp size={15} />,
      onSelect: () => setCollapsed(note.id, !note.collapsed)
    },
    // The journal's code is fetched only when this is first used. On a picture: that one, with the words under it.
    { label: 'Log as a trade', icon: <ChartCandlestick size={15} />, onSelect: () => void import('../trades/links/noteToTrade').then((module) => module.logNoteAsTrade(note.id, clicked ? nth : undefined)) },
    // The q switch, as at the top of the open note (shared/qSwitch.ts): ticked while q keeps it.
    { label: 'Keep in q’s logs', checked: qOn, onSelect: () => setNoteQ(note.id, !qOn) },
    { label: 'Earlier versions', icon: <History size={15} />, onSelect: () => openNote(note.id, null, { versions: true }) },
    { kind: 'separator' },
    { label: 'Move up', icon: <ArrowUp size={15} />, hint: 'Alt+↑', onSelect: () => move('up') },
    { label: 'Move down', icon: <ArrowDown size={15} />, hint: 'Alt+↓', onSelect: () => move('down') },
    { label: 'Move left', icon: <ArrowLeft size={15} />, hint: 'Alt+←', onSelect: () => move('left') },
    { label: 'Move right', icon: <ArrowRight size={15} />, hint: 'Alt+→', onSelect: () => move('right') },
    { kind: 'separator' },
    { label: 'Move to Trash', icon: <Trash2 size={15} />, hint: 'Del', danger: true, onSelect: trash }
  ]

  const className = ['note', paired ? (slot === 0 ? 'is-left' : 'is-right') : 'is-full', placeholder ? 'is-placeholder' : '', spotlit ? 'is-spotlit' : '', pinned ? 'is-pinned' : '', menuOpen ? 'has-menu' : '']
    .filter(Boolean)
    .join(' ')

  return (
    <article
      ref={setRefs}
      className={className}
      data-note-id={note.id}
      data-row-id={rowId}
      data-slot={slot}
      tabIndex={0}
      aria-label={`Note: ${label}${pinned ? ', pinned' : ''}`}
      onClick={onClick}
      onKeyDown={onKeyDown}
      onContextMenu={(event) => {
        const target = event.target as HTMLElement
        if (target.closest('a, input')) return
        event.preventDefault()
        const picture = target.closest('.note-image')
        setMenu({ at: { x: event.clientX, y: event.clientY }, picture: picture ? [...event.currentTarget.querySelectorAll('.note-image')].indexOf(picture) : undefined })
      }}
    >
      <div className="note-tools">
        <button ref={setActivatorNodeRef} type="button" className="icon-button note-handle" {...listeners} {...attributes} tabIndex={-1} aria-label="Drag to move this note" title="Drag to move">
          <GripVertical size={15} />
        </button>
        <IconButton label={pinned ? 'Unpin' : 'Pin'} active={pinned} className={pinPop ? 'is-popping' : undefined} onClick={pin} onAnimationEnd={onPinAnimationEnd}>
          {pinned ? <PinOff size={15} /> : <Pin size={15} />}
        </IconButton>
        <IconButton ref={menuAnchor} label="Note actions" aria-haspopup="menu" aria-expanded={menuOpen} onClick={() => setMenu(menuOpen ? null : {})}>
          <Ellipsis size={16} />
        </IconButton>
      </div>
      {menuOpen ? (
        <>
          {menu.at ? createPortal(<span ref={setPoint} className="context-anchor" style={{ left: menu.at.x, top: menu.at.y }} />, document.body) : null}
          <Popover anchor={menu.at ? point : menuAnchor.current} open={!menu.at || point !== null} onClose={() => setMenu(null)} align={menu.at ? 'start' : 'end'} role="menu" label="Note actions" closeOnScroll={menu.at !== undefined}>
            <MenuList entries={entries} onDone={() => setMenu(null)} />
          </Popover>
        </>
      ) : null}

      {pinned ? <Pin className="note-pin-mark" size={13} aria-hidden /> : null}
      {note.title ? <h2 className="note-title">{note.title}</h2> : null}
      {note.collapsed ? (
        <p className="note-collapsed">
          {note.title ? noteLabel({ ...note, title: null }) : label}
          <button
            type="button"
            className="link-button"
            data-interactive
            onClick={(event) => {
              event.stopPropagation()
              setCollapsed(note.id, false)
            }}
          >
            Expand
          </button>
        </p>
      ) : (
        // The body is what a compact card cuts short (in the style sheet); a note with a picture
        // is given more room, so the picture and the words under it both show.
        <div className={hasPicture(note.content) ? 'note-body has-picture' : 'note-body'}>
          <NoteContent
            doc={note.content}
            onToggleTask={(index, checked) => toggleTask(note.id, index, checked)}
            onOpenLink={(href) => void openLink(href)}
            onOpenImage={(_id, _caption, nth) => openNotePictures(note.content, nth, note.id)}
          />
        </div>
      )}
      {note.tags.length > 0 ? (
        <div className="note-tags">
          {note.tags.map((tag) => (
            <span key={tag}>{tag}</span>
          ))}
        </div>
      ) : null}
      <NoteStamps createdAt={note.createdAt} updatedAt={note.updatedAt} />
    </article>
  )
})

/** A note whose card cannot be drawn: its words, and it opens. The others are as they always are. */
export function WordsCard({ note, rowId, slot, paired }: Pick<Props, 'note' | 'rowId' | 'slot' | 'paired'>) {
  return (
    <article
      className={`note ${paired ? (slot === 0 ? 'is-left' : 'is-right') : 'is-full'}`}
      data-note-id={note.id}
      data-row-id={rowId}
      data-slot={slot}
      tabIndex={0}
      aria-label="Note"
      onClick={() => openNote(note.id)}
      onKeyDown={(event) => event.key === 'Enter' && openNote(note.id)}
    >
      {note.title ? <h2 className="note-title">{note.title}</h2> : null}
      <div className="prose note-words">{note.plainText}</div>
    </article>
  )
}
