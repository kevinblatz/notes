/**
 * Who may say "so far", "best", "worst", "works better" and "too close to call": q/findings/level.ts,
 * which knows whether his trades allow it, and nobody else. Every string of the app is read here the
 * way the compiler reads it. One that holds such a word anywhere else must stand on the list below,
 * with the reason it claims nothing of how he trades. Inside Q the words that rank ("highest",
 * "weakest") count as well.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { parseSync } from 'vite'
import { describe, expect, it } from 'vitest'

const ROOT = resolve(__dirname, '../..')
const Q = 'src/renderer/src/q/'
const LEVEL = Q + 'findings/level.ts'

const VERDICT = /\b(?:so far|best|worst|too close to call|better than|(?:works?|working|worked|does|do|did|doing) better)\b/i
const RANKS = /\b(?:highest|lowest|strongest|weakest|biggest|largest)\b/i

/** Words of his that Q looks for in what he writes: none of them is ever shown. */
const READS = [
  ...['account.ts', 'howItEnded.ts', 'listHead.ts', 'pass.ts', 'shortWay.ts', 'signs.ts', 'whose.ts', 'fib.ts'].map((file) => 'src/shared/reading/' + file),
  'src/shared/trades/dayreader/ways.ts',
  'src/shared/trades/reader/lexicon.ts',
  'src/shared/wordFixes.ts',
  ...['read.ts', 'want.ts', 'when.ts', 'words.ts'].map((file) => Q + 'ask/' + file)
]
/** What he asked for, as the code names it (q/ask/types.ts): the word by itself, and never a sentence. */
const NAMED = /^(?:best|worst|biggest)$/
/** Lessons on the market and on how to study it: the same for everyone. */
const LESSONS = ['fieldwork.ts', 'linksAuction.ts', 'linksFlow.ts', 'simply.ts'].map((file) => Q + 'learn/' + file)
/** Everything else that holds such a word: how the string starts, and why it is no verdict. */
const FACTS: Record<string, Array<readonly [start: string, why: string]>> = {
  'src/main/snapshot.ts': [['best', 'how finely a picture is made smaller']],
  'src/renderer/src/q/ask/slots.ts': [['(?:red|green|losing', 'words of his that Q looks for: how the day before went']],
  'src/shared/bias/read.ts': [
    ['Week so far', 'the market’s week up to now'],
    ['Today so far', 'the market’s day up to now']
  ],
  'src/shared/trades/similar.ts': [['so far', 'the money of a trade, not every account in yet']],
  'src/renderer/src/trades/entry/Numbers.tsx': [['so far', 'the money of a trade, not every account in yet']],
  'src/renderer/src/trades/entry/model.ts': [['so far', 'the money of a trade, not every account in yet']],
  'src/renderer/src/trades/facts/model.ts': [['so far', 'the money of a trade, not every account in yet']],
  'src/renderer/src/trades/legs/model.ts': [['so far', 'the money of a trade, not every account in yet']],
  'src/renderer/src/trades/entry/Tags.tsx': [['The trade that shows this setup best', 'the example he picked himself']],
  'src/renderer/src/trades/stats/Charts.tsx': [['Fall: how far the running total sat under its best', 'where the running total stood']],
  [Q + 'insights/patterns.ts']: [['Biggest day', 'one day, and what it made']],
  [Q + 'insights/scenarioModel.ts']: [['Largest closed intraday drawdown', 'a size of a fall']],
  [Q + 'insights/Scenarios.tsx']: [
    ['Largest intraday drawdown', 'a size of a fall'],
    ['Drawdown uses the decline', 'how the fall is measured']
  ],
  [Q + 'scenarios/Results.tsx']: [
    ['Largest drop at day close', 'a size of a fall'],
    ['Entry and exit times follow Chicago', 'how the fall is measured']
  ],
  [Q + 'scenarios/Scenarios.tsx']: [['Skip weakest', 'a rule of What if: picked on older days, tried on the days after them']]
}

/** The strings of a file that can reach the screen, or a model: literals, JSX text and the fixed parts of templates. */
function stringsOf(file: string, text: string): string[] {
  const strings: string[] = []
  const see = (node: unknown): void => {
    if (Array.isArray(node)) return node.forEach(see)
    if (!node || typeof node !== 'object') return
    const { type = '', value } = node as { type?: string; value?: unknown }
    // Types are gone once it runs; what stands around an `as` or a `!` is not.
    if (/^TS(?!As|NonNull|Satisfies|TypeAssertion|Instantiation|Enum|Module|Export|Parameter)/.test(type)) return
    const said = type === 'Literal' || type === 'JSXText' ? value : type === 'TemplateElement' ? (value as { cooked?: string | null }).cooked : null
    if (typeof said === 'string') strings.push(said.trim().replace(/\s+/g, ' '))
    for (const [key, part] of Object.entries(node)) if (key !== 'type') see(part)
  }
  const { program, errors } = parseSync(file, text)
  expect(errors, file).toEqual([])
  see(program.body)
  return strings
}

/** Every string of the app with such a word, by file. */
function verdicts(): Map<string, string[]> {
  const found = new Map<string, string[]>()
  for (const path of readdirSync(join(ROOT, 'src'), { recursive: true, encoding: 'utf8' })) {
    if (!/\.tsx?$/.test(path)) continue
    const file = 'src/' + path.replaceAll('\\', '/')
    const text = readFileSync(join(ROOT, file), 'utf8')
    const says = (string: string): boolean => VERDICT.test(string) || (file.startsWith(Q) && RANKS.test(string))
    // Most files need no reading: no such word stands in them, not even in a comment.
    const strings = says(text) ? stringsOf(file, text).filter(says) : []
    if (strings.length) found.set(file, strings)
  }
  return found
}

describe('words that say one part of his trading is better than another', () => {
  it('the scan reads what the eye reads: strings, text and templates, no names, notes or types', () => {
    const code = `
      // The best hour is never said.
      type Side = 'best' | 'worst'
      const best = (worst: 'best'): Side => worst as 'worst'
      const a = "Your best is Friday."
      const b = \`\${a} works better.\`
      const C = () => <p title="So far,">Too close {a} to call. <b>Worst was</b></p>`
    expect(stringsOf('x.tsx', code).filter((string) => VERDICT.test(string))).toEqual(['Your best is Friday.', 'works better.', 'So far,', 'Worst was'])
  })

  it('come from q/findings/level.ts alone, or are listed here as a fact', () => {
    const found = verdicts()
    expect(found.get(LEVEL)).toEqual(expect.arrayContaining(['Too close to call.', 'Best was', 'Worst was']))
    const listed = (file: string, string: string): boolean => (file.startsWith(Q + 'ask/') && NAMED.test(string)) || READS.includes(file) || LESSONS.includes(file) || (FACTS[file] ?? []).some(([start]) => string.startsWith(start))
    const unlisted = [...found].flatMap(([file, strings]) => (file === LEVEL ? [] : strings.filter((string) => !listed(file, string)).map((string) => `${file}: ${string.slice(0, 120)}`)))
    expect(unlisted, 'Say it with q/findings/level.ts (verdict, leader, soFar, bestWas, worstWas). If it is a fact and no verdict, list it in this test with the reason.').toEqual([])
    // And the list holds nothing that is gone.
    const gone = [
      ...[...READS, ...LESSONS].filter((file) => !found.has(file)),
      ...Object.entries(FACTS).flatMap(([file, facts]) => facts.filter(([start]) => !found.get(file)?.some((string) => string.startsWith(start))).map(([start]) => `${file}: ${start}`))
    ]
    expect(gone, 'Take these off the list: the app no longer says them.').toEqual([])
  })
})
