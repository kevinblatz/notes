/**
 * A stored picture as RGBA for the chart reader: the 'full' attachment loaded once into an
 * offscreen canvas, its pixels read, and everything let go (the canvas and the image are not
 * kept; the pixel buffer goes to the reader and is dropped with its reading).
 *
 * Loaded as an image, not fetched: the window may show attachments but not fetch them, and the
 * attachment scheme allows the pixels of an image loaded with crossOrigin to be read back.
 */
import type { ChartImage } from '@shared/trades/chart'
import { attachmentUrl } from '@shared/types'

export async function loadPixels(attachmentId: string): Promise<ChartImage> {
  const picture = new Image()
  picture.crossOrigin = 'anonymous'
  picture.decoding = 'async'
  picture.src = attachmentUrl(attachmentId, 'full')
  await picture.decode()
  const width = picture.naturalWidth
  const height = picture.naturalHeight
  if (!(width > 0 && height > 0)) throw new Error('The picture has no pixels.')
  const canvas = new OffscreenCanvas(width, height)
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) throw new Error('The picture could not be opened.')
  context.drawImage(picture, 0, 0)
  const { data } = context.getImageData(0, 0, width, height)
  // Let the decoded picture go now rather than when the next collection finds it.
  picture.src = ''
  canvas.width = 1
  canvas.height = 1
  return { width, height, data }
}

/** A picture's own size, read from the file when the journal did not keep it. */
export async function sizeOf(attachmentId: string): Promise<{ width: number; height: number }> {
  const picture = new Image()
  picture.src = attachmentUrl(attachmentId, 'preview')
  await picture.decode()
  return { width: picture.naturalWidth, height: picture.naturalHeight }
}
