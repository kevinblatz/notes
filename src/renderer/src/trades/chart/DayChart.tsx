/**
 * STUB (shell). The chart package replaces this file; the name and the props are the contract.
 *
 * The day's chart on the day page (DAY.md 5.3.4, IMPORT.md 5.2): the screenshot of the day he
 * pastes, kept on the day's own record with role 'chart'. The chart package reads the picture's
 * scales and draws every trade of the day on it, numbered. Until then this shows the pictures as
 * they are and takes new ones, so nothing he pastes is lost.
 */
import { useRef } from 'react'
import type { DayKey } from '@shared/trades/types'
import { addDayPictures } from '../actions'
import { useDayRecord } from '../select'
import { ShotImage } from '../ui/ShotImage'

export interface DayChartProps {
  day: DayKey
}

export function DayChart({ day }: DayChartProps) {
  const record = useDayRecord(day)
  const input = useRef<HTMLInputElement>(null)
  const charts = (record?.data.shots ?? []).filter((shot) => shot.role === 'chart')
  const take = (files: FileList | null): void => {
    const pictures = [...(files ?? [])].filter((file) => file.type.startsWith('image/'))
    if (pictures.length > 0) void addDayPictures(day, pictures, 'chart')
  }
  return (
    <section
      className="day-chart"
      data-testid="day-chart"
      aria-label="The day’s chart"
      onDragOver={(event) => {
        if ([...event.dataTransfer.items].some((item) => item.kind === 'file' && item.type.startsWith('image/'))) event.preventDefault()
      }}
      onDrop={(event) => {
        const pictures = [...event.dataTransfer.files].filter((file) => file.type.startsWith('image/'))
        if (pictures.length === 0) return
        event.preventDefault()
        event.stopPropagation()
        void addDayPictures(day, pictures, 'chart')
      }}
      onPaste={(event) => {
        const pictures = [...event.clipboardData.files].filter((file) => file.type.startsWith('image/'))
        if (pictures.length === 0) return
        event.preventDefault()
        void addDayPictures(day, pictures, 'chart')
      }}
    >
      {charts.map((shot) => (
        <ShotImage key={shot.id} shot={shot} variant="full" className="day-chart-picture" />
      ))}
      <p className="day-chart-add">
        <button type="button" className="day-chart-choose" onClick={() => input.current?.click()}>
          {charts.length === 0 ? 'Add the day’s chart' : 'Add another chart'}
        </button>
        <span className="day-chart-hint"> Paste it here, drop it, or choose a file.</span>
        <input ref={input} type="file" accept="image/*" multiple hidden onChange={(event) => take(event.currentTarget.files)} />
      </p>
    </section>
  )
}
