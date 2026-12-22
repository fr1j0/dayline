import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import type { ProjectMeta, TimeMode } from '../domain/types'
import { browseBounds, browseWeek, canBrowse, dayKind, sprintDays, type BrowseBounds } from '../rules/browse'
import { clockTime, isWeekend, rateLimitText } from '../rules/time'
import type { ReadyNotice } from '../state/viewState'
import { Greeting } from './Greeting'
import { Icon } from './Icon'

const SHORT_DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October',
  'November', 'December']

/** "Wednesday, 16 December" */
export function longDate(d: Date): string {
  return `${WEEKDAYS[d.getDay()]}, ${d.getDate()} ${MONTHS[d.getMonth()]}`
}

/** "14 Dec" from YYYY-MM-DD */
function shortDate(date: string): string {
  const [, m, d] = date.split('-').map(Number)
  return `${d} ${MONTHS[m - 1].slice(0, 3)}`
}

/** Local midnight of a YYYY-MM-DD. */
export function dateOf(day: string): Date {
  const [y, m, d] = day.split('-').map(Number)
  return new Date(y, m - 1, d)
}

/** "Tuesday 15 December" */
export function dayName(day: string): string {
  const d = dateOf(day)
  return `${WEEKDAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}`
}

/** "Tue 15 Dec": a day in the week bar's short style, for the command bar's day chip. */
export function chipDate(day: string): string {
  const d = dateOf(day)
  return `${SHORT_DAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()].slice(0, 3)}`
}

/** "Tuesday" */
export const weekdayName = (day: string): string => WEEKDAYS[dateOf(day).getDay()]

/**
 * What a screen reader hears when another day is shown: which day, what it holds, or that it is loading or failed.
 * Seen, the day is a chip in the command bar and nothing pushes the board down. The live region is always there,
 * empty on today, so it is announced when it fills.
 */
export function DayStatus({ day, today, loading, failed = false }: {
  day: string | null; today: string; loading: boolean; failed?: boolean
}) {
  // Browsing stops at today, so a day shown here is always a past one.
  const past = day !== null && day < today
  const weekday = past ? weekdayName(day) : ''
  const text = !past ? ''
    : loading ? `Loading ${weekday}…`
      : failed ? `Couldn't load ${weekday}.`
        : `Showing ${longDate(dateOf(day))}. In progress shows how things are now.`
  return <p className="vh" role="status">{text}</p>
}


/**
 * The brand, the mark and the word: one drawing in the dropdown (`yd-brand`) and the expanded header (`brand`), so
 * the two read identical (theme.css styles both classes as one).
 */
export function Brand({ className = 'brand', anchor }: { className?: 'brand' | 'yd-brand'; anchor?: string }) {
  return <span className={className} data-anchor={anchor}><Icon name="issue-tracks" size={16} />Dayline</span>
}

export function noticeText(notice: ReadyNotice): string {
  switch (notice.kind) {
    case 'offline': return `Offline, showing data from ${clockTime(notice.since)}`
    case 'scope': return "Your token can't read projects. Add the read:project scope."
    case 'auth': return 'GitHub refused the token. Sign in again.'
    case 'rate_limited': return rateLimitText(notice.until)
    case 'board_failed': return "Couldn't load everyone's work: GitHub turned down a large request. Yours is up to date."
    default: {
      const _exhaustive: never = notice
      return _exhaustive
    }
  }
}

function daysLeft(mode: Extract<TimeMode, { kind: 'sprint' }>): string {
  return mode.daysLeft === 0 ? 'last day' : `${mode.daysLeft} ${mode.daysLeft === 1 ? 'day' : 'days'} left`
}

function subtitle(mode: TimeMode, projects: ProjectMeta[], filterProjectId: string | null, doneWindowDays: number) {
  const window = `the last ${doneWindowDays} ${doneWindowDays === 1 ? 'day' : 'days'}`
  const chosen = projects.find((p) => p.id === filterProjectId)
  if (mode.kind === 'sprint') {
    return `${mode.title}${chosen ? ` in ${chosen.title}` : ''}, ${daysLeft(mode)}. Done covers this sprint.`
  }
  if (chosen) return `This week in ${chosen.title}. No sprint on this board, so Done covers ${window}.`
  if (projects.length === 0) return `This week. Done covers ${window}.`
  const across = `This week across ${projects.length} ${projects.length === 1 ? 'project' : 'projects'}.`
  return projects.some((p) => p.iteration)
    ? `${across} Pick a project to follow its sprint. Done covers ${window}.`
    : `${across} No sprints on these boards, so Done covers ${window}.`
}

/** What the week bar needs to make its days browsable. */
export interface BrowseProps {
  /** YYYY-MM-DD, local; null is today. */
  day: string | null
  bounds: BrowseBounds
  loading: boolean
  /** The older day's fetch failed; `onRetry` tries again. */
  failed?: boolean
  onRetry?(): void
  onSelect(day: string | null): void
}

/**
 * One day of the bar: its bar segment, then its name. Out of reach, it stays but cannot be chosen. A day after
 * today keeps the week's shape but has nothing to show (GitHub keeps no forecast beyond due dates): it is
 * aria-disabled, out of the tab order, and says so in its tooltip, which a natively disabled button may not show.
 * Its name holds the words it shows, which is what voice control listens for: "Monday 14" lacks "Mon 14".
 */
function DayButton({ day, label, browse }: { day: string; label: string; browse: BrowseProps }) {
  const { today } = browse.bounds
  const kind = dayKind(day, today)
  const ahead = kind === 'future'
  const name = dayName(day)
  return (
    <button
      type="button" className={isWeekend(day) ? `day ${kind} wknd` : `day ${kind}`}
      aria-pressed={(browse.day ?? today) === day} aria-label={name.includes(label) ? `Show ${name}` : `${label}, show ${name}`}
      disabled={!ahead && !canBrowse(day, browse.bounds)}
      aria-disabled={ahead || undefined} tabIndex={ahead ? -1 : undefined} title={ahead ? 'Nothing to show yet' : undefined}
      onClick={ahead ? undefined : () => browse.onSelect(day === today ? null : day)}
    >
      <i /><span>{label}</span>
    </button>
  )
}


/**
 * The day shown's plate: one marker under the days that glides (by transform) to the pressed day. It lands
 * without gliding the first time.
 */
function useDayMark(week: RefObject<HTMLDivElement | null>, mark: RefObject<HTMLSpanElement | null>, key: string) {
  const placed = useRef(false)
  const place = useCallback(() => {
    const m = mark.current
    const pressed = week.current?.querySelector<HTMLElement>('.day[aria-pressed="true"]')
    if (!m) return
    m.hidden = !pressed
    if (!pressed) return
    if (!placed.current) m.style.transition = 'none'
    m.style.transform = `translateX(${pressed.offsetLeft}px)`
    m.style.width = `${pressed.offsetWidth}px`
    if (!placed.current) {
      void m.offsetWidth // commit the first place before the glide comes back
      m.style.transition = ''
      placed.current = true
    }
  }, [week, mark])
  // Only a new day or a new set of days moves the plate; a resize of the bar re-places it.
  useLayoutEffect(place, [key, place])
  useEffect(() => {
    const w = week.current
    if (!w || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => place())
    observer.observe(w)
    return () => observer.disconnect()
  }, [week, place])
}

/** The week (or sprint) as browsable days; `about` says what Done covers, as its tooltip. */
function TimeBar({ mode, browse, about }: { mode: TimeMode; browse: BrowseProps; about: string }) {
  const week = useRef<HTMLDivElement>(null)
  const mark = useRef<HTMLSpanElement>(null)
  const days = mode.kind === 'sprint'
    ? sprintDays(mode.start, mode.end, browse.bounds.weekends) : browseWeek(browse.day, browse.bounds)
  useDayMark(week, mark, `${browse.day}|${days.join()}`)
  const plate = <span className="day-mark" ref={mark} aria-hidden="true" />
  if (mode.kind === 'sprint') {
    return (
      <div className="sprint">
        <div className="week" role="group" aria-label="Days" title={about} ref={week}>
          {plate}
          {days.map((day) => (
            <DayButton key={day} day={day} label={String(dateOf(day).getDate())} browse={browse} />
          ))}
        </div>
        <div className="sprint-dates">
          <span>{shortDate(mode.start)}</span><span className="sprint-name">{mode.title}, {daysLeft(mode)}</span>
          <span>{shortDate(mode.end)}</span>
        </div>
      </div>
    )
  }
  // The browsed day's week, in its order: the working days, the weekend when shown, and today always.
  return (
    <div className="week" role="group" aria-label="Days" title={about} ref={week}>
      {plate}
      {days.map((day) => {
        const d = dateOf(day)
        return <DayButton key={day} day={day} label={`${SHORT_DAYS[d.getDay()]} ${d.getDate()}`} browse={browse} />
      })}
    </div>
  )
}

export interface HeaderProps {
  mode: TimeMode
  today?: Date
  projects: ProjectMeta[]
  /** The chosen project, for what the week bar's tooltip says Done covers. */
  filterProjectId: string | null
  doneWindowDays: number
  onOpenSettings(): void
  notice: ReadyNotice | null
  onSignIn(): void
  /** "<hello> <name>"; without it the header greets with a hello of its own and no name. */
  greeting?: ReactNode
  /** The command bar, full width under the header row. */
  bar?: ReactNode
  /** The dropdown's own controls (pin, collapse), after the settings gear. */
  controls?: ReactNode
  /** The day shown and how to choose another; without it the bar shows today and its days do nothing. */
  browse?: BrowseProps
}


export function Header(props: HeaderProps) {
  const { mode, projects, filterProjectId, notice } = props
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 30_000)
    return () => clearInterval(t)
  }, [])
  const today = props.today ?? now
  const browse = props.browse ?? { day: null, bounds: browseBounds(mode, today), loading: false, onSelect: () => {} }

  const about = subtitle(mode, projects, filterProjectId, props.doneWindowDays)

  return (
    <>
      <header className="hd">
        <div className="hd-row">
          <Brand anchor="brand" />
          <span className="brand-rule" aria-hidden="true" />
          <h1 className="h1">{props.greeting ?? <Greeting name={null} />}</h1>
          <span className="hdate" data-anchor="date"><span className="hdate-t">{longDate(today)}</span></span>
          <p className="vh">{about}</p>
          <TimeBar mode={mode} browse={browse} about={about} />
          <div className="wc">
            {/* The gear opens Settings in one click; Quit lives at Settings' end and on the menu-bar icon's right click. The
                theme is set there too, once: the header keeps no control for it. */}
            <button type="button" className="ib" onClick={props.onOpenSettings} aria-label="Settings" title="Settings">
              <Icon name="gear" />
            </button>
            {props.controls && <span className="wc-rule" aria-hidden="true" />}
            {props.controls}
          </div>
        </div>
        {props.bar}
      </header>
      <DayStatus day={browse.day} today={browse.bounds.today} loading={browse.loading} failed={browse.failed} />
      {/* Only what you must act on sits above the board; GitHub's state (offline, rate limit, a failed board) is said
          in the footer, so the board never moves for it. */}
      {(notice?.kind === 'auth' || notice?.kind === 'scope') && (
        <div className="notice bad" role="status">
          <Icon name="alert" />
          <span className="msg">{noticeText(notice)}</span>
          <button type="button" className="bt" onClick={props.onSignIn}>Sign in</button>
        </div>
      )}
    </>
  )
}
