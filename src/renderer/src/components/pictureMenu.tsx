/**
 * What he can do with a picture of a note, wherever it shows: open it bigger, copy it for another
 * app, save it as a file. The same entries in the note, on its card and in the viewer.
 */
import { Copy, ImageDown, Maximize2 } from 'lucide-react'
import { imagesOf } from '@shared/content'
import type { RichDoc } from '@shared/types'
import { api } from '../lib/api'
import { copyPicture } from '../lib/images'
import { openImagePreview, toast } from '../state/actions'
import { cleanMessage } from '../state/saver'
import { openImageList } from './ImagePreview'
import type { MenuEntry } from './ui'

/** One picture of a note, as the note holds it. */
export type NotePicture = { attachmentId: string; caption: string } & Record<string, unknown>

/** The pictures of a note open bigger, this one first; ← and → go through the others. */
export function openNotePictures(doc: RichDoc, attachmentId: string, caption: string): void {
  const items = imagesOf(doc)
  const index = items.findIndex((item) => item.attachmentId === attachmentId)
  if (items.length > 1 && index >= 0) openImageList(items, index)
  else openImagePreview(attachmentId, caption)
}

/** Copy it. `quiet`: with Ctrl+C, where nothing needs saying. */
export async function copyNotePicture(picture: NotePicture, quiet = false): Promise<void> {
  try {
    await copyPicture(picture)
    if (!quiet) toast('Picture copied', { duration: 2500 })
  } catch (error) {
    toast(`The picture was not copied. ${cleanMessage(error)}`, { kind: 'error' })
  }
}

export async function savePictureAs(picture: NotePicture): Promise<void> {
  try {
    const saved = await api.savePicture(picture.attachmentId, picture.caption)
    if ('path' in saved) toast('Picture saved', { action: { label: 'Show file', run: () => void api.showInFolder(saved.path) } })
  } catch (error) {
    toast(`The picture was not saved. ${cleanMessage(error)}`, { kind: 'error' })
  }
}

export function pictureEntries(picture: NotePicture, open: () => void): MenuEntry[] {
  return [
    { label: 'Open bigger', icon: <Maximize2 size={15} />, onSelect: open },
    { label: 'Copy picture', hint: 'Ctrl+C', icon: <Copy size={15} />, onSelect: () => void copyNotePicture(picture) },
    { label: 'Save picture as', icon: <ImageDown size={15} />, onSelect: () => void savePictureAs(picture) }
  ]
}
