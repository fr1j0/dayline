import type { Card } from '../domain/types'
import { dueText } from './signal'
import { dueSignal } from './time'

/** How much each card shows in the expanded view, smallest first. */
export const CARD_SIZES = ['small', 'medium', 'large'] as const
export type CardSize = typeof CARD_SIZES[number]
export const DEFAULT_CARD_SIZE: CardSize = 'medium'

/** A stored size; anything unknown (or a view saved before sizes) is medium. */
export function knownSize(value: unknown): CardSize {
  return CARD_SIZES.includes(value as CardSize) ? value as CardSize : DEFAULT_CARD_SIZE
}

/** One size smaller (-1) or larger (1); at an end it stays. */
export function stepSize(size: CardSize, dir: -1 | 1): CardSize {
  const at = CARD_SIZES.indexOf(size) + dir
  return CARD_SIZES[Math.min(Math.max(at, 0), CARD_SIZES.length - 1)]
}

/** The target date of the card's own project (YYYY-MM-DD), or null. */
export function cardTargetDate(card: Card): string | null {
  return card.item.projectValues.find((v) => v.projectId === card.project?.id)?.targetDate ?? null
}

export interface UrgentSignal {
  kind: 'overdue' | 'checks_failing' | 'needs_me' | 'due_soon'
  text: string
  tone: 'bad' | 'warn' | 'review'
}

/**
 * The one signal a small card has room for, in order: overdue, failing checks, a review waiting on me,
 * due soon; otherwise none. Done work has none. The date is the card's own project's target date.
 */
export function urgentSignal(card: Card, today: Date): UrgentSignal | null {
  if (card.lane === 'done') return null
  const date = cardTargetDate(card)
  const due = dueSignal(date, today)
  if (date && due?.kind === 'overdue') return { kind: 'overdue', text: dueText('overdue', due.days, date), tone: 'bad' }
  // The card's own signal covers a parent whose sub-issue fails, and names that sub-issue.
  if (card.signal?.kind === 'checks_failing') return { kind: 'checks_failing', text: card.signal.text, tone: 'bad' }
  if (card.item.pulls.some((p) => p.state === 'open' && p.checks === 'fail')) {
    return { kind: 'checks_failing', text: 'Checks failing', tone: 'bad' }
  }
  if (card.row === 'reviews' && card.lane === 'next') return { kind: 'needs_me', text: 'Waiting on you', tone: 'review' }
  if (date && due?.kind === 'due_soon') return { kind: 'due_soon', text: dueText('due_soon', due.days, date), tone: 'warn' }
  return null
}
