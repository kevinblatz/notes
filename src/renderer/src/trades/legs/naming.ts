/**
 * "Name them" as one step he can take back: the new accounts (and group) go into the journal's
 * setup, the counted leg is replaced by one leg per account, and one Ctrl+Z (or a failed write)
 * takes all of it back, the accounts included, as long as no entry has come to use them.
 *
 * The journal's undo stack only knows entries, so this watches for the entry's legs to be back
 * where they were when its undo step goes, and then takes the new accounts back out itself.
 */
import { setByHand } from '@shared/trades/reader/apply'
import type { Account, AccountGroup, Leg } from '@shared/trades/types'
import { announce } from '../../state/actions'
import { saveConfig, updateEntry } from '../actions'
import { entryById, getTrades, useTrades } from '../store'

export const NAME_THEM = 'Name them'

/** Make the accounts, then put them on the entry in place of the counted leg. Resolves true when both are stored. */
export async function nameThemInJournal(entryId: string, legId: string, made: { accounts: Account[]; group: AccountGroup | null; legs: Leg[] }): Promise<boolean> {
  const ids = new Set(made.accounts.map((account) => account.id))
  const fresh = made.legs.filter((leg) => leg.accountId !== null && ids.has(leg.accountId))
  const savedConfig = saveConfig((config) => ({ ...config, accounts: [...config.accounts, ...made.accounts], groups: made.group ? [...config.groups, made.group] : config.groups }))
  const before = entryById(entryId)?.data
  if (!before) return false
  const savedEntry = updateEntry(
    entryId,
    (data) => {
      if (!data.legs.some((leg) => leg.id === legId)) return data
      return setByHand(
        data,
        'legs',
        data.legs.flatMap((leg) => (leg.id === legId ? fresh : [leg])),
        getTrades().config
      )
    },
    { undoLabel: NAME_THEM }
  )
  watchForUndo(entryId, before.legs, made)
  const [configOk, entryOk] = await Promise.all([savedConfig, savedEntry])
  if (configOk && entryOk) announce(`${made.accounts.length === 1 ? 'Account' : `${made.accounts.length} accounts`} named.`)
  return configOk && entryOk
}

/** Until the "Name them" step leaves the undo stack: when it goes and the legs are as they were, the new accounts go too. */
function watchForUndo(entryId: string, legsBefore: readonly Leg[], made: { accounts: Account[]; group: AccountGroup | null }): void {
  const was = JSON.stringify(legsBefore)
  const stepOf = (undo: ReturnType<typeof getTrades>['undo']) => undo.find((step) => step.kind === 'data' && step.id === entryId && step.label === NAME_THEM && JSON.stringify(step.before.legs) === was)
  let seen = stepOf(getTrades().undo) !== undefined
  const off = useTrades.subscribe((state) => {
    const step = stepOf(state.undo)
    if (step) {
      seen = true
      return
    }
    if (!seen) return
    off()
    // Undo takes the step off the stack, then puts the data back in the same moment: look once that is done.
    queueMicrotask(() => {
      const now = entryById(entryId)?.data
      if (!now || JSON.stringify(now.legs) !== was) return
      takeAccountsBack(made)
    })
  })
}

function takeAccountsBack(made: { accounts: Account[]; group: AccountGroup | null }): void {
  const state = getTrades()
  const used = new Set<string>()
  for (const entry of [...Object.values(state.entries), ...(state.draft ? [state.draft] : [])]) for (const leg of entry.data.legs) if (leg.accountId) used.add(leg.accountId)
  const gone = new Set(made.accounts.filter((account) => !used.has(account.id)).map((account) => account.id))
  if (gone.size === 0 && !made.group) return
  void saveConfig((config) => ({
    ...config,
    accounts: config.accounts.filter((account) => !gone.has(account.id)),
    groups: config.groups.filter((group) => group.id !== made.group?.id).map((group) => ({ ...group, members: group.members.filter((member) => !gone.has(member.accountId)) }))
  }))
}
