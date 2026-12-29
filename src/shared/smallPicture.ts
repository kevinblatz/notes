/**
 * Which copy of a picture to show. A picture has a preview of up to 1,800 pixels, and, once a card
 * or a tile has shown it, a small copy: drawing the preview there takes several times the work and
 * the memory, for pixels nobody sees.
 */

/** The longest edge of a small copy, in pixels. */
export const SMALL_EDGE = 720

/** The most height a compact card gives a picture, in text sizes (styles/app.css, `.board.is-compact .note-image img`). */
export const CARD_PICTURE = 1.55 * 6.5

export interface PictureBox {
  /** The most room there is, in CSS pixels. */
  across: number
  down: number
  /** The picture fills the box and is cut, instead of lying in it whole. */
  cover?: boolean
}

export interface PictureSize {
  width?: number | null
  height?: number | null
}

/** The small copy when it has every pixel the screen would show of the picture in this box; else the preview. */
export function copyFor({ width, height }: PictureSize, box: PictureBox, pixelRatio: number): 'small' | 'preview' {
  // How long its longest edge is on the screen. Of a size not known it is the box's; cut to the box, it
  // is taken to be up to three times as long as it is high.
  let shown = Math.max(box.across, box.down) * (box.cover ? 3 : 1)
  if (width && height) {
    const longest = Math.max(width, height)
    if (longest <= SMALL_EDGE) return 'preview'
    const [byWidth, byHeight] = [box.across / width, box.down / height]
    shown = longest * (box.cover ? Math.max(byWidth, byHeight) : Math.min(byWidth, byHeight))
  }
  return shown * pixelRatio <= SMALL_EDGE ? 'small' : 'preview'
}
