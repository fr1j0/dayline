import { describe, expect, it } from 'vitest'
import type { HistoryIssue, HistoryPull, MetricsHistory, OpenPull, ReviewRequestRecord, WeekRule, WorkItem } from '../domain/types'
import { compareWith, CYCLE_BUCKETS, cycleGrid, engineeringMetrics, formatDuration, median, p90, shareStep } from './engineering'

const MONDAY: WeekRule = { start: 'monday', weekends: false }
const SUNDAY: WeekRule = { start: 'sunday', weekends: false }
const H = 3600e3
const D = 864e5
// Wednesday 2026-12-16 10:00 local; this week began Monday 2026-12-14.
const now = new Date(2026, 11, 16, 10, 0)

/** A local moment as an ISO string: at('2026-12-14', 9, 30) is 09:30 that day, local. */
const at = (day: string, h = 12, m = 0) => {
  const [y, mo, d] = day.split('-').map(Number)
  return new Date(y, mo - 1, d, h, m).toISOString()
}

const history = (over: Partial<MetricsHistory> = {}): MetricsHistory => ({
  since: '2026-11-16', fetchedAt: now.toISOString(),
  merged: [], closedIssues: [], requests: [], openPulls: [],
  truncated: { merged: false, issues: false, requests: false, open: false },
  ...over,
})
let n = 0
const pull = (mergedAt: string, createdAt = mergedAt): HistoryPull => {
  n += 1
  return { url: `https://github.com/acme/app/pull/${n}`, repo: 'acme/app', number: n, title: `Change ${n}`, createdAt, mergedAt }
}
const issue = (closedAt: string, pullUrls: string[] = [], closedReason: HistoryIssue['closedReason'] = 'completed'): HistoryIssue => {
  n += 1
  return { url: `https://github.com/acme/api/issues/${n}`, closedAt, closedReason, pullUrls }
}
const request = (requestedAt: string, reviewedAt: string | null, author = 'sam-lee'): ReviewRequestRecord => {
  n += 1
  return { url: `https://github.com/acme/api/pull/${n}`, repo: 'acme/api', number: n, title: `Review ${n}`, author, requestedAt, reviewedAt }
}
const openPull = (over: Partial<OpenPull> = {}): OpenPull => {
  n += 1
  return {
    url: `https://github.com/acme/app/pull/${n}`, repo: 'acme/app', number: n, title: `Open ${n}`,
    createdAt: at('2026-12-10'), updatedAt: at('2026-12-15'), additions: 10, deletions: 2, isDraft: false, checks: 'pass',
    reviewDecision: null, requestedReviewers: [], ...over,
  }
}
const item = (over: Partial<WorkItem>): WorkItem => {
  n += 1
  return {
    id: `i${n}`, kind: 'issue', number: n, repo: 'acme/app', title: `Item ${n}`, url: `https://github.com/acme/app/issues/${n}`,
    state: 'open', closedReason: null, closedAt: null, updatedAt: now.toISOString(),
    issueType: null, labels: [], reasons: ['assigned'], projectValues: [], parentId: null,
    subIssues: [], subIssuesTotal: 0, pulls: [], people: [], ...over,
  }
}

describe('formatDuration', () => {
  it('formats durations as the two largest units', () => {
    expect([28 * H, 4 * D + H, 3 * H + 600e3, 45 * 60e3, 2 * D].map(formatDuration)).toEqual(['1d 4h', '4d 1h', '3h 10m', '45m', '2d'])
  })
})

describe('median and p90', () => {
  it('takes the middle, the mean of two middles, and the nearest rank', () => {
    expect([median([]), median([3, 1, 2]), median([4, 1, 3, 2])]).toEqual([null, 2, 2.5])
    expect([p90([]), p90([5]), p90([1, 2, 3, 4]), p90(Array.from({ length: 10 }, (_, i) => i + 1))]).toEqual([null, 5, 4, 9])
  })
})

describe('compareWith', () => {
  it('compares with usual: better, worse past 10%, same within it', () => {
    expect(compareWith(7, 5, 'higher', true)).toEqual({ kind: 'better', pct: 40 })
    expect(compareWith(28, 49, 'lower', true)).toEqual({ kind: 'better', pct: -43 })
    expect(compareWith(60, 49, 'lower', true)).toEqual({ kind: 'worse', pct: 22 })
    expect(compareWith(52, 49, 'lower', true)).toEqual({ kind: 'same', pct: 6 })
  })
  it('few items never judge; nothing at all is none', () => {
    expect(compareWith(1, 5, 'higher', false)).toEqual({ kind: 'few', pct: null })
    expect(compareWith(null, 5, 'higher', true)).toEqual({ kind: 'none', pct: null })
  })
})

describe('cycleGrid', () => {
  const M = 60e3
  const only = (ms: number) => CYCLE_BUCKETS[cycleGrid([{ week: 0, ms }])[0].indexOf(1)].label
  it('puts a bound in the bucket it opens, and the moment before it in the one it closes', () => {
    expect(CYCLE_BUCKETS.map((b) => b.label)).toEqual(['<15m', '15m–1h', '1–4h', '4–12h', '12h–1d', '1–3d', '3–7d', '7d+'])
    const bounds = [15 * M, H, 4 * H, 12 * H, D, 3 * D, 7 * D]
    expect(bounds.map(only)).toEqual(['15m–1h', '1–4h', '4–12h', '12h–1d', '1–3d', '3–7d', '7d+'])
    expect(bounds.map((ms) => only(ms - 1))).toEqual(['<15m', '15m–1h', '1–4h', '4–12h', '12h–1d', '1–3d', '3–7d'])
    expect([0, -M, 400 * D].map(only)).toEqual(['<15m', '<15m', '7d+'])
  })
  it('counts each week on its own row', () => {
    const grid = cycleGrid([{ week: 0, ms: H }, { week: 4, ms: H }, { week: 4, ms: 2 * H }, { week: 4, ms: M }])
    expect(grid).toEqual([[0, 0, 1, 0, 0, 0, 0, 0], Array(8).fill(0), Array(8).fill(0), Array(8).fill(0), [1, 0, 2, 0, 0, 0, 0, 0]])
    expect(cycleGrid([])).toEqual(Array(5).fill(Array(8).fill(0)))
  })
  it('shades by share in four steps', () => {
    expect([0.01, 0.1, 0.19, 0.2, 0.34, 0.35, 1].map(shareStep)).toEqual([1, 2, 2, 3, 3, 4, 4])
  })
})

describe('engineeringMetrics', () => {
  // Each earlier week (Mondays 11-16, 11-23, 11-30, 12-07): 2 finished by Wednesday 10:00, 6 by Friday.
  const earlier = [
    ['2026-11-16', '2026-11-17', '2026-11-19', '2026-11-19', '2026-11-20', '2026-11-20'],
    ['2026-11-23', '2026-11-24', '2026-11-26', '2026-11-26', '2026-11-27', '2026-11-27'],
    ['2026-11-30', '2026-12-01', '2026-12-03', '2026-12-03', '2026-12-04', '2026-12-04'],
    ['2026-12-07', '2026-12-08', '2026-12-10', '2026-12-10', '2026-12-11', '2026-12-11'],
  ].flat().map((day) => pull(at(day)))

  it('compares throughput with earlier weeks at the same point of the week', () => {
    const merged = [...earlier, pull(at('2026-12-14')), pull(at('2026-12-14')), pull(at('2026-12-15'))]
    // A merge after "now" (Wednesday afternoon) is not this week so far.
    merged.push(pull(at('2026-12-16', 15)))
    const m = engineeringMetrics(history({ merged }), [], now, MONDAY)
    expect(m.throughput.usual).toBe(2)
    expect(m.throughput.now).toBe(3)
    expect(m.throughput.change).toEqual({ kind: 'better', pct: 50 })
    expect(m.throughput.weeks.map((w) => w.pulls + w.issues)).toEqual([6, 6, 6, 6, 3])
    expect(m.throughput.weeks.map((w) => w.label)).toEqual(['W47', 'W48', 'W49', 'W50', 'now'])
    expect(m.throughput.weeks.map((w) => w.start)).toEqual(['2026-11-16', '2026-11-23', '2026-11-30', '2026-12-07', '2026-12-14'])
    expect(m.throughput.weeks.map((w) => w.now)).toEqual([false, false, false, false, true])
    expect(m.weekStart).toBe('2026-12-14')
    expect(m.asOf).toBe('Wed 10:00')
  })

  it('does not count a merged PR that closes a counted issue', () => {
    const closing = pull(at('2026-12-15'))
    const m = engineeringMetrics(history({
      merged: [closing, pull(at('2026-12-15', 14))],
      closedIssues: [issue(at('2026-12-15', 15), [closing.url]), issue(at('2026-12-15', 16), [], 'not_planned')],
    }), [], now, MONDAY)
    const thisWeek = m.throughput.weeks[4]
    expect([thisWeek.pulls, thisWeek.issues]).toEqual([1, 1])
    expect(m.throughput.now).toBe(2)
  })

  it('groups by local week: Sunday 23:30 local is the week before', () => {
    // 2026-12-13T16:30:00Z is Sunday 23:30 in Bangkok; a UTC reading would call it Sunday 16:30, still last week,
    // so also pin Monday 00:30 local (2026-12-13T17:30:00Z), which is this week even though its UTC date is Sunday.
    const m = engineeringMetrics(history({ merged: [pull('2026-12-13T16:30:00Z'), pull('2026-12-13T17:30:00Z')] }), [], now, MONDAY)
    expect(m.throughput.weeks.map((w) => w.pulls)).toEqual([0, 0, 0, 1, 1])
  })

  it('counts weeks from Sunday when the week rule says so', () => {
    const m = engineeringMetrics(history({ merged: [pull(at('2026-12-13', 9))] }), [], now, SUNDAY)
    expect(m.weekStart).toBe('2026-12-13')
    expect(m.throughput.now).toBe(1)
  })

  it('cycle time: this week median, usual from the 4 weeks pooled, p90 this week\'s', () => {
    const earlierPulls = [1, 2, 3, 4].map((days, k) => {
      const mergedAt = at(['2026-11-17', '2026-11-24', '2026-12-01', '2026-12-08'][k])
      return pull(mergedAt, new Date(new Date(mergedAt).getTime() - days * D).toISOString())
    })
    const thisWeek = [10, 20, 30].map((hours) => pull(at('2026-12-15', 12), new Date(new Date(at('2026-12-15', 12)).getTime() - hours * H).toISOString()))
    const m = engineeringMetrics(history({ merged: [...earlierPulls, ...thisWeek] }), [], now, MONDAY)
    expect(m.cycle.median).toBe(20 * H)
    expect(m.cycle.usual).toBe(2.5 * D)
    expect(m.cycle.p90).toBe(30 * H)
    expect(m.cycle.change).toEqual({ kind: 'better', pct: -67 })
    expect(m.cycle.dots.map((d) => d.week).sort()).toEqual([0, 1, 2, 3, 4, 4, 4])
    expect(m.cycle.dots.filter((d) => d.week === 4).map((d) => d.ms).sort((a, b) => a - b)).toEqual([10 * H, 20 * H, 30 * H])
  })

  it('gives each week its own median, null for a week without any', () => {
    const took = (mergedAt: string, hours: number) => pull(mergedAt, new Date(Date.parse(mergedAt) - hours * H).toISOString())
    const m = engineeringMetrics(history({
      merged: [took(at('2026-11-17'), 2), took(at('2026-11-18'), 4), took(at('2026-12-08'), 5), took(at('2026-12-15'), 7)],
      // Counted in the week the review landed: asked on Friday, answered on Monday.
      requests: [request(at('2026-11-27', 12), at('2026-11-30', 12)), request(at('2026-12-08', 9), at('2026-12-08', 11)), request(at('2026-12-15', 9), null)],
    }), [], now, MONDAY)
    expect(m.cycle.weeks).toEqual([3 * H, null, null, 5 * H, 7 * H])
    expect(m.review.weeks).toEqual([null, null, 72 * H, 2 * H, null])
  })

  it('review rows: oldest asked first, unanswered kept, slow above the earlier p90', () => {
    // Earlier answered turnarounds 1h, 2h, 3h, 10h: their p90 is 10h.
    const earlierAnswered = [1, 2, 3, 10].map((hours) => request(at('2026-12-08', 9), at('2026-12-08', 9 + hours)))
    const fast = request(at('2026-12-14', 9), at('2026-12-14', 12))
    const slow = request(at('2026-12-15', 9), at('2026-12-16', 9))
    const unanswered = request(at('2026-12-15', 15), null)
    const lastFridayAnsweredToday = request(at('2026-12-11', 16), at('2026-12-14', 10))
    const lastFridayStillWaiting = request(at('2026-12-11', 17), null)
    const m = engineeringMetrics(history({
      requests: [...earlierAnswered, unanswered, slow, fast, lastFridayStillWaiting, lastFridayAnsweredToday],
    }), [], now, MONDAY)
    expect(m.review.rows.map((r) => r.url)).toEqual([
      lastFridayAnsweredToday.url, lastFridayStillWaiting.url, fast.url, slow.url, unanswered.url,
    ])
    expect(m.review.rows.map((r) => r.slow)).toEqual([true, false, false, true, false])
    expect(m.review.rows.map((r) => r.turnaroundMs)).toEqual([66 * H, null, 3 * H, 24 * H, null])
    // Answered this week: 66h, 3h, 24h. Usual: median of 1h, 2h, 3h, 10h.
    expect(m.review.median).toBe(24 * H)
    expect(m.review.usual).toBe(2.5 * H)
    expect(m.review.reviews).toBe(3)
    expect(m.review.pulls).toBe(3)
    expect(m.review.change).toEqual({ kind: 'worse', pct: 860 })
  })

  it('waiting on: you for failing, changes asked, approved, draft; the reviewers for a pending request', () => {
    const waiting = (over: Partial<OpenPull>) => engineeringMetrics(history({ openPulls: [openPull(over)] }), [], now, MONDAY).openPulls[0].waitingOn
    expect(waiting({ checks: 'fail', requestedReviewers: ['sam-lee'] })).toBe('you')
    expect(waiting({ reviewDecision: 'changes_requested', requestedReviewers: ['sam-lee'] })).toBe('you')
    expect(waiting({ reviewDecision: 'approved', requestedReviewers: ['sam-lee'] })).toBe('you')
    expect(waiting({ isDraft: true, requestedReviewers: ['sam-lee'] })).toBe('you')
    expect(waiting({ requestedReviewers: ['sam-lee', 'ria-ng'] })).toBe('sam-lee +1')
    expect(waiting({ requestedReviewers: ['sam-lee'] })).toBe('sam-lee')
    expect(waiting({ requestedReviewers: [] })).toBe('you')
  })

  it('open pull request rows carry age since opened and time since activity, longest waiting first', () => {
    const recent = openPull({ createdAt: at('2026-12-10'), updatedAt: at('2026-12-16', 8) })
    const stuck = openPull({ createdAt: at('2026-12-12'), updatedAt: at('2026-12-13', 10) })
    const m = engineeringMetrics(history({ openPulls: [recent, stuck] }), [], now, MONDAY)
    expect(m.openPulls.map((p) => p.url)).toEqual([stuck.url, recent.url])
    expect(m.openPulls.map((p) => p.forMs)).toEqual([72 * H, 2 * H])
    expect(m.openPulls.map((p) => p.ageMs)).toEqual([94 * H, 142 * H])
  })

  it('buckets open work by time since last activity; 7d and over is stale', () => {
    const ago = (ms: number) => new Date(now.getTime() - ms).toISOString()
    const open = [
      item({ kind: 'issue', updatedAt: ago(2 * H) }),
      item({ kind: 'pr', reasons: ['created'], updatedAt: ago(D) }),
      item({ kind: 'issue', updatedAt: ago(3 * D - H) }),
      item({ kind: 'pr', reasons: ['created'], updatedAt: ago(3 * D) }),
      item({ kind: 'issue', updatedAt: ago(7 * D) }),
      item({ kind: 'pr', reasons: ['created'], updatedAt: ago(10 * D) }),
      item({ kind: 'issue', updatedAt: ago(20 * D) }),
      // Not yours, or not open: left out.
      item({ kind: 'issue', reasons: ['mentioned'], updatedAt: ago(30 * D) }),
      item({ kind: 'pr', reasons: ['review'], updatedAt: ago(30 * D) }),
      item({ kind: 'issue', state: 'closed', closedReason: 'completed', updatedAt: ago(30 * D) }),
    ]
    const m = engineeringMetrics(null, open, now, MONDAY)
    expect(m.wip.open).toBe(7)
    expect(m.wip.stale).toBe(3)
    expect(m.wip.oldestMs).toBe(20 * D)
    expect(m.wip.buckets).toEqual([
      { label: '<1d', pulls: 0, issues: 1, stale: false },
      { label: '1–3d', pulls: 1, issues: 1, stale: false },
      { label: '3–7d', pulls: 1, issues: 0, stale: false },
      { label: '7–14d', pulls: 1, issues: 1, stale: true },
      { label: '14d+', pulls: 0, issues: 1, stale: true },
    ])
  })

  it('counts an item updated just ahead of this clock as fresh, in the first bucket', () => {
    const open = [item({ kind: 'issue', updatedAt: new Date(now.getTime() + 90e3).toISOString() })]
    const { wip } = engineeringMetrics(null, open, now, MONDAY)
    expect(wip.oldestMs).toBe(0)
    expect(wip.buckets.map((b) => b.issues)).toEqual([1, 0, 0, 0, 0])
  })

  it('says what was cut short', () => {
    expect(engineeringMetrics(history({ truncated: { merged: true, issues: false, requests: false, open: false } }), [], now, MONDAY).truncated)
      .toBe('Showing part of your merged pull requests.')
    expect(engineeringMetrics(history({ truncated: { merged: true, issues: true, requests: true, open: false } }), [], now, MONDAY).truncated)
      .toBe('Showing part of your merged pull requests. Showing part of your closed issues. Showing review requests from your latest pull requests only.')
    expect(engineeringMetrics(history(), [], now, MONDAY).truncated).toBeNull()
  })

  it('a new user with no history: every value null, change none, five empty weeks', () => {
    const m = engineeringMetrics(null, [], now, MONDAY)
    expect([m.throughput.usual, m.cycle.median, m.review.median]).toEqual([null, null, null])
    expect(m.cycle.change.kind).toBe('none')
    expect(m.review.change.kind).toBe('none')
    expect(m.throughput.weeks).toHaveLength(5)
    expect(m.throughput.weeks.every((w) => w.pulls + w.issues === 0)).toBe(true)
    expect(m.openPulls).toEqual([])
    expect(m.truncated).toBeNull()
  })
})
