import { describe, it, expect } from 'vitest'
import type { Board, Card, Lane, RowKind, Signal, WorkItem } from '../domain/types'
import { DEFAULT_SETTINGS } from '../state/settings'
import { diffForNotifications } from './diff'

// Invented data: repos, titles and logins are made up.
const ALL_ON = DEFAULT_SETTINGS.notifications

function item(number: number, title: string): WorkItem {
  return {
    id: `I_${number}`, kind: 'issue', number, repo: 'acme/app', title,
    url: `https://github.com/acme/app/issues/${number}`, state: 'open', closedReason: null, closedAt: null,
    updatedAt: '2026-12-15T10:00:00Z', issueType: null, labels: [], reasons: ['assigned'], projectValues: [],
    parentId: null, subIssues: [], subIssuesTotal: 0, pulls: [],
  }
}

function card(row: RowKind, lane: Lane, number: number, title: string, signal: Signal | null, requestedBy?: string): Card {
  const it = item(number, title)
  return {
    key: row === 'reviews' ? `review:${it.id}` : it.id, item: it, row, lane, isBug: row === 'bugs', project: null,
    alsoIn: 0, signal, parent: null, ...(requestedBy !== undefined ? { requestedBy } : {}),
  }
}

function board(cards: Card[]): Board {
  const lanes = (): Record<Lane, Card[]> => ({ next: [], progress: [], done: [] })
  const cells: Board['cells'] = { bugs: lanes(), work: lanes(), reviews: lanes() }
  for (const c of cards) cells[c.row][c.lane].push(c)
  return {
    mode: { kind: 'week', weekdays: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'], todayIndex: 2, doneSince: '2026-12-09' },
    cells, needsYou: 0, generatedAt: '2026-12-16T04:00:00Z',
  }
}

const failing: Signal = { kind: 'checks_failing', text: 'Checks failing', tone: 'bad' }
const overdue: Signal = { kind: 'overdue', text: 'Overdue 1 day', tone: 'bad' }
const size: Signal = { kind: 'size', text: 'Size M', tone: 'muted' }
const from = (login: string): Signal => ({ kind: 'from', text: `From ${login}`, tone: 'review' })

const field = card('work', 'progress', 310, 'TextField', size)
const fieldFailing = card('work', 'progress', 310, 'TextField', failing)
const review = card('reviews', 'next', 383, 'Seed data for the staging tests', from('sam-lee'), 'sam-lee')
const copy = card('work', 'next', 398, 'Onboarding checklist copy', null)
const copyOverdue = card('work', 'next', 398, 'Onboarding checklist copy', overdue)

describe('diffForNotifications', () => {
  it('sends nothing for the first load, so there is no burst', () => {
    expect(diffForNotifications(null, board([fieldFailing, review, copyOverdue]), ALL_ON)).toEqual([])
  })

  it('tells when checks start failing', () => {
    expect(diffForNotifications(board([field]), board([fieldFailing]), ALL_ON)).toEqual([
      { title: 'Checks failed', body: '#310 TextField', url: 'https://github.com/acme/app/issues/310' },
    ])
  })

  it('tells about a new review request and who made it', () => {
    expect(diffForNotifications(board([]), board([review]), ALL_ON)).toEqual([
      {
        title: 'Review requested', body: '#383 Seed data for the staging tests, from sam-lee',
        url: 'https://github.com/acme/app/issues/383',
      },
    ])
  })

  it('leaves out "from" when nobody is named', () => {
    const anonymous = card('reviews', 'next', 383, 'Seed data for the staging tests', null, undefined)
    expect(diffForNotifications(board([]), board([anonymous]), ALL_ON)[0].body).toBe('#383 Seed data for the staging tests')
  })

  it('tells when work becomes overdue', () => {
    expect(diffForNotifications(board([copy]), board([copyOverdue]), ALL_ON)).toEqual([
      { title: 'Overdue', body: '#398 Onboarding checklist copy', url: 'https://github.com/acme/app/issues/398' },
    ])
  })

  it('suppresses each kind when its preference is off', () => {
    const prev = board([field, copy])
    const next = board([fieldFailing, review, copyOverdue])
    expect(diffForNotifications(prev, next, { ...ALL_ON, checksFailed: false }).map((n) => n.title))
      .toEqual(['Review requested', 'Overdue'])
    expect(diffForNotifications(prev, next, { ...ALL_ON, reviewRequested: false }).map((n) => n.title))
      .toEqual(['Checks failed', 'Overdue'])
    expect(diffForNotifications(prev, next, { ...ALL_ON, overdue: false }).map((n) => n.title))
      .toEqual(['Checks failed', 'Review requested'])
  })

  it('sends nothing for an unchanged board', () => {
    const b = board([fieldFailing, review, copyOverdue])
    expect(diffForNotifications(b, board([fieldFailing, review, copyOverdue]), ALL_ON)).toEqual([])
  })
})
