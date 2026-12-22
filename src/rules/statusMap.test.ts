import { describe, expect, it } from 'vitest'
import type { ProjectValues, PullSignal, StatusMappings, WorkItem } from '../domain/types'
import { guessLane, laneFor, laneUnsure, statusLane } from './statusMap'

const item = (over: Partial<WorkItem> = {}): WorkItem => ({
  id: 'i1', kind: 'issue', number: 1, repo: 'acme/app', title: 't', url: 'u',
  state: 'open', closedReason: null, closedAt: null, updatedAt: '2026-12-01T00:00:00Z',
  issueType: null, labels: [], reasons: ['assigned'], projectValues: [],
  parentId: null, subIssues: [], subIssuesTotal: 0, pulls: [], people: [], ...over,
})
const values = (option: string | null): ProjectValues => ({
  projectId: 'p1', updatedAt: '2026-12-01T00:00:00Z',
  status: option === null ? null : { fieldName: 'Status', option },
  iterationId: null, size: null, estimate: null, targetDate: null, priority: null,
})
const pr = (state: PullSignal['state'], isDraft = false): PullSignal => ({
  number: 9, url: 'u', state, isDraft, checks: 'none', reviewDecision: null,
})
const none: StatusMappings = {}

describe('statusLane', () => {
  it("gives a status value its own lane, whatever the item's: the saved mapping first, then its name", () => {
    expect(statusLane(values('Backlog'), none)).toBe('next')
    expect(statusLane(values('In progress'), none)).toBe('progress')
    expect(statusLane(values('Doing it'), { p1: { Status: { 'Doing it': 'progress' } } })).toBe('progress')
    expect(statusLane(values(null), none)).toBeNull()
    expect(statusLane(null, none)).toBeNull()
  })
})

describe('guessLane', () => {
  it.each([['Done'], ['Closed'], ['Shipped'], ['done'], ['SHIPPED']])('%s is done', (o) => {
    expect(guessLane(o)).toBe('done')
  })
  it.each([['In progress'], ['In review'], ['Doing'], ['doing']])('%s is progress', (o) => {
    expect(guessLane(o)).toBe('progress')
  })
  it.each([['Backlog'], ['Ready'], ['Todo'], ['']])('"%s" is next', (o) => {
    expect(guessLane(o)).toBe('next')
  })
})

describe('guessLane whole words and negation', () => {
  it.each([['Not done'], ['Incomplete'], ['Unclosed'], ['No progress'], ['Needs review'], ['Unreviewed']])(
    '%s is next', (o) => { expect(guessLane(o)).toBe('next') })
  it('matches whole words inside longer names', () => {
    expect(guessLane('Done (shipped)')).toBe('done')
    expect(guessLane('Code review')).toBe('progress')
    expect(guessLane('In progress')).toBe('progress')
  })
  it.each([['Fixed'], ['Resolved'], ['fixed'], ['Bug resolved']])('%s is done', (o) => {
    expect(guessLane(o)).toBe('done')
  })
  it.each([['Not fixed'], ['Unresolved'], ['Unfixed'], ['Not resolved']])('%s is next', (o) => {
    expect(guessLane(o)).toBe('next')
  })
  it('does not read "fixed" inside a longer word', () => {
    expect(guessLane('Prefixed')).toBe('next')
  })
})

describe('guessLane on the names teams use', () => {
  it.each([
    ['Started'], ['Active'], ['In development'], ['In dev'], ['Developing'], ['Under development'], ['Implementing'], ['Coding'],
    ['Testing'], ['In testing'], ['In test'], ['QA'], ['In QA'], ['Ready for QA'], ['Ready for review'],
  ])('%s is progress', (o) => { expect(guessLane(o)).toBe('progress') })
  it.each([['Merged'], ['Released'], ['Deployed'], ['Verified'], ['Deployed to production'], ['QA done']])('%s is done', (o) => {
    expect(guessLane(o)).toBe('done')
  })
  it.each([['Deployed to staging'], ['Merged to dev'], ['Released to QA'], ['Deployed on UAT']])(
    '%s is progress: it has not reached users', (o) => { expect(guessLane(o)).toBe('progress') })
  it.each([
    ['Ready for development'], ['Selected for development'], ['Ready for dev'], ['Not started'], ['Unstarted'], ['Active backlog'], ['Inactive'],
    ['To test'], ['Needs testing'], ['Ready to merge'], ['To be deployed'], ['To be done'], ['Unverified'], ['Unreleased'],
  ])('%s is next: it waits for someone to begin', (o) => { expect(guessLane(o)).toBe('next') })
})

describe('guessLane on work that was dropped or is stuck', () => {
  it.each([['Cancelled'], ['Canceled'], ["Won't do"], ['Won’t fix'], ['Wont do'], ['Abandoned'], ['Duplicate']])('%s is done: nothing is left to do', (o) => {
    expect(guessLane(o)).toBe('done')
  })
  it.each([['Blocked'], ['On hold'], ['Not cancelled'], ['To be cancelled']])('%s is next', (o) => { expect(guessLane(o)).toBe('next') })
})

describe('laneFor', () => {
  it('a closed issue with no reason is done', () => {
    expect(laneFor(item({ state: 'closed', closedReason: null }), values('Ready'), none)).toBe('done')
  })
  it('status null with an open linked PR is progress', () => {
    expect(laneFor(item({ pulls: [pr('open')] }), values(null), none)).toBe('progress')
  })
  it('ignores inherited object keys in the mapping lookup', () => {
    expect(laneFor(item(), values('constructor'), none)).toBe('next')
    expect(laneFor(item(), values('__proto__'), { p1: { Status: {} } })).toBe('next')
  })
  it('closed as completed is done whatever the status', () => {
    expect(laneFor(item({ state: 'closed', closedReason: 'completed' }), values('Ready'), none)).toBe('done')
  })
  it('closed as not planned or duplicate is excluded', () => {
    expect(laneFor(item({ state: 'closed', closedReason: 'not_planned' }), values('Done'), none)).toBe('excluded')
    expect(laneFor(item({ state: 'closed', closedReason: 'duplicate' }), values('Done'), none)).toBe('excluded')
  })
  it('a saved mapping wins', () => {
    const m: StatusMappings = { p1: { Status: { Ready: 'progress' } } }
    expect(laneFor(item(), values('Ready'), m)).toBe('progress')
  })
  it('an option missing from the saved mapping falls back to guessLane', () => {
    const m: StatusMappings = { p1: { Status: { Ready: 'progress' } } }
    expect(laneFor(item(), values('Blocked'), m)).toBe('next')
    expect(laneFor(item(), values('In review'), m)).toBe('progress')
  })
  it('uses guessLane when there is no mapping at all', () => {
    expect(laneFor(item(), values('Doing'), none)).toBe('progress')
  })
  it('status null is next', () => {
    expect(laneFor(item(), values(null), none)).toBe('next')
  })
  it('no project values: open linked PR is progress, otherwise next', () => {
    expect(laneFor(item({ pulls: [pr('open')] }), null, none)).toBe('progress')
    expect(laneFor(item(), null, none)).toBe('next')
  })
  it('a merged PR item is done', () => {
    expect(laneFor(item({ kind: 'pr', state: 'merged', pulls: [pr('merged')] }), null, none)).toBe('done')
  })
  it('an open or draft PR item is progress', () => {
    expect(laneFor(item({ kind: 'pr', pulls: [pr('open')] }), null, none)).toBe('progress')
    expect(laneFor(item({ kind: 'pr', pulls: [pr('open', true)] }), null, none)).toBe('progress')
  })
  it('R3: a PR closed without merging is excluded, never done', () => {
    expect(laneFor(item({ kind: 'pr', state: 'closed', closedReason: null, pulls: [pr('closed')] }), null, none)).toBe('excluded')
  })
  it('an open issue whose linked PR is merged keeps its status lane', () => {
    expect(laneFor(item({ pulls: [pr('merged')] }), values('Ready'), none)).toBe('next')
  })
})

describe('laneUnsure', () => {
  const at = (option: string, mappings: StatusMappings = {}) => laneUnsure(mappings, 'p1', 'Status', option)

  it.each(['Parked', 'En curso', '進行中', 'Phase 2', 'Someday soon-ish', '🚀'])('is unsure of %s, a name it does not know', (option) => {
    expect(guessLane(option)).toBe('next')
    expect(at(option)).toBe(true)
  })

  it.each([
    'Backlog', 'Todo', 'To do', 'To-Do', 'New', 'Open', 'Ready', 'Ready for development', 'Triage', 'Up next', 'Planned', 'Blocked', 'On hold',
    'Not started', 'Unreviewed', 'In progress', 'In review', 'Under test', 'Done', 'Shipped', "Won't do", 'Deployed to staging', 'Cancelled',
  ])('is sure of %s', (option) => { expect(at(option)).toBe(false) })

  it('is sure once a lane is chosen, even the one it guessed', () => {
    expect(at('Parked', { p1: { Status: { Parked: 'next' } } })).toBe(false)
    expect(at('Parked', { p2: { Status: { Parked: 'next' } } })).toBe(true)
  })
})
