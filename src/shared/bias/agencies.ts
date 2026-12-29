/**
 * The number from the office that publishes it: a second source for a release the wire has not
 * carried. The Bureau of Economic Analysis (GDP, income, spending) and the Census Bureau (retail
 * sales, durable goods, new home sales) each keep a public page for machines with the sentence of
 * their latest releases in it. Only plain sentences are read, and only the headline number: what
 * is not written there (core figures, the forecast) is not made up.
 *
 * The Labor Department's pages (CPI, PPI, jobs) refuse such requests, so for those there is the
 * wire alone. The Fed's decision is read from its own statement (see `fed.ts`).
 */
import { MINUTE_MS } from './clock'
import { parseFeed, type FeedItem } from './news'
import { figureOf } from './results'
import type { EconEvent, ReleaseFigure } from './types'

interface Reader {
  /** The calendar's titles it answers, and those that only look like it. */
  event: RegExp
  not?: RegExp
  /** The entry it is in, by its title. */
  entry: RegExp
  /** The figure's name as a wire would write it, and the figure in the entry's text; null when it is not there. */
  name: string
  read: (text: string) => string | null
}

export interface AgencyDef {
  key: string
  label: string
  url: string
  readers: readonly Reader[]
}

/** "increased ... 4.3 percent" as "4.3%", "decreased ... 0.2 percent" as "−0.2%". */
const moved = (pattern: RegExp) => (text: string): string | null => {
  const found = pattern.exec(text)
  return found ? `${/^(decreased|fell|declined)$/i.test(found[1]!) && Number(found[2]) !== 0 ? '−' : ''}${found[2]!}%` : null
}
/** The Census page ends each entry with its latest months: "November 2026: +0.2* % Change". The first is the new one. */
const change = (text: string): string | null => {
  const found = /: ?([+-]?)(\d+(?:\.\d+)?)[*°]{0,2} ?% Change(?! in)/.exec(text)
  return found ? `${found[1] === '-' && Number(found[2]) !== 0 ? '−' : ''}${found[2]!}%` : null
}
/** "a seasonally adjusted annual rate of 701,000" as "701K". */
const thousands = (text: string): string | null => {
  const found = /annual rate of (\d{1,3}(?:,\d{3})+)/i.exec(text)
  return found ? `${Math.round(Number(found[1]!.replace(/,/g, '')) / 1000)}K` : null
}

const MONEY = String.raw`\$[\d.,]+ (?:million|billion|trillion)`

export const AGENCIES: readonly AgencyDef[] = [
  {
    key: 'bea',
    label: 'BEA',
    url: 'https://apps.bea.gov/rss/rss.xml',
    readers: [
      { event: /\bgdp q\/q\b/i, entry: /^GDP\b/i, name: 'US GDP QoQ', read: moved(/real (?:gross domestic product \(GDP\)|GDP) (increased|decreased) at an annual rate of ([\d.]+) percent/i) },
      { event: /\bpersonal income\b/i, entry: /^personal income and outlays\b/i, name: 'US Personal Income MoM', read: moved(new RegExp(`personal income (increased|decreased) ${MONEY} \\(([\\d.]+) percent`, 'i')) },
      {
        event: /\bpersonal spending\b/i,
        entry: /^personal income and outlays\b/i,
        name: 'US Personal Spending MoM',
        read: moved(new RegExp(`personal consumption expenditures \\(PCE\\) (increased|decreased) ${MONEY} \\(([\\d.]+) percent`, 'i'))
      }
    ]
  },
  {
    key: 'census',
    label: 'Census Bureau',
    url: 'https://www.census.gov/economic-indicators/indicator.xml',
    readers: [
      { event: /\bretail sales m\/m\b/i, not: /\bcore\b/i, entry: /^advance monthly sales for retail\b/i, name: 'US Retail Sales MoM', read: change },
      { event: /\bdurable goods orders m\/m\b/i, not: /\bcore\b/i, entry: /^advance monthly manufacturers\b/i, name: 'US Durable Goods Orders MoM', read: change },
      { event: /\bnew home sales\b/i, entry: /^new home sales\b/i, name: 'US New Home Sales', read: thousands }
    ]
  }
]

const reads = (reader: Reader, event: Pick<EconEvent, 'title' | 'country'>): boolean => event.country === 'USD' && reader.event.test(event.title) && !reader.not?.test(event.title)

/** The wire has the first minute of a release to itself; after that the office's own page is looked at, for as long as the release is new. */
const ASK_FROM_MS = 45_000
const ASK_UNTIL_MS = 20 * MINUTE_MS

/** Whether an agency has something to answer now: one of its releases is out and no source has given the figure. */
export function agencyWanted(agency: AgencyDef, events: readonly EconEvent[], known: (event: EconEvent) => boolean, now: number): boolean {
  return events.some((event) => now >= event.at + ASK_FROM_MS && now <= event.at + ASK_UNTIL_MS && agency.readers.some((reader) => reads(reader, event)) && !known(event))
}

/** The figures on an agency's page. */
export function agencyFigures(agency: AgencyDef, page: string): ReleaseFigure[] {
  const found: ReleaseFigure[] = []
  const seen = new Set<string>()
  const textOf = (item: FeedItem): string => `${item.summary}\n${item.body ?? ''}`
  for (const item of parseFeed(page)) {
    for (const reader of agency.readers) {
      if (seen.has(reader.name) || !reader.entry.test(item.title)) continue
      const actual = reader.read(textOf(item))
      if (actual === null) continue
      // The page lists its newest first: an older month's entry is not a second answer.
      seen.add(reader.name)
      found.push({ name: reader.name, actual, forecast: '', previous: '', revised: '', at: item.at, source: agency.label })
    }
  }
  return found
}

/**
 * The agencies' figures of a release's minutes that no wire line gives, each with what the calendar
 * expected of it.
 */
export function agencyLines(figures: readonly ReleaseFigure[], events: readonly EconEvent[], wire: readonly ReleaseFigure[], from: number, to: number): ReleaseFigure[] {
  const lines: ReleaseFigure[] = []
  for (const figure of figures) {
    if (figure.at < from || figure.at > to) continue
    const event = events.find((item) => figureOf(item, [figure]) !== null)
    if (!event || figureOf(event, wire)) continue
    lines.push({ ...figure, forecast: event.forecast.replace(/^-/, '−'), previous: event.previous.replace(/^-/, '−') })
  }
  return lines
}
