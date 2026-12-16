import { describe, expect, it } from 'vitest'
import type { ProjectValues, PullSignal, StatusMappings, WorkItem } from '../domain/types'
import { placeParent, summarizeParent } from './parents'

const mk = (over: Partial<WorkItem> = {}): WorkItem => ({
  id: 'i', kind: 'issue', number: 1, repo: 'acme/app', title: 't', url: 'u',
  state: 'open', closedReason: null, closedAt: null, updatedAt: '2026-12-01T00:00:00Z',
  issueType: null, labels: [], reasons: ['assigned'], projectValues: [],
  parentId: 'P', subIssues: [], subIssuesTotal: 0, pulls: [], people: [], ...over,
})
const vals = (option: string, projectId = 'p1', updatedAt = '2026-12-01T00:00:00Z'): ProjectValues => ({
  projectId, updatedAt, status: { fieldName: 'Status', option },
  iterationId: null, size: null, estimate: null, targetDate: null, priority: null,
})
const pull = (over: Partial<PullSignal> = {}): PullSignal => ({
  number: 9, url: 'u', state: 'open', isDraft: false, checks: 'none', reviewDecision: null, ...over,
})
const none: StatusMappings = {}
let n = 0
const child = (kind: 'done' | 'progress' | 'next' | 'skip', over: Partial<WorkItem> = {}): WorkItem => {
  n += 1
  const id = `c${n}`
  if (kind === 'done') return mk({ id, state: 'closed', closedReason: 'completed', ...over })
  if (kind === 'skip') return mk({ id, state: 'closed', closedReason: 'not_planned', ...over })
  return mk({ id, projectValues: [vals(kind === 'progress' ? 'In progress' : 'Backlog')], ...over })
}
const parentOf = (subs: WorkItem[]) => mk({ id: 'P', parentId: null, subIssues: subs })
const many = (k: 'done' | 'progress' | 'next', count: number) => Array.from({ length: count }, () => child(k))

describe('summarizeParent', () => {
  const subs = [...many('done', 2), ...many('progress', 3), ...many('next', 9), child('skip')]

  it('counts lanes and drops not planned', () => {
    const s = summarizeParent(parentOf(subs), new Set(), none)
    expect([s.done, s.progress, s.next, s.total]).toEqual([2, 3, 9, 14])
    expect(s.children).toHaveLength(14)
  })
  it('orders progress, next, done with mine first inside each group', () => {
    const list = [...many('done', 1), ...many('next', 2), ...many('progress', 2)]
    const mineIds = new Set([list[2].id, list[4].id]) // second next, second progress
    const s = summarizeParent(parentOf(list), mineIds, none)
    expect(s.children.map((c) => c.lane)).toEqual(['progress', 'progress', 'next', 'next', 'done'])
    expect(s.children[0].item.id).toBe(list[4].id)
    expect(s.children[0].mine).toBe(true)
    expect(s.children[1].mine).toBe(false)
    expect(s.children[2].item.id).toBe(list[2].id)
  })
  it('uses the open PR rule when a child has no project values', () => {
    const open = mk({ id: 'o', pulls: [pull()] })
    const closed = mk({ id: 'd', state: 'closed', closedReason: 'completed' })
    const s = summarizeParent(parentOf([open, closed]), new Set(), none)
    expect(s.children.find((c) => c.item.id === 'o')?.lane).toBe('progress')
    expect(s.children.find((c) => c.item.id === 'd')?.lane).toBe('done')
  })
  it('counts bugs and flags failing checks', () => {
    const bug = child('next', { issueType: 'Bug' })
    const failing = child('progress', { pulls: [pull({ checks: 'pass' }), pull({ checks: 'fail' })] })
    const s = summarizeParent(parentOf([bug, failing, child('next')]), new Set(), none)
    expect(s.bugCount).toBe(1)
    expect(s.children.filter((c) => c.checksFailing)).toHaveLength(1)
    expect(s.children.find((c) => c.item.id === failing.id)?.checksFailing).toBe(true)
  })
  it('ignores failing checks on a merged pull', () => {
    const merged = child('progress', { pulls: [pull({ state: 'merged', checks: 'fail' })] })
    const s = summarizeParent(parentOf([merged]), new Set(), none)
    expect(s.children[0].checksFailing).toBe(false)
  })
  it('counts only bug sub-issues that are not done', () => {
    const openBug = child('next', { issueType: 'Bug' })
    const doneBug = child('done', { issueType: 'Bug' })
    const s = summarizeParent(parentOf([openBug, doneBug]), new Set(), none)
    expect(s.bugCount).toBe(1)
  })
  it('returns total 0 with no sub-issues', () => {
    const s = summarizeParent(parentOf([]), new Set(), none)
    expect(s).toMatchObject({ done: 0, progress: 0, next: 0, total: 0, bugCount: 0, unfetched: 0, children: [] })
  })
  it('chooses child values like the board: filtered project, else latest', () => {
    const c = mk({ id: 'x', projectValues: [vals('Done', 'p1', '2026-12-01T00:00:00Z'), vals('Backlog', 'p2', '2026-12-09T00:00:00Z')] })
    expect(summarizeParent(parentOf([c]), new Set(), none).children[0].lane).toBe('next')
    expect(summarizeParent(parentOf([c]), new Set(), none, 'p1').children[0].lane).toBe('done')
    expect(summarizeParent(parentOf([c]), new Set(), none, 'zz').children[0].lane).toBe('next')
  })
  it("keeps each child's target date, from the same project values as its lane", () => {
    const c = mk({ id: 'x', projectValues: [
      { ...vals('Backlog', 'p1', '2026-12-01T00:00:00Z'), targetDate: '2026-12-14' },
      { ...vals('Backlog', 'p2', '2026-12-09T00:00:00Z'), targetDate: '2026-12-20' },
    ] })
    expect(summarizeParent(parentOf([c]), new Set(), none).children[0].targetDate).toBe('2026-12-20')
    expect(summarizeParent(parentOf([c]), new Set(), none, 'p1').children[0].targetDate).toBe('2026-12-14')
    expect(summarizeParent(parentOf([mk({ id: 'y' })]), new Set(), none).children[0].targetDate).toBeNull()
  })
})

describe('placeParent', () => {
  const place = (d: number, p: number, nx: number) =>
    placeParent({ done: d, progress: p, next: nx, total: d + p + nx, bugCount: 0, unfetched: 0, children: [] })
  it('progress when any child is in progress', () => expect(place(2, 3, 9)).toBe('progress'))
  it('done when all done', () => expect(place(4, 0, 0)).toBe('done'))
  it('next when nothing started', () => expect(place(0, 0, 5)).toBe('next'))
  it('progress when some done and rest next', () => expect(place(2, 0, 12)).toBe('progress'))
})
