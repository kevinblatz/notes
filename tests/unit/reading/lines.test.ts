/**
 * The invented lines (lines.ts) through the app's own doors: what is kept, what is not, what the
 * next import may fill, and their twins (twins.ts).
 *
 * What the app does not read yet waits for its package, and must keep failing until it comes: a
 * line that starts to hold fails here until its `waits` is taken off. So a gain is written down the
 * day it is made, and cannot slip away again.
 */
import { describe, expect, it } from 'vitest'
import { fits, fullLineOf, importFills, lineOf, read as readAt, withPass, type Door, type Reading } from './doors'
import { LINES, type Line } from './lines'
import { TWINS, twinBreaks, twinsOf } from './twins'

/** What a door keeps of a line, a setup he passed on with what his words say of it. */
const read = (text: string, door: Door): Reading => {
  const reading = readAt(text, door)
  return { ...reading, kept: reading.kept.map(withPass) }
}

/** A setup he passed on has no Out, no result and no size, whatever else is known of it. */
const NOT_ON_A_PASS = ['size', 'out', 'result', 'points', 'r', 'dollars', 'to', 'trades']

/** Everything about this line's reading that is not as it must be. */
function wrongs(line: Line, reading: Reading): string[] {
  const out: string[] = []
  const kept = reading.kept.filter((one) => one.as !== 'words')
  const told = kept.map((one) => lineOf(one).replaceAll('?', ''))
  if (line.keeps && !(told.length === line.keeps.length && line.keeps.every((pattern, index) => fits(pattern, told[index]!)))) out.push(`keeps [${told.join(' + ')}], not [${line.keeps.join(' + ')}]`)
  for (const one of kept) {
    if (one.as === 'passed') for (const name of NOT_ON_A_PASS) if (one.values[name] !== undefined) out.push(`a setup he passed on has ${name} ${one.values[name]}`)
    const filled = importFills(one)
    if (one.as === 'passed' && filled) out.push('the next import fills a setup he passed on')
    if (one.as === 'took' && !filled && one.values.side !== undefined && one.values.date === undefined) out.push('the next import does not fill his trade')
  }
  const seen = reading.market.filter((key) => !key.endsWith(')'))
  if (line.reads?.length === 0 && seen.length) out.push(`reads ${seen.join(', ')}, not nothing`)
  for (const key of line.reads ?? []) if (!seen.includes(key)) out.push(`does not read ${key}`)
  if (line.day && [...reading.day].sort().join(', ') !== [...line.day].sort().join(', ')) out.push(`the day has [${reading.day.join(', ')}], not [${line.day.join(', ')}]`)
  const all = [...reading.kept.map(fullLineOf), ...seen, ...reading.day].join(' | ')
  for (const word of line.has ?? []) if (!all.includes(word)) out.push(`no “${word}” in ${all}`)
  for (const word of line.never ?? []) if (all.includes(word)) out.push(`“${word}” in ${all}`)
  return out
}

describe('his lines, as the app keeps them', () => {
  for (const line of LINES) {
    it(`${line.waits ? `(waits for ${line.waits}) ` : ''}${line.shows}: ${line.text.replaceAll('\n', ' / ')}`, () => {
      const wrong = wrongs(line, read(line.text, line.door))
      if (line.waits) expect(wrong, `It holds now. Take \`waits: '${line.waits}'\` off this line in lines.ts, so that nothing can break it again.`).not.toEqual([])
      else expect(wrong).toEqual([])
    })
  }
})

describe('their twins', () => {
  for (const line of LINES.filter((one) => !one.waits)) {
    const base = read(line.text, line.door)
    const twins = twinsOf(line.text, base)
    it(`${line.shows}: ${twins.map((twin) => twin.kind).join(', ') || 'none'}`, () => {
      const open = line.twins ?? {}
      const broken = twins.map((twin) => ({ ...twin, breaks: twinBreaks(twin.kind, base, read(twin.text, line.door)) }))
      expect(broken.filter((twin) => twin.breaks.length && !open[twin.kind]).map((twin) => `${TWINS[twin.kind]} «${twin.text}» ${twin.breaks.join('; ')}`)).toEqual([])
      expect(Object.keys(open).filter((kind) => !broken.some((twin) => twin.kind === kind && twin.breaks.length)), 'These twins hold now. Take them off `twins` in lines.ts.').toEqual([])
    })
  }

  it('every kind of twin has lines to stand on', () => {
    const count = new Map<string, number>()
    for (const line of LINES.filter((one) => !one.waits)) for (const twin of twinsOf(line.text, read(line.text, line.door))) count.set(twin.kind, (count.get(twin.kind) ?? 0) + 1)
    expect(Object.keys(TWINS).filter((kind) => !count.get(kind))).toEqual([])
  })
})
