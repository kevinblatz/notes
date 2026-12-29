import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ net: {}, protocol: {}, session: {} }))
const { isOwnFile } = await import('../../src/main/windowLock')
const { plainBrowser } = await import('../../src/main/biasRequest')

const root = resolve('out', 'renderer')
const file = (...parts: string[]): string => pathToFileURL(join(...parts)).href

describe('the files the page may read', () => {
  it('are its own', () => {
    expect(isOwnFile(file(root, 'index.html'), root)).toBe(true)
    expect(isOwnFile(file(root, 'assets', 'a b.js') + '?v=1#x', root)).toBe(true)
  })
  it('and no others', () => {
    for (const address of [
      file(root), file(root, '..', 'main', 'index.js'), file(root + '-other', 'a.js'), file(resolve('/'), 'secret.txt'),
      pathToFileURL(root).href + '/%2e%2e/main/index.js', pathToFileURL(root).href + '/..%2fmain/index.js',
      'file://server/share/a.png', 'https://example.com/a.js', 'not an address', ''
    ]) expect(isOwnFile(address, root), address).toBe(false)
  })
})

describe('the name the news sites see', () => {
  it('is an ordinary browser on this system, never the app', () => {
    expect(plainBrowser('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) TradingNotes/0.9.0 Chrome/156.0.8078.100 Electron/45.3.3 Safari/537.36')).toBe(
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/156.0.0.0 Safari/537.36'
    )
  })
})
