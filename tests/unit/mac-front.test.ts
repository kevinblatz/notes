/** The Mac: which program is in front, and when the one he was in has to be asked for by name (src/main/mac.ts). */
import { expect, it } from 'vitest'
import { mustAskFor, programIn } from '@shared/platform'

const listed = (name: string, id: string, pid: number): string =>
  `"${name}" ASN:0x0-0x4a04a: \n    bundleID="${id}"\n    bundle path="/Applications/${name}.app"\n    pid = ${pid} type="Foreground" flavor=3 Version="1" Arch=ARM64 \n    parentASN="loginwindow" ASN:0x0-0x1001: \n`

it('reads the program out of what macOS lists, in both of its ways to write it', () => {
  expect(programIn(listed('TradingView', 'com.tradingview.tradingviewapp.desktop', 1007))).toEqual({ pid: 1007, id: 'com.tradingview.tradingviewapp.desktop' })
  expect(programIn('"pid"=511\n"CFBundleIdentifier"="com.apple.finder"\n')).toEqual({ pid: 511, id: 'com.apple.finder' })
  expect(programIn('')).toBeNull()
  expect(programIn('"Something" ASN:0x0-0x1: \n    bundleID=[ NULL ] \n    pid = 12')).toBeNull()
})

it('asks for the program he was in only when macOS left the Finder or this app in front', () => {
  const chart = 'com.google.Chrome'
  const finder = { pid: 511, id: 'com.apple.finder' }
  const own = { pid: 42, id: 'com.tradingnotes.app' }
  expect(mustAskFor(chart, finder, 42)).toBe(true)
  expect(mustAskFor(chart, own, 42)).toBe(true)
  // It is back already, he went to another program himself, he was in the Finder, or nobody knows.
  expect(mustAskFor(chart, { pid: 900, id: chart }, 42)).toBe(false)
  expect(mustAskFor(chart, { pid: 901, id: 'com.apple.Safari' }, 42)).toBe(false)
  expect(mustAskFor('com.apple.finder', finder, 42)).toBe(false)
  expect(mustAskFor(null, finder, 42)).toBe(false)
  expect(mustAskFor(chart, null, 42)).toBe(false)
})
