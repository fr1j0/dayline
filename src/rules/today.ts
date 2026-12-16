import type { Board, Card, Lane, RowKind } from '../domain/types'
import { urgentSignal } from './cardSize'
import { overdueChild } from './parents'
import { cardTargetDate, failingOpenPull } from './signal'
import { dueSignal } from './time'

/** Why a row needs the user, in the dropdown's pill. */
export type TodaySignal = { kind: 'failing' } | { kind: 'review' } | { kind: 'late'; days: number } | { kind: 'due_today' }
/** One row of the dropdown: the card, and its signal in "Needs you" (null in "Up next"). */
export interface Row { card: Card; signal: TodaySignal | null }
/**
 * The dropdown's two sections, and how many open items they leave out. `needsTotal` counts everything that needs
 * the user, shown or not: the heading's count.
 */
export interface Today { needs: Row[]; next: Row[]; rest: number; needsTotal: number }

/** The most rows the dropdown shows, across both sections. */
export const MAX_ROWS = 7
const ROWS: RowKind[] = ['bugs', 'work', 'reviews']
const ORDER: TodaySignal['kind'][] = ['failing', 'review', 'late', 'due_today']

/** The pill's short words: "Failing", "Review", "2d late", "Due today". */
export function pillText(s: TodaySignal): string {
  switch (s.kind) {
    case 'failing': return 'Failing'
    case 'review': return 'Review'
    case 'late': return `${s.days}d late`
    case 'due_today': return 'Due today'
  }
}

/**
 * What needs the user now, in order: failing checks (an item's own, or a sub-issue's on a parent), a review asked of
 * them, overdue work (an overdue sub-issue of theirs on a parent), then work due today. A card with several takes
 * the first. Built on urgentSignal, so a pull of theirs waiting on others needs them only when its checks fail.
 */
function needOf(card: Card, now: Date): TodaySignal | null {
  const urgent = urgentSignal(card, now)
  if (!urgent) return null
  if (failingOpenPull(card.item) || card.signal?.kind === 'checks_failing') return { kind: 'failing' }
  if (urgent.kind === 'needs_me') return { kind: 'review' }
  const due = dueSignal(cardTargetDate(card), now)
  if (urgent.kind === 'overdue') {
    const days = due?.kind === 'overdue' ? due.days : card.parent ? overdueChild(card.parent, now)?.days : undefined
    return days ? { kind: 'late', days } : null
  }
  return due?.kind === 'due_soon' && due.days === 0 ? { kind: 'due_today' } : null
}

/**
 * The dropdown's miniature of the board. "Needs you" in the order above; within it, overdue bugs before other overdue
 * work and the most overdue first, reviews oldest first, otherwise board order. "Up next": in-progress work, then
 * the top of Next, in board order (bugs, work, reviews). At most MAX_ROWS rows across both, "Needs you" first;
 * Done never shows. `rest` counts every other open item.
 */
export function pickToday(board: Board, now: Date): Today {
  // Each item once. In-progress first, so "Up next" keeps this order; an item on the board twice keeps the card
  // with the stronger signal (a need over none, then the earlier need in ORDER), wherever it sat.
  const open = new Map<string, Row>()
  const strength = (r: Row) => (r.signal ? ORDER.length - ORDER.indexOf(r.signal.kind) : 0)
  const take = (lane: Lane) => {
    for (const row of ROWS) {
      for (const card of board.cells[row][lane]) {
        const candidate: Row = { card, signal: needOf(card, now) }
        const had = open.get(card.item.id)
        if (!had || strength(candidate) > strength(had)) open.set(card.item.id, candidate)
      }
    }
  }
  take('progress')
  take('next')

  const needs: Row[] = []
  const next: Row[] = []
  for (const r of open.values()) (r.signal ? needs : next).push(r)
  const rank = (r: Row) => ORDER.indexOf(r.signal!.kind)
  const days = (r: Row) => (r.signal?.kind === 'late' ? r.signal.days : 0)
  // Sorts are stable, so ties keep board order.
  needs.sort((a, b) => rank(a) - rank(b)
    || (a.signal!.kind === 'late' ? Number(b.card.isBug) - Number(a.card.isBug) || days(b) - days(a) : 0)
    || (a.signal!.kind === 'review' ? Date.parse(a.card.item.updatedAt) - Date.parse(b.card.item.updatedAt) : 0)
    || boardIndex(board, a.card) - boardIndex(board, b.card))

  const shownNeeds = needs.slice(0, MAX_ROWS)
  const shownNext = next.slice(0, MAX_ROWS - shownNeeds.length)
  return {
    needs: shownNeeds, next: shownNext, rest: open.size - shownNeeds.length - shownNext.length, needsTotal: needs.length,
  }
}

/** Where a card sits in board order: bugs, work, reviews; Next, then In progress. */
function boardIndex(board: Board, card: Card): number {
  let i = 0
  for (const row of ROWS) {
    for (const lane of ['next', 'progress'] as const) {
      for (const c of board.cells[row][lane]) {
        if (c === card) return i
        i++
      }
    }
  }
  return i
}
