/**
 * The words a question to Q can hold: the closed lists behind `ask/read.ts`. Every word he types is
 * a name out of his own lists, one of these, or a word Q says it did not get. Nothing here reads a
 * question; the lists are in one place so that a word is looked up in one place only.
 *
 *   SHORT        his shorthand, written out ("hows" is "how is", "wo" is "without")
 *   TOGETHER     one word he writes as two
 *   SMALL        words that change nothing in a question
 *   OF_TRADES    what any question about his trades may say of them
 *   OF           the words each want answers beside those; a content word outside them is one it would pass over
 *   MORE_NAMES   what he calls a setup, a mistake or a state beside the names in his lists
 *   NOT_IN_LISTS spellings of his lists that a question uses for something else
 */

import { byWord } from '@shared/byWord'

const words = (list: string): ReadonlySet<string> => new Set(list.split(/\s+/).filter(Boolean))

/** Written out before anything is read, so each rule is written once. */
export const SHORT = byWord<string>({
  u: 'you', ya: 'you', ur: 'your', r: 'are', w: 'with', wo: 'without', 'w/o': 'without', 'w/': 'with', n: 'and', '&': 'and', '+': 'and', ab: 'about', abt: 'about', bout: 'about',
  yday: 'yesterday', yest: 'yesterday', tdy: 'today', '2day': 'today', todays: "today's", yesterdays: "yesterday's", tmrw: 'tomorrow', tmr: 'tomorrow', tomo: 'tomorrow', wk: 'week', wks: 'weeks', yr: 'year', hr: 'hour', hrs: 'hours', mins: 'minutes', min: 'minute', rn: 'right now', nite: 'night',
  bc: 'because', cuz: 'because', cus: 'because', coz: 'because', cause: 'because',
  hows: 'how is', "how's": 'how is', howd: 'how did', "how'd": 'how did', howre: 'how are', whats: 'what is', "what's": 'what is', wats: 'what is', wat: 'what', wut: 'what', whatd: 'what did', "what'd": 'what did', wheres: 'where is', "where's": 'where is', whens: 'when is', "when's": 'when is', whos: 'who is', "who's": 'who is', whys: 'why is',
  thats: 'that is', "that's": 'that is', theres: 'there is', "there's": 'there is', im: 'i am', "i'm": 'i am', ive: 'i have', "i've": 'i have', "i'll": 'i will', "i'd": 'i would', id: 'i would', its: 'it is', "it's": 'it is', itll: 'it will', theyre: 'they are', "they're": 'they are', youre: 'you are', "you're": 'you are', youve: 'you have', "you've": 'you have', youll: 'you will', "you'll": 'you will', "we're": 'we are', "we've": 'we have', weve: 'we have', lets: 'let us', "let's": 'let us',
  dont: 'do not', "don't": 'do not', didnt: 'did not', "didn't": 'did not', doesnt: 'does not', "doesn't": 'does not', cant: 'can not', "can't": 'can not', cannot: 'can not', couldnt: 'could not', "couldn't": 'could not', wouldnt: 'would not', "wouldn't": 'would not', shouldnt: 'should not', "shouldn't": 'should not', wont: 'will not', "won't": 'will not',
  isnt: 'is not', "isn't": 'is not', arent: 'are not', "aren't": 'are not', aint: 'is not', "ain't": 'is not', wasnt: 'was not', "wasn't": 'was not', werent: 'were not', "weren't": 'were not', havent: 'have not', "haven't": 'have not', hasnt: 'has not', "hasn't": 'has not', hadnt: 'had not', "hadn't": 'had not',
  shoulda: 'should have', shouldve: 'should have', "should've": 'should have', woulda: 'would have', wouldve: 'would have', "would've": 'would have', coulda: 'could have', couldve: 'could have', "could've": 'could have',
  gonna: 'going to', gunna: 'going to', finna: 'going to', wanna: 'want to', gotta: 'have to', tryna: 'trying to', lemme: 'let me', gimme: 'give me', dunno: 'do not know', idk: 'i do not know', kinda: 'kind of', sorta: 'sort of',
  pls: 'please', plz: 'please', avg: 'average', avgs: 'average', wr: 'win rate', winrate: 'win rate', 'win%': 'win rate', 'p&l': 'pnl', 'p/l': 'pnl', pl: 'pnl', prob: 'probably', def: 'definitely', tho: 'though', thru: 'through', tn: 'tonight', vs: 'versus', v: 'versus', bw: 'between', btwn: 'between', btw: 'between', smth: 'something', prev: 'previous',
  acct: 'account', accts: 'accounts', acc: 'account', dd: 'drawdown', cons: 'contracts', con: 'contract', ws: 'wins', ls: 'losses', l: 'loss', dub: 'win', dubs: 'wins', tp: 'target', tps: 'targets', sl: 'stop', stoploss: 'stop',
  lookin: 'looking', doin: 'doing', goin: 'going', tradin: 'trading', losin: 'losing', winnin: 'winning', chasin: 'chasing', holdin: 'holding', gettin: 'getting', feelin: 'feeling', nothin: 'nothing', somethin: 'something', anythin: 'anything', missin: 'missing', skippin: 'skipping', freezin: 'freezing', cuttin: 'cutting', takin: 'taking', makin: 'making',
  til: 'until', till: 'until', k: 'ok', kk: 'ok', ty: 'thanks', thx: 'thanks', thnx: 'thanks', '%': 'percent', $: 'money', '@': 'at', '=': 'is', tilt: 'tilted'
})

export const TOGETHER: ReadonlyArray<[RegExp, string]> = [
  [/\bbreak[ -]even(s?)\b/g, 'breakeven$1'],
  [/\bover[ -]?trad(e|es|ed|ing)\b/g, 'overtrad$1'],
  [/\bdraw[ -]down(s?)\b/g, 'drawdown$1'],
  [/\bpay[ -]out(s?)\b/g, 'payout$1'],
  [/\bre[ -]entr(y|ies)\b/g, 'reentr$1'],
  [/\bup (?:until|til|till)\b/g, 'until'],
  [/\b(win|hit) rates?\b/g, '$1 rate'],
  // "The worst day of the week" is a weekday, and names no week. "Net after fees" is net.
  [/\b(days?) (?:of|in) (?:the |a )?week\b/g, 'week$1'],
  [/\b(?:after|net of|minus|less|with|including|counting) (?:the |my |all )*(?:fees|commissions?|costs)\b/g, 'net'],
  [/\b(?:real quick|quick question|quick q)\b|\bquick(?= (?:recap|summary|rundown|review|look|one)\b)|^\s*(?:q\s+)?quick(?=[ ,])/g, ' '],
  [/\bnothing but\b/g, 'only'],
  [/\bthis am\b(?! (?:i|a)\b)/g, 'this morning'],
  [/\baveraging\b/g, 'average'],
  // "Am or pm" is no verb; "the am" is the morning session.
  [/\bam (?:or|vs\.?|versus|and) pm\b/g, 'ny am vs ny pm'],
  [/\bpm (?:or|vs\.?|versus|and) am\b/g, 'ny pm vs ny am'],
  [/\b(?:the|this) (am|pm)(?= (?:go|goes|went|been|was|is|do|did|trades?|longs?|shorts?|session)\b|\s*(?:$|[?.,!]))/g, 'the ny $1'],
  // A greeting before the question.
  [/^\s*(?:good\s+)?(?:morning|afternoon|evening|gm)[,!. ]+(?:q\b[,!. ]*)?(?=(?:how|what|which|where|when|why|did|do|does|am|is|are|was|can|should|show|give|recap|so|ok|can)\b)/g, ''],
  [/\b(\d{1,2}) ?o'? ?clock\b/g, '$1'],
  [/\bam i (?:cooked|toast|cursed|screwed|doomed|trash|ass)(?= (?:after|before|on|in|when|at|with|during)\b)/g, 'am i bad'],
  // "I got stopped on the first one, how am I after that": after a loss.
  [/^\s*(?:(?:so|ok|damn|shit|fuck|man|q)[ ,]+)*(?:i )?(?:just )?(?:got stopped(?: out)?|lost|took (?:a|an|my first) (?:l|loss|loser)|had a (?:loss|loser))\b[^,.?!]*[,.!]+\s*(?=(?:so |and |but )*how\b)(.*?)\b(?:after|from) (?:that|this|there|it|here)\b/g, '$1 after a loss'],
  [/^\s*(?:(?:so|ok|nice|man|q)[ ,]+)*(?:i )?(?:just )?(?:won|hit (?:my )?target|took (?:a|an|my first) (?:w|win|winner)|had a (?:win|winner))\b[^,.?!]*[,.!]+\s*(?=(?:so |and |but )*how\b)(.*?)\b(?:after|from) (?:that|this|there|it|here)\b/g, '$1 after a win'],
  // "Wtf is a breaker", "what the hell happened".
  [/\b(?:what the (?:hell|fuck|heck|f)|wtf|tf)(?= (?:is|are|was|were|did|do|does|happened|am)\b)/g, 'what'],
  [/\bin (?:short|brief|a nutshell|one line)\b(?! (?:term|side))/g, 'summary'],
  [/\b(?:take|took|taken|taking|bring|brought|bringing) home\b/g, 'made'],
  // "Or no", "or what" at the end asks the same thing.
  [/\b(?:yes or no|or (?:no|nah|nope|naw|what))(?=\s*(?:$|[?.,!]))/g, ''],
  [/\bbuyers? or (?:an? )?sellers?\b/g, 'longs or shorts'],
  [/\bsellers? or (?:an? )?buyers?\b/g, 'shorts or longs'],
  // "+300" is up 300; "-200" after a word is down 200.
  [/(^|\s)\+\s?\$?(?=\d)/g, '$1up '],
  [/(?<=[a-z]\s)-\$?(?=\d{2,}\b(?!:))/g, 'down '],
  [/\bfair[ -]value gap/g, 'fair value gap'],
  // "How often am I right": his win rate. Right about the direction is something else.
  [/\bhow often (?:am i|was i|have i been) (?:right|correct)\b(?! (?:on|about) (?:my |the )?(?:direction|bias|read|call))/g, 'what is my win rate'],
  // The open by its New York time is the open, and "right at" it is at it.
  [/\b(?:8:?30|9:?30) open\b/g, 'open'],
  [/\bright (?=(?:at|on|before|around) )/g, ''],
  // One weekday named for all of them: "is friday my worst day", "is monday a good day", "is friday bad for me".
  [/\bis (mon|tues|wednes|thurs|fri)day (?=(?:always |usually |really |still )*(?:my |the |a |one of my )(?:best|worst|good|bad|strongest|weakest|better|weak|strong)\b|(?:always |usually |really |that |so )*(?:good|bad|better|worse) for me\b)/g, 'are $1days '],
  // "Am I any good on friday", "do I lose on a monday or on friday": what he does on them, and no day of this week.
  [/(?<=\b(?:how do i (?:trade|do|perform)|do i (?:do (?:better|worse|well|bad|good)|always|usually|ever|suck|lose|win|make|trade|overtrade)|which is (?:better|worse))\b(?![^|]*\b(?:this|last|next|today|yesterday|tomorrow|did|was|were|coming)\b)[^|]*)\b(mon|tues|wednes|thurs|fri)day\b/g, '$1days'],
  [/\b(?:what is|whats|what's) the (?:story|deal|verdict|word) (?:with|on|about)\b/g, 'how is'],
  // "Do I win bigger on longs", "bigger winners on shorts": the size of a winner, on each side.
  [/\b(?:win|make) bigger\b(?! on)|\bwin bigger(?= on)|\bbigger (?:wins|winners)\b|\b(?:winners|wins)(?: any)? bigger\b/g, 'average winner'],
  [/\blose bigger\b|\bbigger (?:losses|losers)\b|\b(?:losers|losses)(?: any)? bigger\b/g, 'average loser'],
  // "Did I keep to my rules, y or n".
  [/\by(?:es)?(?: or |\/)no?\b/g, ' '],
  // "How's it going", "how we looking": how he is doing.
  [/\b(?:how is|hows|how's|how are|how) (?:it|we|things|everything|trading) (?:going|looking|coming along)\b/g, 'how am i doing'],
  [/\b(?:tell me|give it to me|say it|be) straight(?: with me| up)?\b/g, ' '],
  [/\bfollow(?:ing|ed)? up (?:on )?(?:a|my|the) (loss|loser|win|winner)\b/g, 'do after a $1'],
  [/\btop (?:\d|two|three|four|five) (?=[a-z])/g, 'top '],
  // What he says about a day before he asks: the day stays, unless the question names one of its own.
  [/\b(?:today|yesterday|this (?:week|month|morning)|last (?:week|month)) was (?:such )?(?:(?:an?|absolute|total|real|complete|fucking|really|pretty|kinda|kind of|so|just) )*(?:mess|shit ?show|shit|joke|disaster|rough|brutal|trash|garbage|bad|good|great|nuts|crazy|wild|weird|ugly|tough|hard|slow|fine|ok|okay)\b[ ,.]*(?=(?:(?:so|ok|and|but) )*(?:how|what|whats|which|why|did|show|give|where|hows)\b.*\b(?:today|yesterday|this|last|monday|tuesday|wednesday|thursday|friday)\b)/g, ''],
  [/\b(today|yesterday|this (?:week|month|morning)|last (?:week|month)) was (?:such )?(?:(?:an?|absolute|total|real|complete|fucking|really|pretty|kinda|kind of|so|just) )*(?:mess|shit ?show|shit|joke|disaster|rough|brutal|trash|garbage|bad|good|great|nuts|crazy|wild|weird|ugly|tough|hard|slow|fine|ok|okay)\b[ ,.]*(?=(?:(?:so|ok|and|but) )*(?:how|what|whats|which|why|did|show|give|where|hows)\b)/g, '$1 '],
  // Where he is while he asks: no part of the question.
  [/^\s*(?:(?:so|ok|alright|hey|yo|q)[ ,]+)*(?:before i (?:click|enter|get in|go in|start|trade|take (?:this|it)|press (?:it|buy|sell))|(?:i am|im|i'm) (?:at|on) (?:\d+|one|two|three|four|five) trades?(?: already| today| now| so far)*|(?:it is|its|it's) \d{1,2}(?:[:.]?\d\d)?(?: ?[ap]m)?(?:(?: and)? (?:i am|im|i'm) (?:already )?(?:up|down|green|red)(?: \$?\d+)?)?|(?:i am|im|i'm) (?:back|here|up early|awake|home)(?: now)?|(?:the |my )?(?:file|files|trades|csv)d?(?: is| are)? (?:in|up|uploaded|loaded|imported)(?: now)?)[ ,.]+(?=(?:(?:so|ok|and|but) )*(?:how|what|whats|which|why|did|do|does|show|give|where|hows|am|is|are|should|can)\b)/g, '']
]

/** They change nothing wherever they stand. Never one that narrows a question, turns it round or places it. */
/** He says hello, and asks nothing: "hey q", "good morning". "In the morning" and "mornings" are an hour of his day. */
export const GREETING = /^\s*(?:(?:hey+|hi+|hiya|hello+|yo+|sup|gm|wass?up|what(?:'|’)?s up|good (?:morning|afternoon|evening))(?:[\s,.!]+(?:there|man|bro|dude|q|again|buddy|my (?:man|guy)))*[\s,.!?]*)+$/i
export const SMALL = words(`
  a an the my mine our i me myself we us you your yourself q hey hi hello please and or so well ok okay hmm um uh uhh lol lmao bro bruh brah man dude dawg fam homie buddy yeah yea yep yes nah nope yo
  is are was were am be been being do does did done doing have has had having can could would will might may to of for in on at with by from as if that this these those it itself they them their there here he she than then
  when where who which what how why whether about around into onto out up down off over between through per
  just only really even actually like kind sort honestly literally basically exactly still already yet ever usually generally normally probably definitely maybe also too though now right pretty quite super very much many
  tell show give get let see look looking find pull check list know think want wants need needs trying try mean say please
  one ones thing things stuff same guys any some every each both either whole entire total overall all back
  go goes going went gone come comes came coming put puts got gets getting took take takes taken taking trade trades traded trading trader enter entered entering entries entry fill fills filled place placed position positions scalp scalps scalping
  actually obviously apparently currently damn shit fuck fucking fuckin hell ass god wtf crap smh honest because since until
  anything something anyway somehow somewhere always again please far together combined sup wassup general generally use using used shows showing
`)

/** What a question about his trades may say of them, whatever it asks: each is in every answer, or names what is there anyway. */
export const OF_TRADES = words(`
  win wins won winning winner winners loss losses lost lose loses losing loser losers red green breakeven breakevens flat result results outcome outcomes
  pnl profit profits profitable profitability money dollars bucks cash net made make makes making earn earned earning damage gain gains gained
  record records stat stats statistics number numbers figure figures perform performs performed performance track history journal log logged
  good bad great decent solid terrible trash garbage awful suck sucks sucked better worse work works working worked hit hits hitting paid pay pays paying treating
  setup setups day days week weeks month months year years time times market markets often rate percent percentage count amount
  catch caught catching capture captured grab grabbed bank banked banking
  tag tags tagged marked today so far
`)

/** Beside those: the words each want is about. A content word outside them is one the answer would pass over. */
export const OF: Readonly<Record<string, ReadonlySet<string>>> = {
  record: words('should enough hows been cost costs costing fee fees commission commissions gross worth edge successful success trust reliable odds chance chances sum add adds adding hurt hurting hurts help helps helping bother consistent luck lucky happen happens happened'),
  best: words('note noted rank ranked ranking three five emotion emotions feeling feelings feel state best top strongest favorite highest most weekday weekdays session sessions side instrument hour hours model models edge part money mood moods mindset'),
  worst: words('note noted drop avoid cut ditch skip screw mess fuck should emotion emotions feeling feelings feel state worst weakest lowest least most sucks suck dumbest hurts hurting killing kills weekday weekdays session sessions side instrument hour hours model models cost costs costing bleeding stop leaving then mistake mistakes mood moods mindset not'),
  compare: words('side sides more less most hour hours beat beats beating strongest weakest side beside versus compared compare comparison difference different more less than best worst rest other others who better worse improve improving improved improvement progress progressing usually usual normal normally typical typically regular average most matter matters help helps hurt hurts change changes any anything first minus effect affect affects impact'),
  biggest: words('biggest largest highest lowest smallest tiniest stung stings hurting costing best worst setup model wrong single most max maximum ever longest streak streaks row consecutive straight drawdown top fattest juiciest weekday weekdays hurt hurts cost costs killed'),
  average: words('look looks like get getting put average typical typically expectancy factor risk reward multiple multiples r rr usual compared winner loser averaging expected value size big bigger smaller larger versus compared than minutes hours normal look looks like feels'),
  count: words('more less fewer than side sides most ever used use using seen times mistake mistakes total even'),
  hold: words('enough run running let longest shortest hold average typical usual usually quick quickly fast soon winners losers long hold holding held holds stay staying stayed longer shorter average time duration sit sitting early quick quickly fast cut cutting versus compared minutes hours minute hour than'),
  size: words('size sizes sized sizing big contracts contract micros micro minis mini lots lot normal normally usual usually typical average cars bigger smaller more most max biggest ever use used using'),
  giveback: words('keep keeps always give gave giving given back high peak top point most round trip tripped roundtrip finish finished end ended leave left table high highest before peaked'),
  memory: words('remember remembered remembering memory memories saved save keep kept know learned told'),
  recap: words('open file files uploaded loaded imported talk walk run through end ended finish turn account accounts calendar recap recaps summary summarize sum rundown breakdown review overview happen happened happens wrong close wrap highlights play played hold held long price stopped stop target size contracts'),
  passes: words('main common runner runners mostly longest money dollars cash eye eyes open far gone went move moved side sides hour hours weekday weekdays session sessions usual mostly skip skipped skips skipping pass passed passes passing miss missed misses missing let sat sit scared afraid fear fearful hesitate hesitated hesitates hesitating hesitation freeze freezes freezing froze frozen chicken chickened chickening pussy pussied bitch bitched cost costs costing wouldve reasons reason points left leave table without ran run did didnt not no should always lot moved move feel feels more most less turned stayed stay nervous doubt doubted trust doubting hit called call probably turn ended would winners outcome reached go point talk talked myself psyched backed back end trust keep keeps kept best biggest farthest furthest cleanest nicest happen happened happens leaving gone being having never ever'),
  habits: words('overtrade overtraded overtrading overtrades more lot lots always often keep keeps max limit problem habit habits disciplined discipline force forcing forced most than matter matters affect affects help helps hurt hurts issue bad'),
  why: words('keep keeps always wrong fix fixing improve hold holding biggest problem problems issue issues leak leaks common pattern patterns weakness weaknesses weak strength strengths focus change differently mistake mistakes most happen happens main number real spot spots cost costs costing hurt hurts hurting killing me stop getting should learned learn know remember same share'),
  good: words('else actually going really right well strength strengths something anything tell'),
  me: words('know learned learn about me remember pattern patterns habit habits tendency tendencies stand stands stood out see trading journal history'),
  rules: words('time stopped inside within outside against many much cost lose losing risk late hour hours finish quit done ticked tick dumb stupid smart far close daily rule rules follow followed following stick stuck sticking plan break broke broken breaking kept keep disciplined discipline cutoff cut max limit limits allowed left more most should shouldnt not dumb alone leave remind remember remembers told judge wise stop start called call right wrong bad good know today supposed meant allowed past'),
  quote: words('keep keeps keeping kept repeat repeating first ever write wrote written writing says said note notes noted mention mentioned mentions told telling thinking thought thoughts head mind mindset word words idea ideas plan planned plans planning game bias learn learned learnt lesson lessons figure figured remind reminder read lines line promise promised promises seeing view take outlook watching watch expecting expect hoping noticed notice noticing eyeing happen happened feel felt feeling feelings mood during called call seen saw last remember where'),
  seen: words('seen saw before familiar looks looked similar last happen happened next remind reminds had again came notes note read reads time times'),
  level: words('level levels price number numbers mark marked marks wrote written notes note draw drew drawn watch watching watched eyeing looking target'),
  whatIf: words('longer move moved moving trail trailed trailing tightened widened stayed kept keep stuck original initial fixed set drawdown wait waited pause paused break cool cooled each every minutes minute hour hours took a stop stopped stopping quit quitting after cut cutting cap capped max never always skipped skip everything happen happens happened without instead limit once held hold holding let run ran runs target rest first second straight row counted leave left would'),
  should: words('buy sell enter cpi ppi nfp fomc news form formed forming printed printing just dumb stupid smart ok fine should bad valid clean nice spot idea worth ready size sizing hold holding close closing add trim watch focus expect plan game play short long stop trust wait waiting bother keep'),
  account: words('pass passed passing eval evals evaluation funded account accounts target drawdown balance payout payouts left room buffer close away more until days consistency limit max blow blown blew reset status standing stand firm size combine challenge phase still away trailing soon when yet need needed remaining'),
  define: words('gap gaps range ranges move leg swing chart block blocks candle candles price session difference different between worth value much tick ticks point points handle handles explain meaning means difference define definition teach lesson called again r expectancy factor remind work works spot draw use mark identify read versus stand stands example quiz test talk walk run through'),
  chat: words('talk through walk think thinking approach handle deal week ahead made built real robot bot human awake alive working sure best goat awesome funny smart useless dumb stupid trash annoying wrong right amazing welcome love thanks thank nice cool sweet help hello sup good morning night evening whats up who are you can bye later love great job ok awesome perfect lit fire bet word gm gn')
}
/** Every word on a list here: one that is on none of them means nothing to Q, whatever he asks. */
const KNOWN: ReadonlySet<string> = new Set([...SMALL, ...OF_TRADES, ...Object.values(OF).flatMap((list) => [...list])])
export const unknown = (raw: string): boolean => {
  const word = raw.toLowerCase()
  return !/\d/.test(word) && !(SHORT[word] ?? word).split(' ').every((one) => KNOWN.has(one))
}

/** What a pattern of words stands for, beside the names in his lists. Read before them; the longer first. */
export const MORE_NAMES: ReadonlyArray<[kind: 'tag' | 'state' | 'mistake', id: string, name: string, words: string]> = [
  ['mistake', 'cut-early', 'cut early', String.raw`(?:cut(?:ting)?|clos(?:e|ed|ing)|sell(?:ing)?|sold|exit(?:ed|ing)?|get(?:ting)? out of|got out of|bail(?:ed|ing)? on) (?:my |the |all my )?(?:winners?|winning trades?)(?: (?:too )?(?:early|soon|short|quick))?|(?:tak(?:e|ing)|took) profits? (?:too )?(?:early|soon|quick)|(?:cut|cutting|closed?|closing|exit(?:ed|ing)?|got out|get out|getting out) (?:it |them |trades |anything |any |one |some |things |that |this |my trades? |a trade )*(?:too )?(?:early|soon)|paper ?hand(?:s|ed|ing)?`],
  ['mistake', 'early-entry', 'entered early', String.raw`(?:get|getting|got|jump|jumping|jumped|enter|entering|entered|going|went|go|being|was|be|am|came|come) (?:in |into (?:it|trades|them) )?(?:too )?early(?: on| in)?|early entr(?:y|ies)|too early|jump(?:ed|ing)? the gun|jump(?:ed|ing)? in(?: too)?(?: early)?|front ?r(?:an|un|unning)`],
  ['mistake', 'late-entry', 'entered late', String.raw`(?:get|getting|got|enter|entering|entered|going|went|being|was) (?:in )?(?:too )?late|late entr(?:y|ies)|too late`],
  ['mistake', 'chased', 'chased', String.raw`chas(?:e|es|ed|ing)(?: (?:it|price|trades|entries))?`],
  ['mistake', 'revenge', 'revenge', String.raw`reveng(?:e|ed|ing)(?: trad(?:e|es|ed|ing)| entr(?:y|ies))?`],
  ['mistake', 'moved-stop', 'moved stop', String.raw`(?:mov(?:e|ed|es|ing)|widen(?:ed|s|ing)?|pull(?:ed|ing)?) (?:my |the )?stops?`],
  ['mistake', 'no-stop', 'no stop', String.raw`(?:no|without an?|without|with no|did not (?:have|use) an?) stops?(?: loss)?`],
  ['mistake', 'oversized', 'oversized', String.raw`over ?siz(?:e|ed|es|ing)|too big|too much size|too many contracts`],
  ['mistake', 'held-loser', 'held a loser', String.raw`(?:held|let) (?:a |my |the )?(?:losers?|losses)(?: (?:too long|run))?`],
  ['mistake', 'no-plan', 'no plan', String.raw`(?:with )?no plan|random (?:trades?|entries)|forc(?:e|ed|ing)(?: (?:it|a trade|trades|entries))?|gambl(?:e|ed|ing)`],
  ['mistake', 'traded-news', 'traded news', String.raw`trad(?:e|ed|ing) (?:the |into |through )?news`],
  ['state', 'fomo', 'FOMO', String.raw`fomo(?:ed|ing|s|'d)?`],
  ['state', 'angry', 'tilted', String.raw`tilt(?:ed|ing)|pissed(?: off)?|mad|angry|rag(?:e|ing)`],
  ['state', 'patient', 'patient', String.raw`(?:being |more )?patien(?:t|ce)`],
  ['tag', 'mss', 'MSS', String.raw`(?:market )?(?:structure )?shifts?(?: in (?:market )?structure)?`],
  ['tag', 'ifvg', 'IFVG', String.raw`invers(?:e|es|ed|ion|ions)(?: (?:fvgs?|gaps?|fair value gaps?))?|inverted (?:fvgs?|gaps?)|i-fvgs?`],
  ['tag', 'fvg', 'FVG', String.raw`fair value(?: gaps?)?`],
  ['tag', 'ote', 'OTE', String.raw`fibs?|fib levels?|fibonacci|retracements?`],
  ['tag', 'sweep', 'a sweep', String.raw`liq(?:uidity)? (?:sweeps?|grabs?|raids?)|stop (?:hunts?|runs?)|sweeps?|swept|raids?|raided`]
]

/** One session's high or low: the tag in his lists holds all of them, so the words say which. */
export const SESSION_LEVEL = String.raw`(asia|asian|london|ny|new york)(?:'?s)? (?:session )?(highs?|lows?)`

/** Spellings from his lists that a question uses for something else: how he slept, his news days, an account, a try that never filled. */
export const NOT_IN_LISTS = words('no~sleep did~not~sleep barely~slept into~news during~news during~cpi during~fomc during~nfp traded~cpi traded~fomc traded~nfp hit~my~daily~loss hit~daily~loss hit~max~loss blew~the~account blew~my~account blew~an~account blown~account blew~up blown~up blew~it~up overtraded overtrading overtrade too~many~trades kept~trading could~not~stop~trading missed~my~entry missed~the~entry missed~entry did~not~pull~the~trigger could~not~pull~the~trigger win~it~back make~it~back get~it~back make~it~all~back get~it~all~back making~it~back getting~it~back get~my~money~back long short left~money~on~the~table held~too~long held~on~too~long did~not~cut did~not~cut~it no~plan')

/** Levels: after one of them "ran", "taken" or "got hit" is a sweep of it, and "where was" asks for its price. */
export const LEVELS = words('pdh pdl pwh pwl onh onl hod lod eqh eql ssl bsl nwog ndog')

/** He asks for a rule by what it is about. */
export const A_RULE = /\brule (?:on|about|for|when|if|around|regarding)\b|\brules (?:on|about|around|regarding)\b|\b(?:have|got|there|is|are) (?:a|any|some) rules?\b/
