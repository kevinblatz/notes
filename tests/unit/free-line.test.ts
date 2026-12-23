/** Which line a click between two blocks of the open note is for (editor/freeLine.ts): every place around a picture's sheet. */
import { describe, expect, it } from 'vitest'
import { lineFor } from '../../src/renderer/src/components/editor/freeLine'
import { pictureSets, type BlockKind } from '@shared/pictureWords'

const KINDS: Record<string, BlockKind> = { P: 'picture', S: 'snapshot', w: 'words', _: 'empty', H: 'alone' }
const kinds = (note: string): BlockKind[] => [...note].map((one) => KINDS[one]!)
/** The note after a click before block `index`, `|` the line his caret is on; null when the click is the editor's own. */
function after(note: string, index: number): string | null {
  const line = lineFor(kinds(note), index)
  if (!line) return null
  const put = line.at - line.add + 1
  const whole = line.add > 0 ? note.slice(0, put) + '_'.repeat(line.add) + note.slice(put) : note
  expect(whole[line.at]).toBe('_')
  return whole.slice(0, line.at) + '|' + whole.slice(line.at + 1)
}

describe('a click between the blocks', () => {
  it('above a chart that starts the note: a line above it', () => {
    expect(after('Pw', 0)).toBe('|Pw')
    expect(after('Sw', 0)).toBe('|Sw')
    expect(after('wPw', 0)).toBeNull()
  })

  it('under the words of a chart: a line of its own, an empty one between', () => {
    expect(after('PwPw', 2)).toBe('Pw_|Pw')
    expect(after('PwwwH', 4)).toBe('Pwww_|H')
    expect(after('Pw', 2)).toBe('Pw_|')
  })

  it('an empty line that is there already is used, and a second one is his', () => {
    expect(after('Pw_Pw', 3)).toBe('Pw_|Pw')
    expect(after('Pw_Pw', 2)).toBe('Pw_|Pw')
    expect(after('Pw__Pw', 3)).toBe('Pw_|Pw')
    expect(after('Pw_', 3)).toBe('Pw_|')
  })

  it('a chart with no words yet gets them first', () => {
    expect(after('P', 1)).toBe('P|')
    expect(after('P_', 2)).toBe('P|')
    expect(after('PP_Pw', 3)).toBe('PP|Pw')
  })

  it('where no sheet is near, the editor knows what to do', () => {
    expect(after('ww', 1)).toBeNull()
    expect(after('Pw_wP', 4)).toBeNull()
    expect(after('', 0)).toBeNull()
  })

  it('whatever the note: the line is on no sheet that has words, and what stood on a sheet still does', () => {
    let seed = 7
    const next = (n: number): number => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) % n
    for (let round = 0; round < 4000; round++) {
      const note = Array.from({ length: 1 + next(9) }, () => 'PPwww__HS'[next(9)]).join('')
      const index = next(note.length + 1)
      const line = lineFor(kinds(note), index)
      if (!line) continue
      const put = line.at - line.add + 1
      const whole = line.add > 0 ? note.slice(0, put) + '_'.repeat(line.add) + note.slice(put) : note
      const wordsOf = (all: string): string => pictureSets(kinds(all)).map((set) => `${set.pictures.length}:${set.words.length}`).join(' ')
      // What he types there: a line of words where the caret is.
      const typed = whole.slice(0, line.at) + 'w' + whole.slice(line.at + 1)
      const set = pictureSets(kinds(typed)).find(({ words }) => words.includes(line.at))
      if (set) expect(set.words[0], `${note} at ${index}: ${typed}`).toBe(line.at)
      expect(wordsOf(whole).split(' ').length).toBe(wordsOf(note).split(' ').length)
      if (!set) expect(wordsOf(typed), `${note} at ${index}`).toBe(wordsOf(note))
    }
  })
})
