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

  it('shows the four tiles with their sub-lines, a tinted badge each, and the week drawn small', () => {
    view()
    expect(tile('Finished')).toHaveTextContent('3')
    expect(tile('Finished')).toHaveTextContent('1 pull request merged · 2 issues closed')
    expect(tile('Reviews given')).toHaveTextContent('on 2 pull requests')
    expect(tile('Open on you')).toHaveTextContent('2 pull requests · 1 issue')
    expect(tile('Untouched for a week')).toHaveTextContent('1')
    expect(tile('Untouched for a week')).toHaveTextContent('of 3 open, no change in 7+ days')
    const tones = ['Finished', 'Reviews given', 'Open on you', 'Untouched for a week'].map((n) => tile(n).querySelector('.mt-badge')?.className)
    expect(tones).toEqual(['mt-badge ok', 'mt-badge ac', 'mt-badge ac', 'mt-badge due'])
    expect(tile('Finished').querySelectorAll('.mt-spark i')).toHaveLength(5)
    expect(tile('Reviews given').querySelectorAll('.mt-spark i')).toHaveLength(5)
    expect(tile('Open on you').querySelectorAll('.mt-share i')).toHaveLength(2)
    expect(tile('Untouched for a week').querySelectorAll('.mt-share i')).toHaveLength(2)
  })

  it('splits your open pull requests two ways, checks and review, leaving out what has none', () => {
    const { unmount } = view()
    const card = screen.getByRole('region', { name: 'Your open pull requests' })
    const legend = (name: string) => within(within(card).getByRole('group', { name })).getAllByRole('listitem').map((li) => li.textContent)
    expect(legend('Checks')).toEqual(['1 failing', '1 passing'])
    expect(legend('Review')).toEqual(['1 approved', '1 waiting'])
    unmount()
    view({ data: { ...DATA, items: DATA.items.filter((i) => !(i.kind === 'pr' && i.state === 'open')) } })
    expect(screen.getByRole('region', { name: 'Your open pull requests' })).toHaveTextContent('None open')
  })

  it('says where it went in a table: by repository, pull requests and issues apart', () => {
    view()
    const table = within(screen.getByRole('region', { name: 'Where it went' })).getByRole('table')
    expect(within(table).getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Repository', 'PRs merged', 'Issues closed', 'Total'])
    const rows = within(table).getAllByRole('row').slice(1).map((r) => within(r).getAllByRole('cell').map((c) => c.textContent))
    expect(rows).toEqual([['app', '1', '1', '2'], ['web', '0', '1', '1']])
  })

  it('heads the page with the week, and calls a week with nothing done quiet', () => {
    const { unmount } = view()
    expect(screen.getByRole('heading', { level: 1, name: 'This week' })).toBeInTheDocument()
    expect(screen.getByText('Monday 14 – Wednesday 16 December')).toBeInTheDocument()
    unmount()
    view({ data: { ...DATA, items: [], reviews: [] } })
    expect(screen.getByText('A quiet week so far')).toBeInTheDocument()
  })

  it('keeps the note in a footer under the page, outside what scrolls, so Retry never needs a scroll', () => {
    const { container } = view({ failed: true })
    const foot = container.querySelector('.mt-foot')!
    expect(foot.tagName).toBe('FOOTER')
    expect(foot.closest('.mt-scroll')).toBeNull()
    expect(foot.previousElementSibling?.className).toBe('mt-scroll')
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

  describe('the rows that fill the page', () => {
    const author = (r: ReviewItem, login: string): ReviewItem => ({ ...r, pr: { ...r.pr, people: [{ login, avatarUrl: `https://example.test/${login}.png` }] } })
    const WITH_AUTHORS: RecapData = {
      ...DATA,
      items: [...DATA.items, item(9, { state: 'closed', closedReason: 'completed', closedAt: '2026-12-16T12:00:00+07:00', issueType: 'Bug' })],
      reviews: [
        author(review(7, ['2026-12-14T09:00:00+07:00', '2026-12-15T09:00:00+07:00']), 'kim-ito'),
        author(review(8, ['2026-12-16T09:00:00+07:00']), 'bo-diaz'),
      ],
    }
    const region = (name: string) => screen.getByRole('region', { name })

    it('splits what you finished by kind, every kind named with its count', () => {
      view({ data: WITH_AUTHORS })
      const kinds = within(region('Kind of work'))
      expect(kinds.getByText('4 finished')).toBeTruthy()
      for (const [name, n] of [['Pull requests merged', '1'], ['Bugs fixed', '1'], ['Tasks closed', '2']]) {
        expect(kinds.getByText(name).closest('li')?.querySelector('b')?.textContent).toBe(n)
      }
    })

    it('lists who you reviewed for, most reviews first, beside Kind of work', () => {
      view({ data: WITH_AUTHORS })
      const people = region('You reviewed for')
      expect(within(people).getByText('3 reviews · 2 people')).toBeTruthy()
      expect([...people.querySelectorAll('li')].map((li) => li.textContent)).toEqual(['kim-ito2', 'bo-diaz1'])
      expect(region('Kind of work').parentElement).toBe(people.parentElement)
    })

    it('says so when there is nothing to split or nobody reviewed for', () => {
      view({ data: { ...DATA, items: [], reviews: [] } })
      expect(within(region('Kind of work')).getByText('Nothing finished yet')).toBeTruthy()
      expect(within(region('You reviewed for')).getByText('No reviews yet')).toBeTruthy()
    })
  })
})
