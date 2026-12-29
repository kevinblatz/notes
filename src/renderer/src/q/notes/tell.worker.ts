/**
 * One day of his notes read off the window's paint (tellDay.ts): the day in, what it tells out. It has word lists of
 * its own, the window's being out of its reach. Built by the app's own bundler as a module worker; nothing else lives here.
 */
import { Dictionary, parseWordListPart } from '@shared/dictionary'
import { addSpellingExtras, Speller } from '@shared/spelling'
import english from '@shared/words/en-US.txt?raw'
import trading from '@shared/words/trading-en.txt?raw'
import { tellDay } from './tellDay'
import type { DayAsked } from './told'

interface Scope {
  addEventListener(type: 'message', listener: (event: MessageEvent<DayAsked>) => void): void
  postMessage(message: unknown): void
}
const scope = globalThis as unknown as Scope

let dictionary: Dictionary | null = null
let speller: { words: string; is: Speller } | null = null
/** The window's own checker: the same lists, and the words he added. */
function spellerWith(words: readonly string[]): Speller {
  if (!dictionary) {
    dictionary = new Dictionary()
    for (const list of [english, trading]) parseWordListPart(list, dictionary, 60)
    addSpellingExtras(dictionary)
  }
  const key = words.join('\n')
  if (speller?.words !== key) speller = { words: key, is: new Speller(dictionary, words) }
  return speller.is
}

scope.addEventListener('message', ({ data: { day, lines, pointed, words, ...journal } }) => {
  try {
    const speller = spellerWith(words)
    scope.postMessage({ day, told: tellDay(day, lines, { ...journal, context: { ...journal.context, speller }, speller }, pointed) })
  } catch (error) {
    scope.postMessage({ day, problem: error instanceof Error ? (error.stack ?? error.message) : String(error) })
  }
})
