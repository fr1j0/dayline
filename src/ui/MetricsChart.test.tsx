import { describe, expect, it } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import type { MetricsDay } from '../rules/metrics'
import { MetricsChart } from './MetricsChart'

// Monday 14 to Friday 18 December 2026; today is Wednesday 16.
const week = (values: number[], over: Partial<MetricsDay>[] = []): MetricsDay[] => values.map((v, i) => ({
  date: `2026-12-${14 + i}`, finished: v, finishedPulls: v, finishedIssues: 0, reviews: 0, weekend: false, today: i === 2, future: i > 2, ...over[i],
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

  it('shows every day its number, the peak and today in bold', () => {
    const { container } = chart(past([2, 9, 3, 1, 0]))
    const values = [...container.querySelectorAll('.mc-v')]
    expect(values.map((v) => v.textContent)).toEqual(['2', '9', '3', '1', '0'])
    expect(values.map((v) => v.classList.contains('on'))).toEqual([false, true, true, false, false])
  })

  it('makes each past day a button named for what it holds; the days to come have no bar', () => {
    const { container } = chart(week([2, 9, 3, 0, 0]))
    expect(screen.getAllByRole('button').map((b) => b.getAttribute('aria-label'))).toEqual([
      'Monday 14: 2 finished', 'Tuesday 15: 9 finished', 'Wednesday 16: 3 finished',
    ])
    expect(screen.getAllByRole('img').map((b) => b.getAttribute('aria-label'))).toEqual(['Thursday 17: still to come', 'Friday 18: still to come'])
    expect(container.querySelectorAll('.mc-bar:not(.future)')).toHaveLength(3)
  })

  it('reads out today until another day is chosen, by click or by arrow key', () => {
    const days = week([2, 9, 3, 0, 0], [{}, { finishedPulls: 7, finishedIssues: 2 }, { finishedPulls: 3, finishedIssues: 0 }])
    const { container } = chart(days)
    const readout = () => container.querySelector('.mc-readout')
    expect(readout()).toHaveTextContent('Wed 16 · 3 finished · 3 pull requests merged · 0 issues closed')
    expect(screen.getByRole('button', { name: 'Wednesday 16: 3 finished' })).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(screen.getByRole('button', { name: 'Tuesday 15: 9 finished' }))
    expect(readout()).toHaveTextContent('Tue 15 · 9 finished · 7 pull requests merged · 2 issues closed')
    fireEvent.keyDown(screen.getByRole('button', { name: 'Tuesday 15: 9 finished' }), { key: 'ArrowLeft' })
    expect(readout()).toHaveTextContent('Mon 14 · 2 finished')
    expect(screen.getByRole('button', { name: 'Monday 14: 2 finished' })).toHaveFocus()
    fireEvent.keyDown(screen.getByRole('button', { name: 'Monday 14: 2 finished' }), { key: 'ArrowLeft' })
    expect(readout()).toHaveTextContent('Mon 14')
  })

  it('stacks pull requests merged under issues closed in a finished bar', () => {
    const days = past([3, 0, 0, 0, 0]).map((d, i) => (i === 0 ? { ...d, finishedPulls: 2, finishedIssues: 1 } : d))
    const { container } = chart(days)
    const bar = container.querySelector('.mc-bar')!
    expect([...bar.querySelectorAll('.mc-seg')].map((s) => s.className)).toEqual(['mc-seg p', 'mc-seg i'])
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
