import { describe, expect, it } from 'vitest'
import type { Board, Card, Lane, ParentSummary, PullSignal, RowKind, WorkItem } from '../domain/types'
import { MAX_ROWS, pickToday, pillText, type Row } from './today'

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

const numbers = (rows: Row[]) => rows.map((r) => r.card.item.number)

describe('pickToday', () => {
  it('puts failing checks first, then reviews asked of me, then overdue, then due today', () => {
    const t = pickToday(board([
      card('work', 'next', 1, { due: '2026-12-16' }),
      card('work', 'next', 2, { due: '2026-12-14' }),
      card('reviews', 'next', 3, { kind: 'pr' }),
      card('work', 'progress', 4, { pulls: [pull(40, 'fail')] }),
    ]), now)
    expect(numbers(t.needs)).toEqual([4, 3, 2, 1])
    expect(t.needs.map((r) => r.signal)).toEqual([
      { kind: 'failing' }, { kind: 'review' }, { kind: 'late', days: 2 }, { kind: 'due_today' },
    ])
  })

  it('names a card failing and overdue for its failing checks', () => {
    const t = pickToday(board([card('work', 'next', 5, { due: '2026-12-10', pulls: [pull(50, 'fail')] })]), now)
    expect(t.needs.map((r) => r.signal)).toEqual([{ kind: 'failing' }])
  })

  it('orders overdue bugs first, then the most overdue; reviews oldest first', () => {
    const t = pickToday(board([
      card('work', 'next', 10, { due: '2026-12-10' }),
      card('work', 'next', 11, { due: '2026-12-15' }),
      card('bugs', 'next', 12, { due: '2026-12-15' }),
      card('reviews', 'next', 13, { kind: 'pr', updatedAt: '2026-12-15T10:00:00Z' }),
      card('reviews', 'next', 14, { kind: 'pr', updatedAt: '2026-12-12T10:00:00Z' }),
    ]), now)
    expect(numbers(t.needs)).toEqual([14, 13, 12, 10, 11])
  })

  it('leaves work due tomorrow and my own pull waiting on others out of "needs you"', () => {
    const waiting: PullSignal = { ...pull(60, 'pass'), reviewDecision: 'review_required' }
    const t = pickToday(board([
      card('work', 'next', 6, { due: '2026-12-17' }),
      card('work', 'progress', 7, { kind: 'pr', pulls: [waiting], signal: { kind: 'awaiting_approval', text: 'Waiting on approval', tone: 'muted' } }),
    ]), now)
    expect(t.needs).toEqual([])
    expect(numbers(t.next)).toEqual([7, 6])
    expect(t.next.every((r) => r.signal === null)).toBe(true)
  })

  it('fills "Up next" with in-progress work first, then the top of Next, in board order', () => {
    const t = pickToday(board([
      card('bugs', 'next', 20),
      card('work', 'next', 21),
      card('work', 'progress', 22),
      card('bugs', 'progress', 23),
    ]), now)
    expect(numbers(t.next)).toEqual([23, 22, 20, 21])
    expect(t.rest).toBe(0)
  })

  it(`shows ${MAX_ROWS} rows at most, "needs you" first, and counts every other open item`, () => {
    const needs = Array.from({ length: 5 }, (_, i) => card('work', 'next', 100 + i, { due: '2026-12-15' }))
    const others = Array.from({ length: 6 }, (_, i) => card('work', 'progress', 200 + i))
    const t = pickToday(board([...others, ...needs]), now)
    expect(t.needs).toHaveLength(5)
    expect(numbers(t.next)).toEqual([200, 201])
    expect(t.rest).toBe(4)
  })

  it('caps "needs you" too, leaving "Up next" empty', () => {
    const needs = Array.from({ length: 9 }, (_, i) => card('work', 'next', 100 + i, { pulls: [pull(300 + i, 'fail')] }))
    const t = pickToday(board([...needs, card('work', 'progress', 5)]), now)
    expect(t.needs).toHaveLength(MAX_ROWS)
    expect(t.next).toEqual([])
    expect(t.rest).toBe(3)
    expect(t.needsTotal).toBe(9)
  })

  it('shows a parent by its failing or overdue sub-issue', () => {
    const child = item(31, { due: '2026-12-13' })
    const parent: ParentSummary = {
      done: 0, progress: 1, next: 0, total: 1, bugCount: 0, unfetched: 0,
      children: [{ item: child, lane: 'progress', mine: true, checksFailing: false, targetDate: '2026-12-13' }],
    }
    const t = pickToday(board([
      card('work', 'progress', 30, { parent, signal: { kind: 'overdue', text: 'Overdue 3 days on #31', tone: 'bad' } }),
      card('work', 'progress', 32, { signal: { kind: 'checks_failing', text: 'Checks failing on #33', tone: 'bad' } }),
    ]), now)
    expect(t.needs.map((r) => [r.card.item.number, r.signal])).toEqual([
      [32, { kind: 'failing' }], [30, { kind: 'late', days: 3 }],
    ])
  })

  it('never shows Done, nor counts it', () => {
    const t = pickToday(board([
      card('work', 'done', 40, { pulls: [pull(41, 'fail')] }),
      card('reviews', 'done', 42, { kind: 'pr' }),
    ]), now)
    expect(t).toEqual({ needs: [], next: [], rest: 0, needsTotal: 0 })
  })

  it('keeps the card with the stronger signal when an item is on the board twice', () => {
    // In progress as plain work, and in Your reviews' Next as a review asked of me.
    const plain = card('work', 'progress', 60, { kind: 'pr' })
    const review = card('reviews', 'next', 60, { kind: 'pr' })
    const t = pickToday(board([plain, review]), now)
    expect(t.needs.map((r) => [r.card.key, r.signal])).toEqual([['review:I_60', { kind: 'review' }]])
    expect(t.next).toEqual([])
    expect(t.needsTotal).toBe(1)
  })

  it('shows an item on the board twice once', () => {
    const a = card('work', 'next', 50, { due: '2026-12-15' })
    const t = pickToday(board([a, { ...a, key: 'again', row: 'bugs' }]), now)
    expect(t.needs).toHaveLength(1)
    expect(t.rest).toBe(0)
  })

  it('is empty on an empty board', () => {
    expect(pickToday(board([]), now)).toEqual({ needs: [], next: [], rest: 0, needsTotal: 0 })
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
