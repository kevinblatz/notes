/**
 * You: what the journal calls him, his clock, and what an import takes from him rather than from
 * the file (DAY.md 5.11, IMPORT.md 5.1): fees per contract and side for each market, his usual
 * stop, whether his rules are tracked at all, and the breakeven band.
 *
 * The name is used in exactly three places (spec 7): the look-alike line, the empty Log, and the
 * day page's heading; nowhere else. Nothing here is pre-filled: an empty box means "not set".
 */
import type { InstrumentKey } from '@shared/risk'
import { MAX_BREAKEVEN_BAND } from '@shared/trades/sanitize'
import { Switch } from '../../components/ui'
import { MINUS } from '../format'
import { useConfig } from '../select'
import { MoneyField, PriceField } from '../ui/fields'
import { MyClock } from './Clock'
import { bandChoices, bandText, oneLine, withFee, withUsualStop } from './model'
import { change } from './save'
import { MenuSelect, SectionHead, SetupText } from './parts'

const MARKETS: readonly InstrumentKey[] = ['MES', 'ES', 'MNQ', 'NQ']

function Fees() {
  const fees = useConfig().profile.feePerSide ?? {}
  return (
    <div className="setup-block" role="group" aria-labelledby="setup-fees-label" data-testid="setup-fees">
      <span className="setup-label" id="setup-fees-label">
        Fees per contract, per side
      </span>
      <div className="setup-pairs">
        {MARKETS.map((market) => (
          <label key={market} className="setup-pair">
            <span>{market}</span>
            <span className="setup-pair-unit" aria-hidden="true">
              $
            </span>
            <MoneyField value={fees[market] ?? null} label={`Fee per side for ${market}, in dollars`} className="setup-pair-field" testId={`setup-fee-${market}`} onCommit={(cents) => void change((config) => withFee(config, market, cents))} />
          </label>
        ))}
      </div>
      <p className="setup-help">The copier’s file has no fees. With this, your money is after fees, on the days already here too.</p>
    </div>
  )
}

function UsualStop() {
  const stop = useConfig().profile.usualStop
  const families = [
    { key: 'sp', name: 'ES and MES' },
    { key: 'nq', name: 'NQ and MNQ' }
  ] as const
  return (
    <div className="setup-block" role="group" aria-labelledby="setup-stop-label" data-testid="setup-stop">
      <span className="setup-label" id="setup-stop-label">
        My usual stop
      </span>
      <div className="setup-pairs is-stacked">
        {families.map((family) => (
          <label key={family.key} className="setup-pair">
            <span>{family.name}</span>
            <PriceField value={stop?.[family.key] ?? null} label={`My usual stop for ${family.name}, in points`} className="setup-pair-field" testId={`setup-stop-${family.key}`} onCommit={(points) => void change((config) => withUsualStop(config, family.key, points))} />
            <span className="setup-pair-unit">points</span>
          </label>
        ))}
      </div>
      <p className="setup-help">An imported trade whose file doesn’t show the stop you took gets this one, shown dim, so it has an R. A stop you type replaces it.</p>
    </div>
  )
}

function TrackRules() {
  const on = useConfig().profile.trackRules === true
  return (
    <div className="setup-block" data-testid="setup-track-rules">
      <div className="setup-switch-line">
        <span className="setup-label" id="setup-rules-label">
          Track my rules
        </span>
        <Switch checked={on} label="Track my rules" onChange={(next) => void change((config) => ({ ...config, profile: { ...config.profile, trackRules: next } }))} />
      </div>
      <p className="setup-help">{on ? 'Each trade can be marked against your rules, and the plan shows beside its result.' : 'Off: your rules and the plan are shown nowhere.'}</p>
    </div>
  )
}

export function YouSection() {
  const profile = useConfig().profile
  const band = profile.breakevenBandR100
  return (
    <section className="setup-section" aria-labelledby="setup-you-title" data-testid="setup-you">
      <SectionHead id="setup-you-title" title="You" />
      <div className="setup-block">
        <label className="setup-label" htmlFor="setup-name">
          What to call you
        </label>
        <SetupText
          id="setup-name"
          className="setup-name"
          value={profile.name}
          label="What to call you"
          placeholder="Your name"
          maxLength={80}
          tidy={oneLine}
          testId="setup-name"
          onCommit={(text) => void change((config) => ({ ...config, profile: { ...config.profile, name: oneLine(text) } }))}
        />
        <p className="setup-help">
          Used in three places only: the line that says a trade looks like an earlier one, the Log while it is empty, and the top of a day’s page. Left empty, no name is used.
        </p>
      </div>
      <MyClock />
      <Fees />
      <UsualStop />
      <TrackRules />
      <div className="setup-block">
        <span className="setup-label" id="setup-band-label">
          Breakeven band
        </span>
        <MenuSelect
          id="setup-band"
          className="num"
          value={band}
          label="Breakeven band"
          testId="setup-band"
          options={bandChoices(band).map((choice) => ({ value: choice, label: choice === 0 ? 'None' : `±${bandText(choice)}` }))}
          onChange={(choice) => {
            const next = Math.max(0, Math.min(MAX_BREAKEVEN_BAND, choice))
            void change((config) => ({ ...config, profile: { ...config.profile, breakevenBandR100: next } }))
          }}
        />
        <p className="setup-help" data-testid="setup-band-help">
          {band === 0
            ? 'Only a result of exactly 0R is breakeven. Anything above is a win (W), anything below a loss (L).'
            : `A result from ${MINUS}${bandText(band)} to +${bandText(band)} counts as breakeven (BE), not a win (W) or a loss (L). The R itself is kept as it is.`}
        </p>
      </div>
    </section>
  )
}
