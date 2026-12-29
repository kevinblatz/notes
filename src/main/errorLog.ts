/**
 * What went wrong, in one small file beside the notes (errors.log): when, where in the program and
 * which error. It is for finding the cause; he sees one plain line at most (index.ts).
 *
 * Nothing he wrote goes in. An error can carry a piece of a note (JSON's own errors quote the text
 * they tripped over), so what stands in quotes is left out unless it is a name in the code, and of
 * a path only the part inside the app is kept.
 */
import { appendFileSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'

export const ERROR_LOG = 'errors.log'
const MAX_BYTES = 200_000
/** After a month it says nothing about today any more. */
const KEPT_MS = 30 * 86_400_000
/** The same error over and over (a timer, the mouse moving) is written down only these times. */
const WRITTEN = new Set([1, 10, 100, 1000, 10_000])
const FRAMES = 12

const OPENING = /(?<![\p{L}\d])["'`“‘«]/u
const CLOSING = ['"', "'", '`', '”', '’', '»']

/** The message without what it quotes, which may be his words. `names`: a quoted name of the code may stay (reading 'width'). */
function unquoted(message: string, names: boolean): string {
  let done = ''
  let rest = message.replace(/\s+/g, ' ').trim()
  for (;;) {
    const at = rest.search(OPENING)
    if (at < 0) return done + rest
    const name = names && !/\bReceived\b/.test(done + rest.slice(0, at)) ? /^(["'`])[A-Za-z_$][\w$]*\1/.exec(rest.slice(at)) : null
    if (!name) {
      const last = Math.max(...CLOSING.map((mark) => rest.lastIndexOf(mark)))
      return `${done}${rest.slice(0, at)}…${last > at ? rest.slice(last + 1) : ''}`
    }
    done += rest.slice(0, at + name[0].length)
    rest = rest.slice(at + name[0].length)
  }
}

/** One line of a stack: the function, and where it is in the app's own files. Never the folder the app is in: his name is in it. */
function frame(line: string): string {
  const [, name = '', path = '', position = ''] = /^at (?:(.*?) \()?(.*?)((?::\d+){1,2})?\)?$/.exec(line) ?? []
  const parts = path.split(/[\\/]/)
  const out = parts.lastIndexOf('out')
  const file = path.startsWith('node:') ? path : out >= 0 ? parts.slice(out + 1).join('/') : (parts.at(-1) ?? '')
  return `    at ${/[\\/]/.test(name) || name === '' ? '' : `${name} `}${file}${position}`
}

/** An error in a few lines, without a word of his in it. */
export function describeError(error: unknown): string {
  if (typeof error !== 'object' || error === null || typeof (error as Error).message !== 'string') return `Something that is not an error was thrown (${typeof error}).`
  const { name, message, stack, code, errcode } = error as Error & { code?: unknown; errcode?: unknown }
  const kind = /^\w{1,60}$/.test(String(name)) ? String(name) : 'Error'
  const known = [code, errcode].filter((value) => typeof value === 'number' || (typeof value === 'string' && /^\w{1,40}$/.test(value)))
  const said = unquoted(message.slice(0, 2000), kind === 'TypeError' || kind === 'ReferenceError').slice(0, 300)
  const frames = String(stack ?? '')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.startsWith('at '))
    .slice(0, FRAMES)
    .map(frame)
  return [`${kind}${known.length > 0 ? ` [${known.join(' ')}]` : ''}: ${said}`, ...frames].join('\n')
}

const two = (value: number): string => String(value).padStart(2, '0')
/** His own clock, as he would tell when it happened. */
const clock = (ms: number): string => {
  const at = new Date(ms)
  return `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())} ${two(at.getHours())}:${two(at.getMinutes())}:${two(at.getSeconds())}`
}

export class ErrorLog {
  private readonly met = new Map<string, number>()

  constructor(
    readonly file: string,
    private readonly program: string,
    private readonly now: () => number = Date.now
  ) {}

  /** Write it down. True the first time this run meets it. Never throws: a log must not add to the trouble. */
  add(where: string, error: unknown): boolean {
    const text = describeError(error)
    const key = `${where}\n${text}`
    const times = (this.met.get(key) ?? 0) + 1
    this.met.set(key, times)
    if (WRITTEN.has(times)) this.write(`${clock(this.now())}  ${this.program}  ${where}${times > 1 ? `, ${times} times` : ''}: ${text}\n`)
    return times === 1
  }

  /** Something that ended without an error of its own: the page, a helper of Chromium. */
  note(what: string): void {
    this.write(`${clock(this.now())}  ${this.program}  ${what}\n`)
  }

  /** Whether there is anything in it. */
  get any(): boolean {
    try {
      return statSync(this.file).size > 0
    } catch {
      return false
    }
  }

  /** At a start: what is older than a month goes, and an empty file with it. */
  tidy(): void {
    try {
      const from = clock(this.now() - KEPT_MS)
      const all = this.entries()
      const kept = all.filter((entry) => entry.slice(0, from.length) >= from)
      if (kept.length === 0) rmSync(this.file, { force: true })
      else if (kept.length < all.length) writeFileSync(this.file, kept.join(''))
    } catch {
      // There is none, or it cannot be read now.
    }
  }

  private entries(): string[] {
    return readFileSync(this.file, 'utf8').split(/^(?=\d{4}-\d\d-\d\d \d\d:)/m)
  }

  private write(entry: string): void {
    try {
      let size = 0
      try {
        size = statSync(this.file).size
      } catch {
        // The first entry.
      }
      if (size + entry.length > MAX_BYTES) {
        const all = this.entries()
        writeFileSync(this.file, all.slice(Math.ceil(all.length / 2)).join(''))
      }
      appendFileSync(this.file, entry)
    } catch {
      // The disk may be what went wrong.
    }
  }
}
