import { describe, expect, it } from 'vitest'
import type { Board, Card, Lane, ProjectValues, RowKind, Signal, TimeMode, WorkItem } from '../domain/types'
import {
  BUILT_IN_DEFAULT, dueWeekStart, FILTER_KEYS, filterBoard, knownFilters, knownQuery, matchesFilter, moveView, moveViewTo, openingTokens,
  sameTokens, suggestName, validViews, viewDiff, wantsWholeBoard, withKnownProject, type FilterContext, type SavedView, hiddenCounts,
} from './filters'

// Wednesday 16 December 2026, local (the tests run at +07:00).
const today = new Date(2026, 11, 16, 9, 30)
const week: TimeMode = { kind: 'week', weekdays: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'], todayIndex: 2, doneSince: '2026-12-09' }
const ctx: FilterContext = { mode: week, today }

function item(over: Partial<WorkItem> = {}): WorkItem {
  return {
    id: 'I_1', kind: 'issue', number: 1, repo: 'acme/app', title: 'Invented', url: 'https://github.com/acme/app/issues/1',
    state: 'open', closedReason: null, closedAt: null, updatedAt: '2026-12-15T10:00:00Z', issueType: null, labels: [],
    reasons: ['assigned'], projectValues: [], parentId: null, subIssues: [], subIssuesTotal: 0, pulls: [], people: [], ...over,
  }
}
const due = (targetDate: string, projectId = 'P_a'): ProjectValues[] => [{
  projectId, updatedAt: '2026-12-15T10:00:00Z', status: null, iterationId: null, size: null, estimate: null, targetDate,
  priority: null,
}]
function card(over: Partial<Card> = {}, it: Partial<WorkItem> = {}): Card {
  return {
    key: it.id ?? 'I_1', item: item(it), row: 'work', lane: 'next', isBug: false, project: null, alsoIn: 0, signal: null,
    parent: null, ...over,
  }
}
const PA = { id: 'P_a', title: 'Acme App', colorIndex: 0 }
const signal = (kind: Signal['kind']): Signal => ({ kind, text: kind, tone: 'bad' })
const openPull = { number: 9, url: 'https://github.com/acme/app/pull/9', state: 'open' as const, isDraft: false, checks: 'none' as const, reviewDecision: null }

describe('quick filters', () => {
  it('lists the eight filters in order, Mine first', () => {
    expect(FILTER_KEYS).toEqual(['mine', 'assigned', 'created', 'review', 'needsMe', 'bugs', 'dueThisWeek', 'openPull'])
  })

  it('Mine keeps my work: a reason to be mine, my reviews, or a parent of my sub-issues; not the rest of the board', () => {
    expect(matchesFilter(card({}, { reasons: ['created'] }), 'mine', ctx)).toBe(true)
    expect(matchesFilter(card({ row: 'reviews' }, { reasons: [] }), 'mine', ctx)).toBe(true)
    expect(matchesFilter(card({}, { reasons: [] }), 'mine', ctx)).toBe(false)
  })

  it('shows the whole board only without Mine, or a filter that only my own work can pass', () => {
    expect(wantsWholeBoard(['mine', 'bugs'])).toBe(false)
    // What the whole board adds has no reason to be mine and is no review: none of it passes these.
    const theirs = card({}, { reasons: [] })
    for (const f of ['assigned', 'created', 'review'] as const) {
      expect(matchesFilter(theirs, f, ctx)).toBe(false)
      expect(wantsWholeBoard([f])).toBe(false)
      expect(wantsWholeBoard(['bugs', f])).toBe(false)
    }
    expect(wantsWholeBoard(['needsMe'])).toBe(true)
    expect(wantsWholeBoard(['bugs'])).toBe(true)
    expect(wantsWholeBoard([])).toBe(true)
  })

  it('Assigned to me and Created by me read the reasons', () => {
    expect(matchesFilter(card({}, { reasons: ['assigned'] }), 'assigned', ctx)).toBe(true)
    expect(matchesFilter(card({}, { reasons: ['created'] }), 'assigned', ctx)).toBe(false)
    expect(matchesFilter(card({}, { reasons: ['created', 'assigned'] }), 'created', ctx)).toBe(true)
    expect(matchesFilter(card({}, { reasons: ['mentioned'] }), 'created', ctx)).toBe(false)
  })

  it('Review requested is a review asked of me now, as the menu-bar dot counts it: not a re-review, not a submitted one', () => {
    expect(matchesFilter(card({ row: 'reviews', lane: 'next' }, { reasons: ['review'] }), 'review', ctx)).toBe(true)
    expect(matchesFilter(card({ row: 'reviews', lane: 'progress' }, { reasons: ['review'] }), 'review', ctx)).toBe(false)
    expect(matchesFilter(card({ row: 'reviews', lane: 'done' }, { reasons: ['review'] }), 'review', ctx)).toBe(false)
    expect(matchesFilter(card({}, { reasons: ['assigned'] }), 'review', ctx)).toBe(false)
  })

  it('Needs me: failing checks, overdue, or a review waiting on me', () => {
    expect(matchesFilter(card({ signal: signal('checks_failing') }), 'needsMe', ctx)).toBe(true)
    expect(matchesFilter(card({ signal: signal('overdue') }), 'needsMe', ctx)).toBe(true)
    expect(matchesFilter(card({ row: 'reviews', lane: 'next' }, { reasons: ['review'] }), 'needsMe', ctx)).toBe(true)
    expect(matchesFilter(card({ signal: signal('due_soon') }), 'needsMe', ctx)).toBe(false)
    expect(matchesFilter(card({ row: 'reviews', lane: 'done' }, { reasons: ['review'] }), 'needsMe', ctx)).toBe(false)
    expect(matchesFilter(card({ row: 'reviews', lane: 'progress' }, { reasons: ['review'] }), 'needsMe', ctx)).toBe(false)
  })

  it('Bugs only', () => {
    expect(matchesFilter(card({ isBug: true, row: 'bugs' }), 'bugs', ctx)).toBe(true)
    expect(matchesFilter(card(), 'bugs', ctx)).toBe(false)
  })

  it('Due this week runs Monday to Sunday of the current week', () => {
    const on = (d: string) => matchesFilter(card({ project: PA }, { projectValues: due(d) }), 'dueThisWeek', ctx)
    expect(on('2026-12-14')).toBe(true)
    expect(on('2026-12-20')).toBe(true)
    expect(on('2026-12-13')).toBe(false)
    expect(on('2026-12-21')).toBe(false)
    expect(matchesFilter(card(), 'dueThisWeek', ctx)).toBe(false)
  })

  it('Due this week is false for a dated card whose project metadata is unknown: it shows no date', () => {
    expect(matchesFilter(card({ project: null }, { projectValues: due('2026-12-16') }), 'dueThisWeek', ctx)).toBe(false)
    expect(matchesFilter(card({ project: null }, { projectValues: due('2026-12-16', 'P_unknown') }), 'dueThisWeek', ctx)).toBe(false)
  })

  it('Due this week on a Sunday is the coming week, while the week bar shows the one just ended', () => {
    const sunday = { ...ctx, today: new Date(2026, 11, 20, 9, 30) }
    const on = (d: string) => matchesFilter(card({ project: PA }, { projectValues: due(d) }), 'dueThisWeek', sunday)
    expect(on('2026-12-21')).toBe(true)
    expect(on('2026-12-27')).toBe(true)
    expect(on('2026-12-20')).toBe(false)
    expect(on('2026-12-14')).toBe(false)
  })

  it('Due this week on a Saturday is the coming week too', () => {
    const saturday = { ...ctx, today: new Date(2026, 11, 19, 9, 30) }
    const on = (d: string) => matchesFilter(card({ project: PA }, { projectValues: due(d) }), 'dueThisWeek', saturday)
    expect(on('2026-12-21')).toBe(true)
    expect(on('2026-12-18')).toBe(false)
  })

  it('dueWeekStart looks ahead on a weekend, back to Monday on a weekday', () => {
    expect(dueWeekStart('2026-12-16')).toBe('2026-12-14')
    expect(dueWeekStart('2026-12-19')).toBe('2026-12-21')
    expect(dueWeekStart('2026-12-20')).toBe('2026-12-21')
    expect(dueWeekStart('2026-12-21')).toBe('2026-12-21')
  })

  it('dueWeekStart, for a week starting on Sunday: that Sunday on a weekday or Sunday, the next one on a Saturday', () => {
    expect(dueWeekStart('2026-12-16', 'sunday')).toBe('2026-12-13')
    expect(dueWeekStart('2026-12-19', 'sunday')).toBe('2026-12-20')
    expect(dueWeekStart('2026-12-20', 'sunday')).toBe('2026-12-20')
  })

  it('Due this week follows the sprint when the board shows one, and the date the card shows', () => {
    const sprint: TimeMode = { kind: 'sprint', title: 'Sprint 9', start: '2026-12-10', end: '2026-12-23', daysLeft: 7 }
    const sctx: FilterContext = { mode: sprint, today }
    const two = [...due('2027-01-05', 'P_a'), ...due('2026-12-22', 'P_b')]
    const PB = { id: 'P_b', title: 'Acme Web', colorIndex: 1 }
    expect(matchesFilter(card({ project: PB }, { projectValues: two }), 'dueThisWeek', sctx)).toBe(true)
    expect(matchesFilter(card({ project: PA }, { projectValues: two }), 'dueThisWeek', sctx)).toBe(false)
    expect(matchesFilter(card({ project: PA }, { projectValues: due('2026-12-11') }), 'dueThisWeek', sctx)).toBe(true)
  })

  it('Has an open pull request', () => {
    expect(matchesFilter(card({}, { pulls: [openPull] }), 'openPull', ctx)).toBe(true)
    expect(matchesFilter(card({}, { pulls: [{ ...openPull, state: 'merged' }] }), 'openPull', ctx)).toBe(false)
  })
})

describe('filterBoard', () => {
  const lanes = (next: Card[] = [], progress: Card[] = [], done: Card[] = []): Record<Lane, Card[]> => ({ next, progress, done })
  const board: Board = {
    mode: week, needsYou: 4, generatedAt: today.toISOString(),
    cells: {
      bugs: lanes([card({ key: 'b', isBug: true, row: 'bugs', signal: signal('overdue') })]),
      work: lanes([card({ key: 'w' })], [card({ key: 'p' }, { pulls: [openPull] })]),
      reviews: lanes([card({ key: 'r', row: 'reviews' }, { reasons: ['review'] })]),
    },
  }
  const keys = (b: Board) => (['bugs', 'work', 'reviews'] as RowKind[]).flatMap((r) => (['next', 'progress', 'done'] as Lane[]).flatMap((l) => b.cells[r][l].map((c) => c.key)))

  it('combines filters with AND', () => {
    expect(keys(filterBoard(board, ['needsMe'], ctx))).toEqual(['b', 'r'])
    expect(keys(filterBoard(board, ['needsMe', 'bugs'], ctx))).toEqual(['b'])
    expect(keys(filterBoard(board, ['openPull', 'bugs'], ctx))).toEqual([])
  })

  it('counts, per column, the cards the filters hide, beyond what Mine leaves out', () => {
    // No filters: nothing hidden.
    expect(hiddenCounts(board, [], ctx)).toEqual({ next: 0, progress: 0, done: 0 })
    // Bugs only hides the feature in Next and the one in progress.
    expect(hiddenCounts(board, ['bugs'], ctx)).toEqual({ next: 2, progress: 1, done: 0 })
    // Mine is the baseline, not a hider: with Mine on, only what the other filters drop counts.
    const theirs = { ...board, cells: { ...board.cells, work: lanes([card({ key: 'w' }), card({ key: 'x' }, { reasons: [] })]) } }
    expect(hiddenCounts(theirs, ['mine'], ctx)).toEqual({ next: 0, progress: 0, done: 0 })
    expect(hiddenCounts(theirs, ['mine', 'bugs'], ctx)).toEqual({ next: 2, progress: 0, done: 0 })
    // Qualifiers hide too.
    const labelled: Board = { ...board, cells: { ...board.cells, work: lanes([card({ key: 'w' }, { labels: ['bug'] })]) } }
    expect(hiddenCounts(labelled, [], ctx, ['label:bug'])).toEqual({ next: 2, progress: 0, done: 0 })
  })

  it('applies GitHub qualifiers with the quick filters, skipping one no project can evaluate', () => {
    const labelled: Board = { ...board, cells: { ...board.cells, work: lanes([card({ key: 'w' }, { labels: ['bug'] })], [card({ key: 'p' }, { pulls: [openPull] })]) } }
    expect(keys(filterBoard(labelled, [], ctx, ['label:bug', 'milestone:v2']))).toEqual(['w'])
    expect(keys(filterBoard(labelled, ['openPull'], ctx, ['-label:bug']))).toEqual(['p'])
    expect(filterBoard(labelled, [], ctx, [])).toBe(labelled)
    expect(filterBoard(labelled, [], ctx, ['milestone:v2'])).toBe(labelled)
  })

  it('returns the same board with no filters, and never touches the menu-bar count', () => {
    expect(filterBoard(board, [], ctx)).toBe(board)
    expect(filterBoard(board, ['bugs'], ctx).needsYou).toBe(4)
  })
})

describe('view tokens', () => {
  it('compares tokens with filters in any order', () => {
    expect(sameTokens({ view: 'board', project: 'P_a', filters: ['bugs', 'needsMe'] },
      { view: 'board', project: 'P_a', filters: ['needsMe', 'bugs'] })).toBe(true)
    expect(sameTokens(BUILT_IN_DEFAULT, { ...BUILT_IN_DEFAULT, view: 'table' })).toBe(false)
    expect(sameTokens(BUILT_IN_DEFAULT, { ...BUILT_IN_DEFAULT, project: 'P_a' })).toBe(false)
  })

  it('counts the qualifiers, in any order, with none meaning empty', () => {
    expect(sameTokens({ ...BUILT_IN_DEFAULT, query: ['label:bug', 'is:pr'] }, { ...BUILT_IN_DEFAULT, query: ['is:pr', 'label:bug'] })).toBe(true)
    expect(sameTokens({ ...BUILT_IN_DEFAULT, query: ['label:bug'] }, BUILT_IN_DEFAULT)).toBe(false)
    expect(sameTokens({ ...BUILT_IN_DEFAULT, query: [] }, BUILT_IN_DEFAULT)).toBe(true)
    const diff = viewDiff({ ...BUILT_IN_DEFAULT, query: ['label:bug', 'is:pr'] }, { ...BUILT_IN_DEFAULT, query: ['is:pr', 'repo:acme/app'] })
    expect(diff).toMatchObject({ edited: true, queryAdded: ['repo:acme/app'], queryRemoved: ['label:bug'] })
  })

  it('counts the card size, with no size meaning medium', () => {
    expect(sameTokens({ ...BUILT_IN_DEFAULT, size: 'small' }, { ...BUILT_IN_DEFAULT, size: 'large' })).toBe(false)
    expect(sameTokens({ ...BUILT_IN_DEFAULT, size: 'small' }, BUILT_IN_DEFAULT)).toBe(false)
    expect(sameTokens({ ...BUILT_IN_DEFAULT, size: 'medium' }, BUILT_IN_DEFAULT)).toBe(true)
  })

  it('suggests a name from the tokens', () => {
    const projects = [{ id: 'P_a', title: 'Acme App' }]
    expect(suggestName({ view: 'board', project: 'P_a', filters: ['needsMe'] }, projects)).toBe('Acme App, Needs me')
    expect(suggestName({ view: 'table', project: null, filters: ['bugs'] }, projects)).toBe('Bugs only, Table')
    expect(suggestName(BUILT_IN_DEFAULT, projects)).toBe('Mine')
    expect(suggestName({ view: 'board', project: null, filters: [] }, projects)).toBe('All projects')
    expect(suggestName({ view: 'board', project: null, filters: [], query: ['label:bug', 'is:pr'] }, projects)).toBe('label:bug')
    expect(suggestName({ view: 'board', project: 'P_a', filters: ['mine'], query: ['label:bug'] }, projects)).toBe('Acme App, Mine, label:bug')
  })

  it('keeps only known filter names, once each', () => {
    expect(knownFilters(['bugs', 'nope', 3, 'bugs', 'review'])).toEqual(['bugs', 'review'])
    expect(knownFilters('bugs')).toEqual([])
  })

  it('keeps qualifiers as trimmed, non-empty strings, once each', () => {
    expect(knownQuery(['label:bug', 3, '  is:pr ', '', 'label:bug'])).toEqual(['label:bug', 'is:pr'])
    expect(knownQuery('label:bug')).toEqual([])
  })

  it('saved views keep their qualifiers; a view without any loads as before', () => {
    expect(validViews([{ id: 'v', name: 'Q', view: 'board', project: null, filters: [], query: ['label:bug', 4] }])[0].query).toEqual(['label:bug'])
    expect(validViews([{ id: 'v', name: 'Q', view: 'board', project: null, filters: [] }])[0]).not.toHaveProperty('query')
  })
})

describe('withKnownProject', () => {
  const t = { view: 'table' as const, project: 'P_gone', filters: ['bugs' as const] }

  it('drops a project the fetch does not have, keeping the rest', () => {
    expect(withKnownProject(t, ['P_app'])).toEqual({ view: 'table', project: null, filters: ['bugs'] })
  })

  it('keeps a known project, no project, and anything while no projects are known', () => {
    expect(withKnownProject({ ...t, project: 'P_app' }, ['P_app'])).toEqual({ ...t, project: 'P_app' })
    expect(withKnownProject({ ...t, project: null }, ['P_app'])).toEqual({ ...t, project: null })
    expect(withKnownProject(t, [])).toBe(t)
  })
})

describe('saved views', () => {
  const v = (id: string, over: Partial<SavedView> = {}): SavedView => ({ id, name: id, view: 'board', project: null, filters: [], ...over })

  it('validates stored views, dropping unknown keys and broken entries', () => {
    const stored = [
      { id: 'a', name: 'Bugs', view: 'table', project: 'P_a', filters: ['bugs', 'x'], colour: 'red' },
      { id: 'b', name: '', view: 'board', project: null, filters: [] },
      { id: 'c', name: 'No view', view: 'list', project: null, filters: [] },
      { id: 'a', name: 'Duplicate id', view: 'board', project: null, filters: [] },
      'junk', null,
      { id: 'd', name: '  Mine  ', project: 7 },
      { id: 'e', name: 'Small', view: 'board', project: null, filters: [], size: 'small' },
      { id: 'f', name: 'Odd size', view: 'board', project: null, filters: [], size: 'huge' },
    ]
    // A view saved before sizes, or with an unknown one, is medium.
    expect(validViews(stored)).toEqual([
      { id: 'a', name: 'Bugs', view: 'table', project: 'P_a', filters: ['bugs'], size: 'medium' },
      { id: 'd', name: 'Mine', view: 'board', project: null, filters: [], size: 'medium' },
      { id: 'e', name: 'Small', view: 'board', project: null, filters: [], size: 'small' },
      { id: 'f', name: 'Odd size', view: 'board', project: null, filters: [], size: 'medium' },
    ])
    expect(validViews({ a: 1 })).toEqual([])
  })

  it('moves a view one place, and to a position', () => {
    const list = [v('a'), v('b'), v('c')]
    expect(moveView(list, 'b', -1).map((x) => x.id)).toEqual(['b', 'a', 'c'])
    expect(moveView(list, 'a', -1).map((x) => x.id)).toEqual(['a', 'b', 'c'])
    expect(moveView(list, 'c', 1).map((x) => x.id)).toEqual(['a', 'b', 'c'])
    expect(moveViewTo(list, 'a', 2).map((x) => x.id)).toEqual(['b', 'c', 'a'])
    expect(moveViewTo(list, 'c', 0).map((x) => x.id)).toEqual(['c', 'a', 'b'])
  })

  it('opens on the default view, else on the last-used tokens', () => {
    const last = { view: 'table' as const, project: 'P_a', filters: ['bugs' as const] }
    const views = [v('a', { filters: ['needsMe'], size: 'large' })]
    expect(openingTokens(last, views, 'a', null))
      .toEqual({ tokens: { view: 'board', project: null, filters: ['needsMe'], size: 'large' }, applied: 'a' })
    expect(openingTokens(last, views, null, 'a')).toEqual({ tokens: last, applied: 'a' })
    // A default that no longer exists falls back to the last-used tokens, and a stale applied view is dropped.
    expect(openingTokens(last, views, 'gone', 'gone')).toEqual({ tokens: last, applied: null })
  })
})

describe('viewDiff', () => {
  const view = { view: 'board' as const, project: 'P', filters: ['needsMe' as const] }
  const none = { edited: false, project: false, added: [], removed: [], queryAdded: [], queryRemoved: [] }

  it('finds nothing when the tokens are the view', () => {
    expect(viewDiff(view, { ...view })).toEqual(none)
  })
  it('lists a filter added to the view', () => {
    expect(viewDiff(view, { ...view, filters: ['needsMe', 'bugs'] })).toEqual({ edited: true, project: false, added: ['bugs'], removed: [], queryAdded: [], queryRemoved: [] })
  })
  it('lists a filter taken off the view', () => {
    expect(viewDiff(view, { ...view, filters: [] })).toEqual({ edited: true, project: false, added: [], removed: ['needsMe'], queryAdded: [], queryRemoved: [] })
  })
  it('notes another project', () => {
    expect(viewDiff(view, { ...view, project: 'Q' })).toEqual({ edited: true, project: true, added: [], removed: [], queryAdded: [], queryRemoved: [] })
  })
  it('counts Board or Table as an edit, with no chip to show for it', () => {
    expect(viewDiff(view, { ...view, view: 'table' })).toEqual({ edited: true, project: false, added: [], removed: [], queryAdded: [], queryRemoved: [] })
  })
  it('ignores filter order, and lists added filters in the filters\' own order', () => {
    const two = { ...view, filters: ['review' as const, 'bugs' as const] }
    expect(viewDiff(two, { ...two, filters: ['bugs', 'review'] })).toEqual(none)
    expect(viewDiff(view, { ...view, filters: ['needsMe', 'dueThisWeek', 'review'] }).added).toEqual(['review', 'dueThisWeek'])
  })
})
