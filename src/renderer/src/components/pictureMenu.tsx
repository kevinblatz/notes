/**
 * What he can do with a picture of a note, wherever it shows: open it bigger, copy it for another
 * app, save it as a file. The same entries in the note, on its card and in the viewer.
 */
import { Copy, ImageDown, Maximize2 } from 'lucide-react'
import { imagesOf } from '@shared/content'
import { setsOf, writesUnder } from '@shared/pictureWords'
import type { RichDoc, RichNode } from '@shared/types'
import { api } from '../lib/api'
import { copyPicture } from '../lib/images'
import { goToNote, toast } from '../state/actions'
import { cleanMessage } from '../state/saver'
import type { CaretHint } from '../state/store'
import { openImageList } from './ImagePreview'
import type { MenuEntry } from './ui'

/** One picture of a note, as the note holds it, and the words that stand with it. */
export type NotePicture = { attachmentId: string; caption: string; words?: readonly RichNode[] } & Record<string, unknown>

/** The pictures of a note in order, each with the words that stand with it. */
export function picturesWithWords(doc: RichDoc): NotePicture[] {
  const blocks = doc.content ?? []
  const words = new Map<number, RichNode[]>()
  for (const set of setsOf(doc)) for (const at of set.pictures) words.set(at, set.words.map((index) => blocks[index]!))
  return blocks.flatMap((block, at) => imagesOf({ type: 'doc', content: [block] }).map((picture) => ({ ...picture, words: words.get(at) })))
}

/** Where he writes on under the nth picture of a note: at the end of its words, or on the line under it. */
export function under(doc: RichDoc, nth: number): CaretHint | null {
  const blockIndex = writesUnder(doc, nth)
  return blockIndex === null ? null : { blockIndex, textOffset: Number.MAX_SAFE_INTEGER }
}

/** They open bigger, the `nth` of them first; ← and → go through the others. From there he can write under the one he sees, in the note `noteId`. */
export function openNotePictures(doc: RichDoc, nth: number, noteId: string): void {
  openImageList(picturesWithWords(doc), nth, (at) => void goToNote(noteId, under(doc, at)))
}

/** Copy it. On a trade or a day it brings its words as its caption (lib/images.ts). `quiet`: with Ctrl+C, where nothing needs saying. */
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
