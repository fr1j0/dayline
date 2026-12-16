import { describe, expect, it } from 'vitest'
import { extraStatus } from './statusPill'

describe('extraStatus', () => {
  it.each([
    ['next', 'Ready', 'Ready'],
    ['next', 'Backlog', 'Backlog'],
    ['next', 'Blocked', 'Blocked'],
    ['next', 'Triage', 'Triage'],
    ['progress', 'In review', 'In review'],
    ['progress', 'Blocked', 'Blocked'],
  ] as const)('shows %s status %s, which the column does not say', (lane, status, shown) => {
    expect(extraStatus(lane, status)).toBe(shown)
  })

  it.each([
    ['next', 'Todo'], ['next', 'To do'], ['next', 'Next'], ['next', 'TODO'],
    ['progress', 'In progress'], ['progress', 'In Progress'], ['progress', 'Doing'], ['progress', 'in-progress'],
    ['progress', 'WIP'],
  ] as const)('hides %s status %s, which repeats the column', (lane, status) => {
    expect(extraStatus(lane, status)).toBeNull()
  })

  it('never shows a pill in Done, whatever the status says', () => {
    for (const status of ['Done', 'Shipped', 'Closed', 'Released', 'Merged']) expect(extraStatus('done', status)).toBeNull()
  })

  it('shows nothing without a project status', () => {
    expect(extraStatus('next', null)).toBeNull()
    expect(extraStatus('progress', undefined)).toBeNull()
    expect(extraStatus('next', '  ')).toBeNull()
  })
})
