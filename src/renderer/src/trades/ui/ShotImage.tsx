/**
 * One of an entry's pictures, from the app's own attachments folder. When the file is not there
 * (deleted outside the app, or a backup without it) the frame stays and says so quietly.
 *
 * `variant`: 'preview' for lists and strips (the smaller copy), 'full' for the zoomed view.
 * `onOpen` makes it a button (click to zoom).
 */
import { useState } from 'react'
import { attachmentUrl } from '@shared/types'
import type { Shot } from '@shared/trades/types'

export interface ShotImageProps {
  shot: Pick<Shot, 'attachmentId' | 'caption' | 'width' | 'height'>
  variant?: 'preview' | 'full'
  onOpen?: () => void
  className?: string
}

export function ShotImage({ shot, variant = 'preview', onOpen, className }: ShotImageProps) {
  const [missing, setMissing] = useState(false)
  const picture = missing ? (
    <span className="shot-missing">Picture file missing</span>
  ) : (
    <img
      src={attachmentUrl(shot.attachmentId, variant)}
      alt={shot.caption}
      width={shot.width ?? undefined}
      height={shot.height ?? undefined}
      loading="lazy"
      decoding="async"
      draggable={false}
      onError={() => setMissing(true)}
    />
  )
  const classes = `shot-image${missing ? ' is-missing' : ''}${className ? ` ${className}` : ''}`
  return onOpen && !missing ? (
    <button type="button" className={classes} onClick={onOpen} aria-label={shot.caption ? `Open picture: ${shot.caption}` : 'Open picture'}>
      {picture}
    </button>
  ) : (
    <span className={classes} data-missing={missing || undefined}>
      {picture}
    </span>
  )
}
