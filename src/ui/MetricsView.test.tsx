import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import type { Board, Lane, ReviewItem, RowKind, Card, WorkItem } from '../domain/types'
import type { RecapData } from '../rules/recap'
import type { Week } from '../state/useMyWork'
import { MetricsView } from './MetricsView'

// Invented repos. TZ is Asia/Bangkok. Wednesday 16 December 2026, 15:00: the week runs from Monday 14.
const NOW = new Date('2026-12-16T15:00:00+07:00')
function item(n: number, over: Partial<WorkItem> = {}): WorkItem {
  return {
    id: `I_${n}`, kind: 'issue', number: n, repo: 'acme/app', title: `Item ${n}`, url: `https://github.com/acme/app/issues/${n}`,
    state: 'open', closedReason: null, closedAt: null, updatedAt: '2026-12-15T10:00:00Z', issueType: null, labels: [],
    reasons: ['assigned'], parentId: null, subIssues: [], subIssuesTotal: 0, pulls: [], people: [], projectValues: [], ...over,
  }
}
function pr(n: number, over: Partial<WorkItem> = {}, signal: Partial<WorkItem['pulls'][number]> = {}): WorkItem {
  const url = `https://github.com/acme/app/pull/${n}`
  const state = over.state ?? 'merged'
  return item(n, {
    kind: 'pr', url, reasons: ['created'], state,
    pulls: [{ number: n, url, state, isDraft: false, checks: 'pass', reviewDecision: 'review_required', ...signal }], ...over,
  })
}
const done = (n: number, at: string, repo = 'acme/app') => item(n, { state: 'closed', closedReason: 'completed', closedAt: at, repo })
function board(): Board {
  const lanes = (): Record<Lane, Card[]> => ({ next: [], progress: [], done: [] })
  const cells: Record<RowKind, Record<Lane, Card[]>> = { bugs: lanes(), work: lanes(), reviews: lanes() }
  return { mode: { kind: 'week', weekdays: [], todayIndex: 2, doneSince: '2026-12-09' }, cells, needsYou: 0, generatedAt: '', day: null }
}
const review = (n: number, dates: string[]): ReviewItem => ({
  pr: pr(n, { reasons: ['review'], state: 'open' }), reviewState: 'submitted', requestedBy: 'sam-lee', submittedAt: dates[dates.length - 1] ?? null,
  submittedDates: dates,
})
const DATA: RecapData = {
  board: board(), projects: [],
  items: [
    done(1, '2026-12-15T10:00:00+07:00'), done(2, '2026-12-16T10:00:00+07:00', 'acme/web'),
    pr(3, { closedAt: '2026-12-16T11:00:00+07:00' }),
    pr(4, { state: 'open' }, { checks: 'fail' }), pr(5, { state: 'open' }, { checks: 'pass', reviewDecision: 'approved' }),
    item(6, { updatedAt: '2026-12-01T10:00:00Z' }),
  ],
  reviews: [review(7, ['2026-12-15T09:00:00+07:00']), review(8, ['2026-12-16T09:00:00+07:00'])],
}
const week = (over: Partial<Week> = {}): Week => ({ data: DATA, loading: false, failed: false, load: vi.fn(), ...over })
const view = (over: Partial<Week> = {}, props: Partial<Parameters<typeof MetricsView>[0]> = {}) => {
  const w = week(over)
  const onClose = vi.fn()
  const r = render(<MetricsView week={w} now={NOW} notice={null} onClose={onClose} {...props} />)
  return { ...r, week: w, onClose }
}
const tile = (name: string) => screen.getByRole('group', { name })

describe('MetricsView', () => {
  it('loads the week when it opens', () => {
    expect(view().week.load).toHaveBeenCalledTimes(1)
  })

  it('shows bones, never zeros, while the week is on its way', () => {
    for (const over of [{ data: null }, { loading: true }] as Partial<Week>[]) {
      const { container, unmount } = view(over)
      expect(screen.getByRole('status', { name: 'Loading your week' })).toBeInTheDocument()
      expect(container.querySelector('.mt-n')).toBeNull()
      unmount()
    }
  })

  it('shows the four tiles with their sub-lines', () => {
    view()
    expect(tile('Finished')).toHaveTextContent('3')
    expect(tile('Finished')).toHaveTextContent('1 pull request merged · 2 issues closed')
    expect(tile('Reviews given')).toHaveTextContent('on 2 pull requests')
    expect(tile('Open on you')).toHaveTextContent('2 pull requests · 1 issue')
    expect(tile('Untouched for a week')).toHaveTextContent('open, no change in 7+ days')
    for (const name of ['Finished', 'Reviews given', 'Open on you', 'Untouched for a week']) expect(tile(name).querySelector('h2 svg')).not.toBeNull()
  })

  it('lists your open pull requests by state, leaving out rows with none, or says none are open', () => {
    const { unmount } = view()
    const list = screen.getByRole('region', { name: 'Your open pull requests' })
    expect(within(list).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Checks failing1', 'Checks passing1', 'Waiting for review1'])
    unmount()
    view({ data: { ...DATA, items: DATA.items.filter((i) => !(i.kind === 'pr' && i.state === 'open')) } })
    expect(screen.getByRole('region', { name: 'Your open pull requests' })).toHaveTextContent('None open')
  })

  it('says where it went, by repository', () => {
    view()
    const list = screen.getByRole('region', { name: 'Where it went' })
    expect(within(list).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['app2', 'web1'])
  })

  it('heads the page with the week, and calls a week with nothing done quiet', () => {
    const { unmount } = view()
    expect(screen.getByRole('heading', { level: 1, name: 'This week' })).toBeInTheDocument()
    expect(screen.getByText('Monday 14 – Wednesday 16 December')).toBeInTheDocument()
    unmount()
    view({ data: { ...DATA, items: [], reviews: [] } })
    expect(screen.getByText('A quiet week so far')).toBeInTheDocument()
  })

  it('says where the numbers come from, as of when offline, and offers Retry when the earlier days failed', () => {
    const { container, unmount } = view()
    expect(container.querySelector('.mt-foot')).toHaveTextContent('From what Dayline has loaded, since Monday 14 December.')
    unmount()
    const off = view({}, { notice: { kind: 'offline', since: '2026-12-16T05:04:00Z' } })
    expect(off.container.querySelector('.mt-foot')).toHaveTextContent('as of 12:04')
    off.unmount()
    const failed = view({ failed: true })
    expect(failed.container.querySelector('.mt-foot')).toHaveTextContent("Couldn't load the week's earlier days.")
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(failed.week.load).toHaveBeenCalledTimes(2)
  })

  it('goes back to the board with Esc, marked handled, or the back button', () => {
    const { onClose } = view()
    const esc = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
    document.dispatchEvent(esc)
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(esc.defaultPrevented).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: 'Back to board' }))
    expect(onClose).toHaveBeenCalledTimes(2)
  })

  it('has no tooltips', () => {
    const { container } = view()
    expect(container.querySelector('[title]')).toBeNull()
  })
})
