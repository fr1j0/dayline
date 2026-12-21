import { describe, expect, it } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import { formatDuration, median, type CycleDot, type WeekBar } from '../rules/engineering'
import { CycleChart, CycleLegend, type CycleView } from './CycleViews'

const MIN = 60_000
const HOUR = 60 * MIN
const DAY = 24 * HOUR
const WEEKS: WeekBar[] = ['W47', 'W48', 'W49', 'W50', 'now'].map((label, i) => ({ label, start: `2026-11-${16 + i}`, pulls: 0, issues: 0, now: i === 4 }))
const dot = (week: number, ms: number, n = 0): CycleDot => ({ week, ms, url: `https://github.com/acme/app/pull/${week}-${ms}-${n}` })
const chart = (dots: CycleDot[], view: CycleView) => (
  <CycleChart cycle={{ dots, weeks: WEEKS.map((_, w) => median(dots.filter((d) => d.week === w).map((d) => d.ms))) }} weeks={WEEKS} view={view} />
)
const num = (el: Element, name: string) => Number(el.getAttribute(name))
const size = (c: Element) => c.querySelector('svg')!.getAttribute('viewBox')!.split(' ').slice(2).map(Number)
const texts = (c: Element, sel: string) => [...c.querySelectorAll(sel)].map((t) => t.textContent)
const DOTS = [
  ...Array.from({ length: 9 }, (_, i) => dot(3, 10 * MIN, i)), dot(3, 2 * DAY), dot(0, 5 * HOUR), dot(1, 9 * DAY),
]

describe('CycleChart as a grid', () => {
  it('has five weeks by eight buckets, each count on the shade of its share of the week', () => {
    const { container } = render(chart(DOTS, 'grid'))
    expect(texts(container, '.mt-row')).toEqual(['W47', 'W48', 'W49', 'W50', 'now'])
    expect(texts(container, '.mt-tick')).toEqual(['<15m', '15m–1h', '1–4h', '4–12h', '12h–1d', '1–3d', '3–7d', '7d+'])
    const cells = [...container.querySelectorAll('.mt-heat')]
    expect(cells).toHaveLength(40)
    const filled = cells.filter((c) => c.textContent !== '')
    expect(filled.map((c) => [c.textContent, c.getAttribute('class')])).toEqual([
      ['1', 'mt-heat heat5'], ['1', 'mt-heat heat5'], ['9', 'mt-heat heat5'], ['1', 'mt-heat heat2'],
    ])
    expect(cells.filter((c) => c.getAttribute('class') === 'mt-heat')).toHaveLength(36)
  })
})

describe('CycleChart as a map', () => {
  it('draws bands inside the box, a median for each week that has one, and says this week has none', () => {
    const { container } = render(chart(DOTS, 'map'))
    const [w, h] = size(container)
    const bands = [...container.querySelectorAll('path.mt-band')]
    expect(bands.map((b) => b.getAttribute('class'))).toEqual([1, 2, 3, 4, 5].map((n) => `mt-band heat${n}`))
    for (const band of bands) {
      const points = [...band.getAttribute('d')!.matchAll(/(-?[\d.]+) (-?[\d.]+)/g)].map((m) => [Number(m[1]), Number(m[2])])
      expect(points.length).toBeGreaterThan(3)
      for (const [x, y] of points) expect(x >= 44 && x <= w - 16 && y >= 0 && y < h).toBe(true)
    }
    expect(container.querySelectorAll('.mt-median')).toHaveLength(3)
    expect(container.querySelector('.mt-over')).toHaveTextContent('none merged yet')
    expect(container.textContent).not.toMatch(/NaN/)
  })

  it('keeps its time marks apart, with at least two, however wide or narrow the data', () => {
    for (const times of [[0], [2 * HOUR, 2 * HOUR], [MIN, 60 * DAY], [30 * MIN, 45 * MIN], [3000 * DAY], [20 * HOUR, 30 * DAY]]) {
      const { container, unmount } = render(chart(times.map((ms, i) => dot(4, ms, i)), 'map'))
      const xs = [...container.querySelectorAll('.mt-tick')].map((t) => num(t, 'x')).sort((a, b) => a - b)
      expect(xs.length, times.map(formatDuration).join()).toBeGreaterThanOrEqual(2)
      for (let i = 1; i < xs.length; i += 1) expect(xs[i] - xs[i - 1]).toBeGreaterThanOrEqual(44)
      expect(container.querySelector('.mt-over')).toBeNull()
      unmount()
    }
  })
})

describe('CycleChart', () => {
  it('fills the same box and has the same hidden table in both views', () => {
    const { container, rerender } = render(chart(DOTS, 'grid'))
    const table = () => within(screen.getByRole('table', { name: 'Cycle time per merged PR' }))
    const [box, html] = [size(container), container.querySelector('table')!.outerHTML]
    expect(table().getByRole('row', { name: 'W50 9 0 0 0 0 1 0 0' })).toBeInTheDocument()
    expect(table().getByRole('row', { name: 'This week 0 0 0 0 0 0 0 0' })).toBeInTheDocument()
    rerender(chart(DOTS, 'map'))
    expect(size(container)).toEqual(box)
    expect(container.querySelector('table')!.outerHTML).toBe(html)
  })

  it.each(['grid', 'map'] as const)('says so when nothing merged (%s)', (view) => {
    const { container } = render(chart([], view))
    expect(screen.getByText('No pull requests merged in the last 5 weeks')).toBeInTheDocument()
    expect(container.querySelector('svg')).toBeNull()
  })

  it('has one scale for both views', () => {
    const { container, rerender } = render(<CycleLegend view="grid" />)
    const scale = () => container.querySelector('.mt-shades')!.outerHTML
    const grid = scale()
    expect([...container.querySelectorAll('.mt-shades i')].map((i) => i.className)).toEqual(['heat1', 'heat2', 'heat3', 'heat4', 'heat5'])
    rerender(<CycleLegend view="map" />)
    expect(scale()).toBe(grid)
  })

  it('captions each view', () => {
    const { container, rerender } = render(<CycleLegend view="grid" />)
    expect(container).toHaveTextContent('PRs merged, shaded by share of the weekfew most')
    rerender(<CycleLegend view="map" />)
    expect(container).toHaveTextContent("where your merges clusterweek's medianfew most")
  })
})
