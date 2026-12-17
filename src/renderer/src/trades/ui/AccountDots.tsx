/**
 * Accounts as dots: one per account in its own colour ("●●● 3 evals"), never teal or red
 * (those mean gain and loss). Past `max` dots it ends in "+4". Unnamed accounts are hollow.
 * The dots are decoration: the text beside them says which accounts.
 */
import type { AccountColor } from '@shared/trades/types'

export interface AccountDot {
  /** Stable key: the account's id, or the leg's for unnamed accounts. */
  id: string
  /** Null: counted but not named yet. */
  color: AccountColor | null
}

export function AccountDots({ dots, max = 6 }: { dots: readonly AccountDot[]; max?: number }) {
  if (dots.length === 0) return null
  const shown = dots.slice(0, max)
  const more = dots.length - shown.length
  return (
    <span className="account-dots" aria-hidden="true">
      {shown.map((dot, index) => (
        <span key={`${dot.id}:${index}`} className={`account-dot${dot.color ? ` is-${dot.color}` : ' is-unnamed'}`} />
      ))}
      {more > 0 ? <span className="account-dots-more">+{more}</span> : null}
    </span>
  )
}
