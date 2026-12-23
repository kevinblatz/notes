/**
 * Lists: setups, confluences, states of mind and mistakes. The reader knows an item by its name
 * and by the words under "also written as", so a word added here is read from the next Enter in
 * the box on (an old paragraph too, when it is read again). Renaming keeps the id, so old entries
 * show the new name. Used items are archived, never deleted. A name or a word that two items
 * would both answer to is pointed out quietly, never refused.
 */
import { Archive } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { DEFAULT_CONFLUENCES, DEFAULT_MISTAKES, DEFAULT_SETUPS, DEFAULT_STATES } from '@shared/trades/defaults'
import type { ListItem } from '@shared/trades/types'
import { IconButton, Segmented } from '../../components/ui'
import { newId } from '../../lib/ids'
import { useConfig } from '../select'
import { useTrades } from '../store'
import { isStartingList, LIST_KEYS, LIST_NAMES, listClashes, oneLine, openingList, resetList, withItem, withNewItem, type Clash, type ListKey } from './model'
import { change } from './save'
import { AddLine, AliasField, Fold, ResetLine, SectionHead, SetupText } from './parts'

const STARTING: Record<ListKey, readonly ListItem[]> = { setups: DEFAULT_SETUPS, confluences: DEFAULT_CONFLUENCES, states: DEFAULT_STATES, mistakes: DEFAULT_MISTAKES }

/** The list shown last, while the window is open: coming back to Lists finds it where he left it. */
let lastList: ListKey = 'setups'

function clashText(clashes: readonly Clash[], list: ListKey): string {
  const first = clashes[0]!
  const where = first.otherList === list ? '' : ` in ${LIST_NAMES[first.otherList].tab}`
  const more = clashes.length > 1 ? ` (and ${clashes.length - 1} more)` : ''
  return `“${first.word}” also reads as ${first.otherName}${where}${more}.`
}

function ItemRow({ list, item, clashes }: { list: ListKey; item: ListItem; clashes: readonly Clash[] | undefined }) {
  const set = (patch: Partial<ListItem>): void => void change((now) => withItem(now, list, item.id, patch))
  const name = item.name || `this ${LIST_NAMES[list].one}`
  return (
    <div className="setup-row setup-item" data-testid="setup-item" data-id={item.id}>
      <SetupText className="setup-item-name" value={item.name} label={`Name of ${name}`} required tidy={oneLine} testId="setup-item-name" onCommit={(text) => set({ name: oneLine(text) })} />
      <AliasField aliases={item.aliases} name={item.name} forName={name} testId="setup-item-aliases" onCommit={(aliases) => set({ aliases })} />
      <span className="setup-row-end">
        <IconButton label={`Archive ${name}`} data-testid="setup-item-archive" onClick={() => set({ archived: true })}>
          <Archive size={14} />
        </IconButton>
      </span>
      {clashes && clashes.length > 0 ? (
        <p className="setup-note" data-testid="setup-item-clash">
          {clashText(clashes, list)}
        </p>
      ) : null}
    </div>
  )
}

export function ListsSection() {
  const config = useConfig()
  // A picker's "Edit list…" names its list (`openSetup('lists', list)`); otherwise the one shown last.
  const asked = useTrades((s) => s.setupList)
  const [list, setList] = useState<ListKey>(() => (lastList = openingList(asked, lastList)))
  useEffect(() => {
    if (asked === null) return
    lastList = asked
    setList(asked)
    setAlready(null)
  }, [asked])
  const [already, setAlready] = useState<string | null>(null)
  const names = LIST_NAMES[list]
  const items = config[list]
  const shown = items.filter((item) => !item.archived)
  const archived = items.filter((item) => item.archived)
  const clashes = useMemo(() => listClashes(config), [config])

  const choose = (next: ListKey): void => {
    lastList = next
    setList(next)
    setAlready(null)
  }

  return (
    <section className="setup-section" aria-labelledby="setup-lists-title" data-testid="setup-lists" data-list={list}>
      <SectionHead id="setup-lists-title" title="Lists">
        The words the journal knows. It reads an item by its name and by what it is also written as; a word added here is read from your next entry.
      </SectionHead>
      <div className="setup-list-choice">
        <Segmented value={list} label="List" onChange={choose} options={LIST_KEYS.map((key) => ({ value: key, label: LIST_NAMES[key].tab }))} />
      </div>
      {shown.length === 0 ? (
        <p className="setup-empty">No {names.many} in use. Add one below, or bring one back.</p>
      ) : (
        <div className="setup-rows" data-testid="setup-item-list">
          {shown.map((item) => (
            <ItemRow key={`${list}:${item.id}`} list={list} item={item} clashes={clashes.get(`${list}:${item.id}`)} />
          ))}
        </div>
      )}
      <AddLine
        key={list}
        label={`A new ${names.one}`}
        placeholder={`Add a ${names.one}, then Enter`}
        testId="setup-item-add"
        onAdd={(text) => {
          let existing: ListItem | null = null
          void change((now) => {
            const made = withNewItem(now, list, newId(), text)
            existing = made.existing
            return made.config
          })
          const found = existing as ListItem | null
          setAlready(found ? `${found.name} is already in the list${found.archived ? '; it is back now' : ''}.` : null)
        }}
      />
      {already ? (
        <p className="setup-note" role="status" data-testid="setup-item-already">
          {already}
        </p>
      ) : null}
      <Fold key={`archived:${list}`} label="Archived" count={archived.length} testId="setup-items-archived">
        <p className="setup-help">Still shown on the entries that have them; out of the pickers and not read in new words.</p>
        {archived.map((item) => (
          <div key={item.id} className="setup-row is-archived" data-testid="setup-item-archived" data-id={item.id}>
            <span className="setup-archived-name">{item.name}</span>
            <button type="button" className="small-button setup-bring-back" onClick={() => void change((now) => withItem(now, list, item.id, { archived: false }))}>
              Bring back
            </button>
          </div>
        ))}
      </Fold>
      <ResetLine
        key={`reset:${list}`}
        label="Reset to the starting list"
        disabled={isStartingList(items, STARTING[list])}
        question={`Put the starting ${names.many} back as they first were? ${names.tab} you added are archived, so the entries that have them keep them.`}
        testId="setup-list-reset"
        onReset={() => void change((now) => ({ ...now, [list]: resetList(now[list], STARTING[list]) }))}
      />
    </section>
  )
}
