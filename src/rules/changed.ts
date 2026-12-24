import type { Board, Card, Lane } from '../domain/types'
import { cardValues } from './signal'

/** The board as the data has it, before any filter, and where that data came from. */
export interface BoardNews {
  board: Board
  /** The fetch it came from: only a new one brings news. */
  id: string
  /** Which cards it holds (my work, the whole board): what comes with a wider one is no news. */
  of: string
  /** The settings a fetch goes by: what the first fetch after a change of them brings is no news. */
  asked: string
}

/** What a refresh can change on a card that is worth noticing: its column, and the parts it shows, by name. */
interface CardState { lane: Lane; parts: Record<string, string> }
export type CardStates = ReadonlyMap<string, CardState>

/** What a refresh changed on a card. */
export interface CardChange {
  /** What it was before; null for a card that was not there. */
  was: CardState | null
  isNew: boolean
  /** The column it came from, when it changed column. */
  from: Lane | null
  /** The parts that differ: status, signal, progress, and per pull request pull:N, checks:N, review:N. */
  parts: ReadonlySet<string>
}
export type CardChanges = ReadonlyMap<string, CardChange>
export const NO_CHANGES: CardChanges = new Map()

function stateOf(card: Card): CardState {
  const parts: Record<string, string> = {
    status: cardValues(card)?.status?.option ?? '',
    // Its kind, not its words: an overdue that counts one more day is no news.
    signal: card.signal?.kind ?? '',
    progress: card.parent ? `${card.parent.done}/${card.parent.total}` : '',
  }
  for (const p of card.item.pulls) {
    parts[`pull:${p.number}`] = p.state
    parts[`checks:${p.number}`] = p.checks
    parts[`review:${p.number}`] = p.reviewDecision ?? ''
  }
  return { lane: card.lane, parts }
}

/** A snapshot of the board's cards and their states. */
export function cardStates(board: Board): CardStates {
  const states = new Map<string, CardState>()
  for (const lanes of Object.values(board.cells)) {
    for (const cards of Object.values(lanes)) for (const card of cards) states.set(card.key, stateOf(card))
  }
  return states
}

function changeOf(was: CardState | null, now: CardState): CardChange | null {
  if (!was) return { was, isNew: true, from: null, parts: new Set() }
  const from = was.lane === now.lane ? null : was.lane
  const parts = new Set(Object.keys(now.parts).filter((k) => (was.parts[k] ?? '') !== now.parts[k]))
  return from || parts.size > 0 ? { was, isNew: false, from, parts } : null
}

const look = (c: CardChange | undefined) => c && JSON.stringify([c.isNew, c.from, [...c.parts].sort()])

/**
 * What changed between two snapshots. A card already marked is compared with what it was when first marked, so one
 * that is back to it is no change. The same map when the marks are as they were.
 */
export function cardChanges(before: CardStates, now: CardStates, marked: CardChanges = NO_CHANGES): CardChanges {
  const changes = new Map<string, CardChange>()
  for (const [key, state] of now) {
    const change = changeOf(marked.has(key) ? marked.get(key)!.was : before.get(key) ?? null, state)
    if (change) changes.set(key, change)
  }
  const same = changes.size === marked.size && [...changes].every(([key, c]) => look(c) === look(marked.get(key)))
  return same ? marked : changes
}
