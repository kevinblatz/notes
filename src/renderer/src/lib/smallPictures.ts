/**
 * The small copies of pictures (shared/smallPicture.ts). Only what a card or a tile really shows gets
 * one: the first time it asks for a copy that is not there, it is given the preview, and the copy is
 * drawn from that later, while nothing else goes on, one at a time.
 */
import type { SyntheticEvent } from 'react'
import { copyFor, SMALL_EDGE, type PictureBox, type PictureSize } from '@shared/smallPicture'
import { attachmentUrl } from '@shared/types'
import { api } from './api'
import { decoded, webpOf } from './images'

/** Idle time has at least this much left when nothing is being drawn: he does not scroll and does not type. */
const FREE_MS = 25

/** Each is tried once while the window is open. */
const tried = new Set<string>()
const waiting: string[] = []
let busy = false

/** What an <img> needs to show a stored picture in this box. */
export function pictureIn(box: PictureBox, id: string, size: PictureSize = {}): { src: string; onLoad?: (event: SyntheticEvent<HTMLImageElement>) => void } {
  const copy = copyFor(size, box, globalThis.devicePixelRatio || 1)
  return {
    src: attachmentUrl(id, copy),
    onLoad: copy === 'small' ? ({ currentTarget: { naturalWidth, naturalHeight } }) => Math.max(naturalWidth, naturalHeight) > SMALL_EDGE && want(id) : undefined
  }
}

function want(id: string): void {
  if (tried.has(id)) return
  tried.add(id)
  waiting.push(id)
  if (busy) return
  busy = true
  next()
}

function next(): void {
  requestIdleCallback((idle) => {
    if (idle.timeRemaining() < FREE_MS) return next()
    const id = waiting.shift()
    if (id === undefined) return void (busy = false)
    // One that cannot be drawn or kept stays as it is.
    void make(id).catch(() => undefined).then(next)
  })
}

async function make(id: string): Promise<void> {
  const picture = await decoded(id, 'preview')
  const { naturalWidth: width, naturalHeight: height } = picture
  const copy = await webpOf(picture, width, height, SMALL_EDGE / Math.max(width, height))
  if (copy) await api.keepSmallPicture(id, copy.bytes)
}
