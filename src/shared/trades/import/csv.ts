/**
 * Reading a CSV file as a platform writes it (RFC 4180, taken kindly): rows of cells, and nothing
 * more. No cell is trimmed, typed or interpreted here; that is the report parser's work.
 *
 *   A cell in double quotes may hold commas, line breaks and doubled quotes ("" is one ").
 *   Lines end with CR LF, LF or a lone CR. A last line needs no line break.
 *   A byte-order mark at the start is dropped.
 *   A line with nothing on it at all is not a row (a trailing blank line, a gap between blocks).
 *   A quote inside a cell that did not start with one is an ordinary character (5" stays 5").
 */

export interface CsvRead {
  rows: string[][]
  /**
   * The text ended inside a quoted cell: the file was cut short, or is not CSV at all. The last
   * row then holds everything from that quote on and should not be trusted.
   */
  unclosedQuote: boolean
}

const QUOTE = 34
const CR = 13
const LF = 10
const BOM = 0xfeff

export function readCsv(text: string, delimiter = ','): CsvRead {
  const rows: string[][] = []
  const separator = delimiter.charCodeAt(0)
  const length = text.length
  let row: string[] = []
  let at = length > 0 && text.charCodeAt(0) === BOM ? 1 : 0
  let unclosedQuote = false

  /** A row ends. A line with nothing on it at all (not even a comma or a pair of quotes) is not one. */
  const endRow = (sawCell: boolean): void => {
    if (sawCell || row.length > 0) rows.push(row)
    row = []
  }

  while (at < length) {
    // One cell starts here.
    let cell: string
    let quoted = false
    if (text.charCodeAt(at) === QUOTE) {
      quoted = true
      cell = ''
      at++
      for (;;) {
        const close = text.indexOf('"', at)
        if (close === -1) {
          cell += text.slice(at)
          at = length
          unclosedQuote = true
          break
        }
        cell += text.slice(at, close)
        if (text.charCodeAt(close + 1) === QUOTE) {
          cell += '"'
          at = close + 2
          continue
        }
        at = close + 1
        break
      }
    } else cell = ''
    // The rest of the cell, up to the separator or the end of the line. After a closing quote
    // there is normally nothing; anything there is kept rather than lost.
    const from = at
    while (at < length) {
      const code = text.charCodeAt(at)
      if (code === separator || code === LF || code === CR) break
      at++
    }
    if (at > from) cell += text.slice(from, at)

    if (at >= length) {
      // The last line had no line break.
      if (quoted || cell !== '' || row.length > 0) row.push(cell)
      endRow(false)
      break
    }
    const code = text.charCodeAt(at)
    if (code === separator) {
      row.push(cell)
      at++
      // A separator right at the end of the text still closes a cell and opens an empty one.
      if (at >= length) {
        row.push('')
        endRow(false)
      }
      continue
    }
    // A line break: CR LF counts once.
    at += code === CR && text.charCodeAt(at + 1) === LF ? 2 : 1
    if (quoted || cell !== '' || row.length > 0) row.push(cell)
    endRow(false)
  }
  return { rows, unclosedQuote }
}

/** The rows of a CSV text, each a list of cells exactly as written. */
export function parseCsv(text: string, delimiter = ','): string[][] {
  return readCsv(text, delimiter).rows
}
