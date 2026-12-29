/**
 * How a trade ended, by a word in a clause about it: "got stopped on the 9:42 short", "paid", "lost 8 points".
 * The same words are said of the chart ("off the failed breakout", "a green candle", "lost the open", "red to green"),
 * of what was not done ("didnt take profit at pdh", "never went green") and of another trade ("after a loser", "made
 * back the loss"). They are no result there, and neither are they in front of words that are not known here: to say
 * nothing of an end is better than to tell a wrong one.
 */
const of = (list: string): ReadonlySet<string> => new Set(list.split(' '))

const LOST = /(?<= )(?:lost|loser|loss|losses|stopped|run over|smoked|cooked|minus|burned|wrecked|squeezed|chopped|didnt work|failed|l|full stop|red)(?= )/
const WON = /(?<= )(?:won|win|winner|green|paid|tp hit|hit (?:my )?target|target hit|banked|took #n|made #n|my #n|profit)(?= )/

/** Behind the word: of whom, when, how fast, which one, how much. */
const SAID_BEHIND = of(
  'a an the my that this another so just only about like literally less than full small big tiny nice quick easy good solid clean way too right away after again today now already later eventually finally instantly immediately quickly fast early late nicely perfectly great hard badly bad out off twice once first second third last other next bro man lol smh lmao tho though anyway unfortunately sadly sucks ugh'
)
const WHAT = of('both all me us it them one ones two three half few couple hair #n #t points point pts pt ticks tick handles handle r seconds second secs sec minutes minute mins min loss win profit profits long longs short shorts trade trades attempt try entry runner rest nothing course end time times morning am pm day money bit dollar penny lot')
/** "Stopped at the low", and by itself ("lost the low", "a failed high") the chart's. */
const EXTREMES = of('low high lows highs bottom top open worst price be breakeven #p')
/** "Took profit at pdh", "paid at the gap". */
const LEVELS = of('pdh pdl pwh pwl onh onl hod lod vwap gap gaps fvg ifvg block ob breaker level levels target targets tp close london asia ny session liquidity eqh eql midnight equal old swing daily weekly hourly')
const LEADS_ON = of('at around by before from for in into on with like of to near under above')

/** All that stands behind the word is known, and nothing hangs in the air ("chopped around", "stopped at a level first"). */
function plain(tail: readonly string[], won: boolean, priced: boolean): boolean {
  let owed = false
  let place = false
  for (const word of tail) {
    if (LEADS_ON.has(word)) [owed, place] = [true, true]
    else if (WHAT.has(word)) owed = false
    else if (EXTREMES.has(word) || (won && LEVELS.has(word))) {
      if (!place && !(priced && word === '#p')) return false
      owed = false
    } else if (!SAID_BEHIND.has(word)) return false
  }
  return !owed
}

/** Said ahead of it, it did not come to that: "didnt take profit", "shouldve won", "almost green". */
const NOT_SO = / (?:didnt|dont|doesnt|did not|couldnt|cant|never|forgot|shouldve|shoulda|should|wish|without|almost|nearly|if|until|till|unless|would|wouldve|could|couldve|might|not) /
/** "After a loser", "made back the loss", "no loss today". */
const OF_ANOTHER = / (?:(?:after|since|before|despite|no|zero|(?:made|got|won|earned|took) back) (?:(?:a|an|the|my|those|two|three|#n|both|small|big|first|last|early|earlier|morning|yesterdays?|todays?|i|we|got|was|taking|took|being|having) )*)$/
const THE_CHART = / (?:price|market|candles?|bars?|closed?|opened|opens?|ticks?|day|week|month|red|green|buyers|sellers|bulls|bears|everyone|everybody|people) /
/** "Moved my stop to be after i made 10": how far it was by then. */
const BY_THEN = / (?:after|once|when|while|before|if) /

export function endedIn(clause: string): 'win' | 'loss' | null {
  if (/ stopped (?:me |us )?(?:out )?in (?:the )?(?:profit|green|money) /.test(clause)) return 'win'
  const [lost, won] = [LOST.exec(clause), WON.exec(clause)]
  if ((lost !== null) === (won !== null)) return null
  const found = (lost ?? won)!
  const word = found[0]
  const how = lost ? 'loss' : 'win'
  // (Of the clause, only what is joined to it: "didnt wait and got stopped".)
  const ahead = clause.slice(0, found.index).replace(/^.* (?:and|but|then|so) /, ' ')
  const behind = clause.slice(found.index + word.length).trim().split(' ').filter(Boolean)
  if (NOT_SO.test(ahead) || OF_ANOTHER.test(ahead)) return null
  // "Got stopped at pdl", "stopped me out right under it": it can only have been the trader.
  if (word === 'stopped' && (/ (?:got|was|been|being|me|get|gets) $/.test(ahead) || /^(?:me|us|out)$/.test(behind[0] ?? ''))) return how
  if (THE_CHART.test(ahead)) return null
  if (/^(?:made|took|my) /.test(word) && (BY_THEN.test(ahead) || /^(?:trades?|longs?|shorts?|loss|tries|seconds?|secs?|minutes?|mins?|min|time|times)$/.test(behind[0] ?? ''))) return null
  if (word === 'profit' && / stop (?:\w+ )*$/.test(ahead)) return null
  // "Lost half of it at the end": given back, and not lost on it.
  if (word === 'lost' && /^(?:half|part|most|all)$/.test(behind[0] ?? '') && behind.includes('it')) return null
  // "Green the whole time", "red at first": how it stood on the way.
  if (/^(?:green|red)$/.test(word) && behind.some((one) => /^(?:time|way|first|early|most)$/.test(one))) return null
  if (behind.length === 1 && behind[0] === 'first') return null
  // ("Got chopped up", and "paid up for it", "paid attention".)
  if (behind[0] === 'up' && word === 'chopped') behind.shift()
  return plain(behind, how === 'win', word === 'stopped') ? how : null
}
