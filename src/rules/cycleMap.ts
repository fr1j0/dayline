import { WEEKS, type CycleDot } from './engineering'

const MIN = 60_000
/** Nothing is drawn faster than this: quicker merges count as it. */
const FASTEST = MIN
/** How far one pull request spreads, as a share of the axis, and the room kept past the data, in spreads: beyond it a shape has faded out. */
const SPREAD = 0.03
const ROOM = 3
/** The least the axis covers, as a ratio of its ends, so that a few alike times still sit on a readable scale. */
const LEAST = Math.log(16)
/** How far a week spreads into its neighbours, as a share of a week's height. */
const WEEK_SPREAD = 0.36
/** The room above the first week and below the last, as a share of a week's height, for their shapes to close in. */
export const WEEK_MARGIN = 0.4

/** Where each band of the map starts, faintest first, as a share of the field's highest: one for each shade of the scale. */
export const LEVELS = [0.05, 0.17, 0.33, 0.52, 0.74]
/** The least any merge stands at, as a share of the busiest week's peak: inside the faintest band, so none goes unseen. */
const LEAST_SEEN = 0.07

/** The spread of merges over log time and the five weeks: `values`, row by row from the oldest week, 0 to 1 at its highest. */
export interface CycleField { from: number; to: number; cols: number; rows: number; values: number[] }

/** The log-time axis for these durations, with room on each side; it never starts under a minute. */
function axis(times: number[]): { from: number; to: number } {
  const logs = times.map((ms) => Math.log(Math.max(FASTEST, ms)))
  const [low, high, floor] = [logs.reduce((a, b) => Math.min(a, b)), logs.reduce((a, b) => Math.max(a, b)), Math.log(FASTEST)]
  const room = ROOM * SPREAD
  const span = Math.max(LEAST, (high - low) / (1 - 2 * room))
  const from = (low + high - span) / 2
  if (from >= floor) return { from, to: from + span }
  return { from: floor, to: floor + Math.max(LEAST, (high - floor) / (1 - room)) }
}

/** Where a duration sits on the field's axis: 0 at its start, 1 at its end. */
export const alongAxis = (f: Pick<CycleField, 'from' | 'to'>, ms: number) => (Math.log(Math.max(FASTEST, ms)) - f.from) / (f.to - f.from)

/** Where a week's middle sits down the field: 0 at the top, 1 at the bottom. */
export const downWeeks = (week: number) => (WEEK_MARGIN + week + 0.5) / (WEEKS + 2 * WEEK_MARGIN)

/**
 * How your merges are spread, as a field to draw contours of. Each week is the curve of its own shares, times the square
 * root of its count against the busiest week's, and never higher than that same root times the busiest week's peak: few
 * merges close together in a quiet week stay below many spread out in a busy one. A merge alone still shows, faintly.
 * The weeks then blend softly into each other. Null when nothing merged.
 */
export function cycleField(dots: Pick<CycleDot, 'week' | 'ms'>[], cols = 160, rows = 60): CycleField | null {
  if (dots.length === 0) return null
  const { from, to } = axis(dots.map((d) => d.ms))
  const weeks = Array.from({ length: WEEKS }, (_, w) => dots.filter((d) => d.week === w))
  const busiest = Math.max(...weeks.map((w) => w.length))
  const bell = (distance: number, spread: number) => Math.exp(-(distance ** 2) / (2 * spread ** 2))
  const hills = weeks.map((week) => week.map((d) => alongAxis({ from, to }, d.ms)))
    .map((at) => Array.from({ length: cols }, (_, i) => at.map((x) => bell(i / (cols - 1) - x, SPREAD))))
  const shares = hills.map((curve, w) => curve.map((at) => at.reduce((a, b) => a + b, 0) / Math.max(1, weeks[w].length)))
  const peaks = shares.map((curve) => Math.max(...curve))
  // Weeks equally busy share the higher peak, so neither holds the other down.
  const top = Math.max(...peaks.filter((_, w) => weeks[w].length === busiest))
  const curves = shares.map((curve, w) => {
    const weight = Math.sqrt(weeks[w].length / busiest) * Math.min(1, top / (peaks[w] || 1))
    return curve.map((share, i) => Math.max(weight * share, LEAST_SEEN * top * hills[w][i].reduce((a, b) => Math.max(a, b), 0)))
  })
  const height = WEEKS + 2 * WEEK_MARGIN
  const values: number[] = []
  for (let r = 0; r < rows; r += 1) {
    const near = weeks.map((_, w) => bell((r / (rows - 1) - downWeeks(w)) * height, WEEK_SPREAD))
    for (let i = 0; i < cols; i += 1) values.push(curves.reduce((sum, curve, w) => sum + curve[i] * near[w], 0))
  }
  const highest = values.reduce((a, b) => Math.max(a, b))
  return { from, to, cols, rows, values: values.map((v) => v / highest) }
}
