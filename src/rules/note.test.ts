import { describe, expect, it } from 'vitest'
import type { Card, Lane, RowKind, Signal } from '../domain/types'
import { cardNote, isHighPriority } from './note'

function card(over: { row?: RowKind; lane?: Lane; isBug?: boolean; signal?: Signal | null; priority?: string | null } = {}): Card {
  return {
    key: 'k', row: over.row ?? 'work', lane: over.lane ?? 'next', isBug: over.isBug ?? false, alsoIn: 0, parent: null,
    signal: over.signal ?? null, project: { id: 'P', title: 'Acme App', colorIndex: 0 },
    item: {
      id: 'I', kind: 'issue', number: 1, repo: 'acme/app', title: 'T', url: 'u', state: 'open', closedReason: null,
      closedAt: null, updatedAt: '2026-12-15T00:00:00Z', issueType: null, labels: [], reasons: ['assigned'],
      parentId: null, subIssues: [], subIssuesTotal: 0, pulls: [], people: [],
      projectValues: [{
        projectId: 'P', updatedAt: '2026-12-15T00:00:00Z', status: null, iterationId: null, size: null, estimate: null,
        targetDate: null, priority: over.priority ?? null,
      }],
    },
  }
}
const sig = (kind: Signal['kind'], text: string, tone: Signal['tone']): Signal => ({ kind, text, tone })

describe('cardNote', () => {
  it('says the most urgent fact: failing checks, overdue, a review, due soon, then high priority', () => {
    expect(cardNote(card({ signal: sig('checks_failing', 'Checks failing', 'bad'), priority: 'High' })))
      .toEqual({ text: 'Checks failing', tone: 'bad' })
    expect(cardNote(card({ signal: sig('overdue', 'Overdue 1 day', 'bad') }))).toEqual({ text: 'Overdue 1 day', tone: 'bad' })
    expect(cardNote(card({ row: 'reviews', signal: sig('from', 'From sam-lee', 'review') })))
      .toEqual({ text: 'From sam-lee', tone: 'rv' })
    expect(cardNote(card({ signal: sig('due_soon', 'Due Friday', 'warn'), priority: 'High' })))
      .toEqual({ text: 'Due Friday', tone: 'due' })
    expect(cardNote(card({ priority: 'High' }))).toEqual({ text: 'High priority', tone: 'bad' })
    expect(cardNote(card({ priority: 'Low' }))).toBeNull()
    expect(cardNote(card())).toBeNull()
  })

  it('never says "Bug": the icon does; a bug shows its priority or when it is due instead', () => {
    expect(cardNote(card({ isBug: true, row: 'bugs' }))).toBeNull()
    expect(cardNote(card({ isBug: true, row: 'bugs', priority: 'Medium' }))).toEqual({ text: 'Medium priority', tone: 'muted' })
    expect(cardNote(card({ isBug: true, row: 'bugs', priority: 'High' }))).toEqual({ text: 'High priority', tone: 'bad' })
    expect(cardNote(card({ isBug: true, row: 'bugs', signal: sig('due_soon', 'Due tomorrow', 'warn') })))
      .toEqual({ text: 'Due tomorrow', tone: 'due' })
  })

  it('says nothing on done work', () => {
    expect(cardNote(card({ lane: 'done', signal: sig('overdue', 'Overdue 1 day', 'bad'), priority: 'High' }))).toBeNull()
  })
})

describe('isHighPriority', () => {
  it.each(['Urgent', 'critical', 'Highest', 'High', 'P0', 'p0'])('%s is high', (p) => expect(isHighPriority(p)).toBe(true))
  it.each(['Medium', 'Low', 'P1', 'Higher-ish later'])('%s is not', (p) => expect(isHighPriority(p)).toBe(false))
})
