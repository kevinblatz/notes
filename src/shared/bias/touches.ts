/**
 * What a story about each subject usually bears on, in plain words, for the line under an opened
 * headline. These are the well-known links between a subject and the markets (the Fed and yields,
 * oil and energy stocks), written once here by hand. They say where to look, never which way it
 * goes: nothing here reads the story or judges whether it is good or bad for the index.
 */
import type { Headline, NewsSection } from './types'

/** What each section is called on the page. */
export const SECTION_NAMES: Readonly<Record<NewsSection, string>> = {
  markets: 'Markets',
  stocks: 'Stocks',
  world: 'World',
  tech: 'Tech',
  energy: 'Energy'
}

/** By the subject a headline is tagged with. */
export const TOUCHES: Readonly<Record<string, string>> = {
  Fed: 'Rate expectations. Treasury yields and the dollar react first, then ES and NQ; NQ is usually the more sensitive of the two to rates.',
  Inflation: 'Rate expectations, through yields and the dollar. A number away from its forecast moves ES and NQ within seconds of the release.',
  Jobs: 'The growth and rate outlook: yields, the dollar, ES and NQ. The monthly jobs report is among the biggest scheduled movers.',
  Geopolitics: 'Risk appetite. Oil, gold, the dollar and Treasuries tend to react first; the index futures follow the size of the shock.',
  Trade: 'Companies that import, export or sell abroad, chip makers among them. The dollar and the index futures react to the headline.',
  Growth: 'The growth outlook: cyclical stocks, yields and the dollar.',
  Rates: 'Yields are what stocks are priced against: a sharp move in the 10-year usually shows in NQ first.',
  Oil: 'Crude (CL) and energy stocks directly; inflation expectations and yields at one remove.',
  Washington: 'Policy risk: taxes, spending, tariffs, regulation. The market moves when a headline changes what was expected.',
  Stocks: 'The indexes themselves: ES and NQ directly.',
  'Big tech': 'One of the largest weights in both the S&P 500 and the Nasdaq-100, so MES and MNQ both feel it, MNQ more.',
  Earnings: 'The company and its peers. A very large company can move the whole index after the close or before the open.',
  AI: 'The AI trade: chip makers and the big cloud companies, which weigh more in the Nasdaq than in the S&P.',
  Chips: 'Semiconductor stocks, a heavy part of the Nasdaq-100.',
  Quantum: 'Quantum-computing stocks, and where it is about breaking encryption, security companies and crypto. Rarely the index.',
  Cyber: 'The company named and security stocks. Rarely the index.',
  Crypto: 'Crypto itself and the stocks tied to it. It often moves with risk appetite in the Nasdaq.',
  Movers: 'The stock named and its peers. The index only when the company is a large one.',
  Deals: 'The companies in the deal and their sector.',
  Data: 'A figure against its forecast: the surprise is what moves yields, the dollar and the index futures.'
}

/** For a story no subject was named for: by where it is filed. Markets has none: a market story without a subject touches nothing in particular. */
const BY_SECTION: Readonly<Partial<Record<NewsSection, string>>> = {
  stocks: 'The stock named and its peers. The index only when the company is a large one.',
  world: 'Overseas news reaches US index futures through risk appetite, the dollar and oil, when it is big enough to.',
  tech: 'The companies named and their sector; the Nasdaq when they are large.',
  energy: 'Energy prices and energy stocks.'
}

/** The lines for a headline: one for each of its subjects, or one for where it is filed when it has none. */
export function touchesOf(headline: Pick<Headline, 'tags' | 'sections'>): Array<{ about: string; text: string }> {
  const lines: Array<{ about: string; text: string }> = []
  for (const tag of headline.tags) {
    const text = TOUCHES[tag]
    if (text && !lines.some((line) => line.text === text)) lines.push({ about: tag, text })
  }
  if (lines.length > 0) return lines
  for (const section of headline.sections) {
    const text = BY_SECTION[section]
    if (text) return [{ about: SECTION_NAMES[section], text }]
  }
  return []
}
