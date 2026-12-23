import { describe, expect, it } from 'vitest'
import { blockPlaces, gapInlines, hasPicture, isGapBlock } from '@shared/compactCard'
import { IMAGE_NODE } from '@shared/content'
import type { RichDoc, RichNode } from '@shared/types'

const text = (value: string): RichNode => ({ type: 'text', text: value })
const br: RichNode = { type: 'hardBreak' }
const p = (...content: RichNode[]): RichNode => (content.length ? { type: 'paragraph', content } : { type: 'paragraph' })
const picture: RichNode = { type: IMAGE_NODE, attrs: { attachmentId: 'a1' } }

describe('which blocks of a note are gaps (left out of a compact card)', () => {
  it('an empty line is a gap, however it is empty', () => {
    expect(isGapBlock(p())).toBe(true)
    expect(isGapBlock({ type: 'paragraph', content: [] })).toBe(true)
    expect(isGapBlock(p(text('   ')))).toBe(true)
    expect(isGapBlock(p(text(' \t')))).toBe(true)
    expect(isGapBlock(p(text('​')))).toBe(true)
    expect(isGapBlock(p(br, br))).toBe(true)
    expect(isGapBlock(p(text(' '), br, text(' ')))).toBe(true)
    expect(isGapBlock({ type: 'heading', attrs: { level: 2 } })).toBe(true)
    expect(isGapBlock({ type: 'codeBlock', content: [text('\n  \n')] })).toBe(true)
  })

  it('a line with anything to read is not', () => {
    expect(isGapBlock(p(text('Swept the low')))).toBe(false)
    expect(isGapBlock(p(text('.')))).toBe(false)
    expect(isGapBlock(p(br, text('x'), br))).toBe(false)
    expect(isGapBlock({ type: 'heading', attrs: { level: 2 }, content: [text('Plan')] })).toBe(false)
    expect(isGapBlock({ type: 'codeBlock', content: [text('if x')] })).toBe(false)
  })

  it('a picture, a rule and an unknown block are never gaps', () => {
    expect(isGapBlock(picture)).toBe(false)
    expect(isGapBlock({ type: 'horizontalRule' })).toBe(false)
    expect(isGapBlock({ type: 'somethingNew' })).toBe(false)
  })

  it('a list, an item or a quote is a gap only when everything in it is', () => {
    const emptyItem: RichNode = { type: 'listItem', content: [p()] }
    const item: RichNode = { type: 'listItem', content: [p(text('one'))] }
    expect(isGapBlock(emptyItem)).toBe(true)
    expect(isGapBlock(item)).toBe(false)
    expect(isGapBlock({ type: 'bulletList', content: [emptyItem, emptyItem] })).toBe(true)
    expect(isGapBlock({ type: 'bulletList', content: [emptyItem, item] })).toBe(false)
    expect(isGapBlock({ type: 'taskList', content: [{ type: 'taskItem', attrs: { checked: false }, content: [p()] }] })).toBe(true)
    expect(isGapBlock({ type: 'taskList', content: [{ type: 'taskItem', attrs: { checked: true }, content: [p(text('done'))] }] })).toBe(false)
    expect(isGapBlock({ type: 'blockquote', content: [p(), p(text(' '))] })).toBe(true)
    expect(isGapBlock({ type: 'blockquote', content: [p(), picture] })).toBe(false)
  })
})

describe('which line breaks inside a block are gaps', () => {
  const flags = (...nodes: RichNode[]): string => gapInlines(nodes).map((gap) => (gap ? 'x' : '.')).join('')

  it('a single break between words stays', () => {
    expect(flags(text('a'), br, text('b'))).toBe('...')
    expect(flags(text('a'), br, text('b'), br, text('c'))).toBe('.....')
  })

  it('a run of breaks reads as one new line', () => {
    expect(flags(text('a'), br, br, br, text('b'))).toBe('..xx.')
    expect(flags(text('a'), br, text('  '), br, text('b'))).toBe('..xx.')
  })

  it('breaks and blank text before the first word and after the last are gaps', () => {
    expect(flags(br, br, text('a'))).toBe('xx.')
    expect(flags(text('a'), br, br)).toBe('.xx')
    expect(flags(text(' '), br, text('a'), br, text(' '))).toBe('xx.xx')
  })

  it('a space between two words is never a gap', () => {
    expect(flags(text('a'), text(' '), text('b'))).toBe('...')
  })

  it('everything in an empty block is a gap, and nothing gives nothing', () => {
    expect(flags(br, text(' '), br)).toBe('xxx')
    expect(flags()).toBe('')
  })

  it('does not change what it is given', () => {
    const nodes = [text('a'), br, br, text('b')]
    const before = JSON.stringify(nodes)
    gapInlines(nodes)
    expect(JSON.stringify(nodes)).toBe(before)
  })
})

describe('a note with a picture', () => {
  it('is found wherever the picture sits', () => {
    const doc = (...content: RichNode[]): RichDoc => ({ type: 'doc', content })
    expect(hasPicture(doc(p(text('words'))))).toBe(false)
    expect(hasPicture({ type: 'doc' })).toBe(false)
    expect(hasPicture(doc(p(text('words')), picture))).toBe(true)
    expect(hasPicture(doc({ type: 'blockquote', content: [p(), picture] }))).toBe(true)
  })
})

describe('how a picture and its words stand on a card', () => {
  const line = p(text('swept the low'))
  const snapshot: RichNode = { type: IMAGE_NODE, attrs: { attachmentId: 'a2', caption: '09:42:00 · ES1! 1,234.25' } }
  const log = p(text('09:43:10 — in on the retest'))
  const heading: RichNode = { type: 'heading', attrs: { level: 2 }, content: [text('Late morning')] }

  it('its words close under it, and what starts next stands apart', () => {
    expect(blockPlaces([line, picture, line, line, p(), p(), line])).toEqual(['', 'has-words', 'is-first-word', '', '', '', 'is-apart'])
    expect(blockPlaces([picture, line, picture, line])).toEqual(['has-words', 'is-first-word', 'is-apart has-words', 'is-first-word'])
    // The line after them is about neither, so the next picture stands apart from it too.
    expect(blockPlaces([picture, line, p(), line, picture])).toEqual(['has-words', 'is-first-word', '', 'is-apart', 'is-apart'])
  })

  it('pictures with nothing between them stand in one row, at one height', () => {
    expect(blockPlaces([picture, line, picture, picture, line])).toEqual(['has-words', 'is-first-word', 'is-apart has-words', 'is-apart has-words', 'is-first-word'])
    expect(blockPlaces([picture, line, picture, snapshot, snapshot])).toEqual(['has-words', 'is-first-word', 'is-apart', 'is-apart', 'is-apart'])
  })

  it('the empty line under a picture without words ends its row', () => {
    expect(blockPlaces([picture, p(), picture, line])).toEqual(['', 'is-row-end', 'is-apart has-words', 'is-first-word'])
    expect(blockPlaces([picture, p(), p(), line])).toEqual(['', 'is-row-end', '', 'is-apart'])
    // The empty line under one that has words is only that.
    expect(blockPlaces([picture, p(), line])).toEqual(['has-words', '', 'is-first-word'])
  })

  it('a card without words under a picture stands as ever: a log, a line above a chart, a row of charts', () => {
    for (const blocks of [[line, picture], [picture, picture, heading, line], [log, snapshot, log, snapshot, snapshot, log], [line, p(), line], [{ type: 'blockquote', content: [picture, line] }, line], []]) expect(blockPlaces(blocks).join('')).toBe('')
  })
})
