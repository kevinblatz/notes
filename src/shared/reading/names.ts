/**
 * A friend by his first name: "jake took the long at 9:40" is no trade of his, as "my buddy took it" is none. One list for all who read
 * his notes. pass.ts makes such a name the "he" that the readers of a day know already (reading/account.ts, reading/story.ts), and
 * whose.ts asks here for the boxes.
 *
 * A name counts only where it stands as who does it: at the head of what is told, right before a verb. Left out are the names that are
 * words of a trader's note in that place (the months, "chase", "hope", "grace", "drew", "grant", "rich", "bill", "ray", "miles", "dom",
 * "sydney"), and "mark", "will" and a few more are names only before something done.
 */
const set = (words: string): ReadonlySet<string> => new Set(words.split(' '))
export const NAMES = set(
  'aaron abby abdul abigail abraham adam adrian adriana agnes ahmed aidan aiden aisha alan alana albert alberto alec alejandra alejandro alex alexa ' +
  'alexander alexandra alexis alfredo ali alice alicia alina alisha alison allan allen allison alvin alyssa amanda amelia amir amit amy ana andre andrea ' +
  'andres andrew andy angela angelica angelina angelo anita ann anna anne annette annie anthony antoine antonia antonio ariana ariel arjun armando arnold ' +
  'arthur asher ashley ashton aubrey audrey austin ava barbara barry bart beatrice becca becky belinda bella ben benjamin benji benny bernard bernie beth ' +
  'bethany betty beverly bianca blake bob bobby bonnie brad braden bradley brady brandon brayden brenda brendan brendon brennan brent brett brian briana ' +
  'brianna bridget britney brittany brody brooke bruce bruno bryan bryce bryson byron caitlin caleb calvin cameron camila camille candace cara carl carla ' +
  'carlos carly carmen carol carolina caroline carolyn carrie carson carter casey cassandra cassidy cassie catherine cathy cecilia cedric celeste cesar ' +
  'chad charles charlie charlotte chelsea chen cheryl chloe chris christian christina christine christopher christy chuck ciara cindy claire clara ' +
  'clarence clark claudia clay clayton clint clinton clyde cody colby cole colin colleen collin colton conner connie connor conor cooper corey cory ' +
  'courtney craig crystal curt curtis cynthia daisy dale dallas dalton damian damien damon dan dana daniel daniela danielle danny dante darius darrell ' +
  'darren darryl dave davey david davis dean debbie deborah debra declan deena denise dennis denny derek derrick deshawn desiree desmond devin devon ' +
  'diana diane diego dillon dmitri dominic dominik donald donna donnie donovan doris dorothy doug douglas duane duncan dustin dwayne dwight dylan earl ed ' +
  'eddie edith eduardo edward edwin eileen elaine eleanor elena eli elias elijah eliza elizabeth ella ellen ellie elliot elliott elsa emanuel emilio ' +
  'emily emma emmanuel enrique eric erica erik erika erin ernesto ernie esther ethan eugene eva evan evelyn everett ezra fabian fatima felicia felipe ' +
  'felix fernando finn fiona florence frances francesca francisco franco frankie fred freddie freddy gabby gabe gabriel gabriela gabrielle gail garrett ' +
  'gary gavin geoff george gerald gerard gianna gilbert gina gino giovanni gladys glen glenn gloria gordon graham greg gregory griffin guillermo gus gwen ' +
  'hailey hakeem haley hannah hans harold harper harrison harry harvey hassan hayden hazel heather hector heidi helen helena henry herman holly howard ' +
  'hugh hugo ian ibrahim igor imran ines ingrid irene isaac isabel isabella isaiah ismael ivan jace jackie jacob jacqueline jada jade jaden jaime jake ' +
  'jakob jamal james jamie jamila jane janet janice jared jasmine jason jasper javier jay jayden jean jeanette jeff jeffrey jen jenna jennifer jenny ' +
  'jeremiah jeremy jermaine jerry jess jesse jessica jessie jill jillian jim jimmy joan joann joanna joanne jocelyn jodi jodie joe joel joey johan john ' +
  'johnny jon jonah jonathan jonny jordan jordyn jorge jose joseph josephine josh joshua josiah josie joyce juan juanita judah jude judith judy julia ' +
  'julian juliana julie juliet julio justin kaitlyn kara kareem karen kari karina karl kate katelyn katherine kathleen kathryn kathy katie katrina katy ' +
  'kayla kaylee keisha keith kelly kelsey kelvin ken kendra kendrick kenneth kenny kent kerry khalid kim kimberly kimmy kirk kris krista kristen kristin ' +
  'kristina kristy krystal kurt kyle kyler kylie lamar lana lance lara larry lars latoya laura lauren laurie lawrence leah lee leila lena leo leon ' +
  'leonard leroy leslie leticia levi lewis lexi liam lillian lily linda lindsay lindsey lionel lisa liz liza lizzie lloyd logan lola lorenzo loretta lori ' +
  'lorraine lou louie louis louise luca lucas lucia lucy luis luke luna lydia lynn mackenzie maddie madeline madison maggie malcolm malik mandy manny ' +
  'manuel marc marcel marcia marco marcos marcus margaret maria mariah marie marilyn marina mario marisa marissa marjorie marlene marshall martha martin ' +
  'marty marvin mary maryam mason mateo matt matteo matthew matty maureen maurice maxwell maya mckenna meg megan meghan melanie melinda melissa melvin ' +
  'mercedes meredith micah michael michelle miguel mike mikey milo mindy miranda mitch mitchell mohamed mohammed molly monica monique morgan moses ' +
  'muhammad murray nadia nancy naomi natalia natalie natasha nate nathan nathaniel neil nelson nicholas nick nicky nico nicolas nicole nikhil nikki nina ' +
  'noah noel noelle nolan nora norma norman oliver olivia omar orlando oscar otis owen pablo paige pam pamela parker patricia patty paul paula paulie ' +
  'pauline pedro peggy pete peter phil philip phillip phoebe phyllis preston priscilla priya quentin quincy quinn rachel rafael raj rajesh ralph ramon ' +
  'ramona randall randy raul ravi raymond rebecca reggie regina reginald renee rhonda ricardo richard richie rick ricky riley rita robbie robert roberta ' +
  'roberto robin robyn roderick rodney rodrigo roger rohan roland roman ron ronald ronnie rory rosa rosemary rosie ross roxanne roy ruben rudy russ ' +
  'russell ruth ryan sabrina sadie sally salvador sam samantha sammy samuel sandra sandy santiago sara sarah sasha saul savannah scott scottie scotty ' +
  'sean sebastian selena serena sergio seth shane shannon sharon shaun shauna shawn sheila shelby sheldon shelly sherry shirley sid sierra simon simone ' +
  'sofia solomon sonia sophia sophie spencer stacey stacy stan stanley stella steph stephanie stephen steve steven stevie stewart stuart sunil susan ' +
  'susie suzanne sylvia tabitha tamara tammy tanner tanya tara tasha taylor ted teddy teresa terrance terrence terry tessa theo theodore theresa thomas ' +
  'tiffany tim timmy timothy tina toby todd tom tomas tommy toni tony tonya tracey tracy travis trent trenton trevor tricia trisha tristan troy tucker ' +
  'tyler tyrone tyson valentina valerie vanessa vera vernon veronica vicky victor victoria vijay vince vincent vinny vivian vlad wade walt walter warren ' +
  'wayne wei wendy wes wesley whitney wyatt xavier yasmin yolanda yusuf yvette yvonne zach zachary zack zane zoe zoey'
)
/** "Mark took the long". Not "mark at 7304", "will take it", "max loss". */
const SOMETIMES = set('frank jack mark max pat rob will')
const DONE = set('took shorted longed bought sold caught missed skipped entered said called got made')

/** What tells a trade by itself, and what does so only beside words of one: "jake called" is a phone, "jake called the long" is not. */
const TRADES = set('shorted shorts longed longs bought buys sold sells entered scalped faded chased lost won caught missed misses skipped banked nailed froze hesitated grabbed flipped')
const DOES = set('took takes got gets made makes is was were are has had hes went goes said says told tells thinks thought swears called calls texted posted sent wanted wants didnt doesnt never wasnt isnt couldnt passed held holds rode hit closed covered exited traded trades watched jumped hopped let sat stayed tried killed crushed ate booked ran did does came put pulled pressed clicked stopped saw should would could might will shouldve wouldve couldve')
const OF_A_TRADE = /^(?:longs?|shorts?|longed|shorted|bought|sold|trades?|setups?|entry|call|in|it|that|one|out|flat|up|down|green|red|paid|stopped|smoked|cooked|filled|missed|took|#.*)$/

const HIMSELF = set('i im ive me myself us we')
const BEFORE = set('and but so then because bc cuz cause while when after before since if that where whereas though heard saw see hear guess think figured lol lmao lmfao haha ngl today yesterday morning afternoon now also meanwhile apparently plus once till til until')
const ADVERBS = set('just also still again already always finally then later both actually really literally apparently prob probably only even def definitely somehow totally once now kinda obviously')
const WHERE = set('in from on at')
const isWord = (word: string | undefined): word is string => word !== undefined && /^[a-z#]/.test(word)

/** Worth a look at all: most words are not. */
export const mayBeNamed = (word: string): boolean => NAMES.has(word) || SOMETIMES.has(word) || (word.endsWith('s') && NAMES.has(word.slice(0, -1)))

/** The first name at `k` as who does it, in the sentence [from, to) of plain words ("#t", "#p" and "#n" for numbers): what else he would be called there. */
export function personAt(words: readonly string[], k: number, from: number, to: number): 'he' | 'his' | 'hes' | null {
  const word = words[k]!
  const sometimes = SOMETIMES.has(word)
  const named = sometimes || NAMES.has(word)
  // "Jakes long at 9:40 got paid", "jakes in a long".
  const owns = !named && word.endsWith('s') && NAMES.has(word.slice(0, -1))
  if (!named && !owns) return null
  const at = (n: number): string => (n >= from && n < to ? words[n]! : '')
  const before = at(k - 1)
  // "Me and jake took it" is his too.
  if (/^(?:and|&|\/)$/.test(before) ? HIMSELF.has(at(k - 2)) : isWord(before) && !BEFORE.has(before) && !(before === '#t' && k - 1 === from)) return null
  if (owns) return /^(?:longs?|shorts?|trade|setup|entry)$/.test(at(k + 1)) ? 'his' : /^(?:in|long|short|up|down|out)$/.test(at(k + 1)) ? 'hes' : null
  let j = k + 1
  if (/^(?:and|&|\/)$/.test(at(j))) return HIMSELF.has(at(j + 1)) || at(j + 1) === 'my' && !/^(?:buddy|friend|bro|brother|cousin|roommate|boy)$/.test(at(j + 2)) ? null : NAMES.has(at(j + 1)) && personAt(words, j + 1, j + 1, to) !== null ? 'he' : null
  // "Jake: took the long at 9:40", "jake: long at 9:40".
  if (at(j) === ':' && k === from) {
    if (/^(?:long|short|#t)$/.test(at(j + 1)) && !sometimes) return 'he'
    j++
  }
  while (ADVERBS.has(at(j))) j++
  // "Jake in the discord took it".
  if (WHERE.has(at(j))) for (let n = j + 1; n <= j + 4 && isWord(at(n)) && !HIMSELF.has(at(n)) && !at(n).startsWith('#'); n++) if (TRADES.has(at(n)) || DOES.has(at(n))) {
    j = n
    break
  }
  const verb = at(j)
  if (sometimes) return DONE.has(verb) ? 'he' : null
  if (TRADES.has(verb)) return 'he'
  if (!DOES.has(verb)) return null
  for (let n = j + 1; n < to && isWord(at(n)); n++) {
    if (HIMSELF.has(at(n))) break
    if (OF_A_TRADE.test(at(n))) return 'he'
  }
  return null
}
