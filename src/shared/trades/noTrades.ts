/**
 * "No trades today": whether he says in these words that he took none that day. The Calendar asks
 * it of a day that holds no trade at all, to tell a day he sat out from a day he was not there.
 * Nothing is made or counted from it.
 *
 * It has to be said of the day as a whole and stand by itself: "no trades", "didn't trade today",
 * "took nothing", "sat out". A rule or a part of the day is not that: "no trades before 8:30",
 * "no trades on FOMC days", "no trades yet", "didn't trade well", "sat out the first hour".
 */
const OPENS = String.raw`(?:^|[\n.,;:!?()–—-])[ \t]*(?:(?:so|and|but|i|today|ok|okay|well|just)[ \t]+){0,3}`
const NOT_ONE = String.raw`(?:took[ \t]+)?(?:no|zero|0)[ \t]+(?:trades?|trading)(?:[ \t]+(?:taken|day|for me))?`
const DID_NOT = String.raw`(?:(?:did[ \t]?n['’]?t|did not)[ \t]+(?:trade|take[ \t]+(?:a|any|one|a single)(?:[ \t]+(?:trades?|setups?))?)|(?:not|wasn['’]?t)[ \t]+trading)`
const NOTHING = String.raw`took[ \t]+(?:nothing|none)|(?:sat|stayed|sitting|staying)[ \t]+(?:this one[ \t]+|today[ \t]+)?out|(?:sat|stayed)[ \t]+on my hands`
const WHOLE_DAY = String.raw`(?:[ \t]+(?:at all|today|tonight|all day|(?:the|this)[ \t]+(?:whole[ \t]+|entire[ \t]+)?(?:day|session)))?`
const CLOSES = String.raw`[ \t]*(?=$|[\n.,;:!?()–—]|-[ \t]|[ \t](?:lol|tho|though|again|bc|because|cuz|since|and|but|(?:so|just)(?![ \t]+(?:far|yet)))\b)`

const NO_TRADES = new RegExp(`${OPENS}(?:${NOT_ONE}|${DID_NOT}|${NOTHING})${WHOLE_DAY}${CLOSES}`, 'i')

export const saysNoTrades = (text: string): boolean => NO_TRADES.test(text)
