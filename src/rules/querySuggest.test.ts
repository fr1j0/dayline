import { describe, expect, it } from 'vitest'
import type { Card, ProjectMeta, WorkItem } from '../domain/types'
import { querySuggestions, QUERY_PER_GROUP } from './querySuggest'
import type { QueryContext } from './queryMatch'

const today = new Date(2026, 11, 16, 10)
const meta: ProjectMeta = {
  id: 'p1', number: 1, title: 'Platform', owner: 'acme', url: '', colorIndex: 2,
  statusFields: [{ id: 'f1', name: 'Status', options: ['Todo', 'In review', 'Done'] }],
  iteration: { fieldName: 'Sprint', iterations: [
    { id: 'i14', title: 'Sprint 14', startDate: '2026-12-07', durationDays: 14 },
    { id: 'i13', title: 'Sprint 13', startDate: '2026-11-23', durationDays: 14 },
    { id: 'i15', title: 'Sprint 15', startDate: '2026-12-21', durationDays: 14 },
  ] },
  size: null, estimateFieldName: null, targetDateFieldName: 'Due date',
  priority: { fieldName: 'Priority', options: ['P0', 'P1', 'P2'] },
}
const ctx: QueryContext = { projects: [meta], viewer: 'jo-park', today }
const card = (it: Partial<WorkItem>, over: Partial<Card> = {}): Card => ({
  key: it.id ?? 'x', row: 'work', lane: 'next', isBug: false, project: { id: 'p1', title: 'Platform', colorIndex: 2 }, alsoIn: 0, signal: null, parent: null,
  item: {
    id: 'x', kind: 'issue', number: 1, repo: 'acme/app', title: 't', url: '', state: 'open', closedReason: null, closedAt: null,
    updatedAt: '2026-12-15T10:00:00Z', issueType: null, labels: [], reasons: [], parentId: null, subIssues: [], subIssuesTotal: 0,
    pulls: [], people: [], projectValues: [], ...it,
  },
  ...over,
})
const cards = [
  card({ id: 'a', labels: ['bug', 'backend'], people: [{ login: 'ria-ng', avatarUrl: '' }] }),
  card({ id: 'b', labels: ['needs triage', 'ui'], people: [{ login: 'tom-ek', avatarUrl: '' }] }),
  card({ id: 'r', people: [{ login: 'sam', avatarUrl: '' }] }, { row: 'reviews' }),
]
const s = (input: string) => querySuggestions(input, cards, ctx)
const inserts = (input: string) => s(input).list.map((x) => x.insert)

describe('querySuggestions: field names', () => {
  it('offers a field, then no: and has: for it, with a glimpse of its values', () => {
    const r = s('pri')
    expect(r.group).toBe('Fields')
    expect(r.list[0]).toMatchObject({ insert: 'priority:', hint: 'P0, P1, P2' })
    expect(inserts('pri').slice(0, 3)).toEqual(['priority:', 'no:priority', 'has:priority'])
  })

  it('offers no field none of the projects has, and lists me once', () => {
    const bare = { ...ctx, projects: [{ ...meta, iteration: null, priority: null }] }
    expect(querySuggestions('no:', cards, bare).list.map((x) => x.insert)).not.toContain('no:iteration')
    expect(querySuggestions('prio', cards, bare).list).toEqual([])
    const withMe = [...cards, card({ id: 'm', people: [{ login: 'jo-park', avatarUrl: '' }] })]
    expect(querySuggestions('assignee:', withMe, ctx).list.map((x) => x.insert)).toEqual(['assignee:@me', 'assignee:ria-ng', 'assignee:tom-ek'])
  })

  it('keeps the minus on -has: and -no: suggestions', () => {
    expect(querySuggestions('-has:label', cards, ctx).list[0].insert).toBe('-has:label')
    expect(querySuggestions('-no:lab', cards, ctx).list[0].insert).toBe('-no:label')
  })

  it('offers no status field Dayline holds no values for', () => {
    const more = { ...ctx, projects: [{ ...meta, statusFields: [...meta.statusFields, { id: 'f3', name: 'Delivery Status', options: [] }] }] }
    expect(querySuggestions('deliv', cards, more).list).toEqual([])
  })

  it('offers a project\'s own field names', () => {
    expect(inserts('spr')[0]).toBe('sprint:')
    expect(inserts('due')[0]).toBe('due-date:')
  })

  it('offers nothing for plain words', () => {
    expect(s('fix login').list).toEqual([])
  })

  it('lists every field, uncut, when nothing is typed: each once, with a glimpse of its values', () => {
    const r = s('')
    expect(r.group).toBe('Fields')
    const all = r.list.map((x) => x.insert)
    expect(all.length).toBeGreaterThan(QUERY_PER_GROUP)
    expect(all.slice(0, 4)).toEqual(['status:', 'iteration:', 'label:', 'assignee:'])
    // The project's own names too, and no no:/has: pairs: those are one letter away.
    expect(all).toEqual(expect.arrayContaining(['sprint:', 'due-date:', 'last-updated:']))
    expect(all.every((i) => i.endsWith(':') && !/^(no|has):/.test(i))).toBe(true)
    expect(new Set(all).size).toBe(all.length)
    expect(r.list.find((x) => x.insert === 'priority:')).toMatchObject({ hint: 'P0, P1, P2', hits: [] })
    expect(r.list.find((x) => x.insert === 'assignee:')?.hint).toBe('@me, ria-ng, tom-ek')
  })
})

describe('querySuggestions: values', () => {
  it('offers iterations relative to today first, with what they are, then by title', () => {
    const r = s('iteration:')
    expect(r.group).toBe('Iteration')
    expect(r.list.map((x) => x.insert).slice(0, 4)).toEqual(['iteration:@current', 'iteration:@next', 'iteration:@previous', 'iteration:"Sprint 14"'])
    expect(r.list[0].hint).toMatch(/^Sprint 14 · ends /)
    expect(r.list[1].hint).toBe('Sprint 15')
    expect(s('sprint:').group).toBe('Sprint')
  })

  it('offers the labels on the board that match, quoted when they have a space', () => {
    expect(inserts('label:b')).toEqual(['label:bug', 'label:backend'])
    expect(inserts('label:tri')).toEqual(['label:"needs triage"'])
  })

  it('puts a value typed in full first, whatever the board\'s order', () => {
    const board = [card({ id: 'x', labels: ['build-ui', 'ui'] })]
    expect(querySuggestions('label:ui', board, ctx).list[0].insert).toBe('label:ui')
    expect(querySuggestions('label:ui', board, ctx).list[0].exact).toBe(true)
  })

  it('keeps the minus on every value', () => {
    expect(inserts('-label:u')).toEqual(['-label:ui'])
  })

  it('offers @me first for assignee, then the people on the board, not review authors', () => {
    expect(inserts('assignee:')).toEqual(['assignee:@me', 'assignee:ria-ng', 'assignee:tom-ek'])
  })

  it('offers the project\'s options for status and priority, and is: its six values', () => {
    expect(inserts('status:')).toEqual(['status:Todo', 'status:"In review"', 'status:Done'])
    expect(inserts('priority:p')).toEqual(['priority:P0', 'priority:P1', 'priority:P2'])
    expect(inserts('is:')).toEqual(['is:issue', 'is:pr', 'is:open', 'is:closed', 'is:merged', 'is:draft'])
  })

  it('offers field names after no: and has:', () => {
    expect(inserts('no:assi')).toEqual(['no:assignee'])
  })

  it('shows at most a few values', () => {
    const many = Array.from({ length: 12 }, (_, i) => card({ id: `l${i}`, labels: [`area-${i}`] }))
    expect(querySuggestions('label:area', many, ctx).list).toHaveLength(QUERY_PER_GROUP)
  })

  it('marks what matched, the field included', () => {
    const first = s('label:b').list[0]
    expect(first.label).toBe('label:bug')
    expect(first.hits).toEqual([0, 1, 2, 3, 4, 5, 6])
  })
})
