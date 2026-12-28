/** The same small piece of work every time, of the kind the app does: words, numbers, a table, a record there and back. */
function work(): number {
  let sum = 0
  for (let i = 10; i < 70; i++) {
    const text = `${i}: long MES 69${i}.25, stopped at 69${i}.75; then short again, out for ${i} ticks and done`
    const seen = new Map(text.toLowerCase().split(/[^a-z0-9.]+/).map((word, at) => [word, at]))
    sum += [...seen.keys()].sort().join(' ').replace(/\b\d+(?:\.\d+)?\b/g, (n) => String(Number(n) + 1)).length
    sum += Object.keys(JSON.parse(JSON.stringify(Object.fromEntries(seen))) as object).length
  }
  return sum
}

/** How long that takes 100 times over on the PC the limits in these tests were set on. */
const ON_THE_PC_MS = 45

/**
 * `ms` on that PC, for this machine and this moment: never less, and more where the same work takes longer. GitHub's
 * machines are shared, and one takes five times as long as another on the same day. Ask right after what was timed.
 */
export function within(ms: number): number {
  let sum = work() + work() + work()
  const from = performance.now()
  for (let i = 0; i < 100; i++) sum += work()
  const took = performance.now() - from
  return sum > 0 ? ms * Math.max(1, took / ON_THE_PC_MS) : ms
}
