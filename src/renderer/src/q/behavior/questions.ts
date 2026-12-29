import { displayTime } from './time'
import { evenSaid, rangeOf, valueText } from '../insights/model'
import {
  avgFollowing,
  directionStats,
  limitedComparison,
  perDay,
  periods,
  profitLine,
  results,
  tradeCount,
  type Report,
  type Topic,
  type Scope,
  type Group
} from './report'

export const sections = ['Direction', 'Mindset', 'After losses', 'Progress'] as const
export type Section = (typeof sections)[number]
export const position: Record<Topic, Section> = {
  bias: 'Direction',
  calls: 'Direction',
  stopped: 'Direction',
  taken: 'Direction',
  timing: 'Direction',
  confidence: 'Mindset',
  sleep: 'Mindset',
  mood: 'Mindset',
  exits: 'Mindset',
  afterExit: 'Mindset',
  frequency: 'After losses',
  revenge: 'After losses',
  reentry: 'After losses',
  upsize: 'After losses',
  streak: 'After losses',
  cutAfterLoss: 'After losses',
  afterWins: 'Progress',
  payout: 'Progress',
  trend: 'Progress',
  profit: 'Progress'
}
const topics: [Topic, RegExp][] = [
  ['stopped', /\b(?:stopped out|hit my stop|stopped me out|my stop got hit|stop was hit)\b/i],
  ['taken', /\b(?:pass(?:ed|es|ing)?|skipped|missed trades?|trades? i (?:skipped|didn['’]?t take|passed on))\b/i],
  [
    'calls',
    /\b(?:read|direction|bias|right|correct|call)\b.*\b(?:lost|loss|lose|money|losing|wrong|entry|entries|execution|executing)\b|\b(?:lose|lost|loss|losing)\b.*\b(?:direction|read|bias)\b/i
  ],
  [
    'bias',
    /\b(?:directional (?:read|accuracy|bias)|predicted (?:the )?direction|my bias|my read|right (?:on|about) (?:the )?direction|direction (?:right|correct)|(?:right|correct) direction)\b/i
  ],
  ['timing', /\b(?:entry timing|entered early|entered late|early entr(?:y|ies)|late entr(?:y|ies))\b/i],
  ['cutAfterLoss', /\b(?:cut|clos(?:e|ed)|exit(?:ed)?|winner)\b.*\b(?:after|following)\b.*\b(?:losing|loss(?:es)?)\b/i],
  ['afterExit', /\b(?:after (?:i |my )?(?:closed|exited|exit|sold)|left on the table)\b/i],
  [
    'exits',
    /\b(?:early exit|early close|cut(?:ting)? (?:my )?(?:winner|trade|early)|clos(?:ed|e|ing) .{0,20}early|exit(?:ed)? (?:too )?early|closed early|took profit early)/i
  ],
  ['confidence', /\b(?:confidence|confident|conviction)\b/i],
  ['sleep', /\b(?:sleep|slept|rested|sleeping)\b/i],
  [
    'mood',
    /\b(?:tired|mood|emotions?|emotional|feelings?|anxious|nervous|stressed|fatigue|frustration|frustrated|angry|calm|fearful|scared|rushed|fomo|focused)\b/i
  ],
  [
    'frequency',
    /\b(?:trade frequency|more trades?|number of trades|trade more|pace|how often do i trade)\b.*\b(?:losing|loss|losses|after a win)\b/i
  ],
  ['revenge', /\brevenge\b/i],
  ['upsize', /\b(?:siz(?:e|ing)|contracts?)\b.*\b(?:losing|loss(?:es)?)\b/i],
  ['reentry', /\b(?:re-?entr(?:y|ies)|back in |re-?enter)\b/i],
  ['streak', /\b(?:losing streak|after (?:two|three|2|3|multiple|consecutive|my) losses|loss streak)\b/i],
  ['payout', /\bpay[ -]?outs?\b/i],
  [
    'afterWins',
    /\b(?:winning streak|after (?:two |2 |consecutive )?(?:winning|green|profitable) days|consecutive profitable days)\b/i
  ],
  ['profit', /\b(?:profit concentration|top (?:ten|10)|best (?:10|ten) percent|concentrated|top trades)\b/i],
  ['trend', /\b(?:behavior|behaviour|habits|improving|more risk|getting better|risking more|skill or size)\b/i]
]
export function topicOf(text: string) {
  return topics.find(([, re]) => re.test(text))?.[0]
}
export function isBehaviorQuestion(text: string) {
  if (
    !text ||
    text.length > 800 ||
    /\b(?:what if|if i (?:only|stopped)|review my .* on \d{4}-|what (?:is|are) (?!my\b|our\b)|explain|teach|definition|is this|should i|will this|about to|right now|this chart|my chart|how to|how do i stop|how can i)\b/i.test(
      text
    )
  )
    return false
  if (
    /^(?:(?:hey )?q[, ]+)?(?:log|save|record|add|mark|bookmark|i (?:took|passed|skipped|was|felt|got|just|am|entered|exited)|i['’]m)\b/i.test(
      text.trim()
    )
  )
    return false
  return (
    !!topicOf(text) &&
    (text.includes('?') ||
      /\b(?:do i|did i|does my|am i|was i|have i|when|compare|show|check|find|how|often|stats|results?|profit|pattern|history|performance|impact|affect|hurt|cost|win rate|tend|trades? after|review|what)\b/i.test(
        text
      ))
  )
}
export function filters(text: string): Scope {
  const symbol = text.toUpperCase().match(/\b(?:MES|MNQ|NQ|ES|MCL|CL|MGC|GC|YM|MYM|M2K|RTY)\b/g)
  const window = /\b(15|30|60)[ -]?(?:m|min(?:ute)?s?)\b/i.exec(text)
  const period = /\blast 30 days\b/i.test(text)
    ? 'd30'
    : /\blast 90 days\b/i.test(text)
      ? 'd90'
      : /\bthis year\b/i.test(text)
        ? 'year'
        : rangeOf(text)
  return {
    period,
    symbol: new Set(symbol).size === 1 ? symbol?.[0] : '',
    horizon: window?.[1] === '60' ? 60 : window?.[1] === '15' ? 15 : 30
  }
}
export const titles: Record<Topic, string> = {
  bias: 'Did price follow my read?',
  calls: 'When my read was right',
  stopped: 'Stopped before the move?',
  taken: 'Taken vs. passed',
  timing: 'Entry timing',
  confidence: 'Confidence and results',
  sleep: 'Sleep and results',
  mood: 'How I felt',
  exits: 'Did I cut trades early?',
  afterExit: 'After I cut a trade early',
  frequency: 'How often did I trade again?',
  revenge: 'Revenge trading',
  reentry: 'How soon was I back in?',
  upsize: 'Did I size up after a loss?',
  streak: 'The next trade',
  cutAfterLoss: 'Did I cut winners after losses?',
  afterWins: 'After profitable days',
  payout: 'After a payout',
  trend: 'Earlier vs. recent',
  profit: 'How much came from the top 10%?'
}
export function definition(topic: Topic, r: Report): string {
  switch (topic) {
    case 'bias':
      return (
        'Linked ideas use a direction recorded before entry. Journal bias uses the entry time and may have been written later. ' +
        r.methods.candles
      )
    case 'calls':
      return (
        'Entry before the window ended and read aligned with the ' +
        r.horizon +
        ' min close. The win and loss groups require a trade in that direction. Timing, management and costs can all affect the result.'
      )
    case 'stopped':
      return (
        'Losing trades that ended before the ' +
        r.horizon +
        ' min close and then finished the window in the trade direction. A matching price alone can’t confirm a stop order.'
      )
    case 'taken':
      return (
        'The same move test after entry or a time-stamped pass. A pass counts only when it was written at its moment: a live bookmark, or a missed setup logged at the time it names. A move in your direction does not tell us what you would have made. ' +
        r.methods.candles
      )
    case 'timing':
      return 'From the trade’s page in Trades: your Entered early or Entered late tag. A rule you followed says nothing of when you entered, so on plan comes only from a check-in you saved before. A check-in counts where the page says nothing; where both say something different, the later of the two counts. Unmarked trades are left out.'
    case 'confidence':
      return 'Phrases like “confidence 8/10” in what you wrote on the trade or said to Q at the moment, or a check-in you saved before; where both give a rating, the later of the two. Ten-point scores are halved. Ratings can be retrospective.'
    case 'sleep':
      return 'The hours you wrote on the day’s page in Trades, like “slept 6 hours” in the plan before the open or About the day, or a day check-in you saved before; where both give hours, the later of the two. A rating like “sleep 6/10” is not hours. Several trades may share one night of sleep.'
    case 'mood':
      return 'States of mind on the trade’s page, before, during or at an unspecified time, the ones you say you are in in the day’s plan before the open (a warning to yourself, like “watch out for FOMO”, is not one), and a check-in you saved before. Groups can overlap.'
    case 'exits':
      return 'Your Cut winner early tag and your words on the trade (“stopped out”, “hit my target”), and explicit exit bookmarks. A check-in you saved before counts where the page says nothing; where both say something different, the later of the two counts. Anxious includes fearful and nervous tags on the trade. A feeling may have come after the decision.'
    case 'afterExit':
      return (
        'Only trades marked cut early. The next ' +
        r.horizon +
        ' min after exit measures direction without assuming you could have held to the close.'
      )
    case 'frequency':
      return (
        'Average number of entries within 30 minutes of an exit, including zero. Each window counts all markets that day and can overlap. ' +
        r.methods.sequence
      )
    case 'revenge':
      return 'Revenge needs your Revenge trade tag, or a check-in you saved before; where they differ, the later of the two counts. Other trades can include missing labels. Speed alone cannot establish intent.'
    case 'reentry':
      return 'Elapsed time from a losing exit to the next entry that day. ' + r.methods.sequence
    case 'upsize':
      return 'Compared with the prior loss in the same session. Requires consecutive trades with the same contract type and clear, equal size per copy.'
    case 'streak':
      return (
        'Each trade is grouped using only consecutive prior outcomes that day. Breakevens reset the count. ' + r.methods.sequence
      )
    case 'cutAfterLoss':
      return 'Share of winners marked cut early. Untagged exits are included in the denominator. ' + r.methods.sequence
    case 'afterWins':
      return (
        'Next session after at least two positive journal days in a row, using ' +
        r.source +
        ' across all markets. Days with unpriced entries break the streak. Today is excluded.'
      )
    case 'payout':
      return 'First logged trading day strictly after each payout date. A payout is one you wrote on that day’s page in Trades, like “payout came in”, or marked in a day check-in before. Today and incomplete sessions are excluded.'
    case 'trend':
      return r.methods.trend
    case 'profit':
      return 'Top tenth of measured trades, rounded up. Share of positive gains uses winning amounts only. Ranking uses hindsight.'
  }
}
export function groupText(t: Topic, g: Group, r: Report) {
  if (t === 'taken' || t === 'bias') {
    const read = directionStats(g.items, t === 'taken' ? 'path' : 'read')
    return g.label + ' · ' + read.aligned + ' of ' + read.count + ' moved with the read (' + read.pct + ').'
  }
  if (t === 'frequency') return g.label + ' · ' + avgFollowing(g) + ' entries per 30 min across ' + g.items.length + ' exits.'
  if (t === 'cutAfterLoss')
    return g.label + ' · ' + g.items.filter((d) => d.earlyExit).length + ' of ' + g.items.length + ' winners marked cut early.'
  const v = results(g.items, r.basis)
  return (
    g.label +
    ' · ' +
    tradeCount(g.items.length) +
    ' over ' +
    v.days +
    (v.days === 1 ? ' day. ' : ' days. ') +
    (v.known
      ? v.decided
        ? v.wins + (v.wins === 1 ? ' win' : ' wins') + ' from ' + v.decided + (v.decided === 1 ? ' known result' : ' known results') + (v.flats ? ', ' + v.flats + ' BE aside. ' : '. ')
        : evenSaid(v.flats) + '. '
      : '') +
    (v.measured ? valueText(v.total, r.basis) + ' total, ' + v.meanLabel + ' average on ' + v.measured + '. ' : '') +
    (['afterWins', 'payout'].includes(t) ? perDay(g) + ' trades per day.' : '')
  )
}
/** "2 passes not counted: not written at the time." */
export const unprovenLine = (n: number) =>
  n + (n === 1 ? ' pass' : ' passes') + ' not counted: not written at the time.'
export function brief(r: Report, text: string) {
  const topic = topicOf(text)
  if (!topic) return ''
  const scope = filters(text)
  const header = [
    titles[topic],
    periods[r.period],
    scope.symbol || 'All markets',
    r.source,
    'Chicago time (CT)',
    'All accounts, including sim'
  ].join(' · ')
  const groups = r.groups[topic].filter((g) => g.items.length)
  const namedMoods =
    /\b(?:tired|anxious|nervous|stressed|fatigue|frustration|frustrated|angry|calm|fearful|scared|rushed|fomo|focused)\b/i.test(
      text
    )
  const requested =
    topic === 'mood' && namedMoods
      ? groups.filter(
          (g) =>
            new RegExp('\\b' + g.label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b', 'i').test(text) ||
            (g.label === 'Anxious' && /nervous/i.test(text)) ||
            (g.label === 'Frustrated' && /frustration/i.test(text)) ||
            (g.label === 'Tired' && /fatigue/i.test(text)) ||
            (g.label === 'Fearful' && /scared/i.test(text))
        )
      : groups
  const selected = requested
  const anxiousExit = topic === 'exits' && /nervous|anxious|fearful|scared/i.test(text)
  const prefix = anxiousExit
    ? r.nervous.length + ' of ' + r.groups.exits[0]!.items.length + ' early exits also marked anxious or fearful.\n'
    : topic === 'profit' && profitLine(r)
      ? profitLine(r) + '\n'
      : topic === 'calls' && r.agreed.length
        ? r.correctLost.length + ' losses among ' + r.agreed.length + ' aligned trades.\n'
        : topic === 'taken' && r.unproven
          ? unprovenLine(r.unproven) + '\n'
          : ''
  const lines = selected.slice(0, 5).map((g) => groupText(topic, g, r))
  if (!selected.length)
    lines.push(
      ['bias', 'calls', 'taken', 'stopped', 'afterExit'].includes(topic)
        ? 'No matching observations yet. Check the times, direction and tags in Behavior.'
        : 'No matching observations yet. Add trade details and day notes in Trades.'
    )
  if (/\b(?:when|where|show|find|which)\b/i.test(text)) {
    const examples = anxiousExit
      ? r.nervous
      : topic === 'stopped'
        ? r.stopped
        : topic === 'calls'
          ? r.correctLost
          : topic === 'exits'
            ? r.groups.exits[0]!.items
            : topic === 'revenge'
              ? r.groups.revenge[0]!.items
              : undefined
    if (examples?.length)
      lines.push(
        'Recent examples · ' +
          examples
            .slice(0, 3)
            .map((d) => d.title + ' · ' + displayTime(d))
            .join(' / ')
      )
  }
  if (topic === 'trend' && r.sizeTrend) {
    const s = r.sizeTrend
    lines.push(
      s.symbol +
        ' · equal trade counts on one account per entry. ' +
        s.groups
          .map((g) => g.label + ' ' + g.size.toFixed(1) + ' contracts and ' + valueText(g.perContract, r.basis) + ' per contract')
          .join('. ') +
        '.'
    )
  }
  if (selected.length && limitedComparison(r.groups[topic], selected))
    lines.push('Limited comparison. Treat this as a lead for review.')
  return [header, prefix + lines.join('\n'), definition(topic, r)].join('\n')
}
