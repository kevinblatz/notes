/**
 * Equal spacing. The labels of a scale stand at one constant pixel spacing; other text in the
 * same column or row (a line's label, a date, a watchlist) does not. Given positions along one
 * axis, this finds the largest set that lies on one lattice, and says which step of the lattice
 * each member stands on (labels hidden behind a box leave gaps, which is fine).
 */

export interface Lattice {
  /** Position of step 0 (the first member) and the distance from one step to the next. */
  origin: number
  pitch: number
  /** Indexes into the positions given, ascending, and the step each stands on (the first is 0). */
  members: number[]
  steps: number[]
  /** The worst distance of a member from its place on the lattice. */
  worst: number
}

/** Least squares of position against step. */
function fitLine(steps: number[], at: number[]): { origin: number; pitch: number } {
  const n = steps.length
  let sk = 0
  let sp = 0
  let skk = 0
  let skp = 0
  for (let i = 0; i < n; i++) {
    sk += steps[i]!
    sp += at[i]!
    skk += steps[i]! * steps[i]!
    skp += steps[i]! * at[i]!
  }
  const pitch = (n * skp - sk * sp) / (n * skk - sk * sk)
  return { origin: (sp - pitch * sk) / n, pitch }
}

/**
 * The best lattice through `positions` (ascending). Every pair of neighbours (and next-but-one
 * neighbours) is tried as one step; the lattice then grows outwards one label at a time, the
 * spacing being fitted again after each, so a small error in the first pair does not add up.
 * `tolerance` is how far a label may stand from its place, in pixels.
 */
export function findLattice(positions: readonly number[], minPitch: number, tolerance: number, minMembers: number): Lattice | null {
  const n = positions.length
  let best: Lattice | null = null
  for (let i = 0; i < n - 1; i++) {
    for (let j = i + 1; j <= i + 2 && j < n; j++) {
      const seed = positions[j]! - positions[i]!
      if (seed < minPitch) continue
      let origin = positions[i]!
      let pitch = seed
      const members = [i, j]
      const steps = [0, 1]
      const at = [positions[i]!, positions[j]!]
      // Outwards from the pair, nearest first.
      let down = j + 1
      let up = i - 1
      while (down < n || up >= 0) {
        const takeDown = up < 0 || (down < n && positions[down]! - positions[j]! <= positions[i]! - positions[up]!)
        const m = takeDown ? down++ : up--
        const step = Math.round((positions[m]! - origin) / pitch)
        if (Math.abs(positions[m]! - (origin + step * pitch)) > tolerance || steps.includes(step)) continue
        members.push(m)
        steps.push(step)
        at.push(positions[m]!)
        ;({ origin, pitch } = fitLine(steps, at))
      }
      if (members.length < minMembers) continue
      let worst = 0
      for (let k = 0; k < members.length; k++) worst = Math.max(worst, Math.abs(at[k]! - (origin + steps[k]! * pitch)))
      if (worst > tolerance) continue
      if (best !== null && (members.length < best.members.length || (members.length === best.members.length && worst >= best.worst))) continue
      const order = members.map((_, k) => k).sort((a, b) => members[a]! - members[b]!)
      const first = steps[order[0]!]!
      best = { origin: origin + first * pitch, pitch, members: order.map(k => members[k]!), steps: order.map(k => steps[k]! - first), worst }
    }
  }
  return best
}

/** Position against step, fitted again over chosen members only. */
export function refit(positions: readonly number[], steps: readonly number[]): { origin: number; pitch: number; worst: number } {
  const { origin, pitch } = fitLine([...steps], [...positions])
  let worst = 0
  for (let i = 0; i < steps.length; i++) worst = Math.max(worst, Math.abs(positions[i]! - (origin + steps[i]! * pitch)))
  return { origin, pitch, worst }
}
