/**
 * A small PNG decoder for the chart tests: vitest runs in node, where there is no canvas, so the
 * pictures come from files. 8-bit RGB and RGBA, non-interlaced; nothing else is needed for the
 * fixtures (scripts/make-chart-fixtures.py writes those) or for a screenshot.
 */
import { readFileSync } from 'node:fs'
import { inflateSync } from 'node:zlib'
import type { ChartImage } from '@shared/trades/chart'

const SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10]

export function decodePng(bytes: Uint8Array): ChartImage {
  if (SIGNATURE.some((b, i) => bytes[i] !== b)) throw new Error('not a PNG')
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let width = 0
  let height = 0
  let channels = 0
  const idat: Uint8Array[] = []
  for (let at = 8; at < bytes.length; ) {
    const length = view.getUint32(at)
    const type = String.fromCharCode(bytes[at + 4]!, bytes[at + 5]!, bytes[at + 6]!, bytes[at + 7]!)
    const body = bytes.subarray(at + 8, at + 8 + length)
    if (type === 'IHDR') {
      width = view.getUint32(at + 8)
      height = view.getUint32(at + 12)
      const depth = body[8]
      const colour = body[9]
      if (depth !== 8 || (colour !== 2 && colour !== 6) || body[12] !== 0) throw new Error('only 8-bit RGB or RGBA, non-interlaced')
      channels = colour === 2 ? 3 : 4
    } else if (type === 'IDAT') idat.push(body)
    else if (type === 'IEND') break
    at += 12 + length
  }
  const raw = inflateSync(Buffer.concat(idat))
  const stride = width * channels
  const data = new Uint8Array(width * height * 4)
  let prior = new Uint8Array(stride)
  let line = new Uint8Array(stride)
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)]!
    const from = y * (stride + 1) + 1
    for (let i = 0; i < stride; i++) {
      const a = i >= channels ? line[i - channels]! : 0
      const b = prior[i]!
      const c = i >= channels ? prior[i - channels]! : 0
      let predicted = 0
      if (filter === 1) predicted = a
      else if (filter === 2) predicted = b
      else if (filter === 3) predicted = (a + b) >> 1
      else if (filter === 4) {
        const p = a + b - c
        const pa = Math.abs(p - a)
        const pb = Math.abs(p - b)
        const pc = Math.abs(p - c)
        predicted = pa <= pb && pa <= pc ? a : pb <= pc ? b : c
      }
      line[i] = (raw[from + i]! + predicted) & 255
    }
    for (let x = 0, o = y * width * 4; x < width; x++, o += 4) {
      data[o] = line[x * channels]!
      data[o + 1] = line[x * channels + 1]!
      data[o + 2] = line[x * channels + 2]!
      data[o + 3] = channels === 4 ? line[x * channels + 3]! : 255
    }
    ;[prior, line] = [line, prior]
  }
  return { width, height, data }
}

export function readPng(path: string): ChartImage {
  return decodePng(readFileSync(path))
}
