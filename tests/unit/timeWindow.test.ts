/**
 * "What happened between X and Y" (shared/timeWindow.ts): each phrasing with the window it reads,
 * on Chicago time unless New York time is asked, the label that names its clock, and the ones it
 * refuses with a plain reason. "Now" is Thursday 17 December 2026, 2:48 PM in Chicago.
 */
import { describe, expect, it } from 'vitest'
import { parseTimeWindow, sessionsOf, type TimeWindow } from '@shared/timeWindow'

const NOW = Date.parse('2026-12-17T20:48:00Z')
/** A Chicago wall-clock time in December (CST, UTC-6), as ms. */
const ct = (day: string, clock: string): number => Date.parse(`${day}T${clock}:00-06:00`)

type Want = [from: number, to: number, label: string]
const TABLE: Array<[string, Want]> = [
  // His own words.
  ['give me what happened between the time of 9:30 and 10:15', [ct('2026-12-17', '09:30'), ct('2026-12-17', '10:15'), 'Thu Dec 17 · 9:30–10:15 AM CT']],
  ['Hey Q, give me everything that happened between the time of 9:30 and 10:15', [ct('2026-12-17', '09:30'), ct('2026-12-17', '10:15'), 'Thu Dec 17 · 9:30–10:15 AM CT']],
  ['what happened between 9:30 and 10:15 today', [ct('2026-12-17', '09:30'), ct('2026-12-17', '10:15'), 'Thu Dec 17 · 9:30–10:15 AM CT']],
  ['what did I write from 9:30 to 10:15', [ct('2026-12-17', '09:30'), ct('2026-12-17', '10:15'), 'Thu Dec 17 · 9:30–10:15 AM CT']],
  ['show me 9:30-10:15', [ct('2026-12-17', '09:30'), ct('2026-12-17', '10:15'), 'Thu Dec 17 · 9:30–10:15 AM CT']],
  ['my notes 9:30 until 10:15', [ct('2026-12-17', '09:30'), ct('2026-12-17', '10:15'), 'Thu Dec 17 · 9:30–10:15 AM CT']],
  ['what happened between 930 and 1015', [ct('2026-12-17', '09:30'), ct('2026-12-17', '10:15'), 'Thu Dec 17 · 9:30–10:15 AM CT']],
  ['what happened between 9.30 and 10.15', [ct('2026-12-17', '09:30'), ct('2026-12-17', '10:15'), 'Thu Dec 17 · 9:30–10:15 AM CT']],
  ['what happened between nine thirty and ten fifteen', [ct('2026-12-17', '09:30'), ct('2026-12-17', '10:15'), 'Thu Dec 17 · 9:30–10:15 AM CT']],
  ['what happened between 9 and 10', [ct('2026-12-17', '09:00'), ct('2026-12-17', '10:00'), 'Thu Dec 17 · 9:00–10:00 AM CT']],
  ['between 9:30 a.m. and 10:15 a.m. central', [ct('2026-12-17', '09:30'), ct('2026-12-17', '10:15'), 'Thu Dec 17 · 9:30–10:15 AM CT']],
  ['between 8:30 and 9 am Chicago time', [ct('2026-12-17', '08:30'), ct('2026-12-17', '09:00'), 'Thu Dec 17 · 8:30–9:00 AM CT']],
  // One "am" or "pm" for both ends, and a 24-hour clock.
  ['what happened from 1 to 2:30 pm', [ct('2026-12-17', '13:00'), ct('2026-12-17', '14:30'), 'Thu Dec 17 · 1:00–2:30 PM CT']],
  ['what happened from 11 to 1 pm', [ct('2026-12-17', '11:00'), ct('2026-12-17', '13:00'), 'Thu Dec 17 · 11:00 AM–1:00 PM CT']],
  ['what happened between 2:30p and 3p', [ct('2026-12-17', '14:30'), ct('2026-12-17', '15:00'), 'Thu Dec 17 · 2:30–3:00 PM CT']],
  ['what did I write from 12:05 to 13:40', [ct('2026-12-17', '12:05'), ct('2026-12-17', '13:40'), 'Thu Dec 17 · 12:05–1:40 PM CT']],
  // One minute, five minutes either side.
  ['what did I write at 9:42', [ct('2026-12-17', '09:37'), ct('2026-12-17', '09:48'), 'Thu Dec 17 · 9:37–9:48 AM CT']],
  ['what happened around 942', [ct('2026-12-17', '09:37'), ct('2026-12-17', '09:48'), 'Thu Dec 17 · 9:37–9:48 AM CT']],
  ['what happened around 2:30pm', [ct('2026-12-17', '14:25'), ct('2026-12-17', '14:36'), 'Thu Dec 17 · 2:25–2:36 PM CT']],
  // Days.
  ['what happened yesterday from 930 to 1015', [ct('2026-12-16', '09:30'), ct('2026-12-16', '10:15'), 'Wed Dec 16 · 9:30–10:15 AM CT']],
  ['what happened on Tuesday between 9:30 and 10:15', [ct('2026-12-15', '09:30'), ct('2026-12-15', '10:15'), 'Tue Dec 15 · 9:30–10:15 AM CT']],
  ['what happened Thursday between 9:30 and 10:15', [ct('2026-12-17', '09:30'), ct('2026-12-17', '10:15'), 'Thu Dec 17 · 9:30–10:15 AM CT']],
  ['what happened last Thursday from 9 to 10', [ct('2026-12-10', '09:00'), ct('2026-12-10', '10:00'), 'Thu Dec 10 · 9:00–10:00 AM CT']],
  ['what happened this Monday from 9:30 to 10', [ct('2026-12-14', '09:30'), ct('2026-12-14', '10:00'), 'Mon Dec 14 · 9:30–10:00 AM CT']],
  ['my notes from 12/16 9:30 to 10:15', [ct('2026-12-16', '09:30'), ct('2026-12-16', '10:15'), 'Wed Dec 16 · 9:30–10:15 AM CT']],
  ['what happened Dec 3 between 9:30 and 10:15', [ct('2026-12-03', '09:30'), ct('2026-12-03', '10:15'), 'Thu Dec 3 · 9:30–10:15 AM CT']],
  ['what happened on 2026-11-30 from 14:05 to 15:00', [ct('2026-11-30', '14:05'), ct('2026-11-30', '15:00'), 'Mon Nov 30 · 2:05–3:00 PM CT']],
  ['what happened 12/20 between 9 and 10', [ct('2025-12-20', '09:00'), ct('2025-12-20', '10:00'), 'Sat Dec 20 · 9:00–10:00 AM CT']],
  ['what happened this morning', [ct('2026-12-17', '00:00'), ct('2026-12-17', '12:00'), 'Thu Dec 17 · this morning, 12:00 AM–12:00 PM CT']],
  ['what happened this afternoon', [ct('2026-12-17', '12:00'), ct('2026-12-17', '17:00'), 'Thu Dec 17 · this afternoon, 12:00–5:00 PM CT']],
  ['what did I write this morning between 9:30 and 10:15', [ct('2026-12-17', '09:30'), ct('2026-12-17', '10:15'), 'Thu Dec 17 · 9:30–10:15 AM CT']],
  ['what happened yesterday', [ct('2026-12-16', '00:00'), ct('2026-12-17', '00:00'), 'Wed Dec 16 · all day, CT']],
  // Overnight, only when it clearly is.
  ['what happened from 6 pm to 2 am', [ct('2026-12-16', '18:00'), ct('2026-12-17', '02:00'), 'Wed Dec 16 6:00 PM – Thu Dec 17 2:00 AM CT']],
  ['what happened yesterday from 10 pm to 1 am', [ct('2026-12-16', '22:00'), ct('2026-12-17', '01:00'), 'Wed Dec 16 10:00 PM – Thu Dec 17 1:00 AM CT']],
  // New York time, converted, both clocks shown.
  ['what happened between 9:30 and 10:15 ET', [ct('2026-12-17', '08:30'), ct('2026-12-17', '09:15'), 'Thu Dec 17 · 9:30–10:15 AM ET (8:30–9:15 AM CT)']],
  ['what happened between 9:30 and 10:15 New York time', [ct('2026-12-17', '08:30'), ct('2026-12-17', '09:15'), 'Thu Dec 17 · 9:30–10:15 AM ET (8:30–9:15 AM CT)']],
  ['what happened from 9:30 to 10 EST yesterday', [ct('2026-12-16', '08:30'), ct('2026-12-16', '09:00'), 'Wed Dec 16 · 9:30–10:00 AM ET (8:30–9:00 AM CT)']],
  ['what happened between 9:30 and 10:15 NY', [ct('2026-12-17', '08:30'), ct('2026-12-17', '09:15'), 'Thu Dec 17 · 9:30–10:15 AM ET (8:30–9:15 AM CT)']],
  // "The NY open" is a session, not a clock.
  ['what happened at the NY open between 9:30 and 10:15', [ct('2026-12-17', '09:30'), ct('2026-12-17', '10:15'), 'Thu Dec 17 · 9:30–10:15 AM CT']],
  // "pt" after a number is points, not Pacific time.
  ['what happened between 9:30 and 10:15 when ES dropped 20 pt', [ct('2026-12-17', '09:30'), ct('2026-12-17', '10:15'), 'Thu Dec 17 · 9:30–10:15 AM CT']],
  // No am or pm: a trader's day, 1 to 5 the afternoon and 6 to 11 the morning; today, the latest that has begun.
  ['what did I write from 2 to 3', [ct('2026-12-17', '14:00'), ct('2026-12-17', '15:00'), 'Thu Dec 17 · 2:00–3:00 PM CT']],
  ['what happened between 1 and 2 today', [ct('2026-12-17', '13:00'), ct('2026-12-17', '14:00'), 'Thu Dec 17 · 1:00–2:00 PM CT']],
  ['what did I write from 11 to 1', [ct('2026-12-17', '11:00'), ct('2026-12-17', '13:00'), 'Thu Dec 17 · 11:00 AM–1:00 PM CT']],
  ['what happened yesterday from 2 to 3', [ct('2026-12-16', '14:00'), ct('2026-12-16', '15:00'), 'Wed Dec 16 · 2:00–3:00 PM CT']],
  ['what happened yesterday from 5:30 to 7', [ct('2026-12-16', '17:30'), ct('2026-12-16', '19:00'), 'Wed Dec 16 · 5:30–7:00 PM CT']],
  ['what happened around 2:30', [ct('2026-12-17', '14:25'), ct('2026-12-17', '14:36'), 'Thu Dec 17 · 2:25–2:36 PM CT']],
  ['what happened between 4 and 5', [ct('2026-12-17', '04:00'), ct('2026-12-17', '05:00'), 'Thu Dec 17 · 4:00–5:00 AM CT']],
  ['what happened this morning from 2 to 3', [ct('2026-12-17', '02:00'), ct('2026-12-17', '03:00'), 'Thu Dec 17 · 2:00–3:00 AM CT']],
  ['what happened today at 9', [ct('2026-12-17', '08:55'), ct('2026-12-17', '09:06'), 'Thu Dec 17 · 8:55–9:06 AM CT']],
  // A bare number with a day is a clock only after "at" or "around", never a count of things.
  ['what happened today around 9', [ct('2026-12-17', '08:55'), ct('2026-12-17', '09:06'), 'Thu Dec 17 · 8:55–9:06 AM CT']],
  ['what did I write today about 2 things', [ct('2026-12-17', '00:00'), ct('2026-12-18', '00:00'), 'Thu Dec 17 · all day, CT']],
  ['what did I note yesterday near 3 levels', [ct('2026-12-16', '00:00'), ct('2026-12-17', '00:00'), 'Wed Dec 16 · all day, CT']],
  // Before, after, since and until a clock.
  ['what happened after 9:30 today', [ct('2026-12-17', '09:30'), ct('2026-12-18', '00:00'), 'Thu Dec 17 · after 9:30 AM CT']],
  ['what happened before 10 today', [ct('2026-12-17', '00:00'), ct('2026-12-17', '10:00'), 'Thu Dec 17 · before 10:00 AM CT']],
  ['what happened since 9:30 yesterday', [ct('2026-12-16', '09:30'), ct('2026-12-17', '00:00'), 'Wed Dec 16 · since 9:30 AM CT']],
  ['what did I write since 9:30', [ct('2026-12-17', '09:30'), ct('2026-12-18', '00:00'), 'Thu Dec 17 · since 9:30 AM CT']],
  ['what happened this morning after 9:30', [ct('2026-12-17', '09:30'), ct('2026-12-17', '12:00'), 'Thu Dec 17 · 9:30 AM–12:00 PM CT']],
  ['what happened after 9:30 and before 10:15', [ct('2026-12-17', '09:30'), ct('2026-12-17', '10:15'), 'Thu Dec 17 · 9:30–10:15 AM CT']],
  ['what happened after 9:30 ET today', [ct('2026-12-17', '08:30'), ct('2026-12-17', '23:00'), 'Thu Dec 17 · after 9:30 AM ET (after 8:30 AM CT)']]
]

const REFUSED: Array<[string, RegExp]> = [
  ['what happened between 10:15 and 9:30', /The end \(9:30 AM\) comes before the start \(10:15 AM\)/],
  ['what happened between 9:30 and 9:30', /same time/],
  ['what happened between 9:30 and 10:15 PT', /Chicago time \(CT\).*ET/],
  ['what happened between 9:30 and 10:15 UTC', /Chicago time \(CT\).*ET/],
  ['what happened between 9:30 ET and 10:15 CT', /Chicago time \(CT\).*ET/],
  ['what happened between 9:30 and 10:15 yesterday and today', /one day at a time/],
  ['what happened between 4 and 5 pm', /hasn’t happened yet: it is 2:48 PM CT now/],
  ['what happened this Friday', /hasn’t happened yet/],
  ['what happened from 9 to 10 am pt', /Chicago time \(CT\).*ET/],
  ['what happened between 9 and 10 mt', /Chicago time \(CT\).*ET/],
  // Adding 12 hours to the end would make it a window: ask for am or pm, not to swap the ends.
  ['what happened from 7 to 6', /^The end \(6:00 AM\) comes before the start \(7:00 AM\)\. Say am or pm, like “from 7:00 am to 6:00 pm”\.$/],
  ['what happened from 3 to 2', /^The end \(2:00 PM\) comes before the start \(3:00 PM\)\. Ask with the earlier time first, like “between 2:00 and 3:00”\.$/],
  ['what happened from 10:15 am to 9:30 am', /^The end \(9:30 AM\) comes before the start \(10:15 AM\)\. Ask with the earlier time first, like “between 9:30 and 10:15”\.$/],
  // A clock he gave that cannot be read is not widened to the whole day.
  ['what happened after the sweep today', /^Ask for a range, like “between 9:30 and 10:15”\.$/],
  ['what did I write yesterday before the news', /^Ask for a range, like “between 9:30 and 10:15”\.$/],
  ['what happened today after 2 setups', /^Ask for a range, like “between 9:30 and 10:15”\.$/],
  // A piece of the time left over is named, and neither another day nor the whole day is shown instead.
  ['what happened between 9 and 10 on the 40th', /^I didn’t get “40th”\. Say the day and the times, like “Tuesday between 9:30 and 10:15”\.$/],
  ['what happened between 9 and 10 the other day', /get “the other day”\. Say the day/],
  ['what happened yesterday around midday', /^I didn’t get “midday”\. Say the day and the times/],
  ['what happened the last hour yesterday', /^I didn’t get “last hour”\. Say the day and the times/],
  ['what happened between 9 and 10 last week', /one day at a time/],
  ['what happened between 9 and 10 in november', /one day at a time/],
  ['what happened on the 16th and yesterday morning and tuesday', /one day at a time/],
  ['what happened after the close', /hasn’t happened yet: it is 2:48 PM CT now/],
  ['what happened tonight', /hasn’t happened yet/],
  ['what happened between 9 and 10 tomorrow', /hasn’t happened yet/],
  ['what happened next friday from 9 to 10', /hasn’t happened yet/]
]

/**
 * A time as he says it, fast or dictated: fillers before a clock, "8 30", a half of any day, "the
 * 16th", the open, the close, lunch, overnight, the last hour. Every one of these was read as the
 * wrong day, as the whole day, or not at all.
 */
const SPOKEN: Array<[string, Want]> = [
  ['what happened between like 9 and 10', [ct('2026-12-17', '09:00'), ct('2026-12-17', '10:00'), 'Thu Dec 17 · 9:00–10:00 AM CT']],
  ['between around 9 and 10', [ct('2026-12-17', '09:00'), ct('2026-12-17', '10:00'), 'Thu Dec 17 · 9:00–10:00 AM CT']],
  ['what happened from like 9 to 10 yesterday', [ct('2026-12-16', '09:00'), ct('2026-12-16', '10:00'), 'Wed Dec 16 · 9:00–10:00 AM CT']],
  ['from about 9 to roughly 10:15 yesterday', [ct('2026-12-16', '09:00'), ct('2026-12-16', '10:15'), 'Wed Dec 16 · 9:00–10:15 AM CT']],
  ['what happened after like 9:30 today', [ct('2026-12-17', '09:30'), ct('2026-12-18', '00:00'), 'Thu Dec 17 · after 9:30 AM CT']],
  ['what was i doing at like 942', [ct('2026-12-17', '09:37'), ct('2026-12-17', '09:48'), 'Thu Dec 17 · 9:37–9:48 AM CT']],
  ['what happened like 9:42', [ct('2026-12-17', '09:37'), ct('2026-12-17', '09:48'), 'Thu Dec 17 · 9:37–9:48 AM CT']],
  ['between 8 30 and 9 15', [ct('2026-12-17', '08:30'), ct('2026-12-17', '09:15'), 'Thu Dec 17 · 8:30–9:15 AM CT']],
  ['what happened from 9 to 10 30 yesterday', [ct('2026-12-16', '09:00'), ct('2026-12-16', '10:30'), 'Wed Dec 16 · 9:00–10:30 AM CT']],
  ['between 830ish and 915', [ct('2026-12-17', '08:30'), ct('2026-12-17', '09:15'), 'Thu Dec 17 · 8:30–9:15 AM CT']],
  ['what happened 940ish', [ct('2026-12-17', '09:35'), ct('2026-12-17', '09:46'), 'Thu Dec 17 · 9:35–9:46 AM CT']],
  ['what happened between 9 ish and 10-ish', [ct('2026-12-17', '09:00'), ct('2026-12-17', '10:00'), 'Thu Dec 17 · 9:00–10:00 AM CT']],
  ['what happened between eight thirty and like nine fifteen', [ct('2026-12-17', '08:30'), ct('2026-12-17', '09:15'), 'Thu Dec 17 · 8:30–9:15 AM CT']],
  ['what happened from like nine to around ten thirty', [ct('2026-12-17', '09:00'), ct('2026-12-17', '10:30'), 'Thu Dec 17 · 9:00–10:30 AM CT']],
  ['what happened after nine thirty yesterday', [ct('2026-12-16', '09:30'), ct('2026-12-17', '00:00'), 'Wed Dec 16 · after 9:30 AM CT']],
  ['what happened before ten', [ct('2026-12-17', '00:00'), ct('2026-12-17', '10:00'), 'Thu Dec 17 · before 10:00 AM CT']],
  ['yesterday 9-10', [ct('2026-12-16', '09:00'), ct('2026-12-16', '10:00'), 'Wed Dec 16 · 9:00–10:00 AM CT']],
  ['8 to 9 what happened', [ct('2026-12-17', '08:00'), ct('2026-12-17', '09:00'), 'Thu Dec 17 · 8:00–9:00 AM CT']],
  ['what happened after 10', [ct('2026-12-17', '10:00'), ct('2026-12-18', '00:00'), 'Thu Dec 17 · after 10:00 AM CT']],
  ['after 10', [ct('2026-12-17', '10:00'), ct('2026-12-18', '00:00'), 'Thu Dec 17 · after 10:00 AM CT']],
  // A half of any day.
  ['what happened yesterday afternoon', [ct('2026-12-16', '12:00'), ct('2026-12-16', '17:00'), 'Wed Dec 16 · afternoon, 12:00–5:00 PM CT']],
  ['what happened yesterday morning', [ct('2026-12-16', '00:00'), ct('2026-12-16', '12:00'), 'Wed Dec 16 · morning, 12:00 AM–12:00 PM CT']],
  ['what happened tuesday morning', [ct('2026-12-15', '00:00'), ct('2026-12-15', '12:00'), 'Tue Dec 15 · morning, 12:00 AM–12:00 PM CT']],
  ['monday afternoon', [ct('2026-12-14', '12:00'), ct('2026-12-14', '17:00'), 'Mon Dec 14 · afternoon, 12:00–5:00 PM CT']],
  ['what did i write on the 16th in the morning', [ct('2026-12-16', '00:00'), ct('2026-12-16', '12:00'), 'Wed Dec 16 · morning, 12:00 AM–12:00 PM CT']],
  ['what happened yesterday evening', [ct('2026-12-16', '17:00'), ct('2026-12-17', '00:00'), 'Wed Dec 16 · evening, 5:00 PM–12:00 AM CT']],
  ['what happened late yesterday morning', [ct('2026-12-16', '10:00'), ct('2026-12-16', '12:00'), 'Wed Dec 16 · late morning, 10:00 AM–12:00 PM CT']],
  ['what happened tuesday morning between 9 and 10', [ct('2026-12-15', '09:00'), ct('2026-12-15', '10:00'), 'Tue Dec 15 · 9:00–10:00 AM CT']],
  // Between midnight and four he still means the evening before.
  ['what did i write last night', [ct('2026-12-16', '17:00'), ct('2026-12-17', '04:00'), 'Wed Dec 16 5:00 PM – Thu Dec 17 4:00 AM CT']],
  ['what happened overnight', [ct('2026-12-16', '17:00'), ct('2026-12-17', '08:30'), 'Wed Dec 16 5:00 PM – Thu Dec 17 8:30 AM CT']],
  // Days.
  ['what happened between 9 and 10 on the 16th', [ct('2026-12-16', '09:00'), ct('2026-12-16', '10:00'), 'Wed Dec 16 · 9:00–10:00 AM CT']],
  ['what happened between 9 and 10 on the 18th', [ct('2026-11-18', '09:00'), ct('2026-11-18', '10:00'), 'Wed Nov 18 · 9:00–10:00 AM CT']],
  // November has no 31st, and October still ran on summer time.
  ['what happened between 9 and 10 the 31st', [Date.parse('2026-10-31T14:00:00Z'), Date.parse('2026-10-31T15:00:00Z'), 'Sat Oct 31 · 9:00–10:00 AM CT']],
  ['on dec 16 between 9 and 10', [ct('2026-12-16', '09:00'), ct('2026-12-16', '10:00'), 'Wed Dec 16 · 9:00–10:00 AM CT']],
  ['what happened two days ago between 9 and 10', [ct('2026-12-15', '09:00'), ct('2026-12-15', '10:00'), 'Tue Dec 15 · 9:00–10:00 AM CT']],
  ['what happened the day before yesterday', [ct('2026-12-15', '00:00'), ct('2026-12-16', '00:00'), 'Tue Dec 15 · all day, CT']],
  ['what happened wednesday the 16th', [ct('2026-12-16', '00:00'), ct('2026-12-17', '00:00'), 'Wed Dec 16 · all day, CT']],
  // The open is 8:30 and the close 3:00 in Chicago; lunch is New York's.
  ['what did i write around the open', [ct('2026-12-17', '08:15'), ct('2026-12-17', '08:45'), 'Thu Dec 17 · around the open, 8:15–8:45 AM CT']],
  ['what happened after the open', [ct('2026-12-17', '08:30'), ct('2026-12-18', '00:00'), 'Thu Dec 17 · after 8:30 AM CT']],
  ['what happened before the opening bell yesterday', [ct('2026-12-16', '00:00'), ct('2026-12-16', '08:30'), 'Wed Dec 16 · before 8:30 AM CT']],
  ['what did i write premarket', [ct('2026-12-17', '00:00'), ct('2026-12-17', '08:30'), 'Thu Dec 17 · before 8:30 AM CT']],
  ['what happened from the open to 10', [ct('2026-12-17', '08:30'), ct('2026-12-17', '10:00'), 'Thu Dec 17 · 8:30–10:00 AM CT']],
  ['what happened yesterday from 1 to the close', [ct('2026-12-16', '13:00'), ct('2026-12-16', '15:00'), 'Wed Dec 16 · 1:00–3:00 PM CT']],
  ['what happened after the open ET', [ct('2026-12-17', '08:30'), ct('2026-12-17', '23:00'), 'Thu Dec 17 · after 9:30 AM ET (after 8:30 AM CT)']],
  ['what happened the first hour yesterday', [ct('2026-12-16', '08:30'), ct('2026-12-16', '09:30'), 'Wed Dec 16 · the first hour, 8:30–9:30 AM CT']],
  ['what happened in the first 15 minutes', [ct('2026-12-17', '08:30'), ct('2026-12-17', '08:45'), 'Thu Dec 17 · the first 15 minutes, 8:30–8:45 AM CT']],
  ['what happened before lunch', [ct('2026-12-17', '00:00'), ct('2026-12-17', '11:00'), 'Thu Dec 17 · before 11:00 AM CT']],
  ['what happened during lunch yesterday', [ct('2026-12-16', '11:00'), ct('2026-12-16', '12:00'), 'Wed Dec 16 · lunch, 11:00 AM–12:00 PM CT']],
  ['what did i do after lunch monday', [ct('2026-12-14', '12:00'), ct('2026-12-15', '00:00'), 'Mon Dec 14 · after 12:00 PM CT']],
  ['what happened yesterday during london', [ct('2026-12-16', '01:00'), ct('2026-12-16', '06:00'), 'Wed Dec 16 · london, 1:00–6:00 AM CT']],
  ['what happened during asia', [ct('2026-12-16', '17:00'), ct('2026-12-17', '01:00'), 'Wed Dec 16 5:00 PM – Thu Dec 17 1:00 AM CT']],
  ['anything in the am session', [ct('2026-12-17', '06:00'), ct('2026-12-17', '11:00'), 'Thu Dec 17 · am session, 6:00–11:00 AM CT']],
  // To the end of the day, from its start, up to now.
  ['what happened from 9:30 on yesterday', [ct('2026-12-16', '09:30'), ct('2026-12-17', '00:00'), 'Wed Dec 16 · since 9:30 AM CT']],
  ['what happened today from 9 onwards', [ct('2026-12-17', '09:00'), ct('2026-12-18', '00:00'), 'Thu Dec 17 · since 9:00 AM CT']],
  ['what happened 10am and later', [ct('2026-12-17', '10:00'), ct('2026-12-18', '00:00'), 'Thu Dec 17 · since 10:00 AM CT']],
  ['what happened past 10 today', [ct('2026-12-17', '10:00'), ct('2026-12-18', '00:00'), 'Thu Dec 17 · after 10:00 AM CT']],
  ['what happened by 10 today', [ct('2026-12-17', '00:00'), ct('2026-12-17', '10:00'), 'Thu Dec 17 · before 10:00 AM CT']],
  ['what happened today from 9 to now', [ct('2026-12-17', '09:00'), ct('2026-12-18', '00:00'), 'Thu Dec 17 · since 9:00 AM CT']],
  ['what happened between half past nine and ten yesterday', [ct('2026-12-16', '09:30'), ct('2026-12-16', '10:00'), 'Wed Dec 16 · 9:30–10:00 AM CT']],
  ['what happened at quarter to ten', [ct('2026-12-17', '09:40'), ct('2026-12-17', '09:51'), 'Thu Dec 17 · 9:40–9:51 AM CT']],
  ['9 30 to 10 15 what happened', [ct('2026-12-17', '09:30'), ct('2026-12-17', '10:15'), 'Thu Dec 17 · 9:30–10:15 AM CT']],
  ['what happened wed between 9 and 10', [ct('2026-12-16', '09:00'), ct('2026-12-16', '10:00'), 'Wed Dec 16 · 9:00–10:00 AM CT']],
  ['what happened mon am', [ct('2026-12-14', '00:00'), ct('2026-12-14', '12:00'), 'Mon Dec 14 · morning, 12:00 AM–12:00 PM CT']],
  ['early this morning', [ct('2026-12-17', '00:00'), ct('2026-12-17', '08:30'), 'Thu Dec 17 · early morning, 12:00–8:30 AM CT']],
  ['what did i write late monday night', [ct('2026-12-14', '17:00'), ct('2026-12-15', '04:00'), 'Mon Dec 14 5:00 PM – Tue Dec 15 4:00 AM CT']],
  ['what did i write last night at 9', [ct('2026-12-16', '20:55'), ct('2026-12-16', '21:06'), 'Wed Dec 16 · 8:55–9:06 PM CT']],
  // Counted back from now.
  ['the last hour', [ct('2026-12-17', '13:48'), ct('2026-12-17', '14:49'), 'Thu Dec 17 · the last hour, 1:48–2:48 PM CT']],
  ['last 30 minutes', [ct('2026-12-17', '14:18'), ct('2026-12-17', '14:49'), 'Thu Dec 17 · the last 30 minutes, 2:18–2:48 PM CT']],
  ['what happened in the past two hours', [ct('2026-12-17', '12:48'), ct('2026-12-17', '14:49'), 'Thu Dec 17 · the last 2 hours, 12:48–2:48 PM CT']],
  ['what happened the last half hour', [ct('2026-12-17', '14:18'), ct('2026-12-17', '14:49'), 'Thu Dec 17 · the last 30 minutes, 2:18–2:48 PM CT']],
  // What stands beside the time and is no time stays out of it.
  ['what happened between 9 and 10 when i took the 942 long', [ct('2026-12-17', '09:00'), ct('2026-12-17', '10:00'), 'Thu Dec 17 · 9:00–10:00 AM CT']],
  ['what happened between 9 and 10 at the 5m fvg by 7204.25', [ct('2026-12-17', '09:00'), ct('2026-12-17', '10:00'), 'Thu Dec 17 · 9:00–10:00 AM CT']],
  ['what happened yesterday on my 2nd trade between 9 and 10', [ct('2026-12-16', '09:00'), ct('2026-12-16', '10:00'), 'Wed Dec 16 · 9:00–10:00 AM CT']]
]

const NONE = ['what happened after two red days', 'what happened after three straight losses', 'am i any good on the opening range', 'what happened after the 4h close above pdh', 'what did I trade', 'how did I do this week', 'between 1 and 2 contracts', 'took 4-5 trades', 'what happened at 9', 'pull up the 0.62 to 0.79', 'what happened between 25:00 and 26:00', 'between 1 and 2 pt', 'what happened after 3 red days']

describe('parseTimeWindow', () => {
  it('has at least thirty phrasings', () => {
    expect(TABLE.length + REFUSED.length + NONE.length).toBeGreaterThanOrEqual(30)
  })

  it.each(TABLE)('%s', (text, [from, to, label]) => {
    const window = parseTimeWindow(text, NOW) as TimeWindow
    expect({ from: window.from, to: window.to, label: window.label }).toEqual({ from, to, label })
  })

  it.each(SPOKEN)('as he says it: %s', (text, [from, to, label]) => {
    const window = parseTimeWindow(text, NOW) as TimeWindow
    expect({ from: window?.from, to: window?.to, label: window?.label }).toEqual({ from, to, label })
  })

  it('lunch and the sessions are the journal’s own windows, from the clock it keeps', () => {
    // A journal on New York's clock: lunch moved to 12:30 to 2:00 there is 11:30 to 1:00 in Chicago.
    const sessions = sessionsOf([{ id: 'ny-lunch', startMin: 12 * 60 + 30, endMin: 14 * 60 }, { id: 'london', startMin: 3 * 60, endMin: 5 * 60 }], 'America/New_York', NOW)
    expect(parseTimeWindow('what happened after lunch', NOW, 'America/Chicago', sessions)).toMatchObject({ from: ct('2026-12-17', '13:00') })
    expect(parseTimeWindow('what happened before lunch', NOW, 'America/Chicago', sessions)).toMatchObject({ to: ct('2026-12-17', '11:30') })
    expect(parseTimeWindow('what happened in london', NOW, 'America/Chicago', sessions)).toMatchObject({ from: ct('2026-12-17', '02:00'), to: ct('2026-12-17', '04:00') })
    // The one it does not name keeps the hours a new journal starts with.
    expect(parseTimeWindow('what happened in the ny pm session yesterday', NOW, 'America/Chicago', sessions)).toMatchObject({ from: ct('2026-12-16', '12:00'), to: ct('2026-12-16', '16:00') })
  })

  it('the last hour just after midnight reaches into the day before', () => {
    const late = ct('2026-12-17', '00:20')
    expect(parseTimeWindow('the last hour', late)).toMatchObject({ from: ct('2026-12-16', '23:20'), to: ct('2026-12-17', '00:21'), day: '2026-12-16', label: 'Wed Dec 16 11:20 PM – Thu Dec 17 12:20 AM CT' })
  })

  it.each(REFUSED)('refuses %s with a plain reason', (text, reason) => {
    const refused = parseTimeWindow(text, NOW)
    expect(refused && 'problem' in refused ? refused.problem : refused).toMatch(reason)
  })

  it.each(NONE)('reads no window in %s', (text) => {
    expect(parseTimeWindow(text, NOW)).toBeNull()
  })

  it('names the day, the clock and the words it read', () => {
    expect(parseTimeWindow('give me what happened between the time of 9:30 and 10:15', NOW)).toMatchObject({ day: '2026-12-17', zone: 'America/Chicago', asked: 'between 9:30 and 10:15' })
    expect(parseTimeWindow('what happened yesterday between 9:30 and 10:15 ET', NOW)).toMatchObject({ day: '2026-12-16', zone: 'America/New_York', asked: 'between 9:30 and 10:15 yesterday' })
  })

  it('today is the calendar day in Chicago, not the trading day that starts at 5 PM', () => {
    const evening = Date.parse('2026-12-17T23:30:00Z') // 5:30 PM CT
    expect(parseTimeWindow('what happened between 9:30 and 10:15 today', evening)).toMatchObject({ from: ct('2026-12-17', '09:30'), day: '2026-12-17' })
    const lateUtc = Date.parse('2026-12-18T03:00:00Z') // 9 PM CT, already the 18th in UTC
    expect(parseTimeWindow('what happened between 9:30 and 10:15 today', lateUtc)).toMatchObject({ day: '2026-12-17' })
  })

  it('across the clock changes: a window holds the hours the wall clock showed', () => {
    // Sunday 8 March 2026: 2:00 AM in Chicago is skipped. 1:30 CST to 3:30 CDT is one real hour.
    const spring = Date.parse('2026-03-08T20:00:00Z')
    expect(parseTimeWindow('what happened today between 1:30 and 3:30 am', spring)).toMatchObject({ from: Date.parse('2026-03-08T07:30:00Z'), to: Date.parse('2026-03-08T08:30:00Z') })
    expect(parseTimeWindow('what happened today between 9:30 and 10:15', spring)).toMatchObject({ from: Date.parse('2026-03-08T14:30:00Z'), label: 'Sun Mar 8 · 9:30–10:15 AM CT' })
    // Sunday 1 November 2026: 1:00 AM comes twice. 12:30 CDT to 2:30 CST is three real hours.
    const fall = Date.parse('2026-11-01T20:00:00Z')
    expect(parseTimeWindow('what happened today between 0:30 and 2:30', fall)).toMatchObject({ from: Date.parse('2026-11-01T05:30:00Z'), to: Date.parse('2026-11-01T08:30:00Z') })
    // The day before, New York was still on daylight time: 9:30 EDT is 8:30 CDT.
    expect(parseTimeWindow('what happened yesterday from 9:30 to 10:15 ET', fall)).toMatchObject({ from: Date.parse('2026-10-31T13:30:00Z'), label: 'Sat Oct 31 · 9:30–10:15 AM ET (8:30–9:15 AM CT)' })
  })
})
