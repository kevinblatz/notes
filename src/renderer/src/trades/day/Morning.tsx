/**
 * Before the open (DAY.md 5.3.3): his morning pictures, shown at a real size (a click opens the
 * app's zoom), and a few lines of plan. Pictures come by paste, drop or a chosen file and are
 * kept on the day's own record with role 'morning' (never on a trade, never counted as one);
 * the plan is `dayNotes.morning`. With nothing there it is one quiet line; with nothing there and
 * his plan on this date's page in the other calendar, that line opens it (a picture dropped on it
 * still lands here).
 */
import { X } from 'lucide-react'
import { useRef } from 'react'
import { otherBook } from '@shared/trades/book'
import { emptyDayNotes } from '@shared/trades/sanitize'
import type { Book, DayKey, Entry } from '@shared/trades/types'
import { IconButton } from '../../components/ui'
import { imageFilesFrom } from '../../lib/images'
import { announce, openImagePreview } from '../../state/actions'
import { addDayPictures, updateDay } from '../actions'
import { useDayRecord } from '../select'
import { ShotImage } from '../ui/ShotImage'
import { Elsewhere } from './Elsewhere'
import { morningOn } from './model'
import { useSavedField } from './useSavedField'

const pictures = (files: Iterable<File>): File[] => [...files].filter((file) => file.type.startsWith('image/'))

/** `book`: whose page of the date (DayPage's own), so the plan always lands in that calendar, also when saved as the page closes. */
export function Morning({ day, book, record }: { day: DayKey; book: Book; record: Entry | null }) {
  const input = useRef<HTMLInputElement>(null)
  const shots = (record?.data.shots ?? []).filter((shot) => shot.role === 'morning')
  const plan = record?.data.dayNotes?.morning ?? ''
  const { field, inside } = useSavedField(plan, (text) => updateDay(day, (data) => ({ ...data, dayNotes: { ...(data.dayNotes ?? emptyDayNotes()), morning: text } }), { undoLabel: 'The plan', joinUndo: true, book, hold: true }))
  // The heading comes and goes when he is out of the plan, never while he types in it.
  const nothing = shots.length === 0 && plan.trim() === ''
  const asEntered = useRef(nothing)
  if (!inside || shots.length > 0) asEntered.current = nothing
  const empty = asEntered.current
  const elsewhere = morningOn(useDayRecord(day, otherBook(book)))

  const remove = (id: string): void => {
    announce('Picture removed.')
    void updateDay(day, (data) => ({ ...data, shots: data.shots.filter((shot) => shot.id !== id) }), { undoLabel: 'Remove picture', book, hold: true })
  }

  return (
    <section
      className={`dp-morning${empty ? ' is-empty' : ''}`}
      aria-label="Before the open"
      data-testid="day-morning"
      onDragOver={(event) => {
        if ([...event.dataTransfer.items].some((item) => item.kind === 'file' && item.type.startsWith('image/'))) event.preventDefault()
      }}
      onDrop={(event) => {
        const files = imageFilesFrom(event.dataTransfer)
        if (files.length === 0) return
        event.preventDefault()
        event.stopPropagation()
        void addDayPictures(day, files, 'morning', book)
      }}
      onPaste={(event) => {
        // A picture and no words on the clipboard: a morning chart. Words are pasted into the plan as usual.
        const files = imageFilesFrom(event.clipboardData)
        if (files.length === 0 || event.clipboardData.getData('text/plain') !== '') return
        event.preventDefault()
        event.stopPropagation()
        void addDayPictures(day, files, 'morning', book)
      }}
    >
      {empty ? null : <h2 className="dp-h">Before the open</h2>}
      {shots.length > 0 ? (
        <div className="dp-morning-shots">
          {shots.map((shot) => (
            <figure key={shot.id} className="dp-shot" data-testid="day-morning-shot">
              <ShotImage shot={shot} variant="full" onOpen={() => openImagePreview(shot.attachmentId, shot.caption)} className="dp-shot-image" />
              <IconButton label="Remove picture" className="dp-shot-remove" onClick={() => remove(shot.id)}>
                <X size={14} />
              </IconButton>
            </figure>
          ))}
        </div>
      ) : null}
      {nothing && !inside && elsewhere !== null ? (
        <Elsewhere day={day} book={otherBook(book)} what={elsewhere} testId="day-plan-elsewhere" />
      ) : (
        <div className="dp-morning-line">
          <textarea
            {...field}
            className="dp-words-input dp-plan"
            rows={1}
            placeholder={empty ? 'Before the open: your plan. Paste or drop the morning charts here.' : 'Your plan for the day'}
            aria-label="The plan before the open"
            spellCheck={false}
            data-testid="day-plan"
          />
          <button type="button" className="link-button dp-quiet-link dp-morning-add" onClick={() => input.current?.click()} data-testid="day-morning-add">
            Add a picture
          </button>
          <input
            ref={input}
            type="file"
            accept="image/*"
            multiple
            hidden
            onChange={(event) => {
              const files = pictures(event.currentTarget.files ?? [])
              event.currentTarget.value = ''
              if (files.length > 0) void addDayPictures(day, files, 'morning', book)
            }}
            data-testid="day-morning-file"
          />
        </div>
      )}
    </section>
  )
}
