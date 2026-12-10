# Synthetic Tradesyncer "Orders history" files

Made by `node tests/fixtures/tradesyncer/make-fixtures.mjs`. Every account, id, connection, day and
price is made up; only the layout is the real export's (24 columns, newest row first, CR LF, no
last line break, `0` where an order has no such price). Times are UTC; the tests read them on
Chicago's clock (UTC-6 on these days). MESZ6 is $5 a point, so a point on 5 contracts is $25.

Account `APEX-000000-01` is the leader (its rows name no leader order); `-02`, `-03`, `-04` copy it.

## day-four-accounts.csv (a): Wed 18 Nov 2026, one page, 96 rows, eight trades on four accounts

| # | | size | leader in | at (UTC) | out | at | leader | copies | what it shows |
|---|---|---|---|---|---|---|---|---|---|
| 1 | long | 5 | 6902.00 | 14:35:40 | 6912.00 | 14:41:15 | +$250.00 | +$250.00 | the target filled; the canceled stop still tells his stop, 6898.00 |
| 2 | short | 5 | 6915.50 | 14:44:02 | 6913.00 | 14:47:30 | +$62.50 | +$56.25 | a market entry: the copies filled a tick away, at 6915.25; a trailed stop; target 6905.50 canceled |
| 3 | long | 5 | 6909.75 | 14:50:20 | 6906.50 | 14:52:05 | -$81.25 | -$81.25 | the stop's level is 6906.75 (`stopPrice`), it filled at 6906.50 (`price` holds the fill); target 6917.75 |
| 4 | short | 5 | 6904.00 | 14:55:30 | 6907.00 | 14:58:10 | -$75.00 | -$75.00 | stopped at his stop, 6907.00; the canceled target 6896.00 had been moved |
| 5 | long | 5 | 6908.00 | 15:05:39 | 6908.00 | 15:09:44 | $0.00 | $0.00 | the stop moved to the entry (no stop for the journal); the entry rows of `-02` and `-04` have an empty `leaderOrderId`; target 6920.00 |
| 6 | long | 6 | 6911.00 | 15:20:05 | 6913.50 | 15:31:40 | +$75.00 | +$78.75 | the copies' entry is an average finer than the tick, 6910.875, with `fillSize` 3 of 6, a second after the leader; a trailed stop; target 6925.00 |
| 7 | short | 5 | 6914.25 | 15:39:03 | 6916.75 | 15:40:12 | -$62.50 | -$62.50 | stopped at his stop, 6916.75; the copies' exits filled a second before the leader's (15:40:11); target 6906.25 |
| 8 | short | 7 | 6918.00 | 15:50:46 | 6915.50 | 15:52:20 | +$87.50 | +$87.50 | another size; `-03` filled a second late, after its bracket was placed; a trailed stop; target 6908.00 |

The leader: +$256.25. Each copy: +$253.75. All four accounts: +$1,017.50. No fees in the file.

## leader-alone.csv (c)

The same day as the leader alone exports it: its 24 rows of (a), the same order ids.

## page-1-of-2.csv (b) and page-2-of-2.csv (d): Thu 19 Nov 2026, ten trades

The same eight trades a day later (other ids), after two earlier ones:

| | | size | in | at (UTC) | out | at | each account |
|---|---|---|---|---|---|---|---|
| A | short | 5 | 6897.00 | 14:20:10 | 6900.00 | 14:23:41 | -$75.00 |
| B | long | 5 | 6899.75 | 14:30:26 | 6903.00 | 14:31:55 | +$81.25 |

Page 1 is the newest 100 rows: the eight trades (96 rows) and four rows of trade B, the three
copies' filled stops and one canceled target. B's entries are not on it: read naively those three
stops open a short that the next entry "closes". Page 1 alone is complete from 14:35:10 UTC (8:35
in Chicago), with the eight trades as in (a). Page 2 has trades A and B whole (24 rows), so the two
pages share four orders. Together: ten trades per account, the leader +$262.50, each copy +$260.00.

## unknown-status.csv (e)

Trade 1 of (a) on the leader alone (Fri 20 Nov), and two orders with statuses the reader does not
know: `Working` and `Rejected`.

## missing-columns.csv (f)

The leader's day without the columns `accountName` and `fillPrice`.

## not-a-csv.csv (g)

A web page saved under a `.csv` name.
