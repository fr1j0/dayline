import { describe, expect, it } from 'vitest'
import type { Board, Card, ProjectMeta, ProjectValues, PullSignal, ReviewItem, WorkItem } from '../domain/types'
import { buildBoard } from './board'
import { matchesFilter } from './filters'

const today = new Date(2026, 11, 16, 10, 0) // Wednesday; done window starts 2026-12-09
const mk = (over: Partial<WorkItem> = {}): WorkItem => ({
  id: 'i', kind: 'issue', number: 1, repo: 'acme/app', title: 't', url: 'u',
  state: 'open', closedReason: null, closedAt: null, updatedAt: '2026-12-15T00:00:00Z',
  issueType: null, labels: [], reasons: ['assigned'], projectValues: [],
  parentId: null, subIssues: [], subIssuesTotal: 0, pulls: [], people: [], ...over,
})
const vals = (over: Partial<ProjectValues> = {}): ProjectValues => ({
  projectId: 'p1', updatedAt: '2026-12-01T00:00:00Z', status: null,
  iterationId: null, size: null, estimate: null, targetDate: null, priority: null, ...over,
})
const status = (option: string) => ({ fieldName: 'Status', option })
const pull = (over: Partial<PullSignal> = {}): PullSignal => ({
  number: 9, url: 'u', state: 'open', isDraft: false, checks: 'none', reviewDecision: null, ...over,
})
const meta = (over: Partial<ProjectMeta> = {}): ProjectMeta => ({
  id: 'p1', number: 1, title: 'Web', owner: 'acme', url: 'u', colorIndex: 2,
  statusFields: [], iteration: null, size: null, estimateFieldName: null,
  targetDateFieldName: null, priority: null, ...over,
})
const prItem = (over: Partial<WorkItem> = {}): WorkItem => {
  const number = over.number ?? 7
  const repo = over.repo ?? 'acme/app'
  const url = over.url ?? `https://github.com/${repo}/pull/${number}`
  return mk({
    id: `pr${number}`, kind: 'pr', number, repo, url, reasons: ['created'],
    pulls: [pull({ number, url })], ...over,
  })
}
const review = (state: ReviewItem['reviewState'], over: Partial<ReviewItem> = {}): ReviewItem => ({
  pr: prItem({ id: `r-${state}`, reasons: ['review'] }),
  reviewState: state, requestedBy: 'Avery', submittedAt: null, ...over,
})

const build = (o: {
  items?: WorkItem[]; reviews?: ReviewItem[]; projects?: ProjectMeta[]; filterProjectId?: string | null
} = {}): Board => buildBoard({
  items: o.items ?? [], reviews: o.reviews ?? [], projects: o.projects ?? [meta(), meta({ id: 'p2', title: 'Mobile' })],
  mappings: {}, filterProjectId: o.filterProjectId ?? null, doneWindowDays: 7, today,
})
const all = (b: Board): Card[] =>
  Object.values(b.cells).flatMap((row) => [...row.next, ...row.progress, ...row.done])
const ids = (cards: Card[]) => cards.map((c) => c.item.id)

describe('buildBoard: the whole board', () => {
  const theirs = mk({ id: 'x', reasons: [], projectValues: [vals()] })
  it('gives an item that is not mine a card only on the whole board', () => {
    expect(ids(all(build({ items: [mk({ id: 'a' }), theirs] })))).toEqual(['a'])
    const whole = buildBoard({
      items: [mk({ id: 'a' }), theirs], reviews: [], projects: [meta()], mappings: {}, filterProjectId: null,
      doneWindowDays: 7, today, whole: true,
    })
    expect(ids(all(whole)).sort()).toEqual(['a', 'x'])
    // Mine then keeps only my work.
    expect(ids(all(whole).filter((c) => matchesFilter(c, 'mine', { mode: whole.mode, today })))).toEqual(['a'])
  })
})

describe('buildBoard: dedup', () => {
  it('merges the reasons of the same issue into one card', () => {
    const b = build({ items: [mk({ id: 'a', reasons: ['assigned'] }), mk({ id: 'a', reasons: ['mentioned'] })] })
    expect(all(b)).toHaveLength(1)
    expect(b.cells.work.next[0].item.reasons).toEqual(['assigned', 'mentioned'])
  })
})

describe('buildBoard: parents', () => {
  const s1 = mk({ id: 's1', parentId: 'P', projectValues: [vals({ status: status('In progress') })] })
  const s2 = mk({ id: 's2', parentId: 'P', projectValues: [vals({ status: status('Todo') })] })

  it('gives one parent card and no cards for its non-bug sub-issues', () => {
    const P = mk({ id: 'P', subIssues: [s1, s2] })
    const b = build({ items: [P, s1, s2] })
    expect(ids(all(b))).toEqual(['P'])
    const card = b.cells.work.progress[0]
    expect(card.item.id).toBe('P')
    expect(card.parent?.total).toBe(2)
    expect(card.signal).toEqual({ kind: 'subissues', text: '0 of 2 done', tone: 'muted' })
  })
  it('gives a bug sub-issue its own Bugs card and counts it on the parent', () => {
    const bug = mk({ id: 'b', parentId: 'P', issueType: 'Bug' })
    const P = mk({ id: 'P', subIssues: [s1, bug] })
    const b = build({ items: [P, s1, bug] })
    expect(ids(b.cells.bugs.next)).toEqual(['b'])
    expect(b.cells.bugs.next[0].isBug).toBe(true)
    expect(b.cells.work.progress[0].parent?.bugCount).toBe(1)
    expect(ids(all(b)).sort()).toEqual(['P', 'b'])
  })
  it('treats a parent with no sub-issues as a normal card', () => {
    const b = build({ items: [mk({ id: 'P', subIssues: [] })] })
    expect(b.cells.work.next[0].parent).toBeNull()
  })
  it('shows a parent fetched only for a mine sub-issue, marking only that one as mine', () => {
    const mine = mk({ id: 'c', parentId: 'P', reasons: ['assigned'] })
    const other = mk({ id: 'o', parentId: 'P', reasons: [], state: 'closed', closedReason: 'completed', closedAt: '2026-12-10T00:00:00Z' })
    const P = mk({ id: 'P', reasons: [], subIssues: [{ ...mine, reasons: [] }, other] })
    const b = build({ items: [mine, P] })
    expect(ids(all(b))).toEqual(['P'])
    const card = b.cells.work.progress[0]
    expect(card.parent?.children.map((c) => [c.item.id, c.mine])).toEqual([['c', true], ['o', false]])
  })
  it('shows a parent that is itself a sub-issue only as a row in its parent card', () => {
    const c = mk({ id: 'c', parentId: 'P' })
    const P = mk({ id: 'P', parentId: 'G', subIssues: [c] })
    const G = mk({ id: 'G', subIssues: [{ ...P, subIssues: [], reasons: [] }] })
    const b = build({ items: [G, P, c] })
    // P is a row in G's card, not a card. One level further down, c is no
    // row of any card, so it keeps its own.
    expect(ids(all(b)).sort()).toEqual(['G', 'c'])
    expect(b.cells.work.next.find((card) => card.item.id === 'G')?.parent?.children.map((ch) => ch.item.id)).toEqual(['P'])
  })
  it('does not place a parent in Done while some sub-issues were not fetched', () => {
    const closed = Array.from({ length: 50 }, (_, k) =>
      mk({ id: `d${k}`, reasons: [], state: 'closed', closedReason: 'completed', closedAt: '2026-12-15T00:00:00Z' }))
    const b = build({ items: [mk({ id: 'P', subIssues: closed, subIssuesTotal: 60 })] })
    const card = all(b)[0]
    expect(card.lane).toBe('progress')
    expect(card.parent?.unfetched).toBe(10)
  })
  it('flags a parent whose sub-issue of mine has failing checks', () => {
    const failing = mk({ id: 'c', number: 31, parentId: 'P', pulls: [pull({ checks: 'fail' })] })
    const other = mk({ id: 'o', number: 32, reasons: [], parentId: 'P', pulls: [pull({ checks: 'fail' })] })
    const mine = build({ items: [mk({ id: 'P', subIssues: [failing] }), failing] })
    expect(all(mine)[0].signal).toEqual({ kind: 'checks_failing', text: 'Checks failing on #31', tone: 'bad' })
    expect(mine.needsYou).toBe(1)
    const notMine = build({ items: [mk({ id: 'P', subIssues: [other] })] })
    expect(all(notMine)[0].signal?.kind).toBe('subissues')
    expect(notMine.needsYou).toBe(0)
  })
  it('flags a parent whose open sub-issue of mine is overdue, below failing checks', () => {
    const late = (id: string, number: number, targetDate: string, over: Partial<WorkItem> = {}) =>
      mk({ id, number, parentId: 'P', projectValues: [vals({ targetDate })], ...over })
    const two = late('c', 31, '2026-12-14')
    const one = late('d', 32, '2026-12-15')
    const b = build({ items: [mk({ id: 'P', subIssues: [one, two] }), one, two] })
    expect(all(b)[0].signal).toEqual({ kind: 'overdue', text: '#31 overdue 2 days', tone: 'bad' })
    // The menu-bar dot and Needs me see it.
    expect(b.needsYou).toBe(1)
    expect(matchesFilter(all(b)[0], 'needsMe', { mode: b.mode, today })).toBe(true)
    const single = build({ items: [mk({ id: 'P', subIssues: [one] }), one] })
    expect(all(single)[0].signal?.text).toBe('#32 overdue 1 day')
    // Failing checks on a sub-issue of mine come first.
    const failing = late('f', 33, '2026-12-20', { pulls: [pull({ checks: 'fail' })] })
    const both = build({ items: [mk({ id: 'P', subIssues: [two, failing] }), two, failing] })
    expect(all(both)[0].signal?.text).toBe('Checks failing on #33')
    // Not mine, or closed: nothing.
    const others = late('o', 34, '2026-12-14', { reasons: [] })
    const closed = late('x', 35, '2026-12-14', { state: 'closed', closedReason: 'completed', closedAt: '2026-12-15T00:00:00Z' })
    expect(all(build({ items: [mk({ id: 'P', subIssues: [others, closed] }), closed] }))[0].signal?.kind).toBe('subissues')
  })
  it("keeps a parent's own failing checks over a sub-issue's overdue date", () => {
    const late = mk({ id: 'c', number: 31, parentId: 'P', projectValues: [vals({ targetDate: '2026-12-14' })] })
    const P = mk({ id: 'P', subIssues: [late], pulls: [pull({ checks: 'fail' })] })
    expect(all(build({ items: [P, late] }))[0].signal?.text).toBe('Checks failing')
  })
  it('drops a reasonless item that is not a parent card', () => {
    expect(all(build({ items: [mk({ id: 'x', reasons: [] })] }))).toHaveLength(0)
  })
})

describe('buildBoard: projects', () => {
  const item = mk({
    id: 'a',
    projectValues: [
      vals({ projectId: 'p1', updatedAt: '2026-12-01T00:00:00Z', status: status('Todo') }),
      vals({ projectId: 'p2', updatedAt: '2026-12-10T00:00:00Z', status: status('In progress') }),
    ],
  })

  it('uses the latest updated project under All projects', () => {
    const card = all(build({ items: [item] }))[0]
    expect(card.project).toEqual({ id: 'p2', title: 'Mobile', colorIndex: 2 })
    expect(card.alsoIn).toBe(1)
    expect(card.lane).toBe('progress')
  })
  it('uses the filtered project values', () => {
    const card = all(build({ items: [item], filterProjectId: 'p1' }))[0]
    expect(card.project?.id).toBe('p1')
    expect(card.lane).toBe('next')
  })
  it('gives "No project" to an item in no project, and leaves it out under a filter', () => {
    const loose = mk({ id: 'n' })
    expect(all(build({ items: [loose] }))[0].project).toBeNull()
    expect(all(build({ items: [loose], filterProjectId: 'p1' }))).toHaveLength(0)
  })
})

describe('buildBoard: done window', () => {
  it('keeps closed work inside the window and drops older or excluded work', () => {
    const b = build({
      items: [
        mk({ id: 'old', state: 'closed', closedReason: 'completed', closedAt: '2026-12-01T00:00:00Z' }),
        mk({ id: 'new', state: 'closed', closedReason: 'completed', closedAt: '2026-12-15T00:00:00Z' }),
        mk({ id: 'np', state: 'closed', closedReason: 'not_planned', closedAt: '2026-12-15T00:00:00Z' }),
      ],
    })
    expect(ids(all(b))).toEqual(['new'])
    expect(ids(b.cells.work.done)).toEqual(['new'])
  })
})

describe('buildBoard: an open issue whose status says Done', () => {
  const doneOn = (setAt: string | undefined, over: Partial<WorkItem> = {}) =>
    mk({ id: 'a', projectValues: [vals({ status: { ...status('Done'), setAt } })], ...over })

  it('is dated by when it was set to Done, not by a later edit', () => {
    expect(all(build({ items: [doneOn('2026-12-01T09:00:00Z')] }))).toEqual([])
    expect(ids(build({ items: [doneOn('2026-12-14T09:00:00Z')] }).cells.work.done)).toEqual(['a'])
  })
  it('goes by its last change in a cache that has no such date', () => {
    expect(ids(build({ items: [doneOn(undefined)] }).cells.work.done)).toEqual(['a'])
  })
  it('shows on the past day it was set to Done', () => {
    const on = (day: string) => ids(all(buildBoard({
      items: [doneOn('2026-12-10T05:00:00Z')], reviews: [], projects: [meta()], mappings: {}, filterProjectId: null,
      doneWindowDays: 7, today, day,
    })))
    expect(on('2026-12-10')).toEqual(['a'])
    expect(on('2026-12-15')).toEqual([])
  })
  it('goes back to Next as Reopened when it was reopened after that, its old pull request merged or not', () => {
    const b = build({ items: [doneOn('2026-12-01T09:00:00Z', { reopenedAt: '2026-12-15T09:00:00Z', pulls: [pull({ state: 'merged' })] })] })
    expect(all(b)).toHaveLength(1)
    expect(b.cells.work.next[0].signal).toEqual({ kind: 'reopened', text: 'Reopened', tone: 'warn' })
  })
  it('is in progress when a new pull request is open for it', () => {
    const b = build({ items: [doneOn('2026-12-01T09:00:00Z', { reopenedAt: '2026-12-15T09:00:00Z', pulls: [pull()] })] })
    expect(b.cells.work.progress[0].signal?.kind).toBe('reopened')
  })
  it('stays done when it was set to Done after it was reopened', () => {
    const b = build({ items: [doneOn('2026-12-15T09:00:00Z', { reopenedAt: '2026-12-14T09:00:00Z' })] })
    expect(ids(b.cells.work.done)).toEqual(['a'])
  })
  it('keeps the column of a status other than Done when reopened', () => {
    const item = mk({ reopenedAt: '2026-12-15T09:00:00Z', projectValues: [vals({ status: { ...status('In review'), setAt: '2026-12-01T09:00:00Z' } })] })
    const [card] = build({ items: [item] }).cells.work.progress
    expect(card.signal?.kind).not.toBe('reopened')
  })
  it('counts as open among the sub-issues of its parent', () => {
    const sub = doneOn('2026-12-01T09:00:00Z', { id: 's', parentId: 'P', reopenedAt: '2026-12-15T09:00:00Z' })
    const b = build({ items: [mk({ id: 'P', subIssues: [sub], subIssuesTotal: 1 }), sub] })
    expect(b.cells.work.next[0].parent).toMatchObject({ done: 0, next: 1 })
  })
})

describe('buildBoard: when done work was finished', () => {
  const closed = mk({ id: 'c', state: 'closed', closedReason: 'completed', closedAt: '2026-12-14T09:00:00Z' })
  it('is when it closed, when its status was set to Done, or when I sent my review; nothing outside Done', () => {
    const b = build({
      items: [closed, mk({ id: 'o', number: 2 }), mk({ id: 's', number: 3, projectValues: [vals({ status: { ...status('Done'), setAt: '2026-12-13T09:00:00Z' } })] })],
      reviews: [review('submitted', { submittedAt: '2026-12-12T09:00:00Z' })],
    })
    expect(all(b).map((c) => [c.item.id, c.doneAt]).sort()).toEqual([
      ['c', '2026-12-14T09:00:00Z'], ['o', undefined], ['r-submitted', '2026-12-12T09:00:00Z'], ['s', '2026-12-13T09:00:00Z'],
    ])
  })
})

describe('buildBoard: reviews row', () => {
  it('places reviews by state with a "From" signal', () => {
    const b = build({
      reviews: [
        review('requested'),
        review('rereview', { submittedAt: '2026-12-14T00:00:00Z' }),
        review('submitted', { submittedAt: '2026-12-15T00:00:00Z' }),
        review('submitted', { pr: prItem({ id: 'stale' }), submittedAt: '2026-12-01T00:00:00Z' }),
      ],
    })
    expect(ids(b.cells.reviews.next)).toEqual(['r-requested'])
    expect(ids(b.cells.reviews.progress)).toEqual(['r-rereview'])
    expect(ids(b.cells.reviews.done)).toEqual(['r-submitted'])
    expect(b.cells.reviews.next[0].signal).toEqual({ kind: 'from', text: 'From Avery', tone: 'review' })
    expect(b.cells.reviews.next[0].row).toBe('reviews')
    expect(b.cells.reviews.next[0].requestedBy).toBe('Avery')
    expect(b.cells.work.progress).toHaveLength(0)
  })
})

describe('buildBoard: pull requests', () => {
  it('gives my open PR with no linked issue a card in progress', () => {
    const b = build({ items: [prItem()] })
    expect(ids(b.cells.work.progress)).toEqual(['pr7'])
  })
  it('gives no card to a PR that closes an issue on the board, matched by URL across repos', () => {
    const closer = prItem({ id: 'prX', number: 7, repo: 'acme/other' })
    const issue = mk({ id: 'a', pulls: [pull({ number: 7, url: closer.url })] })
    const sameNumber = prItem({ id: 'pr7', number: 7, repo: 'acme/app' })
    const b = build({ items: [issue, closer, sameNumber] })
    expect(ids(all(b)).sort()).toEqual(['a', 'pr7'])
  })
  it('gives no card to a PR that closes a sub-issue shown inside a parent card', () => {
    const pr = prItem({ id: 'pr9', number: 9 })
    const child = mk({ id: 'c', reasons: [], parentId: 'P', pulls: [pull({ number: 9, url: pr.url })] })
    const b = build({ items: [mk({ id: 'P', subIssues: [child] }), pr] })
    expect(ids(all(b))).toEqual(['P'])
  })
  it('keeps the card of a PR whose closed issue gets no card', () => {
    const pr = prItem({ id: 'pr8', number: 8 })
    pr.pulls = [pull({ number: 8, url: pr.url, checks: 'fail' })]
    const dropped = mk({
      id: 'np', state: 'closed', closedReason: 'not_planned', closedAt: '2026-12-15T00:00:00Z',
      pulls: [pull({ number: 8, url: pr.url, checks: 'fail' })],
    })
    const b = build({ items: [dropped, pr] })
    expect(ids(all(b))).toEqual(['pr8'])
    expect(b.cells.work.progress[0].signal?.kind).toBe('checks_failing')
    expect(b.needsYou).toBe(1)
  })
})

describe('buildBoard: order in Next', () => {
  it('orders by sprint, then priority, then target date, without moving overdue items', () => {
    const projects = [meta({
      iteration: {
        fieldName: 'Sprint',
        iterations: [
          { id: 'it2', title: 'Sprint 2', startDate: '2026-12-28', durationDays: 14 },
          { id: 'it1', title: 'Sprint 1', startDate: '2026-12-14', durationDays: 14 },
        ],
      },
      priority: { fieldName: 'Priority', options: ['P0', 'P1', 'P2'] },
    })]
    const at = (id: string, v: Partial<ProjectValues>) => mk({ id, projectValues: [vals(v)] })
    const items = [
      at('e', {}),
      at('a', { iterationId: 'it2', priority: 'P0' }),
      at('f', { iterationId: 'it2', priority: 'P1', targetDate: '2026-12-10' }),
      at('b', { iterationId: 'it1', priority: 'P2' }),
      at('c', { iterationId: 'it1', priority: 'P0', targetDate: '2026-12-25' }),
      at('d', { iterationId: 'it1', priority: 'P0', targetDate: '2026-12-24' }),
      at('g', { iterationId: 'it1', priority: 'P0' }),
    ]
    const next = build({ items, projects }).cells.work.next
    expect(ids(next)).toEqual(['d', 'c', 'g', 'b', 'a', 'f', 'e'])
    expect(next.find((c) => c.item.id === 'f')?.signal?.kind).toBe('overdue')
  })
})

describe('buildBoard: the latest first', () => {
  it('puts the latest updated first in Next where the plan says nothing between two, parent issues too', () => {
    const sub = mk({ id: 's', updatedAt: '2026-12-01T08:00:00Z' })
    const items = [
      mk({ id: 'P', updatedAt: '2026-12-10T08:00:00Z', subIssues: [sub] }),
      mk({ id: 'old', updatedAt: '2026-12-08T08:00:00Z' }), mk({ id: 'new', updatedAt: '2026-12-16T08:00:00Z' }),
    ]
    expect(ids(build({ items }).cells.work.next)).toEqual(['new', 'P', 'old'])
  })

  const doing = (id: string, updatedAt: string, o: Partial<WorkItem> = {}) =>
    mk({ id, updatedAt, projectValues: [vals({ status: { fieldName: 'Status', option: 'In progress' } })], ...o })

  it('puts the latest updated first in In progress, a parent issue by its own update like any other', () => {
    const parent = doing('P', '2026-12-10T08:00:00Z', { subIssues: [doing('s', '2026-12-16T09:00:00Z')] })
    const items = [parent, doing('old', '2026-12-08T08:00:00Z'), doing('new', '2026-12-16T08:00:00Z'), doing('mid', '2026-12-14T08:00:00Z')]
    expect(ids(build({ items }).cells.work.progress)).toEqual(['new', 'mid', 'P', 'old'])
  })

  it('puts the latest finished first in Done, whatever was edited since', () => {
    const done = (id: string, closedAt: string, updatedAt: string) => mk({ id, state: 'closed', closedReason: 'completed', closedAt, updatedAt })
    const items = [done('a', '2026-12-14T08:00:00Z', '2026-12-16T09:00:00Z'), done('b', '2026-12-16T07:00:00Z', '2026-12-16T07:00:00Z'), done('c', '2026-12-15T08:00:00Z', '2026-12-15T08:00:00Z')]
    expect(ids(build({ items }).cells.work.done)).toEqual(['b', 'c', 'a'])
  })
})

describe('buildBoard: needsYou', () => {
  it('counts failing checks, overdue cards and requested reviews', () => {
    const b = build({
      items: [
        mk({ id: 'fail', pulls: [pull({ checks: 'fail' })] }),
        mk({ id: 'late', projectValues: [vals({ targetDate: '2026-12-14' })] }),
        mk({ id: 'calm' }),
      ],
      reviews: [review('requested'), review('rereview')],
    })
    expect(b.needsYou).toBe(3)
  })
  it('reports the time mode and when it was built', () => {
    const b = build()
    expect(b.mode.kind).toBe('week')
    expect(b.generatedAt).toBe(today.toISOString())
  })
})

describe('buildBoard: a browsed day', () => {
  const day = (d: string | null, o: { items?: WorkItem[]; reviews?: ReviewItem[] } = {}): Board => buildBoard({
    items: o.items ?? [], reviews: o.reviews ?? [], projects: [meta()], mappings: {}, filterProjectId: null,
    doneWindowDays: 7, today, day: d,
  })
  const closed = (id: string, closedAt: string, over: Partial<WorkItem> = {}) =>
    mk({ id, state: 'closed', closedReason: 'completed', closedAt, updatedAt: closedAt, ...over })

  it('is today when the day is today or none', () => {
    const items = [mk({ id: 'open', projectValues: [vals()] })]
    expect(day(null, { items }).day).toBeNull()
    expect(day('2026-12-16', { items }).day).toBeNull()
    expect(all(day('2026-12-16', { items })).every((c) => c.dim === undefined)).toBe(true)
  })

  it('on a past day, Done holds what closed that local day, by the +07:00 calendar', () => {
    const items = [
      closed('late', '2026-12-15T16:59:00Z'), // 23:59 on Tuesday 15 locally
      closed('next-day', '2026-12-15T17:00:00Z'), // 00:00 on Wednesday 16
      closed('early', '2026-12-14T17:30:00Z'), // 00:30 on Tuesday 15
      closed('monday', '2026-12-14T09:00:00Z'),
    ]
    const b = day('2026-12-15', { items })
    expect(b.day).toEqual({ date: '2026-12-15' })
    expect(ids(b.cells.work.done)).toEqual(['late', 'early'])
  })

  it('reaches days before the done window', () => {
    const b = day('2026-11-20', { items: [closed('old', '2026-11-20T03:00:00Z')] })
    expect(ids(b.cells.work.done)).toEqual(['old'])
  })

  it('counts pull requests merged that day', () => {
    const merged = prItem({ id: 'pr-m', state: 'merged', closedAt: '2026-12-15T05:00:00Z', updatedAt: '2026-12-15T05:00:00Z' })
    expect(ids(day('2026-12-15', { items: [merged] }).cells.work.done)).toEqual(['pr-m'])
    expect(ids(day('2026-12-14', { items: [merged] }).cells.work.done)).toEqual([])
  })

  it('shows Next and In progress as they are now, at full strength: only Done is that day\'s', () => {
    const b = day('2026-12-15', { items: [mk({ id: 'open' })] })
    expect(b.cells.work.next.map((c) => [c.item.id, c.dim])).toEqual([['open', undefined]])
  })

  it('puts reviews submitted that day in Done, by any of my reviews, even on a pull asked again', () => {
    const reviews = [
      review('submitted', { submittedAt: '2026-12-16T02:00:00Z', submittedDates: ['2026-12-15T03:00:00Z', '2026-12-16T02:00:00Z'] }),
      review('requested', {
        pr: prItem({ id: 'again', number: 8, reasons: ['review'] }),
        submittedAt: '2026-12-15T04:00:00Z', submittedDates: ['2026-12-15T04:00:00Z'],
      }),
      review('rereview', {
        pr: prItem({ id: 'other', number: 9, reasons: ['review'] }),
        submittedAt: '2026-12-14T04:00:00Z', submittedDates: ['2026-12-14T04:00:00Z'],
      }),
    ]
    const b = day('2026-12-15', { reviews })
    expect(ids(b.cells.reviews.done)).toEqual(['r-submitted', 'again'])
    expect(ids(b.cells.reviews.next)).toEqual(['again'])
    expect(ids(b.cells.reviews.progress)).toEqual(['other'])
    expect(all(b).every((c) => c.dim === undefined)).toBe(true)
    // Each card keeps a key of its own.
    expect(new Set(all(b).map((c) => c.key)).size).toBe(all(b).length)
  })

  it('falls back to the latest review when a cached review has no list of dates', () => {
    const b = day('2026-12-15', { reviews: [review('submitted', { submittedAt: '2026-12-15T03:00:00Z' })] })
    expect(ids(b.cells.reviews.done)).toEqual(['r-submitted'])
  })

  it("shows today's board for a day after today, browsing stopping at today", () => {
    const items = [
      mk({ id: 'a', projectValues: [vals({ targetDate: '2026-12-18' })] }),
      mk({ id: 'b', projectValues: [vals()] }),
    ]
    const fri = day('2026-12-18', { items })
    expect(fri).toEqual(day(null, { items }))
    expect(fri.day).toBeNull()
  })
})

describe('buildBoard: reviews outside the window', () => {
  // A reach-back fetch for an older day brings reviews whose pull has not moved since; today's board
  // shows only what the regular search would, pulls updated inside the Done window.
  const stale = review('rereview', {
    pr: prItem({ id: 'stale', number: 31, reasons: ['review'], updatedAt: '2026-12-01T00:00:00Z' }),
    submittedAt: '2026-11-30T00:00:00Z', submittedDates: ['2026-11-30T00:00:00Z'],
  })
  const fresh = review('rereview', {
    pr: prItem({ id: 'fresh', number: 32, reasons: ['review'], updatedAt: '2026-12-15T00:00:00Z' }),
    submittedAt: '2026-12-12T00:00:00Z',
  })
  const asked = review('requested', { pr: prItem({ id: 'asked', number: 33, reasons: ['review'], updatedAt: '2026-11-01T00:00:00Z' }) })

  it('leaves a re-review whose pull last changed before the window off today', () => {
    const b = build({ reviews: [stale, fresh, asked] })
    expect(ids(b.cells.reviews.progress)).toEqual(['fresh'])
    expect(ids(b.cells.reviews.next)).toEqual(['asked'])
  })

  it('still shows it, dimmed as it is now, on the older day it was fetched for', () => {
    const b = buildBoard({
      items: [], reviews: [stale], projects: [meta()], mappings: {}, filterProjectId: null, doneWindowDays: 7, today, day: '2026-11-30',
    })
    expect(ids(b.cells.reviews.done)).toEqual(['stale'])
  })
})

describe('buildBoard: the status colour stands still', () => {
  it("colours a card's status by its value, not by the lane the card sits in", () => {
    const pr = prItem({ projectValues: [vals({ status: status('Backlog') })] })
    const issue = mk({ id: 'b', projectValues: [vals({ status: status('Backlog') })] })
    const cards = all(build({ items: [pr, issue] }))
    const of = (id: string) => cards.find((c) => c.item.id === id)!
    // The PR is in progress (an open PR always is), the issue is next: both Backlog chips are next's colour.
    expect([of(pr.id).lane, of(pr.id).statusLane]).toEqual(['progress', 'next'])
    expect([of('b').lane, of('b').statusLane]).toEqual(['next', 'next'])
  })
})

describe('buildBoard: a lane that was guessed', () => {
  const one = (item: Partial<WorkItem>, mappings = {}) => {
    const b = buildBoard({
      items: [mk({ id: 'x', projectValues: [vals({ status: status('Parked') })], ...item })], reviews: [], projects: [meta()],
      mappings, filterProjectId: null, doneWindowDays: 7, today,
    })
    return Object.values(b.cells).flatMap((row) => Object.values(row).flat()).find((c) => c.key === 'x')!
  }

  it('says so when the status decides the lane and Dayline does not know its name', () => {
    expect(one({})).toMatchObject({ lane: 'next', unsureOf: 'Parked' })
  })

  it('says nothing for a known name, or once a lane is chosen', () => {
    expect(one({ projectValues: [vals({ status: status('Backlog') })] }).unsureOf).toBeUndefined()
    expect(one({ projectValues: [] }).unsureOf).toBeUndefined()
    expect(one({}, { p1: { Status: { Parked: 'progress' } } }).unsureOf).toBeUndefined()
  })

  it('says nothing when something else decides it: a pull request, a closed issue, a parent with sub-issues', () => {
    expect(one({ kind: 'pr', pulls: [pull()] }).unsureOf).toBeUndefined()
    expect(one({ state: 'closed', closedReason: 'completed', closedAt: '2026-12-16T01:00:00Z' }).unsureOf).toBeUndefined()
    expect(one({ subIssues: [mk({ id: 'kid' })], subIssuesTotal: 1 }).unsureOf).toBeUndefined()
  })
})
