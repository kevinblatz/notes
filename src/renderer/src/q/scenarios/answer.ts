import { CT } from '@shared/bias/clock'
import { addDays, clockText, periodRange } from '@shared/trades/time'
import type { Entry } from '@shared/trades/types'
import { basisText, rangeOf, replayQuestion, valueText, type Journal } from '../insights/model'
import { requestedRule } from '../insights/scenarioModel'
import { basePlan, priceStudy, type CandleSource, type Plan } from './prices'
import { policyStudy, type RuleSet, type Summary } from './research'
import { MIN_SAMPLE } from '../sample'

type Request =
  { mode: 'policy'; rules: RuleSet; label: string } | { mode: 'price'; plan: Plan; label: string } | { mode: 'custom' }

const numberWords = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten']
const priceWords =
  /\b(?:breakeven|break even|be stop|never moved|original stop|initial stop|fixed stop|re-?entr(?:y|ies)|re-?enter(?:ed)?|second chance|(?:five|5)[ -]?(?:minute|min|m) (?:bar |candle )?close)\b/i
function normalize(query: string) {
  return query
    .toLowerCase()
    .trim()
    .replace(/[?!.,]+$/, '')
    .replace(/\s+/g, ' ')
}
function time(hour: string, minute: string, am?: string) {
  const h = Number(hour)
  if (!am) return h < 24 ? h * 60 + Number(minute) : -1
  if (h === 0 || h > 12) return -1
  return ((h % 12) + (am.startsWith('p') ? 12 : 0)) * 60 + Number(minute)
}

export function readExperiment(query: string): Request | undefined {
  const text = normalize(query)
  if (!replayQuestion.test(text)) return undefined
  const custom = { mode: 'custom' } as const
  // Only answer a fully understood rule. Otherwise the user can set the exact
  // restrictions in the workbench. Never quietly omit a side, day or threshold.
  const body = text.replace(/^(?:what if (?:i |we )?|simulate |replay )/, '').replace(/^(?:had |only ever )/, '')
  const range =
    /^(?:only )?(?:trade|traded|took trades|traded only|took entries|traded exclusively) (?:between|from) (\d{1,2}):([0-5]\d)\s*(am|pm)?\s*(?:and|to|until|through|[-–])\s*(\d{1,2}):([0-5]\d)\s*(am|pm)?$/.exec(
      body.replace(/ (?:ct|central(?: time)?|chicago(?: time)?)$/, '')
    )
  if (range) {
    const startMin = time(range[1]!, range[2]!, range[3]),
      endMin = time(range[4]!, range[5]!, range[6])
    if (startMin < 0 || endMin < 0 || startMin === endMin || !!range[3] !== !!range[6]) return custom
    return {
      mode: 'policy',
      rules: { window: { startMin, endMin } },
      label: 'Only entries ' + clockText(startMin) + ' to ' + clockText(endMin) + ' (end excluded)'
    }
  }
  const exclude =
    /^(?:removed|cut|dropped|eliminated|skipped|avoided|stopped trading|excluded|omit|drop|skip|took out) (?:my |the )?(?:(?:worst|bottom) (\w+)|(\w+) worst|worst) setups?$/.exec(
      body
    )
  if (exclude) {
    const token = exclude[1] ?? exclude[2] ?? '1'
    const count = Number(token) || numberWords.indexOf(token)
    if (!Number.isInteger(count) || count < 1 || count > 20) return custom
    return {
      mode: 'policy',
      rules: { drop: { count, minimum: MIN_SAMPLE } },
      label: 'Remove up to ' + count + ' losing setup' + (count === 1 ? '' : 's') + ' by earlier mean, ' + MIN_SAMPLE + ' examples each'
    }
  }
  if (
    /^(?:never |hadn['’]?t |didn['’]?t |did not )(?:move|moved|move my stop|moved my stop|move the stop|moved the stop|go|went) to (?:break ?even|b\.?e\.?)$/.test(
      body
    ) ||
    /^(?:kept|held|used|stuck to) (?:my |the |a )?(?:original|initial|fixed) stop(?: and target)?$/.test(body)
  )
    return { mode: 'price', plan: { ...basePlan }, label: 'Keep the recorded initial stop and target' }
  const move =
    /^(?:move|moved) (?:my |the )?(?:stop )?to (?:break ?even|b\.?e\.?) (?:after|at) \+?(\d{1,2}(?:\.\d{1,2})?) ?r$/.exec(body)
  if (move)
    return {
      mode: 'price',
      plan: { ...basePlan, kind: 'breakeven', triggerR100: Math.round(Number(move[1]) * 100) },
      label: 'Move to breakeven on the bar after +' + move[1] + 'R'
    }
  if (
    /^(?:waited|wait) (?:for|until) (?:a |the |the next )?(?:five|5)[ -]?(?:minutes?|mins?|m) (?:bar |candle )?(?:close|to close|closed)$/.test(
      body
    )
  )
    return {
      mode: 'price',
      plan: { ...basePlan, kind: 'delay' },
      label: 'Wait for the next 5-minute close and enter at the following open only if the plan still holds'
    }
  if (
    /^(?:re-?entered|re-?enter|took (?:one|a) re-?entry) (?:once )?after (?:a stop|my stop|stopping out|getting stopped out|a stop out|a stop-out)$/.test(
      body
    )
  )
    return {
      mode: 'price',
      plan: { ...basePlan, kind: 'retry' },
      label: 'Try once more after a stop when a later close reclaims entry and the next open is inside the plan'
    }
  if (priceWords.test(body) || /\b(?:worst|bottom) (?:\w+ )?setups?\b|(?:between|from) \d+:\d+/i.test(body)) return custom
  return undefined
}

export function initialStudy(query: string, today: string) {
  const requested = readExperiment(query)
  const simple = !requested && requestedRule(query)
  const period = rangeOf(query)
  const span = period === 'last-week' ? periodRange({ type: 'week' }, addDays(today, -7)) : periodRange({ type: period }, today)
  const rules: RuleSet =
    requested?.mode === 'policy'
      ? requested.rules
      : simple
        ? { stop: simple }
        : requested?.mode === 'custom'
          ? {}
          : { stop: { kind: 'losses', amount: 1 } }
  return {
    rules,
    span: span ?? {},
    price: requested?.mode === 'price',
    basis: simple && simple.unit === 'r' ? ('r' as const) : undefined,
    plan: requested?.mode === 'price' ? requested.plan : basePlan
  }
}

export function isPriceScenario(query: string) {
  return readExperiment(query)?.mode === 'price'
}

export function advancedScenarioAnswer(
  query: string,
  journal: Journal,
  entries: readonly Entry[],
  series?: CandleSource,
  now = Date.now()
): string {
  const request = readExperiment(query)
  if (!request) return ''
  if (request.mode === 'custom')
    return 'I can’t replay that exact combination from chat. Open What if to set the dates, entry window or price rules.'
  const isPrice = request.mode === 'price'
  const report = isPrice
    ? priceStudy(journal, entries, {}, series, request.plan, now)
    : policyStudy(journal, entries, {}, request.rules)
  const unit = isPrice ? 'gross price R' : basisText(report.basis)
  const header = request.label + ' · ' + (isPrice ? (series?.symbol ?? 'candles') + ' · ' : '') + CT + '.'
  if (report.error) return header + ' ' + report.error
  const fmt = (n: number) => valueText(n, report.basis)
  const describe = (s: Summary | null, name: string) =>
    !s
      ? name + ' · no eligible trades.'
      : name +
        ' · ' +
        s.count +
        ' trades over ' +
        s.days.length +
        ' day' +
        (s.days.length === 1 ? '' : 's') +
        '. Recorded ' +
        fmt(s.actual) +
        ' → replay ' +
        fmt(s.replay) +
        ' ' +
        unit +
        '. Difference ' +
        fmt(s.delta) +
        '. ' +
        s.skipped +
        ' skipped.' +
        // The same caution as the What if screen (Results.tsx), from the shared minimum (q/sample.ts).
        (s.days.length < MIN_SAMPLE ? ' Fewer than ' + MIN_SAMPLE + ' days. Treat this as an early check.' : '')
  const list = report.dropped.map((d) => d.name + ' (' + d.count + ')').join(', ')
  return [
    header,
    !isPrice && request.rules.drop
      ? list
        ? 'Earlier losing setups · ' + list + '.'
        : 'No qualified losing setups in the earlier sample. Nothing removed.'
      : '',
    describe(report.training, 'Earlier days'),
    report.split ? describe(report.test, 'Separate test from ' + report.split) : 'No separate test period yet.',
    report.excluded.length +
      ' ' +
      (isPrice ? 'trades' : 'days') +
      ' excluded.' +
      (report.excluded.length ? ' Open What if for the reasons.' : ''),
    isPrice
      ? 'Each plan runs up to 60 minutes from its entry candle. Recorded fills supply the comparison. No commissions or simulated slippage. Ambiguous exits and incomplete data excluded.'
      : 'One decision per copied trade. Other fills unchanged. Earlier rankings can reflect tags added in hindsight.',
    'Historical estimates only.'
  ]
    .filter(Boolean)
    .join('\n')
}
