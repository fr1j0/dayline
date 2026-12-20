import type { Person, WorkItem } from '../domain/types'
import { isBug } from './bugs'
import { doneThisWeek, recapStart, reviewDays, type RecapData } from './recap'
import { addDays, isWeekend, localDate, weekOf } from './time'

/** One day of the week the week bar shows, with what was finished and reviewed on it. */
export interface MetricsDay {
  date: string; finished: number; finishedPulls: number; finishedIssues: number; reviews: number
  weekend: boolean; today: boolean; future: boolean
}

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
  otherRepos: number
  /** What you finished by kind: pull requests merged, bugs fixed (the app's bug rule), every other issue a task. */
  kinds: { pulls: number; bugs: number; tasks: number }
  /** The authors of the pull requests you reviewed, the top five, most reviews first, ties by login. */
  reviewedFor: { person: Person; reviews: number }[]
  otherTeammates: number
  /** Every author you reviewed for. */
  teammates: number
  quiet: boolean
}

const UNTOUCHED_MS = 7 * 86_400_000
const TOP_REPOS = 5
const TOP_PEOPLE = 5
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

  const reviewTotal = [...reviewed.values()].reduce((n, days) => n + days.size, 0)

  // A review counts as the Reviews given tile counts it: one per pull request per day.
  const authors = new Map<string, { person: Person; reviews: number }>()
  const counted = new Set<string>() // one review item per pull request counts once
  for (const rv of data.reviews) {
    const days = reviewed.get(rv.pr.id)
    const person = rv.pr.people[0]
    if (!days || !person || counted.has(rv.pr.id)) continue
    counted.add(rv.pr.id)
    const a = authors.get(person.login) ?? { person, reviews: 0 }
    a.reviews += days.size
    authors.set(person.login, a)
  }
  const people = [...authors.values()].sort((a, b) => b.reviews - a.reviews || a.person.login.localeCompare(b.person.login))
  const issues = done.filter((i) => i.kind === 'issue')
  const bugs = issues.filter(isBug).length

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
    kinds: { pulls: done.length - issues.length, bugs, tasks: issues.length - bugs },
    reviewedFor: people.slice(0, TOP_PEOPLE),
    otherTeammates: people.length - Math.min(people.length, TOP_PEOPLE),
    teammates: people.length,
    quiet: done.length === 0 && reviewTotal === 0,
  }
}
