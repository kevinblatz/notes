/**
 * Stats, Accounts (spec 4.1): a card per account in the lens's accounts, in the order of his
 * list (accounts only counted, not named yet, last), then totals by kind of account. Each card
 * has its own small stepped line of running net. A card opens its entries in the Log.
 * With dollars hidden the cards keep their entries and drop their money.
 */
import { useMemo } from 'react'
import { accountCards, type AccountCard } from '@shared/trades/stats'
import type { AccountColor } from '@shared/trades/types'
import { count, kindWord, money, type Unit } from '../format'
import { useConfig, useLensEntries, useQueryContext, useUnit } from '../select'
import { AccountDots } from '../ui/AccountDots'
import { Money } from '../ui/Money'
import { AccountLine } from './Charts'
import { openKey } from './open'

const KIND_NAMES = { evaluation: 'Evals', funded: 'Funded', personal: 'Personal', sim: 'Sim', unknown: 'Kind not known' } as const

function Card({ card, color, unit, lineWidth }: { card: AccountCard; color: AccountColor | null; unit: Unit; lineWidth: number }) {
  const cents = unit === 'money' && card.net.n > 0 ? card.net.value : null
  const net = cents === null ? null : money(cents)
  const about = [card.firm, card.kind ? kindWord(card.kind) : null].filter(Boolean).join(' · ')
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
      {cards.kinds.length > 0 ? (
        <section className="stats-section" aria-labelledby="accounts-kinds">
          <h2 className="stats-heading" id="accounts-kinds" title="A trade on an eval and a funded account is in both rows.">
            By kind
          </h2>
          <table className="stats-table" data-testid="account-kinds">
            <thead>
              <tr>
                <th scope="col">Kind</th>
                <th scope="col" className="num">
                  Trades
                </th>
                {unit === 'money' ? (
                  <th scope="col" className="num">
                    Net
                  </th>
                ) : null}
              </tr>
            </thead>
            <tbody>
              {cards.kinds.map((kind) => (
                <tr key={kind.kind} data-testid="account-kind" data-kind={kind.kind}>
                  <th scope="row" className="stats-label">
                    {KIND_NAMES[kind.kind]}
                  </th>
                  <td className="num">{kind.trades}</td>
                  {unit === 'money' ? <td className="num">{kind.accountResults > 0 ? <Money cents={kind.net} size="sm" /> : null}</td> : null}
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ) : null}
    </div>
  )
}
