/**
 * Small made-up recordings of a chart window, for the tests of the replay. Each is a WebM as the
 * recorder leaves one: VP8, no length in it, named with when it began and ended. It is put together
 * from still pictures whose times are given, not recorded: on a busy machine a real recording has
 * its pictures wherever the machine got to them.
 */
import { createHash, randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Locator, Page } from '@playwright/test'

/** A picture every 100 ms. */
const EVERY = 100
const WIDTH = 320
const HEIGHT = 180

/** What a recording shows, by name. */
export const COLOURS = { red: [150, 40, 40], green: [30, 120, 60], blue: [40, 60, 160], yellow: [170, 150, 30] } as const
export type Colour = keyof typeof COLOURS

/** Pictures of one colour with a white bar that goes from the left edge to the right one in `ms`. */
async function pictures(page: Page, colour: Colour, ms: number): Promise<Buffer[]> {
  const files = await page.evaluate(
    ({ rgb, count, width, height }) => {
      const canvas = document.createElement('canvas')
      canvas.width = width
      canvas.height = height
      const ctx = canvas.getContext('2d', { alpha: false })!
      return Array.from({ length: count }, (_, index) => {
        ctx.fillStyle = `rgb(${rgb.join(',')})`
        ctx.fillRect(0, 0, width, height)
        ctx.fillStyle = '#fff'
        ctx.fillRect(Math.round((width - 10) * (index / count)), 0, 10, height)
        return canvas.toDataURL('image/webp', 0.9).split(',')[1]!
      })
    },
    { rgb: [...COLOURS[colour]], count: Math.round(ms / EVERY), width: WIDTH, height: HEIGHT }
  )
  return files.map((base64) => frameOf(Buffer.from(base64, 'base64')))
}

/** The one VP8 picture a WebP file holds. */
function frameOf(webp: Buffer): Buffer {
  for (let at = 12; at < webp.length; ) {
    const size = webp.readUInt32LE(at + 4)
    if (webp.toString('latin1', at, at + 4) === 'VP8 ') return webp.subarray(at + 8, at + 8 + size)
    at += 8 + size + (size % 2)
  }
  throw new Error('This WebP holds no VP8 picture')
}

/** One element of a WebM: its id, how long it is, what it holds. */
function element(id: string, ...parts: Buffer[]): Buffer {
  const size = Buffer.alloc(8)
  size.writeBigUInt64BE(BigInt(parts.reduce((sum, part) => sum + part.length, 0)))
  size[0] = 1
  return Buffer.concat([Buffer.from(id, 'hex'), size, ...parts])
}
const whole = (value: number): Buffer => {
  const bytes = Buffer.alloc(4)
  bytes.writeUInt32BE(value)
  return bytes
}
const word = (text: string): Buffer => Buffer.from(text, 'latin1')

function webm(frames: Buffer[]): Buffer {
  const blocks = frames.map((frame, index) => {
    const head = Buffer.from([0x81, 0, 0, 0x80])
    head.writeInt16BE(index * EVERY, 1)
    return element('a3', head, frame)
  })
  return Buffer.concat([
    element('1a45dfa3', element('4286', whole(1)), element('42f7', whole(1)), element('42f2', whole(4)), element('42f3', whole(8)), element('4282', word('webm')), element('4287', whole(2)), element('4285', whole(2))),
    element(
      '18538067',
      element('1549a966', element('2ad7b1', whole(1_000_000)), element('4d80', word('made up')), element('5741', word('made up'))),
      element('1654ae6b', element('ae', element('d7', whole(1)), element('73c5', whole(1)), element('83', whole(1)), element('86', word('V_VP8')), element('e0', element('b0', whole(WIDTH)), element('ba', whole(HEIGHT))))),
      element('1f43b675', element('e7', whole(0)), ...blocks)
    )
  ])
}

export interface Take {
  colour: Colour
  /** When it began, in ms UTC, and how long it is. */
  start: number
  ms: number
}

/** Put recordings into the folder the app keeps them in, before it first looks there. Returns their files. */
export async function seedTape(page: Page, dataDir: string, takes: Take[]): Promise<string[]> {
  const folder = join(dataDir, 'Q Replays')
  if (!existsSync(folder)) {
    mkdirSync(folder)
    writeFileSync(join(folder, '.q-replay-storage-v1'), 'Trading Notes · Q silent video segments\n')
  }
  const files: string[] = []
  for (const { colour, start, ms } of takes) {
    const bytes = webm(await pictures(page, colour, ms))
    const digest = createHash('sha256').update(bytes).digest('hex').slice(0, 32)
    const file = join(folder, `q-${randomUUID()}-${start}-vp8-${start + ms}-${digest}.webm`)
    writeFileSync(file, bytes)
    files.push(file)
  }
  return files
}

/** What a video or a picture on the page shows now: which recording, and how far into it (0 to 1, by its bar). */
export async function sceneOf(shown: Locator): Promise<{ colour: Colour | null; along: number }> {
  return shown.evaluate((media, colours) => {
    const width = media instanceof HTMLVideoElement ? media.videoWidth : (media as HTMLImageElement).naturalWidth
    const height = media instanceof HTMLVideoElement ? media.videoHeight : (media as HTMLImageElement).naturalHeight
    if (!width || !height) return { colour: null, along: -1 }
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')!
    ctx.drawImage(media as HTMLVideoElement, 0, 0)
    const row = ctx.getImageData(0, Math.floor(height / 2), width, 1).data
    const light = Array.from({ length: width }, (_, x) => Math.min(row[x * 4]!, row[x * 4 + 1]!, row[x * 4 + 2]!))
    const bar = light.indexOf(Math.max(...light))
    // A point well away from the bar.
    const x = bar > width / 2 ? 12 : width - 12
    const near = (rgb: readonly number[]): boolean => rgb.every((value, index) => Math.abs(value - row[x * 4 + index]!) < 28)
    const found = Object.entries(colours).find(([, rgb]) => near(rgb))
    return { colour: (found?.[0] ?? null) as never, along: light.findIndex((value) => value > 200) / (width - 10) }
  }, COLOURS)
}
