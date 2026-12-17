import { describe, expect, it } from 'vitest'
import type { WorkItem } from './types'

describe('domain types', () => {
  it('builds a minimal WorkItem', () => {
    const item: WorkItem = {
      id: 'I_1', kind: 'issue', number: 1, repo: 'acme/app', title: 'A task', url: 'https://example.com/1',
      state: 'open', closedReason: null, closedAt: null, updatedAt: '2026-12-16T00:00:00Z',
      issueType: null, labels: [], reasons: ['assigned'], projectValues: [],
      parentId: null, subIssues: [], subIssuesTotal: 0, pulls: [], people: [],
    }
    expect(item.subIssues.length).toBe(0)
  })

  it('runs in the fixed +07:00 zone', () => {
    expect(new Date(2026, 0, 1).getTimezoneOffset()).toBe(-420)
  })
})
