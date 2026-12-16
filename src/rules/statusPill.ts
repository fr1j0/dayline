import type { Lane } from '../domain/types'

/** Status names that only repeat what the column already says, lower-cased with spaces and dashes dropped. */
const SAME_AS_LANE: Record<Exclude<Lane, 'done'>, string[]> = {
  next: ['next', 'todo', 'upnext'],
  progress: ['inprogress', 'doing', 'wip', 'started', 'active'],
}

const plain = (s: string) => s.toLowerCase().replace(/[\s_-]+/g, '')

/**
 * The project status worth a pill on a card in `lane`: one that says more than the column's own name
 * ("Ready" or "Backlog" in Next, "In review" in In progress). Done never gets one: every done status
 * only says done again. Without a status there is nothing to add.
 */
export function extraStatus(lane: Lane, status: string | null | undefined): string | null {
  const shown = status?.trim()
  if (!shown || lane === 'done') return null
  return SAME_AS_LANE[lane].includes(plain(shown)) ? null : shown
}
