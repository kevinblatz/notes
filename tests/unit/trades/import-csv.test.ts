import { describe, expect, it } from 'vitest'
import { parseCsv, readCsv } from '@shared/trades/import/csv'
import { within } from '../pace'

describe('reading a CSV file', () => {
  it('gives rows of cells exactly as written', () => {
    expect(parseCsv('a,b,c\n1,2,3\n')).toEqual([['a', 'b', 'c'], ['1', '2', '3']])
    // Nothing is trimmed here.
    expect(parseCsv(' a , b\n')).toEqual([[' a ', ' b']])
  })

  it('reads CR LF, LF and a lone CR as line ends', () => {
    expect(parseCsv('a,b\r\n1,2\r\n')).toEqual([['a', 'b'], ['1', '2']])
    expect(parseCsv('a,b\n1,2\n')).toEqual([['a', 'b'], ['1', '2']])
    expect(parseCsv('a,b\r1,2\r')).toEqual([['a', 'b'], ['1', '2']])
    expect(parseCsv('a,b\r\n1,2\n3,4\r5,6')).toEqual([['a', 'b'], ['1', '2'], ['3', '4'], ['5', '6']])
  })

  it('reads a last line with no line break', () => {
    expect(parseCsv('a,b\n1,2')).toEqual([['a', 'b'], ['1', '2']])
    expect(parseCsv('a')).toEqual([['a']])
    expect(parseCsv('a,b\n1,')).toEqual([['a', 'b'], ['1', '']])
    expect(parseCsv('a,b\n"1","2"')).toEqual([['a', 'b'], ['1', '2']])
  })

  it('drops a byte-order mark', () => {
    expect(parseCsv('﻿orderId,Account\r\n1,X\r\n')).toEqual([['orderId', 'Account'], ['1', 'X']])
    // Only at the very start.
    expect(parseCsv('a\n﻿b\n')).toEqual([['a'], ['﻿b']])
  })

  it('reads quoted cells: commas, line breaks and doubled quotes inside', () => {
    expect(parseCsv('"a","b"\n')).toEqual([['a', 'b']])
    expect(parseCsv('"1,234.50",x\n')).toEqual([['1,234.50', 'x']])
    expect(parseCsv('"line one\nline two",x\r\n')).toEqual([['line one\nline two', 'x']])
    expect(parseCsv('"line one\r\nline two",x\r\n')).toEqual([['line one\r\nline two', 'x']])
    expect(parseCsv('"he said ""go""",x\n')).toEqual([['he said "go"', 'x']])
    expect(parseCsv('"""",""""""\n')).toEqual([['"', '""']])
    expect(parseCsv('"$(1,050.00)","11/25/2026 09:38:07"\n')).toEqual([['$(1,050.00)', '11/25/2026 09:38:07']])
  })

  it('keeps empty cells, quoted or not', () => {
    expect(parseCsv('a,,c\n')).toEqual([['a', '', 'c']])
    expect(parseCsv(',\n')).toEqual([['', '']])
    expect(parseCsv('a,"",c\n')).toEqual([['a', '', 'c']])
    expect(parseCsv('""\n')).toEqual([['']])
    expect(parseCsv('a,b,\n')).toEqual([['a', 'b', '']])
  })

  it('leaves out lines with nothing on them', () => {
    expect(parseCsv('a,b\n\n1,2\n\n\n')).toEqual([['a', 'b'], ['1', '2']])
    expect(parseCsv('a,b\r\n\r\n1,2\r\n\r\n')).toEqual([['a', 'b'], ['1', '2']])
    expect(parseCsv('\n\na\n')).toEqual([['a']])
    expect(parseCsv('')).toEqual([])
    expect(parseCsv('﻿')).toEqual([])
    expect(parseCsv('\r\n\r\n')).toEqual([])
    // A line of spaces is a row: nothing is trimmed here.
    expect(parseCsv('a\n  \n')).toEqual([['a'], ['  ']])
  })

  it('takes a quote inside an unquoted cell as an ordinary character', () => {
    expect(parseCsv('5" stop,b\n')).toEqual([['5" stop', 'b']])
    // Anything after a closing quote is kept rather than lost.
    expect(parseCsv('"a"b,c\n')).toEqual([['ab', 'c']])
  })

  it('says when the text ends inside a quoted cell', () => {
    expect(readCsv('a,b\n1,"2\n3,4\n')).toEqual({ rows: [['a', 'b'], ['1', '2\n3,4\n']], unclosedQuote: true })
    expect(readCsv('a,b\n1,"2"\n').unclosedQuote).toBe(false)
    expect(readCsv('"').unclosedQuote).toBe(true)
  })

  it('reads another separator when told to', () => {
    expect(parseCsv('a;b\n"1;2";3\n', ';')).toEqual([['a', 'b'], ['1;2', '3']])
    expect(parseCsv('a\tb\n1\t2\n', '\t')).toEqual([['a', 'b'], ['1', '2']])
  })

  it('reads 20,000 rows fast', () => {
    const header = 'orderId,Account,B/S,Contract,Product,avgPrice,filledQty,Fill Time,Status,Text,Limit Price,Stop Price'
    const lines = [header]
    for (let i = 0; i < 20_000; i++) lines.push(`${1000 + i},APEX-000000-01, ${i % 2 ? 'Buy' : 'Sell'},MESZ6,MES,"7,${String(100 + (i % 800)).padStart(3, '0')}.25",${1 + (i % 3)},11/25/2026 09:${String(i % 60).padStart(2, '0')}:07, Filled,"Exit, bracket ""A""",,`)
    const text = lines.join('\r\n') + '\r\n'
    const started = performance.now()
    const rows = parseCsv(text)
    const took = performance.now() - started
    expect(rows).toHaveLength(20_001)
    expect(rows[20_000]).toHaveLength(12)
    expect(rows[1]).toEqual(['1000', 'APEX-000000-01', ' Sell', 'MESZ6', 'MES', '7,100.25', '1', '11/25/2026 09:00:07', ' Filled', 'Exit, bracket "A"', '', ''])
    // A generous ceiling: it takes a few milliseconds on any machine.
    expect(took).toBeLessThan(within(500))
  })
})
