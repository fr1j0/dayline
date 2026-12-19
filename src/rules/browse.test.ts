import { describe, expect, it } from 'vitest'
import type { Card, TimeMode } from '../domain/types'
import {
  browseBounds, browseWeek, canBrowse, dayKind, finishedOn, markDay, needsReachBack, sprintDays, stepDay, weekBarStart,
} from './browse'

// Tests run in Asia/Bangkok (+07:00). Wednesday 16 December 2026.
const wed = new Date(2026, 11, 16, 10, 0)
const week: TimeMode = { kind: 'week', weekdays: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'], todayIndex: 2, doneSince: '2026-12-09' }
const sunWeek = (weekends: boolean): TimeMode => ({ ...week, week: { start: 'sunday', weekends } })
const monWeek = (weekends: boolean): TimeMode => ({ ...week, week: { start: 'monday', weekends } })
const sprint = (start: string, end: string): TimeMode => ({ kind: 'sprint', title: 'Sprint 12', start, end, daysLeft: 0 })

describe('browseBounds', () => {
  it('reaches back 30 days and stops at today', () => {
    expect(browseBounds(week, wed)).toEqual({ today: '2026-12-16', min: '2026-11-16', max: '2026-12-16', weekends: false, start: 'monday' })
  })

  it('stops at today on a Saturday and on a Sunday', () => {
    expect(browseBounds(week, new Date(2026, 11, 19, 10)).max).toBe('2026-12-19')
    expect(browseBounds(week, new Date(2026, 11, 20, 10)).max).toBe('2026-12-20')
  })

  it("keeps to the sprint's days in sprint mode, stopping at today", () => {
    expect(browseBounds(sprint('2026-12-07', '2026-12-18'), wed))
      .toEqual({ today: '2026-12-16', min: '2026-12-07', max: '2026-12-16', weekends: false, start: 'monday' })
  })

  it('stops at today in a sprint that already ended', () => {
    expect(browseBounds(sprint('2026-12-01', '2026-12-11'), wed).max).toBe('2026-12-16')
  })

  it('still reaches back only 30 days in a long sprint', () => {
    expect(browseBounds(sprint('2026-11-02', '2026-12-25'), wed).min).toBe('2026-11-16')
  })

  it('includes weekends when the sprint itself starts on one', () => {
    expect(browseBounds(sprint('2026-12-12', '2026-12-25'), wed).weekends).toBe(true)
  })

  it('takes the week rule: weekends when they are shown, and the day the week starts on', () => {
    expect(browseBounds(sunWeek(true), wed)).toMatchObject({ weekends: true, start: 'sunday' })
    expect(browseBounds(monWeek(false), wed)).toMatchObject({ weekends: false, start: 'monday' })
  })
})

describe('stepDay', () => {
  const b = browseBounds(week, wed)

  it('steps one weekday at a time, and back to today as null', () => {
    expect(stepDay(null, -1, b)).toBe('2026-12-15')
    expect(stepDay('2026-12-15', 1, b)).toBeNull()
  })

  it('does not step past today', () => {
    expect(stepDay(null, 1, b)).toBeNull()
  })

  it('skips the weekend in both directions', () => {
    expect(stepDay('2026-12-14', -1, b)).toBe('2026-12-11')
    expect(stepDay('2026-12-11', 1, b)).toBe('2026-12-14')
  })

  it('stops at the 30-day limit', () => {
    expect(stepDay('2026-11-16', -1, b)).toBe('2026-11-16')
    // Tuesday 17 November steps over nothing to Monday 16, the last day in reach.
    expect(stepDay('2026-11-17', -1, b)).toBe('2026-11-16')
  })

  it('from a Saturday, steps back to Friday and forward to today', () => {
    const sat = browseBounds(week, new Date(2026, 11, 19, 10))
    expect(stepDay(null, -1, sat)).toBe('2026-12-18')
    expect(stepDay('2026-12-18', 1, sat)).toBeNull()
    expect(stepDay(null, 1, sat)).toBeNull()
  })

  it("browses only the sprint's days in sprint mode", () => {
    const s = browseBounds(sprint('2026-12-14', '2026-12-17'), wed)
    expect(stepDay('2026-12-14', -1, s)).toBe('2026-12-14')
    expect(stepDay(null, 1, s)).toBeNull()
  })

  it('steps through weekends when the sprint includes them', () => {
    const s = browseBounds(sprint('2026-12-12', '2026-12-25'), wed)
    expect(stepDay('2026-12-14', -1, s)).toBe('2026-12-13')
  })
})

describe('weekBarStart', () => {
  it('is the Monday of the day\'s own week, a Sunday ending its week', () => {
    expect(weekBarStart('2026-12-16')).toBe('2026-12-14')
    expect(weekBarStart('2026-12-19')).toBe('2026-12-14')
    expect(weekBarStart('2026-12-20')).toBe('2026-12-14')
    expect(weekBarStart('2026-12-21')).toBe('2026-12-21')
  })

  it('is the Sunday of the day\'s own week when the week starts on Sunday, a Saturday ending it', () => {
    expect(weekBarStart('2026-12-16', 'sunday')).toBe('2026-12-13')
    expect(weekBarStart('2026-12-19', 'sunday')).toBe('2026-12-13')
    expect(weekBarStart('2026-12-20', 'sunday')).toBe('2026-12-20')
  })
})

describe('canBrowse', () => {
  const b = browseBounds(week, wed)
  it('allows weekdays within reach, and today always, but no day after today', () => {
    expect(canBrowse('2026-12-15', b)).toBe(true)
    expect(canBrowse('2026-12-17', b)).toBe(false)
    expect(canBrowse('2026-12-18', b)).toBe(false)
    expect(canBrowse('2026-12-21', b)).toBe(false)
    expect(canBrowse('2026-11-13', b)).toBe(false)
    expect(canBrowse('2026-12-13', b)).toBe(false)
    expect(canBrowse('2026-12-19', browseBounds(week, new Date(2026, 11, 19, 10)))).toBe(true)
  })
})

describe('browseWeek and sprintDays', () => {
  const b = browseBounds(week, wed)
  it("shows the browsed day's working week", () => {
    expect(browseWeek(null, b)).toEqual(['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18'])
    expect(browseWeek('2026-12-09', b)[0]).toBe('2026-12-07')
  })

  it('shows the week that just ended on a Saturday and on a Sunday, with today after it', () => {
    const ended = ['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18']
    expect(browseWeek(null, browseBounds(week, new Date(2026, 11, 19, 10)))).toEqual([...ended, '2026-12-19'])
    expect(browseWeek(null, browseBounds(week, new Date(2026, 11, 20, 10)))).toEqual([...ended, '2026-12-20'])
  })

  it("makes every day of the ended week browsable on a Sunday", () => {
    const sun = browseBounds(week, new Date(2026, 11, 20, 10))
    expect(browseWeek(null, sun).every((d) => canBrowse(d, sun))).toBe(true)
  })

  it('ends a seven-day week on its Sunday when weekends count', () => {
    const s = browseBounds(sprint('2026-12-12', '2026-12-25'), new Date(2026, 11, 20, 10))
    expect(browseWeek(null, s)).toEqual([
      '2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20',
    ])
  })

  it('shows the weekend, in the week\'s own order, when weekends are shown', () => {
    expect(browseWeek(null, browseBounds(monWeek(true), wed))).toEqual([
      '2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20',
    ])
    expect(browseWeek(null, browseBounds(sunWeek(true), wed))).toEqual([
      '2026-12-13', '2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19',
    ])
  })

  it('always gives today a place, on a weekend with weekends hidden, and only in its own week', () => {
    const sat = browseBounds(monWeek(false), new Date(2026, 11, 19, 10))
    expect(browseWeek(null, sat)).toEqual(['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19'])
    expect(browseWeek('2026-12-09', sat)).toEqual(['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11'])
    // A Sunday starts the week when it starts on Sunday: today first, then the coming working days.
    const sun = browseBounds(sunWeek(false), new Date(2026, 11, 20, 10))
    expect(browseWeek(null, sun)).toEqual(['2026-12-20', '2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-25'])
  })

  it('browses weekend days when weekends are shown', () => {
    const sat = browseBounds(monWeek(true), new Date(2026, 11, 21, 10))
    expect(canBrowse('2026-12-19', sat)).toBe(true)
    expect(stepDay(null, -1, sat)).toBe('2026-12-20')
  })

  it("lists a sprint's working days", () => {
    expect(sprintDays('2026-12-10', '2026-12-15', false)).toEqual(['2026-12-10', '2026-12-11', '2026-12-14', '2026-12-15'])
    expect(sprintDays('2026-12-12', '2026-12-14', true)).toEqual(['2026-12-12', '2026-12-13', '2026-12-14'])
  })
})

describe('dayKind and finishedOn', () => {
  it('compares calendar days', () => {
    expect(dayKind('2026-12-15', '2026-12-16')).toBe('past')
    expect(dayKind('2026-12-16', '2026-12-16')).toBe('today')
    expect(dayKind('2026-12-17', '2026-12-16')).toBe('future')
  })

  it('reads a finish by the local day, across midnight in +07:00', () => {
    // 16:59Z is 23:59 local on the 15th; 17:00Z is already the 16th.
    expect(finishedOn('2026-12-15T16:59:00Z', '2026-12-15')).toBe(true)
    expect(finishedOn('2026-12-15T17:00:00Z', '2026-12-15')).toBe(false)
    expect(finishedOn('2026-12-15T17:00:00Z', '2026-12-16')).toBe(true)
    // 00:30 local on the 15th is still the 14th in UTC.
    expect(finishedOn('2026-12-14T17:30:00Z', '2026-12-15')).toBe(true)
  })
})

describe('needsReachBack', () => {
  it('asks for older closed work only when the day is before what was fetched', () => {
    expect(needsReachBack(null, '2026-12-09')).toBe(false)
    expect(needsReachBack('2026-12-09', '2026-12-09')).toBe(false)
    expect(needsReachBack('2026-12-08', '2026-12-09')).toBe(true)
  })
})

describe('markDay', () => {
  const card = (key: string, lane: Card['lane'], targetDate: string | null): Card => ({
    key, lane, row: 'work', isBug: false, alsoIn: 0, signal: null, parent: null,
    project: { id: 'p1', title: 'Web', colorIndex: 0 },
    item: {
      id: key, kind: 'issue', number: 1, repo: 'acme/app', title: key, url: 'u', state: 'open', closedReason: null,
      closedAt: null, updatedAt: '2026-12-15T00:00:00Z', issueType: null, labels: [], reasons: ['assigned'],
      projectValues: [{
        projectId: 'p1', updatedAt: '2026-12-15T00:00:00Z', status: null, iterationId: null, size: null, estimate: null,
        targetDate, priority: null,
      }],
      parentId: null, subIssues: [], subIssuesTotal: 0, pulls: [], people: [],
    },
  })

  it('dims Next and In progress as they are now, leaves Done, and keeps the order', () => {
    const cards = [card('a', 'next', '2026-12-15'), card('b', 'progress', null), card('c', 'done', null)]
    const out = markDay(cards)
    expect(out.map((c) => [c.key, c.dim ?? null])).toEqual([['a', 'now'], ['b', 'now'], ['c', null]])
  })
})
