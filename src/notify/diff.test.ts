import { describe, it, expect } from 'vitest'
import type { Board, Card, Lane, PullSignal, RowKind, Signal, WorkItem } from '../domain/types'
import { DEFAULT_SETTINGS } from '../state/settings'
import { diffForNotifications, inOne, type AppNotification } from './diff'

// Invented data: repos, titles and logins are made up. Today is 16 December 2026.
const ME = 'jo-park'
const ALL_ON = { checksFailed: true, reviewed: true, reviewRequested: true, overdue: true }
const PROJECT = { id: 'P_app', title: 'Acme App', colorIndex: 0 }

function pull(checks: PullSignal['checks']): PullSignal[] {
  return [{ number: 525, url: 'https://github.com/acme/app/pull/525', state: 'open', isDraft: false, checks, reviewDecision: null }]
}

function item(number: number, title: string, over: Partial<WorkItem> = {}): WorkItem {
  return {
    id: `I_${number}`, kind: 'issue', number, repo: 'acme/app', title,
    url: `https://github.com/acme/app/issues/${number}`, state: 'open', closedReason: null, closedAt: null,
    updatedAt: '2026-12-15T10:00:00Z', issueType: null, labels: [], reasons: ['assigned'], projectValues: [],
    parentId: null, subIssues: [], subIssuesTotal: 0, pulls: [], people: [], ...over,
  }
}

const due = (targetDate: string) => [{
  projectId: PROJECT.id, updatedAt: '2026-12-15T10:00:00Z', status: null, iterationId: null, size: null, estimate: null,
  targetDate, priority: null,
}]

function card(row: RowKind, lane: Lane, it: WorkItem, signal: Signal | null = null, requestedBy?: string): Card {
  return {
    key: row === 'reviews' ? `review:${it.id}` : it.id, item: it, row, lane, isBug: row === 'bugs', project: PROJECT,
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

const field = card('work', 'progress', item(310, 'TextField', { pulls: pull('pass') }))
const fieldFailing = card('work', 'progress', item(310, 'TextField', { pulls: pull('fail') }), failing)
const review = card('reviews', 'next', item(383, 'Seed data for the staging tests'), null, 'sam-lee')
const copy = card('work', 'next', item(398, 'Onboarding checklist copy', { projectValues: due('2026-12-20') }))
const copyOverdue = card('work', 'next', item(398, 'Onboarding checklist copy', { projectValues: due('2026-12-15') }), overdue)

/** The conditions known after a refresh that showed `cards`. */
const after = (cards: Card[]) => diffForNotifications(null, board(cards), ALL_ON, ME).known
const sent = (before: Card[], now: Card[], prefs = ALL_ON) => diffForNotifications(after(before), board(now), prefs, ME).notifications
  .map(({ title, body, url }) => ({ title, body, url }))

describe('diffForNotifications', () => {
  it('sends nothing for the first load, so there is no burst', () => {
    expect(diffForNotifications(null, board([fieldFailing, review, copyOverdue]), ALL_ON, ME).notifications).toEqual([])
  })

  it('tells when checks start failing', () => {
    expect(sent([field], [fieldFailing])).toEqual([
      { title: 'Checks failed', body: '#310 TextField', url: 'https://github.com/acme/app/issues/310' },
    ])
  })

  it('tells about a new review request and who made it', () => {
    expect(sent([], [review])).toEqual([{
      title: 'Review requested', body: '#383 Seed data for the staging tests, from sam-lee',
      url: 'https://github.com/acme/app/issues/383',
    }])
  })

  it('leaves out "from" when nobody is named', () => {
    const anonymous = card('reviews', 'next', item(383, 'Seed data for the staging tests'))
    expect(sent([], [anonymous])[0].body).toBe('#383 Seed data for the staging tests')
  })

  it('tells when work becomes overdue', () => {
    expect(sent([copy], [copyOverdue])).toEqual([
      { title: 'Overdue', body: '#398 Onboarding checklist copy', url: 'https://github.com/acme/app/issues/398' },
    ])
  })

  it('suppresses each kind when its preference is off', () => {
    const before = [field, copy]
    const now = [fieldFailing, review, copyOverdue]
    expect(sent(before, now, { ...ALL_ON, checksFailed: false }).map((n) => n.title)).toEqual(['Review requested', 'Overdue'])
    expect(sent(before, now, { ...ALL_ON, reviewRequested: false }).map((n) => n.title)).toEqual(['Checks failed', 'Overdue'])
    expect(sent(before, now, { ...ALL_ON, overdue: false }).map((n) => n.title)).toEqual(['Checks failed', 'Review requested'])
  })

  it('sends nothing for an unchanged board', () => {
    expect(sent([fieldFailing, review, copyOverdue], [fieldFailing, review, copyOverdue])).toEqual([])
  })

  it('does not repeat "Overdue" when checks on an overdue item go from failing to passing', () => {
    const both = card('work', 'next', item(398, 'Onboarding checklist copy', { projectValues: due('2026-12-15'), pulls: pull('fail') }), failing)
    const passing = card('work', 'next', item(398, 'Onboarding checklist copy', { projectValues: due('2026-12-15'), pulls: pull('pass') }), overdue)
    expect(sent([both], [passing])).toEqual([])
  })

  it('counts nothing in Done: work remapped there clears, and needs the user again when it comes back', () => {
    const inDone = { ...fieldFailing, lane: 'done' as const, signal: null }
    const known = after([fieldFailing, copyOverdue])
    const step = diffForNotifications(known, board([inDone, { ...copyOverdue, lane: 'done', signal: null }]), ALL_ON, ME)
    expect(step.notifications).toEqual([])
    expect(step.known.size).toBe(0)
    expect(diffForNotifications(step.known, board([fieldFailing, copyOverdue]), ALL_ON, ME).notifications.map((n) => n.title))
      .toEqual(['Checks failed', 'Overdue'])
  })

  it('notifies again when a condition clears and comes back', () => {
    const cleared = diffForNotifications(after([fieldFailing]), board([field]), ALL_ON, ME)
    expect(cleared.notifications).toEqual([])
    expect(diffForNotifications(cleared.known, board([fieldFailing]), ALL_ON, ME).notifications.map((n) => n.title))
      .toEqual(['Checks failed'])
  })

  it('tells when a sub-issue of mine shown in a parent card becomes overdue, and only an open one of mine', () => {
    const sub = (targetDate: string, over: Partial<WorkItem> = {}) => item(412, 'Empty state art', { projectValues: due(targetDate), ...over })
    const parentWith = (child: WorkItem, mine = true) => ({
      ...card('work', 'progress', item(400, 'Onboarding')),
      parent: { done: 0, progress: 0, next: 1, total: 1, bugCount: 0, unfetched: 0,
        children: [{ item: child, lane: 'next' as const, mine, checksFailing: false, targetDate: child.projectValues[0].targetDate }] },
    })
    expect(sent([parentWith(sub('2026-12-20'))], [parentWith(sub('2026-12-14'))])).toEqual([
      { title: 'Overdue', body: '#412 Empty state art', url: 'https://github.com/acme/app/issues/412' },
    ])
    expect(sent([], [parentWith(sub('2026-12-14'), false)])).toEqual([])
    expect(sent([], [parentWith(sub('2026-12-14', { state: 'closed' }))])).toEqual([])
  })

  it('tells about failing checks on a sub-issue of mine only while it is open and not in Done', () => {
    const sub = (over: Partial<WorkItem> = {}) => item(412, 'Empty state art', { pulls: pull('fail'), ...over })
    const parentWith = (child: WorkItem, lane: Lane) => ({
      ...card('work', 'progress', item(400, 'Onboarding')),
      parent: { done: 0, progress: 0, next: 1, total: 1, bugCount: 0, unfetched: 0,
        children: [{ item: child, lane, mine: true, checksFailing: true, targetDate: null }] },
    })
    expect(sent([], [parentWith(sub(), 'progress')])).toEqual([
      { title: 'Checks failed', body: '#412 Empty state art', url: 'https://github.com/acme/app/issues/412' },
    ])
    expect(sent([], [parentWith(sub(), 'done')])).toEqual([])
    expect(sent([], [parentWith(sub({ state: 'closed' }), 'progress')])).toEqual([])
  })

  it('remembers conditions while their preference is off, so turning it on sends no backlog', () => {
    const off = diffForNotifications(after([field]), board([fieldFailing]), { ...ALL_ON, checksFailed: false }, ME)
    expect(off.notifications).toEqual([])
    expect(diffForNotifications(off.known, board([fieldFailing]), ALL_ON, ME).notifications).toEqual([])
  })

  describe('a review of my pull request', () => {
    const mine = (reviewDecision: PullSignal['reviewDecision'], over: Partial<PullSignal> = {}): PullSignal => ({
      number: 431, url: 'https://github.com/acme/app/pull/431', state: 'open', isDraft: false, checks: 'pass', reviewDecision,
      author: ME, title: 'Turn the export button on again', ...over,
    })
    const on = (p: PullSignal, over: Partial<WorkItem> = {}) => card('work', 'progress', item(412, 'Export button stays off', { pulls: [p], ...over }))
    const waiting = on(mine('review_required'))

    it('tells when it is approved, by its own number and title', () => {
      expect(sent([waiting], [on(mine('approved'))])).toEqual([
        { title: 'Approved', body: '#431 Turn the export button on again', url: 'https://github.com/acme/app/pull/431' },
      ])
    })

    it('tells when changes are requested, and again when it is then approved', () => {
      const asked = on(mine('changes_requested'))
      expect(sent([waiting], [asked]).map((n) => n.title)).toEqual(['Changes requested'])
      expect(sent([asked], [on(mine('approved'))]).map((n) => n.title)).toEqual(['Approved'])
    })

    it("says nothing about someone else's, a draft, or one that is merged", () => {
      expect(sent([waiting], [on(mine('approved', { author: 'sam-lee' }))])).toEqual([])
      expect(sent([waiting], [on(mine('approved', { author: undefined }))])).toEqual([])
      expect(sent([waiting], [on(mine('approved', { isDraft: true }))])).toEqual([])
      expect(sent([waiting], [on(mine('approved', { state: 'merged' }))])).toEqual([])
    })

    it('tells once when two cards share it', () => {
      const other = card('work', 'next', item(413, 'Say why an export failed', { pulls: [mine('approved')] }))
      expect(sent([waiting], [on(mine('approved')), other])).toHaveLength(1)
    })

    it('covers the pull requests of my sub-issues', () => {
      const parent = {
        ...card('work', 'progress', item(400, 'Exports')),
        parent: { done: 0, progress: 1, next: 0, total: 1, bugCount: 0, unfetched: 0,
          children: [{ item: item(412, 'Export button stays off', { pulls: [mine('approved')] }), lane: 'progress' as const, mine: true, checksFailing: false, targetDate: null }] },
      }
      expect(sent([], [parent]).map((n) => n.title)).toEqual(['Approved'])
    })

    it('is quiet when its preference is off, and sends no backlog when it is turned on', () => {
      const off = diffForNotifications(after([waiting]), board([on(mine('approved'))]), { ...ALL_ON, reviewed: false }, ME)
      expect(off.notifications).toEqual([])
      expect(diffForNotifications(off.known, board([on(mine('approved'))]), ALL_ON, ME).notifications).toEqual([])
    })
  })
})

describe('inOne', () => {
  const n = (title: AppNotification['title'], id = 1): AppNotification => ({ id: `I_${id}`, kind: 'reviewed', title, body: `#${id} Something`, url: `https://github.com/acme/app/issues/${id}` })

  it('is nothing for nothing, and a single one as it is', () => {
    expect(inOne([])).toBeNull()
    expect(inOne([n('Approved')])).toEqual({ title: 'Approved', body: '#1 Something', url: 'https://github.com/acme/app/issues/1' })
  })
  it('sums several up in one that opens Dayline', () => {
    expect(inOne([n('Checks failed'), n('Checks failed', 2), n('Review requested', 3)])).toEqual({
      title: '3 things need you', body: '2 checks failed, 1 review requested', url: null,
    })
  })
  it('words each kind for one and for more', () => {
    const all = ['Checks failed', 'Approved', 'Changes requested', 'Review requested', 'Overdue'] as const
    expect(inOne(all.map((t) => n(t)))!.body).toBe('1 check failed, 1 approved, 1 needs changes, 1 review requested, 1 overdue')
    expect(inOne(all.flatMap((t) => [n(t), n(t, 2)]))!.body).toBe('2 checks failed, 2 approved, 2 need changes, 2 reviews requested, 2 overdue')
  })
})

describe('the defaults', () => {
  it('tell only what a person asks for or answers: the board shows the rest', () => {
    expect(DEFAULT_SETTINGS.notifications).toEqual({ checksFailed: false, reviewed: true, reviewRequested: true, overdue: false })
  })
})
