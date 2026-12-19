import { describe, expect, it } from 'vitest'
import type { Card, ProjectMeta, ProjectValues, WorkItem } from '../domain/types'
import { parseQualifier } from './query'
import { matchQualifier, qualifierProblem, slugField, type QueryContext } from './queryMatch'

const today = new Date(2026, 11, 16, 10)
const meta: ProjectMeta = {
  id: 'p1', number: 1, title: 'Platform', owner: 'acme', url: 'https://github.com/orgs/acme/projects/1', colorIndex: 2,
  statusFields: [{ id: 'f1', name: 'Status', options: ['Todo', 'In review', 'Done'] }, { id: 'f2', name: 'Bug Status', options: ['New', 'Done'] }],
  iteration: { fieldName: 'Sprint', iterations: [
    { id: 'i13', title: 'Sprint 13', startDate: '2026-11-30', durationDays: 7 },
    { id: 'i15', title: 'Sprint 15', startDate: '2026-12-21', durationDays: 14 },
    { id: 'i14', title: 'Sprint 14', startDate: '2026-12-07', durationDays: 14 },
  ] },
  size: { fieldName: 'Size', kind: 'tshirt' }, estimateFieldName: 'Points', targetDateFieldName: 'Due date',
  priority: { fieldName: 'Priority', options: ['P0', 'P1', 'P2'] },
}
const ctx: QueryContext = { projects: [meta], viewer: 'jo-park', today }

const values = (over: Partial<ProjectValues> = {}): ProjectValues => ({
  projectId: 'p1', updatedAt: '2026-12-16T08:00:00Z', status: { fieldName: 'Status', option: 'In review' },
  iterationId: 'i14', size: 'M', estimate: 3, targetDate: '2026-12-15', priority: 'P1', ...over,
})
const item = (over: Partial<WorkItem> = {}, v: Partial<ProjectValues> = {}): WorkItem => ({
  id: 'I_427', kind: 'issue', number: 427, repo: 'acme/app', title: 'Cache project fields between refreshes', url: 'https://github.com/acme/app/issues/427',
  state: 'open', closedReason: null, closedAt: null, updatedAt: '2026-12-14T09:00:00Z', issueType: 'Task', labels: ['bug'],
  reasons: ['assigned'], parentId: null, subIssues: [], subIssuesTotal: 0, pulls: [],
  people: [{ login: 'jo-park', avatarUrl: '' }], projectValues: [values(v)], ...over,
})
const card = (it: Partial<WorkItem> = {}, v: Partial<ProjectValues> = {}, over: Partial<Card> = {}): Card => ({
  key: 'I_427', item: item(it, v), row: 'work', lane: 'progress', isBug: false,
  project: { id: 'p1', title: 'Platform', colorIndex: 2 }, alsoIn: 0, signal: null, parent: null, ...over,
})
const m = (text: string, c: Card = card(), context: QueryContext = ctx) => matchQualifier(c, parseQualifier(text), context)

describe('slugField', () => {
  it('writes a field name the way GitHub filters it', () => {
    expect(slugField('Due date')).toBe('due-date')
    expect(slugField('Bug Status')).toBe('bug-status')
  })
})

describe('matchQualifier: project fields, from the card\'s own project', () => {
  it('matches status by option name, any case, and a status field by its own name', () => {
    expect(m('status:"in review"')).toBe(true)
    expect(m('status:Todo')).toBe(false)
    const bug = card({}, { status: { fieldName: 'Bug Status', option: 'Done' } })
    expect(m('bug-status:Done', bug)).toBe(true)
    expect(m('status:Done', bug)).toBe(true)
    expect(m('bug-status:Done')).toBe(false)
  })

  it('matches iterations by title, by the project\'s field name, and as @current, @next and @previous', () => {
    expect(m('iteration:@current')).toBe(true)
    expect(m('sprint:@current')).toBe(true)
    expect(m('iteration:"Sprint 14"')).toBe(true)
    expect(m('iteration:@next', card({}, { iterationId: 'i15' }))).toBe(true)
    expect(m('iteration:@previous', card({}, { iterationId: 'i13' }))).toBe(true)
    expect(m('iteration:@next')).toBe(false)
  })

  it('compares target dates, relative to today in local time', () => {
    expect(m('due-date:<@today')).toBe(true)
    expect(m('target:<@today')).toBe(true)
    expect(m('target:2026-12-01..2026-12-31', card({}, { targetDate: '2026-12-20' }))).toBe(true)
    expect(m('target:*..2026-12-01')).toBe(false)
    expect(m('target:2026-12-10..*')).toBe(true)
    // Half past midnight local: @today-7d is the 9th, whatever UTC says.
    const late = { ...ctx, today: new Date(2026, 11, 16, 0, 30) }
    expect(m('target:@today-7d', card({}, { targetDate: '2026-12-09' }), late)).toBe(true)
    expect(m('target:>=@today+1w', card({}, { targetDate: '2026-12-23' }), late)).toBe(true)
  })

  it('compares numbers and matches any of several options', () => {
    expect(m('estimate:>=3')).toBe(true)
    expect(m('estimate:>=3', card({}, { estimate: 2 }))).toBe(false)
    expect(m('points:3')).toBe(true)
    expect(m('priority:P0,P1')).toBe(true)
    expect(m('size:m')).toBe(true)
  })

  it('treats a card with no project as having no project fields, without throwing', () => {
    const loose = card({ projectValues: [] }, {}, { project: null })
    expect(m('no:status', loose)).toBe(true)
    expect(m('status:Todo', loose)).toBe(false)
    expect(m('has:iteration', loose)).toBe(false)
    expect(m('-status:Todo', loose)).toBe(true)
  })
})

describe('matchQualifier: what the review found', () => {
  it('negates has: and no:', () => {
    expect(m('-has:label')).toBe(false)
    expect(m('-no:label')).toBe(true)
  })

  it('orders iterations: comparisons and ranges by start', () => {
    expect(m('iteration:>@current', card({}, { iterationId: 'i15' }))).toBe(true)
    expect(m('iteration:>@current')).toBe(false)
    expect(m('sprint:<=@current', card({}, { iterationId: 'i13' }))).toBe(true)
    expect(m('iteration:@current..@next')).toBe(true)
    expect(m('iteration:@current..@next', card({}, { iterationId: 'i15' }))).toBe(true)
    expect(m('iteration:@current..@next', card({}, { iterationId: 'i13' }))).toBe(false)
  })

  it('compares point sizes as numbers', () => {
    const points = { ...ctx, projects: [{ ...meta, size: { fieldName: 'Size', kind: 'points' as const } }] }
    expect(m('size:3..8', card({}, { size: 5 }), points)).toBe(true)
    expect(m('size:3..8', card({}, { size: 10 }), points)).toBe(false)
    expect(m('size:>3', card({}, { size: 25 }), points)).toBe(true)
  })
})

describe('matchQualifier: item fields', () => {
  it('excludes a card with any of several values, and needs every chip', () => {
    expect(m('-label:bug,ui', card({ labels: ['ui'] }))).toBe(false)
    expect(m('-label:bug,ui', card({ labels: ['docs'] }))).toBe(true)
    const both = card({ labels: ['a', 'b'] }), one = card({ labels: ['a'] })
    expect(m('label:a', both) && m('label:b', both)).toBe(true)
    expect(m('label:a', one) && m('label:b', one)).toBe(false)
  })

  it('reads assignee, @me as the viewer; a review card has none', () => {
    expect(m('assignee:@me')).toBe(true)
    expect(m('assignee:JO-PARK')).toBe(true)
    const review = card({ kind: 'pr', people: [{ login: 'sam', avatarUrl: '' }] }, {}, { row: 'reviews' })
    expect(m('assignee:sam', review)).toBe(false)
    expect(m('no:assignee', review)).toBe(true)
    expect(m('has:assignee', review)).toBe(false)
  })

  it('reads repo, type, state, reason and is:', () => {
    expect(m('repo:acme/app')).toBe(true)
    expect(m('type:task')).toBe(true)
    expect(m('is:issue')).toBe(true)
    expect(m('is:pr')).toBe(false)
    expect(m('is:open')).toBe(true)
    const draft = card({ kind: 'pr', pulls: [{ number: 427, url: 'https://github.com/acme/app/issues/427', state: 'open', isDraft: true, checks: 'none', reviewDecision: null }] })
    expect(m('is:draft', draft)).toBe(true)
    expect(m('is:draft')).toBe(false)
    const dropped = card({ state: 'closed', closedReason: 'not_planned' })
    expect(m('reason:"not planned"', dropped)).toBe(true)
    expect(m('is:closed', dropped)).toBe(true)
    expect(m('state:closed', dropped)).toBe(true)
  })

  it('reads updated and last-updated', () => {
    expect(m('updated:>@today-7d')).toBe(true)
    expect(m('last-updated:7days')).toBe(true)
    expect(m('last-updated:1days')).toBe(false)
  })

  it('searches titles for words and phrases, any case', () => {
    expect(m('"project fields"')).toBe(true)
    expect(m('CACHE')).toBe(true)
    expect(m('-cache')).toBe(false)
    expect(m('login')).toBe(false)
  })
})

describe('qualifierProblem', () => {
  const p = (text: string) => qualifierProblem(parseQualifier(text), ctx)
  it('is null for what Dayline can evaluate', () => {
    for (const t of ['sprint:@current', 'status:Done', 'label:bug', 'no:priority', 'is:pr', 'due-date:<@today', 'cache']) expect(p(t), t).toBeNull()
  })
  it('says why, in words, for the rest', () => {
    expect(p('milestone:v2')).toBe("Dayline doesn't read milestones")
    expect(p('lable:bug')).toBe('No field called “lable” on these projects')
    expect(p('label:')).toBe('A value is missing after “label:”')
    expect(p('is:locked')).toBe('“is:” takes issue, pr, open, closed, merged or draft')
    expect(p('target:>tomorrow')).toBe('“tomorrow” isn\'t a date: use YYYY-MM-DD or @today')
    expect(p('estimate:>lots')).toBe('“lots” isn\'t a number')
  })
  it('flags a status field Dayline holds no values for (its options were never fetched)', () => {
    const more = { ...ctx, projects: [{ ...meta, statusFields: [...meta.statusFields, { id: 'f3', name: 'Delivery Status', options: [] }] }] }
    expect(qualifierProblem(parseQualifier('delivery-status:Done'), more)).toBe("Dayline doesn't read the “Delivery Status” field")
    expect(qualifierProblem(parseQualifier('no:delivery-status'), more)).toBe("Dayline doesn't read the “Delivery Status” field")
    expect(qualifierProblem(parseQualifier('bug-status:Done'), more)).toBeNull()
  })
  it('flags comparisons on fields that have no order', () => {
    expect(p('label:>bug')).toBe('“label:” can\'t be compared')
    expect(p('status:a..b')).toBe('“status:” can\'t be compared')
    expect(p('size:>3')).toBe('“size:” can\'t be compared')
    expect(p('iteration:>@current')).toBeNull()
  })
  it('flags a field none of the projects has, even under Dayline\'s own name', () => {
    const bare = { ...ctx, projects: [{ ...meta, iteration: null, priority: null, estimateFieldName: null }] }
    expect(qualifierProblem(parseQualifier('iteration:@current'), bare)).toBe('None of these projects has an iteration field')
    expect(qualifierProblem(parseQualifier('no:priority'), bare)).toBe('None of these projects has a priority field')
    expect(qualifierProblem(parseQualifier('estimate:>1'), bare)).toBe('None of these projects has an estimate field')
    expect(qualifierProblem(parseQualifier('status:Done'), bare)).toBeNull()
  })
})
