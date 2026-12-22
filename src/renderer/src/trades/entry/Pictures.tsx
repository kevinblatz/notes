/**
 * The stage of the trade page and the strip under it (DAY.md 5.4): the chart of this one trade,
 * large, with real zoom (ui/Stage.tsx). What the stage shows, in this order of preference:
 *
 *   the trade on the day's chart   (chart/TradeChart.tsx) when the day has a chart that was read
 *   the trade's own first picture
 *   the day's chart pictures        as they are, when the trade has none of its own
 *   an empty stage                  that takes a paste, a drop or a chosen file
 *
 * Everything else that could be on the stage sits in the strip under it: a click (or ← → on the
 * stage while the picture fits) makes it the stage. Under the strip, for one of the trade's own
 * pictures: its caption (saved as he types, after a short pause and when he leaves the box), its
 * role, and Remove (with Undo on the toast and Ctrl+Z).
 *
 * Paste and drop are the Trades tab's own: they reach the trade page showing; a picture that
 * arrives becomes the stage.
 */
import { ChevronDown, ImagePlus, Plus } from 'lucide-react'
import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import { flushSync } from 'react-dom'
import { bookOf } from '@shared/trades/book'
import { SHOT_ROLES, type Shot } from '@shared/trades/types'
import { SpellTextArea } from '../../components/SpellInput'
import { MenuList, Popover } from '../../components/ui'
import { ACCEPT_ATTRIBUTE } from '../../lib/images'
import { announce, toast } from '../../state/actions'
import { addShots, undoJournal, updateEntry } from '../actions'
import { EntryChart, useHasEntryChart } from '../chart/TradeChart'
import { useDayRecord, useEntry } from '../select'
import { getTrades } from '../store'
import { ShotImage } from '../ui/ShotImage'
import { Stage, StagePicture } from '../ui/Stage'
import { orderedShots, ROLE_NAMES, withoutShot, withShotBack, withShotCaption, withShotRole } from './model'
import type { Size } from './zoom'

/** A pause in typing a caption before it is written. */
const CAPTION_PAUSE_MS = 400
/** The trade drawn on the day's chart, as one of the things the stage can show. */
const DRAWN = 'drawn'
/** The shape the drawn trade is cropped to (chart/TradeChart.tsx's default). */
const DRAWN_ASPECT = 16 / 10

interface Item {
  /** DRAWN, or a picture's id. */
  id: string
  shot: Shot | null
  /** One of the trade's own pictures (it has a caption, a role and Remove here); else the day's. */
  own: boolean
}

export function Pictures({ entryId }: { entryId: string }) {
  const entry = useEntry(entryId)
  // The day's own page in the trade's own calendar (its chart stands in when the trade has no picture).
  const dayRecord = useDayRecord(entry?.data.day ?? '', entry ? bookOf(entry.data) : undefined)
  const drawn = useHasEntryChart(entryId)
  const shots = entry?.data.shots ?? []
  const [chosen, setChosen] = useState<string | null>(null)
  const [missing, setMissing] = useState<string | null>(null)
  const [measured, setMeasured] = useState<{ id: string; size: Size } | null>(null)
  const filePicker = useRef<HTMLInputElement>(null)
  const stage = useRef<HTMLDivElement>(null)
  const seen = useRef<Set<string>>(new Set(shots.map((shot) => shot.id)))

  // A picture that arrives (pasted, dropped, picked) is the one shown.
  useEffect(() => {
    const fresh = shots.filter((shot) => !seen.current.has(shot.id))
    seen.current = new Set(shots.map((shot) => shot.id))
    const last = fresh[fresh.length - 1]
    if (last) setChosen(last.id)
  }, [shots])

  if (!entry) return null

  const own = orderedShots(shots)
  // The day's chart pictures stand in only while nothing of this trade's is there to show.
  const dayCharts = drawn || own.length > 0 ? [] : (dayRecord?.data.shots ?? []).filter((shot) => shot.role === 'chart')
  const items: Item[] = [...(drawn ? [{ id: DRAWN, shot: null, own: false }] : []), ...own.map((shot) => ({ id: shot.id, shot, own: true })), ...dayCharts.map((shot) => ({ id: shot.id, shot, own: false }))]
  const at = Math.max(0, items.findIndex((item) => item.id === chosen))
  const showing = items[at] ?? null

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

  if (!showing) {
    return (
      <section className="trade-stage is-empty" aria-label="Chart" data-testid="entry-shots" data-count={0}>
        <div className="trade-stage-empty" data-testid="entry-stage-empty">
          <ImagePlus size={22} strokeWidth={1.6} aria-hidden="true" />
          <p className="trade-stage-invite">Paste a chart</p>
          <p className="trade-stage-how">
            Ctrl+V, drop a picture here, or{' '}
            <button type="button" className="link-button" data-testid="entry-add-picture" onClick={pick}>
              choose a file
            </button>
          </p>
        </div>
        {picker}
      </section>
    )
  }

  const step = (delta: -1 | 1): void => {
    const next = items[at + delta]
    if (!next) return
    // Drawn now, and the keyboard kept on the stage: the next ← → must find the new picture already there.
    flushSync(() => setChosen(next.id))
    stage.current?.querySelector<HTMLElement>('.viewer-frame')?.focus({ preventScroll: true })
  }
  /** ← → on the stage while the picture fits (zoomed in, the viewer keeps them to move the picture). */
  const onStageKey = (event: ReactKeyboardEvent<HTMLDivElement>): void => {
    if ((event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') || event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return
    if (!(event.target instanceof HTMLElement) || !event.target.classList.contains('viewer-frame')) return
    event.preventDefault()
    event.stopPropagation()
    step(event.key === 'ArrowLeft' ? -1 : 1)
  }

  const shot = showing.shot
  const size: Size | null = shot ? (shot.width && shot.height ? { width: shot.width, height: shot.height } : measured?.id === shot.id ? measured.size : null) : null
  const label = shot ? (shot.caption ? `${ROLE_NAMES[shot.role]} picture: ${shot.caption}` : showing.own ? `${ROLE_NAMES[shot.role]} picture of this trade` : 'The day’s chart') : 'This trade on the day’s chart'

  return (
    <section className="trade-stage" aria-label="Chart and pictures" data-testid="entry-shots" data-count={shots.length}>
      <div ref={stage} className="trade-stage-view" data-testid="entry-shot" data-shot={showing.id} data-role={shot?.role} data-own={showing.own || undefined} onKeyDown={onStageKey}>
        {shot && missing === shot.id ? (
          <div className="trade-stage-missing" role="status">
            Picture file missing
          </div>
        ) : shot ? (
          <Stage label={label} size={size} pictureKey={shot.id} testId="entry-stage">
            <StagePicture
              key={shot.id}
              attachmentId={shot.attachmentId}
              alt={shot.caption}
              width={shot.width}
              height={shot.height}
              onSize={(next) => setMeasured({ id: shot.id, size: next })}
              onMissing={() => setMissing(shot.id)}
            />
          </Stage>
        ) : (
          <Stage label={label} size={null} aspect={DRAWN_ASPECT} pictureKey={DRAWN} testId="entry-stage">
            <EntryChart entryId={entryId} view="trade" aspect={DRAWN_ASPECT} className="trade-stage-drawn" />
          </Stage>
        )}
      </div>

      <div className="trade-strip" data-testid="entry-strip">
        {items.length > 1 ? (
          <div className="trade-thumbs" role="group" aria-label="Pictures of this trade">
            {items.map((item) => (
              <button
                key={item.id}
                type="button"
                className={`trade-thumb${item.id === showing.id ? ' is-showing' : ''}`}
                aria-pressed={item.id === showing.id}
                aria-label={item.shot ? `Show ${item.shot.caption || `the ${ROLE_NAMES[item.shot.role]} picture`}` : 'Show the trade on the day’s chart'}
                title={item.shot ? item.shot.caption || ROLE_NAMES[item.shot.role] : 'The trade on the day’s chart'}
                data-testid="entry-thumb"
                data-shot={item.id}
                onClick={() => setChosen(item.id)}
              >
                {item.shot ? <ShotImage shot={item.shot} variant="preview" /> : <EntryChart entryId={entryId} view="trade" aspect={DRAWN_ASPECT} />}
              </button>
            ))}
          </div>
        ) : null}
        {shot && showing.own ? <ShotLine key={shot.id} entryId={entryId} shot={shot} /> : <span className="trade-strip-note">{shot ? 'From the day’s page' : ''}</span>}
        <button type="button" className="entry-quiet trade-add-picture" data-testid="entry-add-picture" onClick={pick}>
          <Plus size={14} aria-hidden="true" />
          Picture
        </button>
        {picker}
      </div>
    </section>
  )
}

/** Under the stage, for one of the trade's own pictures: its caption, its role, Remove. */
function ShotLine({ entryId, shot }: { entryId: string; shot: Shot }) {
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
    <div className="trade-shot-line">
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
