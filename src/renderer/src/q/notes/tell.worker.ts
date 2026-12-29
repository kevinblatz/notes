/**
 * One day of notes read off the window's paint (tellDay.ts): the day in, what it tells out. And why trades of the journal
 * were let go (reading/reason.ts). It has word lists of its own, the window's being out of its reach. Built by the app's
 * own bundler as a module worker; nothing else lives here.
 */
import { Dictionary, parseWordListPart } from '@shared/dictionary'
import { reasonIn } from '@shared/reading/reason'
import { addSpellingExtras, Speller } from '@shared/spelling'
import english from '@shared/words/en-US.txt?raw'
import trading from '@shared/words/trading-en.txt?raw'
import { tellDay } from './tellDay'
import type { DayAsked, ReasonsAsked } from './told'

interface Scope {
  addEventListener(type: 'message', listener: (event: MessageEvent<DayAsked | ReasonsAsked>) => void): void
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

function dayOf({ day, lines, pointed, words, ...journal }: DayAsked): ReturnType<typeof tellDay> {
  const speller = spellerWith(words)
  return tellDay(day, lines, { ...journal, context: { ...journal.context, speller }, speller }, pointed)
}

scope.addEventListener('message', ({ data }) => {
  try {
    scope.postMessage({ found: 'reasons' in data ? data.reasons.map(reasonIn) : dayOf(data) })
  } catch (error) {
    scope.postMessage({ problem: error instanceof Error ? (error.stack ?? error.message) : String(error) })
  }
})
