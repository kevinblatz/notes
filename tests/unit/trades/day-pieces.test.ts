/**
 * The shared pieces of the day rebuild (src/renderer/src/trades/ui), their pure parts: money in
 * its parts, his words cut at their marks without a character changed, and the two text colours
 * for money measured against every ground they are read on, in the three themes. What the
 * pieces draw and say is checked in the built app (tests/e2e/trades-shell.spec.ts).
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { money, moneyParts, toneOf } from '../../../src/renderer/src/trades/format'
import { MARK_ORDER, markKindName, markSegments, type TextMark } from '../../../src/renderer/src/trades/ui/marks'

describe('money in its parts', () => {
  it('the parts joined are what format.money writes, which holds its minus to the dollars as well', () => {
    for (const cents of [421000, -125050, 0, 5, -99, 100000000, -1]) {
      const parts = moneyParts(cents)
      expect(parts.sign + parts.whole + parts.fraction).toBe(money(cents)!.replace('\u2060', ''))
    }
    expect(moneyParts(-125050)).toEqual({ sign: '−', whole: '$1,250', fraction: '.50' })
    expect(moneyParts(48000)).toEqual({ sign: '+', whole: '$480', fraction: '' })
    expect(moneyParts(0)).toEqual({ sign: '', whole: '$0', fraction: '' })
    expect([toneOf(48000), toneOf(-1), toneOf(0)]).toEqual(['gain', 'loss', 'flat'])
  })
})

describe('his words with marks', () => {
  const text = 'sold 8 off the 5m fvg after the sweep, felt rushed\nand moved my stop'
  const mark = (words: string, kind: TextMark['kind'], id: string | null = kind): TextMark => ({ start: text.indexOf(words), end: text.indexOf(words) + words.length, kind, id })
  const joined = (marks: readonly TextMark[]): string => markSegments(text, marks).map((segment) => segment.text).join('')

  it('the segments joined are the text, exactly', () => {
    const marks = [mark('5m fvg', 'confluence'), mark('sweep', 'confluence'), mark('felt rushed', 'state'), mark('moved my stop', 'mistake')]
    expect(joined(marks)).toBe(text)
    expect(joined([])).toBe(text)
    expect(markSegments(text, [])).toEqual([{ start: 0, end: text.length, text, kinds: [], mark: null }])
    expect(markSegments('', marks)).toEqual([])
    expect(markSegments(text, marks).filter((segment) => segment.kinds.length > 0).map((segment) => [segment.text, segment.kinds])).toEqual([
      ['5m fvg', ['confluence']],
      ['sweep', ['confluence']],
      ['felt rushed', ['state']],
      ['moved my stop', ['mistake']]
    ])
  })

  it('overlapping marks: every stretch carries all its kinds, and the first with an id speaks', () => {
    const why: TextMark = { start: text.indexOf('after'), end: text.indexOf('rushed') + 6, kind: 'why', id: null }
    const segments = markSegments(text, [why, mark('sweep', 'confluence', 'sweep'), mark('felt rushed', 'state', 'rushed')])
    expect(segments.map((segment) => segment.text).join('')).toBe(text)
    const marked = segments.filter((segment) => segment.kinds.length > 0)
    expect(marked.map((segment) => [segment.text, segment.kinds, segment.mark?.id ?? null])).toEqual([
      ['after the ', ['why'], null],
      ['sweep', ['confluence', 'why'], 'sweep'],
      [', ', ['why'], null],
      ['felt rushed', ['state', 'why'], 'rushed']
    ])
    // The same words marked twice: one stretch, both kinds in the fixed order.
    const twice = markSegments(text, [mark('5m fvg', 'confluence', 'fvg'), mark('5m fvg', 'setup', 'fvg-setup')]).find((segment) => segment.kinds.length > 0)!
    expect(twice.kinds).toEqual(['setup', 'confluence'])
    expect(twice.mark?.id).toBe('fvg-setup')
    expect(MARK_ORDER).toEqual(['setup', 'confluence', 'mistake', 'state', 'why'])
  })

  it('marks out of range, empty, backwards, not numbers or of an unknown kind are safe', () => {
    const wild = [
      { start: -50, end: 4, kind: 'state', id: 'a' },
      { start: text.length - 4, end: text.length + 900, kind: 'mistake', id: 'b' },
      { start: 10, end: 10, kind: 'confluence', id: 'c' },
      { start: 30, end: 20, kind: 'confluence', id: 'd' },
      { start: Number.NaN, end: 5, kind: 'setup', id: 'e' },
      { start: 5, end: Infinity, kind: 'setup', id: 'f' },
      { start: 6.9, end: 9.2, kind: 'why', id: null },
      { start: 0, end: 5, kind: 'colour', id: 'g' }
    ] as unknown as TextMark[]
    const segments = markSegments(text, wild)
    expect(segments.map((segment) => segment.text).join('')).toBe(text)
    expect(segments.filter((segment) => segment.kinds.length > 0).map((segment) => [segment.start, segment.end, segment.kinds])).toEqual([
      [0, 4, ['state']],
      [6, 9, ['why']],
      [text.length - 4, text.length, ['mistake']]
    ])
  })

  it('every kind has a name for its tooltip', () => {
    expect(MARK_ORDER.map(markKindName)).toEqual(['Setup', 'Confluence', 'Mistake', 'State of mind', 'Why'])
  })
})

// ---------------------------------------------------------------- the colours, measured

type Rgb = [number, number, number]

const css = (file: string): string => readFileSync(resolve(__dirname, '../../../src/renderer/src/styles', file), 'utf8')

/** The custom properties of every rule whose selector list names this selector exactly, later ones winning. */
function tokensOf(sheet: string, selector: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const rule of sheet.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (!rule[1]!.split(',').map((part) => part.trim()).includes(selector)) continue
    for (const pair of rule[2]!.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) out[pair[1]!] = pair[2]!.trim()
  }
  return out
}

function themeTokens(theme: 'charcoal' | 'midnight' | 'paper'): Record<string, string> {
  const sheets = [css('app.css'), css('trades.css')]
  const out: Record<string, string> = {}
  // :root holds the charcoal values; a theme's own rule comes later in each file and wins.
  for (const sheet of sheets) Object.assign(out, tokensOf(sheet, ':root'), tokensOf(sheet, `[data-theme='${theme}']`))
  return out
}

function hex(value: string): Rgb {
  const match = /^#([0-9a-f]{6})$/i.exec(value)
  if (!match) throw new Error(`not a plain colour: ${value}`)
  return [0, 2, 4].map((at) => parseInt(match[1]!.slice(at, at + 2), 16)) as Rgb
}

const over = (ground: Rgb, colour: Rgb, share: number): Rgb => ground.map((channel, index) => channel * (1 - share) + colour[index]! * share) as Rgb

function luminance(colour: Rgb): number {
  const [r, g, b] = colour.map((channel) => {
    const value = channel / 255
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
}

function contrast(a: Rgb, b: Rgb): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (light! + 0.05) / (dark! + 0.05)
}

describe('the text colours for money pass AA wherever they are read', () => {
  for (const theme of ['charcoal', 'midnight', 'paper'] as const) {
    it(theme, () => {
      const tokens = themeTokens(theme)
      const grounds: Record<string, Rgb> = { ground: hex(tokens['--ground']!), sheet: hex(tokens['--sheet']!), raised: hex(tokens['--raised']!) }
      for (const tone of ['gain', 'loss'] as const) {
        const ink = hex(tokens[`--${tone}-ink`]!)
        const base = hex(tokens[`--${tone}`]!)
        // The strongest wash is 26 % of the tone (app.css): a calendar cell, the W / L mark.
        expect(tokens[`--${tone}-wash-3`]).toBe(`color-mix(in srgb, var(--${tone}) 26%, transparent)`)
        for (const [name, ground] of Object.entries(grounds)) {
          expect(contrast(ink, ground), `${tone} on ${name}`).toBeGreaterThanOrEqual(4.5)
          expect(contrast(ink, over(ground, base, 0.26)), `${tone} on its wash over ${name}`).toBeGreaterThanOrEqual(4.5)
        }
      }
      // Zero and the quiet words beside a figure.
      for (const [name, ground] of Object.entries(grounds)) {
        expect(contrast(hex(tokens['--ink']!), ground), `ink on ${name}`).toBeGreaterThanOrEqual(7)
        expect(contrast(hex(tokens['--ink-soft']!), ground), `the note on ${name}`).toBeGreaterThanOrEqual(4.5)
      }
    })
  }
})
