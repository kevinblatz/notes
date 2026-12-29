/**
 * The reader must keep up with a paste: under 150 ms for a 1920 x 1080 picture, under 400 ms for
 * 3840 x 2160 (the same page doubled, as a 4K screen at 200 % takes it). Timed warm, best of three,
 * with room for a slow test machine (CHART_SPEED_SLACK, 1.5 by default).
 */
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { readChart, yOf, type ChartImage } from '@shared/trades/chart'
import { readPng } from './chart-png'
import { DIR, lineX, picturesIn } from './chart-truth'

const SLACK = Number(process.env.CHART_SPEED_SLACK ?? 1.5)

function doubled(image: ChartImage): ChartImage {
  const width = image.width * 2
  const height = image.height * 2
  const data = new Uint8ClampedArray(width * height * 4)
  const src = new Uint32Array(image.data.buffer, image.data.byteOffset, image.width * image.height)
  const out = new Uint32Array(data.buffer)
  for (let y = 0; y < height; y++) {
    const row = (y >> 1) * image.width
    for (let x = 0; x < width; x++) out[y * width + x] = src[row + (x >> 1)]!
  }
  return { width, height, data }
}

/**
 * The fastest of three warm runs, in ms of this process's own CPU time (the suite runs files side by
 * side; their load must not count against the reader). Each test file runs in a process of its own.
 */
function best(run: () => void): number {
  // Once to warm up (the first run compiles the code), then the fastest of three.
  run()
  let fastest = Infinity
  for (let i = 0; i < 3; i++) {
    const started = process.cpuUsage()
    run()
    const used = process.cpuUsage(started)
    fastest = Math.min(fastest, (used.user + used.system) / 1000)
  }
  return fastest
}

describe('reading speed', () => {
  const page = picturesIn(DIR).find(p => p.file.startsWith('page-'))!
  const image = readPng(join(DIR, page.file))
  const hints = page.cases[0]!.hints

  it('reads a 1920 x 1080 page in under 150 ms', () => {
    expect(image.width).toBe(1920)
    const ms = best(() => readChart(image, hints))
    console.log('1920 x 1080:', ms.toFixed(1), 'ms')
    expect(ms).toBeLessThan(150 * SLACK)
  })

  it('reads it doubled to 3840 x 2160 in under 400 ms, and reads it right', () => {
    const big = doubled(image)
    let reading = readChart(big, hints)
    const ms = best(() => (reading = readChart(big, hints)))
    console.log('3840 x 2160:', ms.toFixed(1), 'ms')
    expect(ms).toBeLessThan(400 * SLACK)
    expect(reading.refusal).toBeNull()
    const truth = page.truth!
    const fit = reading.fit!
    // Every coordinate of the truth doubles.
    expect(Math.abs(yOf(fit, truth.price.p0) - 2 * truth.price.y0)).toBeLessThanOrEqual(2)
    expect(Math.abs(lineX(fit, truth.time.t1) - 2 * truth.time.x1)).toBeLessThanOrEqual(2)
  })
})
