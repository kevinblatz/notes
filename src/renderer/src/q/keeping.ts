/**
 * "Tell me what I keep missing" (Q settings → Reminders): whether he wants it, and what he was told and when.
 *
 * It has a key of its own and is no choice in Q's memory (saved.ts). That memory goes to his other computer whole, and a
 * version that does not know a choice in it leaves it out when it writes: with 1.1.0 on one of the two they would send
 * it to each other for ever, one with the choice and one without. So this is each computer's own, like Q's voice; the
 * notes file and every backup have it (@shared/pageStore.ts).
 */
import { isDayKey } from '@shared/trades/time'
import type { SaidOf } from './ask/keeps'

const KEY = 'tn.q.keeps.1'
export interface Keeping {
  on: boolean
  said: SaidOf
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
/** On until he switches it off; what cannot be read counts as never said. */
export function keeping(): Keeping {
  let raw: unknown
  try {
    raw = JSON.parse(localStorage.getItem(KEY) ?? 'null')
  } catch {
    // As if nothing were kept.
  }
  if (!isObject(raw)) return { on: true, said: {} }
  const said = Object.entries(isObject(raw.said) ? raw.said : {}).flatMap(([id, told]) => (isObject(told) && isDayKey(told.day) && Number.isSafeInteger(told.at) ? [[id, { day: told.day, at: told.at as number }] as const] : []))
  return { on: raw.on !== false, said: Object.fromEntries(said) }
}
/** False: there is no room for it. */
export function keep(change: Partial<Keeping>): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...keeping(), ...change }))
    return true
  } catch {
    return false
  }
}
