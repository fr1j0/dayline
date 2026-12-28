import type { Board, PullSignal, WorkItem } from '../domain/types'
import { cardTargetDate, failingOpenPull } from '../rules/signal'
import { dueSignal } from '../rules/time'
import type { Settings } from '../state/settings'

type Title = 'Checks failed' | 'Approved' | 'Changes requested' | 'Review requested' | 'Overdue'
/** `id` and `kind` are the condition it tells of; `url` is what a click opens on GitHub. */
export interface AppNotification { id: string; kind: Kind; title: Title; body: string; url: string }
/** What macOS shows: one notification, or several summed up, where a click opens Dayline (`url` null). */
export interface ShownNotification { title: string; body: string; url: string | null }

type Kind = 'checksFailed' | 'reviewed' | 'reviewRequested' | 'overdue'
const ORDER: Kind[] = ['checksFailed', 'reviewed', 'reviewRequested', 'overdue']

/** `what` is the item it is about, or the pull request that was reviewed. */
interface Condition { id: string; kind: Kind; title: Title; what: { number: number; title?: string; url: string }; from?: string | null }

const label = ({ number, title }: Condition['what']) => (title ? `#${number} ${title}` : `#${number}`)
const checksFailing = (item: WorkItem) => item.state === 'open' && failingOpenPull(item) !== null

/**
 * What needs the user on this board, read from the items themselves rather than
 * from the one signal a card shows, so lane, ranking and status mappings don't matter.
 * Sub-issues of mine shown as rows of a parent card count as their own items. Done work needs nothing.
 * A review counts on the open pull requests `viewer` wrote, whichever of the cards they are linked to.
 */
export function conditionsOf(board: Board, viewer: string): Condition[] {
  const today = new Date(board.generatedAt)
  const byId = new Map<string, Condition>()
  const add = (c: Condition) => byId.set(c.id, c)
  const addReviews = (pulls: PullSignal[]) => {
    for (const p of pulls) {
      if (p.author !== viewer || p.state !== 'open' || p.isDraft) continue
      if (p.reviewDecision === 'approved') add({ id: `${p.url}:approved`, kind: 'reviewed', title: 'Approved', what: p })
      if (p.reviewDecision === 'changes_requested') add({ id: `${p.url}:changes`, kind: 'reviewed', title: 'Changes requested', what: p })
    }
  }
  for (const row of ['bugs', 'work'] as const) {
    for (const card of [...board.cells[row].next, ...board.cells[row].progress]) {
      const { item } = card
      if (checksFailing(item)) add({ id: `${item.id}:checks`, kind: 'checksFailed', title: 'Checks failed', what: item })
      if (item.state === 'open') addReviews(item.pulls)
      if (item.state === 'open' && dueSignal(cardTargetDate(card), today)?.kind === 'overdue') {
        add({ id: `${item.id}:overdue`, kind: 'overdue', title: 'Overdue', what: item })
      }
      for (const child of card.parent?.children ?? []) {
        if (!child.mine || child.lane === 'done') continue
        if (checksFailing(child.item)) add({ id: `${child.item.id}:checks`, kind: 'checksFailed', title: 'Checks failed', what: child.item })
        if (child.item.state === 'open') addReviews(child.item.pulls)
        if (child.item.state === 'open' && dueSignal(child.targetDate, today)?.kind === 'overdue') {
          add({ id: `${child.item.id}:overdue`, kind: 'overdue', title: 'Overdue', what: child.item })
        }
      }
    }
  }
  // The Next lane of the reviews row holds exactly the reviews in state "requested".
  for (const card of board.cells.reviews.next) {
    add({ id: `${card.item.id}:review`, kind: 'reviewRequested', title: 'Review requested', what: card.item, from: card.requestedBy ?? null })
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
  known: ReadonlySet<string> | null, next: Board, prefs: Settings['notifications'], viewer: string,
): { notifications: AppNotification[]; known: Set<string> } {
  const now = conditionsOf(next, viewer)
  const notifications: AppNotification[] = []
  if (known) {
    for (const kind of ORDER) {
      for (const c of now) {
        if (c.kind !== kind || known.has(c.id) || !prefs[kind]) continue
        const body = c.from ? `${label(c.what)}, from ${c.from}` : label(c.what)
        notifications.push({ id: c.id, kind: c.kind, title: c.title, body, url: c.what.url })
      }
    }
  }
  return { notifications, known: new Set(now.map((c) => c.id)) }
}

const COUNTED: [Title, (n: number) => string][] = [
  ['Checks failed', (n) => (n === 1 ? 'check failed' : 'checks failed')],
  ['Approved', () => 'approved'],
  ['Changes requested', (n) => (n === 1 ? 'needs changes' : 'need changes')],
  ['Review requested', (n) => (n === 1 ? 'review requested' : 'reviews requested')],
  ['Overdue', () => 'overdue'],
]

/** One notification for all there is to tell, so a busy board interrupts once: a single one as it is, more as counts. */
export function inOne(list: AppNotification[]): ShownNotification | null {
  if (list.length === 0) return null
  if (list.length === 1) return { title: list[0].title, body: list[0].body, url: list[0].url }
  const parts = COUNTED.map(([title, words]) => [list.filter((n) => n.title === title).length, words] as const)
    .filter(([n]) => n > 0).map(([n, words]) => `${n} ${words(n)}`)
  return { title: `${list.length} things need you`, body: parts.join(', '), url: null }
}
