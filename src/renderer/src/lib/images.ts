/**
 * Image intake. The window decodes the picture (so any format Chromium can read works),
 * builds a smaller preview, and hands both to the main process, which copies them into the
 * managed attachments folder. Nothing is uploaded anywhere and the clipboard is only read at
 * the moment the user pastes.
 */
import { attachmentUrl, type AttachmentMeta, type RichNode } from '@shared/types'
import { api } from './api'
import { sanitizePastedHtml } from './pasteSanitizer'

export const ACCEPTED_IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif']
export const ACCEPT_ATTRIBUTE = ACCEPTED_IMAGE_TYPES.join(',')
const PREVIEW_MAX_EDGE = 1800
const PREVIEW_MIN_BYTES = 350 * 1024

export function imageFilesFrom(transfer: DataTransfer | null): File[] {
  if (!transfer) return []
  const files: File[] = []
  for (const item of Array.from(transfer.items ?? [])) {
    if (item.kind === 'file' && item.type.startsWith('image/')) {
      const file = item.getAsFile()
      if (file) files.push(file)
    }
  }
  if (files.length === 0) {
    for (const file of Array.from(transfer.files ?? [])) if (file.type.startsWith('image/')) files.push(file)
  }
  return files
}

/** Whether anything of a copied page would be left in a note: words, or a picture of the app's own. */
function holdsSomething(html: string): boolean {
  const cleaned = document.createElement('template')
  cleaned.innerHTML = sanitizePastedHtml(html)
  return !!cleaned.content.textContent?.trim() || cleaned.content.querySelector('figure') !== null
}

/**
 * The pictures a paste puts in, or none when it is a paste of words. Office apps put a picture of
 * the copied words on the clipboard as well: the words go in then. A picture copied in a browser
 * may come with its address as text, and nothing of a page but itself: that is the picture.
 */
export function picturesToPaste(transfer: DataTransfer | null): File[] {
  const files = imageFilesFrom(transfer)
  if (!transfer || files.length === 0 || !transfer.getData('text/plain').trim()) return files
  const html = transfer.getData('text/html')
  return html && !holdsSomething(html) ? files : []
}

export function hasFiles(transfer: DataTransfer | null): boolean {
  return !!transfer && Array.from(transfer.types ?? []).includes('Files')
}

export interface ImportedImage {
  attachment: AttachmentMeta
  width: number
  height: number
}

/** Pictures he gave that are still being read in and stored. */
const arriving = new Set<Promise<unknown>>()

/**
 * Until every picture he gave is where he put it (or could not be read): a note is not closed, and
 * the app not hidden or quit, before that. A picture that takes longer than `limitMs` is not waited for.
 */
export async function picturesArrived(limitMs = 10_000): Promise<void> {
  if (arriving.size === 0) return
  let late = false
  const limit = window.setTimeout(() => (late = true), limitMs)
  while (arriving.size > 0 && !late) {
    await Promise.race([Promise.allSettled(arriving), new Promise((resolve) => setTimeout(resolve, 100))])
    // It goes into its note or trade as soon as it is here, and the next of several is read.
    await new Promise((resolve) => setTimeout(resolve))
  }
  window.clearTimeout(limit)
}

function arrive<T>(run: Promise<T>): Promise<T> {
  arriving.add(run)
  const done = (): void => void arriving.delete(run)
  run.then(done, done)
  return run
}

export function importImageFile(file: File): Promise<ImportedImage> {
  return arrive(readIn(file))
}

/** A picture as a note holds it, and the words that stood with it when he copied it there. */
export type PictureAttrs = { attachmentId: string; words?: readonly RichNode[] } & Record<string, unknown>

/** The picture of a file as a note takes it in: stored now, or, when he copied it out of a note, as that note held it. Copied alone it goes alone: its words stay where they are. */
export function pictureForNote(file: File): Promise<PictureAttrs> {
  return arrive(
    copiedHere(file).then(async (own) => {
      if (own) {
        const { words, ...held } = own
        return held
      }
      const { attachment, width, height } = await readIn(file)
      return { attachmentId: attachment.id, width: 100, caption: '', naturalWidth: width, naturalHeight: height }
    })
  )
}

/** The same for a trade or a day, which keep pictures and no note: one he copied out of a note comes with its caption and the words that stood with it. */
export function pictureForTrade(file: File): Promise<{ attachmentId: string; width: number | null; height: number | null; caption: string; words: readonly RichNode[] }> {
  const size = (value: unknown): number | null => (typeof value === 'number' && value > 0 ? Math.round(value) : null)
  return arrive(
    copiedHere(file).then(async (own) => {
      if (own) return { attachmentId: own.attachmentId, width: size(own.naturalWidth), height: size(own.naturalHeight), caption: typeof own.caption === 'string' ? own.caption : '', words: own.words ?? [] }
      const { attachment, width, height } = await readIn(file)
      return { attachmentId: attachment.id, width, height, caption: '', words: [] }
    })
  )
}

async function readIn(file: File): Promise<ImportedImage> {
  const bytes = await file.arrayBuffer()
  let bitmap: ImageBitmap
  try {
    bitmap = await createImageBitmap(file)
  } catch {
    throw new Error(`"${file.name || 'That file'}" is not an image this app can read.`)
  }
  const { width, height } = bitmap
  let preview: Drawn | null = null
  try {
    const longest = Math.max(width, height)
    const animated = file.type === 'image/gif'
    if (!animated && (longest > PREVIEW_MAX_EDGE || bytes.byteLength > PREVIEW_MIN_BYTES)) {
      preview = await webpOf(bitmap, width, height, Math.min(1, PREVIEW_MAX_EDGE / longest))
      // Only keep the preview when it is actually smaller than the original.
      if (preview && preview.bytes.byteLength >= bytes.byteLength * 0.9) preview = null
    }
  } finally {
    bitmap.close()
  }
  const attachment = await api.importImage({ bytes, name: file.name || null, width, height, preview })
  return { attachment, width, height }
}

interface Drawn {
  bytes: ArrayBuffer
  width: number
  height: number
}

/** A picture drawn smaller, as a WebP. */
export async function webpOf(picture: CanvasImageSource, fullWidth: number, fullHeight: number, scale: number): Promise<Drawn | null> {
  const width = Math.max(1, Math.round(fullWidth * scale))
  const height = Math.max(1, Math.round(fullHeight * scale))
  const canvas = new OffscreenCanvas(width, height)
  const context = canvas.getContext('2d')
  if (!context) return null
  context.imageSmoothingQuality = 'high'
  context.drawImage(picture, 0, 0, width, height)
  const blob = await canvas.convertToBlob({ type: 'image/webp', quality: 0.86 })
  return { bytes: await blob.arrayBuffer(), width, height }
}

// ---------------------------------------------------------------- a picture out of a note

/** A stored picture as the screen would show it, ready to be read back (the window may show attachments, not fetch them). */
export async function decoded(attachmentId: string, variant: 'preview' | 'full' = 'full'): Promise<HTMLImageElement> {
  const picture = new Image()
  picture.crossOrigin = 'anonymous'
  picture.src = attachmentUrl(attachmentId, variant)
  await picture.decode()
  return picture
}

/** The picture he copied last, as the note held it: caption, width and time. */
let copied: PictureAttrs | null = null

/** Put a stored picture on the clipboard, for any app. */
export async function copyPicture(picture: PictureAttrs): Promise<void> {
  copied = picture
  const { attachmentId } = picture
  if (await api.copyPicture(attachmentId)) return
  // A kind of picture the clipboard does not take as it is stored (WebP, GIF): as a PNG.
  const shown = await decoded(attachmentId)
  const canvas = new OffscreenCanvas(shown.naturalWidth, shown.naturalHeight)
  canvas.getContext('2d')?.drawImage(shown, 0, 0)
  await api.copyPicture(attachmentId, await (await canvas.convertToBlob({ type: 'image/png' })).arrayBuffer())
}

function pixels(picture: ImageBitmap): Uint32Array {
  const context = new OffscreenCanvas(picture.width, picture.height).getContext('2d', { willReadFrequently: true })!
  context.drawImage(picture, 0, 0)
  return new Uint32Array(context.getImageData(0, 0, picture.width, picture.height).data.buffer)
}

/**
 * A pasted picture that is the one he copied out of a note: as that note held it, so its caption
 * stays with it and its file is not stored twice. Null for any other picture, also the same chart
 * a minute later: every pixel has to be the same.
 */
async function copiedHere(file: File): Promise<PictureAttrs | null> {
  const from = copied
  if (!from) return null
  try {
    const [pasted, original] = await Promise.all([createImageBitmap(file), decoded(from.attachmentId).then((picture) => createImageBitmap(picture))])
    if (pasted.width !== original.width || pasted.height !== original.height) return null
    const [a, b] = [pixels(pasted), pixels(original)]
    return a.every((value, index) => value === b[index]) ? from : null
  } catch {
    return null
  }
}
