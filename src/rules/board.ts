import type {
  Board, BoardDay, Card, Lane, ParentSummary, ProjectMeta, ProjectValues, ReviewItem, RowKind, Signal, StatusMappings, TimeMode,
  WeekRule, WorkItem,
} from '../domain/types'
import { finishedOn } from './browse'
import { isBug } from './bugs'
import { overdueChild, placeParent, summarizeParent } from './parents'
import { chooseValues } from './projectChoice'
import { pickSignal } from './signal'
import { laneFor, laneUnsure, reopenedSinceDone, statusLane } from './statusMap'
import { inDoneWindow, localDate, timeMode } from './time'

export interface BoardInput {
  items: WorkItem[]; reviews: ReviewItem[]; projects: ProjectMeta[]; mappings: StatusMappings
  filterProjectId: string | null; doneWindowDays: number; today: Date
  /** The day to show (YYYY-MM-DD, local); null, absent or today's date shows today. */
  day?: string | null
  /**
   * The whole board: items that are not mine (a project's items, fetched with no reasons) get cards too. Absent,
   * an item with no reasons shows only as the parent of my work.
   */
  whole?: boolean
  /** The user's week: its first day, and whether the week bar shows the weekend. */
  week?: WeekRule
}

/**
 * One item per id. Reasons are merged; a missing parent id or a longer
 * sub-issue list from a later copy fills in what the first copy lacked.
 */
export function dedupItems(items: WorkItem[]): WorkItem[] {
  const byId = new Map<string, WorkItem>()
  for (const item of items) {
    const seen = byId.get(item.id)
    if (!seen) {
      byId.set(item.id, item)
      continue
    }
    byId.set(item.id, {
      ...seen,
      reasons: [...seen.reasons, ...item.reasons.filter((r) => !seen.reasons.includes(r))],
      parentId: seen.parentId ?? item.parentId,
      subIssues: item.subIssues.length > seen.subIssues.length ? item.subIssues : seen.subIssues,
    })
  }
  return [...byId.values()]
}

const REVIEW_RANK: Record<ReviewItem['reviewState'], number> = { requested: 0, rereview: 1, submitted: 2 }
const REVIEW_LANE: Record<ReviewItem['reviewState'], Lane> = { requested: 'next', rereview: 'progress', submitted: 'done' }

function dedupReviews(reviews: ReviewItem[]): ReviewItem[] {
  const byId = new Map<string, ReviewItem>()
  for (const r of reviews) {
    const seen = byId.get(r.pr.id)
    if (!seen || REVIEW_RANK[r.reviewState] < REVIEW_RANK[seen.reviewState]) byId.set(r.pr.id, r)
  }
  return [...byId.values()]
}

/**
 * When done work was finished: when it closed. Still open, when its status was set to Done, which later edits leave
 * alone, or else its last change.
 */
function finishedAt(item: WorkItem, values: ProjectValues | null, mappings: StatusMappings): string {
  const setDone = statusLane(values, mappings) === 'done' ? values?.status?.setAt : undefined
  return item.closedAt ?? setDone ?? item.updatedAt
}

/** Done work stays while it was finished inside the window; on a past day, when it was that day. */
const keepDone = (at: string, mode: TimeMode, pastDay: string | null): boolean =>
  pastDay ? finishedOn(at, pastDay) : inDoneWindow(at, mode)

/** Every review I submitted; a cache written before the list was kept has the latest only. */
const reviewDates = (r: ReviewItem): string[] => r.submittedDates ?? (r.submittedAt ? [r.submittedAt] : [])

function projectTag(values: ProjectValues | null, metas: Map<string, ProjectMeta>): Card['project'] {
  const meta = values ? metas.get(values.projectId) : undefined
  return meta ? { id: meta.id, title: meta.title, colorIndex: meta.colorIndex } : null
}

/**
 * A parent card's signal: failing checks on a sub-issue of mine, then its own failing checks or overdue date,
 * then the most overdue open sub-issue of mine; otherwise its own.
 */
function parentSignal(summary: ParentSummary, own: Signal | null, today: Date): Signal | null {
  const failing = summary.children.find((c) => c.mine && c.checksFailing)
  if (failing) return { kind: 'checks_failing', text: `Checks failing on #${failing.item.number}`, tone: 'bad' }
  if (own?.kind === 'checks_failing' || own?.kind === 'overdue') return own
  const late = overdueChild(summary, today)
  if (late) return { kind: 'overdue', text: `#${late.item.number} overdue ${late.days} ${late.days === 1 ? 'day' : 'days'}`, tone: 'bad' }
  return own
}

function emptyCells(): Board['cells'] {
  const lanes = (): Record<Lane, Card[]> => ({ next: [], progress: [], done: [] })
  return { bugs: lanes(), work: lanes(), reviews: lanes() }
}

/** The latest updated first. */
const byUpdate = (a: Card, b: Card): number => Date.parse(b.item.updatedAt) - Date.parse(a.item.updatedAt)

/** Next order: sprint start, then priority option index, then target date, missing values last; then the latest updated. */
function nextOrder(metas: Map<string, ProjectMeta>, filterProjectId: string | null) {
  const keys = (card: Card): [number, number, string] => {
    const values = chooseValues(card.item, filterProjectId).values
    const meta = values ? metas.get(values.projectId) : undefined
    const sprint = meta?.iteration?.iterations.find((i) => i.id === values?.iterationId)
    const sprintKey = sprint ? Date.parse(sprint.startDate) : Infinity
    const rank = values?.priority ? meta?.priority?.options.indexOf(values.priority) ?? -1 : -1
    return [sprintKey, rank < 0 ? Infinity : rank, values?.targetDate ?? '￿']
  }
  return (a: Card, b: Card): number => {
    const [as, ap, at] = keys(a)
    const [bs, bp, bt] = keys(b)
    if (as !== bs) return as < bs ? -1 : 1
    if (ap !== bp) return ap < bp ? -1 : 1
    return at < bt ? -1 : at > bt ? 1 : byUpdate(a, b)
  }
}

export function buildBoard(input: BoardInput): Board {
  const { projects, mappings, filterProjectId, doneWindowDays, today } = input
  const mode = timeMode(projects, filterProjectId, today, doneWindowDays, input.week)
  const todayStr = localDate(today)
  // Browsing stops at today: a later day shows today's board.
  const day: BoardDay | null = input.day && input.day < todayStr ? { date: input.day } : null
  const pastDay = day?.date ?? null
  const metas = new Map(projects.map((p) => [p.id, p]))
  const items = dedupItems(input.items)
  const mineIds = new Set(items.filter((i) => i.reasons.length > 0).map((i) => i.id))

  const cells = emptyCells()
  const workCards: Card[] = []

  const place = (item: WorkItem, values: ProjectValues | null, alsoIn: number, lane: Lane, parent: Card['parent']) => {
    const bug = isBug(item)
    // Only an open issue without sub-issues goes by its status.
    const by = item.kind === 'issue' && item.state === 'open' && !parent ? values?.status : null
    const own = pickSignal({ item, lane, values, meta: values ? metas.get(values.projectId) ?? null : null, parent, today, reopened: !parent && reopenedSinceDone(item, values, mappings) })
    workCards.push({
      key: item.id, item, row: bug ? 'bugs' : 'work', lane, isBug: bug,
      project: projectTag(values, metas), alsoIn, parent, statusLane: statusLane(values, mappings),
      signal: parent ? parentSignal(parent, own, today) : own,
      ...(lane === 'done' && { doneAt: finishedAt(item, values, mappings) }),
      ...(values && by && laneUnsure(mappings, values.projectId, by.fieldName, by.option) && { unsureOf: by.option }),
    })
  }

  // The project entry to show, or undefined when the filter leaves the item out.
  const valuesOf = (item: WorkItem) => {
    const choice = chooseValues(item, filterProjectId)
    return filterProjectId !== null && choice.values === null ? undefined : choice
  }

  // Parents that may get a card, with their summary and lane.
  const candidates = new Map<string, { item: WorkItem; choice: NonNullable<ReturnType<typeof valuesOf>>; summary: ParentSummary; lane: Lane }>()
  for (const item of items) {
    if (item.subIssues.length === 0) continue
    const choice = valuesOf(item)
    if (!choice || laneFor(item, choice.values, mappings) === 'excluded') continue
    const summary = summarizeParent(item, mineIds, mappings, filterProjectId)
    const lane = placeParent(summary)
    if (lane === 'done' && !keepDone(finishedAt(item, choice.values, mappings), mode, pastDay)) continue
    candidates.set(item.id, { item, choice, summary, lane })
  }
  const containers = new Map<string, string[]>()
  for (const { item } of candidates.values()) {
    for (const sub of item.subIssues) containers.set(sub.id, [...(containers.get(sub.id) ?? []), item.id])
  }
  // A parent card covers its sub-issues: they show as its rows, not as cards,
  // unless they are bugs. A parent covered by another parent card is one of its
  // rows too; one level down, its own sub-issues are covered by nothing.
  const placed = new Map<string, boolean>()
  const isPlaced = (id: string): boolean => {
    const known = placed.get(id)
    if (known !== undefined) return known
    const item = candidates.get(id)!.item
    const result = isBug(item) || !(containers.get(id) ?? []).some((c) => isPlaced(c))
    placed.set(id, result)
    return result
  }
  const covered = new Set<string>()
  const shown: WorkItem[] = []
  for (const [id, { item, choice, summary, lane }] of candidates) {
    if (!isPlaced(id)) continue
    place(item, choice.values, choice.alsoIn, lane, summary)
    shown.push(item, ...summary.children.map((c) => c.item))
    for (const sub of item.subIssues) covered.add(sub.id)
  }

  const plain: { item: WorkItem; choice: NonNullable<ReturnType<typeof valuesOf>>; lane: Lane }[] = []
  for (const item of items) {
    if (item.subIssues.length > 0 || (!input.whole && item.reasons.length === 0)) continue
    if (covered.has(item.id) && !isBug(item)) continue
    const choice = valuesOf(item)
    if (!choice) continue
    const lane = laneFor(item, choice.values, mappings)
    if (lane === 'excluded' || (lane === 'done' && !keepDone(finishedAt(item, choice.values, mappings), mode, pastDay))) continue
    plain.push({ item, choice, lane })
    if (item.kind === 'issue') shown.push(item)
  }

  // A pull request that closes an issue shown on the board (as a card or as a
  // row in a parent card) is shown through that issue.
  const closingPulls = new Set(shown.filter((i) => i.kind === 'issue').flatMap((i) => i.pulls.map((p) => p.url)))
  for (const { item, choice, lane } of plain) {
    if (item.kind === 'pr' && closingPulls.has(item.url)) continue
    place(item, choice.values, choice.alsoIn, lane, null)
  }

  for (const card of workCards) cells[card.row][card.lane].push(card)

  for (const review of dedupReviews(input.reviews)) {
    const choice = valuesOf(review.pr)
    if (!choice) continue
    const lane = REVIEW_LANE[review.reviewState]
    const push = (to: Lane, key: string) => cells.reviews[to].push({
      key, item: review.pr, row: 'reviews', lane: to, isBug: false,
      project: projectTag(choice.values, metas), alsoIn: choice.alsoIn, parent: null,
      signal: review.requestedBy ? { kind: 'from', text: `From ${review.requestedBy}`, tone: 'review' } : null,
      requestedBy: review.requestedBy,
      ...(to === 'done' && review.submittedAt && { doneAt: review.submittedAt }),
    })
    const key = `review:${review.pr.id}`
    // A review not asked for now shows only while its pull changed inside the window, as the regular
    // search finds it; one fetched further back for an older day stays off today's lanes.
    const current = review.reviewState === 'requested' || inDoneWindow(review.pr.updatedAt, mode)
    if (pastDay) {
      // A past day's Done has the reviews submitted that day, whatever has been asked since.
      if (lane !== 'done' && current) push(lane, key)
      if (reviewDates(review).some((d) => finishedOn(d, pastDay))) push('done', lane === 'done' ? key : `${key}:done`)
      continue
    }
    if (!current) continue
    if (lane === 'done' && !(review.submittedAt && inDoneWindow(review.submittedAt, mode))) continue
    push(lane, key)
  }

  // Next goes by plan, In progress by the latest update, Done by the latest finish. Having sub-issues counts for nothing.
  const order = nextOrder(metas, filterProjectId)
  for (const row of ['bugs', 'work', 'reviews'] as RowKind[]) {
    cells[row].next.sort(order)
    cells[row].progress.sort(byUpdate)
    cells[row].done.sort((a, b) => Date.parse(b.doneAt ?? b.item.updatedAt) - Date.parse(a.doneAt ?? a.item.updatedAt))
  }

  const urgent = workCards.filter((c) => c.signal?.kind === 'checks_failing' || c.signal?.kind === 'overdue').length
  const requested = cells.reviews.next.length

  return { mode, cells, needsYou: urgent + requested, generatedAt: today.toISOString(), day }
}
