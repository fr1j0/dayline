import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import type { MetricsDay } from '../rules/metrics'
import { MetricsChart } from './MetricsChart'

// Monday 14 to Friday 18 December 2026; today is Wednesday 16.
const week = (values: number[], over: Partial<MetricsDay>[] = []): MetricsDay[] => values.map((v, i) => ({
  date: `2026-12-${14 + i}`, finished: v, reviews: 0, weekend: false, today: i === 2, future: i > 2, ...over[i],
}))
const chart = (days: MetricsDay[], hiddenWeekend = 0) => render(
  <MetricsChart title="Finished per day" days={days} value="finished" noun={() => 'finished'} hiddenWeekend={hiddenWeekend} />,
)
const past = (values: number[]) => week(values, values.map(() => ({ future: false })))

describe('MetricsChart', () => {
  it('names the peak in its heading, ties together, none when nothing yet', () => {
    const { unmount } = chart(past([2, 9, 9, 1, 0]))
    expect(screen.getByRole('heading', { name: 'Finished per day' }).closest('.mc-h')).toHaveTextContent('Peak Tue and Wed, 9')
    unmount()
    const { container } = chart(past([0, 0, 0, 0, 0]))
    expect(container).not.toHaveTextContent('Peak')
  })

  it('labels only the peak and today, keeping every value in place for focus and hover', () => {
    const { container } = chart(past([2, 9, 3, 1, 0]))
    const values = [...container.querySelectorAll('.mc-v')]
    expect(values.map((v) => v.textContent)).toEqual(['2', '9', '3', '1', '0'])
    expect(values.map((v) => v.classList.contains('on'))).toEqual([false, true, true, false, false])
  })

  it('names each day, and the days to come have no bar', () => {
    const { container } = chart(week([2, 9, 3, 0, 0]))
    const bars = screen.getAllByRole('img')
    expect(bars.map((b) => b.getAttribute('aria-label'))).toEqual([
      'Monday 14: 2 finished', 'Tuesday 15: 9 finished', 'Wednesday 16: 3 finished',
      'Thursday 17: still to come', 'Friday 18: still to come',
    ])
    expect(bars.slice(0, 3).every((b) => b.tabIndex === 0)).toBe(true)
    expect(container.querySelectorAll('.mc-fill')).toHaveLength(3)
  })

  it('hatches weekend bars', () => {
    const days = past([1, 2, 3, 4, 5]).map((d, i) => ({ ...d, weekend: i === 4 }))
    const { container } = chart(days)
    expect([...container.querySelectorAll('.mc-bar')].map((b) => b.classList.contains('wknd'))).toEqual([false, false, false, false, true])
  })

  it('says how much was done on a hidden weekend', () => {
    const { container } = chart(past([1, 0, 0, 0, 0]), 3)
    expect(container.querySelector('.mc-h')).toHaveTextContent('+3 on the weekend')
  })

  it('carries the numbers in a table for screen readers, and no tooltips', () => {
    const { container } = chart(past([2, 9, 3, 1, 0]))
    const rows = [...container.querySelectorAll('table.vh tbody tr')].map((r) => r.textContent)
    expect(rows).toEqual(['Monday 142', 'Tuesday 159', 'Wednesday 163', 'Thursday 171', 'Friday 180'])
    expect(container.querySelector('[title]')).toBeNull()
  })

  it('draws a quiet scale: zero, half and a round top above the peak', () => {
    const { container, unmount } = chart(past([2, 9, 3, 1, 0]))
    expect([...container.querySelectorAll('.mc-gl')].map((g) => g.textContent)).toEqual(['0', '5', '10'])
    unmount()
    const quiet = chart(past([0, 0, 0, 0, 0]))
    expect([...quiet.container.querySelectorAll('.mc-gl')].map((g) => g.textContent)).toEqual(['0'])
  })

  it('names the days under the bars with their dates, today in bold', () => {
    const { container } = chart(week([2, 9, 3, 0, 0]))
    expect([...container.querySelectorAll('.mc-d')].map((d) => d.textContent)).toEqual(['Mon 14', 'Tue 15', 'Wed 16', 'Thu 17', 'Fri 18'])
    expect(container.querySelector('.mc-slot.today .mc-d')).toHaveTextContent('Wed 16')
  })
})
