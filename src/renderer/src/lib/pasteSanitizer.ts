/**
 * Cleans HTML pasted from websites and other apps before the editor parses it.
 * Structure that makes sense in a note is kept (paragraphs, headings, lists, bold, italic,
 * underline, strikethrough, links). A note has no tables, so each row of one becomes a line with
 * its cells side by side ("MES H7 · Long · 7402.25"). Scripts, event handlers, remote images, embedded
 * objects and foreign styling (site colours, fonts, sizes) are removed, so pasted text
 * takes on the note's own look and cannot run code or load anything from the network.
 */
import DOMPurify from 'dompurify'
import { FONT_KEYS, fontVar, HIGHLIGHT_COLORS, highlightVar, INK_COLORS, inkVar, isValidId, normalizeFontSize, safeLinkHref, writtenTime } from '@shared/content'

const ALLOWED_TAGS = [
  'p', 'br', 'div', 'span', 'strong', 'b', 'em', 'i', 'u', 's', 'strike', 'del', 'mark', 'code', 'pre',
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol', 'li', 'a', 'blockquote', 'hr', 'figure', 'label', 'input'
]
/** Read here and turned into lines (`rowsToLines`): none of them reaches the editor. */
const TABLE_TAGS = ['table', 'caption', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td', 'dl', 'dt', 'dd']
const ALLOWED_ATTR = [
  'href', 'style', 'start', 'type', 'checked', 'data-type', 'data-checked', 'data-color', 'data-pm-slice',
  'data-note-image', 'data-attachment-id', 'data-width', 'data-caption', 'data-natural-width', 'data-natural-height',
  // Marks a drawing so it can still be edited after a cut and paste; NoteImage.parseHTML validates it.
  'data-drawing',
  // When an entry was written, and when its words were changed, so a cut and paste inside the app keeps them (checked below).
  'data-written-at',
  'data-edited-at'
]

const INK = new Set<string>(INK_COLORS.map(inkVar))
const HIGHLIGHT = new Set<string>(HIGHLIGHT_COLORS.map(highlightVar))
const FONTS = new Set<string>(FONT_KEYS.map(fontVar))

function cleanStyle(element: HTMLElement, fromEditor: boolean): void {
  const kept: string[] = []
  const color = element.style.color.trim()
  const background = element.style.backgroundColor.trim()
  const family = element.style.fontFamily.trim()
  const size = normalizeFontSize(element.style.fontSize)
  if (INK.has(color)) kept.push(`color: ${color}`)
  if (HIGHLIGHT.has(background)) kept.push(`background-color: ${background}`)
  if (FONTS.has(family)) kept.push(`font-family: ${family}`)
  // Text sizes are kept only for content copied out of a note; a website's sizes are dropped.
  if (size && fromEditor) kept.push(`font-size: ${size}`)
  if (kept.length > 0) element.setAttribute('style', kept.join('; '))
  else element.removeAttribute('style')
}

/** Between the cells of a row. */
const CELL_GAP = ' · '
/** What makes a cell a part of a page's layout, which keeps its blocks, and no figure in a row. */
const LAYOUT = 'h1, h2, h3, h4, h5, h6, ul, ol, pre, blockquote, hr, figure, input'

const blocksIn = (cell: Element): number => Array.from(cell.querySelectorAll('p, div')).filter((block) => !block.querySelector('p, div') && block.textContent?.trim()).length

/** What a cell holds as words on one line: its blocks opened up, a line break as a space. */
function wordsOf(cell: Element): Node[] {
  return Array.from(cell.childNodes).flatMap((child): Node[] => {
    if (!(child instanceof HTMLElement)) return [child]
    if (child.tagName === 'BR') return [document.createTextNode(' ')]
    return child.tagName === 'P' || child.tagName === 'DIV' ? wordsOf(child) : [child]
  })
}

/** Cells side by side on one line, an empty one in the middle still in its place; a page's layout as the blocks it holds. */
function lineOf(cells: readonly Element[]): Node[] {
  let last = cells.length
  while (last > 0 && !cells[last - 1]!.textContent?.trim() && !cells[last - 1]!.querySelector(LAYOUT)) last--
  const held = cells.slice(0, last)
  if (held.length === 0) return []
  if (held.length === 1 || held.some((cell) => cell.querySelector(LAYOUT) || blocksIn(cell) > 1)) {
    return held.map((cell) => {
      const block = document.createElement('div')
      block.append(...Array.from(cell.childNodes))
      return block
    })
  }
  const line = document.createElement('p')
  held.forEach((cell, index) => line.append(...(index > 0 ? [CELL_GAP] : []), ...wordsOf(cell)))
  return [line]
}

/** Every table and definition list as lines, the inner ones first. */
function rowsToLines(fragment: DocumentFragment): void {
  for (const element of Array.from(fragment.querySelectorAll('table, dl')).reverse()) {
    const lines: Node[] = []
    if (element instanceof HTMLTableElement) {
      if (element.caption?.textContent?.trim()) lines.push(...lineOf([element.caption]))
      for (const row of Array.from(element.rows)) lines.push(...lineOf(Array.from(row.cells)))
    } else {
      // A name and what follows it, up to the next name.
      let cells: Element[] = []
      for (const part of Array.from(element.querySelectorAll('dt, dd'))) {
        if (part.tagName === 'DT' && cells.some((cell) => cell.tagName === 'DD')) {
          lines.push(...lineOf(cells))
          cells = []
        }
        cells.push(part)
      }
      lines.push(...lineOf(cells))
    }
    element.replaceWith(...lines)
  }
}

export function sanitizePastedHtml(html: string): string {
  // The editor marks what it copies; anything else is treated as foreign.
  const fromEditor = html.includes('data-pm-slice')
  const fragment = DOMPurify.sanitize(html, {
    ALLOWED_TAGS: [...ALLOWED_TAGS, ...TABLE_TAGS],
    ALLOWED_ATTR,
    ALLOW_DATA_ATTR: false,
    ALLOW_UNKNOWN_PROTOCOLS: false,
    RETURN_DOM_FRAGMENT: true
  })
  // The library's types allow for no answer at all: then nothing is pasted, never the raw text.
  if (!fragment) return ''
  rowsToLines(fragment)
  const walker = document.createTreeWalker(fragment, NodeFilter.SHOW_ELEMENT)
  const remove: Element[] = []
  const unwrap: Element[] = []
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const element = node as HTMLElement
    const tag = element.tagName
    if (element.hasAttribute('style')) cleanStyle(element, fromEditor)
    // Only text copied out of a note keeps its times; text from anywhere else is written now.
    for (const name of ['data-written-at', 'data-edited-at']) {
      const time = element.getAttribute(name)
      if (time !== null && !(fromEditor && /^\d{1,15}$/.test(time) && writtenTime(Number(time)) !== null)) element.removeAttribute(name)
    }
    if (tag === 'A') {
      const href = safeLinkHref(element.getAttribute('href'))
      if (href) element.setAttribute('href', href)
      else unwrap.push(element)
    } else if (tag === 'FIGURE') {
      if (!element.hasAttribute('data-note-image') || !isValidId(element.getAttribute('data-attachment-id'))) remove.push(element)
    } else if (tag === 'INPUT') {
      if (element.getAttribute('type') !== 'checkbox') remove.push(element)
    } else if (tag === 'MARK') {
      const color = element.getAttribute('data-color')
      if (color && !HIGHLIGHT.has(color)) element.removeAttribute('data-color')
    }
  }
  for (const element of remove) element.remove()
  for (const element of unwrap) element.replaceWith(...Array.from(element.childNodes))
  const container = document.createElement('div')
  container.append(fragment)
  return container.innerHTML
}
