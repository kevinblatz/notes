import { readdirSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const ROOT = resolve(__dirname, '../..')

/** Every file and folder under `dir`, as paths from the repository root. */
function walk(dir: string, out: string[] = []): string[] {
  for (const item of readdirSync(dir, { withFileTypes: true })) {
    if (item.name === 'node_modules' || item.name.startsWith('.')) continue
    const path = join(dir, item.name)
    out.push(relative(ROOT, path))
    if (item.isDirectory()) walk(path, out)
  }
  return out
}

/** A path as an import names it: without the script extension the resolver tries in turn. */
const stem = (path: string): string => path.replace(/\.(tsx?|jsx?|mjs|cjs)$/, '')

describe('the source tree', () => {
  // Windows (and so the app's own build) cannot tell names apart by letter case alone: one file
  // replaces the other on checkout, or an import of './Charts' finds 'charts.ts' before
  // 'Charts.tsx'. Linux lets both through unseen.
  it('has no two paths, or two modules, whose names differ only in letter case', () => {
    const seen = new Map<string, string>()
    const clashes: string[] = []
    for (const top of ['src', 'tests', 'scripts', 'docs']) {
      for (const path of walk(join(ROOT, top))) {
        for (const name of new Set([path, stem(path)])) {
          const key = name.toLowerCase()
          const earlier = seen.get(key)
          if (earlier === undefined) seen.set(key, name)
          else if (earlier !== name) clashes.push(`${earlier} / ${name}`)
        }
      }
    }
    expect(clashes).toEqual([])
  })
})
