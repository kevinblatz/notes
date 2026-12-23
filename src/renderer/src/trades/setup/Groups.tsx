/**
 * Groups: accounts he trades together ("Apex copy"), each member with its usual size (empty: the
 * entry's size). On an entry, the legs editor's group button puts the whole group on at once.
 * A group shows the dots of its members, as the pickers and the Log do.
 */
import { Plus, Trash2, X } from 'lucide-react'
import { useRef, useState } from 'react'
import type { AccountGroup } from '@shared/trades/types'
import { IconButton } from '../../components/ui'
import { newId } from '../../lib/ids'
import { openSetup } from '../actions'
import { count as countText } from '../format'
import { useConfig } from '../select'
import { AccountDots } from '../ui/AccountDots'
import { Picker, type PickerOption } from '../ui/Picker'
import { oneLine, withGroup, withMember, withMemberSize, withNewGroup, withoutGroup, withoutMember } from './model'
import { change } from './save'
import { SectionHead, SetupText, SizeStepper } from './parts'

function GroupCard({ group, focusName }: { group: AccountGroup; focusName: boolean }) {
  const config = useConfig()
  const [picking, setPicking] = useState(false)
  const addButton = useRef<HTMLButtonElement>(null)
  const accounts = new Map(config.accounts.map((account) => [account.id, account]))
  const members = group.members.filter((member) => accounts.has(member.accountId))
  const options: PickerOption[] = config.accounts
    .filter((account) => !account.archived && !group.members.some((member) => member.accountId === account.id))
    .map((account) => ({ id: account.id, label: account.name, hint: account.firm }))
  const set = (next: (now: AccountGroup) => AccountGroup): void => void change((now) => withGroup(now, group.id, next))
  const name = group.name || 'this group'

  return (
    <div className="setup-group" data-testid="setup-group" data-id={group.id}>
      <div className="setup-group-head">
        <SetupText className="setup-group-name" value={group.name} label="Group name" required tidy={oneLine} autoFocus={focusName} testId="setup-group-name" onCommit={(text) => set((now) => ({ ...now, name: oneLine(text) }))} />
        <AccountDots dots={members.map((member) => ({ id: member.accountId, color: accounts.get(member.accountId)!.color }))} max={10} />
        <span className="setup-meta num">{countText(members.length, 'account', 'accounts')}</span>
        <IconButton label={`Remove the group ${name}`} data-testid="setup-group-remove" onClick={() => void change((now) => withoutGroup(now, group.id))}>
          <Trash2 size={14} />
        </IconButton>
      </div>
      {members.length === 0 ? <p className="setup-empty is-inline">No accounts in it yet.</p> : null}
      {members.length > 0 ? (
        <div className="setup-members" role="list" aria-label={`Accounts in ${name}`}>
          {members.map((member) => {
            const account = accounts.get(member.accountId)!
            return (
              <div key={member.accountId} className="setup-member" role="listitem" data-testid="setup-member" data-account={member.accountId}>
                <span className={`account-dot is-${account.color}`} aria-hidden="true" />
                <span className="setup-member-name">
                  {account.name}
                  {account.archived ? <span className="setup-meta"> · archived</span> : null}
                </span>
                <SizeStepper value={member.contracts} label={`Contracts on ${account.name}`} testId="setup-member-size" onChange={(next) => set((now) => withMemberSize(now, member.accountId, next))} />
                <IconButton label={`Take ${account.name} out of ${name}`} data-testid="setup-member-remove" onClick={() => set((now) => withoutMember(now, member.accountId))}>
                  <X size={14} />
                </IconButton>
              </div>
            )
          })}
        </div>
      ) : null}
      <div className="setup-group-foot">
        <button ref={addButton} type="button" className="ghost-button setup-quiet-button" aria-haspopup="dialog" aria-expanded={picking} disabled={options.length === 0} data-testid="setup-member-add" onClick={() => setPicking(!picking)}>
          <Plus size={13} aria-hidden="true" />
          Add an account
        </button>
        {members.length > 0 ? <span className="setup-help is-inline">An empty size means the entry’s size.</span> : null}
      </div>
      <Picker
        anchor={addButton.current}
        open={picking}
        onClose={() => setPicking(false)}
        label={`Add to ${name}`}
        options={options}
        selected={[]}
        lead={0}
        onChange={(ids) => {
          setPicking(false)
          addButton.current?.focus()
          const id = ids[0]
          if (id) set((now) => withMember(now, id))
        }}
      />
    </div>
  )
}

export function GroupsSection() {
  const config = useConfig()
  const [added, setAdded] = useState<string | null>(null)
  const hasAccounts = config.accounts.some((account) => !account.archived)
  return (
    <section className="setup-section" aria-labelledby="setup-groups-title" data-testid="setup-groups">
      <SectionHead id="setup-groups-title" title="Groups">
        Accounts you trade together. On an entry, one click puts the whole group on, each account with its usual size.
      </SectionHead>
      {config.groups.length === 0 ? (
        <p className="setup-empty" data-testid="setup-groups-empty">
          No groups yet.
          {hasAccounts ? null : (
            <>
              {' '}
              A group is made of accounts:{' '}
              <button type="button" className="link-button" onClick={() => openSetup('accounts')}>
                add them first
              </button>
              .
            </>
          )}
        </p>
      ) : (
        <div className="setup-group-list">
          {config.groups.map((group) => (
            <GroupCard key={group.id} group={group} focusName={group.id === added} />
          ))}
        </div>
      )}
      <div className="setup-actions">
        <button
          type="button"
          className="small-button"
          data-testid="setup-add-group"
          onClick={() => {
            const id = newId()
            setAdded(id)
            void change((now) => withNewGroup(now, id))
          }}
        >
          <Plus size={13} aria-hidden="true" />
          Add a group
        </button>
      </div>
    </section>
  )
}
