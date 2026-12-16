import { describe, expect, it } from 'vitest'
import type { WorkItem } from '../domain/types'
import { isBug } from './bugs'

const base: WorkItem = {
  id: 'i1', kind: 'issue', number: 1, repo: 'acme/app', title: 't', url: 'u',
  state: 'open', closedReason: null, closedAt: null, updatedAt: '2026-12-01T00:00:00Z',
  issueType: null, labels: [], reasons: ['assigned'], projectValues: [],
  parentId: null, subIssues: [], subIssuesTotal: 0, pulls: [], people: [],
}

describe('isBug', () => {
  it('is true for issue type Bug', () => {
    expect(isBug({ ...base, issueType: 'Bug' })).toBe(true)
  })
  it('falls back to a bug label, case-insensitive, when there is no type', () => {
    expect(isBug({ ...base, labels: ['bug'] })).toBe(true)
    expect(isBug({ ...base, labels: ['Bug'] })).toBe(true)
  })
  it('lets a non-Bug type win over a bug label', () => {
    expect(isBug({ ...base, issueType: 'Task', labels: ['bug'] })).toBe(false)
  })
  it('is false with no type and no bug label', () => {
    expect(isBug({ ...base, labels: ['feature'] })).toBe(false)
  })
})
