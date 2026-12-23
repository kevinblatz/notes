/**
 * Every figure in the Trades tab is set in one face (--font-figure): the app's text face draws a
 * slashed zero, money's face does not, and one row must not mix the two. A rule that sets
 * tabular figures sets the figure face too, unless it holds his own words or names.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const dir = join(__dirname, '../../../src/renderer/src/styles')
const files = readdirSync(dir).filter((name) => /^trades.*\.css$/.test(name))

/** Rules with tabular figures that hold his words or names: they keep the text face. */
const WORDS = new Set(['.fact-plan-line', '.log-cell.is-plan', '.trade-row-note', '.import-line', '.money'])

interface Rule {
  file: string
  selector: string
  body: string
}

function rules(): Rule[] {
  const out: Rule[] = []
  for (const file of files) {
    const text = readFileSync(join(dir, file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
    // Innermost blocks only: a selector then a body without braces (media queries are walked into).
    for (const match of text.matchAll(/([^{}]+)\{([^{}]*)\}/g)) out.push({ file, selector: match[1]!.trim(), body: match[2]! })
  }
  return out
}

describe('the figure face', () => {
  it('is one token: Segoe UI first, the text face where it is missing', () => {
    const css = readFileSync(join(dir, 'trades.css'), 'utf8')
    expect(css).toMatch(/--font-figure:\s*'Segoe UI Variable Display', 'Segoe UI', var\(--font-sans\);/)
  })

  it('sets money', () => {
    const money = rules().find((rule) => rule.selector === '.money-figure' && /font-family/.test(rule.body))
    expect(money?.body).toMatch(/font-family:\s*var\(--font-figure\)/)
  })

  it('sets every rule with tabular figures, except the ones with his words', () => {
    const plain = rules()
      .filter((rule) => /font-variant-numeric:\s*tabular-nums/.test(rule.body) && !WORDS.has(rule.selector))
      .filter((rule) => !/font-family:\s*var\(--font-figure\)/.test(rule.body))
      .map((rule) => `${rule.file}: ${rule.selector}`)
    expect(plain).toEqual([])
  })

  it('names no face of its own anywhere else', () => {
    const named = rules()
      .filter((rule) => /font-family:\s*['"]/.test(rule.body))
      .map((rule) => `${rule.file}: ${rule.selector}`)
    expect(named).toEqual([])
  })
})
