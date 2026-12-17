import { describe, expect, it } from 'vitest'
import type { Board, Card, Lane, ParentSummary, PullSignal, RowKind, WorkItem } from '../domain/types'
import { MAX_CARDS, pickColumns, pillText, type MiniCard } from './today'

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
    expect(numbers(c.next.cards)).toEqual([4, 3, 2])
    expect(c.next.cards.map((r) => r.signal)).toEqual([{ kind: 'failing' }, { kind: 'review' }, { kind: 'late', days: 2 }])
    expect(c.next.total).toBe(5)
    expect(c.next.more).toBe(2)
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
    expect([c.next.more, c.progress.more]).toEqual([0, 0])
  })

  it(`shows ${MAX_CARDS} cards a column at most, and counts the rest as more`, () => {
    const next = Array.from({ length: 12 }, (_, i) => card('work', 'next', 100 + i))
    const progress = Array.from({ length: 2 }, (_, i) => card('work', 'progress', 200 + i))
    const c = cols([...next, ...progress])
    expect(MAX_CARDS).toBe(3)
    expect(numbers(c.next.cards)).toEqual([100, 101, 102])
    expect(c.next).toMatchObject({ total: 12, more: 9 })
    expect(c.progress).toMatchObject({ total: 2, more: 0 })
  })

  it('counts everything that needs the user, in every lane, shown or not', () => {
    const failing = Array.from({ length: 5 }, (_, i) => card('work', 'next', 100 + i, { pulls: [pull(300 + i, 'fail')] }))
    const c = cols([...failing, card('work', 'progress', 7, { due: '2026-12-15' }), card('work', 'progress', 8)])
    expect(c.needsTotal).toBe(6)
  })

  it('orders overdue bugs first, then the most overdue; reviews oldest first', () => {
    const c = cols([
      card('work', 'next', 10, { due: '2026-12-10' }),
      card('work', 'next', 11, { due: '2026-12-15' }),
      card('bugs', 'next', 12, { due: '2026-12-15' }),
      card('reviews', 'next', 13, { kind: 'pr', updatedAt: '2026-12-15T10:00:00Z' }),
      card('reviews', 'next', 14, { kind: 'pr', updatedAt: '2026-12-12T10:00:00Z' }),
    ])
    expect(numbers(c.next.cards)).toEqual([14, 13, 12])
    expect(c.next.more).toBe(2)
    // Past the cap, the order holds: the rest are 10 (4 days late), then 11.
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
    expect(c.needsTotal).toBe(0)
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
    expect(c.needsTotal).toBe(1)
  })

  it('shows an item on the board twice once', () => {
    const a = card('work', 'next', 50, { due: '2026-12-15' })
    const c = cols([a, { ...a, key: 'again', row: 'bugs' }])
    expect(c.next.total).toBe(1)
  })

  it('leaves the board\'s Done lane out: the Done column is the week\'s finished work', () => {
    const c = cols([card('work', 'done', 40, { pulls: [pull(41, 'fail')] }), card('reviews', 'done', 42, { kind: 'pr' })])
    expect(c.done.total).toBe(0)
    expect(c.needsTotal).toBe(0)
  })

  it('is empty on an empty board', () => {
    const empty = { cards: [], total: 0, more: 0 }
    expect(cols([])).toEqual({
      next: { lane: 'next', ...empty }, progress: { lane: 'progress', ...empty }, done: { lane: 'done', ...empty }, needsTotal: 0,
    })
  })
})

describe('pickColumns: Done', () => {
  // Wednesday: the week runs from Monday 14 December, local (+07:00).
  it('holds this week\'s finished work, Monday to now, newest first', () => {
    const c = cols([], [
      finished(1, '2026-12-14T01:00:00Z'),
      finished(2, '2026-12-16T01:00:00Z'),
      finished(3, '2026-12-15T09:00:00Z', { kind: 'pr', state: 'merged', reasons: ['created'], closedReason: null }),
      // Sunday evening, local: last week.
      finished(4, '2026-12-13T12:00:00Z'),
      // Monday 00:30 local is still this week.
      finished(5, '2026-12-13T17:30:00Z'),
    ])
    expect(numbers(c.done.cards)).toEqual([2, 3, 1])
    expect(c.done).toMatchObject({ total: 4, more: 1 })
    expect(c.done.cards.map((r) => r.type)).toEqual(['closed', 'merged', 'closed'])
    expect(c.done.cards.every((r) => r.signal === null)).toBe(true)
  })

  it('counts what the recap counts: completed issues assigned to me, my merged pulls, not open or not-planned work', () => {
    const c = cols([], [
      finished(1, '2026-12-15T01:00:00Z', { closedReason: 'not_planned' }),
      finished(2, '2026-12-15T01:00:00Z', { reasons: ['mentioned'] }),
      { ...item(3), updatedAt: '2026-12-15T01:00:00Z' },
      finished(4, '2026-12-15T02:00:00Z'),
    ])
    expect(numbers(c.done.cards)).toEqual([4])
  })

  it('leaves work closed later than now out', () => {
    const c = cols([], [finished(1, '2026-12-16T02:00:00Z'), finished(2, '2026-12-16T03:00:00Z')])
    expect(numbers(c.done.cards)).toEqual([1])
  })

  // At the weekend the week bar shows the working week just ended, and Done follows it: Monday 14 December to now,
  // the weekend's own work included, never last week's.
  const weekend = [
    finished(1, '2026-12-13T12:00:00Z'), // Sunday 13, 19:00 local: last week
    finished(2, '2026-12-14T01:00:00Z'), // Monday 14
    finished(3, '2026-12-18T09:00:00Z'), // Friday 18
    finished(4, '2026-12-19T03:00:00Z'), // Saturday 19, 10:00 local
    finished(5, '2026-12-20T02:00:00Z'), // Sunday 20, 09:00 local
  ]

  it('on a Saturday, holds the week just ended, Monday to now, Saturday\'s work included', () => {
    const { done } = pickColumns(board([]), weekend, new Date(2026, 11, 19, 15, 0))
    expect(numbers(done.cards)).toEqual([4, 3, 2])
    expect(done).toMatchObject({ total: 3, more: 0 })
  })

  it('on a Sunday, still holds that week, Monday to now, the whole weekend included', () => {
    const { done } = pickColumns(board([]), weekend, new Date(2026, 11, 20, 18, 0))
    expect(numbers(done.cards)).toEqual([5, 4, 3])
    // Monday's is the fourth: counted, behind "+1 more"; Sunday 13's is last week's and not counted.
    expect(done).toMatchObject({ total: 4, more: 1 })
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
