/**
 * Accounts: a row per account (colour, name, firm, kind, size, the other names he writes it
 * by, "e1" for "Apex Eval 1", which the paragraph reader reads as it, and the names it has in
 * imported files, as small chips he can take off), Archive and Bring back, "Add
 * account" and "Add several…". An account no entry uses can be removed; one in use stays (the
 * main process refuses to drop it anyway) and the row says so calmly, offering Archive instead.
 * Archived accounts sit folded at the bottom: they stay on old entries and leave the pickers.
 */
import { Archive, Plus, X } from 'lucide-react'
import { useMemo, useState } from 'react'
import { MAX_ACCOUNTS } from '@shared/trades/sanitize'
import type { Account, AccountKind } from '@shared/trades/types'
import { IconButton } from '../../components/ui'
import { newId } from '../../lib/ids'
import { count as countText } from '../format'
import { useAllEntries, useConfig } from '../select'
import { getTrades } from '../store'
import { WholeField } from '../ui/fields'
import { accountUse, KIND_NAMES, namesFor, oneLine, sizeText, withAccount, withAccountAliases, withNewAccount, withoutAccount, withoutPlatformId, withSeveralAccounts } from './model'
import { SizeField } from './SizeField'
import { change } from './save'
import { AliasField, ColorButton, Fold, KindSelect, SectionHead, SetupText } from './parts'

function AccountRow({ account, used, focusName, onArchive }: { account: Account; used: number; focusName: boolean; onArchive: () => void }) {
  const [kept, setKept] = useState(false)
  const set = (patch: Partial<Account>): void => void change((config) => withAccount(config, account.id, patch))
  const remove = (): void => {
    if (used > 0) {
      setKept(true)
      return
    }
    void change((config) => withoutAccount(config, account.id)).then(() => {
      // Main keeps an account a trashed entry still uses: then it is still here, and the row says why.
      if (getTrades().config.accounts.some((each) => each.id === account.id)) setKept(true)
    })
  }
  const name = account.name || 'this account'
  return (
    <div className="setup-row setup-account" data-testid="setup-account" data-id={account.id}>
      <ColorButton color={account.color} name={name} onChange={(color) => set({ color })} />
      <SetupText
        className="setup-account-name"
        value={account.name}
        label="Account name"
        required
        tidy={oneLine}
        autoFocus={focusName}
        testId="setup-account-name"
        onCommit={(text) => set({ name: oneLine(text) })}
      />
      <span className="setup-account-details">
        <SetupText className="setup-account-firm" value={account.firm} label={`Firm of ${name}`} placeholder="Firm" tidy={oneLine} testId="setup-account-firm" onCommit={(text) => set({ firm: oneLine(text) })} />
        <KindSelect value={account.kind} label={`Kind of ${name}`} testId="setup-account-kind" onChange={(kind) => set({ kind })} />
        <SizeField value={account.sizeCents} label={`Size of ${name}`} testId="setup-account-size" onCommit={(sizeCents) => set({ sizeCents })} />
      </span>
      <span className="setup-account-aliases">
        <AliasField
          aliases={account.aliases ?? []}
          name={account.name}
          forName={name}
          more="+ other names"
          placeholder="Also written as, e.g. e1"
          testId="setup-account-aliases"
          onCommit={(aliases) => void change((config) => withAccountAliases(config, account.id, aliases.join(',')))}
        />
      </span>
      {(account.platformIds ?? []).length > 0 ? (
        // The names an import knows this account by (the copier's file names it so). Taken off, the next file asks again.
        <span className="setup-account-platforms" role="group" aria-label={`Names of ${name} in imported files`} data-testid="setup-account-platforms">
          <span className="setup-platforms-lead">In files as</span>
          {(account.platformIds ?? []).map((platform) => (
            <span key={platform} className="setup-platform" data-testid="setup-account-platform">
              <span className="setup-platform-name">{platform}</span>
              <button
                type="button"
                className="setup-platform-remove"
                aria-label={`Remove ${platform} from ${name}`}
                title="Remove: the next file with this account asks again"
                onClick={() => void change((config) => withoutPlatformId(config, account.id, platform))}
              >
                <X size={11} aria-hidden="true" />
              </button>
            </span>
          ))}
        </span>
      ) : null}
      <span className="setup-row-end">
        {used > 0 ? <span className="setup-meta num" title={`${name} is on ${countText(used, 'entry', 'entries')}`}>{countText(used, 'entry', 'entries')}</span> : null}
        <IconButton label={`Archive ${name}`} onClick={onArchive} data-testid="setup-account-archive">
          <Archive size={15} />
        </IconButton>
        <IconButton label={`Remove ${name}`} onClick={remove} data-testid="setup-account-remove">
          <X size={15} />
        </IconButton>
      </span>
      {kept ? (
        <p className="setup-note setup-account-kept" role="status" data-testid="setup-account-kept">
          {used > 0 ? `${name} is on ${countText(used, 'entry', 'entries')}, so it stays.` : `${name} is on an entry in Trash, so it stays.`} Archive takes it out of the pickers and keeps it on those entries.{' '}
          <button type="button" className="link-button" onClick={onArchive}>
            Archive it
          </button>
        </p>
      ) : null}
    </div>
  )
}

function ArchivedRow({ account }: { account: Account }) {
  return (
    <div className="setup-row setup-account is-archived" data-testid="setup-account-archived" data-id={account.id}>
      <span className="setup-color is-static" aria-hidden="true">
        <span className={`account-dot is-${account.color}`} />
      </span>
      <span className="setup-archived-name">{account.name || 'Unnamed account'}</span>
      <span className="setup-archived-meta">{[account.firm, KIND_NAMES[account.kind], sizeText(account.sizeCents)].filter(Boolean).join(' · ')}</span>
      <button type="button" className="small-button setup-bring-back" onClick={() => void change((config) => withAccount(config, account.id, { archived: false }))}>
        Bring back
      </button>
    </div>
  )
}

/** "Add several…": a firm, a kind, a size and a count make "Apex Eval 1" to "Apex Eval 5". */
function AddSeveral({ onDone }: { onDone: () => void }) {
  const config = useConfig()
  const [firm, setFirm] = useState('')
  const [kind, setKind] = useState<AccountKind>('evaluation')
  const [size, setSize] = useState<number | null>(null)
  const [howMany, setHowMany] = useState<number | null>(3)
  const room = MAX_ACCOUNTS - config.accounts.length
  const count = Math.min(howMany ?? 0, room, 50)
  const names = useMemo(() => namesFor(firm, kind, count, config.accounts), [firm, kind, count, config.accounts])
  const add = (): void => {
    if (count < 1) return
    void change((now) => withSeveralAccounts(now, { firm, kind, sizeCents: size, count }, newId))
    onDone()
  }
  return (
    <div className="setup-several" role="group" aria-label="Add several accounts" data-testid="setup-add-several">
      <div className="setup-several-fields">
        <label className="setup-field">
          <span>Firm</span>
          <input
            type="text"
            className="setup-input"
            value={firm}
            maxLength={60}
            placeholder="Apex"
            autoComplete="off"
            spellCheck={false}
            autoFocus
            data-testid="setup-several-firm"
            onChange={(event) => setFirm(event.target.value)}
          />
        </label>
        <label className="setup-field">
          <span>Kind</span>
          <KindSelect value={kind} label="Kind" testId="setup-several-kind" onChange={setKind} />
        </label>
        <label className="setup-field">
          <span>Size</span>
          <SizeField value={size} label="Size" testId="setup-several-size" onCommit={setSize} />
        </label>
        <label className="setup-field setup-field-count">
          <span>How many</span>
          <WholeField value={howMany} label="How many" max={50} testId="setup-several-count" onCommit={setHowMany} />
        </label>
      </div>
      <p className="setup-help" aria-live="polite" data-testid="setup-several-preview">
        {count < 1
          ? room < 1
            ? 'The journal holds 200 accounts at most, and it has that many.'
            : 'Say how many to add.'
          : count === 1
            ? `Adds ${names[0]}.`
            : `Adds ${names[0]} to ${names[names.length - 1]}${names.length > 2 ? `, ${names.length} accounts` : ''}.`}
      </p>
      <div className="setup-actions">
        <button type="button" className="primary-button" disabled={count < 1} onClick={add} data-testid="setup-several-add">
          {count === 1 ? 'Add the account' : `Add ${count} accounts`}
        </button>
        <button type="button" className="ghost-button setup-quiet-button" onClick={onDone}>
          Cancel
        </button>
      </div>
    </div>
  )
}

export function AccountsSection() {
  const config = useConfig()
  const entries = useAllEntries()
  const use = useMemo(() => accountUse(entries), [entries])
  const [several, setSeveral] = useState(false)
  const [added, setAdded] = useState<string | null>(null)
  const live = config.accounts.filter((account) => !account.archived)
  const archived = config.accounts.filter((account) => account.archived)
  const full = config.accounts.length >= MAX_ACCOUNTS

  const archive = (id: string): void => void change((now) => withAccount(now, id, { archived: true }))

  return (
    <section className="setup-section" aria-labelledby="setup-accounts-title" data-testid="setup-accounts">
      <SectionHead id="setup-accounts-title" title="Accounts">
        The accounts you trade, so money can be added up for each one. Entries work without them.
      </SectionHead>
      {live.length === 0 ? (
        <p className="setup-empty" data-testid="setup-accounts-empty">
          {archived.length > 0 ? 'Every account is archived.' : 'No accounts yet.'} Add the ones you trade when you want money for each.
        </p>
      ) : (
        <div className="setup-rows" data-testid="setup-account-list">
          {live.map((account) => (
            <AccountRow key={account.id} account={account} used={use.get(account.id) ?? 0} focusName={account.id === added} onArchive={() => archive(account.id)} />
          ))}
        </div>
      )}
      {several ? (
        <AddSeveral onDone={() => setSeveral(false)} />
      ) : (
        <div className="setup-actions">
          <button
            type="button"
            className="small-button"
            disabled={full}
            data-testid="setup-add-account"
            onClick={() => {
              const id = newId()
              setAdded(id)
              void change((now) => withNewAccount(now, id))
            }}
          >
            <Plus size={13} aria-hidden="true" />
            Add account
          </button>
          <button type="button" className="ghost-button setup-quiet-button" disabled={full} data-testid="setup-add-several-open" onClick={() => setSeveral(true)}>
            Add several…
          </button>
        </div>
      )}
      <Fold label="Archived" count={archived.length} testId="setup-accounts-archived">
        <p className="setup-help">Still on the entries that used them; out of the pickers.</p>
        {archived.map((account) => (
          <ArchivedRow key={account.id} account={account} />
        ))}
      </Fold>
    </section>
  )
}
