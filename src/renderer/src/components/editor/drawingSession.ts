/**
 * Whether the drawing space is open over the note, and for what: a new drawing for the caret,
 * an existing drawing reopened from its image controls, or any other picture of the note to draw
 * on, which keeps it and gets a marked copy under it. The format bar hosts the space;
 * the image controls only ask for it here.
 *
 * What is on an open sheet is kept after every stroke (state/drafts.ts), so a crash costs no
 * drawing: the next start opens the note with the sheet as it was (`leftSheet`).
 */
import { create } from 'zustand'
import type { DrawOp } from '@shared/drawing'
import { openNote, startDraft } from '../../state/actions'
import { draft, keepDraft } from '../../state/drafts'
import { getState } from '../../state/store'
import type { Stroke } from './drawingInk'

export type DrawingTarget = (
  | { kind: 'new' }
  | {
      kind: 'edit'
      attachmentId: string
      /** Pixels per CSS pixel the drawing was saved at (null: unknown, the screen's own is assumed). */
      scale: number | null
      /** Where the image block was when editing started (it is looked up again on Done). */
      getPos: () => number | undefined
    }
  | { kind: 'mark'; attachmentId: string; getPos: () => number | undefined }
) & {
  /** What was drawn on it before a crash. */
  ops?: DrawOp<Stroke>[]
}

export const useDrawingSession = create<{ target: DrawingTarget | null }>(() => ({ target: null }))

export function openDrawing(target: DrawingTarget): void {
  if (useDrawingSession.getState().target) return
  useDrawingSession.setState({ target })
}

export function closeDrawing(): void {
  useDrawingSession.setState({ target: null })
}

// ---------------------------------------------------------------- the sheet, kept

const SHEET = 'drawing'

interface LeftSheet {
  noteId: string
  /** The drawing being edited; null for a new one. */
  edit: { attachmentId: string; scale: number | null } | null
  /** The picture being drawn on, by its attachment. */
  mark?: string
  ops: DrawOp<Stroke>[]
}

/** The sheet a crash ended on, as it opens again. */
export function targetOf(left: LeftSheet): DrawingTarget {
  if (left.edit) return { kind: 'edit', ...left.edit, getPos: () => undefined, ops: left.ops }
  return left.mark ? { kind: 'mark', attachmentId: left.mark, getPos: () => undefined, ops: left.ops } : { kind: 'new', ops: left.ops }
}

/** Called after every step on the sheet; nothing drawn (or done with it) forgets it. */
export function keepSheet(noteId: string, target: DrawingTarget, ops: readonly DrawOp<Stroke>[]): void {
  const edit = target.kind === 'edit' ? { attachmentId: target.attachmentId, scale: target.scale } : null
  // Two decimals of a pixel are all an eye can tell, and half the size.
  keepDraft(SHEET, ops.length === 0 ? null : JSON.stringify({ noteId, edit, ...(target.kind === 'mark' ? { mark: target.attachmentId } : {}), ops }, (_key, value: unknown) => (typeof value === 'number' ? Math.round(value * 100) / 100 : value)))
}

export const forgetSheet = (): void => keepDraft(SHEET, null)

const isPoint = (value: unknown): boolean => Array.isArray(value) && value.length === 3 && value.every((part) => typeof part === 'number' && Number.isFinite(part))
function isOp(value: unknown): value is DrawOp<Stroke> {
  const op = value as { kind?: unknown; stroke?: Partial<Stroke> } | null
  if (op?.kind === 'clear') return true
  const stroke = op?.stroke
  return op?.kind === 'stroke' && !!stroke && (stroke.tool === 'pen' || stroke.tool === 'eraser') && typeof stroke.size === 'number' && Array.isArray(stroke.points) && stroke.points.length > 0 && stroke.points.every(isPoint)
}

/** The sheet the last run ended on; null when there was none, or it cannot be read. */
export function leftSheet(): LeftSheet | null {
  try {
    const kept = JSON.parse(draft(SHEET) ?? 'null') as Partial<LeftSheet> | null
    if (!kept || typeof kept.noteId !== 'string' || !Array.isArray(kept.ops) || !kept.ops.every(isOp)) return null
    return { noteId: kept.noteId, edit: typeof kept.edit?.attachmentId === 'string' ? kept.edit : null, ...(typeof kept.mark === 'string' ? { mark: kept.mark } : {}), ops: kept.ops }
  } catch {
    return null
  }
}

/**
 * At start-up: the note whose sheet was open when the app ended without closing it opens again,
 * and its format bar opens the sheet. A note that was never stored is a new one.
 */
export function reopenSheet(): void {
  const left = leftSheet()
  const { view, ready, loadError } = getState()
  if (!left || !ready || loadError || view.mode === 'note') return
  openNote(left.noteId)
  if (getState().view.mode === 'note') return
  startDraft({ kind: 'row', index: Number.MAX_SAFE_INTEGER })
  const now = getState().view
  if (now.mode === 'note') keepSheet(now.noteId, { kind: 'new' }, left.ops)
}
