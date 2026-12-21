import { describe, expect, it } from 'vitest'
import type { MetricsHistory, WorkItem } from '../domain/types'
import { inScope, narrowTo, scopeGroups, scopeName, toggleScope } from './scope'

const T = '2026-12-15T09:00:00Z'
const pr = (repo: string, n: number) => ({ url: `https://github.com/${repo}/pull/${n}`, repo, number: n, title: `Change ${n}` })
const merged = (repo: string, n: number) => ({ ...pr(repo, n), createdAt: T, mergedAt: T })
const issue = (repo: string, n: number) => ({ url: `https://github.com/${repo}/issues/${n}`, closedAt: T, closedReason: 'completed' as const, pullUrls: [] })
const request = (repo: string, n: number) => ({ ...pr(repo, n), author: 'sam-lee', requestedAt: T, reviewedAt: null, byName: true, teams: [] })
const openPull = (repo: string, n: number) => ({
  ...pr(repo, n), createdAt: T, updatedAt: T, additions: 1, deletions: 1, isDraft: false, checks: 'none' as const, reviewDecision: null, requestedReviewers: [],
})
const item = (repo: string, n: number, over: Partial<WorkItem> = {}): WorkItem => ({
  id: `${n}`, kind: 'issue', number: n, repo, title: `Item ${n}`, url: `https://github.com/${repo}/issues/${n}`, state: 'open', closedReason: null, closedAt: null, updatedAt: T,
  issueType: null, labels: [], reasons: ['assigned'], projectValues: [], parentId: null, subIssues: [], subIssuesTotal: 0, pulls: [], people: [], ...over,
})
const [APP, LABS, OWN] = ['acme/app', 'acme-labs/site', 'jo-park/notes']
const HISTORY: MetricsHistory = {
  since: '2026-11-16', fetchedAt: T, merged: [merged(APP, 1), merged(APP, 2), merged(OWN, 3)], closedIssues: [issue(APP, 4), issue(LABS, 5), issue(OWN, 6)],
  requests: [request(APP, 7), request('acme/api', 8), request(LABS, 9)], openPulls: [openPull(APP, 10), openPull(LABS, 11), openPull(OWN, 12)],
  truncated: { merged: true, issues: false, requests: false, waiting: true, open: false },
}
const ITEMS = [item(APP, 20), item('jo-park/garden', 21), item(LABS, 22)]

describe('inScope', () => {
  it('takes everything with nothing chosen, a repository by its name, an owner by exactly theirs', () => {
    expect(inScope(APP, [])).toBe(true)
    expect([APP, 'acme/api', LABS].map((r) => inScope(r, ['acme/*']))).toEqual([true, true, false])
    expect([APP, 'acme/app-two', 'acme/api'].map((r) => inScope(r, ['acme/app']))).toEqual([true, false, false])
    expect([APP, LABS, OWN].map((r) => inScope(r, ['acme/app', 'jo-park/*']))).toEqual([true, false, true])
  })

  it('minds no capitals', () => {
    expect([inScope('Acme/App', ['acme/*']), inScope('Acme/App', ['ACME/app']), inScope('Acme/App', ['acme/ap'])]).toEqual([true, true, false])
  })
})

describe('narrowTo', () => {
  const numbers = (scope: string[]) => {
    const { history: h, items } = narrowTo(HISTORY, ITEMS, scope)
    return [h.merged, h.closedIssues, h.requests, h.openPulls, items].map((list) => list.map((x) => Number(x.url.split('/').pop())))
  }

  it('narrows every list there is, and nothing else', () => {
    expect(numbers(['acme/*'])).toEqual([[1, 2], [4], [7, 8], [10], [20]])
    expect(numbers(['acme-labs/*'])).toEqual([[], [5], [9], [11], [22]])
    expect(numbers(['acme/api', 'jo-park/*'])).toEqual([[3], [6], [8], [12], [21]])
    expect(numbers(['gone/*'])).toEqual([[], [], [], [], []])
    // Any list a history gains must be narrowed too.
    const lists = Object.entries(HISTORY).filter(([, v]) => Array.isArray(v)).map(([k]) => k)
    const narrowed = narrowTo(HISTORY, ITEMS, ['gone/*']).history as unknown as Record<string, unknown[]>
    expect(lists.map((k) => narrowed[k])).toEqual(lists.map(() => []))
    expect(narrowTo(HISTORY, ITEMS, ['acme/*']).history).toMatchObject({ since: HISTORY.since, fetchedAt: T, truncated: HISTORY.truncated })
  })

  it('gives back what it was given with nothing chosen', () => {
    const whole = narrowTo(HISTORY, ITEMS, [])
    expect(whole.history).toBe(HISTORY)
    expect(whole.items).toBe(ITEMS)
  })
})

describe('scopeGroups', () => {
  const seen = (scope: string[] = [], items = ITEMS) => scopeGroups(HISTORY, items, scope).map((g) => [g.owner, g.count, ...g.repos.map((r) => `${r.name} ${r.count}`)])

  it('lists owners and their repositories, most first, then A to Z, with those that only have open work', () => {
    expect(seen()).toEqual([['acme', 6, 'app 5', 'api 1'], ['acme-labs', 3, 'site 3'], ['jo-park', 3, 'notes 3', 'garden 0']])
  })

  it('leaves out work that is not yours, or not open', () => {
    expect(seen([], [item('other/x', 1, { reasons: ['mentioned'] }), item('other/y', 2, { state: 'closed' })]).map((g) => g[0])).toEqual(['acme', 'acme-labs', 'jo-park'])
  })

  it('keeps what was chosen and has nothing now, with 0', () => {
    expect(seen(['acme/gone', 'old-club/*', 'former/thing'])).toEqual([
      ['acme', 6, 'app 5', 'api 1', 'gone 0'], ['acme-labs', 3, 'site 3'], ['jo-park', 3, 'notes 3', 'garden 0'], ['former', 0, 'thing 0'], ['old-club', 0],
    ])
    expect(seen(['Acme/APP', 'ACME/*'])).toEqual(seen())
  })
})

describe('toggleScope', () => {
  const groups = scopeGroups(HISTORY, ITEMS, [])
  const toggle = (scope: string[], key: string) => toggleScope(scope, key, groups)

  it('ticks and unticks a repository; the last one off is all', () => {
    expect(toggle([], 'acme/app')).toEqual(['acme/app'])
    expect(toggle(['acme/app'], 'jo-park/notes')).toEqual(['acme/app', 'jo-park/notes'])
    expect(toggle(['acme/app', 'jo-park/notes'], 'acme/app')).toEqual(['jo-park/notes'])
    expect(toggle(['Acme/App'], 'acme/app')).toEqual([])
  })

  it('ticks an owner in place of the repositories ticked one by one', () => {
    expect(toggle(['acme/app', 'acme-labs/site'], 'acme/*')).toEqual(['acme-labs/site', 'acme/*'])
    expect(toggle(['acme/*'], 'acme/*')).toEqual([])
  })

  it('turns an owner into their other repositories when one is unticked', () => {
    expect(toggle(['acme/*', 'jo-park/*'], 'jo-park/notes')).toEqual(['acme/*', 'jo-park/garden'])
    // An owner of one: nothing is left, which is all.
    expect(toggle(['acme-labs/*'], 'acme-labs/site')).toEqual([])
  })
})

it('names the one owner or repository chosen', () => {
  expect([scopeName('acme/*'), scopeName('acme/app')]).toEqual(['acme', 'acme/app'])
})
