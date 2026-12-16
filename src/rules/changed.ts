import type { Board, Card } from '../domain/types'

/** Each card's state, by its key: what a refresh can change that is worth noticing. */
export type CardStates = Map<string, string>

/** The state worth noticing: its lane, open or closed, its status, its signal, and its pulls' checks and reviews. */
function stateOf(card: Card): string {
  const status = card.project
    ? card.item.projectValues.find((v) => v.projectId === card.project!.id)?.status?.option ?? null
    : null
  const pulls = card.item.pulls.map((p) => `${p.number}:${p.state}:${p.checks}:${p.reviewDecision ?? ''}`)
  const kids = card.parent ? `${card.parent.done}/${card.parent.total}` : ''
  return JSON.stringify([card.lane, card.item.state, status, card.signal?.kind ?? null, pulls, kids])
}

/** A snapshot of the board's cards and their states. */
export function cardStates(board: Board): CardStates {
  const states: CardStates = new Map()
  for (const lanes of Object.values(board.cells)) {
    for (const cards of Object.values(lanes)) for (const card of cards) states.set(card.key, stateOf(card))
  }
  return states
}

/**
 * The cards whose state changed between two snapshots: present in both, different now. Nothing on the first
 * load (no earlier snapshot), and a card new to the board is not "changed", only arrived.
 */
export function changedSince(before: CardStates | null, now: CardStates): Set<string> {
  const changed = new Set<string>()
  if (!before) return changed
  for (const [key, state] of now) {
    const was = before.get(key)
    if (was !== undefined && was !== state) changed.add(key)
  }
  return changed
}
