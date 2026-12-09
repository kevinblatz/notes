/**
 * The rate decision read out of a Federal Reserve statement (src/shared/bias/fed.ts). The pages
 * here are written for the test, in the forms the Committee's statements have used.
 */
import { describe, expect, it } from 'vitest'
import { FOMC_STATEMENT_TITLE, readFomcDecision, readFraction } from '@shared/bias/fed'

const page = (body: string): string =>
  `<!doctype html><html><head><title>Federal Reserve issues FOMC statement</title><script>var a = "<p>not this</p>"</script></head><body><div class="share">Share <!-- --></div><div id="article"><p>Recent indicators suggest that activity has been expanding at a solid pace. Inflation remains somewhat elevated.</p><p>${body}</p><p>Voting for the monetary policy action were the made-up members.</p></div></body></html>`

describe('the rate decision in a statement', () => {
  it('reads a hold', () => {
    const decision = readFomcDecision(page('The Committee seeks maximum employment. In support of its goals, the Committee decided to maintain the target range for the federal funds rate at 5-1/4 to 5-1/2 percent. The Committee will keep assessing.'))
    expect(decision).toEqual({
      title: 'Fed holds rates at 5.25%–5.50%',
      sentence: 'In support of its goals, the Committee decided to maintain the target range for the federal funds rate at 5-1/4 to 5-1/2 percent.'
    })
  })

  it('reads a cut and its size', () => {
    const decision = readFomcDecision(page('In light of the balance of risks, the Committee decided to lower the target range for the federal funds rate by 1/4 percentage point to 3-1/2 to 3-3/4 percent. More words follow.'))
    expect(decision?.title).toBe('Fed cuts rates 25 bps to 3.50%–3.75%')
    expect(decision?.sentence).toBe('In light of the balance of risks, the Committee decided to lower the target range for the federal funds rate by 1/4 percentage point to 3-1/2 to 3-3/4 percent.')
  })

  it('reads a half-point cut to a whole number', () => {
    expect(readFomcDecision(page('The Committee decided to lower the target range for the federal funds rate by 1/2 percentage point to 4-3/4 to 5 percent.'))?.title).toBe('Fed cuts rates 50 bps to 4.75%–5.00%')
  })

  it('reads a raise, with or without its size', () => {
    expect(readFomcDecision(page('In support of these goals, the Committee decided to raise the target range for the federal funds rate to 5-1/4 to 5-1/2 percent.'))?.title).toBe('Fed raises rates to 5.25%–5.50%')
    expect(readFomcDecision(page('The Committee decided to raise the target range for the federal funds rate by 3/4 percentage point to 2-1/4 to 2-1/2 percent.'))?.title).toBe('Fed raises rates 75 bps to 2.25%–2.50%')
    expect(readFomcDecision(page('The Committee decided to raise the target range for the federal funds rate to 1/4 to 1/2 percent.'))?.title).toBe('Fed raises rates to 0.25%–0.50%')
  })

  it('reads the short form, where the sentence goes on after the range', () => {
    const decision = readFomcDecision(page("The Committee approved the following statement for release by a 10 - 2 vote: The Committee decided to maintain the target range for the federal funds rate at 3-3/4 to 4 percent, in support of the Federal Reserve's dual mandate."))
    expect(decision).toEqual({
      title: 'Fed holds rates at 3.75%–4.00%',
      sentence: "The Committee decided to maintain the target range for the federal funds rate at 3-3/4 to 4 percent, in support of the Federal Reserve's dual mandate."
    })
  })

  it('reads through the dashes and spaces a page may use instead of the plain ones', () => {
    expect(readFomcDecision(page('The Committee decided to maintain the target range for the federal funds rate at 4&#8209;1/4 to&nbsp;4‑1/2&nbsp;percent.'))?.title).toBe('Fed holds rates at 4.25%–4.50%')
  })

  it('gives nothing when the sentence is not there, or its numbers make no sense', () => {
    expect(readFomcDecision(page('The Committee discussed the target range for the federal funds rate at length.'))).toBeNull()
    expect(readFomcDecision(page('The Committee decided to maintain the target range for the federal funds rate at 5-1/2 to 5-1/4 percent.'))).toBeNull()
    expect(readFomcDecision(page('The Committee decided to maintain the target range for the federal funds rate at 2 to 9 percent.'))).toBeNull()
    expect(readFomcDecision('')).toBeNull()
    expect(readFomcDecision('<html>'.repeat(50_000))).toBeNull()
  })

  it('reads the fractions the statement writes, and nothing else', () => {
    expect(readFraction('5-1/4')).toBe(5.25)
    expect(readFraction('3/4')).toBe(0.75)
    expect(readFraction('5')).toBe(5)
    expect(readFraction('10-1/2')).toBe(10.5)
    for (const bad of ['', '5-', '1/0', '5-5/4', '5.25', 'five', '5-1/4-1']) expect(readFraction(bad), bad).toBeNull()
  })

  it('knows the feed entry of a statement by its title', () => {
    expect(FOMC_STATEMENT_TITLE.test('Federal Reserve issues FOMC statement')).toBe(true)
    expect(FOMC_STATEMENT_TITLE.test('Minutes of the Federal Open Market Committee, October 27-28, 2026')).toBe(false)
  })
})
