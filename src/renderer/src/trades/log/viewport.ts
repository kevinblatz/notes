/**
 * What the Log knows about the space it has: its width (which columns fit) and the stretch of
 * the list near the viewport (which rows are drawn).
 *
 * The Log scrolls with the whole view (the box scrolls away, the view bar stays), so the
 * scrolling element is an ancestor the shell owns. It is found once, watched by ONE
 * ResizeObserver and one passive scroll listener, and read at most once a frame. The stretch is
 * rounded to steps, so most scrolling changes no state and draws nothing new. At rest nothing runs.
 */
import { useCallback, useLayoutEffect, useRef, useState, type RefObject } from 'react'

export interface ListView {
  /** The Log's width in px; 0 before it has been measured. */
  width: number
  /** The stretch of the list to draw, in px from the top of the list. */
  from: number
  to: number
}

const STEP = 240
/** Drawn beyond the viewport on each side, so a fast scroll does not show a gap. */
const OVERSCAN_MIN = 600

/** The nearest ancestor that scrolls up and down. */
function scrollParent(element: HTMLElement): HTMLElement {
  for (let parent = element.parentElement; parent; parent = parent.parentElement) {
    const overflow = getComputedStyle(parent).overflowY
    if (overflow === 'auto' || overflow === 'scroll') return parent
  }
  return document.documentElement
}

export interface ListViewport {
  view: ListView
  /** Read the space again now (the list was just swapped for another). */
  measure: () => void
  /** Scroll, if needed, so that this stretch of the list is in view under the sticky headings. */
  reveal: (top: number, height: number) => void
  /** Rows that fit the viewport: what Page Up and Page Down move by. */
  pageRows: (rowHeight: number) => number
}

/**
 * `root` is the Log; `sticky` the part of it that stays at the top while the list scrolls;
 * `body` the element holding the rows (it may come and go).
 */
export function useListViewport(root: RefObject<HTMLElement | null>, sticky: RefObject<HTMLElement | null>, body: RefObject<HTMLElement | null>): ListViewport {
  const [view, setView] = useState<ListView>({ width: 0, from: 0, to: 4 * STEP })
  const host = useRef<HTMLElement | null>(null)
  const measureNow = useRef<() => void>(() => {})

  useLayoutEffect(() => {
    const element = root.current
    if (!element) return
    const scroller = scrollParent(element)
    host.current = scroller
    let frame = 0
    const measure = (): void => {
      frame = 0
      const height = scroller.clientHeight
      const list = body.current
      // How far the top of the list is above the top of the viewport.
      const above = list ? scroller.getBoundingClientRect().top - list.getBoundingClientRect().top : 0
      const over = Math.max(OVERSCAN_MIN, height)
      const from = Math.max(0, Math.floor((above - over) / STEP) * STEP)
      const to = Math.ceil((above + height + over) / STEP) * STEP
      const width = element.clientWidth
      // The column headings stick under the view bar, however many lines it wraps to.
      if (sticky.current) element.style.setProperty('--log-top', `${sticky.current.offsetHeight}px`)
      setView((now) => (now.width === width && now.from === from && now.to === to ? now : { width, from, to }))
    }
    measureNow.current = measure
    const onScroll = (): void => {
      if (frame === 0) frame = requestAnimationFrame(measure)
    }
    const observer = new ResizeObserver(measure)
    observer.observe(scroller)
    if (sticky.current) observer.observe(sticky.current)
    scroller.addEventListener('scroll', onScroll, { passive: true })
    measure()
    return () => {
      observer.disconnect()
      scroller.removeEventListener('scroll', onScroll)
      if (frame !== 0) cancelAnimationFrame(frame)
      measureNow.current = () => {}
    }
    // The three refs are stable objects.
  }, [root, sticky, body])

  const measure = useCallback(() => measureNow.current(), [])

  const reveal = useCallback(
    (top: number, height: number): void => {
      const scroller = host.current
      const list = body.current
      if (!scroller || !list) return
      const frame = scroller.getBoundingClientRect()
      const listTop = list.getBoundingClientRect().top
      // Whatever sticks to the top covers rows: they start showing under it.
      const from = stickyBottom(root.current, frame.top)
      const itemTop = listTop + top
      const itemBottom = itemTop + height
      if (itemTop < from) scroller.scrollTop -= from - itemTop
      else if (itemBottom > frame.bottom) scroller.scrollTop += itemBottom - frame.bottom
    },
    [root, body]
  )

  const pageRows = useCallback((rowHeight: number): number => Math.max(1, Math.floor(((host.current?.clientHeight ?? 600) * 0.8) / rowHeight)), [])

  return { view, measure, reveal, pageRows }
}

/** Where rows start showing once the sticky parts are stuck: the viewport's top plus their heights. */
function stickyBottom(root: HTMLElement | null, viewportTop: number): number {
  let height = 0
  for (const part of root?.querySelectorAll<HTMLElement>('[data-log-sticky]') ?? []) height += part.offsetHeight
  return viewportTop + height
}
