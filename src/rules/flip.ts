/** Where an element sat on screen. */
export interface Box { left: number; top: number; width: number; height: number }

export interface FlipPlan {
  /** Elements that stay, with how far each moved: it is put back by (dx, dy), then slides to its place. */
  moves: { id: string; dx: number; dy: number }[]
  /** Elements that left: they fade out where they were. */
  leave: string[]
  /** Elements that arrived: they fade in where they are. */
  enter: string[]
  /** How many changes past the cap simply snap. */
  snapped: number
}

/** About this many elements animate at once; past it the rest snap, so a big change stays smooth. */
export const FLIP_CAP = 60
/** Moves smaller than this are rounding, not movement. */
const STILL = 0.5

/**
 * What a layout change animates, keyed by id: the elements that stay and moved, those that left and those
 * that arrived. Moves come first, then leaving, then arriving, and the list stops at `cap`. With `swap`, an element
 * that would cross sideways leaves and arrives instead.
 */
export function flipPlan(before: Map<string, Box>, after: Map<string, Box>, cap = FLIP_CAP, swap = false): FlipPlan {
  const moves: FlipPlan['moves'] = []
  const enter: string[] = []
  const crossed = new Set<string>()
  for (const [id, now] of after) {
    const was = before.get(id)
    if (!was) { enter.push(id); continue }
    const dx = was.left - now.left
    const dy = was.top - now.top
    if (swap && Math.abs(dx) >= STILL) { crossed.add(id); enter.push(id); continue }
    if (Math.abs(dx) >= STILL || Math.abs(dy) >= STILL) moves.push({ id, dx, dy })
  }
  const leave = [...before.keys()].filter((id) => !after.has(id) || crossed.has(id))
  const total = moves.length + leave.length + enter.length
  let room = Math.max(cap, 0)
  const take = <T,>(list: T[]) => { const kept = list.slice(0, room); room -= kept.length; return kept }
  return { moves: take(moves), leave: take(leave), enter: take(enter), snapped: Math.max(total - cap, 0) }
}
