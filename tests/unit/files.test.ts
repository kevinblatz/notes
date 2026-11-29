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

describe('the source tree', () => {
  // Windows (and so the app's own build) cannot hold two names that differ only in case: one
  // file silently replaces the other on checkout. Linux would let it through unseen.
  it('has no two paths that differ only in letter case', () => {
    const seen = new Map<string, string>()
    const clashes: string[] = []
    for (const top of ['src', 'tests', 'scripts', 'docs']) {
      for (const path of walk(join(ROOT, top))) {
        const key = path.toLowerCase()
        const earlier = seen.get(key)
        if (earlier !== undefined && earlier !== path) clashes.push(`${earlier} / ${path}`)
        else seen.set(key, path)
      }
    }
    expect(clashes).toEqual([])
  })
})
