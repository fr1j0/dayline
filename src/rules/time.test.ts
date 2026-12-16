import { describe, it, expect } from 'vitest'
import { timeMode, inDoneWindow, dueSignal, localDate } from './time'
import type { ProjectMeta } from '../domain/types'

function project(id: string, withIteration: boolean): ProjectMeta {
  return {
    id, number: 1, title: id, owner: 'acme', url: 'https://example.test', colorIndex: 0,
    statusFields: [],
    iteration: withIteration
      ? { fieldName: 'Iteration', iterations: [{ id: 'i1', title: 'Sprint 24', startDate: '2026-12-09', durationDays: 14 }] }
      : null,
    size: null, estimateFieldName: null, targetDateFieldName: null, priority: null,
  }
}

const wed = new Date(2026, 11, 16, 10, 0)

describe('localDate', () => {
  it('formats the local calendar date', () => {
    expect(localDate(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05')
  })
})

describe('timeMode', () => {
  it('returns sprint mode for the filtered project with a current iteration', () => {
    expect(timeMode([project('a', true)], 'a', wed, 7)).toEqual({
      kind: 'sprint', title: 'Sprint 24', start: '2026-12-09', end: '2026-12-22', daysLeft: 6,
    })
  })
  it('returns week mode without a project filter', () => {
    expect(timeMode([project('a', true), project('b', false)], null, wed, 7).kind).toBe('week')
  })
  it('returns week mode when the filtered project has no current iteration', () => {
    expect(timeMode([project('a', true)], 'a', new Date(2027, 0, 20), 7).kind).toBe('week')
    expect(timeMode([project('a', true), project('b', false)], 'b', wed, 7).kind).toBe('week')
  })
  it('builds the week with today index and done window', () => {
    expect(timeMode([project('b', false)], null, wed, 7)).toEqual({
      kind: 'week', weekdays: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'], todayIndex: 2, doneSince: '2026-12-09',
    })
  })
  it('uses todayIndex -1 on a weekend', () => {
    const sat = new Date(2026, 11, 19, 10, 0)
    const m = timeMode([], null, sat, 7)
    expect(m.kind === 'week' && m.todayIndex).toBe(-1)
  })
})

describe('inDoneWindow', () => {
  const week = timeMode([], null, wed, 7)
  it('week mode', () => {
    expect(inDoneWindow('2026-12-10T08:00:00Z', week, wed)).toBe(true)
    expect(inDoneWindow('2026-12-01T08:00:00Z', week, wed)).toBe(false)
  })
  it('sprint mode', () => {
    const sprint = timeMode([project('a', true)], 'a', wed, 7)
    expect(inDoneWindow('2026-12-10T08:00:00Z', sprint, wed)).toBe(true)
    expect(inDoneWindow('2026-12-05T08:00:00Z', sprint, wed)).toBe(false)
  })
})

describe('dueSignal', () => {
  it('classifies dates relative to today', () => {
    expect(dueSignal('2026-12-15', wed)).toEqual({ kind: 'overdue', days: 1 })
    expect(dueSignal('2026-12-19', wed)).toEqual({ kind: 'due_soon', days: 3 })
    expect(dueSignal('2026-12-20', wed)).toBeNull()
    expect(dueSignal(null, wed)).toBeNull()
  })
  it('uses the local calendar date, not UTC', () => {
    const today = new Date('2026-12-15T17:30:00Z') // 00:30 on 16 Dec in Asia/Bangkok
    expect(dueSignal('2026-12-16', today)).toEqual({ kind: 'due_soon', days: 0 })
  })
})
