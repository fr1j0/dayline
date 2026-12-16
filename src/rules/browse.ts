import type { BoardDay, Card, TimeMode } from '../domain/types'
import { addDays, dayNumber, localDate } from './time'

/** How far back the week bar and the arrows reach. */
export const BROWSE_BACK_DAYS = 30

/** The days that can be shown: today always, the rest within min..max, weekends only when they count. */
export interface BrowseBounds { today: string; min: string; max: string; weekends: boolean }

/** 0 Sunday .. 6 Saturday, for a YYYY-MM-DD. */
const weekday = (day: string) => new Date(dayNumber(day) * 86_400_000).getUTCDay()
const isWeekend = (day: string) => weekday(day) === 0 || weekday(day) === 6

/**
 * The Monday of the week a day belongs to. Without weekends a Sunday looks at the
 * coming working week, as the week bar does; with them it ends its own week.
 */
function monday(day: string, weekends = false): string {
  const dow = weekday(day)
  return addDays(day, dow === 0 ? (weekends ? -6 : 1) : 1 - dow)
}

export function browseBounds(mode: TimeMode, now: Date): BrowseBounds {
  const today = localDate(now)
  const reach = addDays(today, -BROWSE_BACK_DAYS)
  if (mode.kind === 'sprint') {
    // GitHub iterations carry no working-days setting: a sprint that starts on a weekend is taken to work weekends.
    return {
      today, min: mode.start > reach ? mode.start : reach, max: mode.end < today ? today : mode.end,
      weekends: isWeekend(mode.start),
    }
  }
  const friday = addDays(monday(today), 4)
  return { today, min: reach, max: friday > today ? friday : today, weekends: false }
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
  const start = monday(day ?? b.today, b.weekends)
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

/** The card's target date in the project it shows. */
function targetOf(card: Card): string | null {
  return card.item.projectValues.find((v) => v.projectId === card.project?.id)?.targetDate ?? null
}

/**
 * Dims what the day does not concern, keeping the order. A past day's Next and In
 * progress show work as it is now; on a future day, what is not due that day.
 */
export function markDay(cards: Card[], day: BoardDay): Card[] {
  return cards.map((card) => {
    if (day.kind === 'past') return card.lane === 'done' ? card : { ...card, dim: 'now' }
    return targetOf(card) === day.date ? card : { ...card, dim: 'not_due' }
  })
}
