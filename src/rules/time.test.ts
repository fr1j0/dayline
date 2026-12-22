import { describe, it, expect } from 'vitest'
import { dateOf, timeMode, inDoneWindow, dueSignal, localDate, searchSince, updatedAgo, dayNumber, weekdayOf } from './time'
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

describe('dateOf', () => {
  it('is local midnight of the day, and the inverse of localDate', () => {
    expect(dateOf('2026-01-05')).toEqual(new Date(2026, 0, 5))
    expect(localDate(dateOf('2026-12-31'))).toBe('2026-12-31')
  })
})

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
  it('carries the week rule it is given, in week mode and in a sprint', () => {
    const rule = { start: 'sunday', weekends: true } as const
    expect(timeMode([project('b', false)], null, wed, 7, rule)).toMatchObject({ kind: 'week', week: rule })
    expect(timeMode([project('a', true)], 'a', wed, 7, rule)).toMatchObject({ kind: 'sprint', week: rule })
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
    expect(inDoneWindow('2026-12-10T08:00:00Z', week)).toBe(true)
    expect(inDoneWindow('2026-12-01T08:00:00Z', week)).toBe(false)
  })
  it('sprint mode', () => {
    const sprint = timeMode([project('a', true)], 'a', wed, 7)
    expect(inDoneWindow('2026-12-10T08:00:00Z', sprint)).toBe(true)
    expect(inDoneWindow('2026-12-05T08:00:00Z', sprint)).toBe(false)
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

describe('searchSince', () => {
  it('is the week done-since when no project has a current iteration', () => {
    expect(searchSince([], wed, 7)).toBe('2026-12-09')
    expect(searchSince([project('a', false)], wed, 7)).toBe('2026-12-09')
  })
  it('is the iteration start when it is earlier than the week window', () => {
    const early = project('a', true)
    early.iteration!.iterations[0].startDate = '2026-12-04'
    expect(searchSince([early], wed, 7)).toBe('2026-12-04')
  })
  it('keeps the week window when the iteration started later', () => {
    const p = project('a', true)
    p.iteration!.iterations[0].startDate = '2026-12-14'
    expect(searchSince([p], wed, 7)).toBe('2026-12-09')
  })
  it('ignores iterations that are not current', () => {
    const p = project('a', true)
    p.iteration!.iterations[0].startDate = '2026-11-01'
    expect(searchSince([p], wed, 7)).toBe('2026-12-09')
  })
  it('takes the earliest across projects', () => {
    const a = project('a', true)
    const b = project('b', true)
    a.iteration!.iterations[0].startDate = '2026-12-05'
    b.iteration!.iterations[0].startDate = '2026-12-03'
    expect(searchSince([a, b], wed, 7)).toBe('2026-12-03')
  })
})

describe('updatedAgo', () => {
  const now = new Date('2026-12-16T10:00:00Z')
  it('says minutes, then hours, then days', () => {
    expect(updatedAgo('2026-12-16T09:59:40Z', now)).toBe('Updated just now')
    expect(updatedAgo('2026-12-16T09:48:00Z', now)).toBe('Updated 12 min ago')
    expect(updatedAgo('2026-12-16T07:00:00Z', now)).toBe('Updated 3h ago')
    expect(updatedAgo('2026-12-15T09:00:00Z', now)).toBe('Updated 1 day ago')
    expect(updatedAgo('2026-12-11T09:00:00Z', now)).toBe('Updated 5 days ago')
  })
})

describe('weekdayOf', () => {
  it('counts 0 Sunday to 6 Saturday', () => {
    expect(weekdayOf(dayNumber('1970-01-01'))).toBe(4)
    expect(weekdayOf(dayNumber('2026-12-20'))).toBe(0)
    expect(weekdayOf(dayNumber('2026-12-16'))).toBe(3)
    expect(weekdayOf(dayNumber('2026-12-19'))).toBe(6)
  })

  it('stays in 0 to 6 for days before 1970', () => {
    expect(weekdayOf(dayNumber('1969-12-31'))).toBe(3)
    expect(weekdayOf(dayNumber('1969-12-28'))).toBe(0)
    expect(weekdayOf(-7 * 1000 - 5)).toBe(6)
  })
})
