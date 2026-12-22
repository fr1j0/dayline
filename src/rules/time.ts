import type { ProjectMeta, TimeMode, WeekRule } from '../domain/types'

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri']
const pad = (n: number) => String(n).padStart(2, '0')

/** Local midnight of a YYYY-MM-DD. */
export function dateOf(ymd: string): Date {
  const [y, m, d] = ymd.split('-').map(Number)
  return new Date(y, m - 1, d)
}

/** YYYY-MM-DD in the local zone. */
export function localDate(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

/** Whole-day number of a YYYY-MM-DD string (zone- and DST-independent). */
export function dayNumber(date: string): number {
  const [y, m, d] = date.split('-').map(Number)
  return Math.round(Date.UTC(y, m - 1, d) / 86_400_000)
}

export function addDays(date: string, days: number): string {
  const t = new Date((dayNumber(date) + days) * 86_400_000)
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`
}

/** 0 Sunday .. 6 Saturday, for a day number (negative before 1970): day 0 (1970-01-01) was a Thursday. */
export const weekdayOf = (n: number): number => ((n + 4) % 7 + 7) % 7

/** Weekdays after `date` (YYYY-MM-DD, local) up to and including today's local date. */
export function workingDaysSince(date: string, today: Date): number {
  let count = 0
  for (let n = dayNumber(date) + 1; n <= dayNumber(localDate(today)); n += 1) {
    const dow = weekdayOf(n)
    if (dow !== 0 && dow !== 6) count += 1
  }
  return count
}

/** The week when none is set: it starts on Monday, and the bar shows Monday to Friday. */
export const DEFAULT_WEEK: WeekRule = { start: 'monday', weekends: false }

/** The board's week rule. */
export const weekOf = (mode: TimeMode): WeekRule => mode.week ?? DEFAULT_WEEK

/** 0 Sunday .. 6 Saturday: whether a YYYY-MM-DD falls on a Saturday or a Sunday. */
export const isWeekend = (day: string): boolean => { const d = weekdayOf(dayNumber(day)); return d === 0 || d === 6 }

export function timeMode(
  projects: ProjectMeta[], filterProjectId: string | null, today: Date, doneWindowDays: number, week?: WeekRule,
): TimeMode {
  const withWeek = <T extends TimeMode>(m: T): T => (week ? { ...m, week } : m)
  const todayStr = localDate(today)
  if (filterProjectId) {
    const iterations = projects.find((p) => p.id === filterProjectId)?.iteration?.iterations ?? []
    for (const it of iterations) {
      const start = dayNumber(it.startDate)
      const now = dayNumber(todayStr)
      if (start <= now && now < start + it.durationDays) {
        const end = addDays(it.startDate, it.durationDays - 1)
        return withWeek({ kind: 'sprint', title: it.title, start: it.startDate, end, daysLeft: dayNumber(end) - now })
      }
    }
  }
  const dow = today.getDay() // 0 Sun .. 6 Sat
  return withWeek({
    kind: 'week',
    weekdays: WEEKDAYS,
    todayIndex: dow >= 1 && dow <= 5 ? dow - 1 : -1,
    doneSince: addDays(todayStr, -doneWindowDays),
  })
}

export function inDoneWindow(closedAt: string, mode: TimeMode): boolean {
  const closed = localDate(new Date(closedAt))
  return closed >= (mode.kind === 'sprint' ? mode.start : mode.doneSince)
}

export function dueSignal(
  targetDate: string | null, today: Date,
): { kind: 'overdue'; days: number } | { kind: 'due_soon'; days: number } | null {
  if (!targetDate) return null
  const diff = dayNumber(targetDate) - dayNumber(localDate(today))
  if (diff < 0) return { kind: 'overdue', days: -diff }
  if (diff <= 3) return { kind: 'due_soon', days: diff }
  return null
}

/**
 * Earliest date the searches must reach back to: the week's done window, or
 * the start of any project's current iteration when that is earlier.
 */
export function searchSince(projects: ProjectMeta[], today: Date, doneWindowDays: number): string {
  const todayStr = localDate(today)
  const now = dayNumber(todayStr)
  let since = addDays(todayStr, -doneWindowDays)
  for (const p of projects) {
    for (const it of p.iteration?.iterations ?? []) {
      const start = dayNumber(it.startDate)
      if (start <= now && now < start + it.durationDays && it.startDate < since) since = it.startDate
    }
  }
  return since
}

/** How long ago an item changed, for a large card: "Updated 12 min ago", "Updated 3h ago", "Updated 2 days ago". */
export function updatedAgo(iso: string, now: Date): string {
  const minutes = Math.floor((now.getTime() - Date.parse(iso)) / 60_000)
  if (minutes < 1) return 'Updated just now'
  if (minutes < 60) return `Updated ${minutes} min ago`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `Updated ${hours}h ago`
  const days = Math.floor(hours / 24)
  return `Updated ${days} ${days === 1 ? 'day' : 'days'} ago`
}

/** 24-hour local time, "10:42". */
export function clockTime(iso: string): string {
  const d = new Date(iso)
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`
}

/** "GitHub rate limit reached. Retrying at 14:05." */
export const rateLimitText = (until: string) => `GitHub rate limit reached. Retrying at ${clockTime(until)}.`
