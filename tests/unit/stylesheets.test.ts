/**
 * Every tab's style sheet stays loaded once its tab has been opened, and all of them share one
 * page. A class that two areas both style on its own ("`.tile {`" in the News sheet and in the
 * Trades sheet) therefore changes the look of the other tab from the moment the first one is
 * opened until the app is started again. This happened with ".entry-time" (Dec 17) and with
 * ".chip", ".tile", ".q-line" and ".q-row" after it. A class belongs to one area; another area
 * that wants to change it says where (".news .tile").
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { describe, expect, it } from 'vitest'

const SRC = join(__dirname, '../../src/renderer/src')

const sheets = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((item) => (item.isDirectory() ? sheets(join(dir, item.name)) : item.name.endsWith('.css') ? [join(dir, item.name)] : []))

/** The part of the app a sheet is for. The banner is a page of its own and shares nothing. */
function areaOf(file: string): string {
  const path = relative(SRC, file).split(sep).join('/')
  if (path === 'styles/banner.css') return 'banner'
  if (path.startsWith('q/')) return 'q'
  if (path.startsWith('styles/news')) return 'news'
  if (path.startsWith('trades/') || path.startsWith('styles/trades')) return 'trades'
  return 'notes'
}

/** Classes a sheet styles on their own: the whole selector is the class, with at most a state on it. */
function bareClasses(css: string): Set<string> {
  const found = new Set<string>()
  for (const [, selectors = ''] of css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{/g)) {
    if (selectors.trim().startsWith('@')) continue
    for (const selector of selectors.split(',')) {
      const match = /^\.([\w-]+)(?::{1,2}[\w-]+(?:\([^)]*\))?)*$/.exec(selector.trim())
      if (match) found.add(match[1]!)
    }
  }
  return found
}

/** Styled by two areas on purpose, with the same thing in mind in both. Keep this short. */
const SHARED = new Set(['capture-card'])

describe('style sheets', () => {
  it('no class is styled on its own by two areas of the app', () => {
    const owners = new Map<string, Map<string, string[]>>()
    for (const file of sheets(SRC)) {
      const area = areaOf(file)
      if (area === 'banner') continue
      for (const name of bareClasses(readFileSync(file, 'utf8'))) {
        const areas = owners.get(name) ?? new Map<string, string[]>()
        areas.set(area, [...(areas.get(area) ?? []), relative(SRC, file).split(sep).join('/')])
        owners.set(name, areas)
      }
    }
    const clashes = [...owners].filter(([name, areas]) => areas.size > 1 && !SHARED.has(name)).map(([name, areas]) => `.${name}: ${[...areas.values()].flat().join(' and ')}`)
    expect(clashes).toEqual([])
  })

  // Chromium answers `:root:has(…)` by looking through every card again whenever anything is added anywhere.
  it('no rule makes the whole page wait on what it holds', () => {
    const asks = sheets(SRC).filter((file) => /:root:has\(|:has\([^{},]*\)[^{},]*\*\s*[,{]/.test(readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')))
    expect(asks.map((file) => relative(SRC, file))).toEqual([])
  })
})
