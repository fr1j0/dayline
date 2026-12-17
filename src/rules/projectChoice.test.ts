import { describe, expect, it } from 'vitest'
import type { ProjectValues, WorkItem } from '../domain/types'
import { chooseValues } from './projectChoice'

const pv = (projectId: string, updatedAt: string): ProjectValues => ({
  projectId, updatedAt, status: null, iterationId: null, size: null,
  estimate: null, targetDate: null, priority: null,
})
const item = (projectValues: ProjectValues[]): WorkItem => ({
  id: 'i1', kind: 'issue', number: 1, repo: 'acme/app', title: 't', url: 'u',
  state: 'open', closedReason: null, closedAt: null, updatedAt: '2026-12-01T00:00:00Z',
  issueType: null, labels: [], reasons: ['assigned'], projectValues,
  parentId: null, subIssues: [], subIssuesTotal: 0, pulls: [], people: [],
})

describe('chooseValues', () => {
  const entries = [pv('a', '2026-12-01T00:00:00Z'), pv('b', '2026-12-05T00:00:00Z'), pv('c', '2026-12-03T00:00:00Z')]

  it('takes the filtered project and counts the others', () => {
    const r = chooseValues(item(entries), 'c')
    expect(r.values?.projectId).toBe('c')
    expect(r.alsoIn).toBe(2)
  })
  it('gives null when the item is not in the filtered project', () => {
    expect(chooseValues(item(entries), 'z')).toEqual({ values: null, alsoIn: 3 })
  })
  it('takes the latest updated entry with no filter', () => {
    const r = chooseValues(item(entries), null)
    expect(r.values?.projectId).toBe('b')
    expect(r.alsoIn).toBe(2)
  })
  it('handles no entries', () => {
    expect(chooseValues(item([]), null)).toEqual({ values: null, alsoIn: 0 })
    expect(chooseValues(item([]), 'a')).toEqual({ values: null, alsoIn: 0 })
  })
})
