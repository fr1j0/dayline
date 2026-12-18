import { describe, expect, it } from 'vitest'
import type { Board, Card, Lane, ParentSummary, PullSignal, RowKind, WorkItem } from '../domain/types'
import { needsYou, pickColumns, pillText, type MiniCard } from './today'

// Invented data. Wednesday 16 December 2026, 09:41 local (the tests run at +07:00).
const now = new Date(2026, 11, 16, 9, 41)

const pull = (number: number, checks: PullSignal['checks']): PullSignal => ({
  number, url: `https://github.com/acme/app/pull/${number}`, state: 'open', isDraft: false, checks, reviewDecision: null,
})

function item(number: number, over: { due?: string; pulls?: PullSignal[]; kind?: 'issue' | 'pr'; bug?: boolean } = {}): WorkItem {
  return {
    id: `I_${number}`, kind: over.kind ?? 'issue', number, repo: 'acme/app', title: `Invented task ${number}`,
    url: `https://github.com/acme/app/issues/${number}`, state: 'open', closedReason: null, closedAt: null,
    updatedAt: '2026-12-15T10:00:00Z', issueType: over.bug ? 'Bug' : null, labels: [], reasons: ['assigned'],
    projectValues: [{
      projectId: 'P_a', updatedAt: '2026-12-15T10:00:00Z', status: null, iterationId: null, size: null,
      estimate: null, targetDate: over.due ?? null, priority: null,
    }],
    parentId: null, subIssues: [], subIssuesTotal: 0, pulls: over.pulls ?? [], people: [],
  }
}

function card(row: RowKind, lane: Lane, number: number, over: Parameters<typeof item>[1] & {
  updatedAt?: string; signal?: Card['signal']; parent?: ParentSummary
} = {}): Card {
  const it = { ...item(number, over), ...(over.updatedAt ? { updatedAt: over.updatedAt } : {}) }
  return {
    key: row === 'reviews' ? `review:${it.id}` : it.id, item: it, row, lane, isBug: over.bug ?? row === 'bugs',
    project: { id: 'P_a', title: 'Acme App', colorIndex: 0 }, alsoIn: 0, parent: over.parent ?? null,
    signal: over.signal ?? null,
  }
}

const lanes = (): Record<Lane, Card[]> => ({ next: [], progress: [], done: [] })
function board(cards: Card[]): Board {
  const cells: Board['cells'] = { bugs: lanes(), work: lanes(), reviews: lanes() }
  for (const c of cards) cells[c.row][c.lane].push(c)
  return {
    mode: { kind: 'week', weekdays: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'], todayIndex: 2, doneSince: '2026-12-09' },
    cells, needsYou: 0, generatedAt: now.toISOString(),
  }
}

const numbers = (cards: MiniCard[]) => cards.map((c) => c.number)
const cols = (cards: Card[], items: WorkItem[] = []) => pickColumns(board(cards), items, now)

/** A closed issue of mine, or a merged pull of mine, finished at `closedAt`. */
function finished(number: number, closedAt: string, over: Partial<WorkItem> = {}): WorkItem {
  return {
    ...item(number), state: 'closed', closedReason: 'completed', closedAt, title: `Finished task ${number}`, ...over,
  }
}

describe('pickColumns: Next and In progress', () => {
  it('orders a column by what needs the user: failing, review, overdue, due today; then board order', () => {
    const c = cols([
      card('work', 'next', 1, { due: '2026-12-16' }),
      card('work', 'next', 5),
      card('work', 'next', 2, { due: '2026-12-14' }),
      card('reviews', 'next', 3, { kind: 'pr' }),
      card('work', 'next', 4, { pulls: [pull(40, 'fail')] }),
    ])
    expect(numbers(c.next.cards)).toEqual([4, 3, 2, 1, 5])
    expect(c.next.cards.map((r) => r.signal)).toEqual([
      { kind: 'failing' }, { kind: 'review' }, { kind: 'late', days: 2 }, { kind: 'due_today' }, null,
    ])
    expect(c.next.total).toBe(5)
  })

  it('puts each card in its own lane, in board order (bugs, work, reviews) when nothing needs the user', () => {
    const c = cols([
      card('work', 'next', 21),
      card('bugs', 'next', 20),
      card('work', 'progress', 22),
      card('bugs', 'progress', 23),
    ])
    expect(numbers(c.next.cards)).toEqual([20, 21])
    expect(numbers(c.progress.cards)).toEqual([23, 22])
  })

  it('keeps every card of Next and In progress, counted: the column scrolls, nothing is left out', () => {
    const next = Array.from({ length: 12 }, (_, i) => card('work', 'next', 100 + i))
    const progress = Array.from({ length: 2 }, (_, i) => card('work', 'progress', 200 + i))
    const c = cols([...next, ...progress])
    expect(numbers(c.next.cards)).toEqual(next.map((n) => n.item.number))
    expect(c.next.total).toBe(12)
    expect(c.progress.total).toBe(2)
  })

  it('orders overdue bugs first, then the most overdue; reviews oldest first', () => {
    const c = cols([
      card('work', 'next', 10, { due: '2026-12-10' }),
      card('work', 'next', 11, { due: '2026-12-15' }),
      card('bugs', 'next', 12, { due: '2026-12-15' }),
      card('reviews', 'next', 13, { kind: 'pr', updatedAt: '2026-12-15T10:00:00Z' }),
      card('reviews', 'next', 14, { kind: 'pr', updatedAt: '2026-12-12T10:00:00Z' }),
    ])
    expect(numbers(c.next.cards)).toEqual([14, 13, 12, 10, 11])
    // Among overdue work alone: the bug first, then the most overdue.
    expect(numbers(pickColumns(board([
      card('work', 'next', 10, { due: '2026-12-10' }), card('work', 'next', 11, { due: '2026-12-15' }),
      card('bugs', 'next', 12, { due: '2026-12-15' }),
    ]), [], now).next.cards)).toEqual([12, 10, 11])
  })

  it('names a card failing and overdue for its failing checks', () => {
    const c = cols([card('work', 'next', 5, { due: '2026-12-10', pulls: [pull(50, 'fail')] })])
    expect(c.next.cards.map((r) => r.signal)).toEqual([{ kind: 'failing' }])
  })

  it('gives work due tomorrow and my own pull waiting on others no signal', () => {
    const waiting: PullSignal = { ...pull(60, 'pass'), reviewDecision: 'review_required' }
    const c = cols([
      card('work', 'next', 6, { due: '2026-12-17' }),
      card('work', 'progress', 7, { kind: 'pr', pulls: [waiting], signal: { kind: 'awaiting_approval', text: 'Waiting on approval', tone: 'muted' } }),
    ])
    expect([...c.next.cards, ...c.progress.cards].map((r) => r.signal)).toEqual([null, null])
  })

  it('shows a parent by its failing or overdue sub-issue', () => {
    const child = item(31, { due: '2026-12-13' })
    const parent: ParentSummary = {
      done: 0, progress: 1, next: 0, total: 1, bugCount: 0, unfetched: 0,
      children: [{ item: child, lane: 'progress', mine: true, checksFailing: false, targetDate: '2026-12-13' }],
    }
    const c = cols([
      card('work', 'progress', 30, { parent, signal: { kind: 'overdue', text: 'Overdue 3 days on #31', tone: 'bad' } }),
      card('work', 'progress', 32, { signal: { kind: 'checks_failing', text: 'Checks failing on #33', tone: 'bad' } }),
    ])
    expect(c.progress.cards.map((r) => [r.number, r.signal])).toEqual([[32, { kind: 'failing' }], [30, { kind: 'late', days: 3 }]])
  })

  it('marks each card with its type: review, bug, pull request or issue', () => {
    const c = cols([
      card('reviews', 'next', 1, { kind: 'pr' }), card('bugs', 'next', 2), card('work', 'progress', 3, { kind: 'pr' }),
      card('work', 'progress', 4),
    ])
    expect([...c.next.cards, ...c.progress.cards].map((r) => [r.number, r.type])).toEqual([
      [1, 'review'], [2, 'bug'], [3, 'pr'], [4, 'issue'],
    ])
  })

  it('keeps the card with the stronger signal when an item is on the board twice, in that card\'s lane', () => {
    // In progress as plain work, and in Your reviews' Next as a review asked of me.
    const c = cols([card('work', 'progress', 60, { kind: 'pr' }), card('reviews', 'next', 60, { kind: 'pr' })])
    expect(c.next.cards.map((r) => [r.number, r.signal, r.type])).toEqual([[60, { kind: 'review' }, 'review']])
    expect(c.progress.total).toBe(0)
  })

  it('shows an item on the board twice once', () => {
    const a = card('work', 'next', 50, { due: '2026-12-15' })
    const c = cols([a, { ...a, key: 'again', row: 'bugs' }])
    expect(c.next.total).toBe(1)
  })

  it('leaves the board\'s Done lane out: the Done column is the week\'s finished work', () => {
    const c = cols([card('work', 'done', 40, { pulls: [pull(41, 'fail')] }), card('reviews', 'done', 42, { kind: 'pr' })])
    expect(c.done.total).toBe(0)
  })

  it('is empty on an empty board', () => {
    const empty = { cards: [], total: 0 }
    expect(cols([])).toEqual({
      next: { lane: 'next', ...empty }, progress: { lane: 'progress', ...empty },
      done: { lane: 'done', ...empty, day: 'today', week: 0 },
    })
  })
})

describe('pickColumns: Done', () => {
  // Wednesday 16 December, 09:41 local (+07:00); the week runs from Monday 14 December.
  it('holds today\'s finished work, newest first, and counts the whole week apart', () => {
    const c = cols([], [
      finished(1, '2026-12-14T01:00:00Z'), // Monday
      finished(2, '2026-12-16T01:00:00Z'), // today, 08:00
      finished(3, '2026-12-16T02:00:00Z', { kind: 'pr', state: 'merged', reasons: ['created'], closedReason: null }), // today, 09:00
      finished(4, '2026-12-13T12:00:00Z'), // Sunday evening: last week
      finished(5, '2026-12-15T09:00:00Z'), // yesterday
    ])
    expect(numbers(c.done.cards)).toEqual([3, 2])
    expect(c.done).toMatchObject({ day: 'today', total: 2, week: 4 })
    expect(c.done.cards.map((r) => r.type)).toEqual(['merged', 'closed'])
    expect(c.done.cards.every((r) => r.signal === null)).toBe(true)
  })

  it('holds yesterday\'s when nothing is finished yet today', () => {
    const c = cols([], [finished(1, '2026-12-14T01:00:00Z'), finished(2, '2026-12-15T09:00:00Z'), finished(3, '2026-12-15T03:00:00Z')])
    expect(numbers(c.done.cards)).toEqual([2, 3])
    expect(c.done).toMatchObject({ day: 'yesterday', total: 2, week: 3 })
  })

  it('is empty, on today, with nothing finished today or yesterday, and still counts the week', () => {
    const c = cols([], [finished(1, '2026-12-14T01:00:00Z')])
    expect(c.done).toMatchObject({ day: 'today', cards: [], total: 0, week: 1 })
  })

  it('counts what the recap counts: completed issues assigned to me, my merged pulls, not open or not-planned work', () => {
    const c = cols([], [
      finished(1, '2026-12-16T01:00:00Z', { closedReason: 'not_planned' }),
      finished(2, '2026-12-16T01:00:00Z', { reasons: ['mentioned'] }),
      { ...item(3), updatedAt: '2026-12-16T01:00:00Z' },
      finished(4, '2026-12-16T02:00:00Z'),
    ])
    expect(numbers(c.done.cards)).toEqual([4])
  })

  it('leaves work closed later than now out', () => {
    const c = cols([], [finished(1, '2026-12-16T02:00:00Z'), finished(2, '2026-12-16T03:00:00Z')])
    expect(numbers(c.done.cards)).toEqual([1])
  })

  // At the weekend the week is the working week just ended, Monday 14 December to now; the day is still today.
  const weekend = [
    finished(1, '2026-12-13T12:00:00Z'), // Sunday 13, 19:00 local: last week
    finished(2, '2026-12-14T01:00:00Z'), // Monday 14
    finished(3, '2026-12-18T09:00:00Z'), // Friday 18
    finished(4, '2026-12-19T03:00:00Z'), // Saturday 19, 10:00 local
    finished(5, '2026-12-20T02:00:00Z'), // Sunday 20, 09:00 local
  ]

  it('on a Saturday, holds Saturday\'s work and counts the week just ended', () => {
    const { done } = pickColumns(board([]), weekend, new Date(2026, 11, 19, 15, 0))
    expect(numbers(done.cards)).toEqual([4])
    expect(done).toMatchObject({ day: 'today', week: 3 })
  })

  it('on a Sunday, holds Sunday\'s work and counts the whole weekend in the week', () => {
    const { done } = pickColumns(board([]), weekend, new Date(2026, 11, 20, 18, 0))
    expect(numbers(done.cards)).toEqual([5])
    expect(done).toMatchObject({ day: 'today', week: 4 })
  })
})

describe('pickColumns: projects', () => {
  it('gives each open card its project, and none for work on no project', () => {
    const none = { ...card('work', 'next', 2), project: null }
    const c = cols([card('work', 'next', 1), none])
    expect(c.next.cards.map((x) => x.project)).toEqual([{ title: 'Acme App', colorIndex: 0 }, null])
  })

  it('gives finished work the first of its projects the fetch knows', () => {
    const meta = { id: 'P_a', number: 1, title: 'Acme App', owner: 'acme', url: '', colorIndex: 3, statusFields: [], iteration: null,
      size: null, estimateFieldName: null, targetDateFieldName: null, priority: null }
    const lost = finished(2, '2026-12-16T01:00:00Z', { projectValues: [] })
    const { done } = pickColumns(board([]), [finished(1, '2026-12-16T02:00:00Z'), lost], now, [meta])
    expect(done.cards.map((x) => x.project)).toEqual([{ title: 'Acme App', colorIndex: 3 }, null])
  })
})

describe('needsYou', () => {
  it('counts what needs the user across Next and In progress, in signal order, leaving out kinds with none', () => {
    const c = cols([
      card('work', 'next', 1, { pulls: [pull(10, 'fail')] }),
      card('work', 'progress', 2, { pulls: [pull(20, 'fail')] }),
      card('reviews', 'next', 3, { kind: 'pr' }),
      card('work', 'next', 4, { due: '2026-12-16' }),
      card('work', 'next', 5),
    ])
    expect(needsYou(c)).toEqual([{ kind: 'failing', count: 2 }, { kind: 'review', count: 1 }, { kind: 'due_today', count: 1 }])
    expect(needsYou(cols([card('work', 'next', 5)]))).toEqual([])
  })
})

describe('pillText', () => {
  it('keeps each signal to a word or two', () => {
    expect(pillText({ kind: 'failing' })).toBe('Failing')
    expect(pillText({ kind: 'review' })).toBe('Review')
    expect(pillText({ kind: 'late', days: 2 })).toBe('2d late')
    expect(pillText({ kind: 'due_today' })).toBe('Due today')
  })
})
