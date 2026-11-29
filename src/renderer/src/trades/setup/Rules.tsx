/**
 * My rules: what he checks himself against. The rules that are on are put on each new entry, to
 * be marked followed, not this time or did not apply; an entry keeps the rules it was logged with,
 * so changing them here never rewrites an old "plan 5 of 6". Five are on to begin with; past
 * seven a quiet note, never a block. The time-window rule answers itself from his hours, so it
 * stays off until they are set.
 */
import { Archive, ArrowDown, ArrowUp } from 'lucide-react'
import { useMemo, useState } from 'react'
import { MAX_RULE_TEXT } from '@shared/trades/sanitize'
import type { Rule } from '@shared/trades/types'
import { IconButton, Switch } from '../../components/ui'
import { newId } from '../../lib/ids'
import { clockRange } from '../format'
import { useConfig } from '../select'
import { ClockField } from '../ui/fields'
import { activeRuleCount, aliasText, moved, oneLine, RULES_SOFT_CEILING, splitAliases, withNewRule, withRule, withTradingWindow } from './model'
import { change } from './save'
import { AddLine, Fold, SectionHead, SetupText } from './parts'

function TradingHours() {
  const window = useConfig().profile.tradingWindow
  // One end typed and not the other is kept here until both are there (or both are emptied).
  const [half, setHalf] = useState<{ start: number | null; end: number | null }>({ start: window?.startMin ?? null, end: window?.endMin ?? null })
  const set = (start: number | null, end: number | null): void => {
    setHalf({ start, end })
    if (start === null && end === null) void change((now) => withTradingWindow(now, null))
    else if (start !== null && end !== null && start !== end) void change((now) => withTradingWindow(now, { startMin: start, endMin: end }))
  }
  const start = window?.startMin ?? half.start
  const end = window?.endMin ?? half.end
  return (
    <div className="setup-hours" role="group" aria-label="My trading hours" data-testid="setup-trading-window">
      <span className="setup-hours-label">My hours</span>
      <ClockField value={start} label="My hours from" placeholder="9:30" className="setup-clock" testId="setup-window-start" onCommit={(next) => set(next, end)} />
      <span className="setup-to" aria-hidden="true">
        to
      </span>
      <ClockField value={end} label="My hours to" placeholder="11:30" className="setup-clock" testId="setup-window-end" onCommit={(next) => set(start, next)} />
      <span className="setup-help is-inline">{window ? `On the journal’s clock, ${clockRange(window.startMin, window.endMin)}.` : 'Set both to switch this rule on.'}</span>
    </div>
  )
}

function RuleRow({ rule, first, last }: { rule: Rule; first: boolean; last: boolean }) {
  const hours = useConfig().profile.tradingWindow
  const waiting = rule.auto === 'time-window' && hours === null
  const set = (patch: Partial<Rule>): void => void change((now) => withRule(now, rule.id, patch))
  const move = (delta: -1 | 1): void => void change((now) => ({ ...now, rules: moved(now.rules, rule.id, delta, (each) => !each.archived) }))
  const name = rule.text || 'this rule'
  return (
    <div className={`setup-row setup-rule${rule.active ? ' is-on' : ''}`} data-testid="setup-rule" data-id={rule.id} data-active={rule.active}>
      <Switch checked={rule.active} disabled={waiting} label={`${name}: on new entries`} onChange={(active) => set({ active })} />
      <span className="setup-rule-words">
        <SetupText className="setup-rule-text" value={rule.text} label="Rule" required maxLength={MAX_RULE_TEXT} tidy={(text) => oneLine(text, MAX_RULE_TEXT)} testId="setup-rule-text" onCommit={(text) => set({ text: oneLine(text, MAX_RULE_TEXT) })} />
        <SetupText
          className="setup-aliases"
          value={aliasText(rule.aliases)}
          label={`Also written as, for ${name}`}
          placeholder="Also written as"
          maxLength={2000}
          tidy={(text) => aliasText(splitAliases(text, rule.text))}
          testId="setup-rule-aliases"
          onCommit={(text) => set({ aliases: splitAliases(text, rule.text) })}
        />
        {rule.auto === 'time-window' ? <TradingHours /> : null}
        {rule.auto === 'with-bias' ? <span className="setup-help is-inline">Answers itself from your bias and the direction of the trade.</span> : null}
      </span>
      <span className="setup-row-end">
        <IconButton label={`Move ${name} up`} disabled={first} data-testid="setup-rule-up" onClick={() => move(-1)}>
          <ArrowUp size={14} />
        </IconButton>
        <IconButton label={`Move ${name} down`} disabled={last} data-testid="setup-rule-down" onClick={() => move(1)}>
          <ArrowDown size={14} />
        </IconButton>
        <IconButton label={`Archive ${name}`} data-testid="setup-rule-archive" onClick={() => set({ archived: true })}>
          <Archive size={14} />
        </IconButton>
      </span>
    </div>
  )
}

export function RulesSection() {
  const rules = useConfig().rules
  const shown = useMemo(() => rules.filter((rule) => !rule.archived), [rules])
  const archived = useMemo(() => rules.filter((rule) => rule.archived), [rules])
  const on = activeRuleCount(rules)
  return (
    <section className="setup-section" aria-labelledby="setup-rules-title" data-testid="setup-rules">
      <SectionHead id="setup-rules-title" title="My rules">
        The rules that are on go onto each new entry, to mark followed, not this time or did not apply.
      </SectionHead>
      <p className="setup-help setup-keeps" data-testid="setup-rules-keep">
        Entries keep the rules they were logged with: changes here apply from the next entry.
      </p>
      <p className="setup-count" aria-live="polite" data-testid="setup-rules-count">
        <span className="num">{on}</span> on
        {on > RULES_SOFT_CEILING ? <span className="setup-soft-note" data-testid="setup-rules-note"> · A short list is easier to keep in mind while you trade.</span> : null}
      </p>
      {shown.length === 0 ? (
        <p className="setup-empty">No rules yet. Write the first one below.</p>
      ) : (
        <div className="setup-rows" data-testid="setup-rule-list">
          {shown.map((rule, index) => (
            <RuleRow key={rule.id} rule={rule} first={index === 0} last={index === shown.length - 1} />
          ))}
        </div>
      )}
      <AddLine label="A new rule" placeholder="Write a rule, then Enter" maxLength={MAX_RULE_TEXT} testId="setup-rule-add" onAdd={(text) => void change((now) => withNewRule(now, newId(), text))} />
      <Fold label="Archived" count={archived.length} testId="setup-rules-archived">
        {archived.map((rule) => (
          <div key={rule.id} className="setup-row is-archived" data-testid="setup-rule-archived" data-id={rule.id}>
            <span className="setup-archived-name">{rule.text}</span>
            <button type="button" className="small-button setup-bring-back" onClick={() => void change((now) => withRule(now, rule.id, { archived: false }))}>
              Bring back
            </button>
          </div>
        ))}
      </Fold>
    </section>
  )
}
