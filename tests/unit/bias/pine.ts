/**
 * Runs a TradingView indicator's own code on made-up bars.
 *
 * Pine only compiles inside TradingView, so nothing here can prove a script compiles there. What
 * this does prove is what the script works out: it turns the plain part of the language the Key
 * Levels script is written in into JavaScript, statement for statement, gives it stand-ins for
 * the chart (the bars, the clock, lines, labels, boxes and the corner table) and hands back what
 * it drew. A statement it does not know stops the run and says which line, so the script stays
 * inside that plain part.
 *
 * The chart it stands in for is a 30-minute chart, the timeframe the script asks its data in, so
 * the request for 30-minute data is simply the script's own bars.
 */
import type { Bar } from '@shared/bias/types'

export interface DrawnLine {
  x1: number
  y1: number
  x2: number
  y2: number
  color: string
  style: string
  extend: string
  width: number
}

export interface DrawnLabel {
  x: number
  y: number
  text: string
  style: string
  textcolor: string
}

export interface DrawnBox {
  left: number
  top: number
  right: number
  bottom: number
}

/** What is on the chart after a bar. */
export interface Drawn {
  lines: DrawnLine[]
  labels: DrawnLabel[]
  boxes: DrawnBox[]
  /** The corner table's lines, top to bottom; empty when there is no table. */
  corner: string[]
}

export interface RunOptions {
  /** A setting by the name of its variable in the script, in place of its default. */
  settings?: Record<string, unknown>
  /** The bars after which the chart is read, each as if it were the newest one. Default: the last. */
  stops?: number[]
  /** True when the newest candle has closed (the market is shut); false while it is still printing. */
  closed?: boolean
}

interface Statement {
  text: string
  kids: Statement[]
  line: number
}

const HALF_HOUR = 30 * 60_000

function withoutComment(raw: string): string {
  let inString = false
  for (let i = 0; i < raw.length; i++) {
    const c = raw[i]
    if (inString) {
      if (c === '\\') i++
      else if (c === '"') inString = false
    } else if (c === '"') inString = true
    else if (c === '/' && raw[i + 1] === '/') return raw.slice(0, i)
  }
  return raw
}

/** The script as statements, each holding the statements indented under it. */
function tree(code: string): Statement[] {
  const root: Statement = { text: '', kids: [], line: 0 }
  const open: Array<{ indent: number; statement: Statement }> = [{ indent: -1, statement: root }]
  code.split('\n').forEach((raw, index) => {
    const text = withoutComment(raw).trimEnd()
    if (!text.trim()) return
    const indent = text.length - text.trimStart().length
    while (open[open.length - 1]!.indent >= indent) open.pop()
    const statement: Statement = { text: text.trim(), kids: [], line: index + 1 }
    open[open.length - 1]!.statement.kids.push(statement)
    open.push({ indent, statement })
  })
  return root.kids
}

const fail = (statement: Statement, why: string): Error => new Error(`line ${statement.line}: ${why}: ${statement.text}`)

/** Where the call argument that starts at `from` ends: the next comma or closing bracket at its own depth. */
function argumentEnd(source: string, from: number): number {
  let depth = 0
  for (let i = from; i < source.length; i++) {
    const c = source[i]
    if (c === '"') {
      i++
      while (i < source.length && source[i] !== '"') i += source[i] === '\\' ? 2 : 1
    } else if (c === '(' || c === '[') depth++
    else if (c === ')' || c === ']') {
      if (depth === 0) return i
      depth--
    } else if (c === ',' && depth === 0) return i
  }
  return source.length
}

const WORDS: Record<string, string> = { and: '&&', or: '||', not: '!' }

/** One Pine expression as JavaScript. */
function expression(source: string): string {
  let out = ''
  let i = 0
  while (i < source.length) {
    const rest = source.slice(i)
    let found: RegExpExecArray | null
    if ((found = /^"(?:[^"\\]|\\.)*"/.exec(rest))) out += found[0]
    else if ((found = /^#[0-9a-fA-F]{6}\b/.exec(rest))) out += JSON.stringify(found[0])
    else if ((found = /^array\.new<[^>]+>/.exec(rest))) out += 'array.new_'
    else if ((found = /^time\[1\]/.exec(rest))) out += 'rt.before()'
    else if ((found = /^[A-Za-z_]\w*(?:\.[A-Za-z_]\w*)*/.exec(rest))) {
      const word = found[0]
      const after = rest.slice(word.length)
      const named = /^\s*=(?![=>])\s*/.exec(after)
      if (named && /[(,]\s*$/.test(out)) {
        // A named argument: its value runs to the end of the argument.
        const start = i + word.length + named[0].length
        const end = argumentEnd(source, start)
        out += `rt.named(${JSON.stringify(word)}, ${expression(source.slice(start, end))})`
        i = end
        continue
      }
      if (word in WORDS) out += WORDS[word]
      else if (word === 'na') out += /^\s*\(/.test(after) ? 'rt.isNa' : 'NaN'
      else if (word === 'int' || word === 'float') out += `rt.${word}`
      else out += word
    } else if ((found = /^\d+(?:\.\d+)?/.exec(rest))) out += found[0]
    else {
      out += rest[0]
      i += 1
      continue
    }
    i += found[0].length
  }
  return out
}

const TYPE = String.raw`(?:array<\w+>|int|float|bool|string|color|line|label|box|table|[A-Z][A-Za-z]*)`
const DECLARATION = new RegExp(String.raw`^(?:(var|const)\s+)?${TYPE}\s+([A-Za-z_]\w*)\s*=(?![=>])\s*(.*)$`)
const FIELD = new RegExp(String.raw`^${TYPE}\s+([A-Za-z_]\w*)(?:\s*=\s*(.*))?$`)

interface Scope {
  /** True for the script's own top level, where a name is the whole script's. */
  top: boolean
  /** Names kept from one bar to the next (`var`). */
  kept: string[]
  /** Names of the whole script that are worked out again at every bar. */
  globals: string[]
  /** What stands outside the bar-by-bar part: constants, functions and types, in the script's order. */
  program: string[]
}

/** A `switch` as a value: the first arm that equals the head, or the arm with nothing before its arrow. */
function switchOf(head: string, statement: Statement): string {
  const arms = statement.kids.map((arm) => {
    const at = arm.text.indexOf('=>')
    const left = at < 0 ? '' : arm.text.slice(0, at).trim()
    const right = at < 0 ? '' : arm.text.slice(at + 2).trim()
    if (at < 0 || arm.kids.length > 0 || !right) throw fail(arm, 'a switch arm this does not read')
    return left ? `if (__s == (${expression(left)})) return (${expression(right)});` : `return (${expression(right)});`
  })
  return `(() => { const __s = (${expression(head)}); ${arms.join(' ')} return NaN; })()`
}

function block(statements: Statement[], scope: Scope, returnsLast: boolean): string {
  return statements.map((statement, index) => one(statement, scope, returnsLast && index === statements.length - 1)).join('')
}

function one(statement: Statement, scope: Scope, isResult: boolean): string {
  const text = statement.text
  const inner: Scope = { ...scope, top: false }
  let found: RegExpExecArray | null

  if (scope.top && /^indicator\(/.test(text)) return ''

  if (scope.top && (found = /^([A-Za-z_]\w*)\((.*)\)\s*=>$/.exec(text))) {
    const params = found[2]!
      .split(',')
      .map((param) => param.trim())
      .filter(Boolean)
      .map((param) => param.split(/\s+/).pop()!)
    const own: Scope = { top: false, kept: [], globals: scope.globals, program: scope.program }
    const body = block(statement.kids, own, true)
    const kept = own.kept.map((name) => `let ${name}; let __i_${name} = false;`).join(' ')
    scope.program.push(`const ${found[1]} = (() => { ${kept} return function (${params.join(', ')}) {\n${body}}; })();`)
    return ''
  }

  if (scope.top && (found = /^type\s+(\w+)$/.exec(text))) {
    const fields = statement.kids.map((kid) => {
      const field = FIELD.exec(kid.text)
      if (!field) throw fail(kid, 'a field this does not read')
      return { name: field[1]!, initial: field[2] ? expression(field[2]) : 'NaN' }
    })
    scope.program.push(`const ${found[1]} = { new: (${fields.map((field) => `${field.name} = ${field.initial}`).join(', ')}) => ({ ${fields.map((field) => field.name).join(', ')} }) };`)
    return ''
  }

  if ((found = /^if\s+(.*)$/.exec(text))) return `if (${expression(found[1]!)}) {\n${block(statement.kids, inner, false)}}\n`
  if ((found = /^else\s+if\s+(.*)$/.exec(text))) return `else if (${expression(found[1]!)}) {\n${block(statement.kids, inner, false)}}\n`
  if (text === 'else') return `else {\n${block(statement.kids, inner, false)}}\n`

  if ((found = /^for\s+\[(\w+),\s*(\w+)\]\s+in\s+(.*)$/.exec(text)))
    return `for (const [${found[1]}, ${found[2]}] of (${expression(found[3]!)}).entries()) {\n${block(statement.kids, inner, false)}}\n`
  if ((found = /^for\s+(\w+)\s+in\s+(.*)$/.exec(text))) return `for (const ${found[1]} of ${expression(found[2]!)}) {\n${block(statement.kids, inner, false)}}\n`
  if ((found = /^for\s+(\w+)\s*=\s*(.*?)\s+to\s+(.*)$/.exec(text)))
    return `for (const ${found[1]} of rt.range(${expression(found[2]!)}, ${expression(found[3]!)})) {\n${block(statement.kids, inner, false)}}\n`

  if ((found = /^switch\s+(.*)$/.exec(text))) {
    if (!isResult) throw fail(statement, 'a switch whose value is not used')
    return `return ${switchOf(found[1]!, statement)};\n`
  }

  if ((found = DECLARATION.exec(text))) {
    const [, keep, name, valueText] = found as unknown as [string, string | undefined, string, string]
    const chooses = /^switch\s+(.*)$/.exec(valueText)
    if (!chooses && statement.kids.length > 0) throw fail(statement, 'a declaration with lines under it')
    const value = chooses ? switchOf(chooses[1]!, statement) : expression(valueText)
    if (keep === 'const') {
      if (!scope.top) throw fail(statement, 'a constant inside a block')
      scope.program.push(`const ${name} = ${value};`)
      return ''
    }
    if (keep === 'var') {
      scope.kept.push(name)
      return `if (!__i_${name}) { ${name} = ${value}; __i_${name} = true; }\n`
    }
    if (scope.top) {
      scope.globals.push(name)
      return `${name} = ${/^input\./.test(valueText) ? `rt.setting(${JSON.stringify(name)}, ${value})` : value};\n`
    }
    return `let ${name} = ${value};\n`
  }

  if (statement.kids.length > 0) throw fail(statement, 'a block this does not read')

  if ((found = /^([A-Za-z_]\w*(?:\.\w+)*)\s*(:=|\+=|-=)\s*(.*)$/.exec(text))) return `${found[1]} ${found[2] === ':=' ? '=' : found[2]} ${expression(found[3]!)};\n`

  return isResult ? `return (${expression(text)});\n` : `${expression(text)};\n`
}

/** The whole script as the body of a JavaScript function that is given the stand-ins as `rt`. */
export function toJavaScript(code: string): string {
  const scope: Scope = { top: true, kept: [], globals: [], program: [] }
  const body = block(tree(code.replace(/\r\n/g, '\n')), scope, false)
  return [
    '"use strict";',
    'const { array, math, str, color, line, label, box, table, input, request, syminfo, timeframe, barstate, xloc, yloc, extend, size, position, text, format, chart, dayofweek, hour, minute, year, month, dayofmonth, nz } = rt.names;',
    'let time, open, high, low, close, time_close, bar_index;',
    ...scope.program,
    scope.globals.length > 0 ? `let ${scope.globals.join(', ')};` : '',
    scope.kept.map((name) => `let ${name}; let __i_${name} = false;`).join(' '),
    `function main() {\n${body}}`,
    'return { main, bar(now) { ({ time, open, high, low, close, time_close, bar_index } = now); } };'
  ].join('\n')
}

// ----------------------------------------------------------------------------- The stand-ins

const isNa = (value: unknown): boolean => value === undefined || value === null || (typeof value === 'number' && Number.isNaN(value))

interface Named {
  __named: string
  value: unknown
}

const isNamed = (value: unknown): value is Named => typeof value === 'object' && value !== null && '__named' in value

/** Call arguments as the ones given by place and the ones given by name. */
function split(args: unknown[]): { placed: unknown[]; named: Record<string, unknown> } {
  const placed: unknown[] = []
  const named: Record<string, unknown> = {}
  for (const arg of args) {
    if (isNamed(arg)) named[arg.__named] = arg.value
    else placed.push(arg)
  }
  return { placed, named }
}

const clockParts = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/Chicago',
  hourCycle: 'h23',
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
  hour: 'numeric',
  minute: 'numeric',
  weekday: 'short'
})
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const seen = new Map<number, Record<string, number>>()

/** A moment on a Chicago clock, worked out by the system's own calendar and not by the app's. */
function chicago(ms: number, zone: unknown): Record<string, number> {
  if (zone !== 'America/Chicago') throw new Error(`a time zone the stand-in does not know: ${String(zone)}`)
  let parts = seen.get(ms)
  if (!parts) {
    parts = {}
    for (const part of clockParts.formatToParts(new Date(ms))) {
      if (part.type === 'weekday') parts.weekday = WEEKDAYS.indexOf(part.value) + 1
      else if (part.type !== 'literal') parts[part.type] = Number(part.value)
    }
    if (seen.size > 20000) seen.clear()
    seen.set(ms, parts)
  }
  return parts
}

function within<T>(list: T[], index: number): number {
  if (!Number.isInteger(index) || index < 0 || index >= list.length) throw new Error(`index ${index} is outside a list of ${list.length}`)
  return index
}

/**
 * Runs the script over the bars and gives back what is on the chart after each stop. The bars are
 * half-hour bars; a bar ends half an hour after it opens.
 */
export function runPine(code: string, bars: readonly Bar[], options: RunOptions = {}): Drawn[] {
  const lines: DrawnLine[] = []
  const labels: DrawnLabel[] = []
  const boxes: DrawnBox[] = []
  let corner: { cells: string[] } | null = null
  let index = 0
  const barstate = { islast: false, isconfirmed: true }
  const drop = <T>(list: T[], item: unknown): void => {
    const at = list.indexOf(item as T)
    if (at >= 0) list.splice(at, 1)
  }
  const dayofweek = Object.assign((ms: number, zone: unknown) => chicago(ms, zone).weekday, {
    sunday: 1,
    monday: 2,
    tuesday: 3,
    wednesday: 4,
    thursday: 5,
    friday: 6,
    saturday: 7
  })
  const names = {
    array: {
      new_: (): unknown[] => [],
      push: (list: unknown[], value: unknown): void => void list.push(value),
      get: (list: unknown[], at: number): unknown => list[within(list, at)],
      set: (list: unknown[], at: number, value: unknown): void => void (list[within(list, at)] = value),
      size: (list: unknown[]): number => list.length,
      remove: (list: unknown[], at: number): unknown => list.splice(within(list, at), 1)[0],
      shift: (list: unknown[]): unknown => list.shift(),
      clear: (list: unknown[]): void => void (list.length = 0),
      concat: (list: unknown[], more: unknown[]): unknown[] => {
        list.push(...more)
        return list
      },
      includes: (list: unknown[], value: unknown): boolean => list.includes(value),
      avg: (list: number[]): number => list.reduce((sum, value) => sum + value, 0) / list.length
    },
    math: {
      max: (...values: number[]): number => (values.some(isNa) ? Number.NaN : Math.max(...values)),
      min: (...values: number[]): number => (values.some(isNa) ? Number.NaN : Math.min(...values)),
      abs: Math.abs
    },
    str: { tostring: (value: number, format?: string): string => (format === 'mintick' ? value.toFixed(2) : String(value)) },
    color: { new: (color: string, transparency: number): string => `${color.split('@')[0]}@${transparency}` },
    line: {
      new: (...args: unknown[]): DrawnLine => {
        const { placed, named } = split(args)
        const made = { x1: placed[0], y1: placed[1], x2: placed[2], y2: placed[3], ...named } as unknown as DrawnLine
        lines.push(made)
        return made
      },
      delete: (made: unknown): void => drop(lines, made),
      style_solid: 'solid',
      style_dashed: 'dashed',
      style_dotted: 'dotted'
    },
    label: {
      new: (...args: unknown[]): DrawnLabel => {
        const { placed, named } = split(args)
        const made = { x: placed[0], y: placed[1], text: placed[2], ...named } as unknown as DrawnLabel
        labels.push(made)
        return made
      },
      delete: (made: unknown): void => drop(labels, made),
      style_label_lower_left: 'lower_left',
      style_label_upper_left: 'upper_left',
      style_label_down: 'down',
      style_label_up: 'up'
    },
    box: {
      new: (...args: unknown[]): DrawnBox => {
        const made = split(args).named as unknown as DrawnBox
        boxes.push(made)
        return made
      },
      delete: (made: unknown): void => drop(boxes, made)
    },
    table: {
      new: (): { cells: string[] } => (corner = { cells: [] }),
      cell: (made: { cells: string[] }, _column: number, row: number, words: string): void => void (made.cells[row] = words),
      delete: (made: unknown): void => {
        if (corner === made) corner = null
      }
    },
    input: {
      bool: (initial: unknown): unknown => initial,
      int: (initial: unknown): unknown => initial,
      float: (initial: unknown): unknown => initial,
      string: (initial: unknown): unknown => initial,
      color: (initial: unknown): unknown => initial
    },
    request: { security: (_symbol: unknown, _timeframe: unknown, value: unknown): unknown => value },
    syminfo: { tickerid: 'TEST', mintick: 0.25 },
    timeframe: { isminutes: true, isseconds: false },
    barstate,
    xloc: { bar_time: 'bar_time', bar_index: 'bar_index' },
    yloc: { price: 'price' },
    extend: { right: 'right', both: 'both' },
    size: { tiny: 'tiny', small: 'small', normal: 'normal' },
    position: { top_right: 'top_right' },
    text: { align_right: 'right' },
    format: { mintick: 'mintick' },
    chart: { fg_color: '#000000' },
    dayofweek,
    hour: (ms: number, zone: unknown): number => chicago(ms, zone).hour!,
    minute: (ms: number, zone: unknown): number => chicago(ms, zone).minute!,
    year: (ms: number, zone: unknown): number => chicago(ms, zone).year!,
    month: (ms: number, zone: unknown): number => chicago(ms, zone).month!,
    dayofmonth: (ms: number, zone: unknown): number => chicago(ms, zone).day!,
    nz: (value: unknown, instead: unknown): unknown => (isNa(value) ? instead : value)
  }
  const rt = {
    names,
    isNa,
    int: (value: number): number => Math.trunc(value),
    float: (value: number): number => value,
    named: (name: string, value: unknown): Named => ({ __named: name, value }),
    setting: (name: string, initial: unknown): unknown => (options.settings && name in options.settings ? options.settings[name] : initial),
    /** A loop from one whole number to another, both counted, down when the second is the smaller. */
    range: (from: number, to: number): number[] => {
      const out: number[] = []
      for (let at = from; from <= to ? at <= to : at >= to; at += from <= to ? 1 : -1) out.push(at)
      return out
    },
    before: (): number => (index > 0 ? bars[index - 1]!.t : Number.NaN)
  }
  // eslint-disable-next-line @typescript-eslint/no-implied-eval -- the script under test, turned into JavaScript above
  const program = new Function('rt', toJavaScript(code))(rt) as { main(): void; bar(now: Record<string, number>): void }
  const stops = new Set(options.stops ?? [bars.length - 1])
  const out: Drawn[] = []
  for (index = 0; index < bars.length; index++) {
    const bar = bars[index]!
    barstate.islast = stops.has(index)
    barstate.isconfirmed = !barstate.islast || options.closed === true
    program.bar({ time: bar.t, open: bar.o, high: bar.h, low: bar.l, close: bar.c, time_close: bar.t + HALF_HOUR, bar_index: index })
    program.main()
    if (barstate.islast)
      out.push({
        lines: lines.map((made) => ({ ...made })),
        labels: labels.map((made) => ({ ...made })),
        boxes: boxes.map((made) => ({ ...made })),
        corner: corner ? [...(corner as { cells: string[] }).cells] : []
      })
  }
  return out
}
