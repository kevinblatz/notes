/**
 * The minus of a money figure: the true minus sign, joined to the dollars after it. A line may
 * break between the minus and the dollar sign, and a minus left at the end of one line with "$250"
 * on the next reads as a gain; the invisible character between them (U+2060) is one no line can
 * break at.
 *
 *   JOINED_MINUS   what every writer of money puts before the dollars (similar.ts `moneyText`,
 *                  format.ts `amount`)
 *   plainMinus     the same text without the invisible character, letter for letter as long: for the
 *                  readers of his words, when he pastes a figure of the app's into them
 */
export const MINUS = '−'
export const JOINED_MINUS = `${MINUS}\u2060`

/** A pasted figure as he would have typed it; every other character keeps its place. */
export const plainMinus = (text: string): string => (text.includes(JOINED_MINUS) ? text.replaceAll(JOINED_MINUS, ` ${MINUS}`) : text)
