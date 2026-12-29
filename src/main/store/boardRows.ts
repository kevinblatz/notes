/**
 * The places of the board's rows in the notes file (`board_rows.position`): any whole numbers, read
 * back smallest first. Rows are numbered with room between them, so a note moved on a board of
 * thousands is one row written, not the whole board.
 */

/** The room between two rows when they are all numbered. A row put between the same two again and again halves it each time. */
export const ROOM = 2 ** 20

/** Which of these numbers can stay so that all that stay go up: as many as possible. A missing one never stays. */
function staying(numbers: ReadonlyArray<number | undefined>): boolean[] {
  // The longest rising run: `ends[n]` is where the run of n + 1 numbers with the smallest end ends.
  const ends: number[] = []
  const before: number[] = []
  numbers.forEach((number, i) => {
    if (number === undefined) return
    let low = 0
    let high = ends.length
    while (low < high) {
      const middle = (low + high) >> 1
      if (numbers[ends[middle]!]! < number) low = middle + 1
      else high = middle
    }
    before[i] = low > 0 ? ends[low - 1]! : -1
    ends[low] = i
  })
  const stays = numbers.map(() => false)
  for (let i = ends.at(-1) ?? -1; i >= 0; i = before[i]!) stays[i] = true
  return stays
}

/**
 * The places to write so that the rows read back in `order`: only of those that moved or are new.
 * The others keep the place they have in `stored`; one that moved gets a place between its new
 * neighbours. Where no room is left between them (and on a board an older version numbered 0, 1,
 * 2, ...), all are numbered anew.
 */
export function placesToWrite(order: readonly string[], stored: ReadonlyMap<string, number>): Map<string, number> {
  const stays = staying(order.map((id) => stored.get(id)))
  const places = new Map<string, number>()
  for (let from = 0; from < order.length; from++) {
    if (stays[from]) continue
    let to = from
    while (to < order.length && !stays[to]) to++
    const count = to - from
    const above = from > 0 ? stored.get(order[from - 1]!)! : null
    const below = to < order.length ? stored.get(order[to]!)! : null
    if (above !== null && below !== null && below - above <= count) return new Map(order.map((id, i) => [id, i * ROOM]))
    for (let i = 0; i < count; i++) {
      const place = above !== null && below !== null ? above + Math.floor(((below - above) * (i + 1)) / (count + 1)) : below !== null ? below - ROOM * (count - i) : (above ?? -ROOM) + ROOM * (i + 1)
      places.set(order[from + i]!, place)
    }
    from = to
  }
  return places
}
