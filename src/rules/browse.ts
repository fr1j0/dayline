import type { Card, TimeMode } from '../domain/types'
import { addDays, dayNumber, localDate } from './time'

/** How far back the week bar and the arrows reach. */
export const BROWSE_BACK_DAYS = 30

/**
 * The days that can be shown: today always, the rest within min..max, weekends only when they count. max is
 * always today: GitHub keeps nothing about a day still to come beyond due dates, which the cards already show.
 */
export interface BrowseBounds { today: string; min: string; max: string; weekends: boolean }

/** 0 Sunday .. 6 Saturday, for a YYYY-MM-DD. */
const weekday = (day: string) => new Date(dayNumber(day) * 86_400_000).getUTCDay()
const isWeekend = (day: string) => weekday(day) === 0 || weekday(day) === 6

/**
 * The Monday of the week the week bar shows for a day: its own week, a Sunday ending it. Browsing stops at
 * today, so on a weekend the bar looks back at the week just ended, every day of it browsable. "Due this week"
 * looks ahead instead (filters.ts dueWeekMonday).
 */
export function weekBarMonday(day: string): string {
  const dow = weekday(day)
  return addDays(day, dow === 0 ? -6 : 1 - dow)
}

export function browseBounds(mode: TimeMode, now: Date): BrowseBounds {
  const today = localDate(now)
  const reach = addDays(today, -BROWSE_BACK_DAYS)
  if (mode.kind === 'sprint') {
    // GitHub iterations carry no working-days setting: a sprint that starts on a weekend is taken to work weekends.
    return {
      today, min: mode.start > reach ? mode.start : reach, max: today, weekends: isWeekend(mode.start),
    }
  }
  return { today, min: reach, max: today, weekends: false }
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

/** The days of the browsed day's week, Monday first: five, or seven when weekends count. */
export function browseWeek(day: string | null, b: BrowseBounds): string[] {
  const start = weekBarMonday(day ?? b.today)
  return Array.from({ length: b.weekends ? 7 : 5 }, (_, i) => addDays(start, i))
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
