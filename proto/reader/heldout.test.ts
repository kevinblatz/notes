import { appendFileSync, writeFileSync } from 'node:fs'
import { it } from 'vitest'
import { readEntry } from './tradeReader'
import { ACCOUNTS, GROUPS } from './corpus'
import { context, line } from './harness'

/**
 * Twelve paragraphs written before looking at any output and never used to change the reader: an
 * honest sample of unseen text. Read by hand on 2026-11-28 (output in heldout.out.txt):
 *   filled (high): 75 values, 72 right, 2 debatable ("which is a win", "thought we go up to pdh"),
 *                  1 wrong ("stop at be" on an open trade read as a breakeven result);
 *   offered (medium): 18, 17 right, 1 wrong ("down 3r and 750 bucks": the 750 offered as a gain);
 *   left silent though a person would have filled it: about 11 ("2 longs both stopped" as two
 *                  losers, "long from 21340 to 21388" as the exit, "broke my rule about waiting
 *                  for the killzone", "on the PA only bc evals are on cooldown", "down 3r" in a run,
 *                  "15 handles in 4 minutes", "slept 4 hours", "forced 3 trades").
 * These are the first cases to add to corpus.ts, with the right reading, when the reader is built.
 */
const OUT = new URL('./heldout.out.txt', import.meta.url).pathname
export const HELD_OUT: string[] = [
  'alright solid morning. nq short off the london high sweep at 950, 1m ifvg entry 21612, stop 21630, came down to 21570 where i took most off. 2 minis on the PA only bc evals are on cooldown. +2.3r, like 1900 bucks',
  'ugh. longed es 3 times into the same fvg and it kept failing, -1r -1r then the 3rd one finally went +2r so basically flat. shouldve stopped after 2 like my rule says. frustrated but glad i didnt size up',
  'missed the whole move bc i was on the phone with my mom lol. came back and nq was already 100 pts lower. no trades. kinda annoyed but not chasing',
  'copy traded 6 accounts today, 4 apex evals and 2 PAs, 3 mnq each. one clean long from 21340 to 21388 after the 930 sweep of pdl. up 288 per account so like 1700 total. felt in the zone',
  'tuesday was ass. got chopped in the lunch range, 4 trades 1 winner 3 losers, all mes. -450 on the day. revenge traded the last 2 for sure. i gotta stop trading lunch',
  'took the nwog long at open, 6078 entry stop below the low at 6071, target the ndog at 6095. hit tp in like 6 minutes lol. 5 mes x 3 accounts. easiest 2.4r of my life',
  'not much today. one scalp on mnq for +4 points, 10 contracts, so +80. meh. was tired and unfocused so i shut it down early which is a win',
  'mss on the 5 then retrace to the ob, short 21455, got stopped at 21470 for -1r, re entered at 21462 same idea and it ran to 21400. second one +4r so net +3r. both PAs 2 minis',
  'bias was wrong today. thought we go up to pdh, instead we dumped thru the asia low and never looked back. took 2 longs both stopped. -600 across my 3 evals. need to respect the daily',
  'held my runner overnight on the personal account, es long from 6055 now at 6092, stop at be. feels good to finally let one run',
  'got the silver bullet at 1015, 15 handles in 4 minutes on 4 mnq. exited at 21390 when it tapped the 1h fvg. closed green on all 5 accounts +120 each',
  'trash day. slept 4 hours, forced 3 trades before 945, all stopped. -1r each. down 3r and 750 bucks. broke my rule about waiting for the killzone. done for the week'
]

it('held-out sample', () => {
  writeFileSync(OUT, '')
  for (const text of HELD_OUT) {
    const ctx = context({ accounts: ACCOUNTS, groups: GROUPS, lastInstrument: 'MES' })
    const result = readEntry(text, ctx)
    appendFileSync(OUT, `\n> ${text}\n`)
    for (const suggestion of result.suggestions) appendFileSync(OUT, `    ${line(text, suggestion)}\n`)
    const unplaced = result.unplaced.map((span) => text.slice(span.from, span.to))
    if (unplaced.length > 0) appendFileSync(OUT, `    // unplaced: ${unplaced.join(', ')}\n`)
  }
})
