import { describe, expect, it } from 'vitest'
import { alongAxis, cycleField, downWeeks, LEVELS, type CycleField } from './cycleMap'

const MIN = 60_000
const HOUR = 60 * MIN
const DAY = 24 * HOUR
const many = (week: number, times: number[]) => times.map((ms) => ({ week, ms }))
/** Times spread evenly over log time. */
const spread = (n: number, from: number, to: number) => Array.from({ length: n }, (_, i) => from * (to / from) ** (n === 1 ? 0 : i / (n - 1)))
const rowOf = (f: CycleField, week: number) => Math.round(downWeeks(week) * (f.rows - 1))
const peakOf = (f: CycleField, week: number) => Math.max(...f.values.slice(rowOf(f, week) * f.cols, (rowOf(f, week) + 1) * f.cols))
const edges = (f: CycleField) => f.values.filter((_, i) => i % f.cols === 0 || i % f.cols === f.cols - 1 || i < f.cols || i >= f.cols * (f.rows - 1))

describe('cycleField', () => {
  it('is nothing without merges', () => {
    expect(cycleField([])).toBeNull()
  })

  it('is one round hill for one pull request, on its week and its time, closed on every side', () => {
    const f = cycleField(many(2, [3 * HOUR]))!
    const top = f.values.indexOf(1)
    expect(Math.abs(Math.floor(top / f.cols) - rowOf(f, 2))).toBeLessThanOrEqual(1)
    expect(Math.abs((top % f.cols) / (f.cols - 1) - alongAxis(f, 3 * HOUR))).toBeLessThan(0.01)
    expect(Math.max(...edges(f))).toBeLessThan(0.05)
  })

  it('takes pull requests that all took the same time', () => {
    const f = cycleField(many(4, Array(20).fill(HOUR)))!
    expect(f.to).toBeGreaterThan(f.from)
    expect(f.values.every((v) => v >= 0 && v <= 1)).toBe(true)
    expect(peakOf(f, 4)).toBeGreaterThan(0.95)
  })

  it('weighs a week by the square root of its count against the busiest', () => {
    // Two weeks of one shape, 4 against 100, far enough apart not to blend: their peaks stand as 2 to 10.
    const f = cycleField([...many(0, Array(4).fill(HOUR)), ...many(4, Array(100).fill(HOUR))])!
    expect(peakOf(f, 0) / peakOf(f, 4)).toBeCloseTo(0.2, 1)
  })

  it("keeps a quiet week's peak below a busy week's", () => {
    const f = cycleField([...many(1, spread(4, HOUR, DAY)), ...many(4, spread(143, 5 * MIN, 4 * DAY))])!
    expect(peakOf(f, 1)).toBeGreaterThan(0.05)
    expect(peakOf(f, 1)).toBeLessThan(peakOf(f, 4))
  })

  it("keeps a quiet week's tight cluster below a busy week spread evenly, next to it or not", () => {
    for (const quiet of [0, 3]) {
      const f = cycleField([...many(quiet, Array(4).fill(DAY)), ...many(4, spread(143, MIN, 100 * HOUR))])!
      // At most √(4 / 143) of the busy week's, and a little of a neighbour's own height blended in.
      expect(peakOf(f, quiet) / peakOf(f, 4)).toBeLessThan(0.21)
      expect(peakOf(f, 4)).toBeGreaterThan(0.95)
    }
  })

  it('holds a week as busy as the busiest to no other week', () => {
    const f = cycleField([...many(0, Array(20).fill(DAY)), ...many(4, spread(20, MIN, 100 * HOUR))])!
    expect(peakOf(f, 0)).toBeGreaterThan(0.95)
  })

  it('shows every merge in at least the faintest band: one alone in its week, and one far from the rest of a busy week', () => {
    const at = (f: CycleField, week: number, ms: number) => f.values[rowOf(f, week) * f.cols + Math.round(alongAxis(f, ms) * (f.cols - 1))]
    for (const busy of [spread(143, MIN, 100 * HOUR), Array<number>(143).fill(HOUR), Array<number>(900).fill(HOUR)]) {
      const f = cycleField([...many(1, [2 * HOUR]), ...many(4, [...busy, 40 * DAY])])!
      expect(at(f, 1, 2 * HOUR)).toBeGreaterThan(LEVELS[0])
      expect(at(f, 4, 40 * DAY)).toBeGreaterThan(LEVELS[0])
      expect(at(f, 1, 2 * HOUR)).toBeLessThan(0.15)
    }
  })

  it('leaves room for the shapes at both ends, but never starts under a minute', () => {
    const wide = cycleField([...many(0, spread(30, 10 * MIN, 60 * DAY)), ...many(4, spread(30, 10 * MIN, 60 * DAY))])!
    expect(Math.max(...edges(wide))).toBeLessThan(0.05)
    const fast = cycleField(many(3, [0, 20_000, 2 * MIN, 5 * HOUR]))!
    expect(fast.from).toBe(Math.log(MIN))
    expect(alongAxis(fast, 0)).toBe(0)
    expect(alongAxis(fast, 5 * HOUR)).toBeLessThan(0.95)
  })
})
