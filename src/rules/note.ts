import type { Card } from '../domain/types'

/** Priority options that count as high, by name. */
const HIGH_PRIORITY = /^(urgent|critical|highest|high|p0)\b/i

export const isHighPriority = (priority: string): boolean => HIGH_PRIORITY.test(priority)

export interface CardNote { text: string; tone: 'bad' | 'due' | 'rv' | 'muted' }

/**
 * The one line a small card has room for: its most urgent fact, in order failing checks, overdue, a
 * review waiting on you, due soon, then high priority. A bug is already marked by its icon, so its line
 * never says "Bug"; it shows the bug's priority, whatever it is, when nothing more urgent applies.
 * Done work needs no line.
 */
export function cardNote(card: Card): CardNote | null {
  if (card.lane === 'done') return null
  const { signal } = card
  if (signal?.kind === 'checks_failing' || signal?.kind === 'overdue') return { text: signal.text, tone: 'bad' }
  if (card.row === 'reviews' && signal) return { text: signal.text, tone: 'rv' }
  if (signal?.kind === 'due_soon') return { text: signal.text, tone: 'due' }
  const priority = card.item.projectValues.find((v) => v.projectId === card.project?.id)?.priority
  if (!priority) return null
  if (isHighPriority(priority)) return { text: `${priority} priority`, tone: 'bad' }
  return card.isBug ? { text: `${priority} priority`, tone: 'muted' } : null
}
