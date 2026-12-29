/**
 * A long list from Q (his rules, what it keeps for him) shows its first eight and says how many more there
 * are, one click away: never some of them without a word (src/renderer/src/q/Said.tsx). Every rule is made up.
 */
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { foldOf, Said } from '../../src/renderer/src/q/Said'
import { asks, at } from './ask-made'

const list = (n: number): string[] => Array.from({ length: n }, (_, at) => `Made-up rule ${at + 1}`)
const shown = (text: string): string => renderToStaticMarkup(createElement(Said, { text }))

describe('a list longer than eight', () => {
  it('shows the first eight and how many more there are', () => {
    const text = `Your 12 rules:\n${list(12).join('\n')}`
    expect(foldOf(text)).toEqual({ first: `Your 12 rules:\n${list(8).join('\n')}`, more: 4 })
    const page = shown(text)
    expect(page).toContain('Made-up rule 8')
    expect(page).not.toContain('Made-up rule 9')
    expect(page).toContain('Show 4 more')
  })
  it('of eight, or one more, is whole: a click for one line is none saved', () => {
    for (const n of [1, 6, 8, 9]) {
      const text = `Your ${n} rules:\n${list(n).join('\n')}`
      expect(foldOf(text), String(n)).toEqual({ first: text, more: 0 })
      expect(shown(text), String(n)).not.toContain('<button')
    }
  })
  it('counts no empty line, and an answer of a few sentences is never folded', () => {
    expect(foldOf(`From your saved memory\n\n${list(10).join('\n')}`)).toEqual({ first: `From your saved memory\n\n${list(8).join('\n')}`, more: 2 })
    expect(foldOf('Down $74 on 3 trades.\n\nTwo of them after 10.')).toEqual({ first: 'Down $74 on 3 trades.\n\nTwo of them after 10.', more: 0 })
  })
})

describe('all he told Q to keep is in the answer', () => {
  const facts = list(12).map((text, at) => ({ id: `f${at}`, kind: 'Rule' as const, text, at: at + 1, pinned: false }))
  it('when he asks for his rules, and when he asks what Q remembers', async () => {
    for (const question of ['what are my rules', 'whats my rules again', 'what do you remember', 'what do you remember about me']) {
      const { text } = await asks(question, [], { now: at('2026-12-10', '8:10'), facts })
      for (const rule of list(12)) expect(text, question).toContain(rule)
    }
  })
})
