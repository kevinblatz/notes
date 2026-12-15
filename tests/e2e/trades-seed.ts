/**
 * A sample journal for the desktop tests and for screenshots: six weeks of a three-month trader
 * on several prop accounts, ending Friday 27 November 2026 (trades-helpers FRIDAY).
 *
 * Every trade he took, and both runs, came in with his copier's file (trades-helpers
 * `fromFile`): only a broker or copier import makes a trade, so the figures count them. The setups
 * he did not take and the two entries of only words have no file behind them.
 *
 * EVERYTHING HERE IS MADE UP. No figure stands for a real trade, and nothing in the app ships
 * with it: it exists so that views are built and looked at with believable entries (messy
 * paragraphs, several accounts, a bad week, things not taken, runs, entries with only words).
 *
 * The story it tells, so that Stats, Study and "looks like" have something to show:
 *   - Silver Bullet and Judas entries off a 5m FVG after a sweep in NY AM are the edge;
 *   - lunch trades and chased entries lose; a loss is sometimes followed by a revenge trade;
 *   - the week of 2 November is a drawdown; three trades broke the plan and still won;
 *   - Thursday 26 November is Thanksgiving: nothing logged.
 *   - Friday's first trade looks like the one from Thursday 19 November.
 *
 * Use: `await seedJournal(app, sampleEntries(), sampleConfig())` before the Trades tab is opened.
 */
import type { InstrumentKey } from '@shared/risk'
import type { Account, AccountGroup, Direction, EntryConfluence, EntryData, EntryRule, EntryState, JournalConfig, Leg, RuleAnswer, Timeframe } from '@shared/trades/types'
import { accountOf, blankEntry, fromFile, legOf } from './trades-helpers'

export const SAMPLE_ACCOUNTS: Account[] = [
  accountOf('acct-apex-e1', { name: 'Apex Eval 1', firm: 'Apex', kind: 'evaluation', sizeCents: 5_000_000, color: 'blue' }),
  accountOf('acct-apex-e2', { name: 'Apex Eval 2', firm: 'Apex', kind: 'evaluation', sizeCents: 5_000_000, color: 'violet' }),
  accountOf('acct-apex-pa', { name: 'Apex PA', firm: 'Apex', kind: 'funded', sizeCents: 5_000_000, color: 'amber' }),
  accountOf('acct-ts-50k', { name: 'Topstep 50k', firm: 'Topstep', kind: 'evaluation', sizeCents: 5_000_000, color: 'pink' }),
  accountOf('acct-own', { name: 'Personal', firm: '', kind: 'personal', sizeCents: null, color: 'orange' })
]

export const SAMPLE_GROUPS: AccountGroup[] = [
  { id: 'group-apex', name: 'Apex copy', members: [{ accountId: 'acct-apex-e1', contracts: 2 }, { accountId: 'acct-apex-e2', contracts: 2 }, { accountId: 'acct-apex-pa', contracts: 1 }] },
  { id: 'group-evals', name: 'Evals', members: [{ accountId: 'acct-apex-e1', contracts: null }, { accountId: 'acct-apex-e2', contracts: null }, { accountId: 'acct-ts-50k', contracts: null }] }
]

/** The journal's lists stay the defaults; only the accounts, the groups and his name are set. */
export function sampleConfig(): Partial<JournalConfig> {
  return { accounts: SAMPLE_ACCOUNTS, groups: SAMPLE_GROUPS }
}

const ACCOUNT: Record<string, string> = { e1: 'acct-apex-e1', e2: 'acct-apex-e2', pa: 'acct-apex-pa', ts: 'acct-ts-50k', own: 'acct-own' }
/** Dollars one R is worth on each account in this story. */
const R_DOLLARS: Record<string, number> = { e1: 100, e2: 100, pa: 50, ts: 50, own: 50 }
const LEG_CONTRACTS: Record<string, number> = { e1: 2, e2: 2, pa: 1, ts: 1, own: 1 }

/** The five rules that are on by default, in their order: one letter each in `rules` below. */
const RULES: Array<[string, string]> = [
  ['sweep-first', 'Liquidity swept first'],
  ['killzone', 'Waited for the killzone'],
  ['htf-bias', 'HTF bias aligned'],
  ['risk-planned', 'Risk as planned'],
  ['no-move-stop', 'Did not move the stop']
]
const ANSWER: Record<string, RuleAnswer | null> = { F: 'followed', B: 'broken', N: 'na', '-': null }

function rules(letters: string): EntryRule[] {
  return RULES.map(([ruleId, text], index) => ({ ruleId, text, answer: ANSWER[letters[index] ?? '-'] ?? null }))
}

/** "fvg@5m sweep mss@1m" */
function confluences(text: string): EntryConfluence[] {
  return text
    .split(' ')
    .filter(Boolean)
    .map((part) => {
      const [id, tf] = part.split('@')
      return { id: id!, tf: (tf as Timeframe | undefined) ?? null }
    })
}

/** "calm:before patient:during proud" */
function states(text: string): EntryState[] {
  return text
    .split(' ')
    .filter(Boolean)
    .map((part) => {
      const [id, phase] = part.split(':')
      return { id: id!, phase: (phase as EntryState['phase'] | undefined) ?? null }
    })
}

const minutes = (clock: string): number => Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3, 5))

/** New York was four hours behind UTC until Sunday 1 November 2026, five after. */
function at(day: string, clock: string): number {
  const offset = day < '2026-11-01' ? 4 : 5
  return Date.parse(`${day}T${clock}:00Z`) + offset * 3_600_000
}

function sessionAt(min: number): string {
  if (min >= 18 * 60 || min < 2 * 60) return 'asia'
  if (min < 7 * 60) return 'london'
  if (min < 12 * 60) return 'ny-am'
  if (min < 13 * 60) return 'ny-lunch'
  return 'ny-pm'
}

/** Legs for "e1 e2 pa": each account's net is its R dollars times `r` (in hundredths) times `scale`. */
function legsFor(accounts: string, r100: number | null, scale = 1, explicit?: Record<string, number>): Leg[] {
  return accounts
    .split(' ')
    .filter(Boolean)
    .map((key) => {
      const dollars = explicit ? explicit[key] ?? null : r100 === null ? null : (r100 / 100) * R_DOLLARS[key]! * scale
      return legOf(ACCOUNT[key]!, dollars === null ? null : Math.round(dollars * 100), { contracts: LEG_CONTRACTS[key]! })
    })
}

interface TradeRow {
  day: string
  /** Time in, New York clock "HH:MM". */
  time: string
  /** "MNQ short" */
  what: `${InstrumentKey} ${Direction}`
  text: string
  /** R in hundredths; null when he gave none. */
  r: number | null
  /** Accounts by short name: "e1 e2 pa ts own". */
  on?: string
  /** Twice the usual risk and so on. */
  scale?: number
  setup?: string
  conf?: string
  tf?: string
  bias?: 'bullish' | 'bearish' | 'neutral'
  /** In, stop, target, out: whole prices (null to leave one out). */
  px?: [number, number, number | null, number | null]
  /** Minutes in the trade. */
  held?: number
  rules?: string
  mistakes?: string
  states?: string
  looked?: boolean
  again?: 'yes' | 'change' | 'no'
  model?: boolean
  lesson?: string
  missed?: boolean
}

function trade(row: TradeRow): EntryData {
  const [instrument, direction] = row.what.split(' ') as [InstrumentKey, Direction]
  const entryMin = minutes(row.time)
  const hundredths = (value: number | null | undefined): number | null => (value === null || value === undefined ? null : Math.round(value * 100))
  const logged = at(row.day, row.time) + ((row.held ?? 12) + 9) * 60_000
  const data = blankEntry({
    day: row.day,
    loggedAt: logged,
    missed: row.missed ?? false,
    entryMin,
    exitMin: row.held && !row.missed ? entryMin + row.held : null,
    instrument,
    direction,
    bias: row.bias ?? null,
    session: sessionAt(entryMin),
    setup: row.setup ?? null,
    confluences: confluences(row.conf ?? ''),
    timeframes: (row.tf ?? '').split(' ').filter(Boolean).map((id) => ({ id: id as Timeframe })),
    entryPrice: hundredths(row.px?.[0]),
    stopPrice: hundredths(row.px?.[1]),
    targetPrice: hundredths(row.px?.[2]),
    exitPrice: hundredths(row.px?.[3]),
    r: row.missed ? null : row.r,
    outcome: row.missed || row.r === null ? null : row.r > 10 ? 'win' : row.r < -10 ? 'loss' : 'breakeven',
    contracts: row.on && !row.missed ? 2 : null,
    legs: row.missed ? [] : legsFor(row.on ?? '', row.r, row.scale),
    rules: rules(row.rules ?? '-----'),
    mistakes: (row.mistakes ?? '').split(' ').filter(Boolean).map((id) => ({ id })),
    states: states(row.states ?? ''),
    rawText: row.text,
    review: { lookedAt: row.looked ? logged + 3 * 86_400_000 : null, takeAgain: row.again ?? null, model: row.model ?? false, lesson: row.lesson ?? '' }
  })
  return data.missed ? data : fromFile(data, `Sample-1|${instrument}|${direction}|${row.day}T${row.time}`)
}

interface RunRow {
  day: string
  from: string
  to: string
  instrument: InstrumentKey
  text: string
  count: [number, number]
  winners: number | null
  losers: number | null
  /** Dollars per account. */
  nets: Record<string, number>
  mistakes?: string
  states?: string
  looked?: boolean
}

function run(row: RunRow): EntryData {
  const logged = at(row.day, row.to) + 6 * 60_000
  const data = blankEntry({
    kind: 'run',
    day: row.day,
    loggedAt: logged,
    windowStartMin: minutes(row.from),
    windowEndMin: minutes(row.to),
    instrument: row.instrument,
    session: sessionAt(minutes(row.from)),
    tradeCountMin: row.count[0],
    tradeCountMax: row.count[1],
    winners: row.winners,
    losers: row.losers,
    legs: legsFor(Object.keys(row.nets).join(' '), null, 1, row.nets),
    mistakes: (row.mistakes ?? '').split(' ').filter(Boolean).map((id) => ({ id })),
    states: states(row.states ?? ''),
    rawText: row.text,
    review: { lookedAt: row.looked ? logged + 2 * 86_400_000 : null, takeAgain: null, model: false, lesson: '' }
  })
  return fromFile(data, `Sample-1|${row.instrument}|run|${row.day}T${row.from}`)
}

function words(day: string, time: string, text: string, stateText = ''): EntryData {
  return blankEntry({ day, loggedAt: at(day, time), rawText: text, states: states(stateText) })
}

/** Forty-five entries, oldest first. A fresh copy each call. */
export function sampleEntries(): EntryData[] {
  return [
    // Week of 19 October: finding his feet.
    trade({ day: '2026-10-19', time: '09:48', what: 'MNQ long', r: 150, on: 'e1', setup: 'continuation', conf: 'fvg@5m htf-aligned', tf: '5m', bias: 'bullish', px: [21420, 21400, 21460, 21450], held: 18, rules: 'NFFFF', states: 'patient:before', looked: true, again: 'yes', text: 'waited for the 5m fvg after the open drive, long mnq. took partials at 1r and the rest at 1.5. clean one, felt patient for once' }),
    trade({ day: '2026-10-19', time: '12:20', what: 'MNQ short', r: -100, on: 'e1', rules: 'BBNFF', mistakes: 'no-plan', states: 'bored:before', held: 4, looked: true, again: 'no', lesson: 'Lunch is not my time.', text: 'lunch chop. shorted for no real reason and got stopped in 4 min. bored trading again' }),
    trade({ day: '2026-10-20', time: '10:08', what: 'ES long', r: 220, on: 'e1 e2', setup: 'silver-bullet', conf: 'fvg@1m sweep', tf: '1m', bias: 'bullish', px: [6082, 6078, 6092, 6090.75], held: 26, rules: 'FFFFF', states: 'calm:during', looked: true, again: 'yes', text: 'silver bullet long on es after ssl got swept at the 10 oclock low. 1m fvg entry, held to just under the am high. +2.2r on both evals' }),
    trade({ day: '2026-10-21', time: '09:35', what: 'NQ short', r: -100, on: 'e1 e2', scale: 2, setup: 'reversal', conf: 'ob@15m', tf: '15m', bias: 'bullish', rules: 'BFBFF', mistakes: 'early-entry against-bias', states: 'anxious:before', held: 6, looked: true, again: 'no', text: 'jumped in early at the open before any sweep, shorting straight into a 15m bullish ob. dumb. -1r on both evals' }),
    trade({ day: '2026-10-21', time: '09:58', what: 'NQ short', r: -100, on: 'e1 e2', scale: 3, rules: 'BFBBF', mistakes: 'revenge oversized', states: 'angry:during frustrated:after', held: 5, looked: true, again: 'no', lesson: 'One loss, then I stand up.', text: 'tried to get it back right away with more size. stopped again. i need to walk away after the first loss' }),
    trade({ day: '2026-10-22', time: '10:10', what: 'MNQ long', r: null, missed: true, setup: 'silver-bullet', conf: 'fvg@5m sweep', tf: '5m', bias: 'bullish', mistakes: 'missed-entry', states: 'hesitant:before', looked: true, text: 'saw the sweep and the 5m fvg at 1010 and just froze. it ran 60 points without me. hesitated bc of yesterday' }),
    trade({ day: '2026-10-23', time: '10:15', what: 'MNQ long', r: 300, on: 'e1 e2', setup: 'silver-bullet', conf: 'fvg@5m sweep mss@1m', tf: '5m 1m', bias: 'bullish', px: [21388, 21368, 21450, 21448], held: 31, rules: 'FFFFF', states: 'confident:before calm:during', looked: true, again: 'yes', text: 'same setup as yesterday and this time i took it. sweep of the london low, mss on the 1m, entry on the 5m fvg. +3r' }),

    // Week of 26 October: a good week, and the first day on the funded account.
    trade({ day: '2026-10-26', time: '09:52', what: 'MNQ short', r: 250, on: 'e1 e2', setup: 'judas', conf: 'sweep smt fvg@5m', tf: '5m', bias: 'bearish', px: [21512, 21532, 21460, 21462], held: 22, rules: 'FFFFF', states: 'calm:before patient:during', looked: true, again: 'yes', text: 'judas up into the open then smt with es and a 5m sibi. short mnq, tp just above the london low. +2.5r, calm the whole time' }),
    trade({ day: '2026-10-27', time: '10:22', what: 'ES long', r: 180, on: 'e1 e2', setup: 'silver-bullet', conf: 'fvg@1m sweep', tf: '1m', bias: 'bullish', held: 15, rules: 'FFFFF', mistakes: 'cut-early', states: 'anxious:during', looked: true, again: 'change', lesson: 'Leave the runner on.', text: 'sb long again off the 1m fvg. closed at 1.8r bc it stalled under the high, it went another 6 handles after ofc' }),
    trade({ day: '2026-10-27', time: '13:40', what: 'ES short', r: -100, on: 'e1 e2', setup: 'continuation', conf: 'ob@5m sweep', tf: '5m', bias: 'bearish', held: 9, rules: 'FFFFF', states: 'calm:during', looked: true, again: 'yes', text: 'pm continuation short off the 5m ob after the lunch high got taken. stopped for 1r. plan was fine, just didnt work' }),
    trade({ day: '2026-10-28', time: '09:41', what: 'NQ long', r: 400, on: 'e1 e2', setup: 'unicorn', conf: 'breaker@5m fvg@5m sweep', tf: '5m', bias: 'bullish', px: [21340, 21320, 21420, 21420], held: 37, rules: 'FFFFF', states: 'focused:before calm:during proud:after', looked: true, again: 'yes', model: true, lesson: 'Breaker and FVG overlapping after the sweep is the one.', text: 'unicorn. swept the overnight low, breaker + fvg overlap on the 5, long nq 21340 stop 21320 and it went straight to the pdh. full tp +4r. didnt touch anything' }),
    run({ day: '2026-10-29', from: '09:30', to: '10:15', instrument: 'MNQ', count: [4, 4], winners: 3, losers: 1, nets: { e1: 180, e2: 180 }, states: 'focused:during', looked: true, text: 'scalped the 930 open, 4 trades on mnq, 3 winners 1 loser. ended +180 each on the evals. fast but i stayed in control' }),
    trade({ day: '2026-10-30', time: '10:05', what: 'MNQ long', r: 200, on: 'e1 e2 pa', setup: 'silver-bullet', conf: 'fvg@5m sweep', tf: '5m', bias: 'bullish', held: 24, rules: 'FFFFF', states: 'confident:before', looked: true, again: 'yes', text: 'first day with the PA in the copier. sb long, 5m fvg after the sweep of the 945 low. +2r, kept it at 1 micro on the PA' }),

    // Week of 2 November: the drawdown.
    trade({ day: '2026-11-02', time: '09:33', what: 'NQ long', r: -100, on: 'e1 e2 pa', scale: 2, rules: 'BBNFF', mistakes: 'fomo-entry chased', states: 'fomo:before', held: 3, looked: true, again: 'no', text: 'fomod the open. no sweep no mss nothing, just didnt want to miss it. stopped in 3 min' }),
    trade({ day: '2026-11-02', time: '09:50', what: 'NQ short', r: -100, on: 'e1 e2 pa', scale: 2, setup: 'reversal', conf: 'mss@1m', tf: '1m', rules: 'BFNBF', mistakes: 'revenge', states: 'angry:during', held: 7, looked: true, again: 'no', text: 'flipped short to make it back. wicked out by 2 ticks then it went my way. revenge trade' }),
    trade({ day: '2026-11-02', time: '10:40', what: 'NQ short', r: -150, on: 'e1 e2 pa', scale: 3, rules: 'BFBBB', mistakes: 'revenge moved-stop oversized', states: 'angry:during disappointed:after', held: 14, looked: true, again: 'no', lesson: 'Three losses in a row means the day is over.', text: 'third one. sized up and moved my stop when it came for me. -1.5r. done. this is exactly what i said i wouldnt do' }),
    trade({ day: '2026-11-03', time: '10:12', what: 'ES long', r: -100, on: 'e1 e2 pa', setup: 'silver-bullet', conf: 'fvg@1m sweep', tf: '1m', bias: 'bullish', px: [6104.25, 6100.25, 6114, 6100.25], held: 8, rules: 'FFFFF', states: 'calm:before calm:after', looked: true, again: 'yes', text: 'did everything right today. sweep, 1m fvg, inside the window, htf with me. stopped for 1r. im actually ok with this one' }),
    trade({ day: '2026-11-04', time: '12:25', what: 'MES long', r: -100, on: 'own', rules: 'BBNFF', mistakes: 'no-plan', states: 'bored:before', held: 11, looked: true, again: 'no', text: 'lunch again. 1 mes on the personal just to be in something. -1r. rule is no trades 12 to 130 and i broke it' }),
    trade({ day: '2026-11-04', time: '14:10', what: 'MNQ short', r: 120, on: 'e1 e2 pa', setup: 'silver-bullet', conf: 'fvg@5m sweep', tf: '5m', bias: 'bearish', held: 12, rules: 'FFFFF', mistakes: 'cut-early', states: 'anxious:during relieved:after', looked: true, again: 'change', text: 'pm silver bullet short. cut it at 1.2r bc i was scared to give another one back. it went to 3r. scared money' }),
    trade({ day: '2026-11-05', time: '09:45', what: 'NQ long', r: 0, on: 'e1 e2 pa', setup: 'continuation', conf: 'fvg@15m htf-aligned', tf: '15m', bias: 'bullish', held: 28, rules: 'NFFFF', states: 'patient:during', looked: false, text: 'long off the 15m fvg, moved to be at 1r like the plan says and got tapped out before it ran. be. fine' }),
    trade({ day: '2026-11-06', time: '10:30', what: 'MNQ long', r: 150, on: 'e1 e2 pa', conf: 'displacement', tf: '5m', bias: 'bullish', held: 10, rules: 'BFFFF', mistakes: 'chased late-entry', states: 'fomo:before relieved:after', looked: true, again: 'no', lesson: 'It paid, and it was still a bad trade.', text: 'chased it after the displacement, no retrace entry at all. it worked +1.5r but thats luck not skill' }),

    // Week of 9 November: back to the plan.
    trade({ day: '2026-11-09', time: '10:03', what: 'MNQ short', r: 280, on: 'e1 e2 pa ts', setup: 'silver-bullet', conf: 'fvg@5m sweep smt', tf: '5m', bias: 'bearish', px: [21610, 21630, 21550, 21554], held: 29, rules: 'FFFFF', states: 'patient:before calm:during', looked: true, again: 'yes', text: 'back to basics. waited for 10, bsl swept, smt with es, 5m sibi. short mnq 21610 stop 21630. +2.8r on everything incl the new topstep' }),
    trade({ day: '2026-11-10', time: '09:58', what: 'ES short', r: 200, on: 'e1 e2 pa ts', setup: 'judas', conf: 'sweep pdh fvg@5m', tf: '5m', bias: 'bearish', held: 33, rules: 'FFFFF', states: 'calm:during', looked: true, again: 'yes', text: 'judas into the pdh then the 5m fvg short. +2r. waited for it' }),
    trade({ day: '2026-11-10', time: '11:20', what: 'ES long', r: -100, on: 'e1 e2 pa ts', conf: 'ob@5m', tf: '5m', rules: 'BBFFF', mistakes: 'late-entry overtraded', states: 'impatient:before greedy:before', held: 6, looked: false, text: 'already green and wanted more. long at 1120 after the killzone was done, no sweep. -1r. gave half of it back' }),
    trade({ day: '2026-11-11', time: '10:14', what: 'ES short', r: null, missed: true, setup: 'unicorn', conf: 'breaker@15m fvg@5m sweep', tf: '15m 5m', bias: 'bearish', mistakes: 'missed-entry', states: 'disciplined:after proud:after', looked: true, text: 'limit missed by 2 ticks on the unicorn then watched it run 40 handles. didnt chase tho so thats a win in my book' }),
    trade({ day: '2026-11-12', time: '10:10', what: 'NQ long', r: 320, on: 'e1 e2 pa ts', setup: 'silver-bullet', conf: 'fvg@1m sweep mss@1m', tf: '1m', bias: 'bullish', px: [21455, 21435, 21520, 21519], held: 21, rules: 'FFFFF', states: 'confident:before calm:during', looked: true, again: 'yes', model: true, lesson: 'Sweep, MSS, FVG, in the window. Nothing else.', text: 'A+ silver bullet. ssl swept at 1004, mss on the 1m, long nq 21455 off the 1m bisi. tp at the am high for +3.2r. this is the trade' }),
    trade({ day: '2026-11-12', time: '13:50', what: 'NQ short', r: -100, on: 'e1 e2 pa ts', setup: 'turtle-soup', conf: 'sweep hod', tf: '5m', bias: 'bearish', held: 13, rules: 'FFFFF', states: 'calm:during', looked: false, text: 'turtle soup short on the sweep of the hod in the pm killzone. stopped. it was a fine idea, the high just wasnt in yet' }),
    run({ day: '2026-11-13', from: '09:30', to: '11:00', instrument: 'ES', count: [3, 3], winners: 1, losers: 2, nets: { e1: -80, e2: -80 }, mistakes: 'overtraded', states: 'frustrated:after tired:before', looked: false, text: 'took 3 trades in the am all on es. first two were losers bc i kept shorting into the 15m bullish ob like an idiot. third one i flipped long and it paid. net -80 each on the evals' }),
    words('2026-11-13', '16:10', 'slept like 4 hours last night and it showed. no more trading on bad sleep. writing this so i remember', 'tired'),

    // Week of 16 November.
    trade({ day: '2026-11-16', time: '09:47', what: 'MNQ long', r: 240, on: 'e1 e2 pa ts', setup: 'model-2022', conf: 'sweep mss@5m fvg@5m', tf: '5m', bias: 'bullish', held: 26, rules: 'FFFFF', states: 'focused:before', looked: false, text: '2022 model long. swept the london low at the open, mss on the 5 and the fvg right under it. +2.4r' }),
    trade({ day: '2026-11-17', time: '10:18', what: 'MNQ short', r: -100, on: 'e1 e2 pa ts', setup: 'silver-bullet', conf: 'fvg@5m sweep', tf: '5m', bias: 'bearish', px: [21702, 21722, 21640, 21722], held: 5, rules: 'FFFFF', states: 'calm:during', looked: false, text: 'sb short off the 5m sibi, stopped out on a second run of the high. normal loss' }),
    trade({ day: '2026-11-17', time: '10:44', what: 'MNQ short', r: 200, on: 'e1 e2 pa ts', setup: 'silver-bullet', conf: 'fvg@1m sweep mss@1m', tf: '1m', bias: 'bearish', px: [21716, 21736, 21660, 21676], held: 17, rules: 'FFFFF', states: 'patient:before', looked: false, text: 're entered after the stop run bc the idea was still good and it was still inside the window. 1m this time. +2r. glad i didnt tilt' }),
    trade({ day: '2026-11-18', time: '12:10', what: 'ES long', r: -100, on: 'e1 e2 pa ts', rules: 'BBNFF', mistakes: 'no-plan', states: 'bored:before', held: 7, looked: false, text: 'lunch. again. no reason. -1r. why do i keep doing this' }),
    trade({ day: '2026-11-18', time: '14:20', what: 'ES short', r: 160, on: 'e1 e2 pa ts', setup: 'silver-bullet', conf: 'fvg@5m sweep bsl', tf: '5m', bias: 'bearish', held: 19, rules: 'FFFFF', states: 'calm:during', looked: false, text: 'pm sb short after bsl got taken at the lunch high. 5m fvg. +1.6r, got the lunch loss back the right way' }),
    trade({ day: '2026-11-19', time: '09:55', what: 'NQ short', r: 400, on: 'e1 e2 pa', scale: 0.48, setup: 'judas', conf: 'sweep smt fvg@5m', tf: '5m', bias: 'bearish', px: [21684, 21702, 21610, 21612], held: 20, rules: 'FFFFF', states: 'calm:before calm:during', looked: true, again: 'yes', model: true, lesson: 'Judas into the London high, then the 5m gap.', text: 'london swept asia lows overnight then ny open ran the london high and left a sibi on the 5. waited for price to come back into it, shorted nq 21684 stop 21702 tp at the asia low. tp hit in like 20 min. calm the whole time, didnt touch anything' }),
    words('2026-11-20', '09:20', 'didnt trade today. pce at 830 and i dont trust it. watched nq dump 200 points off the 4h fvg tho which was my level so kinda proud i stayed out but also annoyed', 'proud frustrated'),
    trade({ day: '2026-11-20', time: '10:25', what: 'MNQ long', r: 100, on: 'own', conf: 'fvg@1m', tf: '1m', bias: 'bearish', held: 9, rules: 'NFBFF', mistakes: 'against-bias', states: 'overconfident:before', looked: false, text: 'ok i did take one. 1 mnq long on the personal against my own bias bc it looked strong. +1r. shouldnt count' }),

    // Week of 23 November (Thursday is Thanksgiving).
    trade({ day: '2026-11-23', time: '10:07', what: 'MNQ long', r: 260, on: 'e1 e2 pa ts', setup: 'silver-bullet', conf: 'fvg@5m sweep mss@1m', tf: '5m 1m', bias: 'bullish', px: [21540, 21520, 21600, 21592], held: 23, rules: 'FFFFF', states: 'patient:before calm:during', looked: false, text: 'sb long. ssl under the 10 oclock low, mss on the 1, 5m bisi entry 21540 stop 21520. closed 21592 into the high, +2.6r' }),
    trade({ day: '2026-11-23', time: '13:35', what: 'MNQ long', r: -100, on: 'e1 e2 pa ts', setup: 'continuation', conf: 'ob@15m htf-aligned', tf: '15m', bias: 'bullish', held: 16, rules: 'NFFFF', states: 'calm:during', looked: false, text: 'pm continuation long off the 15m ob. stopped. one and done for the afternoon like i said' }),
    trade({ day: '2026-11-24', time: '13:45', what: 'NQ short', r: 220, on: 'own', setup: 'turtle-soup', conf: 'sweep fvg@5m', tf: '5m', bias: 'bearish', held: 34, rules: 'FFFFF', states: 'patient:during', looked: false, text: 'late log. shorted the ny pm sweep of the lunch high around 145, 5m fvg entry, held for the 3r target, got 2.2r before it reversed so i trailed and got out. 2 nq on the personal. was patient for once' }),
    trade({ day: '2026-11-25', time: '09:50', what: 'ES long', r: 300, on: 'e1 e2 pa', setup: 'unicorn', conf: 'breaker@5m fvg@5m sweep', tf: '5m', bias: 'bullish', px: [6077.25, 6073.25, 6089.25, 6089.25], held: 27, rules: 'FFFFF', states: 'focused:before calm:during', looked: false, text: 'unicorn long on es. swept the overnight low, 5m breaker + bisi, long from 6077.25 to 6089.25. felt good, no hesitation this time' }),
    trade({ day: '2026-11-25', time: '11:30', what: 'ES short', r: -100, on: 'e1 e2 pa', conf: 'ob@5m', tf: '5m', rules: 'BBFFF', mistakes: 'overtraded', states: 'greedy:before disappointed:after', held: 8, looked: false, text: 'shouldnt have taken a second one. already had my trade, wanted more before the holiday. -1r' }),

    // Friday 27 November: "today" in the tests.
    trade({ day: '2026-11-27', time: '09:52', what: 'NQ short', r: 240, on: 'e1 e2 pa', setup: 'judas', conf: 'sweep fvg@5m', tf: '5m', bias: 'bearish', px: [21640, 21660, 21590, 21592], held: 19, rules: 'FFFFF', states: 'calm:before', looked: false, text: 'ny open ran the london high then left a sibi on the 5. waited for the retrace, short nq 21640 stop 21660, out at 21592 just above the target. +2.4r' }),
    trade({ day: '2026-11-27', time: '10:40', what: 'NQ long', r: -100, on: 'e1 e2 pa', setup: 'silver-bullet', conf: 'fvg@1m sweep', tf: '1m', bias: 'bearish', held: 6, rules: 'FFBFF', mistakes: 'against-bias', states: 'overconfident:before', looked: false, text: 'tried the long side after the low got swept even tho my bias was down all morning. stopped. should have been done for the day' })
  ]
}
