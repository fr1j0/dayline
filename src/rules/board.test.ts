import { describe, expect, it } from 'vitest'
import type { Board, Card, ProjectMeta, ProjectValues, PullSignal, ReviewItem, WorkItem } from '../domain/types'
import { buildBoard } from './board'

const today = new Date(2026, 11, 16, 10, 0) // Wednesday; done window starts 2026-12-09
const mk = (over: Partial<WorkItem> = {}): WorkItem => ({
  id: 'i', kind: 'issue', number: 1, repo: 'acme/app', title: 't', url: 'u',
  state: 'open', closedReason: null, closedAt: null, updatedAt: '2026-12-15T00:00:00Z',
  issueType: null, labels: [], reasons: ['assigned'], projectValues: [],
  parentId: null, subIssues: [], pulls: [], ...over,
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
  return mk({
    id: `pr${number}`, kind: 'pr', number, reasons: ['created'],
    pulls: [pull({ number })], ...over,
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
    expect(b.cells.work.progress).toHaveLength(0)
  })
})

describe('buildBoard: pull requests', () => {
  it('gives my open PR with no linked issue a card in progress', () => {
    const b = build({ items: [prItem()] })
    expect(ids(b.cells.work.progress)).toEqual(['pr7'])
  })
  it('gives no card to a PR that closes an issue already on the board', () => {
    const issue = mk({ id: 'a', pulls: [pull({ number: 7 })] })
    const elsewhere = prItem({ id: 'prX', number: 7, repo: 'acme/other' })
    const b = build({ items: [issue, prItem(), elsewhere] })
    expect(ids(all(b)).sort()).toEqual(['a', 'prX'])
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
