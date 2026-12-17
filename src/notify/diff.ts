import type { Board, WorkItem } from '../domain/types'
import { cardTargetDate, failingOpenPull } from '../rules/signal'
import { dueSignal } from '../rules/time'
import type { Settings } from '../state/settings'

export interface AppNotification { title: string; body: string; url: string }

type Kind = 'checksFailed' | 'reviewRequested' | 'overdue'
const ORDER: Kind[] = ['checksFailed', 'reviewRequested', 'overdue']
const TITLE: Record<Kind, string> = { checksFailed: 'Checks failed', reviewRequested: 'Review requested', overdue: 'Overdue' }

interface Condition { id: string; kind: Kind; item: WorkItem; from: string | null }

const label = (item: WorkItem) => `#${item.number} ${item.title}`
const checksFailing = (item: WorkItem) => item.state === 'open' && failingOpenPull(item) !== null

/**
 * What needs the user on this board, read from the items themselves rather than
 * from the one signal a card shows, so lane, ranking and status mappings don't matter.
 * Sub-issues of mine shown as rows of a parent card count as their own items. Done work needs nothing.
 */
export function conditionsOf(board: Board): Condition[] {
  const today = new Date(board.generatedAt)
  const byId = new Map<string, Condition>()
  const add = (c: Condition) => byId.set(c.id, c)
  for (const row of ['bugs', 'work'] as const) {
    for (const card of [...board.cells[row].next, ...board.cells[row].progress]) {
      const { item } = card
      if (checksFailing(item)) add({ id: `${item.id}:checks`, kind: 'checksFailed', item, from: null })
      if (item.state === 'open' && dueSignal(cardTargetDate(card), today)?.kind === 'overdue') {
        add({ id: `${item.id}:overdue`, kind: 'overdue', item, from: null })
      }
      for (const child of card.parent?.children ?? []) {
        if (!child.mine || child.lane === 'done') continue
        if (checksFailing(child.item)) add({ id: `${child.item.id}:checks`, kind: 'checksFailed', item: child.item, from: null })
        if (child.item.state === 'open' && dueSignal(child.targetDate, today)?.kind === 'overdue') {
          add({ id: `${child.item.id}:overdue`, kind: 'overdue', item: child.item, from: null })
        }
      }
    }
  }
  // The Next lane of the reviews row holds exactly the reviews in state "requested".
  for (const card of board.cells.reviews.next) {
    add({ id: `${card.item.id}:review`, kind: 'reviewRequested', item: card.item, from: card.requestedBy ?? null })
  }
  return [...byId.values()]
}

/**
 * Compares the board with the conditions already known this session. `known` null
 * means nothing is known yet (first load): everything is recorded and nothing is sent.
 * A condition is sent at most once until it clears and comes back. Conditions whose
 * preference is off are still recorded, so turning it on later sends no backlog.
 */
export function diffForNotifications(
  known: ReadonlySet<string> | null, next: Board, prefs: Settings['notifications'],
): { notifications: AppNotification[]; known: Set<string> } {
  const now = conditionsOf(next)
  const notifications: AppNotification[] = []
  if (known) {
    for (const kind of ORDER) {
      for (const c of now) {
        if (c.kind !== kind || known.has(c.id) || !prefs[kind]) continue
        const body = c.from ? `${label(c.item)}, from ${c.from}` : label(c.item)
        notifications.push({ title: TITLE[kind], body, url: c.item.url })
      }
    }
  }
  return { notifications, known: new Set(now.map((c) => c.id)) }
}
