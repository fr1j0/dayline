import { describe, expect, it } from 'vitest'
import type { Board, Card, Lane, ProjectMeta, ReviewItem, RowKind, WorkItem } from '../domain/types'
import { doneThisWeek, recapStart, type RecapData } from './recap'
import { weekMetrics } from './metrics'

// Invented repos, titles and logins. TZ is Asia/Bangkok (+07:00) for every test.
const meta = (id: string, title: string, colorIndex = 0): ProjectMeta => ({
  id, number: 1, title, owner: 'acme', url: `https://github.com/orgs/acme/projects/${id}`, colorIndex, statusFields: [],
  iteration: null, size: null, estimateFieldName: null, targetDateFieldName: null, priority: null,
})
const PROJECTS = [meta('P_app', 'the mobile app'), meta('P_ds', 'Design system', 1)]

function item(number: number, title: string, over: Partial<WorkItem> & { project?: string | null } = {}): WorkItem {
  const { project = 'P_app', ...rest } = over
  return {
    id: `I_${number}`, kind: 'issue', number, repo: 'acme/app', title, url: `https://github.com/acme/app/issues/${number}`,
    state: 'open', closedReason: null, closedAt: null, updatedAt: '2026-12-15T10:00:00Z', issueType: null, labels: [],
    reasons: ['assigned'], parentId: null, subIssues: [], subIssuesTotal: 0, pulls: [], people: [],
    projectValues: project === null ? [] : [{
      projectId: project, updatedAt: '2026-12-15T10:00:00Z', status: null, iterationId: null, size: null, estimate: null,
      targetDate: null, priority: null,
    }],
    ...rest,
  }
}
/** An issue closed as completed at `closedAt`. */
const closed = (n: number, title: string, closedAt: string, over: Parameters<typeof item>[2] = {}) =>
  item(n, title, { state: 'closed', closedReason: 'completed', closedAt, ...over })
function pr(n: number, title: string, over: Parameters<typeof item>[2] = {}): WorkItem {
  const state = over.state ?? 'merged'
  const url = `https://github.com/acme/app/pull/${n}`
  return item(n, title, {
    kind: 'pr', url, reasons: ['created'], state,
    pulls: [{ number: n, url, state: state as 'open' | 'merged', isDraft: false, checks: 'pass', reviewDecision: 'review_required' }],
    ...over,
  })
}
const review = (n: number, dates: string[]): ReviewItem => ({
  pr: pr(n, `Review ${n}`, { reasons: ['review'], state: 'open' }), reviewState: 'submitted', requestedBy: 'sam-lee',
  submittedAt: dates[dates.length - 1] ?? null, submittedDates: dates,
})

function board(progress: WorkItem[] = []): Board {
  const lanes = (): Record<Lane, Card[]> => ({ next: [], progress: [], done: [] })
  const cells: Record<RowKind, Record<Lane, Card[]>> = { bugs: lanes(), work: lanes(), reviews: lanes() }
  for (const it of progress) {
    const row: RowKind = it.issueType === 'Bug' ? 'bugs' : 'work'
    cells[row].progress.push({
      key: it.id, item: it, row, lane: 'progress', isBug: row === 'bugs', project: null, alsoIn: 0, signal: null, parent: null,
    })
  }
  return {
    mode: { kind: 'week', weekdays: [], todayIndex: 2, doneSince: '2026-12-09' }, cells, needsYou: 0, generatedAt: '', day: null,
  }
}

const data = (over: Partial<RecapData> = {}): RecapData => ({ items: [], reviews: [], projects: PROJECTS, board: board(), ...over })

const WED = new Date('2026-12-16T15:00:00+07:00')
const SUN = new Date('2026-12-20T15:00:00+07:00')
const DAY = 86_400_000
const withWeek = (week: { start: 'monday' | 'sunday'; weekends: boolean }): Board => ({ ...board(), mode: { ...board().mode, week } })
const inRepo = (repo: string, n: number, closedAt: string) => closed(n, `Item ${n}`, closedAt, { repo })

describe('weekMetrics', () => {
  it('counts finished exactly as doneThisWeek does, split into pull requests and issues', () => {
    const items = [
      closed(1, 'Done issue', '2026-12-15T10:00:00+07:00'),
      pr(2, 'Merged PR', { closedAt: '2026-12-16T09:00:00+07:00' }),
      pr(3, 'Teammate PR', { closedAt: '2026-12-16T09:00:00+07:00', reasons: ['review'] }),
      closed(4, 'Last week', '2026-12-11T10:00:00+07:00'),
    ]
    const m = weekMetrics(data({ items }), WED)
    expect(m.finished.total).toBe(doneThisWeek(items, recapStart(WED), WED).length)
    expect(m.finished).toEqual({ total: 2, pulls: 1, issues: 1 })
  })

  it('counts a merged pull request that closed your issue once, by the issue', () => {
    const merged = pr(2, 'Fix it', { closedAt: '2026-12-15T11:00:00+07:00', repo: 'acme/web' })
    const issue = closed(1, 'It broke', '2026-12-15T11:00:00+07:00', { pulls: merged.pulls })
    const m = weekMetrics(data({ items: [issue, merged] }), WED)
    expect(m.finished.total).toBe(1)
    expect(m.repos).toEqual([{ name: 'app', count: 1, pulls: 0, issues: 1 }])
  })

  it("leaves other people's work out of what is open on you", () => {
    const items = [
      pr(5, 'Their PR', { state: 'open', reasons: ['review'], updatedAt: '2026-12-01T10:00:00Z' }),
      item(6, 'Mentioned', { reasons: ['mentioned'], updatedAt: '2026-12-01T10:00:00Z' }),
    ]
    const m = weekMetrics(data({ items }), WED)
    expect(m.open.total).toBe(0)
    expect(m.untouched).toBe(0)
    expect(m.openPulls.total).toBe(0)
  })

  it('does not count an issue closed as not planned as finished', () => {
    const items = [item(7, 'Nope', { state: 'closed', closedReason: 'not_planned', closedAt: '2026-12-15T10:00:00+07:00' })]
    expect(weekMetrics(data({ items }), WED).finished.total).toBe(0)
  })

  it('counts reviews once per pull request per day, caches without submittedDates too', () => {
    const old: ReviewItem = { ...review(9, []), submittedAt: '2026-12-15T10:00:00+07:00', submittedDates: undefined }
    const reviews = [review(8, ['2026-12-16T09:00:00+07:00', '2026-12-16T11:00:00+07:00', '2026-12-17T09:00:00+07:00']), old]
    const m = weekMetrics(data({ reviews }), new Date('2026-12-17T15:00:00+07:00'))
    expect(m.reviews).toEqual({ total: 3, pulls: 2 })
  })

  it('counts as untouched what is open on you with no change in more than 7 days', () => {
    const items = [
      item(10, 'Stale', { updatedAt: new Date(WED.getTime() - 7 * DAY - 60_000).toISOString() }),
      item(11, 'Fresh', { updatedAt: new Date(WED.getTime() - 6 * DAY).toISOString() }),
      pr(12, 'Mine open', { state: 'open', updatedAt: new Date(WED.getTime() - 9 * DAY).toISOString() }),
    ]
    const m = weekMetrics(data({ items }), WED)
    expect(m.open).toEqual({ total: 3, pulls: 1, issues: 2 })
    expect(m.untouched).toBe(2)
  })

  it('follows the week bar: its days, today, the days to come, weekend work hidden but counted', () => {
    const items = [closed(13, 'Friday before', '2026-12-12T10:00:00+07:00'), closed(14, 'Tuesday', '2026-12-15T10:00:00+07:00')]
    const m = weekMetrics(data({ items }), WED)
    expect(m.weekStart).toBe('2026-12-14')
    expect(m.days.map((d) => d.date)).toEqual(['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18'])
    expect(m.days.map((d) => d.finished)).toEqual([0, 1, 0, 0, 0])
    expect(m.days.filter((d) => d.today).map((d) => d.date)).toEqual(['2026-12-16'])
    expect(m.days.filter((d) => d.future).map((d) => d.date)).toEqual(['2026-12-17', '2026-12-18'])
    expect(m.finished.total).toBe(1)

    const sat = weekMetrics(data({ items: [closed(15, 'Saturday', '2026-12-19T10:00:00+07:00')] }), SUN)
    expect(sat.days).toHaveLength(6)
    expect(sat.finished.total).toBe(1)
    expect(sat.hiddenWeekend).toEqual({ finished: 1, reviews: 0 })
  })

  it('keeps today on a weekend, as the week bar does, with only the other weekend day hidden', () => {
    const items = [closed(15, 'Saturday', '2026-12-19T10:00:00+07:00'), closed(16, 'Sunday', '2026-12-20T09:00:00+07:00')]
    const m = weekMetrics(data({ items }), SUN)
    expect(m.days.map((d) => d.date)).toEqual(['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-20'])
    expect(m.days[5]).toMatchObject({ today: true, weekend: true, finished: 1 })
    expect(m.hiddenWeekend).toEqual({ finished: 1, reviews: 0 })
  })

  it('starts a Sunday week on Sunday, its weekend shown', () => {
    const m = weekMetrics(data({ board: withWeek({ start: 'sunday', weekends: true }) }), WED)
    expect(m.days[0].date).toBe('2026-12-13')
    expect(m.days).toHaveLength(7)
    expect(m.days.filter((d) => d.weekend).map((d) => d.date)).toEqual(['2026-12-13', '2026-12-19'])
  })

  it('puts work on its local day', () => {
    // 23:30 UTC on Monday is 06:30 on Tuesday in Bangkok.
    const m = weekMetrics(data({ items: [closed(16, 'Late', '2026-12-14T23:30:00Z')] }), WED)
    expect(m.days.find((d) => d.date === '2026-12-15')!.finished).toBe(1)
  })

  it('sorts your open pull requests by their signal', () => {
    const open = (n: number, signal: Partial<WorkItem['pulls'][number]>) => {
      const p = pr(n, `PR ${n}`, { state: 'open' })
      return { ...p, pulls: [{ ...p.pulls[0], state: 'open' as const, ...signal }] }
    }
    const items = [
      open(20, { checks: 'fail', reviewDecision: 'review_required' }),
      open(21, { checks: 'pass', reviewDecision: 'approved' }),
      open(22, { checks: 'pending', reviewDecision: 'changes_requested' }),
      open(23, { checks: 'none', isDraft: true }),
      { ...pr(24, 'No signal', { state: 'open' }), pulls: [] },
    ]
    expect(weekMetrics(data({ items }), WED).openPulls)
      .toEqual({ total: 5, failing: 1, passing: 1, running: 1, changesRequested: 1, approved: 1, waiting: 1, draft: 1 })
  })

  it('names the top five repositories, then the rest as one number', () => {
    const at = '2026-12-15T10:00:00+07:00'
    const items = [
      ...[1, 2, 3].map((n) => inRepo('acme/one', n, at)), ...[4, 5].map((n) => inRepo('acme/two', n, at)),
      inRepo('acme/three', 6, at), inRepo('acme/four', 7, at), inRepo('acme/five', 8, at), inRepo('acme/six', 9, at),
      inRepo('acme/seven', 10, at),
    ]
    const m = weekMetrics(data({ items }), WED)
    expect(m.repos.map(({ name, count }) => ({ name, count }))).toEqual([
      { name: 'one', count: 3 }, { name: 'two', count: 2 }, { name: 'five', count: 1 }, { name: 'four', count: 1 },
      { name: 'seven', count: 1 },
    ])
    expect(m.otherRepos).toBe(2)
  })

  it('calls an empty week quiet', () => {
    const m = weekMetrics(data(), WED)
    expect(m.quiet).toBe(true)
    expect(m.finished.total + m.reviews.total + m.open.total + m.untouched).toBe(0)
    expect(m.days.every((d) => d.finished === 0 && d.reviews === 0)).toBe(true)
  })

  describe('what the page tells apart', () => {
    it('splits each day into pull requests merged and issues closed', () => {
      const items = [
        pr(30, 'Merged Tuesday', { closedAt: '2026-12-15T09:00:00+07:00' }),
        closed(31, 'Closed Tuesday', '2026-12-15T11:00:00+07:00'),
        closed(32, 'Closed Tuesday too', '2026-12-15T12:00:00+07:00'),
      ]
      const tue = weekMetrics(data({ items }), WED).days[1]
      expect(tue).toMatchObject({ date: '2026-12-15', finished: 3, finishedPulls: 1, finishedIssues: 2 })
    })

    it('splits each repository the same way', () => {
      const items = [
        pr(40, 'App PR', { closedAt: '2026-12-15T09:00:00+07:00' }),
        closed(41, 'App issue', '2026-12-15T10:00:00+07:00'),
        closed(42, 'Kit issue', '2026-12-15T10:00:00+07:00', { repo: 'acme/kit' }),
      ]
      expect(weekMetrics(data({ items }), WED).repos).toEqual([
        { name: 'app', count: 2, pulls: 1, issues: 1 }, { name: 'kit', count: 1, pulls: 0, issues: 1 },
      ])
    })

    it('counts open pull requests already approved apart from the ones waiting', () => {
      const items = [
        pr(50, 'Approved', { state: 'open', closedAt: null, pulls: [{ number: 50, url: 'u', state: 'open', isDraft: false, checks: 'pass', reviewDecision: 'approved' }] }),
        pr(51, 'Waiting', { state: 'open', closedAt: null }),
      ]
      expect(weekMetrics(data({ items }), WED).openPulls).toMatchObject({ total: 2, approved: 1, waiting: 1 })
    })
  })
})

describe('kind of work', () => {
  it('splits what you finished into pull requests merged, bugs fixed and tasks closed, the app\'s bug rule deciding', () => {
    const items = [
      pr(1, 'Merged', { closedAt: '2026-12-15T09:00:00+07:00' }),
      closed(2, 'Typed bug', '2026-12-15T10:00:00+07:00', { issueType: 'Bug' }),
      closed(3, 'Labelled bug', '2026-12-15T10:00:00+07:00', { labels: ['Bug'] }),
      closed(4, 'Typed task, bug label', '2026-12-15T10:00:00+07:00', { issueType: 'Task', labels: ['bug'] }),
      closed(5, 'Untyped', '2026-12-16T10:00:00+07:00'),
    ]
    const m = weekMetrics(data({ items }), WED)
    expect(m.kinds).toEqual({ pulls: 1, bugs: 2, tasks: 2 })
    expect(m.kinds.pulls + m.kinds.bugs + m.kinds.tasks).toBe(m.finished.total)
  })
})

describe('you reviewed for', () => {
  const by = (n: number, author: string, dates: string[]): ReviewItem => {
    const r = review(n, dates)
    return { ...r, pr: { ...r.pr, people: [{ login: author, avatarUrl: `https://example.test/${author}.png` }] } }
  }

  it('counts your reviews per pull request author, as the Reviews given tile counts them, most first and ties by login', () => {
    const reviews = [
      by(1, 'kim-ito', ['2026-12-14T10:00:00+07:00', '2026-12-15T10:00:00+07:00']),
      by(2, 'kim-ito', ['2026-12-16T10:00:00+07:00']),
      by(3, 'bo-diaz', ['2026-12-15T11:00:00+07:00']),
      by(4, 'al-moss', ['2026-12-15T12:00:00+07:00']),
      by(5, 'kim-ito', ['2026-12-08T10:00:00+07:00']), // last week
    ]
    const m = weekMetrics(data({ reviews }), WED)
    expect(m.reviewedFor.map((p) => [p.person.login, p.reviews])).toEqual([['kim-ito', 3], ['al-moss', 1], ['bo-diaz', 1]])
    expect(m.reviewedFor.reduce((n, p) => n + p.reviews, 0)).toBe(m.reviews.total)
    expect(m.teammates).toBe(3)
  })

  it('leaves the Reviews given tile as it was: the same reviews, on the same pull requests', () => {
    const reviews = [by(1, 'kim-ito', ['2026-12-15T10:00:00+07:00']), by(2, 'bo-diaz', ['2026-12-15T11:00:00+07:00'])]
    expect(weekMetrics(data({ reviews }), WED).reviews).toEqual({ total: 2, pulls: 2 })
  })

  it('names the top five and counts the rest', () => {
    const reviews = ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((l, n) => by(n + 1, `${l}-x`, ['2026-12-15T10:00:00+07:00']))
    const m = weekMetrics(data({ reviews }), WED)
    expect(m.reviewedFor).toHaveLength(5)
    expect(m.otherTeammates).toBe(2)
    expect(m.teammates).toBe(7)
  })

  it('leaves out a review whose pull request has no author it knows', () => {
    const m = weekMetrics(data({ reviews: [review(1, ['2026-12-15T10:00:00+07:00'])] }), WED)
    expect(m.reviewedFor).toEqual([])
    expect(m.teammates).toBe(0)
  })
})
