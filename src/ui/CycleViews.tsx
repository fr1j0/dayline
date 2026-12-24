import { useMemo } from 'react'
import { alongAxis, cycleField, downWeeks, LEVELS, type CycleField } from '../rules/cycleMap'
import { CYCLE_BUCKETS, cycleGrid, formatDuration, shareStep, type EngineeringMetrics, type WeekBar } from '../rules/engineering'
import { contours } from './contours'
import { Chart, weekLabel } from './EngineeringCharts'
import { useMarks } from './useChanges'

/** How the cycle times are drawn: counts per week and time bucket, or a map of where they cluster. */
export type CycleView = 'grid' | 'map'
type Cycle = Pick<EngineeringMetrics['cycle'], 'dots' | 'weeks'>

/** Both views fill this box, so switching moves nothing. */
export const CYCLE_HEIGHT = 190
const LEFT = 44
const EDGE = 16

const MIN = 60_000
const HOUR = 60 * MIN
const DAY = 24 * HOUR
/** The time axis' marks: the first list, then the second where there is still room. */
const MARKS = [[MIN, 15 * MIN, HOUR, 4 * HOUR, DAY, 4 * DAY, 16 * DAY, 60 * DAY, 240 * DAY, 960 * DAY, 3840 * DAY], [5 * MIN, 12 * HOUR, 2 * DAY, 8 * DAY, 30 * DAY]]
const MARK_ROOM = 44

/** The line over the chart: what it shows, and the scale from few to most, one for both views. */
export function CycleLegend({ view }: { view: CycleView }) {
  return (
    <div className="mt-legend mt-cycle-l" aria-hidden="true">
      <span>{view === 'grid' ? 'PRs merged, shaded by share of the week' : 'where your merges cluster'}</span>
      {view === 'map' && <span><i className="median" />week's median</span>}
      <span className="mt-shades">few {[1, 2, 3, 4, 5].map((n) => <i key={n} className={`heat${n}`} />)} most</span>
    </div>
  )
}

/** A cell of the grid, by its week and time bucket. */
const cellKey = (w: WeekBar, bucket: number) => `${w.start} ${bucket}`
/** Every cell of the grid and its count, to tell which changed. */
export const cycleCells = (dots: Cycle['dots'], weeks: WeekBar[]) => Object.fromEntries(
  cycleGrid(dots).flatMap((row, r) => row.map((n, c) => [cellKey(weeks[r], c), n])))

function Grid({ width, height, counts, weeks }: { width: number; height: number; counts: number[][]; weeks: WeekBar[] }) {
  const marks = useMarks()
  const top = 2
  const tall = (height - top - 20) / weeks.length
  const gap = tall < 20 ? 2 : 3
  const wide = (width - EDGE - LEFT + gap) / CYCLE_BUCKETS.length
  const middle = (c: number) => LEFT + (c + 0.5) * wide - gap / 2
  return (
    <>
      {weeks.map((w, r) => {
        const total = counts[r].reduce((a, b) => a + b, 0)
        const y = top + r * tall
        return (
          <g key={w.start}>
            <text className={w.now ? 'mt-row now' : 'mt-row'} x={LEFT - 8} y={y + tall / 2 + 4} textAnchor="end">{w.label}</text>
            {counts[r].map((n, c) => (
              <g key={CYCLE_BUCKETS[c].label} className={n > 0 ? `mt-heat heat${shareStep(n / total)}` : 'mt-heat'}>
                <rect x={LEFT + c * wide} y={y + gap / 2} width={wide - gap} height={tall - gap} rx={4} className={marks.has(cellKey(w, c)) ? 'mt-hit' : undefined} />
                {n > 0 && <text x={middle(c)} y={y + tall / 2 + 4} textAnchor="middle">{n}</text>}
              </g>
            ))}
          </g>
        )
      })}
      {CYCLE_BUCKETS.map((b, c) => (
        <text key={b.label} className="mt-tick" x={middle(c)} y={height - 4} textAnchor="middle">{b.label}</text>
      ))}
    </>
  )
}

function CycleMap({ width, height, field, medians, weeks }: { width: number; height: number; field: CycleField; medians: Cycle['weeks']; weeks: WeekBar[] }) {
  const [right, top, bottom] = [width - EDGE, 0, height - 19]
  // The outlines are the field's; only where they land follows the width.
  const outlines = useMemo(() => LEVELS.map((level) => contours(field.values, field.cols, field.rows, level)), [field])
  const across = (share: number) => LEFT + share * (right - LEFT)
  const down = (share: number) => top + share * (bottom - top)
  const x = (ms: number) => across(alongAxis(field, ms))
  const path = (shape: (typeof outlines)[number]) => shape.map((outline) => `M${outline.map(([c, r]) => (
    `${across(c / (field.cols - 1)).toFixed(1)} ${down(r / (field.rows - 1)).toFixed(1)}`)).join('L')}Z`).join('')
  const marks: number[] = []
  for (const list of MARKS) {
    for (const ms of list) {
      // A mark at the very start sits on it, whatever rounding does.
      const share = alongAxis(field, ms)
      if (share > -1e-9 && share < 1 && marks.every((m) => Math.abs(x(m) - x(ms)) >= MARK_ROOM)) marks.push(ms)
    }
  }
  return (
    <>
      {outlines.map((shape, i) => <path key={LEVELS[i]} className={`mt-band heat${i + 1}`} d={path(shape)} fillRule="evenodd" />)}
      {marks.map((ms) => (
        <g key={ms}>
          <line className="mt-map-line" x1={x(ms)} x2={x(ms)} y1={top} y2={bottom} />
          <text className="mt-tick" x={x(ms)} y={height - 4} textAnchor="middle">{formatDuration(ms)}</text>
        </g>
      ))}
      {weeks.map((w, i) => {
        const y = down(downWeeks(i))
        const median = medians[i]
        // A median's mark stays inside its week.
        const reach = Math.min(12, (down(downWeeks(1)) - down(downWeeks(0))) * 0.34)
        return (
          <g key={w.start}>
            <text className={w.now ? 'mt-row now' : 'mt-row'} x={LEFT - 8} y={y + 4} textAnchor="end">{w.label}</text>
            {median !== null && <line className="mt-median" x1={x(median)} x2={x(median)} y1={y - reach} y2={y + reach} />}
            {median === null && w.now && <text className="mt-row mt-over" x={LEFT + 8} y={y + 4}>none merged yet</text>}
          </g>
        )
      })}
    </>
  )
}

/** Your merged pull requests by how long each took, a row per week: counted in a grid, or drawn as a map. */
export function CycleChart({ cycle, weeks, view }: { cycle: Cycle; weeks: WeekBar[]; view: CycleView }) {
  const counts = useMemo(() => cycleGrid(cycle.dots), [cycle.dots])
  const field = useMemo(() => (view === 'map' ? cycleField(cycle.dots) : null), [cycle.dots, view])
  if (cycle.dots.length === 0) return <p className="mt-none">No pull requests merged in the last 5 weeks</p>
  return (
    <Chart
      height={CYCLE_HEIGHT}
      draw={(width, height) => (field
        ? <CycleMap width={width} height={height} field={field} medians={cycle.weeks} weeks={weeks} />
        : <Grid width={width} height={height} counts={counts} weeks={weeks} />)}
      values={(
        <table>
          <caption>Cycle time per merged PR</caption>
          <thead><tr><th scope="col">Week</th>{CYCLE_BUCKETS.map((b) => <th key={b.label} scope="col">{b.label}</th>)}</tr></thead>
          <tbody>{weeks.map((w, r) => <tr key={w.start}><th scope="row">{weekLabel(w)}</th>{counts[r].map((n, c) => <td key={CYCLE_BUCKETS[c].label}>{n}</td>)}</tr>)}</tbody>
        </table>
      )}
    />
  )
}
