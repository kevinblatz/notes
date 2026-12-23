const LETTER = /[\p{L}\p{N}_]/u

/**
 * Whether `long` has everything `short` says, word for word: "1 contract" is not in "11 contracts",
 * and "risk 1" is not in "risk 1.5".
 */
export function holds(long: string, short: string): boolean {
  const text = short.trim()
  if (text === '') return true
  const joins = (left: string, right: string): boolean =>
    (LETTER.test(left.at(-1) ?? '') && LETTER.test(right[0] ?? '')) || (/\d$/.test(left) && /^[.,:]\d/.test(right)) || (/\d[.,:]$/.test(left) && /^\d/.test(right))
  for (let at = long.indexOf(text); at >= 0; at = long.indexOf(text, at + 1)) {
    if (!joins(long.slice(Math.max(0, at - 2), at), text) && !joins(text, long.slice(at + text.length, at + text.length + 2))) return true
  }
  return false
}
