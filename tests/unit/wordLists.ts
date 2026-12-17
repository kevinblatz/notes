import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type { Dictionary } from '@shared/dictionary'
import { buildDictionary } from '@shared/spelling'

/**
 * The word lists the window loads (src/renderer/src/lib/spelling.ts), read the same way here,
 * so the app and the tests always know the same words.
 */
export const ENGLISH_LIST = readFileSync(resolve(__dirname, '../../src/shared/words/en-US.txt'), 'utf8')
export const TRADING_LIST = readFileSync(resolve(__dirname, '../../src/shared/words/trading-en.txt'), 'utf8')

/** The dictionary the app builds from them. */
export function appDictionary(): Dictionary {
  return buildDictionary(ENGLISH_LIST, TRADING_LIST)
}
