import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { BANNER_GROUND, BANNER_MINUTES, BANNER_TEXT, BANNER_TITLE, BANNER_WINDOW_TITLE, bannerDue, nextBannerAt } from '../../src/shared/dailyBanner'
import { THEMES } from '../../src/shared/preferences'

const MINUTE = 60_000
const HOUR = 60 * MINUTE

/** A reading of the Chicago clock that owes nothing to the app's own (src/shared/bias/clock.ts). */
const reader = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Chicago',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23'
})

function chicago(ms: number): { day: string; minutes: number; seconds: number } {
  const parts: Record<string, string> = {}
  for (const part of reader.formatToParts(ms)) parts[part.type] = part.value
  return { day: `${parts.year}-${parts.month}-${parts.day}`, minutes: Number(parts.hour) * 60 + Number(parts.minute), seconds: Number(parts.second) }
}

function dayAfter(day: string): string {
  const [year, month, date] = day.split('-').map(Number)
  return new Date(Date.UTC(year!, month! - 1, date! + 1)).toISOString().slice(0, 10)
}

describe('the words', () => {
  it('are his, with nothing added', () => {
    expect(BANNER_TITLE).toBe('If you’re not patient, you’ll never make it.')
    expect(BANNER_TEXT).toBe('Read your rules. Take a breath.')
  })

  it('never say "everyday": that is how often it comes, not what it says', () => {
    expect(`${BANNER_TITLE} ${BANNER_TEXT}`.toLowerCase()).not.toMatch(/every\s*day|daily/)
  })

  it('come at 8:30 in the morning', () => {
    expect(BANNER_MINUTES).toBe(510)
  })
})

describe('when the banner is due', () => {
  // Thursday December 10, 2026. Chicago is six hours behind UTC in winter.
  const at830 = Date.UTC(2026, 11, 10, 14, 30, 0, 0)

  it('is from 8:30:00 AM Chicago, not a millisecond before', () => {
    expect(bannerDue(at830 - 1, null)).toBeNull()
    expect(bannerDue(at830, null)).toBe('2026-12-10')
    expect(bannerDue(at830 + 1, null)).toBe('2026-12-10')
  })

  it('stays due all day until its X is clicked: a late start still gets it', () => {
    expect(bannerDue(at830 + 2 * HOUR, null)).toBe('2026-12-10')
    // 11:59:59 PM that evening.
    expect(bannerDue(Date.UTC(2026, 11, 11, 5, 59, 59), null)).toBe('2026-12-10')
    // Midnight: a new day, whose banner comes at 8:30.
    expect(bannerDue(Date.UTC(2026, 11, 11, 6, 0, 0), null)).toBeNull()
    expect(bannerDue(Date.UTC(2026, 11, 11, 14, 29, 59), null)).toBeNull()
    expect(bannerDue(Date.UTC(2026, 11, 11, 14, 30, 0), null)).toBe('2026-12-11')
  })

  it('is over for the day once that day is closed, and back the next day', () => {
    expect(bannerDue(at830, '2026-12-10')).toBeNull()
    expect(bannerDue(at830 + 9 * HOUR, '2026-12-10')).toBeNull()
    expect(bannerDue(at830 + 24 * HOUR, '2026-12-10')).toBe('2026-12-11')
    // Yesterday's banner was closed this morning before 8:30: today's still comes.
    expect(bannerDue(at830, '2026-12-09')).toBe('2026-12-10')
  })

  it('does not go quiet because a later day was once closed (a clock that was set wrong, then right)', () => {
    expect(bannerDue(at830, '2027-03-01')).toBe('2026-12-10')
  })

  it('goes by the Chicago day and hour in summer too, an hour earlier in UTC', () => {
    const summer = Date.UTC(2026, 6, 14, 13, 30, 0)
    expect(bannerDue(summer - 1, null)).toBeNull()
    expect(bannerDue(summer, null)).toBe('2026-07-14')
  })

  it('is right on the two days the clocks change', () => {
    // March 8, 2026: 2:00 AM becomes 3:00 AM. 8:30 AM is 13:30 UTC that day, 14:30 the day before.
    expect(bannerDue(Date.UTC(2026, 2, 7, 14, 30) - 1, null)).toBeNull()
    expect(bannerDue(Date.UTC(2026, 2, 7, 14, 30), null)).toBe('2026-03-07')
    expect(bannerDue(Date.UTC(2026, 2, 8, 13, 30) - 1, null)).toBeNull()
    expect(bannerDue(Date.UTC(2026, 2, 8, 13, 30), null)).toBe('2026-03-08')
    // November 1, 2026: 2:00 AM comes twice. 8:30 AM is 14:30 UTC that day, 13:30 the day before.
    expect(bannerDue(Date.UTC(2026, 9, 31, 13, 30), null)).toBe('2026-10-31')
    expect(bannerDue(Date.UTC(2026, 10, 1, 13, 30), null)).toBeNull()
    expect(bannerDue(Date.UTC(2026, 10, 1, 14, 30) - 1, null)).toBeNull()
    expect(bannerDue(Date.UTC(2026, 10, 1, 14, 30), null)).toBe('2026-11-01')
  })

  it('is never due at a moment that is not a time', () => {
    for (const bad of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      expect(bannerDue(bad, null)).toBeNull()
      expect(Number.isNaN(nextBannerAt(bad))).toBe(true)
    }
  })
})

describe('the next 8:30 AM', () => {
  it('is today before 8:30 and tomorrow from 8:30 on', () => {
    const at830 = Date.UTC(2026, 11, 10, 14, 30)
    expect(nextBannerAt(at830 - 1)).toBe(at830)
    expect(nextBannerAt(at830 - 5 * HOUR)).toBe(at830)
    expect(nextBannerAt(at830)).toBe(at830 + 24 * HOUR)
    expect(nextBannerAt(at830 + 7 * HOUR)).toBe(at830 + 24 * HOUR)
  })

  it('is 23 hours on over the spring change and 25 over the autumn one', () => {
    expect(nextBannerAt(Date.UTC(2026, 2, 7, 14, 30))).toBe(Date.UTC(2026, 2, 8, 13, 30))
    expect(nextBannerAt(Date.UTC(2026, 9, 31, 13, 30))).toBe(Date.UTC(2026, 10, 1, 14, 30))
  })

  it('agrees with a separate reading of the Chicago clock, every 41 minutes of a year', () => {
    const from = Date.UTC(2026, 0, 1, 0, 7, 13)
    const to = Date.UTC(2027, 0, 1)
    let checked = 0
    for (let at = from; at < to; at += 41 * MINUTE) {
      const here = chicago(at)
      const due = here.minutes >= BANNER_MINUTES
      expect(bannerDue(at, null), new Date(at).toISOString()).toBe(due ? here.day : null)
      expect(bannerDue(at, here.day)).toBeNull()
      const next = nextBannerAt(at)
      expect(next).toBeGreaterThan(at)
      expect(next - at).toBeLessThanOrEqual(25 * HOUR)
      expect(next % 1000).toBe(0)
      const there = chicago(next)
      expect([there.minutes, there.seconds], new Date(at).toISOString()).toEqual([BANNER_MINUTES, 0])
      expect(there.day).toBe(due ? dayAfter(here.day) : here.day)
      // It is the first due moment of its day: the millisecond before, that day's is not due yet.
      expect(bannerDue(next - 1, null)).toBeNull()
      expect(bannerDue(next, null)).toBe(there.day)
      checked++
    }
    expect(checked).toBeGreaterThan(12_000)
  })
})

// ---------------------------------------------------------------- the page and its colours

const SRC = join(__dirname, '../../src')
const read = (path: string): string => readFileSync(join(SRC, path), 'utf8')

/** The custom properties a style sheet gives a selector, later rules winning. */
function tokensOf(sheet: string, selector: string): Record<string, string> {
  const out: Record<string, string> = {}
  const rules = sheet.replace(/\/\*[\s\S]*?\*\//g, '').replace(/@import[^;]+;/g, '')
  for (const rule of rules.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (!rule[1]!.split(',').map((part) => part.trim()).includes(selector)) continue
    for (const pair of rule[2]!.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) out[pair[1]!] = pair[2]!.trim()
  }
  return out
}

/** A theme's values: :root holds charcoal's, and the theme's own rule wins over it. */
const themeTokens = (sheet: string, theme: string): Record<string, string> => ({ ...tokensOf(sheet, ':root'), ...tokensOf(sheet, `[data-theme='${theme}']`) })

describe('the banner page', () => {
  const page = read('renderer/banner.html')
  const sheet = read('renderer/src/styles/banner.css')
  const app = read('renderer/src/styles/app.css')

  it('wears the app’s own colours in every theme', () => {
    const used = [...new Set([...sheet.matchAll(/var\((--[\w-]+)\)/g)].map((match) => match[1]!))]
    expect(used.sort()).toEqual(['--accent', '--ink', '--ink-soft', '--line-strong', '--raised', '--sheet'])
    for (const theme of THEMES) {
      const here = themeTokens(sheet, theme)
      const there = themeTokens(app, theme)
      for (const name of used) {
        expect(here[name], `${name} in ${theme}`).toBeDefined()
        expect(here[name], `${name} in ${theme}`).toBe(there[name])
      }
      // What the window is painted with before its page has loaded.
      expect(BANNER_GROUND[theme]).toBe(here['--sheet'])
    }
    expect(Object.keys(BANNER_GROUND).sort()).toEqual([...THEMES].sort())
  })

  it('is light in Paper and dark in the other two, like the app', () => {
    expect(sheet).toMatch(/\[data-theme='paper'\]\s*\{\s*color-scheme:\s*light;/)
    expect(sheet).toMatch(/\[data-theme='charcoal'\]\s*\{\s*color-scheme:\s*dark;/)
  })

  it('has no script of its own, and an X that is a link to "#closed"', () => {
    expect(page).not.toMatch(/<script/i)
    expect(page).not.toMatch(/\son[a-z]+\s*=/i)
    expect(page).toMatch(/<a id="banner-close"[^>]*href="#closed"[^>]*aria-label="Close"/)
    expect(page).toContain('id="banner-title"')
    expect(page).toContain('id="banner-text"')
    expect(page).toContain(`<title>${BANNER_WINDOW_TITLE}</title>`)
    // The build writes the content security policy in after this exact tag (electron.vite.config.mts).
    expect(page).toContain('<meta charset="UTF-8" />')
  })

  it('is told apart from the notes window by its title', () => {
    expect(BANNER_WINDOW_TITLE).not.toBe('Trading Notes')
    expect(BANNER_WINDOW_TITLE).not.toMatch(/tradingview/i)
  })
})
