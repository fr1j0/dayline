import type { WorkItem } from '../domain/types'
import { doneThisWeek, recapStart, reviewDays, type RecapData } from './recap'
import { addDays, isWeekend, localDate, weekOf } from './time'

/** One day of the week the week bar shows, with what was finished and reviewed on it. */
export interface MetricsDay {
  date: string; finished: number; finishedPulls: number; finishedIssues: number; reviews: number
  weekend: boolean; today: boolean; future: boolean
}

/** Something of yours from the week: a pull request merged, an issue closed, or your last review on a pull request. */
export interface MetricsEvent { kind: 'merged' | 'closed' | 'reviewed'; repo: string; number: number; title: string; url: string; at: string }

/** Your week, counted the way Standup counts it: issues assigned to you, pull requests you opened. */
export interface WeekMetrics {
  weekStart: string; today: string
  finished: { total: number; pulls: number; issues: number }
  reviews: { total: number; pulls: number }
  open: { total: number; pulls: number; issues: number }
  untouched: number
  /** The days the week bar shows, its first day first. */
  days: MetricsDay[]
  /** Counted in the tiles, not drawn: the weekend is hidden. */
  hiddenWeekend: { finished: number; reviews: number }
  openPulls: {
    total: number; failing: number; passing: number; running: number
    changesRequested: number; approved: number; waiting: number; draft: number
  }
  /** The top five, most first, ties by name. */
  repos: { name: string; count: number; pulls: number; issues: number }[]
  /** The week's latest, newest first, at most five. */
  latest: MetricsEvent[]
  otherRepos: number
  quiet: boolean
}

const UNTOUCHED_MS = 7 * 86_400_000
const TOP_REPOS = 5
const LATEST = 5
const shortName = (repo: string) => repo.split('/').pop() ?? repo

/** Yours: an issue assigned to you, a pull request you opened. */
const yours = (i: WorkItem) => (i.kind === 'issue' ? i.reasons.includes('assigned') : i.reasons.includes('created'))

export function weekMetrics(data: RecapData, now: Date): WeekMetrics {
  const week = weekOf(data.board.mode)
  const weekStart = recapStart(now, week.start)
  const today = localDate(now)

  const done = doneThisWeek(data.items, weekStart, now)
  const reviewed = reviewDays(data.reviews, weekStart, now)
  const perDay = (date: string) => {
    const on = done.filter((i) => localDate(new Date(i.closedAt!)) === date)
    const pullsOn = on.filter((i) => i.kind === 'pr').length
    return {
      finished: on.length, finishedPulls: pullsOn, finishedIssues: on.length - pullsOn,
      reviews: [...reviewed.values()].filter((days) => days.has(date)).length,
    }
  }

  const all = Array.from({ length: 7 }, (_, n) => addDays(weekStart, n)).map((date) => ({
    date, ...perDay(date), weekend: isWeekend(date), today: date === today, future: date > today,
  }))
  // As the week bar: the weekend shows when asked, and today always, even on a Saturday or Sunday.
  const days = all.filter((d) => week.weekends || !d.weekend || d.today)
  const hidden = all.filter((d) => !days.includes(d))

  const open = data.items.filter((i) => i.state === 'open' && yours(i))
  const pulls = open.filter((i) => i.kind === 'pr')
  const signal = (test: (p: WorkItem['pulls'][number]) => boolean) => pulls.filter((i) => i.pulls[0] && test(i.pulls[0])).length

  const byRepo = new Map<string, { name: string; count: number; pulls: number; issues: number }>()
  for (const i of done) {
    const name = shortName(i.repo)
    const r = byRepo.get(name) ?? { name, count: 0, pulls: 0, issues: 0 }
    r.count += 1
    if (i.kind === 'pr') r.pulls += 1
    else r.issues += 1
    byRepo.set(name, r)
  }
  const ranked = [...byRepo.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))

  // The latest: each finished item at its close, and each reviewed pull request at your last review this week.
  const event = (kind: MetricsEvent['kind'], i: WorkItem, at: string): MetricsEvent =>
    ({ kind, repo: shortName(i.repo), number: i.number, title: i.title, url: i.url, at })
  const inWeek = (at: string) => localDate(new Date(at)) >= weekStart && new Date(at).getTime() <= now.getTime()
  const latest = [
    ...done.map((i) => event(i.kind === 'pr' ? 'merged' : 'closed', i, i.closedAt!)),
    ...data.reviews.flatMap((r) => {
      const last = (r.submittedDates ?? (r.submittedAt ? [r.submittedAt] : [])).filter(inWeek)
        .sort((a, b) => new Date(a).getTime() - new Date(b).getTime()).pop()
      return last ? [event('reviewed', r.pr, last)] : []
    }),
  ].sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime()).slice(0, LATEST)

  const reviewTotal = [...reviewed.values()].reduce((n, days) => n + days.size, 0)
  return {
    weekStart, today,
    finished: { total: done.length, pulls: done.filter((i) => i.kind === 'pr').length, issues: done.filter((i) => i.kind === 'issue').length },
    reviews: { total: reviewTotal, pulls: reviewed.size },
    open: { total: open.length, pulls: pulls.length, issues: open.length - pulls.length },
    untouched: open.filter((i) => now.getTime() - new Date(i.updatedAt).getTime() > UNTOUCHED_MS).length,
    days,
    hiddenWeekend: { finished: hidden.reduce((n, d) => n + d.finished, 0), reviews: hidden.reduce((n, d) => n + d.reviews, 0) },
    openPulls: {
      total: pulls.length,
      failing: signal((p) => p.checks === 'fail'),
      passing: signal((p) => p.checks === 'pass'),
      running: signal((p) => p.checks === 'pending'),
      changesRequested: signal((p) => p.reviewDecision === 'changes_requested'),
      approved: signal((p) => !p.isDraft && p.reviewDecision === 'approved'),
      // Standup's rule: out of draft, neither approved nor sent back.
      waiting: signal((p) => !p.isDraft && p.reviewDecision !== 'approved' && p.reviewDecision !== 'changes_requested'),
      draft: signal((p) => p.isDraft),
    },
    repos: ranked.slice(0, TOP_REPOS),
    otherRepos: ranked.slice(TOP_REPOS).reduce((n, r) => n + r.count, 0),
    latest,
    quiet: done.length === 0 && reviewTotal === 0,
  }
}
