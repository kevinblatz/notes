/**
 * One thing he told Q at the chart ("Looking at an MES long", "I'm in", "I'm out"), as it stands among
 * his notes: on the day's page and on the trade it is linked to. His words, faintly "to Q", and the
 * chart frame saved with them when there is one. A click on the words opens what can be done with them.
 */
import { useEffect, useRef, useState } from 'react'
import { MenuList, Popover, type MenuEntry } from '../../components/ui'
import { toast } from '../../state/actions'
import { openEntry } from '../../trades/actions'
import type { Moment } from '../research/decisions'
import { linkMoment, readMomentImage, removeMoment, writeMoment } from '../research/moments'
import './said.css'

const failed = (): void => void toast('That could not be saved. Nothing was changed.')

/** Removed, with its frame; Undo puts both back. */
async function remove({ id, ...moment }: Moment): Promise<void> {
  const image = moment.image ? await readMomentImage(id).catch(() => undefined) : undefined
  await removeMoment(id)
  toast('Removed', { action: { label: 'Undo', run: () => void writeMoment(moment, image).catch(failed) } })
}

function Frame({ id }: { id: string }) {
  const [image, setImage] = useState('')
  const [large, setLarge] = useState(false)
  useEffect(() => {
    let live = true
    readMomentImage(id).then(
      (read) => live && setImage(read ?? ''),
      () => undefined
    )
    return () => {
      live = false
    }
  }, [id])
  return image ? (
    <button type="button" className={`said-frame${large ? ' is-large' : ''}`} aria-label="The chart then" aria-expanded={large} onClick={() => setLarge(!large)}>
      <img src={image} alt="" />
    </button>
  ) : null
}

/** `trade`: it stands on the page of the trade it is linked to. */
export function SaidToQ({ moment, trade = false }: { moment: Moment; trade?: boolean }) {
  const [open, setOpen] = useState(false)
  const words = useRef<HTMLButtonElement>(null)
  const { id, entryId } = moment
  const linked: MenuEntry[] = !entryId ? [] : trade ? [{ label: 'Not this trade', onSelect: () => void linkMoment(id).catch(failed) }] : [{ label: 'Open the trade', onSelect: () => openEntry(entryId) }]
  return (
    <span className="said">
      {moment.image ? <Frame id={id} /> : null}
      <button ref={words} type="button" className="said-words" aria-haspopup="menu" aria-expanded={open} data-testid="said-to-q" data-kind={moment.kind} onClick={() => setOpen(!open)}>
        {moment.text} <span className="said-to">to Q</span>
      </button>
      <Popover anchor={words.current} open={open} onClose={() => setOpen(false)} role="menu" label="Told Q">
        <MenuList
          onDone={() => setOpen(false)}
          entries={[...linked, { label: 'Remove', danger: true, onSelect: () => void remove(moment).catch(failed) }]}
        />
      </Popover>
    </span>
  )
}
