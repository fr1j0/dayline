import type { Card, Lane, ParentSummary, ProjectMeta, ProjectValues, PullSignal, Signal, WorkItem } from '../domain/types'
import { dateOf, dueSignal } from './time'

/** The item's open pull request whose checks fail, if any. */
export function failingOpenPull(item: WorkItem): PullSignal | null {
  return item.pulls.find((p) => p.state === 'open' && p.checks === 'fail') ?? null
}

/** The item's values in the card's own project, or null. */
export function cardValues(card: Card): ProjectValues | null {
  return card.item.projectValues.find((v) => v.projectId === card.project?.id) ?? null
}

/** The target date of the card's own project (YYYY-MM-DD), or null. */
export const cardTargetDate = (card: Card): string | null => cardValues(card)?.targetDate ?? null

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

export function sizeLabel(values: ProjectValues | null, meta: ProjectMeta | null): string | null {
  if (!values) return null
  const { size, estimate } = values
  if (size !== null && size !== '') {
    const kind = meta?.size?.kind ?? (typeof size === 'number' ? 'points' : 'tshirt')
    if (kind === 'points') return `${size} ${Number(size) === 1 ? 'point' : 'points'}`
    return `Size ${size}`
  }
  if (estimate !== null) return `Estimate ${estimate}`
  return null
}

export function dueText(kind: 'overdue' | 'due_soon', days: number, targetDate: string): string {
  if (kind === 'overdue') return `Overdue ${days} ${days === 1 ? 'day' : 'days'}`
  if (days === 0) return 'Due today'
  if (days === 1) return 'Due tomorrow'
  return `Due ${WEEKDAYS[dateOf(targetDate).getDay()]}`
}

/** Where the review of the item's open pull requests stands, the one furthest from merging first; null when none has a review to wait for. */
export function reviewOf(item: WorkItem): Signal | null {
  const open = item.pulls.filter((p) => p.state === 'open' && !p.isDraft)
  if (open.some((p) => p.reviewDecision === 'changes_requested')) return { kind: 'changes_requested', text: 'Changes requested', tone: 'bad' }
  if (open.some((p) => p.reviewDecision === 'review_required')) return { kind: 'awaiting_approval', text: 'Needs review', tone: 'muted' }
  if (open.length > 0 && open.every((p) => p.reviewDecision === 'approved')) return { kind: 'approved', text: 'Approved', tone: 'ok' }
  return null
}

const MERGED: Signal = { kind: 'merged', text: 'Merged', tone: 'merged' }

export function pickSignal(args: {
  item: WorkItem; lane: Lane; values: ProjectValues | null
  meta: ProjectMeta | null; parent: ParentSummary | null; today: Date
  /** Reopened after its status was set to Done (reopenedSinceDone). */
  reopened?: boolean
}): Signal | null {
  const { item, lane, values, meta, parent, today } = args
  const hasMergedPull = item.pulls.some((p) => p.state === 'merged')

  if (lane === 'done') {
    if (hasMergedPull || (item.kind === 'pr' && item.state === 'merged')) return MERGED
    if (item.kind === 'pr' && item.pulls.some((p) => p.reviewDecision === 'approved')) {
      return { kind: 'approved', text: 'Approved', tone: 'ok' }
    }
    return null
  }

  if (failingOpenPull(item)) {
    return { kind: 'checks_failing', text: 'Checks failing', tone: 'bad' }
  }
  const targetDate = values?.targetDate ?? null
  const due = dueSignal(targetDate, today)
  if (args.reopened && due?.kind !== 'overdue') return { kind: 'reopened', text: 'Reopened', tone: 'warn' }
  if (due && targetDate) {
    return due.kind === 'overdue'
      ? { kind: 'overdue', text: dueText('overdue', due.days, targetDate), tone: 'bad' }
      : { kind: 'due_soon', text: dueText('due_soon', due.days, targetDate), tone: 'warn' }
  }
  // An open issue whose pull merged: the forgotten close stays visible.
  if (item.kind === 'issue' && item.state === 'open' && hasMergedPull) return MERGED
  const review = reviewOf(item)
  if (review) return review
  if (parent && parent.total > 0) {
    return { kind: 'subissues', text: `${parent.done} of ${parent.total} done`, tone: 'muted' }
  }
  const size = sizeLabel(values, meta)
  return size ? { kind: 'size', text: size, tone: 'muted' } : null
}
