/**
 * The saved views, opened from the list's "⋯" menu: built-in views first, then his own. A view is the lens plus the
 * arrangement; choosing one puts both in place (actions.ts `applySavedView`; the $ | R choice
 * stays his). "Save this view…" names what is showing. One of his own, while it is the view
 * showing, can be renamed or removed here; removing offers Undo and changes nothing on screen.
 */
import { useRef, useState, type FormEvent } from 'react'
import type { SavedView } from '@shared/trades/types'
import { MenuList, Popover, type MenuEntry } from '../../components/ui'
import { newId } from '../../lib/ids'
import { announce, toast } from '../../state/actions'
import { applySavedView, saveConfig } from '../actions'
import { getTrades, useTrades } from '../store'
import { MAX_VIEW_NAME, viewName, withoutView, withRenamedView, withRestoredView, withSavedView } from './views'

function removeView(view: SavedView, back: HTMLElement | null): void {
  back?.focus()
  const at = getTrades().config.views.findIndex((each) => each.id === view.id)
  void saveConfig((config) => withoutView(config, view.id))
  toast(`Removed the view “${view.name}”`, { action: { label: 'Undo', run: () => void saveConfig((config) => withRestoredView(config, view, at)) } })
  announce('View removed.')
}

export function SavedViewMenu({ anchor, onClose }: { anchor: HTMLElement | null; onClose: () => void }) {
  const views = useTrades((s) => s.config.views)
  const activeId = useTrades((s) => s.config.ui.activeViewId)
  const button = useRef(anchor)
  button.current = anchor
  const name = useRef<HTMLInputElement>(null)
  type Open = 'menu' | 'save' | 'rename' | null
  const [open, setOpenState] = useState<Open>('menu')
  // The value as it is this instant: a menu item sets it and the menu's own closing reads it straight after.
  const openNow = useRef<Open>('menu')
  // Closed for good (a view chosen, Esc, a click outside): the list's menu takes this panel away.
  const setOpen = (next: Open | ((now: Open) => Open)): void => {
    const value = typeof next === 'function' ? next(openNow.current) : next
    openNow.current = value
    setOpenState(value)
    if (value === null) onClose()
  }
  const active = views.find((view) => view.id === activeId) ?? null
  const own = views.filter((view) => !view.builtIn)

  const choose = (view: SavedView): void => {
    applySavedView(view.id)
    announce(`${view.name}.`)
    button.current?.focus()
  }
  const item = (view: SavedView): MenuEntry => ({ label: view.name, checked: view.id === activeId, onSelect: () => choose(view) })
  const entries: MenuEntry[] = views.filter((view) => view.builtIn).map(item)
  if (own.length > 0) entries.push({ kind: 'separator' }, { kind: 'label', label: 'Yours' }, ...own.map(item))
  entries.push({ kind: 'separator' }, { label: 'Save this view…', onSelect: () => setOpen('save') })
  if (active && !active.builtIn) {
    entries.push({ label: `Rename “${active.name}”…`, onSelect: () => setOpen('rename') }, { label: `Remove “${active.name}”`, onSelect: () => removeView(active, button.current) })
  }

  const close = (): void => {
    setOpen(null)
    button.current?.focus()
  }
  const submit = (event: FormEvent): void => {
    event.preventDefault()
    const typed = viewName(name.current?.value ?? '')
    // Nothing typed: the box stays, with the caret in it. No complaint.
    if (typed === '') return void name.current?.focus()
    if (open === 'rename' && active) {
      void saveConfig((config) => withRenamedView(config, active.id, typed))
      announce(`Renamed to ${typed}.`)
    } else {
      void saveConfig((config) => withSavedView(config, typed, newId()))
      announce(`Saved the view ${typed}.`)
    }
    close()
  }

  return (
    <>
      <Popover anchor={button.current} open={open === 'menu'} onClose={() => setOpen(null)} align="end" role="menu" label="Saved views" className="log-menu">
        {/* "Save this view…" and "Rename…" swap the menu for the name box instead of closing. */}
        <MenuList entries={entries} onDone={() => setOpen((now) => (now === 'menu' ? null : now))} />
      </Popover>
      <Popover anchor={button.current} open={open === 'save' || open === 'rename'} onClose={() => setOpen(null)} align="end" label={open === 'rename' ? 'Rename this view' : 'Save this view'} className="log-name">
        <form onSubmit={submit}>
          <label htmlFor="log-view-name">{open === 'rename' ? 'New name' : 'Name this view'}</label>
          <div className="log-name-line">
            <input
              ref={name}
              id="log-view-name"
              type="text"
              // Remounted for each use, so the box starts from the right words without being controlled.
              key={open ?? 'closed'}
              defaultValue={open === 'rename' ? (active?.name ?? '') : ''}
              placeholder="For example, London longs"
              maxLength={MAX_VIEW_NAME}
              autoComplete="off"
              spellCheck={false}
              data-autofocus
              data-testid="log-view-name"
            />
            <button type="submit" className="primary-button" data-testid="log-view-save">
              {open === 'rename' ? 'Rename' : 'Save'}
            </button>
          </div>
          {open === 'save' ? <p className="log-name-help">Keeps the accounts, period, filters, grouping and sort showing now.</p> : null}
        </form>
      </Popover>
    </>
  )
}
