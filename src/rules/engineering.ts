import type {
  HistoryIssue, HistoryPull, MetricsHistory, OpenPull, ReviewRequestRecord, WeekRule, WorkItem,
} from '../domain/types'
import { recapStart } from './recap'
import { addDays, dayNumber, weekdayOf } from './time'

export type ChangeKind = 'better' | 'worse' | 'same' | 'few' | 'none'
/** How this week compares with usual: the kind, and the rounded percentage when one can be told. */
export interface Change { kind: ChangeKind; pct: number | null }
/** One week of finished work; the last bar is this week so far. */
export interface WeekBar { label: string; start: string; pulls: number; issues: number; now: boolean }
/** One merged pull request, for the cycle-time chart. */
export interface CycleDot { week: number; ms: number; url: string }   // week 0 = oldest, 4 = this week
/** `tookMs`: the turnaround or, still waiting, how long so far. */
export interface ReviewRow extends ReviewRequestRecord { turnaroundMs: number | null; tookMs: number; slow: boolean }
export interface OpenPullRow extends OpenPull { ageMs: number; forMs: number; waitingOn: string }
export interface AgeBucket { label: '<1d' | '1–3d' | '3–7d' | '7–14d' | '14d+'; pulls: number; issues: number; stale: boolean }
export interface EngineeringMetrics {
  weekStart: string; asOf: string                       // asOf: "Wed 10:00"
  throughput: { now: number; usual: number | null; change: Change; weeks: WeekBar[] }
  // `weeks`: the median of each of the five weeks, oldest first; null for a week without any.
  cycle: { median: number | null; usual: number | null; p90: number | null; change: Change; weeks: (number | null)[]; dots: CycleDot[] }
  review: { median: number | null; usual: number | null; change: Change; weeks: (number | null)[]; reviews: number; pulls: number; rows: ReviewRow[] }
  wip: { open: number; stale: number; oldestMs: number | null; buckets: AgeBucket[] }
  openPulls: OpenPullRow[]
  truncated: string | null
}

const DAY = 86_400_000
/** The 4 previous weeks and this one. */
export const WEEKS = 5
const ENOUGH = 3           // items needed, this week and in the previous four, before a change is judged
const SAME_WITHIN = 10     // percent
const STALE_MS = 7 * DAY
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const pad = (n: number) => String(n).padStart(2, '0')

/** The middle value; the mean of the two middle ones for an even count. Null for none. */
export const median = (xs: number[]): number | null => {
  if (xs.length === 0) return null
  const s = [...xs].sort((a, b) => a - b)
  const mid = s.length >> 1
  return s.length % 2 === 1 ? s[mid] : (s[mid - 1] + s[mid]) / 2
}

/** The 90th percentile by nearest rank. Null for none. */
export const p90 = (xs: number[]): number | null => {
  if (xs.length === 0) return null
  const s = [...xs].sort((a, b) => a - b)
  return s[Math.ceil(0.9 * s.length) - 1]
}

/** A duration as its two largest units: `1d 4h`, `3h 10m`, `45m`, `2d`. */
export function formatDuration(ms: number): string {
  const mins = Math.floor(ms / 60_000)
  const d = Math.floor(mins / 1440)
  const h = Math.floor((mins % 1440) / 60)
  const m = mins % 60
  const unit = (n: number, u: string) => (n > 0 ? ` ${n}${u}` : '')
  if (d > 0) return `${d}d${unit(h, 'h')}`
  if (h > 0) return `${h}h${unit(m, 'm')}`
  return m > 0 ? `${m}m` : '<1m'
}

/**
 * This week against usual. `none` without a value, `few` when `enough` is false or there is no usual to compare with,
 * else the rounded percentage: within ±10 is `same`, past it `better` or `worse` by which direction is better.
 */
export function compareWith(now: number | null, usual: number | null, better: 'higher' | 'lower', enough: boolean): Change {
  if (now === null) return { kind: 'none', pct: null }
  if (!enough || usual === null) return { kind: 'few', pct: null }
  if (usual === 0) {
    // No percentage of nothing: more than none is a change, none on none is the same.
    return now === 0 ? { kind: 'same', pct: 0 } : { kind: better === 'higher' ? 'better' : 'worse', pct: null }
  }
  const pct = Math.round(((now - usual) / usual) * 100)
  if (Math.abs(pct) <= SAME_WITHIN) return { kind: 'same', pct }
  return { kind: (pct > 0) === (better === 'higher') ? 'better' : 'worse', pct }
}

/** Local midnight of a YYYY-MM-DD, in ms. */
export const localMidnight = (date: string): number => {
  const [y, m, d] = date.split('-').map(Number)
  return new Date(y, m - 1, d).getTime()
}

/** The ISO week number of the week starting on `start` (a Sunday week counts as the Monday after it). */
function isoWeek(start: string): number {
  const day = weekdayOf(dayNumber(start)) === 0 ? addDays(start, 1) : start
  const n = dayNumber(day)
  const thursday = n + 3 - ((weekdayOf(n) + 6) % 7)
  const year = new Date(thursday * DAY).getUTCFullYear()
  return Math.floor((thursday - dayNumber(`${year}-01-01`)) / 7) + 1
}

const time = (iso: string) => new Date(iso).getTime()

/** Issues closed as completed in [from, to), plus merged pull requests in it that do not close one of those issues. */
function finished(h: MetricsHistory, from: number, to: number): { pulls: HistoryPull[]; issues: HistoryIssue[] } {
  const inRange = (iso: string) => time(iso) >= from && time(iso) < to
  const issues = h.closedIssues.filter((i) => i.closedReason === 'completed' && inRange(i.closedAt))
  const told = new Set(issues.flatMap((i) => i.pullUrls))
  return { issues, pulls: h.merged.filter((p) => inRange(p.mergedAt) && !told.has(p.url)) }
}

/** Yours: an issue assigned to you, a pull request you opened. */
const yours = (i: WorkItem) => (i.kind === 'issue' ? i.reasons.includes('assigned') : i.reasons.includes('created'))

/** The work on you now, of all the board holds. */
export const openWork = (items: WorkItem[]) => items.filter((i) => i.state === 'open' && yours(i))

/** Who a pull request waits on: the first requested reviewer (+n) while nobody has reviewed, otherwise you. */
function waitingOn(p: OpenPull): string {
  const reviewed = p.reviewDecision === 'approved' || p.reviewDecision === 'changes_requested'
  if (p.checks === 'fail' || reviewed || p.isDraft || p.requestedReviewers.length === 0) return 'you'
  const [first, ...rest] = p.requestedReviewers
  return rest.length > 0 ? `${first} +${rest.length}` : first
}

/** Where a pull request's review stands, as the table says it. */
export type ReviewStage = 'changes' | 'none' | 'requested' | 'draft' | 'approved'
export function reviewStage(p: OpenPull): ReviewStage {
  if (p.reviewDecision === 'approved') return 'approved'
  if (p.reviewDecision === 'changes_requested') return 'changes'
  return p.isDraft ? 'draft' : p.requestedReviewers.length > 0 ? 'requested' : 'none'
}

export type SortDir = 'asc' | 'desc'
/** What a table is sorted by, and which way its values run. */
export interface Sort<C extends string> { column: C; dir: SortDir }
export type OpenColumn = 'number' | 'repo' | 'age' | 'size' | 'checks' | 'review' | 'waiting' | 'for'
export type ReviewColumn = 'number' | 'author' | 'asked' | 'reviewed' | 'turnaround'
/** Each column's own way round: how its header sorts when first clicked. */
export const OPEN_FIRST: Record<OpenColumn, SortDir> = {
  number: 'desc', repo: 'asc', age: 'asc', size: 'desc', checks: 'asc', review: 'asc', waiting: 'asc', for: 'desc',
}
export const REVIEW_FIRST: Record<ReviewColumn, SortDir> = { number: 'desc', author: 'asc', asked: 'desc', reviewed: 'desc', turnaround: 'desc' }
/** The youngest first. */
export const DEFAULT_OPEN_SORT: Sort<OpenColumn> = { column: 'age', dir: 'asc' }
/** The one asked last first. */
export const DEFAULT_REVIEW_SORT: Sort<ReviewColumn> = { column: 'asked', dir: 'desc' }

/** The sort after a click on a column's header: its own way first, then the other. */
export const nextSort = <C extends string>(first: Record<C, SortDir>, now: Sort<C>, column: C): Sort<C> => (
  { column, dir: now.column !== column ? first[column] : now.dir === 'asc' ? 'desc' : 'asc' })

type Value = number | string | null
const compare = (a: number | string, b: number | string) => (
  typeof a === 'string' || typeof b === 'string' ? String(a).localeCompare(String(b), 'en', { sensitivity: 'base' }) : a - b)
/** The rows by a value, `dir` way; rows without one last either way, equal ones by `ties`, whichever way. */
function sortRows<R>(rows: R[], value: (row: R) => Value, dir: SortDir, ties: (a: R, b: R) => number): R[] {
  return rows.map((row) => ({ row, v: value(row) })).sort((a, b) => {
    if (a.v === null || b.v === null) return Number(a.v === null) - Number(b.v === null) || ties(a.row, b.row)
    return (dir === 'asc' ? compare(a.v, b.v) : compare(b.v, a.v)) || ties(a.row, b.row)
  }).map(({ row }) => row)
}

const CHECK_ORDER: OpenPull['checks'][] = ['fail', 'pending', 'pass', 'none']
const STAGE_ORDER: ReviewStage[] = ['changes', 'none', 'requested', 'draft', 'approved']
const OPEN_VALUE: Record<OpenColumn, (p: OpenPullRow) => Value> = {
  number: (p) => p.number, repo: (p) => p.repo, age: (p) => p.ageMs, size: (p) => p.additions + p.deletions,
  checks: (p) => CHECK_ORDER.indexOf(p.checks), review: (p) => STAGE_ORDER.indexOf(reviewStage(p)),
  // You before any name.
  waiting: (p) => (p.waitingOn === 'you' ? '' : p.waitingOn), for: (p) => p.forMs,
}
/** Your open pull requests by a column; the newest first among equals. */
export const sortOpenPulls = (rows: OpenPullRow[], { column, dir }: Sort<OpenColumn>) => (
  sortRows(rows, OPEN_VALUE[column], dir, (a, b) => a.ageMs - b.ageMs || compare(a.repo, b.repo) || b.number - a.number))

const REVIEW_VALUE: Record<ReviewColumn, (r: ReviewRow) => Value> = {
  number: (r) => r.number, author: (r) => r.author, asked: (r) => time(r.requestedAt),
  reviewed: (r) => (r.reviewedAt === null ? null : time(r.reviewedAt)), turnaround: (r) => r.tookMs,
}
/** The review requests by a column; the one asked longest ago first among equals. */
export const sortReviews = (rows: ReviewRow[], { column, dir }: Sort<ReviewColumn>) => (
  sortRows(rows, REVIEW_VALUE[column], dir, (a, b) => time(a.requestedAt) - time(b.requestedAt) || compare(a.repo, b.repo) || a.number - b.number))

/** Whose review requests show: `me` for those asking you by name, a team as `org/slug`; none chosen is all of them. */
export const ME = 'me'
/** Two choices never hold one request, but where several of your teams were asked: then each has it. */
const askedVia = (r: ReviewRequestRecord) => (r.byName ? [ME] : r.teams)
export const reviewsFor = <R extends ReviewRequestRecord>(rows: R[], chosen: string[]): R[] => (
  chosen.length === 0 ? rows : rows.filter((r) => askedVia(r).some((who) => chosen.includes(who))))

const slugOf = (team: string) => team.slice(team.indexOf('/') + 1)
/** What the review requests can be narrowed to: you, then the teams asked, most requests first; one chosen that has none now stays, with 0. */
export function reviewChoices(rows: ReviewRequestRecord[], chosen: string[]): { key: string; label: string; count: number }[] {
  const counts = new Map([ME, ...chosen].map((key) => [key, 0]))
  for (const key of rows.flatMap(askedVia)) counts.set(key, (counts.get(key) ?? 0) + 1)
  const teams = [...counts.keys()].filter((key) => key !== ME)
  const shared = (key: string) => teams.some((t) => t !== key && slugOf(t) === slugOf(key))
  return [
    { key: ME, label: 'Me', count: counts.get(ME)! },
    ...teams.map((key) => ({ key, label: shared(key) ? key : slugOf(key), count: counts.get(key)! }))
      .sort((a, b) => b.count - a.count || compare(slugOf(a.key), slugOf(b.key)) || compare(a.key, b.key)),
  ]
}
/** A choice ticked, or unticked again. */
export const toggleIn = (chosen: string[], key: string) => (chosen.includes(key) ? chosen.filter((k) => k !== key) : [...chosen, key])

const BUCKETS: { label: AgeBucket['label']; from: number; stale: boolean }[] = [
  { label: '<1d', from: 0, stale: false }, { label: '1–3d', from: DAY, stale: false },
  { label: '3–7d', from: 3 * DAY, stale: false }, { label: '7–14d', from: 7 * DAY, stale: true },
  { label: '14d+', from: 14 * DAY, stale: true },
]

/** The cycle-time chart's columns, each from its lower bound up to the next one's. */
export const CYCLE_BUCKETS: { label: string; from: number }[] = [
  { label: '<15m', from: 0 }, { label: '15m–1h', from: DAY / 96 }, { label: '1–4h', from: DAY / 24 }, { label: '4–12h', from: DAY / 6 },
  { label: '12h–1d', from: DAY / 2 }, { label: '1–3d', from: DAY }, { label: '3–7d', from: 3 * DAY }, { label: '7d+', from: 7 * DAY },
]

/** Merged pull requests counted by week (oldest first) and by bucket. */
export function cycleGrid(dots: Pick<CycleDot, 'week' | 'ms'>[]): number[][] {
  const counts = Array.from({ length: WEEKS }, () => CYCLE_BUCKETS.map(() => 0))
  // A clock running behind can put a merge before its opening: the first bucket.
  for (const d of dots) counts[d.week][Math.max(0, CYCLE_BUCKETS.filter((b) => d.ms >= b.from).length - 1)] += 1
  return counts
}

/** How strongly a cell is shaded, 1 to 5, by its share of the week. */
export const shareStep = (share: number): 1 | 2 | 3 | 4 | 5 => (share < 0.1 ? 1 : share < 0.2 ? 2 : share < 0.3 ? 3 : share < 0.4 ? 4 : 5)

/** A sentence for each list a page cap cut short; null when none was. */
function truncatedNote(t: MetricsHistory['truncated']): string | null {
  const parts = ([
    [t.merged, 'Showing part of your merged pull requests.'],
    [t.issues, 'Showing part of your closed issues.'],
    [t.requests, 'Showing review requests from your latest pull requests only.'],
    [t.waiting, 'Showing part of the review requests waiting for you.'],
  ] as const).filter(([cut]) => cut).map(([, note]) => note)
  return parts.length > 0 ? parts.join(' ') : null
}

/**
 * The engineering view of this week: throughput, cycle time and review time against the previous four weeks, the
 * pull requests waiting, and the age of open work. `history` is null until it has been fetched.
 */
export function engineeringMetrics(history: MetricsHistory | null, open: WorkItem[], now: Date, week: WeekRule): EngineeringMetrics {
  const weekStart = recapStart(now, week.start)
  const nowMs = now.getTime()
  const starts = Array.from({ length: WEEKS }, (_, k) => addDays(weekStart, -7 * (WEEKS - 1 - k)))
  const bounds = starts.map(localMidnight)
  const offset = nowMs - bounds[WEEKS - 1]
  /** Which of the five weeks a moment falls in; -1 before the oldest, 4 for this week on. */
  const weekIndex = (iso: string) => {
    const t = time(iso)
    for (let k = WEEKS - 1; k >= 0; k--) if (t >= bounds[k]) return k
    return -1
  }
  const previous = <T>(items: T[], at: (x: T) => string) => items.filter((x) => { const k = weekIndex(at(x)); return k >= 0 && k < WEEKS - 1 })
  const thisWeek = <T>(items: T[], at: (x: T) => string) => items.filter((x) => weekIndex(at(x)) === WEEKS - 1)

  /** The median of each week's items. */
  const weekMedians = <T>(items: T[], week: (x: T) => number, ms: (x: T) => number) =>
    starts.map((_, k) => median(items.filter((x) => week(x) === k).map(ms)))

  const h = history
  // Throughput
  const bars: WeekBar[] = starts.map((start, k) => {
    const f = h ? finished(h, bounds[k], k === WEEKS - 1 ? nowMs + 1 : bounds[k + 1]) : { pulls: [], issues: [] }
    return { label: k === WEEKS - 1 ? 'now' : `W${isoWeek(start)}`, start, pulls: f.pulls.length, issues: f.issues.length, now: k === WEEKS - 1 }
  })
  const total = (b: WeekBar) => b.pulls + b.issues
  const throughputNow = total(bars[WEEKS - 1])
  const atSamePoint = (k: number) => { const f = finished(h!, bounds[k], bounds[k] + offset); return f.pulls.length + f.issues.length }
  const throughputUsual = h ? median(Array.from({ length: WEEKS - 1 }, (_, k) => atSamePoint(k))) : null
  const throughputEarlier = bars.slice(0, WEEKS - 1).reduce((n, b) => n + total(b), 0)

  // Cycle time
  const cycleItems = (h?.merged ?? []).map((p) => ({ week: weekIndex(p.mergedAt), ms: time(p.mergedAt) - time(p.createdAt), url: p.url }))
    .filter((c) => c.week >= 0)
  const cycleNow = cycleItems.filter((c) => c.week === WEEKS - 1).map((c) => c.ms)
  const cycleEarlier = cycleItems.filter((c) => c.week < WEEKS - 1).map((c) => c.ms)
  const cycleUsual = median(cycleEarlier)
  const cycleMedian = median(cycleNow)

  // Review time: a request counts in the week the review landed.
  const requests = h?.requests ?? []
  const turnaround = (r: ReviewRequestRecord) => time(r.reviewedAt!) - time(r.requestedAt)
  const answered = requests.filter((r) => r.reviewedAt !== null)
  const reviewsNow = thisWeek(answered, (r) => r.reviewedAt!)
  const reviewsEarlier = previous(answered, (r) => r.reviewedAt!)
  const reviewNow = median(reviewsNow.map(turnaround))
  const reviewUsual = median(reviewsEarlier.map(turnaround))
  const slowAbove = p90(reviewsEarlier.map(turnaround))
  const rows: ReviewRow[] = requests
    .filter((r) => r.reviewedAt === null || weekIndex(r.requestedAt) === WEEKS - 1 || weekIndex(r.reviewedAt) === WEEKS - 1)
    .sort((a, b) => time(a.requestedAt) - time(b.requestedAt))
    .map((r) => {
      const ms = r.reviewedAt === null ? null : turnaround(r)
      return { ...r, turnaroundMs: ms, tookMs: ms ?? nowMs - time(r.requestedAt), slow: ms !== null && slowAbove !== null && ms > slowAbove }
    })

  // Work in progress: what is yours and open on the board now.
  const mine = openWork(open)
  // GitHub's clock can run ahead of this one: such an item was just updated.
  const ages = mine.map((i) => ({ kind: i.kind, ms: Math.max(0, nowMs - time(i.updatedAt)) }))
  const buckets: AgeBucket[] = BUCKETS.map((b, n) => {
    const inBucket = ages.filter((a) => a.ms >= b.from && (n === BUCKETS.length - 1 || a.ms < BUCKETS[n + 1].from))
    return { label: b.label, pulls: inBucket.filter((a) => a.kind === 'pr').length, issues: inBucket.filter((a) => a.kind === 'issue').length, stale: b.stale }
  })

  const openPulls = sortOpenPulls((h?.openPulls ?? [])
    .map((p): OpenPullRow => ({ ...p, ageMs: nowMs - time(p.createdAt), forMs: nowMs - time(p.updatedAt), waitingOn: waitingOn(p) })), DEFAULT_OPEN_SORT)

  return {
    weekStart,
    asOf: `${WEEKDAYS[now.getDay()]} ${pad(now.getHours())}:${pad(now.getMinutes())}`,
    throughput: {
      now: throughputNow, usual: throughputUsual,
      change: compareWith(throughputNow, throughputUsual, 'higher', throughputNow >= ENOUGH && throughputEarlier >= ENOUGH),
      weeks: bars,
    },
    cycle: {
      median: cycleMedian, usual: cycleUsual, p90: p90(cycleNow),
      change: compareWith(cycleMedian, cycleUsual, 'lower', cycleNow.length >= ENOUGH && cycleEarlier.length >= ENOUGH),
      weeks: weekMedians(cycleItems, (c) => c.week, (c) => c.ms),
      dots: cycleItems.map(({ week: w, ms, url }) => ({ week: w, ms, url })),
    },
    review: {
      median: reviewNow, usual: reviewUsual,
      change: compareWith(reviewNow, reviewUsual, 'lower', reviewsNow.length >= ENOUGH && reviewsEarlier.length >= ENOUGH),
      weeks: weekMedians(answered, (r) => weekIndex(r.reviewedAt!), turnaround),
      reviews: reviewsNow.length, pulls: new Set(reviewsNow.map((r) => r.url)).size, rows,
    },
    wip: {
      open: mine.length, stale: ages.filter((a) => a.ms >= STALE_MS).length,
      oldestMs: ages.length > 0 ? Math.max(...ages.map((a) => a.ms)) : null, buckets,
    },
    openPulls,
    truncated: h ? truncatedNote(h.truncated) : null,
  }
}
