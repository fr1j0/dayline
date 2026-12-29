import { describe, expect, it } from 'vitest'
import type { Card, Lane, ParentSummary, ProjectMeta, ProjectValues, PullSignal, WorkItem } from '../domain/types'
import { cardTargetDate, cardValues, failingOpenPull, pickSignal, sizeLabel } from './signal'

const today = new Date(2026, 11, 16, 10, 0) // Wednesday
const mk = (over: Partial<WorkItem> = {}): WorkItem => ({
  id: 'i', kind: 'issue', number: 1, repo: 'acme/app', title: 't', url: 'u',
  state: 'open', closedReason: null, closedAt: null, updatedAt: '2026-12-01T00:00:00Z',
  issueType: null, labels: [], reasons: ['assigned'], projectValues: [],
  parentId: null, subIssues: [], subIssuesTotal: 0, pulls: [], people: [], ...over,
})
const pull = (over: Partial<PullSignal> = {}): PullSignal => ({
  number: 9, url: 'u', state: 'open', isDraft: false, checks: 'none', reviewDecision: null, ...over,
})
const vals = (over: Partial<ProjectValues> = {}): ProjectValues => ({
  projectId: 'p1', updatedAt: '2026-12-01T00:00:00Z', status: null,
  iterationId: null, size: null, estimate: null, targetDate: null, priority: null, ...over,
})
const meta = (size: ProjectMeta['size'] = null): ProjectMeta => ({
  id: 'p1', number: 1, title: 'P', owner: 'acme', url: 'u', colorIndex: 0,
  statusFields: [], iteration: null, size, estimateFieldName: null,
  targetDateFieldName: null, priority: null,
})
const parentSummary = (over: Partial<ParentSummary> = {}): ParentSummary => ({
  done: 2, progress: 3, next: 9, total: 14, bugCount: 0, unfetched: 0, children: [], ...over,
})
const pick = (
  o: { item?: WorkItem; lane?: Lane; values?: ProjectValues | null; meta?: ProjectMeta | null; parent?: ParentSummary | null; reopened?: boolean } = {},
) => pickSignal({ item: mk(), lane: 'progress', values: null, meta: null, parent: null, today, ...o })

describe('pickSignal', () => {
  it('failing checks beat overdue', () => {
    const item = mk({ pulls: [pull({ checks: 'fail' })] })
    expect(pick({ item, values: vals({ targetDate: '2026-12-10' }) }))
      .toEqual({ kind: 'checks_failing', text: 'Checks failing', tone: 'bad' })
  })
  it('says Reopened after failing checks and overdue, before anything else', () => {
    const merged = mk({ pulls: [pull({ state: 'merged' })] })
    expect(pick({ item: merged, reopened: true })).toEqual({ kind: 'reopened', text: 'Reopened', tone: 'warn' })
    expect(pick({ reopened: true, values: vals({ targetDate: '2026-12-17' }) })?.kind).toBe('reopened')
    expect(pick({ reopened: true, values: vals({ targetDate: '2026-12-10' }) })?.kind).toBe('overdue')
    expect(pick({ reopened: true, item: mk({ pulls: [pull({ checks: 'fail' })] }) })?.kind).toBe('checks_failing')
  })
  it('ignores failing checks on a pull that is not open', () => {
    const item = mk({ pulls: [pull({ state: 'merged', checks: 'fail' })] })
    expect(pick({ item })?.kind).not.toBe('checks_failing')
  })
  it('overdue singular and plural', () => {
    expect(pick({ values: vals({ targetDate: '2026-12-15' }) }))
      .toEqual({ kind: 'overdue', text: 'Overdue 1 day', tone: 'bad' })
    expect(pick({ values: vals({ targetDate: '2026-12-13' }) })?.text).toBe('Overdue 3 days')
  })
  it('due soon wording', () => {
    expect(pick({ values: vals({ targetDate: '2026-12-16' }) }))
      .toEqual({ kind: 'due_soon', text: 'Due today', tone: 'warn' })
    expect(pick({ values: vals({ targetDate: '2026-12-17' }) })?.text).toBe('Due tomorrow')
    expect(pick({ values: vals({ targetDate: '2026-12-18' }) })?.text).toBe('Due Friday')
    expect(pick({ values: vals({ targetDate: '2026-12-19' }) })?.text).toBe('Due Saturday')
  })
  it('waits on approval only for an open, non-draft pull needing review', () => {
    const waiting = mk({ kind: 'pr', pulls: [pull({ reviewDecision: 'review_required' })] })
    expect(pick({ item: waiting })).toEqual({ kind: 'awaiting_approval', text: 'Needs review', tone: 'muted' })
    const draft = mk({ pulls: [pull({ isDraft: true, reviewDecision: 'review_required' })] })
    expect(pick({ item: draft })).toBeNull()
    const closed = mk({ pulls: [pull({ state: 'closed', reviewDecision: 'review_required' })] })
    expect(pick({ item: closed })).toBeNull()
  })
  it('says how the review went, once there is nothing more urgent', () => {
    const of = (...d: PullSignal['reviewDecision'][]) => pick({ item: mk({ kind: 'pr', pulls: d.map((reviewDecision) => pull({ reviewDecision })) }) })
    expect(of('approved')).toEqual({ kind: 'approved', text: 'Approved', tone: 'ok' })
    expect(of('changes_requested', 'approved')).toEqual({ kind: 'changes_requested', text: 'Changes requested', tone: 'bad' })
    expect(of('approved', 'review_required')?.text).toBe('Needs review')
    expect(of('approved', null)).toBeNull()
    expect(pick({ item: mk({ kind: 'pr', pulls: [pull({ checks: 'fail', reviewDecision: 'approved' })] }) })?.text).toBe('Checks failing')
  })
  it('shows sub-issue progress', () => {
    expect(pick({ parent: parentSummary() })).toEqual({ kind: 'subissues', text: '2 of 14 done', tone: 'muted' })
  })
  it('shows size and estimate', () => {
    expect(pick({ values: vals({ size: 5 }), meta: meta({ fieldName: 'Size', kind: 'points' }) })?.text).toBe('5 points')
    expect(pick({ values: vals({ size: 1 }), meta: meta({ fieldName: 'Size', kind: 'points' }) })?.text).toBe('1 point')
    expect(pick({ values: vals({ size: 'M' }), meta: meta({ fieldName: 'Size', kind: 'tshirt' }) })?.text).toBe('Size M')
    expect(pick({ values: vals({ estimate: 3 }), meta: meta() })).toEqual({ kind: 'size', text: 'Estimate 3', tone: 'muted' })
  })
  it('returns null when nothing applies', () => {
    expect(pick()).toBeNull()
  })
  it('done lane: merged pull, merged pr, approved pr, else null', () => {
    const merged = { kind: 'merged', text: 'Merged', tone: 'merged' }
    expect(pick({ lane: 'done', item: mk({ pulls: [pull({ state: 'merged' })] }) })).toEqual(merged)
    expect(pick({ lane: 'done', item: mk({ kind: 'pr', state: 'merged', pulls: [] }) })).toEqual(merged)
    expect(pick({ lane: 'done', item: mk({ kind: 'pr', pulls: [pull({ reviewDecision: 'approved' })] }) }))
      .toEqual({ kind: 'approved', text: 'Approved', tone: 'ok' })
    expect(pick({ lane: 'done', values: vals({ targetDate: '2026-12-10', size: 5 }), parent: parentSummary() })).toBeNull()
  })
  it('open issue with a merged pull shows Merged unless something higher applies', () => {
    const item = mk({ pulls: [pull({ state: 'merged' })] })
    expect(pick({ item, parent: parentSummary() })).toEqual({ kind: 'merged', text: 'Merged', tone: 'merged' })
    expect(pick({ item, values: vals({ targetDate: '2026-12-10' }) })?.kind).toBe('overdue')
    expect(pick({ item, values: vals({ targetDate: '2026-12-17' }) })?.kind).toBe('due_soon')
    const failing = mk({ pulls: [pull({ state: 'merged' }), pull({ checks: 'fail' })] })
    expect(pick({ item: failing })?.kind).toBe('checks_failing')
  })
})

describe('sizeLabel', () => {
  it('returns null without values or size', () => {
    expect(sizeLabel(null, null)).toBeNull()
    expect(sizeLabel(vals(), meta())).toBeNull()
  })
})

describe('failingOpenPull', () => {
  it('is the open pull request whose checks fail; closed or passing ones are not', () => {
    const bad = pull({ number: 12, checks: 'fail' })
    expect(failingOpenPull(mk({ pulls: [pull({ checks: 'pass' }), bad] }))).toBe(bad)
    expect(failingOpenPull(mk({ pulls: [pull({ state: 'merged', checks: 'fail' })] }))).toBeNull()
    expect(failingOpenPull(mk())).toBeNull()
  })
})

describe('cardValues and cardTargetDate', () => {
  const card = (projectId: string | null, item: WorkItem): Card => ({
    key: item.id, item, row: 'work', lane: 'next', isBug: false, alsoIn: 0, parent: null, signal: null,
    project: projectId ? { id: projectId, title: 'P', colorIndex: 0 } : null,
  })
  const item = mk({ projectValues: [vals({ projectId: 'p1', targetDate: '2026-12-18' }), vals({ projectId: 'p2', targetDate: '2026-12-20' })] })

  it("reads the card's own project", () => {
    expect(cardValues(card('p2', item))?.projectId).toBe('p2')
    expect(cardTargetDate(card('p2', item))).toBe('2026-12-20')
  })

  it('is null without a project or a date there', () => {
    expect(cardValues(card(null, item))).toBeNull()
    expect(cardTargetDate(card(null, item))).toBeNull()
    expect(cardTargetDate(card('p1', mk({ projectValues: [vals()] })))).toBeNull()
  })
})
