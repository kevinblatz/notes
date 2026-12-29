/**
 * No text, however odd, may keep a reader at it for ever: a stuck key, a paste, one word said thirty times. What can do
 * that is a pattern that takes twice as long with every further word (twoWays.ts), so every pattern of the app is asked:
 * the ones written out in the code, and the ones it puts together when it starts.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { parseSync } from 'vite'
import { describe, expect, it, vi } from 'vitest'
import { within } from './pace'
import { doublesOn } from './twoWays'

const SRC = 'src'
const files = readdirSync(SRC, { recursive: true, encoding: 'utf8' }).filter((file) => /\.tsx?$/.test(file) && !file.endsWith('.d.ts')).map((file) => `${SRC}/${file.replaceAll('\\', '/')}`)

/** The patterns written out in the code, and the file each stands in. */
function writtenOut(): Map<string, string> {
  const found = new Map<string, string>()
  for (const file of files) {
    const read = (node: unknown): void => {
      if (typeof node !== 'object' || node === null) return
      if ('regex' in node) { const { pattern, flags } = node.regex as { pattern: string; flags: string }; found.set(`/${pattern}/${flags}`, file) }
      else Object.values(node).forEach(read)
    }
    read(parseSync(file, readFileSync(file, 'utf8')).program)
  }
  return found
}

/** The ones put together out of lists of words, watched as the readers are loaded. */
async function putTogether(): Promise<{ found: Map<string, string>; unread: string[] }> {
  const found = new Map<string, string>()
  const real = globalThis.RegExp
  let from = ''
  const keep = (made: RegExp): RegExp => { found.set(`/${made.source}/${made.flags}`, from); return made }
  vi.stubGlobal('RegExp', new Proxy(real, {
    construct: (_, args: ConstructorParameters<typeof RegExp>) => keep(new real(...args)),
    apply: (_, __, args: ConstructorParameters<typeof RegExp>) => keep(new real(...args))
  }))
  // (A window that takes everything: only what a file does when it is loaded matters here.)
  const anything: unknown = new Proxy(function () {}, { get: (_, key) => (key === Symbol.toPrimitive ? () => '' : key === 'then' || key === Symbol.iterator ? undefined : anything), apply: () => anything, construct: () => anything as object })
  for (const name of ['window', 'document', 'localStorage']) vi.stubGlobal(name, anything)
  const unread: string[] = []
  const all = import.meta.glob(['../../src/shared/**/*.ts', '../../src/renderer/src/**/*.ts', '!**/*.d.ts', '!**/*.worker.ts'])
  try {
    for (const [name, load] of Object.entries(all)) {
      from = name.replace('../../', '')
      try { await load() } catch { unread.push(from) }
    }
  } finally {
    vi.unstubAllGlobals()
  }
  return { found, unread }
}

describe('the patterns the app reads with', () => {
  it('knows one that doubles when it sees it', () => {
    expect(doublesOn('^(?:(?:ok|and) ?[,.]? ?)*x')?.word).toBe(' ok')
    expect(doublesOn('^(?:(?:ok|and)(?: ?[,.])? ?)*x')).toBeNull()
    expect(doublesOn('^ (?:(?:one|trade|one trade|late) )*long')?.word).toContain('one trade ')
    expect(doublesOn('^ (?:(?:one|trade|late) )*long')).toBeNull()
    expect(doublesOn('^ (?:(?:this|that|\\w+s) )*long')?.word).toContain('this ')
    expect(doublesOn('^ (?:(?:and|(?!and )\\w+) )*long')).toBeNull()
    expect(doublesOn('(?:\\w+ ?)+$')).not.toBeNull()
    expect(doublesOn('(?:;[0-9]{0,4})*x')).toBeNull()
  })

  it('has none that takes twice as long with every further word', async () => {
    const written = writtenOut()
    const { found, unread } = await putTogether()
    // (Not a word of praise for having looked at nothing.)
    expect(written.size).toBeGreaterThan(1500)
    expect(found.size).toBeGreaterThan(400)
    expect(unread.filter((file) => /\bRegExp\(/.test(readFileSync(file, 'utf8')))).toEqual([])
    const slow: string[] = []
    for (const [pattern, file] of new Map([...written, ...found])) {
      const end = pattern.lastIndexOf('/')
      const got = doublesOn(pattern.slice(1, end), pattern.slice(end + 1))
      if (got) slow.push(`${file}: "${got.word}" again and again in ${got.repeat}`)
    }
    expect(slow).toEqual([])
  }, within(15_000))
})
