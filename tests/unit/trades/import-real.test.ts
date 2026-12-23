/**
 * The private acceptance test: his own export, read on his own machine. It runs only when the
 * environment variable IMPORT_REAL names the file:
 *
 *   IMPORT_REAL=/path/to/his-orders.csv npx vitest run tests/unit/trades/import-real.test.ts
 *
 * Nothing of the file is written here: no account name, no order id, no price. The test checks
 * the structure every such export must have once read, and prints the money per account so it
 * can be compared by eye with what the platform shows.
 */
import { existsSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { defaultJournalConfig } from '@shared/trades/defaults'
import { buildTrades, newAccountsFor, parseFile, planImport, TRADESYNCER_PAGE, type FileTrade, type ParsedFile } from '@shared/trades/import'

const path = process.env.IMPORT_REAL ?? ''
const there = path !== '' && existsSync(path)
/** His clock (override with IMPORT_REAL_ZONE). */
const zone = process.env.IMPORT_REAL_ZONE ?? 'America/Chicago'

const money = (cents: number | null): string => (cents === null ? 'n/a' : `${cents < 0 ? '-' : '+'}$${(Math.abs(cents) / 100).toFixed(2)}`)
const price = (p: number | null): string => (p === null ? '-' : (p / 10_000).toFixed(4).replace(/0{1,2}$/, ''))
const time = (ms: number | null): string => (ms === null ? '-' : new Date(ms).toISOString().slice(11, 19))

describe.skipIf(!there)('his real export (IMPORT_REAL)', () => {
  const read = (): ParsedFile => {
    const parsed = parseFile(readFileSync(path, 'utf8'), { name: 'real.csv', zone })
    if ('error' in parsed) throw new Error(`not read: ${parsed.error} ${(parsed.missing ?? []).join(',')}`)
    return parsed
  }
  /** Accounts under made-up names, in the order the file first names them: nothing real reaches the output. */
  const alias = (file: ParsedFile, account: string): string => `account ${file.accounts.indexOf(account) + 1}`

  it('reads every row: four accounts, a full page, the start cut off and said so', () => {
    const file = read()
    expect(file.source).toBe('tradesyncer')
    expect(file.rows).toBe(TRADESYNCER_PAGE)
    expect(file.orders).toHaveLength(file.rows)
    expect(file.skipped).toBe(0)
    expect(file.accounts).toHaveLength(4)
    expect(file.completeFrom).not.toBeNull()
    expect(file.cut?.orders.length ?? 0).toBeGreaterThan(0)
    const warning = file.warnings.find((text) => text.includes('middle of a trade'))
    expect(warning).toBeDefined()
    expect(warning).toContain(`exactly ${TRADESYNCER_PAGE} orders`)
    expect(warning).toContain('earlier orders')
    expect(file.warnings).toHaveLength(1)
    // No order that was left out is among the fills, and nothing before the file is whole is either.
    const left = new Set(file.cut!.orders)
    expect(file.fills.some((fill) => left.has(fill.orderId!))).toBe(false)
    expect(file.fills.every((fill) => fill.t >= file.completeFrom!)).toBe(true)
    console.log(`complete from ${time(file.completeFrom)} UTC; ${left.size} orders left out\n${warning}`)
  })

  it('eight whole trades per account, none made from the orphan rows, every account flat at the end', () => {
    const file = read()
    const trades = buildTrades([file])
    const left = new Set(file.cut!.orders)
    for (const account of file.accounts) {
      const own = trades.filter((trade) => trade.account === account)
      expect(own, alias(file, account)).toHaveLength(8)
      for (const trade of own) {
        expect(trade.tOut, 'closed').not.toBeNull()
        expect(trade.exit).not.toBeNull()
        expect(trade.grossCents).not.toBeNull()
        expect(trade.warnings).toEqual([])
        expect(trade.tIn).toBeGreaterThanOrEqual(file.completeFrom!)
        expect(trade.fills.some((fill) => left.has(fill.orderId!))).toBe(false)
        // One entry order and one exit order, the exit an order of its bracket.
        expect(trade.fills).toHaveLength(2)
        expect(trade.exitBy === 'stop' || trade.exitBy === 'target').toBe(true)
        expect(trade.source).toBe('tradesyncer')
      }
      // Flat after its last fill, and never more than one order's size.
      const signed = file.fills.filter((fill) => fill.account === account).sort((a, b) => a.t - b.t || a.seq! - b.seq!)
      let position = 0
      let most = 0
      for (const fill of signed) {
        position += fill.side === 'buy' ? fill.qty : -fill.qty
        most = Math.max(most, Math.abs(position))
      }
      expect(position).toBe(0)
      expect(most).toBeLessThanOrEqual(Math.max(...file.orders.filter((order) => order.account === account).map((order) => order.qty)))
    }
    expect(trades.filter((trade) => trade.leader)).toHaveLength(8)
    expect(new Set(trades.filter((trade) => trade.leader).map((trade) => trade.account)).size).toBe(1)
  })

  it('one entry per trade with a leg per account; three follower entries differ from the leader', () => {
    const file = read()
    const config = defaultJournalConfig()
    config.profile.timeZone = zone
    let n = 0
    const newId = (): string => `id-${++n}`
    const first = planImport([file], { entries: [], config }, { now: 1, newId })
    expect(first.accounts.every((account) => account.accountId === null)).toBe(true)
    const accounts = newAccountsFor(first.accounts.map((account) => account.name), config, { newId })
    expect(accounts).toHaveLength(4)
    const plan = planImport([file], { entries: [], config }, { now: 1, newId, accounts })
    expect(plan.accounts.every((account) => account.accountId !== null && account.trades === 8)).toBe(true)
    expect(plan.counts).toEqual({ new: 8, fills: 0, joins: 0, refresh: 0, same: 0 })
    expect(plan.completeFrom).toBe(file.completeFrom)

    const lines: string[] = []
    let differing = 0
    for (const [index, item] of plan.entries.entries()) {
      expect(item.trades).toHaveLength(4)
      expect(item.data.legs).toHaveLength(4)
      expect(new Set(item.data.legs.map((leg) => leg.accountId)).size).toBe(4)
      expect(item.data.legs.every((leg) => leg.netFrom === 'file' && leg.netCents !== null && leg.feesCents === null)).toBe(true)
      const lead = item.trades.find((trade) => trade.leader) as FileTrade
      expect(lead).toBeDefined()
      // The entry's own numbers are the leader's.
      expect(item.data.imported?.tIn).toBe(lead.tIn)
      expect(item.data.imported?.trades[0]?.account).toBe(lead.account)
      expect(item.data.entryPrice).toBe(lead.entry / 100)
      expect(item.data.direction).toBe(lead.direction)
      const others = item.trades.filter((trade) => trade !== lead)
      if (others.some((trade) => trade.entry !== lead.entry)) differing++
      expect(others.every((trade) => trade.direction === lead.direction && trade.qty === lead.qty)).toBe(true)
      lines.push(
        `#${index + 1} ${lead.direction.padEnd(5)} ${String(lead.qty).padStart(2)}  in ${price(lead.entry)} ${time(lead.tIn)}  out ${price(lead.exit)} ${time(lead.tOut)}  ${money(lead.grossCents).padStart(9)}  by ${lead.exitBy}  stop ${price(lead.stop)}  target ${price(lead.target)}` +
          `  | followers: ${others.map((trade) => `in ${price(trade.entry)} ${money(trade.grossCents)}`).join(' ; ')}`
      )
    }
    expect(differing).toBe(3)

    const totals = plan.totals.map((total) => `${alias(file, total.account)}${buildTrades([file]).some((trade) => trade.account === total.account && trade.leader) ? ' (leader)' : ''}: ${total.trades} trades ${money(total.grossCents)} before fees, ${total.wins} W ${total.losses} L`)
    const all = plan.totals.reduce((sum, total) => sum + (total.grossCents ?? 0), 0)
    console.log(['Leader trades in time order (UTC):', ...lines, '', ...totals, `all accounts: ${money(all)}`, '', ...plan.warnings].join('\n'))

    // Importing the same file again changes nothing.
    const stored = plan.entries.map((item, index) => ({ id: `e${index}`, revision: 1, createdAt: 1, updatedAt: 1, deletedAt: null, data: item.data }))
    const again = planImport([file], { entries: stored, config: { ...config, accounts } }, { now: 2, newId })
    expect(again.counts).toEqual({ new: 0, fills: 0, joins: 0, refresh: 0, same: 8 })
  })
})
