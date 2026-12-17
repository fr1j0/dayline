import { describe, expect, it } from 'vitest'
import type { Board, Card, Lane, WorkItem } from '../domain/types'
import { cardStates, changedSince } from './changed'

function item(over: Partial<WorkItem> = {}): WorkItem {
  return {
    id: 'I_1', kind: 'issue', number: 1, repo: 'acme/app', title: 'Invented', url: 'https://github.com/acme/app/issues/1',
    state: 'open', closedReason: null, closedAt: null, updatedAt: '2026-12-15T10:00:00Z', issueType: null, labels: [],
    reasons: ['assigned'], projectValues: [], parentId: null, subIssues: [], subIssuesTotal: 0, pulls: [], people: [], ...over,
  }
}
function card(key: string, over: Partial<Card> = {}, it: Partial<WorkItem> = {}): Card {
  return {
    key, item: item({ id: key, ...it }), row: 'work', lane: 'next', isBug: false, project: null, alsoIn: 0, signal: null,
    parent: null, ...over,
  }
}
const empty = (): Record<Lane, Card[]> => ({ next: [], progress: [], done: [] })
function boardOf(cards: Card[]): Board {
  const cells = { bugs: empty(), work: empty(), reviews: empty() }
  for (const c of cards) cells[c.row][c.lane].push(c)
  return { mode: { kind: 'week', weekdays: [], todayIndex: 0, doneSince: '2026-12-09' }, cells, needsYou: 0, generatedAt: '' }
}
const pull = (checks: 'pass' | 'fail') => ({
  number: 9, url: 'https://github.com/acme/app/pull/9', state: 'open' as const, isDraft: false, checks, reviewDecision: null,
})

describe('changed since the last refresh', () => {
  it('never fires on the first load', () => {
    expect(changedSince(null, cardStates(boardOf([card('a'), card('b', { lane: 'done' })])))).toEqual(new Set())
  })

  it('finds a card that moved lane, closed, or whose checks or signal changed', () => {
    const before = cardStates(boardOf([card('a'), card('b'), card('c', {}, { pulls: [pull('pass')] }), card('d'), card('e')]))
    const after = cardStates(boardOf([
      card('a', { lane: 'progress' }), card('b', {}, { state: 'closed' }), card('c', {}, { pulls: [pull('fail')] }),
      card('d', { signal: { kind: 'overdue', text: 'Overdue', tone: 'bad' } }), card('e'),
    ]))
    expect(changedSince(before, after)).toEqual(new Set(['a', 'b', 'c', 'd']))
  })

  it('stays quiet for a card that only got a newer timestamp, a new title, or arrived', () => {
    const before = cardStates(boardOf([card('a')]))
    const after = cardStates(boardOf([card('a', {}, { updatedAt: '2026-12-16T08:00:00Z', title: 'Renamed' }), card('new')]))
    expect(changedSince(before, after)).toEqual(new Set())
  })
})
