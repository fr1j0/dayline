type Point = [x: number, y: number]
type Side = 'T' | 'R' | 'B' | 'L'

/**
 * The lines a cell's corners call for, inside always on the left, by which corners are inside (top left 1, top right 2,
 * bottom right 4, bottom left 8). Two opposite corners (5, 10) depend on the cell's middle; see `linesOf`.
 */
const LINES: Record<number, [Side, Side][]> = {
  0: [], 1: [['L', 'T']], 2: [['T', 'R']], 3: [['L', 'R']], 4: [['R', 'B']], 6: [['T', 'B']], 7: [['L', 'B']],
  8: [['B', 'L']], 9: [['B', 'T']], 11: [['B', 'R']], 12: [['R', 'L']], 13: [['R', 'T']], 14: [['T', 'L']], 15: [],
}
function linesOf(corners: number, middleInside: boolean): [Side, Side][] {
  if (corners === 5) return middleInside ? [['R', 'T'], ['L', 'B']] : [['L', 'T'], ['R', 'B']]
  if (corners === 10) return middleInside ? [['T', 'L'], ['B', 'R']] : [['T', 'R'], ['B', 'L']]
  return LINES[corners]
}

/**
 * The closed outlines of where a field (row by row) is at least `level`, by marching squares, in the field's own cells:
 * 0 to cols - 1 across, 0 to rows - 1 down. A shape reaching the field's edge closes along it.
 */
export function contours(values: number[], cols: number, rows: number, level: number): Point[][] {
  const value = (x: number, y: number) => (x < 0 || y < 0 || x >= cols || y >= rows ? 0 : values[y * cols + x])
  const inX = (x: number) => Math.min(cols - 1, Math.max(0, x))
  const inY = (y: number) => Math.min(rows - 1, Math.max(0, y))
  // One ring of nothing around the field, folded onto its edge, so that every outline closes. Each crossing is named by
  // the grid line it cuts, which the cells on both sides share.
  const next = new Map<string, { to: string; at: Point }>()
  for (let y = -1; y < rows; y += 1) {
    for (let x = -1; x < cols; x += 1) {
      const [tl, tr, br, bl] = [value(x, y), value(x + 1, y), value(x + 1, y + 1), value(x, y + 1)]
      const corners = (tl >= level ? 1 : 0) + (tr >= level ? 2 : 0) + (br >= level ? 4 : 0) + (bl >= level ? 8 : 0)
      if (corners === 0 || corners === 15) continue
      const cut = (a: number, b: number) => (level - a) / (b - a)
      const crossing = (side: Side): { name: string; at: Point } => {
        if (side === 'T') return { name: `h${x},${y}`, at: [inX(x + cut(tl, tr)), inY(y)] }
        if (side === 'B') return { name: `h${x},${y + 1}`, at: [inX(x + cut(bl, br)), inY(y + 1)] }
        if (side === 'L') return { name: `v${x},${y}`, at: [inX(x), inY(y + cut(tl, bl))] }
        return { name: `v${x + 1},${y}`, at: [inX(x + 1), inY(y + cut(tr, br))] }
      }
      for (const [a, b] of linesOf(corners, (tl + tr + br + bl) / 4 >= level)) {
        const from = crossing(a)
        next.set(from.name, { to: crossing(b).name, at: from.at })
      }
    }
  }
  const outlines: Point[][] = []
  while (next.size > 0) {
    const outline: Point[] = []
    let name = next.keys().next().value!
    for (let step = next.get(name); step; step = next.get(name)) {
      outline.push(step.at)
      next.delete(name)
      name = step.to
    }
    outlines.push(outline)
  }
  return outlines
}
