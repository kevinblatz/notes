/**
 * Stats, Accounts (spec 4.1): a card per account in the lens's accounts, in the order of his
 * list (accounts only counted, not named yet, last). Each card has its own small stepped line of
 * running net. A card opens its entries in the Log. With dollars hidden the cards keep their entries
 * and drop their money. There is no total by kind of account: the Eval and Funded switch is that split.
 */
import { useMemo } from 'react'
import { bookOfKind } from '@shared/trades/book'
import { accountCards, type AccountCard } from '@shared/trades/stats'
import type { AccountColor } from '@shared/trades/types'
import { count, kindWord, money, type Unit } from '../format'
import { useConfig, useLensEntries, useQueryContext, useShowingBook, useUnit } from '../select'
import { AccountDots } from '../ui/AccountDots'
import { Money } from '../ui/Money'
import { AccountLine } from './Charts'
import { openKey } from './open'

function Card({ card, color, unit, lineWidth }: { card: AccountCard; color: AccountColor | null; unit: Unit; lineWidth: number }) {
  const cents = unit === 'money' && card.net.n > 0 ? card.net.value : null
  const net = cents === null ? null : money(cents)
  // These are its days in the calendar showing. An eval he called funded later does not say Funded over its days as an eval.
  const showing = useShowingBook()
  const about = [card.firm, card.kind && bookOfKind(card.kind, showing) === showing ? kindWord(card.kind) : null].filter(Boolean).join(' · ')
  return (
    <button type="button" className="account-card" onClick={() => openKey('account', card.key)} aria-label={`${card.label}${about ? `, ${about}` : ''}: ${count(card.trades, 'trade', 'trades')}${net ? `, ${net}` : ''}`} data-testid="account-card" data-key={card.key}>
      <span className="account-card-head">
        <AccountDots dots={[{ id: card.key, color }]} />
        <span className="account-card-name">{card.label}</span>
      </span>
      {about ? <span className="account-card-about">{about}</span> : null}
      <span className="account-card-figures">
        <Money cents={cents} className="account-card-net" />
        <span className="account-card-count">{count(card.trades, 'trade', 'trades')}</span>
      </span>
      {unit === 'money' ? <AccountLine values={card.line.map((point) => point.value)} width={lineWidth} /> : null}
    </button>
  )
}

export function AccountsPage({ width }: { width: number }) {
  const entries = useLensEntries()
  const ctx = useQueryContext()
  const unit = useUnit()
  const config = useConfig()
  const cards = useMemo(() => accountCards(entries, ctx), [entries, ctx])
  const columns = Math.max(1, Math.min(4, Math.floor((width + 10) / 230)))
  const lineWidth = Math.max(60, Math.floor((width - (columns - 1) * 10) / columns) - 26)

  return (
    <div className="stats-accounts" data-testid="stats-accounts">
      <section className="stats-section" aria-labelledby="accounts-each">
        <h2 className="stats-heading" id="accounts-each">
          Each account
        </h2>
        {cards.accounts.length === 0 ? (
          <p className="stats-quiet">No trades on a named account here yet.</p>
        ) : (
          <div className="account-cards" style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
            {cards.accounts.map((card) => (
              <Card key={card.key} card={card} color={card.key === 'unnamed' ? null : (config.accounts.find((account) => account.id === card.key)?.color ?? null)} unit={unit} lineWidth={lineWidth} />
            ))}
          </div>
        )}
      </section>
    </div>
  )
}
