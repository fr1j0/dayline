import { describe, expect, it } from 'vitest'
import type { Board, Card, Lane, WorkItem } from '../domain/types'
import { cardChanges, cardStates, NO_CHANGES } from './changed'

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

const between = (before: Card[], after: Card[], marked = NO_CHANGES) =>
  cardChanges(cardStates(boardOf(before)), cardStates(boardOf(after)), marked)
const parts = (changes: ReturnType<typeof between>, key: string) => [...changes.get(key)!.parts]
const signal = (kind: 'overdue' | 'checks_failing') => ({ kind, text: kind, tone: 'bad' as const })

describe('changed since the last refresh', () => {
  it('says which cards are new, and which came from another column', () => {
    const changes = between([card('a'), card('b')], [card('a', { lane: 'progress' }), card('b'), card('c')])
    expect([...changes.keys()].sort()).toEqual(['a', 'c'])
    expect(changes.get('a')).toMatchObject({ isNew: false, from: 'next' })
    expect(changes.get('c')).toMatchObject({ isNew: true, from: null })
  })

  it('says just what changed on a card that stays in its column', () => {
    const changes = between(
      [card('a'), card('b', {}, { pulls: [pull('pass')] })],
      [card('a', { signal: signal('overdue') }), card('b', { signal: signal('checks_failing') }, { pulls: [pull('fail')] })],
    )
    expect(changes.get('a')).toMatchObject({ isNew: false, from: null })
    expect(parts(changes, 'a')).toEqual(['signal'])
    expect(parts(changes, 'b').sort()).toEqual(['checks:9', 'signal'])
  })

  it('stays quiet for a newer timestamp, a new title, or an overdue that counts one more day', () => {
    const late = (text: string) => ({ signal: { ...signal('overdue'), text } })
    expect(between([card('a', late('Overdue 1 day'))], [card('a', late('Overdue 2 days'), { updatedAt: '2026-12-16T08:00:00Z', title: 'Renamed' })]).size).toBe(0)
  })

  it('keeps what a card first was while it is still marked, and forgets one that is back to it', () => {
    const first = between([card('a')], [card('a', { lane: 'progress' })])
    const second = between([card('a', { lane: 'progress' })], [card('a', { lane: 'done' })], first)
    expect(second.get('a')!.from).toBe('next')
    expect(between([card('a', { lane: 'done' })], [card('a')], second).size).toBe(0)
  })

  it('is the same map when a refresh brings nothing more', () => {
    const first = between([card('a')], [card('a', { lane: 'progress' })])
    expect(between([card('a', { lane: 'progress' })], [card('a', { lane: 'progress' })], first)).toBe(first)
  })
})
