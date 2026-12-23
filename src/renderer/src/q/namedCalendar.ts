/**
 * Eval | Funded, as his words name them (docs/Q.md "Eval and Funded"). Q reads both calendars; when
 * a question or a trade he logs names one, that one is meant. Getting funded is no calendar: "I
 * want to get funded", "when I'm funded".
 */
import type { Book } from '@shared/trades/types'
import { BOOKS } from '@shared/trades/book'

const NAME = String.raw`(?:evals?|evaluations?|funded)`
const JOIN = String.raw`\s*(?:and|or|vs\.?|versus|than|with|against|&|,)\s+(?:(?:on|in|my|the)\s+)*`
/** "on funded", "in my eval", "my evals". */
const PLACED = String.raw`\b(?:(?:on|in|from|for|across)\s+(?:(?:my|the|both|all|our)\s+){0,2}|(?:my|our|both)\s+)`
const NOUN = String.raw`(?:trading\s+)?(?:calendars?|accounts?|side)`
/** What else he asks of one: "funded trades", "eval stats". */
const ASKED = String.raw`(?:trades?|trading|stats?|results?|numbers|days?|weeks?|months?|win\s?rate|performance|profits?|p&?l|pnl)`

const named = new RegExp(`${PLACED}(${NAME})\\b|\\b(${NAME})\\s+(?:${NOUN}|${ASKED})\\b|\\b(${NAME})(?=${JOIN}${NAME}\\b)|(?<=\\b${NAME}${JOIN})(${NAME})\\b`, 'gi')

const bookNamed = (word: string): Book => (word.toLowerCase() === 'funded' ? 'funded' : 'eval')

/** The calendars a question names, Eval first: none, one, or both. */
export function calendarsNamed(text: string): Book[] {
  const found = new Set<Book>()
  for (const match of text.matchAll(named)) found.add(bookNamed(match.slice(1).find((word) => word !== undefined)!))
  return BOOKS.filter((book) => found.has(book))
}

const words = new RegExp(`\\b${NAME}\\b`, 'gi')
/** Before "funded", words about becoming or being funded: "gets me funded", "still not funded", "when I'm funded". */
const BECOMING = /(?:\b(?:get|gets|getting|got|be|been|being|become|becoming|am|is|are|was|were|not|yet|once|until|till)|['’]m|\bim)\s+(?:(?:me|us|fully|finally|already|still|not)\s+){0,2}$/i

/** The one calendar the words of a trade he logs name, anywhere in them; null for neither, or both. */
export function calendarSaid(text: string): Book | null {
  const found = new Set<Book>()
  for (const match of text.matchAll(words)) {
    const book = bookNamed(match[0])
    if (book === 'funded' && BECOMING.test(text.slice(0, match.index))) continue
    found.add(book)
  }
  return found.size === 1 ? [...found][0]! : null
}

const phrase = new RegExp(`\\s*(?:${PLACED}|\\b)${NAME}(?:${JOIN}${NAME})*(?:\\s+${NOUN})?\\b`, 'gi')

/** A question without the calendar it names, for the answers that read every other word of it ("before 10 AM on my eval"). */
export function withoutCalendar(text: string): string {
  return text.replace(phrase, ' ').replace(/\s+/g, ' ').replace(/\s+([?.!,])/g, '$1').trim()
}

/** Each calendar's own answer to it, under its name when it has one; '' when none has an answer. */
export const answersOf = <Part extends { name: string }>(each: readonly Part[], answer: (part: Part) => string, between = '\n'): string =>
  each
    .map((part) => ({ name: part.name, text: answer(part) }))
    .filter((part) => part.text)
    .map((part) => (part.name ? `${part.name} · ${part.text}` : part.text))
    .join(between)
