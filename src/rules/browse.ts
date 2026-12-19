import type { Card, TimeMode, WeekStart } from '../domain/types'
import { addDays, dayNumber, isWeekend, localDate, weekdayOf, weekOf } from './time'

/** How far back the week bar and the arrows reach. */
export const BROWSE_BACK_DAYS = 30

/**
 * The days that can be shown: today always, the rest within min..max, weekends only when they count. max is
 * always today: GitHub keeps nothing about a day still to come beyond due dates, which the cards already show.
 * `start` is the day the week bar's week starts on.
 */
export interface BrowseBounds { today: string; min: string; max: string; weekends: boolean; start: WeekStart }

/** 0 Sunday .. 6 Saturday, for a YYYY-MM-DD. */
const weekday = (day: string) => weekdayOf(dayNumber(day))

/**
 * The first day of the week the week bar shows for a day: its own week. A Monday week ends on Sunday, so on a
 * weekend the bar looks back at the week just ended; a Sunday week starts on Sunday and ends on Saturday. Browsing
 * stops at today. "Due this week" looks ahead instead (filters.ts dueWeekStart).
 */
export function weekBarStart(day: string, start: WeekStart = 'monday'): string {
  const dow = weekday(day)
  if (start === 'sunday') return addDays(day, -dow)
  return addDays(day, dow === 0 ? -6 : 1 - dow)
}

export function browseBounds(mode: TimeMode, now: Date): BrowseBounds {
  const today = localDate(now)
  const reach = addDays(today, -BROWSE_BACK_DAYS)
  const week = weekOf(mode)
  if (mode.kind === 'sprint') {
    // GitHub iterations carry no working-days setting: a sprint that starts on a weekend is taken to work weekends.
    return {
      today, min: mode.start > reach ? mode.start : reach, max: today, weekends: week.weekends || isWeekend(mode.start),
      start: week.start,
    }
  }
  return { today, min: reach, max: today, weekends: week.weekends, start: week.start }
}

export function canBrowse(day: string, b: BrowseBounds): boolean {
  if (day === b.today) return true
  return day >= b.min && day <= b.max && (b.weekends || !isWeekend(day))
}

/** One browsable day earlier or later; null is today. At either limit the day stays as it is. */
export function stepDay(current: string | null, dir: -1 | 1, b: BrowseBounds): string | null {
  let day = current ?? b.today
  for (;;) {
    day = addDays(day, dir)
    if (day < b.min && day !== b.today) return current
    if (day > b.max && day !== b.today) return current
    if (day === b.today) return null
    if (canBrowse(day, b)) return day
  }
}

/**
 * The days of the browsed day's week, in its order: the working days, and the weekend when weekends count. Today
 * always has a place in its own week, a weekend day too.
 */
export function browseWeek(day: string | null, b: BrowseBounds): string[] {
  const start = weekBarStart(day ?? b.today, b.start)
  return Array.from({ length: 7 }, (_, i) => addDays(start, i))
    .filter((d) => b.weekends || !isWeekend(d) || d === b.today)
}

/** A sprint's days, start to end, weekends only when they count. */
export function sprintDays(start: string, end: string, weekends: boolean): string[] {
  const days: string[] = []
  for (let d = start; d <= end; d = addDays(d, 1)) if (weekends || !isWeekend(d)) days.push(d)
  return days
}

export function dayKind(day: string, today: string): 'past' | 'today' | 'future' {
  return day < today ? 'past' : day > today ? 'future' : 'today'
}

/** Whether a timestamp falls on the given local day. */
export function finishedOn(iso: string, day: string): boolean {
  return localDate(new Date(iso)) === day
}

/** A day before what the last fetch covered needs its closed work fetched. */
export function needsReachBack(day: string | null, coveredSince: string): boolean {
  return day !== null && day < coveredSince
}

/**
 * A past day, keeping the order: its Done holds what finished that day, while Next and In progress
 * show work as it is now, dimmed, because GitHub keeps no per-day status history.
 */
export function markDay(cards: Card[]): Card[] {
  return cards.map((card) => (card.lane === 'done' ? card : { ...card, dim: 'now' }))
}
