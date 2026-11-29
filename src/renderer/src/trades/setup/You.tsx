/**
 * You: what the journal calls him, and the breakeven band. The name is used in exactly three
 * places (spec 7): the look-alike line, the empty Log, and the day page's heading; nowhere else.
 * The band decides when a result counts as breakeven rather than a win or a loss.
 */
import { MAX_BREAKEVEN_BAND } from '@shared/trades/sanitize'
import { MINUS } from '../format'
import { useConfig } from '../select'
import { bandChoices, bandText, oneLine } from './model'
import { change } from './save'
import { SectionHead, SetupText } from './parts'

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
      <div className="setup-block">
        <label className="setup-label" htmlFor="setup-band">
          Breakeven band
        </label>
        <select
          id="setup-band"
          className="select setup-select num"
          value={band}
          data-testid="setup-band"
          onChange={(event) => {
            const next = Math.max(0, Math.min(MAX_BREAKEVEN_BAND, Number(event.target.value)))
            void change((config) => ({ ...config, profile: { ...config.profile, breakevenBandR100: next } }))
          }}
        >
          {bandChoices(band).map((choice) => (
            <option key={choice} value={choice}>
              {choice === 0 ? 'None' : `±${bandText(choice)}`}
            </option>
          ))}
        </select>
        <p className="setup-help" data-testid="setup-band-help">
          {band === 0
            ? 'Only a result of exactly 0R is breakeven. Anything above is a win (W), anything below a loss (L).'
            : `A result from ${MINUS}${bandText(band)} to +${bandText(band)} counts as breakeven (BE), not a win (W) or a loss (L). The R itself is kept as it is.`}
        </p>
      </div>
    </section>
  )
}
