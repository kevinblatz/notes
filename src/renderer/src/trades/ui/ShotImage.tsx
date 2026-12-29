/**
 * One of an entry's pictures, from the app's own attachments folder. When the file is not there
 * (deleted outside the app, or a backup without it) the frame stays and says so quietly.
 *
 * `box`: the most room it can get where it is shown small, so that no larger copy is drawn than
 * the screen shows. `variant`: 'full' for the zoomed view. `onOpen` makes it a button (click to zoom).
 */
import type { PictureBox } from '@shared/smallPicture'
import { attachmentUrl } from '@shared/types'
import type { Shot } from '@shared/trades/types'
import { PictureMissing } from '../../components/PictureMissing'
import { useLatePicture } from '../../lib/latePictures'
import { pictureIn } from '../../lib/smallPictures'

export interface ShotImageProps {
  shot: Pick<Shot, 'attachmentId' | 'caption' | 'width' | 'height'>
  variant?: 'preview' | 'full'
  box?: PictureBox
  onOpen?: () => void
  /** What the button does, where that is not to open the picture. */
  label?: string
  className?: string
}

export function ShotImage({ shot, variant = 'preview', box, onOpen, label, className }: ShotImageProps) {
  const { missing, again, onError } = useLatePicture(shot.attachmentId)
  const asked = box ? pictureIn(box, shot.attachmentId, shot) : { src: attachmentUrl(shot.attachmentId, variant) }
  const picture = missing ? (
    <span className="shot-missing"><PictureMissing lost="Picture file missing" /></span>
  ) : (
    <img
      {...asked}
      src={asked.src + again}
      alt={shot.caption}
      width={shot.width ?? undefined}
      height={shot.height ?? undefined}
      loading="lazy"
      decoding="async"
      draggable={false}
      onError={onError}
    />
  )
  const classes = `shot-image${missing ? ' is-missing' : ''}${className ? ` ${className}` : ''}`
  return onOpen && !missing ? (
    <button type="button" className={classes} onClick={onOpen} aria-label={label ?? (shot.caption ? `Open picture: ${shot.caption}` : 'Open picture')}>
      {picture}
    </button>
  ) : (
    <span className={classes} data-missing={missing || undefined}>
      {picture}
    </span>
  )
}
