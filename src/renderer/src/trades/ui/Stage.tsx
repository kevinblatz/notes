/**
 * The picture viewer (DAY.md 5.4): one picture with real zoom and pan. Wherever a picture is
 * looked at closely it is this: the trade page's stage, and the zoom the Notes tab opens.
 *
 *   wheel            zooms at the pointer (Ctrl+wheel and a pinch too); at fit, rolling away
 *                    scrolls the page as usual
 *   drag             moves the picture once it is larger than its frame
 *   double click     fit ↔ close (2.5 times fit) at the point
 *   + − 0 1 Home     closer, further, fit, real pixels, fit; the arrow keys move a zoomed picture
 *   the buttons      further, closer, Fit, 1:1, Full window (Esc leaves it)
 *
 * The picture is laid out at its own size in pixels and scaled by a CSS transform, so zooming
 * never resamples a small copy: `StagePicture` shows the preview first and loads the full file
 * once the zoom asks for more pixels than the preview has. Whatever is drawn as children sits in
 * the picture's own coordinates and moves and scales with it (the trade drawn on the chart).
 *
 * Nothing runs at rest: no timer, no loop. The buttons, the keys and the double click ease the
 * move with one short transition; the wheel and the drag follow the hand directly.
 * The arithmetic is entry/zoom.ts.
 */
import '../../styles/trades-trade.css'
import { Maximize2, Minimize2, Minus, Plus } from 'lucide-react'
import { createContext, useContext, useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import { attachmentUrl } from '@shared/types'
import { IconButton, useFocusTrap } from '../../components/ui'
import { useEscape } from '../../lib/escape'
import { boxOf, centre, clamp, fit, isFit, maxScale, pan, PAN_STEP, percent, toggleClose, wheelFactor, ZOOM_STEP, zoomAt, zoomTo, type Point, type Size, type View } from '../entry/zoom'

/** Screen pixels drawn for one pixel of the picture, as the stage shows it now (1: real size). */
const StageDensity = createContext(0)

export interface StageProps {
  /** What it shows, said to a screen reader: "Chart of this trade". */
  label: string
  /** The picture's own size in pixels. null: not known yet (nothing is drawn until it is), unless `aspect` is given. */
  size: Size | null
  /** For a drawing with no pixels of its own: its width over height. It fills the stage at fit. */
  aspect?: number
  /** Changes when another picture is shown: the view goes back to fit. */
  pictureKey?: string
  /** Offer "Full window" (default true; the Notes zoom already is one). */
  fullWindow?: boolean
  /** A click beside the picture while it fits (the Notes zoom closes on it). */
  onEmptyClick?: () => void
  /** Words that go with the picture: they stand right under it, and at the foot of the stage once it is zoomed in. Long ones scroll (↑ and ↓ too, while the picture fits). */
  under?: ReactNode
  /** Drawn in the picture's coordinates: it moves and scales with the picture. */
  children: ReactNode
  className?: string
  testId?: string
}

const HINT = 'Roll the wheel or press plus and minus to zoom. Drag or use the arrow keys to move. Double click zooms to a point. 0 fits.'

/** Words under a picture get at least this much room across, as far as there is any. */
const UNDER_AT_LEAST = 320

/** One pixel of the picture on one pixel of the screen. */
const realScale = (): number => 1 / (window.devicePixelRatio || 1)

export function Stage({ label, size, aspect, pictureKey, fullWindow = true, onEmptyClick, under, children, className, testId }: StageProps) {
  const root = useRef<HTMLDivElement>(null)
  const frame = useRef<HTMLDivElement>(null)
  const words = useRef<HTMLDivElement>(null)
  const fullButton = useRef<HTMLButtonElement>(null)
  const [viewport, setViewport] = useState<Size>({ width: 0, height: 0 })
  /** null: the picture fits, whatever the frame's size becomes. */
  const [view, setView] = useState<View | null>(null)
  const [easing, setEasing] = useState(false)
  const [full, setFull] = useState(false)
  const drag = useRef<{ x: number; y: number; view: View; moved: boolean } | null>(null)
  const hint = useId()

  const drawing = size === null && aspect !== undefined
  const content: Size | null = size ?? (drawing ? boxOf(aspect, viewport) : null)
  const ready = content !== null && content.width > 0 && viewport.width > 0 && viewport.height > 0
  const real = drawing ? 1 : realScale()
  const shown: View | null = ready ? (view ? clamp(view, content, viewport, real) : fit(content, viewport)) : null
  const fitted = shown === null || isFit(shown, content!, viewport)

  // The frame's size, kept as it changes (the window, the column, Full window).
  useLayoutEffect(() => {
    const element = frame.current
    if (!element) return
    const measure = (): void => {
      const next = { width: element.clientWidth, height: element.clientHeight }
      setViewport((was) => (was.width === next.width && was.height === next.height ? was : next))
    }
    measure()
    // The observer reports the exact size (a column's width is rarely a whole pixel), whatever is scaling the page around it.
    const observer = new ResizeObserver((entries) => {
      const box = entries[0]?.contentRect
      if (!box) return
      setViewport((was) => (was.width === box.width && was.height === box.height ? was : { width: box.width, height: box.height }))
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  // Another picture starts at fit.
  useEffect(() => {
    setView(null)
    setEasing(false)
  }, [pictureKey])

  const apply = (next: View, ease: boolean): void => {
    if (!content) return
    setEasing(ease)
    setView(isFit(next, content, viewport) ? null : next)
  }

  // The wheel, heard directly: React's own listener cannot stop the page from scrolling.
  const wheel = useRef<(event: WheelEvent) => void>(() => undefined)
  wheel.current = (event) => {
    const element = frame.current
    if (!element || !shown || !content) return
    const box = element.getBoundingClientRect()
    const at = { x: event.clientX - box.left, y: event.clientY - box.top }
    const next = zoomAt(shown, wheelFactor(event.deltaY, event.ctrlKey), at, content, viewport, real)
    // At the limit there is nothing to zoom: the page scrolls as usual (a pinch never zooms the window).
    if (next.scale === shown.scale && !event.ctrlKey) return
    event.preventDefault()
    apply(next, false)
  }
  useEffect(() => {
    const element = frame.current
    if (!element) return
    const onWheel = (event: WheelEvent): void => wheel.current(event)
    element.addEventListener('wheel', onWheel, { passive: false })
    return () => element.removeEventListener('wheel', onWheel)
  }, [])

  useEscape(full, () => setFull(false))
  useFocusTrap(root, full)
  // Into Full window the keyboard goes onto the picture; out of it, back to the button that opened it.
  const wasFull = useRef(false)
  useEffect(() => {
    if (full) frame.current?.focus({ preventScroll: true })
    else if (wasFull.current) fullButton.current?.focus({ preventScroll: true })
    wasFull.current = full
  }, [full])

  const pointIn = (clientX: number, clientY: number): Point => {
    const box = frame.current?.getBoundingClientRect()
    return { x: clientX - (box?.left ?? 0), y: clientY - (box?.top ?? 0) }
  }
  const step = (factor: number): void => {
    if (shown && content) apply(zoomAt(shown, factor, centre(viewport), content, viewport, real), true)
  }
  const toFit = (): void => {
    if (content) apply(fit(content, viewport), true)
  }
  const toReal = (): void => {
    if (shown && content) apply(zoomTo(shown, real, centre(viewport), content, viewport, real), true)
  }

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>): void => {
    if (event.button !== 0 || !shown || fitted) return
    event.currentTarget.setPointerCapture(event.pointerId)
    drag.current = { x: event.clientX, y: event.clientY, view: shown, moved: false }
  }
  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>): void => {
    const start = drag.current
    if (!start || !content) return
    const dx = event.clientX - start.x
    const dy = event.clientY - start.y
    if (!start.moved && Math.abs(dx) + Math.abs(dy) < 3) return
    start.moved = true
    apply(pan(start.view, dx, dy, content, viewport, real), false)
  }
  const endDrag = (): void => {
    drag.current = null
  }

  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>): void => {
    if (event.ctrlKey || event.altKey || event.metaKey || !shown || !content) return
    const arrows: Record<string, [number, number]> = { ArrowLeft: [PAN_STEP, 0], ArrowRight: [-PAN_STEP, 0], ArrowUp: [0, PAN_STEP], ArrowDown: [0, -PAN_STEP] }
    const move = arrows[event.key]
    if (move) {
      if (fitted && !event.shiftKey && move[1] !== 0 && words.current) {
        event.preventDefault()
        words.current.scrollBy({ top: -move[1] })
      }
      // A picture that fits has nowhere to go: the arrows stay the page's (the next picture, the next trade).
      if (fitted || event.shiftKey) return
      apply(pan(shown, move[0], move[1], content, viewport, real), true)
    } else if (event.key === '+' || event.key === '=') step(ZOOM_STEP)
    else if (event.key === '-' || event.key === '_') step(1 / ZOOM_STEP)
    else if (event.key === '0' || event.key === 'Home') toFit()
    else if (event.key === '1' && !drawing) toReal()
    else return
    event.preventDefault()
    event.stopPropagation()
  }

  const atMax = shown !== null && content !== null && shown.scale >= maxScale(content, viewport, real) * 0.9995
  const atReal = shown !== null && Math.abs(shown.scale - real) < real * 0.0005
  const density = shown ? shown.scale * (window.devicePixelRatio || 1) : 0

  /** The empty room between the picture's edges and the frame's: the words come up by the one below, and stand as wide as the picture. */
  const room = (from: number, picture: number, frame: number): number => Math.max(0, Math.floor(frame - (from + picture)))
  const lift = shown && content ? room(shown.y, content.height * shown.scale, viewport.height) : 0
  const atLeft = shown ? Math.max(0, Math.round(shown.x)) : 0
  // A narrow picture's words may be wider than it is.
  const atRight = shown && content ? Math.min(room(shown.x, content.width * shown.scale, viewport.width), Math.max(0, viewport.width - atLeft - UNDER_AT_LEAST)) : 0

  /** Beside the picture, not on it and not on a button; and not the end of marking some of its words. */
  const isBeside = (target: EventTarget): boolean => {
    if (target !== words.current) return target === root.current || target === frame.current
    const marked = window.getSelection()
    return !marked || marked.isCollapsed || !words.current.contains(marked.anchorNode)
  }

  return (
    <div ref={root} className={`viewer${under ? ' has-under' : ''}${full ? ' is-full' : ''}${className ? ` ${className}` : ''}`} data-testid={testId} data-full={full || undefined}
      // On the whole viewer: the keys work from its buttons too (after Full window the keyboard is on one).
      onKeyDown={onKeyDown}
      onClick={(event) => {
        if (onEmptyClick && fitted && isBeside(event.target)) onEmptyClick()
      }}
      {...(full ? { role: 'dialog', 'aria-modal': true, 'aria-label': label, 'data-overlay': true } : {})}>
      <div
        ref={frame}
        className={`viewer-frame${fitted ? '' : ' is-zoomed'}`}
        tabIndex={0}
        role="group"
        aria-roledescription="picture viewer"
        aria-label={label}
        aria-describedby={hint}
        data-testid="stage-frame"
        data-zoomed={!fitted || undefined}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onDoubleClick={(event) => {
          if (shown && content) apply(toggleClose(shown, pointIn(event.clientX, event.clientY), content, viewport, real), true)
        }}
      >
        <div
          className={`viewer-layer${easing ? ' is-easing' : ''}`}
          data-testid="stage-layer"
          data-scale={shown ? shown.scale : undefined}
          style={shown && content ? ({ width: content.width, height: content.height, transform: `translate(${shown.x}px, ${shown.y}px) scale(${shown.scale})`, '--stage-scale': shown.scale } as CSSProperties) : { visibility: 'hidden' }}
          onTransitionEnd={(event) => {
            if (event.target === event.currentTarget) setEasing(false)
          }}
        >
          <StageDensity.Provider value={density}>{children}</StageDensity.Provider>
        </div>
      </div>
      {under ? (
        // Another picture's words start at their top. Clicked, it keeps the keyboard in the viewer.
        <div key={pictureKey} ref={words} tabIndex={-1} className={`viewer-under${easing ? ' is-easing' : ''}`} style={{ transform: `translateY(${-lift}px)`, paddingLeft: atLeft, paddingRight: atRight }}>
          {under}
        </div>
      ) : null}
      <span id={hint} className="sr-only">
        {HINT}
      </span>
      {shown ? (
        <div className="viewer-tools" role="toolbar" aria-label="Zoom">
          <IconButton label="Zoom out" hint="−" disabled={fitted} onClick={() => step(1 / ZOOM_STEP)}>
            <Minus size={15} />
          </IconButton>
          <span className="viewer-zoom num" aria-live="polite" data-testid="stage-zoom">
            {drawing ? `${Math.round(shown.scale * 100)}%` : percent(shown, real)}
          </span>
          <IconButton label="Zoom in" hint="+" disabled={atMax} onClick={() => step(ZOOM_STEP)}>
            <Plus size={15} />
          </IconButton>
          <button type="button" className="viewer-tool" disabled={fitted} title="Fit (0)" data-testid="stage-fit" onClick={toFit}>
            Fit
          </button>
          {drawing ? null : (
            <button type="button" className="viewer-tool" disabled={atReal} aria-label="Real size, 1 to 1" title="Real size (1)" data-testid="stage-real" onClick={toReal}>
              1:1
            </button>
          )}
          {fullWindow ? (
            <IconButton ref={fullButton} label={full ? 'Leave full window' : 'Full window'} hint={full ? 'Esc' : undefined} data-testid="stage-full" onClick={() => setFull((on) => !on)}>
              {full ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
            </IconButton>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

export interface StagePictureProps {
  attachmentId: string
  /** At the end of the address when it is asked for again (lib/latePictures.ts). */
  again?: string
  alt: string
  /** The full file's size in pixels, when the journal knows it: the preview then shows first. */
  width?: number | null
  height?: number | null
  /** Told once the picture's size is known (a note's picture: read from the file itself). */
  onSize?: (size: Size) => void
  /** The file is not there (deleted outside the app, a backup without it). */
  onMissing?: () => void
}

/**
 * A stored picture inside a <Stage>, filling the picture's own box. With a known size the smaller
 * preview is drawn first and the full file takes its place once the zoom shows more pixels than
 * the preview has (it never goes back). Without one the full file is loaded and measured.
 */
export function StagePicture({ attachmentId, again = '', alt, width, height, onSize, onMissing }: StagePictureProps) {
  const density = useContext(StageDensity)
  const known = !!width && !!height
  const [full, setFull] = useState(!known)
  /** How many of the picture's pixels the preview holds across, once it has loaded. */
  const previewWidth = useRef<number | null>(null)

  useEffect(() => {
    if (full || !known || previewWidth.current === null) return
    if (density * width! > previewWidth.current * 1.02) setFull(true)
  }, [density, full, known, width])

  return (
    <img
      className="viewer-picture"
      src={attachmentUrl(attachmentId, full ? 'full' : 'preview') + again}
      alt={alt}
      draggable={false}
      decoding="async"
      data-variant={full ? 'full' : 'preview'}
      onLoad={(event) => {
        const image = event.currentTarget
        if (!full) {
          previewWidth.current = image.naturalWidth
          // Already asked for more than the preview holds (a small picture has no smaller copy: the two are the same).
          if (known && density * width! > image.naturalWidth * 1.02) setFull(true)
        } else if (!known && image.naturalWidth > 0) onSize?.({ width: image.naturalWidth, height: image.naturalHeight })
      }}
      onError={onMissing}
    />
  )
}
