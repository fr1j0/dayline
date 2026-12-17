import { describe, expect, it } from 'vitest'
import type { Card, Lane, ProjectValues, PullSignal, RowKind, Signal, WorkItem } from '../domain/types'
import { CARD_SIZES, foldSummary, knownSize, stepSize, urgentSignal } from './cardSize'

// Wednesday 16 December 2026, local (the tests run at +07:00).
const today = new Date(2026, 11, 16, 9, 30)

function item(over: Partial<WorkItem> = {}): WorkItem {
  return {
    id: 'I_1', kind: 'issue', number: 1, repo: 'acme/app', title: 'Invented', url: 'https://github.com/acme/app/issues/1',
    state: 'open', closedReason: null, closedAt: null, updatedAt: '2026-12-15T10:00:00Z', issueType: null, labels: [],
    reasons: ['assigned'], projectValues: [], parentId: null, subIssues: [], subIssuesTotal: 0, pulls: [], people: [], ...over,
  }
}
const target = (targetDate: string, projectId = 'P_a'): ProjectValues => ({
  projectId, updatedAt: '2026-12-15T10:00:00Z', status: null, iterationId: null, size: null, estimate: null, targetDate,
  priority: null,
})
const failingPull: PullSignal = {
  number: 9, url: 'https://github.com/acme/app/pull/9', state: 'open', isDraft: false, checks: 'fail', reviewDecision: null,
}
const failing: Signal = { kind: 'checks_failing', text: 'Checks failing', tone: 'bad' }
function card(over: { row?: RowKind; lane?: Lane; signal?: Signal | null; due?: string; pulls?: PullSignal[] } = {}): Card {
  return {
    key: 'k', row: over.row ?? 'work', lane: over.lane ?? 'next', isBug: false, alsoIn: 0, parent: null,
    project: { id: 'P_a', title: 'Acme App', colorIndex: 0 }, signal: over.signal ?? null,
    item: item({ projectValues: over.due ? [target(over.due)] : [], pulls: over.pulls ?? [] }),
  }
}

describe('card sizes', () => {
  it('are small, medium and large; anything else stored reads as medium', () => {
    expect(CARD_SIZES).toEqual(['small', 'medium', 'large'])
    expect(knownSize('large')).toBe('large')
    expect(knownSize('huge')).toBe('medium')
    expect(knownSize(undefined)).toBe('medium')
    expect(knownSize(2)).toBe('medium')
  })

  it('steps one size and stops at either end', () => {
    expect(stepSize('medium', 1)).toBe('large')
    expect(stepSize('medium', -1)).toBe('small')
    expect(stepSize('large', 1)).toBe('large')
    expect(stepSize('small', -1)).toBe('small')
  })
})

describe('the small card\'s one signal', () => {
  it('puts overdue first, even over failing checks', () => {
    const c = card({ due: '2026-12-14', pulls: [failingPull], signal: failing })
    expect(urgentSignal(c, today)).toEqual({ kind: 'overdue', text: 'Overdue 2 days', tone: 'bad' })
  })

  it('then failing checks', () => {
    expect(urgentSignal(card({ pulls: [failingPull], signal: failing, due: '2026-12-17' }), today))
      .toEqual({ kind: 'checks_failing', text: 'Checks failing', tone: 'bad' })
  })

  it('counts a parent whose sub-issue has failing checks, keeping the sub-issue number', () => {
    const parent = card({ signal: { kind: 'checks_failing', text: 'Checks failing on #31', tone: 'bad' }, due: '2026-12-17' })
    expect(urgentSignal(parent, today)).toEqual({ kind: 'checks_failing', text: 'Checks failing on #31', tone: 'bad' })
  })

  it('counts a parent whose sub-issue of mine is overdue, keeping the sub-issue number', () => {
    const parent = card({ signal: { kind: 'overdue', text: '#31 overdue 2 days', tone: 'bad' }, due: '2026-12-17' })
    expect(urgentSignal(parent, today)).toEqual({ kind: 'overdue', text: '#31 overdue 2 days', tone: 'bad' })
  })

  it('then a review waiting on me, before due soon', () => {
    const review = card({ row: 'reviews', lane: 'next', due: '2026-12-17', signal: { kind: 'from', text: 'From sam', tone: 'review' } })
    expect(urgentSignal(review, today)).toEqual({ kind: 'needs_me', text: 'Waiting on you', tone: 'review' })
    // A re-review or a submitted one is not waiting on me.
    expect(urgentSignal(card({ row: 'reviews', lane: 'progress' }), today)).toBeNull()
  })

  it('then due soon, with the day', () => {
    expect(urgentSignal(card({ due: '2026-12-16' }), today)).toEqual({ kind: 'due_soon', text: 'Due today', tone: 'warn' })
    expect(urgentSignal(card({ due: '2026-12-18' }), today)).toEqual({ kind: 'due_soon', text: 'Due Friday', tone: 'warn' })
  })

  it('else none: nothing urgent, a far date, or done work', () => {
    expect(urgentSignal(card(), today)).toBeNull()
    expect(urgentSignal(card({ due: '2026-12-30' }), today)).toBeNull()
    expect(urgentSignal(card({ lane: 'done', due: '2026-12-10', pulls: [failingPull] }), today)).toBeNull()
  })

  it('reads the date from the card\'s own project only', () => {
    const c = card()
    c.item = item({ projectValues: [target('2026-12-10', 'P_other')] })
    expect(urgentSignal(c, today)).toBeNull()
  })
})

describe('a folded group\'s summary', () => {
  it('counts what needs attention, most urgent first, from each card\'s one signal', () => {
    const cards = [
      card({ due: '2026-12-14' }), card({ due: '2026-12-10' }), card({ pulls: [failingPull] }), card({ due: '2026-12-30' }),
    ]
    expect(foldSummary(cards, today)).toEqual([
      { kind: 'overdue', text: '2 overdue', tone: 'bad' },
      { kind: 'checks_failing', text: '1 failing check', tone: 'bad' },
    ])
  })

  it('names a single due-soon card by its day, and counts several', () => {
    expect(foldSummary([card({ due: '2026-12-18' })], today)).toEqual([{ kind: 'due_soon', text: 'Due Friday', tone: 'warn' }])
    expect(foldSummary([card({ due: '2026-12-18' }), card({ due: '2026-12-17' })], today))
      .toEqual([{ kind: 'due_soon', text: '2 due soon', tone: 'warn' }])
  })

  it('says "check" for one and "checks" for more', () => {
    expect(foldSummary([card({ pulls: [failingPull] })], today)[0].text).toBe('1 failing check')
    expect(foldSummary([card({ pulls: [failingPull] }), card({ pulls: [failingPull] })], today)[0].text).toBe('2 failing checks')
  })

  it('counts reviews waiting on me', () => {
    expect(foldSummary([card({ row: 'reviews' }), card({ row: 'reviews' })], today))
      .toEqual([{ kind: 'needs_me', text: '2 waiting on you', tone: 'review' }])
  })

  it('is empty when nothing needs attention, and for done work', () => {
    expect(foldSummary([card(), card({ due: '2026-12-30' })], today)).toEqual([])
    expect(foldSummary([card({ lane: 'done', due: '2026-12-14' })], today)).toEqual([])
  })
})
