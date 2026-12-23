/**
 * Readings of the app's own corpora that changed since frozen.json was saved, each with the whole
 * reading as it is now and the reason it is better. A change with no reason is a side effect: find it
 * and undo it.
 */
export const CHANGED: Record<string, { now: string[]; why: string }> = {
  'day reader: a trade he only thought of taking is no trade': {
    now: [
      'clock null, silent none',
      'passed: wanted to short 6890 but didnt take it.',
      'made 0: finally took a long at 6884.50 9:50, sold 6889.25. should have just shorted 6890 like i planned',
      'made 0: long xnull in 6884.5 out 6889.25 from 590 to null null'
    ],
    why: 'The setup he let go has a piece of its own (Q1) where its words were lost among the day’s. The trade he took is read as before.'
  },
  'day box: a trade he only thought of taking is no trade': {
    now: ['passed MES? short in 6890', 'took MES long in 6884.5 out 6889.25 from 9:50 won'],
    why: 'The day box keeps the short he let go at 6890 as a missed setup (Q1), with no Out and no result. The trade he took is kept as before.'
  },
  'quick box: N4 a day he stayed out': {
    now: ['passed | felt frustrated, proud | asks confluence:fvg, timeframe:4h'],
    why: 'What he let go was on NQ by his own words, so the entry no longer takes the last market he traded (MES) by itself (Q1).'
  },
  'day box: no file at all: one numbered line per trade, NQ prices': {
    now: [
      'took NQ short x2 in 25412.5 out 25398.25 from 9:32 to 9:36 won',
      'took NQ long x2 in 25401 out 25389.75 from 9:41 to 9:43 lost | mistakes chased',
      'took NQ short x2 in 25395.5 out 25371 from 9:50 to 10:04 won | tags fvg@15m',
      'took NQ long x3 in 25368.25 out 25381.75 from 10:12 to 10:20 won +12.5 pts'
    ],
    why: 'He names NQ, and the prices are the Nasdaq’s (Q3). As MES, the market he traded last, no In fitted and nothing was won or lost.'
  },
  'day box: "first", "second", "third" with a paragraph about the day before and a lesson after, NQ, no file': {
    now: [
      'took MNQ short x3 in 24885.5 out 24861.25 won',
      'took MNQ long in 24858 out 24841.5 lost | tags sweep | rules sweep-first followed',
      'took MNQ short x2 in 24836.75 out 24810 won'
    ],
    why: 'The prices are the Nasdaq’s, so the market is too, in the contract he trades there (Q3). The third trade’s In and its win are read with it.'
  },
  'day box: "trade 1:" style with no number of a trade at all: the ordinals name the known trades': {
    now: ['took MES? short lost', 'took MES? long | tags sweep | rules sweep-first followed', 'took MES? long | mistakes revenge'],
    why: 'No market is named and no price tells one: the last one traded only stands in, so the file can put its own there (Q3). It was kept as if he had said it.'
  },
  'day box: all capitals, no price at all: the times and a side place the words': {
    now: ['took MES? from 9:31', 'took MES? short from 9:40 to 9:42 | felt angry | mistakes revenge'],
    why: 'No market is named and no price tells one: the last one traded only stands in, so the file can put its own there (Q3). It was kept as if he had said it.'
  }
}
