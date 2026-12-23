/** A feed is read on the thread that saves his notes: whatever a site sends, it may not hold it up. */
import { describe, expect, it } from 'vitest'
import { readFomcDecision } from '@shared/bias/fed'
import { parseFeed } from '@shared/bias/news'

const entry = (body: string, more = ''): string =>
  `<rss><channel><item><title>A made-up headline</title><pubDate>Mon, 21 Dec 2026 14:00:00 GMT</pubDate>${more}<description>${body}</description></item></channel></rss>`
const filled = (piece: string, chars: number): string => piece.repeat(Math.ceil(chars / piece.length))
/** Processor time, so that a busy machine does not fail it. */
function cpu(work: () => unknown): number {
  const start = process.cpuUsage()
  work()
  const { user, system } = process.cpuUsage(start)
  return (user + system) / 1000
}

describe('a broken or hostile feed', () => {
  for (const piece of ['<', '<table>', '<p ', '&lt;', '&amp;lt;table&amp;gt;', '<![CDATA[', '<a href="', '<a href="https://example.com/">x</a>', '<title ', ' ']) {
    it(`400 KB of ${JSON.stringify(piece)} is read at once`, () => {
      const body = filled(piece, 400_000)
      expect(cpu(() => parseFeed(entry(body)))).toBeLessThan(1500)
      expect(cpu(() => parseFeed(entry(body, '<source url="https://example.com/">CNBC</source>')))).toBeLessThan(1500)
      expect(cpu(() => parseFeed(body))).toBeLessThan(1500)
      expect(cpu(() => readFomcDecision(body))).toBeLessThan(1500)
    })
  }
  it('entries that never end give none', () => {
    expect(cpu(() => expect(parseFeed(filled('<item>', 400_000))).toEqual([]))).toBeLessThan(1500)
    expect(cpu(() => expect(parseFeed(filled('<entry>', 400_000))).toEqual([]))).toBeLessThan(1500)
  })
  it('the entry around it is still read', () => {
    const [found] = parseFeed(entry(`Words of a made-up story that go on for long enough to be kept. ${filled('<', 50_000)}`))
    expect(found).toMatchObject({ title: 'A made-up headline' })
    expect(found!.summary).toMatch(/^Words of a made-up story/)
  })
})
