/**
 * The entry page's pictures, which lead the page (spec 6.3): the role tabs (HTF, Before, Entry,
 * Exit, After) are the filmstrip, each saying whether it holds pictures; the picture fits the
 * column; under it its caption, its role and Remove.
 *
 *   +, paste, drop    land through `addShots` with the role on arrival (paste and drop are the
 *                     Trades tab's own: they reach the entry page showing)
 *   ← →               on the picture: the previous and next picture, across roles
 *   a click           zooms (the image preview, stepping through this entry's pictures)
 *   caption           saved as he types (after a short pause, and when he leaves the box)
 *   Remove            with Undo on the toast and Ctrl+Z
 *
 * With no pictures at all there is one quiet "+ Picture" and nothing else: no empty frame.
 */
import { ChevronDown, ImagePlus, Plus } from 'lucide-react'
import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import { flushSync } from 'react-dom'
import { SHOT_ROLES, type Shot, type ShotRole } from '@shared/trades/types'
import { openImageList } from '../../components/ImagePreview'
import { SpellTextArea } from '../../components/SpellInput'
import { IconButton, MenuList, Popover } from '../../components/ui'
import { ACCEPT_ATTRIBUTE } from '../../lib/images'
import { announce, toast } from '../../state/actions'
import { addShots, undoJournal, updateEntry } from '../actions'
import { useEntry } from '../select'
import { getTrades } from '../store'
import { ShotImage } from '../ui/ShotImage'
import { orderedShots, roleCounts, ROLE_NAMES, stepShot, withoutShot, withShotBack, withShotCaption, withShotRole } from './model'

/** A pause in typing a caption before it is written. */
const CAPTION_PAUSE_MS = 400

interface Showing {
  /** The tab chosen; null: the role of the picture showing. */
  role: ShotRole | null
  shotId: string | null
}

export function Pictures({ entryId }: { entryId: string }) {
  const entry = useEntry(entryId)
  const shots = entry?.data.shots ?? []
  const [showing, setShowing] = useState<Showing>({ role: null, shotId: null })
  const filePicker = useRef<HTMLInputElement>(null)
  const frame = useRef<HTMLDivElement>(null)
  const seen = useRef<Set<string>>(new Set(shots.map((shot) => shot.id)))

  // A picture that arrives (pasted, dropped, picked) is the one shown.
  useEffect(() => {
    const fresh = shots.filter((shot) => !seen.current.has(shot.id))
    seen.current = new Set(shots.map((shot) => shot.id))
    const last = fresh[fresh.length - 1]
    if (last) setShowing({ role: last.role, shotId: last.id })
  }, [shots])

  const ordered = orderedShots(shots)
  const counts = roleCounts(shots)
  const chosen = ordered.find((shot) => shot.id === showing.shotId) ?? null
  // A tab with no pictures shows a quiet line in place of the picture.
  const shot = chosen ?? (showing.role !== null ? (ordered.find((item) => item.role === showing.role) ?? null) : (ordered[0] ?? null))
  const tab: ShotRole = shot?.role ?? showing.role ?? 'entry'

  const pick = (): void => filePicker.current?.click()
  const picker = (
    <input
      ref={filePicker}
      type="file"
      accept={ACCEPT_ATTRIBUTE}
      multiple
      hidden
      tabIndex={-1}
      aria-hidden="true"
      data-testid="entry-file"
      onChange={(event) => {
        const files = Array.from(event.target.files ?? [])
        event.target.value = ''
        if (files.length > 0) void addShots(files, { entryId })
      }}
    />
  )

  if (!entry) return null
  if (shots.length === 0) {
    return (
      <div className="entry-shots is-empty" data-testid="entry-shots" data-count={0}>
        <button type="button" className="entry-quiet" data-testid="entry-add-picture" onClick={pick}>
          <ImagePlus size={14} aria-hidden="true" />
          Picture
        </button>
        {picker}
      </div>
    )
  }

  const show = (next: Shot | null): void => {
    if (next) setShowing({ role: next.role, shotId: next.id })
  }

  const onTabKey = (event: ReactKeyboardEvent<HTMLDivElement>): void => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight' && event.key !== 'Home' && event.key !== 'End') return
    event.preventDefault()
    event.stopPropagation()
    const at = SHOT_ROLES.indexOf(tab)
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? SHOT_ROLES.length - 1 : (at + (event.key === 'ArrowLeft' ? -1 : 1) + SHOT_ROLES.length) % SHOT_ROLES.length
    const role = SHOT_ROLES[next]!
    const tabs = event.currentTarget
    // Drawn now, not on the next frame, and the focus moved with it: the very next key press must
    // find it already on the new tab (a key pressed in between would otherwise be lost).
    flushSync(() => setShowing({ role, shotId: ordered.find((item) => item.role === role)?.id ?? null }))
    tabs.querySelector<HTMLElement>(`[data-role="${role}"]`)?.focus()
  }

  const onPictureKey = (event: ReactKeyboardEvent<HTMLDivElement>): void => {
    if ((event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') || event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return
    event.preventDefault()
    event.stopPropagation()
    // The picture is drawn anew for each shot: draw it now and put the focus on it at once, so
    // ← → pressed quickly never lands on the page behind it (which would step to another entry).
    flushSync(() => show(stepShot(shots, shot?.id ?? null, event.key === 'ArrowLeft' ? -1 : 1)))
    frame.current?.querySelector<HTMLElement>('button.shot-image')?.focus({ preventScroll: true })
  }

  const zoom = (target: Shot): void =>
    openImageList(
      ordered.map((item) => ({ attachmentId: item.attachmentId, caption: item.caption })),
      ordered.findIndex((item) => item.id === target.id)
    )

  const index = shot ? ordered.indexOf(shot) : -1

  return (
    <section className="entry-shots" aria-label="Pictures" data-testid="entry-shots" data-count={shots.length}>
      <div className="entry-shot-tabs">
        <div className="entry-role-tabs" role="tablist" aria-label="Pictures by role" onKeyDown={onTabKey}>
          {SHOT_ROLES.map((role) => {
            const selected = role === tab
            const held = counts[role]
            return (
              <button
                key={role}
                type="button"
                role="tab"
                aria-selected={selected}
                tabIndex={selected ? 0 : -1}
                className={`entry-role-tab${held > 0 ? ' has-shots' : ''}`}
                data-role={role}
                data-count={held}
                aria-label={held > 0 ? `${ROLE_NAMES[role]}, ${held === 1 ? '1 picture' : `${held} pictures`}` : `${ROLE_NAMES[role]}, no pictures`}
                onClick={() => setShowing({ role, shotId: ordered.find((item) => item.role === role)?.id ?? null })}
              >
                {ROLE_NAMES[role]}
                {held > 1 ? <span className="entry-role-count num">{held}</span> : held === 1 ? <span className="entry-role-dot" aria-hidden="true" /> : null}
              </button>
            )
          })}
        </div>
        <IconButton label="Add a picture" className="entry-add-shot" data-testid="entry-add-picture" onClick={pick}>
          <Plus size={15} />
        </IconButton>
        {shots.length > 1 && index >= 0 ? (
          <span className="entry-shot-count num" data-testid="entry-shot-count">
            {index + 1} of {shots.length}
          </span>
        ) : null}
        {picker}
      </div>

      {shot ? (
        <>
          <div ref={frame} className="entry-shot-frame" data-testid="entry-shot" data-shot={shot.id} data-role={shot.role} onKeyDown={onPictureKey}>
            <ShotImage key={shot.id} shot={shot} variant="full" onOpen={() => zoom(shot)} />
          </div>
          <ShotLine key={shot.id} entryId={entryId} shot={shot} onRemoved={() => show(stepShot(shots.filter((item) => item.id !== shot.id), null, 1))} />
        </>
      ) : (
        <p className="entry-shot-none" data-testid="entry-shot-none">
          No {ROLE_NAMES[tab] === 'HTF' ? 'HTF' : ROLE_NAMES[tab].toLowerCase()} picture.
        </p>
      )}
    </section>
  )
}

/** Under the picture: its caption, its role, Remove. */
function ShotLine({ entryId, shot, onRemoved }: { entryId: string; shot: Shot; onRemoved: () => void }) {
  const [caption, setCaption] = useState(shot.caption)
  const [roleMenu, setRoleMenu] = useState(false)
  const roleButton = useRef<HTMLButtonElement>(null)
  const timer = useRef<number | null>(null)
  const typed = useRef(shot.caption)

  // A caption changed elsewhere (undo) shows, unless he is typing in this one.
  useEffect(() => {
    if (timer.current === null) {
      typed.current = shot.caption
      setCaption(shot.caption)
    }
  }, [shot.caption])

  const flush = (): void => {
    if (timer.current !== null) window.clearTimeout(timer.current)
    timer.current = null
    const text = typed.current
    // A step of its own (one per caption, however often it is written as he types): Ctrl+Z on an
    // earlier change must never take his caption back with it.
    void updateEntry(entryId, (data) => withShotCaption(data, shot.id, text), { undoLabel: 'Caption', joinUndo: true })
  }
  // Leaving the page writes what was typed: no timer outlives it.
  useEffect(() => () => {
    if (timer.current !== null) flush()
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const remove = (): void => {
    const at = getTrades().entries[entryId]?.data.shots.findIndex((item) => item.id === shot.id) ?? -1
    if (at < 0) return
    if (timer.current !== null) flush()
    const kept = { ...shot, caption: typed.current }
    void updateEntry(entryId, (data) => withoutShot(data, shot.id), { undoLabel: 'Remove picture' })
    onRemoved()
    toast('Picture removed', {
      action: {
        label: 'Undo',
        run: () => {
          // The newest undo step is this removal: take it back as Ctrl+Z would, so the two stay one.
          const last = getTrades().undo[getTrades().undo.length - 1]
          if (last?.kind === 'data' && last.id === entryId && last.label === 'Remove picture' && last.before.shots.some((item) => item.id === shot.id)) void undoJournal()
          else void updateEntry(entryId, (data) => withShotBack(data, kept, at))
        }
      }
    })
    announce('Picture removed.')
  }

  return (
    <div className="entry-shot-line">
      <SpellTextArea
        value={caption}
        className="entry-caption"
        fieldClassName="entry-caption-field"
        placeholder="Add a caption"
        aria-label="Caption"
        maxLength={300}
        data-testid="shot-caption"
        onChange={(event) => {
          const text = event.target.value
          typed.current = text
          setCaption(text)
          if (timer.current !== null) window.clearTimeout(timer.current)
          timer.current = window.setTimeout(flush, CAPTION_PAUSE_MS)
        }}
        onBlur={() => {
          if (timer.current !== null) flush()
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
            event.preventDefault()
            if (timer.current !== null) flush()
          }
        }}
      />
      <button
        ref={roleButton}
        type="button"
        className="entry-quiet entry-shot-role"
        aria-haspopup="menu"
        aria-expanded={roleMenu}
        aria-label={`Role: ${ROLE_NAMES[shot.role]}`}
        data-testid="shot-role"
        onClick={() => setRoleMenu((open) => !open)}
      >
        {ROLE_NAMES[shot.role]}
        <ChevronDown size={13} aria-hidden="true" />
      </button>
      <button type="button" className="entry-quiet" data-testid="shot-remove" onClick={remove}>
        Remove
      </button>
      <Popover anchor={roleButton.current} open={roleMenu} onClose={() => setRoleMenu(false)} role="menu" label="Role" align="end">
        <MenuList
          onDone={() => {
            setRoleMenu(false)
            roleButton.current?.focus()
          }}
          entries={SHOT_ROLES.map((role) => ({
            label: ROLE_NAMES[role],
            checked: role === shot.role,
            onSelect: () => void updateEntry(entryId, (data) => withShotRole(data, shot.id, role), { undoLabel: 'Picture role' })
          }))}
        />
      </Popover>
    </div>
  )
}
