/** The name the News tab's requests go out under (src/main/biasRequest.ts): an ordinary browser's, never this app's. */
import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ net: {}, session: {} }))
const { plainBrowser } = await import('../../../src/main/biasRequest')

describe("the requests' name", () => {
  it("loses the app's and Electron's own names and the exact version, whatever the app is called", () => {
    const plain = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36'
    for (const own of ['trading-notes/1.0.0 ', 'TradingNotes/1.0.0 ', ''])
      expect(plainBrowser(`Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) ${own}Chrome/142.0.7444.59 Electron/39.2.3 Safari/537.36`)).toBe(plain)
    expect(plainBrowser(plain)).toBe(plain)
  })
})
