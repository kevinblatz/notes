/**
 * Lists of phrases by their first word. Whether one of them starts here is asked at every word of a day, and nearly always the answer
 * is no: only those that begin with this very word are looked at, in the list's own order.
 */
export type PhraseList = ReadonlyMap<string, ReadonlyArray<readonly string[]>>

export function phraseList(phrases: ReadonlyArray<readonly string[]>): PhraseList {
  const byFirst = new Map<string, Array<readonly string[]>>()
  for (const phrase of phrases) {
    const first = phrase[0]!
    const had = byFirst.get(first)
    if (had) had.push(phrase)
    else byFirst.set(first, [phrase])
  }
  return byFirst
}

/** How many words the first phrase of the list that stands at word `k` has, and none past `end`; 0 where none does. */
export function phraseAt(words: readonly string[], k: number, list: PhraseList, end = Number.POSITIVE_INFINITY): number {
  const word = words[k]
  const from = word === undefined ? undefined : list.get(word)
  return from?.find((phrase) => k + phrase.length <= end && phrase.every((part, step) => words[k + step] === part))?.length ?? 0
}
