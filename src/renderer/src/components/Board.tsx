/**
 * The board: one vertical scrolling surface of notes.
 *
 *  - Clicking genuinely empty space starts a draft at that logical position. The pen-nib
 *    cursor says so; the click leaves a drop of ink and the draft grows out of that point.
 *  - Notes are rearranged by dragging their handle; the board reflows live to show exactly
 *    where the note will land, and the other notes move aside to make room.
 *  - Image files dropped on the board start an image note at the drop position; dropped on a
 *    note, they go in at its end.
 *  - The app opens at the note he wrote in last.
 */
import { DndContext, DragOverlay, PointerSensor, useSensor, useSensors, type DragEndEvent, type DragStartEvent, type Modifier } from '@dnd-kit/core'
import { Component, startTransition, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type DragEvent, type MouseEvent, type PointerEvent as ReactPointerEvent } from 'react'
import { hitDrag, hitEmptySpace, placementsEqual, type BoardGeometry } from '@shared/boardGeometry'
import { noteLabel } from '@shared/content'
import { insertNote, liftNote, placementOf } from '@shared/layout'
import { placeOf } from '@shared/search'
import { CARD_PICTURE } from '@shared/smallPicture'
import type { BoardLayout, Placement } from '@shared/types'
import { overlayDepth, overlayWasOpenAtPointerDown } from '../lib/escape'
import { captureBoardPositions, motionReduced, playBoardAnimation, registerBoard } from '../lib/flip'
import { isNear, lastPress } from '../lib/hand'
import { hasFiles, imageFilesFrom } from '../lib/images'
import { glow } from '../lib/glow'
import { bloomFrom, endBloom, useInkDrops } from '../lib/ink'
import { hold, reveal } from '../lib/reveal'
import { dropNote, openNote, startDraft } from '../state/actions'
import { getState, setState, useStore, type AppState } from '../state/store'
import { openSyncPanel } from '../state/sync'
import { api } from '../lib/api'
import { placeOnCard } from './cardFade'
import { ErrorBoundary } from './ErrorBoundary'
import { NoteCard, WordsCard } from './NoteCard'
import { PictureHeight } from './NoteContent'

/** Content width from which a pair is shown side by side instead of stacked. */
const WIDE_FROM = 700
const CLICK_SLOP = 5
const POINTER_OPTIONS = { activationConstraint: { distance: 4 } }

interface DragState {
  id: string
  base: BoardLayout
  target: Placement
}

function readGeometry(board: HTMLElement, wide: boolean): BoardGeometry {
  const style = getComputedStyle(board)
  const boxes = Array.from(board.querySelectorAll<HTMLElement>(':scope > [data-note-id]'), (element) => ({
    id: element.dataset.noteId!,
    rowId: element.dataset.rowId!,
    left: element.offsetLeft,
    top: element.offsetTop,
    width: element.offsetWidth,
    height: element.offsetHeight
  }))
  return {
    contentLeft: parseFloat(style.paddingLeft) || 0,
    contentRight: board.clientWidth - (parseFloat(style.paddingRight) || 0),
    contentTop: parseFloat(style.paddingTop) || 0,
    wide,
    gap: parseFloat(style.rowGap) || 16,
    boxes
  }
}

/** Keep the small drag chip next to the pointer instead of where the note's corner was. */
const chipAtPointer: Modifier = ({ activatorEvent, draggingNodeRect, transform }) => {
  if (!draggingNodeRect || !activatorEvent || !('clientX' in activatorEvent)) return transform
  const event = activatorEvent as PointerEvent
  return { ...transform, x: transform.x + event.clientX - draggingNodeRect.left + 10, y: transform.y + event.clientY - draggingNodeRect.top + 10 }
}

/** Looks at the board just before it is drawn anew. React gives only a class that moment. */
class BeforeDrawing extends Component<{ look: () => void }> {
  override getSnapshotBeforeUpdate(): null {
    this.props.look()
    return null
  }
  override componentDidUpdate(): void {}
  override render(): null {
    return null
  }
}

export function Board({ hidden }: { hidden: boolean }) {
  // Behind the editor or another tab it stays as it was: no card is drawn again until it shows.
  const held = useRef<Pick<AppState, 'layout' | 'notes' | 'pins'> | null>(null)
  if (!hidden) held.current = null
  const still = (s: AppState): Pick<AppState, 'layout' | 'notes' | 'pins'> => (hidden ? (held.current ??= { layout: s.layout, notes: s.notes, pins: s.pins }) : s)
  const layout = useStore((s) => still(s).layout)
  const notes = useStore((s) => still(s).notes)
  const pins = useStore((s) => still(s).pins)
  const spotlight = useStore((s) => s.spotlight)
  const ready = useStore((s) => s.ready)
  const compact = useStore((s) => s.prefs.compactCards)
  const pictureHeight = useStore((s) => (s.prefs.compactCards ? s.prefs.fontSize * CARD_PICTURE : Infinity))

  const scroller = useRef<HTMLDivElement>(null)
  const board = useRef<HTMLDivElement>(null)
  const savedScroll = useRef(0)
  const pointer = useRef({ x: 0, y: 0 })
  const press = useRef<{ x: number; y: number; scrollTop: number } | null>(null)
  const frame = useRef(0)

  const [wide, setWide] = useState(true)
  const [drag, setDrag] = useState<DragState | null>(null)
  const [spotId, setSpotId] = useState<string | null>(null)
  const dragRef = useRef<DragState | null>(null)
  dragRef.current = drag
  const ink = useInkDrops()

  const pinSet = useMemo(() => new Set(pins), [pins])
  // The first screenfuls at once, the rest a moment later in slices, so a big board is there as fast as a small one.
  const [whole, setWhole] = useState(false)
  useEffect(() => {
    if (!ready || whole) return
    const id = requestAnimationFrame(() => window.setTimeout(() => startTransition(() => setWhole(true)), 0))
    return () => cancelAnimationFrame(id)
  }, [ready, whole])
  // The app opens at the note he wrote in last, so that is the part drawn first.
  const last = useMemo(() => {
    let latest: { id: string; row: number; at: number } | null = null
    if (ready && !whole) layout.rows.forEach((row, index) => row.notes.forEach((id) => {
      const at = notes[id]?.updatedAt ?? 0
      if (!latest || at >= latest.at) latest = { id, row: index, at }
    }))
    return latest as { id: string; row: number; at: number } | null
  }, [ready, whole, layout, notes])
  const sensors = useSensors(useSensor(PointerSensor, POINTER_OPTIONS))

  // While dragging, draw the board as it would be if the note were dropped right now.
  const shown = useMemo(() => {
    if (!drag) return layout
    let n = 0
    return insertNote(drag.base, drag.id, drag.target, () => `preview-row-${n++}`)
  }, [layout, drag])

  useEffect(() => {
    registerBoard(board.current)
    return () => registerBoard(null)
  }, [])

  useEffect(() => {
    const element = board.current
    if (!element) return
    const measure = (): void => {
      const style = getComputedStyle(element)
      const content = element.clientWidth - (parseFloat(style.paddingLeft) || 0) - (parseFloat(style.paddingRight) || 0)
      if (content > 0) setWide(content >= WIDE_FROM)
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  useLayoutEffect(() => {
    if (!last || hidden || spotlight) return
    const card = board.current?.querySelector<HTMLElement>(`[data-note-id="${CSS.escape(last.id)}"]`)
    if (card && scroller.current) reveal(scroller.current, card, false)
    // Once, when the notes are there.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready])
  /** While only a part is drawn: the first card he sees of it, and where. */
  const seen = useRef<{ card: HTMLElement; top: number } | null>(null)
  const drawn = useRef(false)
  const look = (): void => {
    const view = scroller.current
    if (drawn.current || !view || view.hidden) return
    const from = view.getBoundingClientRect().top
    const card = Array.from(view.querySelectorAll<HTMLElement>('.board > [data-note-id]')).find((element) => element.getBoundingClientRect().bottom > from)
    seen.current = card ? { card, top: card.getBoundingClientRect().top } : null
  }

  // Notes glide to their new places after every layout change that asked for it.
  useLayoutEffect(() => {
    playBoardAnimation()
  }, [shown, notes])

  // The closed hand everywhere while a note is carried: a mark on the page, not `:root:has(…)`,
  // which makes Chromium look through every card again whenever anything is added anywhere.
  useEffect(() => {
    if (!drag?.id) return
    document.documentElement.toggleAttribute('data-dragging-note', true)
    return () => void document.documentElement.toggleAttribute('data-dragging-note', false)
  }, [drag?.id])

  // Leaving for the editor and coming back must not lose the reader's place.
  useLayoutEffect(() => {
    const element = scroller.current
    if (!element) return
    if (hidden) return
    element.scrollTop = savedScroll.current
    // The note view that grew from a click is gone; whatever opens next opens normally.
    endBloom()
  }, [hidden])

  // The rest of the board comes around what he sees by then, which stays where it is.
  useLayoutEffect(() => {
    if (!whole || hidden) return
    drawn.current = true
    if (seen.current && scroller.current) hold(scroller.current, seen.current.card, seen.current.top)
    seen.current = null
  }, [whole, hidden])

  // What he looked for, on the card: it glows. Where the card does not show it (under the fade, or
  // folded), the note opens there instead, before the board is seen.
  useLayoutEffect(() => {
    const note = spotlight?.find && !hidden ? getState().notes[spotlight.noteId] : undefined
    const place = note && placeOf(note, spotlight!.find!)
    const card = place && board.current?.querySelector<HTMLElement>(`[data-note-id="${CSS.escape(note!.id)}"]`)
    if (!note || !place || !card) return
    const found = placeOnCard(card, place)
    if (found?.seen) glow(found.range)
    else openNote(note.id, place, { behind: spotlight!.behind })
    // Once for each time he looks.
    setState({ spotlight: { ...spotlight!, find: undefined } })
  }, [spotlight, hidden, whole])

  // Reveal and briefly outline a note (after editing it, or when picked from search or pins).
  useEffect(() => {
    if (!spotlight || hidden) return
    const element = board.current?.querySelector<HTMLElement>(`[data-note-id="${CSS.escape(spotlight.noteId)}"]`)
    if (!element) return
    if (scroller.current) reveal(scroller.current, element, !motionReduced())
    setSpotId(spotlight.noteId)
    const timer = window.setTimeout(() => setSpotId(null), 1700)
    return () => window.clearTimeout(timer)
  }, [spotlight, hidden, whole])

  const boardPoint = (clientX: number, clientY: number): { x: number; y: number } => {
    const rect = board.current!.getBoundingClientRect()
    return { x: clientX - rect.left, y: clientY - rect.top }
  }

  // ------------------------------------------------------------ empty-space click

  const emptyHit = (clientX: number, clientY: number) => {
    const element = board.current!
    const point = boardPoint(clientX, clientY)
    return hitEmptySpace(readGeometry(element, wide), layout, point.x, point.y)
  }

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>): void => {
    press.current = null
    // Only a plain primary-button press that starts on the bare board counts, and not one
    // that is closing a menu or clearing a text selection.
    if (event.target !== event.currentTarget || event.button !== 0 || event.ctrlKey || event.shiftKey || event.altKey || event.metaKey) return
    if (overlayDepth() > 0 || overlayWasOpenAtPointerDown()) return
    const selection = window.getSelection()
    if (selection && !selection.isCollapsed && selection.toString().length > 0) {
      // Clicking away from selected text deselects it, as anywhere else; it does not also
      // start a note. The next click on empty space will.
      selection.removeAllRanges()
      return
    }
    press.current = { x: event.clientX, y: event.clientY, scrollTop: scroller.current?.scrollTop ?? 0 }
  }

  const onClick = (event: MouseEvent<HTMLDivElement>): void => {
    const start = press.current
    press.current = null
    // Pressed on a card near its edge, and the hand slipped off it: the card was clicked.
    const from = start || event.detail === 0 || event.target !== event.currentTarget ? null : lastPress()
    const card = from && isNear(event, from) && !from.target?.closest('button, a, input, .note-tools') ? from.target?.closest('[data-note-id]') : null
    if (card) card.dispatchEvent(new window.MouseEvent('click', { bubbles: true, detail: 1, clientX: event.clientX, clientY: event.clientY, shiftKey: event.shiftKey }))
    if (!start || event.target !== event.currentTarget || dragRef.current) return
    // A drag, a scroll or a selection gesture is not a click on empty space.
    if (Math.hypot(event.clientX - start.x, event.clientY - start.y) > CLICK_SLOP) return
    if (Math.abs((scroller.current?.scrollTop ?? 0) - start.scrollTop) > 1) return
    const selection = window.getSelection()
    if (selection && !selection.isCollapsed && selection.toString().length > 0) return
    const { placement } = emptyHit(event.clientX, event.clientY)
    ink.splash(event.clientX, event.clientY)
    bloomFrom(event.clientX, event.clientY, scroller.current?.parentElement ?? null)
    startDraft(placement)
    if (getState().view.mode !== 'note') endBloom()
  }

  // ------------------------------------------------------------ dragging notes

  const updateDragTarget = useCallback(() => {
    const current = dragRef.current
    const element = board.current
    if (!current || !element) return
    const rect = element.getBoundingClientRect()
    const next = hitDrag(readGeometry(element, wide), current.base, pointer.current.x - rect.left, pointer.current.y - rect.top, current.id, current.target)
    if (placementsEqual(next, current.target)) return
    captureBoardPositions()
    const updated = { ...current, target: next }
    dragRef.current = updated
    setDrag(updated)
  }, [wide])

  useEffect(() => {
    if (!drag) return
    const onMove = (event: PointerEvent): void => {
      pointer.current = { x: event.clientX, y: event.clientY }
      cancelAnimationFrame(frame.current)
      frame.current = requestAnimationFrame(updateDragTarget)
    }
    const onScroll = (): void => {
      cancelAnimationFrame(frame.current)
      frame.current = requestAnimationFrame(updateDragTarget)
    }
    const element = scroller.current
    window.addEventListener('pointermove', onMove)
    element?.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      window.removeEventListener('pointermove', onMove)
      element?.removeEventListener('scroll', onScroll)
    }
    // Only (re)attach when a drag starts or ends, not on every target change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drag?.id, updateDragTarget])

  const onDragStart = (event: DragStartEvent): void => {
    const id = String(event.active.id)
    const target = placementOf(layout, id)
    if (!target) return
    const activator = event.activatorEvent as PointerEvent
    pointer.current = { x: activator.clientX, y: activator.clientY }
    captureBoardPositions()
    const state = { id, base: liftNote(layout, id), target }
    dragRef.current = state
    setDrag(state)
    setWhole(true)
  }

  const finishDrag = (commit: boolean): void => {
    const current = dragRef.current
    if (!current) return
    cancelAnimationFrame(frame.current)
    captureBoardPositions()
    dragRef.current = null
    setDrag(null)
    if (commit) dropNote(current.id, current.target)
  }

  const onDragEnd = (_event: DragEndEvent): void => finishDrag(true)
  const onDragCancel = (): void => finishDrag(false)

  // ------------------------------------------------------------ dropping image files

  const onFileDragOver = (event: DragEvent<HTMLDivElement>): void => {
    if (!hasFiles(event.dataTransfer)) return
    event.preventDefault()
    event.dataTransfer.dropEffect = 'copy'
  }

  const onFileDrop = (event: DragEvent<HTMLDivElement>): void => {
    const files = imageFilesFrom(event.dataTransfer)
    // Any other file is the window's (App.tsx).
    if (files.length === 0) return
    event.preventDefault()
    const card = (event.target as HTMLElement).closest<HTMLElement>('[data-note-id]')
    // Dropped onto a note: into it, at its end.
    if (card) openNote(card.dataset.noteId!, null, { initialFiles: files })
    else startDraft(emptyHit(event.clientX, event.clientY).placement, files)
  }

  const dragged = drag ? notes[drag.id] : null
  const empty = ready && layout.rows.length === 0

  return (
    <div
      ref={scroller}
      className="board-scroll"
      hidden={hidden}
      data-testid="board-scroll"
      onScroll={(event) => {
        // Remembered continuously, because a hidden element reports a scroll position of 0.
        if (!hidden) savedScroll.current = event.currentTarget.scrollTop
      }}
    >
      <DndContext
        sensors={sensors}
        onDragStart={onDragStart}
        onDragEnd={onDragEnd}
        onDragCancel={onDragCancel}
        autoScroll={{ threshold: { x: 0, y: 0.14 }, acceleration: 14 }}
        accessibility={{
          screenReaderInstructions: { draggable: 'Drag with the mouse to move this note. With the keyboard, focus the note and press Alt with an arrow key.' },
          announcements: { onDragStart: () => undefined, onDragOver: () => undefined, onDragEnd: () => undefined, onDragCancel: () => 'Move cancelled.' }
        }}
      >
        <div
          ref={board}
          className={`board${wide ? ' is-wide' : ' is-stacked'}${compact ? ' is-compact' : ''}${drag ? ' is-dragging' : ''}${empty ? ' is-empty' : ''}`}
          data-testid="board"
          onPointerDown={onPointerDown}
          onClick={onClick}
          onDragOver={onFileDragOver}
          onDrop={onFileDrop}
        >
          {empty ? <p className="board-hint">Click anywhere to write</p> : null}
          {empty && !hidden ? <BringHere /> : null}
          <PictureHeight value={pictureHeight}>
            {(whole ? shown.rows : shown.rows.slice(Math.max(0, (last?.row ?? 0) - 30), (last?.row ?? 0) + 40)).flatMap((row) =>
              row.notes.map((id, slot) => {
                const note = notes[id]
                if (!note) return null
                return (
                  <ErrorBoundary key={id} where="a note on the board" instead={<WordsCard note={note} rowId={row.id} slot={slot} paired={row.notes.length === 2} />}>
                    <NoteCard
                      note={note}
                      rowId={row.id}
                      slot={slot}
                      paired={row.notes.length === 2}
                      pinned={pinSet.has(id)}
                      placeholder={drag?.id === id}
                      spotlit={spotId === id}
                    />
                  </ErrorBoundary>
                )
              })
            )}
          </PictureHeight>
        </div>
        <DragOverlay dropAnimation={null} modifiers={[chipAtPointer]} zIndex={50}>
          {dragged ? <div className="drag-chip">{noteLabel(dragged, 44)}</div> : null}
        </DragOverlay>
      </DndContext>
      {ink.layer}
      <BeforeDrawing look={look} />
    </div>
  )
}

/** An app with nothing of his in it yet, and not linked to his other computer: where to get his notes. */
function BringHere() {
  const off = useStore((s) => s.sync !== null && !s.sync.on)
  const [bare, setBare] = useState(false)
  useEffect(() => {
    let here = true
    if (off) void api.syncBare().then((is) => here && setBare(is), () => undefined)
    return () => {
      here = false
    }
  }, [off])
  return off && bare ? (
    <p className="board-hint board-bring" data-testid="bring-here">
      Your notes are on another computer?{' '}
      <button type="button" className="link-button" onClick={openSyncPanel}>
        Bring them here
      </button>
    </p>
  ) : null
}
