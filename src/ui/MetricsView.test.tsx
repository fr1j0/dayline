import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useState } from 'react'
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import type { Board, Card, Lane, MetricsHistory, OpenPull, ReviewRequestRecord, RowKind, WorkItem } from '../domain/types'
import type { RecapData } from '../rules/recap'
import type { MetricsHistoryState } from '../state/useMetricsHistory'
import { setReadProgress } from '../state/readProgress'
import type { Week } from '../state/useMyWork'
import type { OpenColumn, ReviewColumn, Sort } from '../rules/engineering'
import { MetricsView } from './MetricsView'

// Invented repos and people. TZ is Asia/Bangkok. Wednesday 16 December 2026, 10:00: the week runs from Monday 14.
const NOW = new Date('2026-12-16T10:00:00+07:00')
const MIN = 60_000
const HOUR = 60 * MIN
const DAY = 24 * HOUR
const ago = (ms: number, from = NOW.getTime()) => new Date(from - ms).toISOString()
const url = (n: number) => `https://github.com/acme/app/pull/${n}`

function item(n: number, idle: number, over: Partial<WorkItem> = {}): WorkItem {
  return {
    id: `I_${n}`, kind: 'issue', number: n, repo: 'acme/app', title: `Item ${n}`, url: `https://github.com/acme/app/issues/${n}`,
    state: 'open', closedReason: null, closedAt: null, updatedAt: ago(idle), issueType: null, labels: [],
    reasons: ['assigned'], parentId: null, subIssues: [], subIssuesTotal: 0, pulls: [], people: [], projectValues: [], ...over,
  }
}
function board(): Board {
  const lanes = (): Record<Lane, Card[]> => ({ next: [], progress: [], done: [] })
  const cells: Record<RowKind, Record<Lane, Card[]>> = { bugs: lanes(), work: lanes(), reviews: lanes() }
  return { mode: { kind: 'week', weekdays: [], todayIndex: 2, doneSince: '2026-12-09' }, cells, needsYou: 0, generatedAt: '', day: null }
}
const OPEN = [
  item(1, 5 * HOUR, { kind: 'pr', reasons: ['created'] }), item(2, 2 * DAY, { kind: 'pr', reasons: ['created'] }),
  item(3, 4 * DAY), item(4, 12 * DAY),
]
const DATA: RecapData = { board: board(), projects: [], reviews: [], items: OPEN }

const merged = (n: number, mergedAt: string, took: number) => ({
  url: url(n), repo: 'acme/app', number: n, title: `Merged ${n}`, mergedAt, createdAt: ago(took, Date.parse(mergedAt)),
})
const closed = (n: number, closedAt: string, pullUrls: string[] = []) => ({
  url: `https://github.com/acme/app/issues/${n}`, closedAt, closedReason: 'completed' as const, pullUrls,
})
const request = (n: number, title: string, author: string, requestedAt: string, took: number | null): ReviewRequestRecord => ({
  url: url(n), repo: 'acme/app', number: n, title, author, requestedAt, byName: true, teams: [],
  reviewedAt: took === null ? null : new Date(Date.parse(requestedAt) + took).toISOString(),
})
const openPull = (n: number, title: string, age: number, over: Partial<OpenPull> = {}): OpenPull => ({
  url: url(n), repo: 'acme/api', number: n, title, createdAt: ago(age), additions: 0, deletions: 0,
  isDraft: false, checks: 'pass', reviewDecision: null, requestedReviewers: [], ...over,
})
// Each earlier week, by its Tuesday: three pull requests of 2d 1h and two issues. This week: three pull requests, one
// of them closing an issue, and five issues: seven things finished.
const EARLIER = ['2026-11-17', '2026-11-24', '2026-12-01', '2026-12-08'].map((d) => `${d}T09:00:00+07:00`)
const TUE = '2026-12-15T09:00:00+07:00'
const HISTORY: MetricsHistory = {
  since: '2026-11-16', fetchedAt: '2026-12-16T09:42:00+07:00',
  merged: [
    ...EARLIER.flatMap((d, w) => [0, 1, 2].map((i) => merged(100 + w * 10 + i, d, 49 * HOUR))),
    merged(201, TUE, 6 * HOUR), merged(202, TUE, 28 * HOUR), merged(203, TUE, 40 * HOUR),
  ],
  closedIssues: [
    ...EARLIER.flatMap((d, w) => [0, 1].map((i) => closed(300 + w * 10 + i, d))),
    closed(401, TUE, [url(203)]), closed(402, TUE), closed(403, TUE), closed(404, TUE), closed(405, TUE),
  ],
  requests: [
    ...EARLIER.map((d, w) => request(500 + w, `Earlier ${w}`, 'ria-ng', d, 340 * MIN)),
    request(374, 'Webhook retries', 'sam-lee', '2026-12-16T08:00:00+07:00', null),
    request(371, 'Drop legacy auth', 'tom-ek', '2026-12-15T16:30:00+07:00', 1005 * MIN),
    request(362, 'Pricing page copy', 'sam-lee', '2026-12-14T09:40:00+07:00', 85 * MIN),
    request(366, 'Invoice export', 'ria-ng', '2026-12-15T10:12:00+07:00', 190 * MIN),
    request(368, 'Seat limits', 'tom-ek', '2026-12-15T10:00:00+07:00', null), request(365, 'Rate cards', 'ria-ng', '2026-12-11T10:00:00+07:00', null),
  ],
  openPulls: [
    openPull(421, 'Cache project metadata', 5 * HOUR, { additions: 61, deletions: 12, checks: 'fail' }),
    openPull(418, 'Retry board fetch on 502', 51 * HOUR, {
      additions: 142, deletions: 38, reviewDecision: 'review_required', requestedReviewers: ['sam-lee', 'ria-ng'],
    }),
    openPull(409, 'Split settings', 97 * HOUR, { additions: 388, deletions: 240, checks: 'pending', reviewDecision: 'changes_requested' }),
  ],
  truncated: { merged: false, issues: false, requests: false, waiting: false, open: false },
}
const EMPTY: MetricsHistory = { ...HISTORY, merged: [], closedIssues: [], requests: [], openPulls: [] }

const GRID = {
  cycleView: 'grid' as const, onCycleView: vi.fn(), openSort: null, onOpenSort: vi.fn(), reviewSort: null, onReviewSort: vi.fn(),
  reviewFilter: [] as string[], onReviewFilter: vi.fn(), scope: [] as string[], onScope: vi.fn(),
}
const view = (
  { week: w, history: h, ...props }: { week?: Partial<Week>; history?: Partial<MetricsHistoryState>; now?: Date; notice?: Parameters<typeof MetricsView>[0]['notice']; cycleView?: 'grid' | 'map'; onCycleView?(v: 'grid' | 'map'): void; scope?: string[]; onOpen?(url: string): void } = {},
) => {
  const week: Week = { data: DATA, loading: false, failed: false, load: vi.fn(), ...w }
  const history: MetricsHistoryState = { data: HISTORY, loading: false, failed: false, load: vi.fn(), ...h }
  const onClose = vi.fn()
  const r = render(<MetricsView week={week} history={history} now={NOW} notice={null} {...GRID} onClose={onClose} onOpen={vi.fn()} {...props} />)
  return { ...r, week, history, onClose }
}
const cell = (name: string) => screen.getByRole('group', { name })
const region = (name: string) => screen.getByRole('region', { name })
const rows = (name: string) => within(within(region(name)).getByRole('table')).getAllByRole('row').slice(1)
  .map((r) => within(r).getAllByRole('cell').map((c) => c.textContent))

describe('MetricsView', () => {
  it('heads its measures and panels one level under the page', () => {
    view()
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
    expect(screen.getAllByRole('heading', { level: 2 }).length).toBeGreaterThan(4)
    expect(screen.queryAllByRole('heading', { level: 3 })).toEqual([])
  })

  it('loads the week and the history when it opens', () => {
    const { week, history } = view()
    expect(week.load).toHaveBeenCalledTimes(1)
    expect(history.load).toHaveBeenCalledTimes(1)
  })

  it('asks for the history again when the board has new data, not on a plain re-render', () => {
    const { rerender, week, history, onClose } = view()
    const page = (data: RecapData, now: Date) => <MetricsView week={{ ...week, data }} history={history} now={now} notice={null} {...GRID} onClose={onClose} onOpen={vi.fn()} />
    rerender(page(DATA, new Date(NOW.getTime() + MIN)))
    expect(history.load).toHaveBeenCalledTimes(1)
    rerender(page({ ...DATA }, NOW))
    expect(history.load).toHaveBeenCalledTimes(2)
    expect(week.load).toHaveBeenCalledTimes(1)
  })

  it('says what each panel counts beside its title', () => {
    view()
    expect(region('Finished per week').querySelector('.mt-aside')).toHaveTextContent(/^a PR that closes an issue counts as the issue$/)
  })

  it('shows how far it is, never zeros, while history is on its way', () => {
    for (const over of [{ history: { data: null } }, { history: { data: null, loading: true } }, { week: { data: null } }]) {
      const { container, unmount } = view(over)
      expect(screen.getByRole('status')).toHaveTextContent('Gathering your week')
      expect(container.querySelector('.mt-n, svg.mt-svg, table')).toBeNull()
      unmount()
    }
  })

  it('keeps the page, and where it is scrolled to, while the history is read again', () => {
    const { container, rerender, week, history, onClose } = view()
    const page = (over: Partial<MetricsHistoryState>) => (
      <MetricsView week={week} history={{ ...history, ...over }} now={NOW} notice={null} {...GRID} onClose={onClose} onOpen={vi.fn()} />
    )
    const scroll = container.querySelector('.mt-scroll')
    const grid = container.querySelector('.mt-grid')
    const kept = () => {
      expect(container.querySelector('.fw')).toBeNull()
      expect(container.querySelector('.mt-scroll')).toBe(scroll)
      expect(container.querySelector('.mt-grid')).toBe(grid)
    }
    rerender(page({ loading: true }))
    kept()
    expect(cell('Throughput').querySelector('.mt-n')).toHaveTextContent(/^7$/)
    rerender(page({ failed: true }))
    kept()
    expect(screen.getByRole('alert')).toBeInTheDocument()
    // A retry on its way: the page stays, the failure line goes.
    rerender(page({ loading: true, failed: true }))
    kept()
    expect(screen.queryByRole('alert')).toBeNull()
    rerender(page({ data: { ...HISTORY, closedIssues: HISTORY.closedIssues.slice(0, -1) } }))
    kept()
    expect(cell('Throughput').querySelector('.mt-n')).toHaveTextContent(/^6$/)
  })

  describe('read again behind the page', () => {
    afterEach(() => act(() => setReadProgress(null)))
    const page = () => {
      const { rerender, week, history, onClose, container } = view()
      const show = (over: Partial<MetricsHistoryState>, props: Partial<typeof GRID> = {}, w: Partial<Week> = {}) => rerender(
        <MetricsView week={{ ...week, ...w }} history={{ ...history, ...over }} now={NOW} notice={null} {...GRID} {...props} onClose={onClose} onOpen={vi.fn()} />)
      return { container, show, history }
    }
    const rings = (container: HTMLElement) => [...container.querySelectorAll('.mt-grid h2')]
      .filter((h) => h.parentElement!.querySelector('.mt-ring')).map((h) => h.textContent)

    it('has a ring at the top and by each panel still waited for, with no words, and none once done', () => {
      const { container, show } = page()
      expect(container.querySelector('.mt-ring')).toBeNull()
      show({ loading: true })
      expect(screen.getByRole('progressbar', { name: 'Updating Flow' })).toHaveTextContent(/^$/)
      expect(rings(container)).toEqual(['Throughput', 'PR cycle time', 'Review time', 'Cycle time per merged PR', 'Your open pull requests', 'Finished per week', 'Review requests to you'])
      act(() => setReadProgress({ part: .6, waiting: ['issues', 'teams'] }))
      expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '60')
      expect(rings(container)).not.toContain('Your open pull requests')
      act(() => setReadProgress({ part: .9, waiting: ['issues'] }))
      expect(rings(container)).toEqual(['Throughput', 'PR cycle time', 'Cycle time per merged PR', 'Finished per week'])
      show({ loading: false })
      expect(container.querySelector('.mt-ring')).toBeNull()
      expect(container.querySelector('.mt-hit')).toBeNull()
    })

    it('marks only what changed: the figure and what it was, its cell and week, a new row, a new status', () => {
      const { container, show } = page()
      const [first, ...others] = HISTORY.openPulls
      show({ data: {
        ...HISTORY,
        merged: [...HISTORY.merged, merged(418, '2026-12-16T09:00:00+07:00', 51 * HOUR)],
        openPulls: [{ ...first, checks: 'pass' }, others[1], openPull(426, 'Log slow queries', HOUR)],
      } })
      expect(cell('Throughput').querySelector('.mt-n.mt-hit')).toHaveTextContent(/^8$/)
      expect(cell('Throughput').querySelector('.mt-was')).toHaveTextContent(/^was 7$/)
      expect(cell('PR cycle time').querySelector('.mt-was')).toHaveTextContent(/^was 1d 4h$/)
      for (const name of ['Review time', 'Work in progress']) expect(cell(name).querySelector('.mt-hit, .mt-was')).toBeNull()
      expect(region('Cycle time per merged PR').querySelectorAll('.mt-hit')).toHaveLength(1)
      expect(region('Finished per week').querySelectorAll('.mt-hit')).toHaveLength(1)
      for (const name of ['Open work by age', 'Review requests to you']) expect(region(name).querySelector('.mt-hit')).toBeNull()
      const marked = [...region('Your open pull requests').querySelectorAll('.mt-hit')]
      expect(marked.map((el) => [el.tagName, el.textContent])).toEqual([['TR', expect.stringContaining('#426 Log slow queries')], ['SPAN', 'passing']])
      expect(container.querySelectorAll('.mt-was')).toHaveLength(2)
    })

    it("marks the board's own numbers too, and how many you reviewed", () => {
      const { show } = page()
      show({ data: { ...HISTORY, requests: HISTORY.requests.map((r) => (r.number === 368 ? { ...r, reviewedAt: '2026-12-16T09:00:00+07:00' } : r)) } },
        {}, { data: { ...DATA, items: OPEN.slice(1) } })
      expect(cell('Work in progress').querySelector('.mt-was')).toHaveTextContent(/^was 4$/)
      expect(region('Open work by age').querySelectorAll('.mt-hit')).toHaveLength(1)
      expect([...cell('Review time').querySelectorAll('.mt-fig.mt-hit')].map((el) => el.textContent)).toEqual(['4', '4'])
    })

    it("does not compare this week's first figure with last week's", () => {
      const before = { ...HISTORY, merged: HISTORY.merged.filter((p) => p.mergedAt < '2026-12-14') }
      const { rerender, week, history, onClose } = view({ history: { data: before } })
      rerender(<MetricsView week={week} history={{ ...history, data: HISTORY }} now={NOW} notice={null} {...GRID} onClose={onClose} onOpen={vi.fn()} />)
      expect(cell('PR cycle time').querySelector('.mt-n.mt-hit')).not.toBeNull()
      expect(cell('PR cycle time').querySelector('.mt-was')).toBeNull()
    })

    it('marks nothing for another choice of repositories, view or requests', () => {
      const { container, show } = page()
      show({}, { scope: ['acme/api'] })
      show({}, { cycleView: 'map' as 'grid', reviewFilter: ['team'] })
      show({})
      expect(container.querySelector('.mt-hit, .mt-was')).toBeNull()
    })

    it('says so at the top when it fails, with a way to read again however fresh the numbers are', () => {
      const { show, history } = page()
      show({ failed: true })
      const alert = screen.getByRole('alert')
      expect(alert).toHaveTextContent(/^Couldn't updateTry again$/)
      expect(alert.closest('.mt-head')).not.toBeNull()
      fireEvent.click(within(alert).getByRole('button', { name: 'Try again' }))
      expect(history.load).toHaveBeenLastCalledWith(true)
    })
  })

  it('heads the page with the week so far, and what it is compared with', () => {
    const { unmount } = view()
    expect(screen.getByRole('heading', { level: 1, name: 'Flow' })).toBeInTheDocument()
    expect(screen.getByText('This week, Mon 14 – Wed 16 Dec · compared with your previous 4 weeks')).toBeInTheDocument()
    unmount()
    const monday = view({ now: new Date('2026-12-14T08:00:00+07:00') })
    expect(screen.getByText('This week, Mon 14 Dec · compared with your previous 4 weeks')).toBeInTheDocument()
    monday.unmount()
    view({ now: new Date('2026-12-02T08:00:00+07:00') })
    expect(screen.getByText('This week, Mon 30 Nov – Wed 2 Dec · compared with your previous 4 weeks')).toBeInTheDocument()
  })

  it('shows the strip: four measures, each with its definition, change, usual and weekly chart', () => {
    const { container } = view()
    const expected: [string, string[]][] = [
      ['Throughput', ['items done', '7', '+40%', 'usual 5 by Wed 10:00']],
      ['PR cycle time', ['opened → merged', '1d 4h', '−43%', 'median · usual 2d 1h · p90 1d 16h']],
      ['Review time', ['asked → reviewed', '3h 10m', '−44%', 'median · usual 5h 40m · 3 reviews on 3 PRs']],
      ['Work in progress', ['open, on you', '4', '1 stale', 'oldest 12d']],
    ]
    expect(container.querySelectorAll('.mt-cell')).toHaveLength(4)
    for (const [name, parts] of expected) for (const p of parts) expect(cell(name)).toHaveTextContent(p)
    expect(container.querySelectorAll('.mt-strip svg')).toHaveLength(4)
    for (const name of ['Throughput', 'PR cycle time', 'Review time']) {
      expect(cell(name).querySelector('.shown .mt-week-l')).toHaveTextContent('now')
      expect(within(cell(name)).getByRole('table', { name: `${name} per week` })).toBeInTheDocument()
    }
    expect(cell('Work in progress')).toHaveTextContent('3 active, 1 stale')
  })

  const withHistory = (over: Partial<MetricsHistory>) => ({ history: { data: { ...HISTORY, ...over } } })
  const before = (iso: string, day: string) => Date.parse(iso) < Date.parse(`${day}T00:00:00+07:00`)
  /** The history with nothing finished or reviewed from `day` on. */
  const nothingSince = (day: string): Partial<MetricsHistory> => ({
    merged: HISTORY.merged.filter((p) => before(p.mergedAt, day)), closedIssues: HISTORY.closedIssues.filter((i) => before(i.closedAt, day)),
    requests: HISTORY.requests.filter((r) => r.reviewedAt === null || before(r.reviewedAt, day)),
  })
  it('shows last week in the strip, named and without a change, while this week has nothing', () => {
    view(withHistory(nothingSince('2026-12-14')))
    for (const [name, value, line] of [
      ['Throughput', '5', '0 so far this week'],
      ['PR cycle time', '2d 1h', 'median · none merged yet this week'],
      ['Review time', '5h 40m', 'median · none reviewed yet this week'],
    ]) {
      expect(cell(name).querySelector('.mt-big')!.textContent).toBe(`${value}last week`)
      expect(cell(name).querySelector('.mt-ctx')!.textContent).toBe(line)
      expect(cell(name).querySelector('.mt-delta')).toBeNull()
      expect(cell(name).querySelector('.shown .mt-week-l')).toHaveTextContent('W50')
    }
  })

  it('shows a dash when last week has nothing either, the earlier weeks still drawn', () => {
    view(withHistory(nothingSince('2026-12-07')))
    expect(cell('Throughput').querySelector('.mt-ctx')).toHaveTextContent('nothing finished yet')
    for (const name of ['Throughput', 'PR cycle time', 'Review time']) {
      expect(cell(name).querySelector('.mt-big')!.textContent).toBe('—')
      expect(cell(name).querySelector('.shown')).toBeNull()
      expect(cell(name).querySelectorAll('.mt-week')).toHaveLength(5)
    }
  })

  it('switches the cycle times between a grid and a map, a real radio group', () => {
    const onCycleView = vi.fn()
    const { unmount } = view({ onCycleView })
    const group = within(region('Cycle time per merged PR')).getByRole('radiogroup', { name: 'Cycle time view' })
    expect(within(group).getByRole('radio', { name: 'Grid' })).toBeChecked()
    expect(region('Cycle time per merged PR').querySelectorAll('.mt-heat')).toHaveLength(40)
    fireEvent.click(within(group).getByRole('radio', { name: 'Map' }))
    expect(onCycleView).toHaveBeenCalledExactlyOnceWith('map')
    unmount()
    view({ cycleView: 'map' })
    expect(screen.getByRole('radio', { name: 'Map' })).toBeChecked()
    expect(region('Cycle time per merged PR').querySelector('.mt-band')).not.toBeNull()
    expect(region('Cycle time per merged PR')).toHaveTextContent('log scale')
  })

  it('has no switch when nothing merged in five weeks', () => {
    view({ history: { data: EMPTY } })
    expect(screen.queryByRole('radiogroup')).toBeNull()
  })

  it.each([['Your open pull requests', 421, 'Cache project metadata'], ['Review requests to you', 374, 'Webhook retries']])('opens a pull request of %s from its number alone', (table, number, title) => {
    const onOpen = vi.fn()
    view({ onOpen })
    const link = within(region(table)).getByRole('button', { name: `Open #${number} ${title} on GitHub` })
    expect(link).toHaveTextContent(new RegExp(`^#${number}$`))
    // A button proper, so Enter and Space press it too; the same one as in the board's table.
    expect(link).toHaveAttribute('type', 'button')
    expect(link).toHaveClass('rd-link')
    expect(link).not.toHaveAttribute('title')
    fireEvent.click(within(region(table)).getByText(title))
    fireEvent.click(link.closest('tr')!)
    expect(onOpen).not.toHaveBeenCalled()
    fireEvent.click(link)
    expect(onOpen.mock.calls).toEqual([[url(number)]])
  })

  describe('the review requests fill their panel', () => {
    const LIST = 'Review requests to you, all rows'
    const many = (n: number) => ({ ...HISTORY, requests: Array.from({ length: n }, (_, i) => request(i + 1, `R${i}`, 'ria-ng', ago((i + 1) * HOUR), null)) })
    const heights = () => within(region('Review requests to you')).getAllByRole('row').slice(1).map((r) => r.style.height)
    /** A panel that leaves its list this much height. */
    const room = (height: number) => vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      return { height: this.classList.contains('mt-fill') ? height : 0, width: 0, top: 0, left: 0, right: 0, bottom: 0 } as DOMRect
    })
    afterEach(() => { vi.restoreAllMocks() })

    it('with as many whole rows as fit, what is left over shared between them', () => {
      room(29 - 1 + 6 * 37 + 8)
      view({ history: { data: many(20) } })
      expect(screen.getByRole('group', { name: LIST })).toBeInTheDocument()
      // Eight pixels over six rows, and any six in a row add up to the same: whole at the top, whole at the end.
      const px = heights().map((h) => Number.parseInt(h, 10))
      expect(px).toHaveLength(20)
      expect(new Set(px)).toEqual(new Set([38, 39]))
      for (let i = 0; i + 6 <= 20; i += 1) expect(px.slice(i, i + 6).reduce((a, b) => a + b)).toBe(6 * 37 + 8)
    })

    it('at their own height from the top when there are fewer than fit, scrolling nothing', () => {
      room(29 - 1 + 6 * 37 + 8)
      view({ history: { data: many(5) } })
      expect(screen.queryByRole('group', { name: LIST })).toBeNull()
      expect(heights()).toEqual(['', '', '', '', ''])
    })

    it('with 4 rows at the least', () => {
      room(29 - 1 + 4 * 37)
      view({ history: { data: many(20) } })
      expect(new Set(heights())).toEqual(new Set(['37px']))
      expect(screen.getByRole('group', { name: LIST })).toBeInTheDocument()
    })

    it('keeping the room of both lists whatever repositories count', () => {
      const least = () => [...document.querySelectorAll<HTMLElement>('.mt-list')].map((l) => l.style.getPropertyValue('--least'))
      const { unmount } = view({ history: { data: many(20) } })
      const all = least()
      expect(all).toEqual(['3', '4'])
      unmount()
      view({ history: { data: many(20) }, scope: ['nobody/*'] })
      expect(least()).toEqual(all)
    })

    it('keeping no room for what the week does not show', () => {
      const old = [1, 2, 3, 4, 5].map((n) => request(n, `R${n}`, 'ria-ng', '2026-11-24T09:00:00+07:00', HOUR))
      for (const scope of [[], ['acme/*']]) {
        const { unmount } = view({ history: { data: { ...HISTORY, requests: old } }, scope })
        expect(region('Review requests to you').querySelector<HTMLElement>('.mt-list')!.style.getPropertyValue('--least')).toBe('0')
        unmount()
      }
    })

    it('and of each chart, that all repositories would draw', () => {
      const held = (data: MetricsHistory, items = OPEN) => {
        const { unmount } = view({ history: { data }, scope: ['nobody/*'], week: { data: { ...DATA, items } } })
        const out = ['Cycle time per merged PR', 'Open work by age', 'Finished per week'].map((name) => region(name).style.getPropertyValue('--held'))
        unmount()
        return out
      }
      expect(held(HISTORY)).toEqual(['190px', '190px', '176px'])
      expect(held(EMPTY)).toEqual(['', '190px', ''])
      expect(held(EMPTY, [])).toEqual(['', '', ''])
    })

    it('leaving a section compact only for what the unscoped page lacks', () => {
      const bare = (data: MetricsHistory, scope: string[], items = OPEN) => {
        const { unmount } = view({ history: { data }, scope, week: { data: { ...DATA, items } } })
        const has = [...document.querySelector('.mt-grid')!.classList].filter((c) => c.startsWith('mt-no-'))
        unmount()
        return has
      }
      for (const scope of [[], ['acme/*'], ['nobody/*']]) {
        expect(bare(HISTORY, scope)).toEqual([])
        expect(bare({ ...HISTORY, openPulls: [] }, scope)).toEqual(['mt-no-open'])
        expect(bare(EMPTY, scope, [])).toEqual(['mt-no-upper', 'mt-no-open', 'mt-no-lower'])
      }
    })
  })

  describe('sorting the two tables', () => {
    const [OPEN, REVIEWS] = ['Your open pull requests', 'Review requests to you']
    /** The page with its sorts kept, as the app keeps them. */
    function Sorted({ data = HISTORY }: { data?: MetricsHistory }) {
      const [openSort, onOpenSort] = useState<Sort<OpenColumn> | null>(null)
      const [reviewSort, onReviewSort] = useState<Sort<ReviewColumn> | null>(null)
      return (
        <MetricsView
          week={{ data: DATA, loading: false, failed: false, load: vi.fn() }} history={{ data, loading: false, failed: false, load: vi.fn() }}
          now={NOW} notice={null} {...GRID} {...{ openSort, onOpenSort, reviewSort, onReviewSort }} onClose={vi.fn()} onOpen={vi.fn()}
        />
      )
    }
    const numbers = (table: string) => rows(table).map((r) => r[0]!.split(' ')[0])
    const header = (table: string, name: string) => within(region(table)).getByRole('columnheader', { name })
    const sortBy = (table: string, name: string) => fireEvent.click(within(header(table, name)).getByRole('button', { name }))

    it.each([
      [OPEN, ['Pull request', 'Repository', 'Age', 'Size', 'Checks', 'Review', 'Waiting on'], 'Your open pull requests, newest opened first'],
      [REVIEWS, ['Pull request', 'Author', 'Asked', 'Waiting'], 'Review requests to you, newest asked first'],
    ])('starts %s unsorted, with no arrow, its order said by its caption alone', (table, names, caption) => {
      render(<Sorted />)
      const headers = () => within(region(table)).getAllByRole('columnheader')
      const arrows = () => headers().map((h) => h.querySelectorAll('.mt-arrow .ic').length)
      expect(headers().map((h) => h.textContent)).toEqual(names)
      expect(headers().map((h) => h.getAttribute('aria-sort'))).toEqual(names.map(() => null))
      // Every header keeps the arrow's place; only the sorted one fills it.
      expect(headers().map((h) => h.querySelectorAll('.mt-arrow').length)).toEqual(names.map(() => 1))
      expect(arrows()).toEqual(names.map(() => 0))
      expect(within(region(table)).getByRole('table', { name: caption })).toBeInTheDocument()
      sortBy(table, names[1])
      expect(arrows()).toEqual(names.map((_, i) => (i === 1 ? 1 : 0)))
      expect(within(region(table)).getByRole('table', { name: `${table}, sorted by ${names[1]}` })).toBeInTheDocument()
    })

    it.each([[OPEN, 'Size', 'Age', ['#409', '#418', '#421'], ['#421', '#418', '#409']], [REVIEWS, 'Waiting', 'Asked', ['#365', '#368', '#374'], ['#374', '#368', '#365']]])(
      'goes through the three steps on %s, and starts another column at its first', (table, name, other, once, twice) => {
        render(<Sorted />)
        const unsorted = numbers(table)
        const step = (column: string) => { sortBy(table, column); return [header(table, column).getAttribute('aria-sort'), numbers(table)] }
        expect(step(name)).toEqual(['descending', once])
        expect(step(name)).toEqual(['ascending', twice])
        expect(step(name)).toEqual([null, unsorted])
        expect(region(table).querySelector('.mt-arrow .ic, [aria-sort]')).toBeNull()
        step(name)
        step(name)
        expect(step(other)).toEqual([table === OPEN ? 'ascending' : 'descending', unsorted])
        expect(header(table, name)).not.toHaveAttribute('aria-sort')
        expect(step(name)).toEqual(['descending', once])
      })

    it('needs no aside', () => {
      render(<Sorted />)
      for (const table of [OPEN, REVIEWS]) expect(region(table).querySelector('.mt-aside')).toBeNull()
    })

    it('sorts by the header clicked, the other way when clicked again, each table on its own', () => {
      render(<Sorted />)
      expect([numbers(OPEN), numbers(REVIEWS)]).toEqual([['#421', '#418', '#409'], ['#374', '#368', '#365']])
      sortBy(OPEN, 'Size')
      expect(numbers(OPEN)).toEqual(['#409', '#418', '#421'])
      expect(header(OPEN, 'Size')).toHaveAttribute('aria-sort', 'descending')
      expect(header(OPEN, 'Age')).not.toHaveAttribute('aria-sort')
      sortBy(OPEN, 'Size')
      expect(numbers(OPEN)).toEqual(['#421', '#418', '#409'])
      expect(header(OPEN, 'Size')).toHaveAttribute('aria-sort', 'ascending')
      expect(numbers(REVIEWS)).toEqual(['#374', '#368', '#365'])
      sortBy(REVIEWS, 'Waiting')
      expect(numbers(REVIEWS)).toEqual(['#365', '#368', '#374'])
      expect(header(OPEN, 'Size')).toHaveAttribute('aria-sort', 'ascending')
    })

    it('goes back to the top of the list on a sort, and keeps the sort and the place when the history is read again', () => {
      const data = {
        ...HISTORY, openPulls: [...HISTORY.openPulls, openPull(1, 'A', 9 * DAY)], requests: [...HISTORY.requests, request(2, 'B', 'ria-ng', TUE, null), request(3, 'C', 'ria-ng', TUE, null)],
      }
      const { rerender } = render(<Sorted data={data} />)
      const lists = [OPEN, REVIEWS].map((name) => screen.getByRole('group', { name: `${name}, all rows` }))
      for (const [i, table] of [OPEN, REVIEWS].entries()) {
        lists[i].scrollTop = 37
        sortBy(table, 'Pull request')
        expect(lists[i].scrollTop).toBe(0)
        lists[i].scrollTop = 37
      }
      expect(numbers(OPEN)).toEqual(['#421', '#418', '#409', '#1'])
      rerender(<Sorted data={{ ...data, openPulls: [...data.openPulls, openPull(500, 'B', 10 * DAY)] }} />)
      expect(numbers(OPEN)).toEqual(['#500', '#421', '#418', '#409', '#1'])
      expect(lists.map((l) => l.scrollTop)).toEqual([37, 37])
    })
  })

  describe('choosing whose review requests show', () => {
    const REVIEWS = 'Review requests to you'
    const of = (n: number, hours: number, ...teams: string[]) => ({ ...request(n, `R${n}`, 'ria-ng', ago(hours * HOUR), null), byName: teams.length === 0, teams })
    const REQUESTS = [of(1, 1), of(2, 2, 'acme/platform'), of(3, 3, 'acme/platform', 'acme/web-owners'), of(4, 4, 'acme/platform')]
    function Chosen({ requests = REQUESTS, waiting = false, start = [], sort = null, onClose = vi.fn() }: { onClose?(): void; requests?: ReviewRequestRecord[]; waiting?: boolean; start?: string[]; sort?: Sort<ReviewColumn> | null }) {
      const [reviewFilter, onReviewFilter] = useState(start)
      const data = { ...HISTORY, requests, truncated: { ...HISTORY.truncated, waiting } }
      return (
        <MetricsView
          week={{ data: DATA, loading: false, failed: false, load: vi.fn() }} history={{ data, loading: false, failed: false, load: vi.fn() }}
          now={NOW} notice={null} {...GRID} reviewFilter={reviewFilter} onReviewFilter={onReviewFilter} reviewSort={sort} onClose={onClose} onOpen={vi.fn()}
        />
      )
    }
    const button = () => region(REVIEWS).querySelector<HTMLButtonElement>('.mt-pick')!
    const open = () => { fireEvent.click(button()); return screen.getByRole('menu') }
    const items = () => within(screen.getByRole('menu')).getAllByRole('menuitemcheckbox').map((i) => [i.textContent, i.getAttribute('aria-checked')])
    const tick = (name: RegExp) => fireEvent.click(within(screen.getByRole('menu')).getByRole('menuitemcheckbox', { name }))
    const numbers = () => rows(REVIEWS).map((r) => r[0]!.split(' ')[0])
    const pill = () => region(REVIEWS).querySelector('.mt-count')?.textContent ?? null

    it('starts with all of them, and lists you and each team with its count', () => {
      render(<Chosen />)
      expect(button()).toHaveTextContent(/^All requests$/)
      expect(button()).toHaveAttribute('aria-haspopup', 'menu')
      open()
      expect(items()).toEqual([['All requests4', 'true'], ['Me1', 'false'], ['platform3', 'false'], ['web-owners1', 'false']])
      expect([numbers(), pill()]).toEqual([['#1', '#2', '#3', '#4'], '4'])
    })

    it('shows those ticked together, each once, and stays open; the last one off, or All requests, is all', () => {
      render(<Chosen />)
      open()
      tick(/^web-owners/)
      expect([button().textContent, numbers(), pill()]).toEqual(['web-owners', ['#3'], '1'])
      tick(/^platform/)
      expect([button().textContent, numbers(), pill()]).toEqual(['2 selected', ['#2', '#3', '#4'], '3'])
      // Still in the order it opened in.
      expect(items().map(([name]) => name)).toEqual(['All requests4', 'Me1', 'platform3', 'web-owners1'])
      tick(/^platform/)
      tick(/^web-owners/)
      expect([button().textContent, numbers()]).toEqual(['All requests', ['#1', '#2', '#3', '#4']])
      tick(/^Me/)
      tick(/^All requests/)
      expect(items().map(([, on]) => on)).toEqual(['true', 'false', 'false', 'false'])
    })

    it('opens with those ticked first, moves by arrow keys, and closes on Esc without leaving the page', () => {
      render(<Chosen start={['acme/web-owners']} />)
      open()
      expect(items().map(([name]) => name)).toEqual(['All requests4', 'web-owners1', 'Me1', 'platform3'])
      const menu = screen.getByRole('menu')
      expect(document.activeElement).toHaveTextContent('All requests')
      fireEvent.keyDown(document.activeElement!, { key: 'ArrowDown' })
      expect(document.activeElement).toHaveTextContent('web-owners')
      fireEvent.keyDown(document.activeElement!, { key: 'End' })
      expect(document.activeElement).toHaveTextContent('platform')
      fireEvent.keyDown(document.activeElement!, { key: 'ArrowDown' })
      expect(document.activeElement).toHaveTextContent('All requests')
      fireEvent.keyDown(document.activeElement!, { key: 'Escape' })
      expect(menu).not.toBeInTheDocument()
      expect(button()).toHaveFocus()
    })

    it.each<[string[], string, string]>([
      [['me'], 'Me', 'Nobody is asking you by name'], [['acme/docs'], 'docs', 'No open requests to docs'],
      [['acme/docs', 'acme/design'], '2 selected', 'No open requests to these'],
    ])('says who has none for %s, keeping the choice and its menu', (start, label, line) => {
      render(<Chosen start={start} requests={REQUESTS.slice(1)} />)
      expect(within(region(REVIEWS)).getByText(line)).toBeInTheDocument()
      expect([button().textContent, pill()]).toEqual([label, null])
      open()
      if (start.length === 1 && start[0] !== 'me') expect(items()).toContainEqual(['docs0', 'true'])
      expect(region(REVIEWS).querySelector<HTMLElement>('.mt-list')!.style.getPropertyValue('--least')).toBe('3')
    })

    it('keeps what it opened with until it closes: focus stays, and Esc closes the menu, not the page', () => {
      const onClose = vi.fn()
      render(<Chosen start={['acme/gone']} onClose={onClose} />)
      open()
      const gone = within(screen.getByRole('menu')).getByRole('menuitemcheckbox', { name: /^gone/ })
      gone.focus()
      fireEvent.click(gone)
      expect(items()).toEqual([['All requests4', 'true'], ['gone0', 'false'], ['Me1', 'false'], ['platform3', 'false'], ['web-owners1', 'false']])
      expect(gone).toHaveFocus()
      fireEvent.keyDown(document.activeElement!, { key: 'Escape' })
      expect(screen.queryByRole('menu')).toBeNull()
      expect(onClose).not.toHaveBeenCalled()
      open()
      expect(items()).toHaveLength(4)
    })

    it('calls a team what its menu does when it has none', () => {
      const requests = [of(1, 1), of(2, 2, 'acme-labs/web')]
      const { unmount } = render(<Chosen start={['acme/web']} requests={requests} />)
      expect(button()).toHaveTextContent(/^acme\/web$/)
      expect(within(region(REVIEWS)).getByText('No open requests to acme/web')).toBeInTheDocument()
      unmount()
      render(<Chosen start={['team']} requests={requests} />)
      expect(button()).toHaveTextContent(/^A team$/)
      expect(within(region(REVIEWS)).getByText('No open requests to a team')).toBeInTheDocument()
    })

    it('has no menu with no requests at all', () => {
      render(<Chosen requests={[]} start={['me']} />)
      expect(within(region(REVIEWS)).getByText('No open review requests')).toBeInTheDocument()
      expect(button()).toBeNull()
    })

    it('marks the count when the list was cut, chosen or not, and leaves the measures to all of them', () => {
      const requests = [...HISTORY.requests, ...REQUESTS]
      const { unmount } = render(<Chosen requests={requests} waiting />)
      const measured = cell('Review time').textContent
      expect(pill()).toBe('7+')
      open()
      tick(/^platform/)
      expect(pill()).toBe('3+')
      expect(cell('Review time').textContent).toBe(measured)
      expect(screen.getByText('Showing part of the review requests waiting for you.')).toBeInTheDocument()
      unmount()
    })

    it('goes to the top of the list and keeps the sort', () => {
      render(<Chosen requests={[...REQUESTS, of(5, 5, 'acme/platform'), of(6, 6, 'acme/platform'), of(7, 7, 'acme/platform')]} sort={{ column: 'author', dir: 'asc' }} />)
      const list = screen.getByRole('group', { name: `${REVIEWS}, all rows` })
      list.scrollTop = 60
      open()
      tick(/^platform/)
      expect(list.scrollTop).toBe(0)
      expect(within(region(REVIEWS)).getByRole('columnheader', { name: 'Author' })).toHaveAttribute('aria-sort', 'ascending')
    })
  })

  describe('counting only some repositories', () => {
    const OWN = 'jo-park/notes'
    const own = <T extends { url: string }>(x: T) => ({ ...x, repo: OWN, url: x.url.replace(/github\.com\/[^/]+\/[^/]+/, `github.com/${OWN}`) })
    const MIXED: MetricsHistory = {
      ...HISTORY, merged: [...HISTORY.merged, own(merged(900, TUE, HOUR))], closedIssues: [...HISTORY.closedIssues, own(closed(901, TUE))],
      requests: [...HISTORY.requests, { ...own(request(902, 'Mine', 'ria-ng', TUE, null)), byName: false, teams: ['jo-park/friends'] }],
      openPulls: [...HISTORY.openPulls, own(openPull(903, 'Garden plan', HOUR))],
    }
    const WEEK_DATA: RecapData = { ...DATA, items: [...OPEN, item(904, 30 * DAY, { repo: OWN })] }
    const load = vi.fn()
    function Scoped({ start = [], history = MIXED }: { start?: string[]; history?: MetricsHistory }) {
      const [scope, onScope] = useState(start)
      return (
        <MetricsView
          week={{ data: WEEK_DATA, loading: false, failed: false, load }} history={{ data: history, loading: false, failed: false, load }}
          now={NOW} notice={null} {...GRID} scope={scope} onScope={onScope} onClose={vi.fn()} onOpen={vi.fn()}
        />
      )
    }
    const button = () => document.querySelector<HTMLButtonElement>('.mt-head .mt-pick')!
    const items = () => within(screen.getByRole('menu')).getAllByRole('menuitemcheckbox').map((i) => [i.textContent, i.getAttribute('aria-checked')])
    const tick = (name: RegExp) => fireEvent.click(within(screen.getByRole('menu')).getByRole('menuitemcheckbox', { name }))
    const page = () => document.querySelector('.mt-scroll')!.textContent

    it('leaves every measure as if the others were not there, asking GitHub nothing', () => {
      const { unmount } = view()
      const without = page()
      unmount()
      render(<Scoped />)
      load.mockClear()
      expect(page()).not.toBe(without)
      expect(button()).toHaveTextContent(/^All repositories$/)
      fireEvent.click(button())
      expect(items().map(([, on]) => on)).toEqual(['true', ...items().slice(1).map(() => 'false')])
      tick(/^acme, \d/)
      expect(button()).toHaveTextContent(/^acme$/)
      expect(page()).toBe(without)
      expect(load).not.toHaveBeenCalled()
      // Its requests' team is gone from the other menu too, as is its owner's open work.
      tick(/^acme, \d/)
      tick(/^jo-park, \d/)
      expect(cell('Work in progress')).toHaveTextContent('oldest 30d')
      expect(rows('Your open pull requests').map((r) => r[0])).toEqual(['#903 Garden plan'])
      expect(region('Review requests to you').querySelector('.mt-count')).toHaveTextContent('1')
    })

    it('ticks an owner for all of theirs, and leaves the others ticked when one goes', () => {
      render(<Scoped />)
      fireEvent.click(button())
      tick(/^acme, \d/)
      const names = items().map(([name]) => name!.replace(/\d+$/, ''))
      expect(names).toEqual(['All repositories', 'acme', 'app', 'api', 'jo-park', 'notes'])
      expect(items().map(([, on]) => on)).toEqual(['false', 'true', 'true', 'true', 'false', 'false'])
      tick(/^acme\/app/)
      expect(items().map(([, on]) => on)).toEqual(['false', 'mixed', 'false', 'true', 'false', 'false'])
      expect(button()).toHaveTextContent(/^acme\/api$/)
      tick(/^jo-park\/notes/)
      expect(button()).toHaveTextContent(/^2 selected$/)
      tick(/^All repositories/)
      expect(button()).toHaveTextContent(/^All repositories$/)
    })

    it('groups each owner\'s, says a repository in full, and marks an owner chosen in part', () => {
      render(<Scoped />)
      fireEvent.click(button())
      const menu = within(screen.getByRole('menu'))
      const groups = menu.getAllByRole('group')
      expect(groups.map((g) => g.getAttribute('aria-label'))).toEqual(['acme', 'jo-park'])
      expect(within(groups[0]).getAllByRole('menuitemcheckbox').map((i) => i.getAttribute('aria-label') ?? i.textContent!.replace(/\d+$/, ''))).toEqual([expect.stringMatching(/^acme, \d+$/), expect.stringMatching(/^acme\/app, \d+$/), expect.stringMatching(/^acme\/api, \d+$/)])
      const owner = within(groups[0]).getAllByRole('menuitemcheckbox')[0]
      const mark = () => owner.querySelector('.tick')!.innerHTML
      const off = mark()
      tick(/^acme\/app/)
      const part = mark()
      expect(owner).toHaveAttribute('aria-checked', 'mixed')
      fireEvent.click(owner)
      expect(owner).toHaveAttribute('aria-checked', 'true')
      expect(new Set([off, part, mark()]).size).toBe(3)
    })

    it('ticks what it keeps with its owner, and unticks it alone', () => {
      render(<Scoped start={['acme/gone']} />)
      fireEvent.click(button())
      const state = () => Object.fromEntries(items().map(([name, on]) => [name!.replace(/\d+$/, ''), on]))
      tick(/^acme, \d/)
      expect(state()).toMatchObject({ acme: 'true', app: 'true', gone: 'true' })
      tick(/^acme\/gone/)
      expect(state()).toMatchObject({ acme: 'mixed', app: 'true', api: 'true', gone: 'false' })
      // Another one unticked leaves it ticked, as any other.
      tick(/^acme, \d/)
      tick(/^acme\/app/)
      expect(state()).toMatchObject({ acme: 'mixed', app: 'false', api: 'true', gone: 'true' })
    })

    it('puts what arrives while it is open last among its owner\'s, and a new owner last', () => {
      const { rerender } = render(<Scoped />)
      fireEvent.click(button())
      const more = [['acme/new', 1], ['acme/new', 2], ['acme/new', 3], ['zed/tool', 4]] as const
      const merges = more.map(([repo, n]) => ({ ...merged(700 + n, TUE, HOUR), repo, url: `https://github.com/${repo}/pull/${n}` }))
      rerender(<Scoped history={{ ...MIXED, merged: [...merges, ...MIXED.merged] }} />)
      expect(items().map(([name]) => name!.replace(/\d+$/, ''))).toEqual(['All repositories', 'acme', 'app', 'api', 'new', 'jo-park', 'notes', 'zed', 'tool'])
      // One gone again keeps its place among them too.
      rerender(<Scoped history={{ ...MIXED, merged: merges, openPulls: [], requests: [], closedIssues: [] }} />)
      expect(items().map(([name]) => name!.replace(/\d+$/, ''))).toEqual(['All repositories', 'acme', 'app', 'api', 'new', 'jo-park', 'notes', 'zed', 'tool'])
    })

    it('goes back to the top of both lists', () => {
      const openPulls = Array.from({ length: 9 }, (_, i) => openPull(i + 1, 'A', DAY))
      const requests = Array.from({ length: 9 }, (_, i) => ({ ...request(i + 1, 'B', 'ria-ng', TUE, null), repo: 'acme/api' }))
      render(<Scoped history={{ ...MIXED, openPulls, requests }} />)
      const lists = () => ['Your open pull requests', 'Review requests to you'].map((name) => screen.getByRole('group', { name: `${name}, all rows` }))
      for (const l of lists()) l.scrollTop = 37
      fireEvent.click(button())
      tick(/^acme, \d/)
      expect(lists().map((l) => l.scrollTop)).toEqual([0, 0])
    })

    it('shows its empty states, and its menu, when nothing is left', () => {
      render(<Scoped start={['old-club/*']} />)
      expect(within(region('Review requests to you')).getByText('No open review requests')).toBeInTheDocument()
      expect(cell('Throughput')).toHaveTextContent('nothing finished yet')
      fireEvent.click(button())
      expect(items().pop()).toEqual(['old-club0', 'true'])
      const gone = within(screen.getByRole('menu')).getByRole('menuitemcheckbox', { name: /^old-club/ })
      gone.focus()
      fireEvent.click(gone)
      expect(items().pop()).toEqual(['old-club0', 'false'])
      expect(gone).toHaveFocus()
      fireEvent.click(gone)
      expect(button()).toHaveTextContent(/^old-club$/)
      tick(/^All repositories/)
      expect(rows('Your open pull requests')).toHaveLength(4)
    })

    it('keeps the menu when the only thing in it is unticked', () => {
      function Bare() {
        const [scope, onScope] = useState(['old-club/*'])
        return (
          <MetricsView
            week={{ data: { ...DATA, items: [] }, loading: false, failed: false, load }} history={{ data: EMPTY, loading: false, failed: false, load }}
            now={NOW} notice={null} {...GRID} scope={scope} onScope={onScope} onClose={vi.fn()} onOpen={vi.fn()}
          />
        )
      }
      render(<Bare />)
      fireEvent.click(button())
      const gone = within(screen.getByRole('menu')).getByRole('menuitemcheckbox', { name: /^old-club/ })
      gone.focus()
      fireEvent.click(gone)
      expect(gone).toHaveFocus()
      expect(items()).toEqual([['All repositories', 'true'], ['old-club0', 'false']])
    })

    it('has no menu with nothing to choose from', () => {
      view({ history: { data: EMPTY }, week: { data: { ...DATA, items: [] } } })
      expect(button()).toBeNull()
    })
  })

  it('says a cut list of open pull requests has more than it counts', () => {
    view({ history: { data: { ...HISTORY, truncated: { ...HISTORY.truncated, open: true } } } })
    expect(region('Your open pull requests').querySelector('.mt-count')).toHaveTextContent(/^3\+$/)
    expect(region('Review requests to you').querySelector('.mt-count')).toHaveTextContent(/^3$/)
  })

  it('counts each list beside its title, no pill for an empty one', () => {
    const { unmount } = view()
    expect(region('Your open pull requests').querySelector('.mt-count')).toHaveTextContent(/^3$/)
    expect(region('Review requests to you').querySelector('.mt-count')).toHaveTextContent(/^3$/)
    unmount()
    view({ history: { data: EMPTY } })
    expect(document.querySelector('.mt-count')).toBeNull()
  })

  it('scrolls a list only past 3 open pull requests and 4 review requests, reachable by keyboard', () => {
    const { unmount, container } = view()
    expect(container.querySelector('.mt-rows')).toBeNull()
    unmount()
    view(withHistory({ openPulls: [...HISTORY.openPulls, openPull(1, 'A', DAY)], requests: [...HISTORY.requests, request(2, 'B', 'ria-ng', TUE, null), request(3, 'C', 'ria-ng', TUE, null)] }))
    for (const [name, count, shown] of [['Your open pull requests', 4, '3'], ['Review requests to you', 5, '4']] as const) {
      const scroller = within(region(name)).getByRole('group', { name: `${name}, all rows` })
      expect(scroller).toHaveAttribute('tabindex', '0')
      expect(scroller.style.getPropertyValue('--shown')).toBe(shown)
      expect(rows(name)).toHaveLength(count)
      expect(region(name).querySelector('.mt-count')).toHaveTextContent(String(count))
    }
  })

  it('colours better green, worse amber, too few grey with "too few to compare"', () => {
    const { container, unmount } = view()
    expect(cell('Throughput').querySelector('.mt-delta')).toHaveClass('ok')
    expect(cell('PR cycle time').querySelector('.mt-delta')).toHaveClass('ok')
    expect(cell('Work in progress').querySelector('.mt-delta')).toHaveClass('due')
    expect(container.querySelector('.mt-strip .bad')).toBeNull()
    unmount()
    const slower = view({ history: { data: { ...HISTORY, merged: HISTORY.merged.map((p) => (p.number > 200 ? { ...p, createdAt: ago(98 * HOUR, Date.parse(p.mergedAt)) } : p)) } } })
    expect(cell('PR cycle time').querySelector('.mt-delta')).toHaveClass('due')
    expect(cell('PR cycle time')).toHaveTextContent('+100%')
    slower.unmount()
    view({ history: { data: { ...HISTORY, merged: HISTORY.merged.slice(0, -2) } } })
    const few = cell('PR cycle time').querySelector('.mt-delta')!
    expect(few).toHaveTextContent('too few to compare')
    expect(few).not.toHaveClass('ok')
    expect(few).not.toHaveClass('due')
  })

  it('keeps the pull request and issue split to Finished per week', () => {
    view()
    expect(cell('Throughput')).not.toHaveTextContent(/merged|closed/)
    expect(region('Finished per week')).not.toHaveTextContent('usual')
    expect(region('Finished per week')).toHaveTextContent('so far')
    expect(region('Open work by age')).not.toHaveTextContent('4 items')
  })

  it('lists open pull requests newest first, with size, checks, review and waiting on', () => {
    view()
    expect(rows('Your open pull requests')).toEqual([
      ['#421 Cache project metadata', 'acme/api', '5h', '+61 −12', 'failing', 'none yet', 'you'],
      ['#418 Retry board fetch on 502', 'acme/api', '2d 3h', '+142 −38', 'passing', 'requested', 'sam-lee +1'],
      ['#409 Split settings', 'acme/api', '4d 1h', '+388 −240', 'running', 'changes asked', 'you'],
    ])
    expect(screen.getByText('failing')).toHaveClass('bad')
    expect(screen.getByText('changes asked')).toHaveClass('due')
  })

  it('names the review state of a draft and an approved pull request, and a dash for no checks', () => {
    const openPulls = [openPull(1, 'A', DAY, { isDraft: true, checks: 'none' }), openPull(2, 'B', DAY, { reviewDecision: 'approved' })]
    view({ history: { data: { ...HISTORY, openPulls } } })
    expect(rows('Your open pull requests').map((r) => [r[4], r[5]])).toEqual([['passing', 'approved'], ['—', 'draft']])
  })

  it('lists only the review requests still waiting, latest asked first, with how long each has waited', () => {
    view()
    expect(rows('Review requests to you')).toEqual([
      ['#374 Webhook retries', 'sam-lee', 'Wed 08:00', '2h'],
      ['#368 Seat limits', 'tom-ek', 'Tue 10:00', '1d'],
      ['#365 Rate cards', 'ria-ng', '11 Dec 10:00', '5d'],
    ])
  })

  it('dates a request from before this week, whose weekday alone would mislead', () => {
    const requests = [request(9, 'Old one', 'tom-ek', '2026-12-09T09:40:00+07:00', null)]
    view({ history: { data: { ...HISTORY, requests } } })
    expect(rows('Review requests to you')).toEqual([['#9 Old one', 'tom-ek', '9 Dec 09:40', '7d']])
  })

  it('says in the footer what was cut short, after the definitions', () => {
    const { container } = view({ history: { data: { ...HISTORY, truncated: { merged: true, issues: false, requests: false, waiting: false, open: false } } } })
    const foot = container.querySelector('footer')!
    expect([...foot.children].map((c) => c.textContent)).toEqual([
      'Medians over merged pull requests and submitted reviews; usual is the median of your previous 4 weeks.',
      'Showing part of your merged pull requests.',
    ])
    expect(foot.closest('.mt-scroll')).toBeNull()
  })

  it('says how old the open work is when offline', () => {
    const { container } = view({ notice: { kind: 'offline', since: '2026-12-16T01:04:00Z' } })
    expect(container.querySelector('footer')).toHaveTextContent('Offline, open work as of 08:04.')
  })

  it('a new user: dashes for what is unknown, a true 0 open, empty charts, no NaN anywhere', () => {
    const { container } = view({ week: { data: { ...DATA, items: [] } }, history: { data: EMPTY } })
    expect([...container.querySelectorAll('.mt-n')].map((n) => n.textContent)).toEqual(['—', '—', '—', '0'])
    expect(cell('Work in progress')).toHaveTextContent('nothing open')
    expect(cell('Work in progress').querySelector('svg')).toBeNull()
    expect(container.querySelector('.mt-delta')).toBeNull()
    for (const text of ['No pull requests merged in the last 5 weeks', 'Nothing open on you', 'None open', 'Nothing finished in the last 5 weeks', 'No open review requests']) {
      expect(screen.getByText(text)).toBeInTheDocument()
    }
    expect(document.body.textContent).not.toMatch(/NaN|undefined|null/)
  })

  it('offers Try again when history failed, the board untouched', () => {
    const { container, history, onClose } = view({ history: { data: null, failed: true } })
    expect(screen.getByRole('alert')).toHaveTextContent("Couldn't load your last 5 weeks.")
    expect(container.querySelector('.mt-n, .fw-ring')).toBeNull()
    expect(container.querySelector('.fw-page')).not.toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(history.load).toHaveBeenCalledTimes(2)
    expect(onClose).not.toHaveBeenCalled()
  })

  describe('while GitHub rate-limits, with nothing to show yet', () => {
    const until = '2026-12-16T10:18:00+07:00'
    const waiting = () => view({ history: { data: null }, notice: { kind: 'rate_limited', until } })
    beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(NOW) })
    afterEach(() => { vi.useRealTimers() })

    it('says when Flow is back and why, over the page to come, with no Try again', () => {
      const { container, onClose } = waiting()
      expect(screen.getByRole('alert')).toHaveTextContent('Flow is back at 10:18')
      expect(screen.getByRole('alert')).toHaveTextContent(/GitHub limits .* loads by itself/)
      expect(screen.queryByRole('progressbar')).toBeNull()
      expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull()
      // The page behind is a picture only: nothing in it is read out as a panel of the page.
      expect(container.querySelector('.fw-page')).toHaveAttribute('aria-hidden', 'true')
      expect(screen.queryByRole('region')).toBeNull()
      fireEvent.click(screen.getByRole('button', { name: 'Back to the board' }))
      expect(onClose).toHaveBeenCalledTimes(1)
    })

    it('counts the minutes down, outside what is announced', () => {
      const { container } = waiting()
      const ring = container.querySelector('.fw-ring')!
      expect(ring).toHaveTextContent('18min')
      expect(screen.getByRole('alert')).not.toContainElement(ring as HTMLElement)
      act(() => { vi.advanceTimersByTime(5 * MIN) })
      expect(ring).toHaveTextContent('13min')
      // Past the time, until the first sync after it lands.
      act(() => { vi.advanceTimersByTime(14 * MIN) })
      expect(ring).toHaveTextContent('0min')
      expect(screen.getByRole('alert')).toHaveTextContent('Flow is back any moment')
    })
  })

  it('keeps an earlier history on the page when a later load failed, saying so', () => {
    view({ history: { failed: true } })
    expect(cell('Throughput')).toHaveTextContent('7')
    expect(screen.getAllByRole('button', { name: 'Try again' })).toHaveLength(1)
  })

  it('goes back with Esc or the back button; has no tooltips', () => {
    const { onClose, container } = view()
    const esc = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
    document.dispatchEvent(esc)
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(esc.defaultPrevented).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: 'Back to board' }))
    expect(onClose).toHaveBeenCalledTimes(2)
    expect(container.querySelector('[title], title')).toBeNull()
  })
})
