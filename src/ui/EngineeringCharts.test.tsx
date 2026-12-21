import { afterEach, describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import type { AgeBucket, WeekBar } from '../rules/engineering'
import { CycleChart } from './CycleViews'
import { AgeChart, StripSplit, StripWeeks, WeeksChart } from './EngineeringCharts'

const WEEKS: WeekBar[] = ['W47', 'W48', 'W49', 'W50', 'now'].map((label, i) => ({
  label, start: `2026-11-${16 + i}`, pulls: [2, 3, 1, 2, 2][i], issues: [2, 3, 4, 3, 5][i], now: i === 4,
}))
const num = (el: Element, name: string) => Number(el.getAttribute(name))
/** The drawing's size, from its viewBox. */
const size = (svg: Element) => svg.getAttribute('viewBox')!.split(' ').slice(2).map(Number)
const texts = (c: Element, sel: string) => [...c.querySelectorAll(sel)].map((t) => t.textContent)

describe('a chart in the height its panel leaves it', () => {
  afterEach(() => { vi.restoreAllMocks() })
  const HOUR = 3_600_000
  const cycle = { dots: [0, 1, 3, 3].map((week, i) => ({ week, ms: (i + 1) * 5 * HOUR, url: `https://github.com/acme/app/pull/${i}` })), weeks: [5 * HOUR, 10 * HOUR, null, 17 * HOUR, null] }
  const buckets = ['<1d', '1–3d', '3–7d', '7–14d', '14d+'].map((label, i) => ({ label, pulls: 3, issues: 10 - i, stale: i > 2 }) as AgeBucket)
  const drawn = {
    age: <AgeChart buckets={buckets} />, weeks: <WeeksChart weeks={WEEKS} />,
    grid: <CycleChart cycle={cycle} weeks={WEEKS} view="grid" />, map: <CycleChart cycle={cycle} weeks={WEEKS} view="map" />,
  }
  it.each(Object.keys(drawn) as (keyof typeof drawn)[])('is drawn anew, filling it, its lettering inside and lines of it apart (%s)', (kind) => {
    for (const height of [96, 140, 264]) {
      vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(500)
      vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(height)
      const { container, unmount } = render(drawn[kind])
      expect(size(container.querySelector('svg')!)).toEqual([500, height])
      const ys = (sel: string) => [...container.querySelectorAll(sel)].map((t) => num(t, 'y')).sort((a, b) => a - b)
      expect(ys('text')[0]).toBeGreaterThanOrEqual(10)
      expect(Math.max(...ys('text'))).toBe(height - 4)
      // Lines of 11px lettering, one under the other.
      for (const sel of ['.mt-scale', '.mt-row:not(.mt-over)']) ys(sel).forEach((y, i, all) => { if (i > 0) expect(y - all[i - 1]).toBeGreaterThanOrEqual(13) })
      for (const r of container.querySelectorAll('rect')) {
        expect(num(r, 'height')).toBeGreaterThan(0)
        expect(num(r, 'y') + num(r, 'height')).toBeLessThanOrEqual(height - 16)
      }
      unmount()
    }
  })

  it('keeps its hidden table in a box that clips it, since a table takes no height', () => {
    const { container } = render(<>{drawn.age}{drawn.weeks}{drawn.grid}</>)
    const tables = [...container.querySelectorAll('table')]
    expect(tables).toHaveLength(3)
    for (const t of tables) {
      expect(t).not.toHaveClass('vh')
      expect(t.parentElement).toHaveClass('vh')
      expect(t.closest('[aria-hidden]')).toBeNull()
    }
  })
})

describe('AgeChart', () => {
  const buckets: AgeBucket[] = [
    { label: '<1d', pulls: 1, issues: 0, stale: false }, { label: '1–3d', pulls: 1, issues: 1, stale: false },
    { label: '3–7d', pulls: 0, issues: 0, stale: false }, { label: '7–14d', pulls: 0, issues: 1, stale: true },
    { label: '14d+', pulls: 2, issues: 0, stale: true },
  ]
  it('puts 7–14d and 14d+ on a stale area, in the two kinds\' own colours, totals above', () => {
    const { container } = render(<AgeChart buckets={buckets} />)
    expect(texts(container, '.mt-tick.stale')).toEqual(['7–14d', '14d+'])
    expect([...container.querySelectorAll('rect')].map((r) => r.getAttribute('class'))).toEqual(['mt-stale', 'pr', 'pr', 'issue', 'issue', 'pr'])
    expect(texts(container, '.mt-total')).toEqual(['1', '2', '0', '1', '2'])
    // The area starts before the first stale bar and ends with the scale.
    const [area, , , , firstStale] = [...container.querySelectorAll('rect')]
    expect(num(area, 'x')).toBeLessThan(num(firstStale, 'x'))
    expect(num(area, 'x') + num(area, 'width')).toBe(size(container.querySelector('svg')!)[0] - 16)
    expect(container.querySelector('.mt-mark.stale')).toHaveTextContent('stale')
    const table = screen.getByRole('table', { name: 'Open work by age' })
    expect(within(table).getByRole('row', { name: '1–3d 1 1' })).toBeInTheDocument()
  })

  it('says so when nothing is open', () => {
    render(<AgeChart buckets={buckets.map((b) => ({ ...b, pulls: 0, issues: 0 }))} />)
    expect(screen.getByText('Nothing open on you')).toBeInTheDocument()
  })
})

describe('WeeksChart', () => {
  it('stacks each week with its total on top, this week named "so far", the scale in whole numbers', () => {
    const { container } = render(<WeeksChart weeks={WEEKS} />)
    expect(texts(container, '.mt-total')).toEqual(['4', '6', '5', '5', '7'])
    expect(texts(container, '.mt-tick')).toEqual(['W47', 'W48', 'W49', 'W50', 'so far'])
    expect(texts(container, '.mt-scale')).toEqual(['0', '2', '4', '6', '8'])
    expect(container.textContent).not.toMatch(/usual/)
    expect(within(screen.getByRole('table', { name: 'Finished per week' })).getByRole('row', { name: 'This week so far 2 5' })).toBeInTheDocument()
  })

  it('never draws a bar of negative height, however tall its neighbour', () => {
    const { container } = render(<WeeksChart weeks={WEEKS.map((w, i) => ({ ...w, pulls: i === 0 ? 400 : 1 }))} />)
    for (const r of container.querySelectorAll('rect')) expect(num(r, 'height')).toBeGreaterThan(0)
  })

  it('says so when nothing was finished', () => {
    render(<WeeksChart weeks={WEEKS.map((w) => ({ ...w, pulls: 0, issues: 0 }))} />)
    expect(screen.getByText('Nothing finished in the last 5 weeks')).toBeInTheDocument()
  })
})

describe('StripWeeks', () => {
  const values = (full: string[]) => full.map((f, i) => ({ value: f === '–' ? 0 : i + 1, full: f, short: f.split(' ')[0] }))
  it('letters five bars with their value and week, the shown one marked, a week of nothing a stub', () => {
    const { container } = render(<StripWeeks title="Review time" weeks={WEEKS} values={values(['4h', '–', '5h 10m', '7h 40m', '–'])} shown={3} />)
    expect(texts(container, '.mt-week-v')).toEqual(['4h', '–', '5h 10m', '7h 40m', '–'])
    expect(texts(container, '.mt-week-l')).toEqual(['W47', 'W48', 'W49', 'W50', 'now'])
    expect(texts(container, '.shown text')).toEqual(['7h 40m', 'W50'])
    const heights = [...container.querySelectorAll('rect')].map((r) => num(r, 'height'))
    expect([heights[1], heights[4]]).toEqual([2, 2])
    expect(Math.max(...heights)).toBe(heights[3])
    const table = within(screen.getByRole('table', { name: 'Review time per week' }))
    expect(table.getByRole('row', { name: 'W50 7h 40m' })).toBeInTheDocument()
    expect(table.getByRole('row', { name: 'This week none' })).toBeInTheDocument()
  })

  it('shortens every value to its largest unit when five full ones do not fit', () => {
    const long = '12345678901d 12h'
    const { container } = render(<StripWeeks title="Review time" weeks={WEEKS} values={values(['4h 5m', long, '3h', '–', '9m'])} shown={4} />)
    expect(texts(container, '.mt-week-v')).toEqual(['4h', '12345678901d', '3h', '–', '9m'])
    expect(screen.getByRole('row', { name: `W48 ${long}` })).toBeInTheDocument()
  })
})

describe('StripSplit', () => {
  it('splits the open work in active and stale, each in proportion, and says both', () => {
    const { container } = render(<StripSplit active={3} stale={1} />)
    const [active, stale] = [...container.querySelectorAll('rect')]
    expect(num(active, 'width') / num(stale, 'width')).toBeCloseTo(3, 1)
    expect(stale).toHaveClass('mt-week-stale')
    expect(container.querySelector('text')).toHaveTextContent('3 active')
    expect(screen.getByText('3 active, 1 stale')).toBeInTheDocument()
  })

  it('draws one part when all of it is active, or stale', () => {
    const { container, rerender } = render(<StripSplit active={2} stale={0} />)
    expect([...container.querySelectorAll('rect')].map((r) => r.getAttribute('class'))).toEqual(['mt-week'])
    rerender(<StripSplit active={0} stale={2} />)
    expect([...container.querySelectorAll('rect')].map((r) => r.getAttribute('class'))).toEqual(['mt-week-stale'])
  })
})
