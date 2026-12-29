export const tracks = ['ICT', 'Price action', 'Auction theory', 'Profiles', 'Order flow', 'Process'] as const
export type Track = (typeof tracks)[number]
export interface Lesson {
  id: string
  title: string
  category: Track
  aliases: string[]
  summary: string
}
const teach =
  (category: Track) =>
  (id: string, title: string, terms: string, summary: string): Lesson => ({
    id,
    title,
    category,
    aliases: terms.split('|').filter(Boolean),
    summary
  })

const ict = teach('ICT')
const price = teach('Price action')
const auction = teach('Auction theory')
const profile = teach('Profiles')
const flow = teach('Order flow')
const process = teach('Process')

// Operational definitions for practice. Names and boundaries vary across educators and platforms.
export const lessons: Lesson[] = [
  ict(
    'rejection',
    'Rejection blocks',
    'rejection block|RB',
    'A long wick marks prices the market visited but could not hold into that close. A rejection block uses that wick as a zone to review on a return.'
  ),
  ict(
    'order',
    'Order blocks',
    'order block|OB|mean threshold',
    'Mark the last opposite candle before a strong move that closes through a swing. It gives a price range to revisit. Candles cannot reveal an institution’s open orders.'
  ),
  ict(
    'gap',
    'Fair value gaps',
    'FVG|BISI|SIBI|fair value gap|consequent encroachment',
    'Compare the first and third candles in a run of three. A bullish gap exists if the third low is above the first high. Reverse the comparison for a bearish gap.'
  ),
  ict(
    'inverse',
    'Inversion gaps',
    'IFVG|inverted fair value gap|inverse fair value gap|inversion fair value gap',
    'When price closes through a fair value gap, some traders watch the same zone from the other side. A former support idea becomes a possible resistance test.'
  ),
  ict(
    'sweep',
    'Sweeps and liquidity pools',
    'liquidity sweep|liquidity raid|BSL|SSL|buy side liquidity|sell side liquidity|equal highs|equal lows|stop run',
    'Obvious highs and lows may attract clustered orders. For this exercise a sweep trades beyond a level and closes back inside on the same bar.'
  ),
  ict(
    'displacement',
    'Displacement',
    'impulse|displacement candle',
    'Look for a decisive price move compared with the recent candles. Distance, body size and a close beyond a level provide more detail than color.'
  ),
  ict(
    'structure',
    'Market structure shifts',
    'MSS|BOS|CHoCH|change of character|break of structure|market structure shift',
    'A continuation break takes out a swing in the existing trend. A shift challenges the trend by breaking a meaningful swing in the opposite direction.'
  ),
  ict(
    'cisd',
    'Change in state of delivery',
    'CISD|change in state of delivery',
    'One CISD convention tracks the opening price of the candle run that delivered a fresh extreme. A close back through that open suggests a change in short-term control.'
  ),
  ict(
    'breaker',
    'Breaker blocks',
    'breaker block|failed order block',
    'A breaker is a failed order block studied from the opposite side after price changes structure. The old zone becomes a reference for a retest.'
  ),
  ict(
    'mitigation',
    'Mitigation blocks',
    'mitigation block|failure swing',
    'In this convention, price fails to make a fresh extreme, breaks a swing in the opposite direction, then revisits the candle near that failed push.'
  ),
  ict(
    'range',
    'Premium and discount',
    'dealing range|equilibrium|PD arrays|optimal trade entry|OTE|premium discount',
    'Choose a swing low and high, then divide the range in half. The upper half is premium relative to those anchors and the lower half is discount.'
  ),
  ict(
    'balanced',
    'Balanced price ranges',
    'BPR|balanced price range|overlapping gaps',
    'A bullish and bearish fair value gap may overlap. Mark only the prices the two zones share.'
  ),
  ict(
    'draw',
    'Internal and external liquidity',
    'IRL|ERL|draw on liquidity|DOL|PDH|PDL|PWH|PWL',
    'Separate references inside a selected range, such as gaps, from extremes beyond it. An old high is a possible destination, never a promise.'
  ),
  ict(
    'smt',
    'Intermarket divergence',
    'SMT|SMT divergence|intermarket analysis|relative strength',
    'Compare related instruments over aligned swings. If one sweeps a prior high and the other stays below its own high, their behavior has diverged.'
  ),
  ict(
    'po3',
    'Power of three',
    'PO3|AMD|accumulation manipulation distribution|Judas swing',
    'This narrative describes a range, a false move beyond one side, and expansion the other way. You can record that sequence without assigning intent.'
  ),
  ict(
    'sessions',
    'Killzones and session timing',
    'silver bullet|London open|killzone|kill zone|New York open|macros',
    'A time window is a filter on a setup. Set the market clock explicitly so daylight saving changes do not move the window.'
  ),
  ict(
    'overnight',
    'Opening gaps',
    'NDOG|NWOG|new day opening gap|new week opening gap|opening gap',
    'Track the space between a defined prior close and the next open. Overnight and weekend gaps depend on the market calendar and data feed.'
  ),
  ict(
    'turtle',
    'Turtle Soup',
    'turtle soup|false breakout strategy',
    'A Turtle Soup study watches for a false break of a prior extreme. The original multi-day idea and modern intraday adaptations use different lookbacks.'
  ),
  ict(
    'unicorn',
    'Unicorn setups',
    'unicorn|breaker and FVG',
    'Some ICT traders call the overlap of a breaker and a fair value gap a unicorn. Both features need their own evidence before you mark the intersection.'
  ),
  ict(
    'model2022',
    'The 2022 sequence',
    '2022 model|ICT 2022|mentorship model',
    'One simplified sequence looks for a sweep, a forceful change of structure, and a later return to the gap left by that change.'
  ),
  ict(
    'void',
    'Liquidity voids',
    'liquidity void|volume imbalance|candle body gap',
    'A rapid stretch of one-way candles may be called a liquidity void. Some traders use volume imbalance for a space between neighboring bodies even when wicks overlap.'
  ),
  ict(
    'propulsion',
    'Propulsion blocks',
    'propulsion block|reinforced block',
    'In this convention a second opposite candle overlaps a prior block then precedes another forceful move in the original direction.'
  ),
  price(
    'opening',
    'Opening behavior',
    'open test drive|open auction|open rejection reverse|open drive',
    'An open drive moves immediately away from the opening price. A test drive probes a reference first. An opening rejection reversal gives back an initial push.'
  ),
  price(
    'relative',
    'Relative volume',
    'RVOL|relative volume|session volume',
    'Compare activity in a time window with typical activity in the same window. Morning volume can look extraordinary if the baseline is midday.'
  ),
  price(
    'internals',
    'Market internals',
    'market breadth|NYSE TICK|advance decline|VIX|trin',
    'Breadth counts participation. A broad index can climb even when more constituents fall than rise. TICK measures upticks versus downticks in a defined universe.'
  ),
  auction(
    'rotation',
    'Rotation and one-timeframing',
    'one time framing|one timeframing|rotational factor|rotation',
    'A common upward one-timeframing test requires each low to exceed the preceding low. A downward test requires consecutive lower highs.'
  ),
  profile(
    'migration',
    'Developing point of control',
    'developing POC|DPOC|POC migration',
    'Recalculate the busiest row using only trades already observed. Its position may change repeatedly as the session fills in.'
  ),
  flow(
    'divergence',
    'Delta divergence',
    'CVD divergence|price delta divergence|delta mismatch',
    'Compare the direction of price with signed trade flow over identical intervals. A rising delta can coexist with a falling price.'
  ),
  flow(
    'ratio',
    'Delta percentage',
    'delta percent|delta percentage|aggressor ratio',
    'Divide signed delta by total volume for the same interval. This expresses aggressive imbalance relative to activity.'
  ),
  flow(
    'unfinished',
    'Unfinished auctions',
    'unfinished auction|finished auction|zero print',
    'Some footprint traders flag both sides trading at an exact bar extreme. A zero on the expected side is often called a finished auction.'
  ),
  price(
    'intraday',
    'Intraday price action',
    'opening range|opening drive|intraday|intra day|intraday price action|ORB',
    'Split the session into overnight, open, middle and close. Describe the first rotation before assuming a trend.'
  ),
  price(
    'patterns',
    'Pattern recognition',
    'double top|double bottom|pattern recognition|head and shoulders',
    'Turn a shape into a sequence you could recognize with the right side of the chart hidden.'
  ),
  price(
    'higher',
    'Higher timeframe context',
    'HTF|LTF|multi timeframe|higher time frame|top down analysis',
    'Use the slower chart to establish a range and the faster chart to describe events inside it.'
  ),
  price(
    'expansion',
    'Compression and expansion',
    'volatility|ATR|inside bar|flag|breakout|retest',
    'A narrowing range describes quieter trading. Expansion describes a larger move. Direction is a separate observation.'
  ),
  price(
    'vwap',
    'Volume-weighted average price',
    'VWAP|anchored VWAP|AVWAP|standard deviation bands',
    'VWAP is the sum of price times quantity divided by total quantity from a chosen start. Bands depend on how the platform measures dispersion.'
  ),
  price(
    'wyckoff',
    'Springs and upthrusts',
    'Wyckoff|spring|upthrust|UTAD',
    'A spring probes below a range and returns inside. Its opposite at the top is an upthrust. Later tests help you assess whether the range held.'
  ),
  auction(
    'amt',
    'Auction market theory',
    'AMT|auction market theory|balance and imbalance|price discovery',
    'An auction explores prices. Balance describes two-way trade in a familiar range. Imbalance describes movement to find a different range.'
  ),
  auction(
    'acceptance',
    'Acceptance and rejection',
    'failed auction|acceptance|rejection of value|failed breakout',
    'Ask whether trade continues beyond a reference or promptly returns. Define the time and price window before you judge the result.'
  ),
  auction(
    'participants',
    'Initiative and responsive activity',
    'initiative buying|responsive selling|responsive buying|initiative selling',
    'Initiative activity pushes away from previous value. Responsive activity tries to bring prices back toward that reference.'
  ),
  auction(
    'inventory',
    'Overnight inventory',
    'overnight inventory|inventory correction|gap and go',
    'Estimate where overnight trade occurred relative to the previous close. Treat an inventory label as shorthand for location.'
  ),
  auction(
    'initial',
    'Initial balance',
    'IB|initial balance|range extension|opening types',
    'Initial balance usually means the first hour’s range in a chosen session. A later move beyond either end is a range extension.'
  ),
  auction(
    'days',
    'Day types',
    'trend day|normal day|neutral day|double distribution|non trend|normal variation',
    'Classify where price spent time and which sides of the initial balance extended. Day types summarize completed behavior.'
  ),
  profile(
    'volume',
    'Volume profile',
    'VP|VPVR|volume profile|VPOC|point of control|POC|fixed range',
    'A horizontal bar shows the quantity traded in one price row over a chosen period. The longest row is its volume point of control.'
  ),
  profile(
    'value',
    'Value area boundaries',
    'VAH|VAL|value area high|value area low|developing value|value migration',
    'A common value area grows outward from the busiest row until it encloses about 70% of volume or TPOs. Its upper and lower edges are VAH and VAL.'
  ),
  profile(
    'nodes',
    'Heavy and thin areas',
    'HVN|LVN|high volume node|low volume node|volume shelf|naked POC',
    'A high volume node is a local bulge. A low volume node is a local valley. Compare a row with its neighbors.'
  ),
  profile(
    'tpo',
    'Time price opportunity',
    'TPO|market profile|time price opportunity|letters',
    'Count one mark when a price row trades during a time bracket. Traditional profiles often use 30-minute brackets. Our short examples use five.'
  ),
  profile(
    'excess',
    'Single prints and excess',
    'single prints|excess|poor high|poor low|buying tail|selling tail',
    'A single-print row has only one time bracket. A taper of such rows at an extreme may indicate excess. A flat edge with repeated visits may look poor.'
  ),
  profile(
    'shape',
    'Profile shapes and composites',
    'p shape|b shape|d shape|composite profile|D shaped|P shaped|B shaped',
    'A centered distribution looks like a D. A bulky top with a thin lower tail looks like a P. A bulky bottom with a thin top looks like a lowercase b.'
  ),
  flow(
    'flow',
    'Reading order flow',
    'order flow|orderflow|market order|limit order|tape reading|time and sales|aggressor',
    'One side of a trade accepts available liquidity. The other side supplies a resting order. Order flow looks at which side initiated, how much traded and how far price moved.'
  ),
  flow(
    'delta',
    'Cumulative volume delta',
    'CVD|delta divergence|volume delta|cumulative volume delta|bar delta',
    'Subtract sell-initiated quantity from buy-initiated quantity in each bar. Add those differences from a defined starting point to get CVD.'
  ),
  flow(
    'footprint',
    'Footprint charts',
    'footprint|numbers bars|bid ask|bid x ask|volume ladder',
    'A bid-by-ask footprint splits executed quantity at each price into trades hitting bids on the left and lifting offers on the right.'
  ),
  flow(
    'stacked',
    'Stacked imbalances',
    'diagonal imbalance|stacked imbalance|footprint imbalance|ratio imbalance',
    'One convention compares buying at the offer against selling one tick lower. Adjacent price rows passing your ratio test form a stack.'
  ),
  flow(
    'absorption',
    'Absorption',
    'absorption|passive liquidity|trapped buyers|trapped sellers',
    'Large aggressive orders with little forward progress can be consistent with passive traders absorbing them. Price and delta alone cannot identify the participant.'
  ),
  flow(
    'exhaustion',
    'Exhaustion',
    'exhaustion',
    'Exhaustion describes fading aggressive interest near an extreme. Absorption describes strong aggression meeting enough opposite liquidity to stall.'
  ),
  flow(
    'depth',
    'Depth of market',
    'DOM|order book|heatmap|resting liquidity|level 2|pulling|stacking|market depth',
    'The book shows displayed limit orders waiting at prices. A depth heatmap shows how displayed size changes over time. A cancellation can remove a wall before a trade.'
  ),
  flow(
    'iceberg',
    'Icebergs and replenishment',
    'iceberg|hidden liquidity|MBO|MBP|queue position',
    'An iceberg shows only part of its total quantity. Repeated fills and new displayed quantity at one price may suggest replenishment.'
  ),
  flow(
    'sweepbook',
    'Liquidity sweeps in the book',
    'sweep the book|slippage|spread|book sweep',
    'An aggressive order can consume multiple price levels. That differs from an ICT sweep, which describes price passing a chart reference.'
  ),
  process(
    'sample',
    'Does this setup work for me?',
    'sample size|expectancy|win rate|backtest|edge',
    'Define the setup before counting. Include losses, check missing data and reserve later trades for testing. Copied fills can represent one decision.'
  ),
  process(
    'risk',
    'Plan versus outcome',
    'risk management|R multiple|stop loss|process|discipline|invalidation',
    'Use the amount you planned to risk at entry as one R. Keep the outcome separate from whether you followed the plan.'
  ),
  process(
    'review',
    'Reviewing mistakes',
    'FOMO|revenge trading|overtrading|psychology|hesitation|journal|mistakes',
    'Separate observations from explanations. A rapid reentry is measurable. A revenge motive needs your own account of the decision.'
  )
]

const normalize = (value: string) =>
  value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(' ')
    .map((word) => (word.length > 3 ? word.replace(/s$/, '') : word))
    .join(' ')
export function findLesson(query: string): Lesson | undefined {
  const q = normalize(query)
  if (!q) return
  const exact = lessons.find((l) => q === normalize(l.id) || q === normalize(l.title))
  if (exact) return exact
  let best: Lesson | undefined
  let length = 0
  for (const l of lessons) {
    for (const t of [l.title, ...l.aliases]) {
      const term = normalize(t)
      if (term.length > length && (' ' + q + ' ').includes(' ' + term + ' ')) {
        best = l
        length = term.length
      }
    }
  }
  return best
}
/** The names of lessons that stand in these words, whole: "vwap", "mean threshold". */
export function namesIn(words: string): string[] {
  const said = ` ${normalize(words)} `
  return [...new Set(lessons.flatMap((l) => (l.category === 'Process' ? [] : [l.title, ...l.aliases])).map(normalize))].filter((name) => said.includes(` ${name} `))
}
export function searchLessons(query: string, track?: Track): Lesson[] {
  const terms = normalize(query).split(' ')
  const match = findLesson(query)
  const results = lessons.filter((l) => {
    if (track && l.category !== track) return false
    const corpus = normalize([l.title, ...l.aliases, l.category, l.summary, l.id].join(' '))
    return l === match || terms.every((term) => corpus.includes(term))
  })
  return results.sort((a, b) => Number(b === match) - Number(a === match))
}
