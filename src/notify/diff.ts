import type { Board, Card, Signal } from '../domain/types'
import type { Settings } from '../state/settings'

export interface AppNotification { title: string; body: string; url: string }

const WORK_ROWS = ['bugs', 'work'] as const

const workCards = (board: Board): Card[] =>
  WORK_ROWS.flatMap((row) => [...board.cells[row].next, ...board.cells[row].progress, ...board.cells[row].done])

const label = (card: Card) => `#${card.item.number} ${card.item.title}`

/** Cards whose signal became `kind` since the previous board. */
function became(prev: Board, next: Board, kind: Signal['kind']): Card[] {
  const before = new Set(workCards(prev).filter((c) => c.signal?.kind === kind).map((c) => c.key))
  return workCards(next).filter((c) => c.signal?.kind === kind && !before.has(c.key))
}

/**
 * What changed for the worse between two refreshes: checks that started failing,
 * new review requests and work that became overdue. The first load (no previous
 * board) sends nothing.
 */
export function diffForNotifications(
  prev: Board | null, next: Board, prefs: Settings['notifications'],
): AppNotification[] {
  if (!prev) return []
  const out: AppNotification[] = []
  if (prefs.checksFailed) {
    for (const c of became(prev, next, 'checks_failing')) out.push({ title: 'Checks failed', body: label(c), url: c.item.url })
  }
  if (prefs.reviewRequested) {
    const before = new Set(prev.cells.reviews.next.map((c) => c.key))
    for (const c of next.cells.reviews.next) {
      if (before.has(c.key)) continue
      const body = c.requestedBy ? `${label(c)}, from ${c.requestedBy}` : label(c)
      out.push({ title: 'Review requested', body, url: c.item.url })
    }
  }
  if (prefs.overdue) {
    for (const c of became(prev, next, 'overdue')) out.push({ title: 'Overdue', body: label(c), url: c.item.url })
  }
  return out
}
