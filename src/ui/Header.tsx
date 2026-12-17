import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from 'react'
import type { ProjectMeta, TimeMode } from '../domain/types'
import { browseBounds, browseWeek, canBrowse, dayKind, sprintDays, type BrowseBounds } from '../rules/browse'
import { clockTime, rateLimitText } from '../rules/time'
import type { ReadyNotice } from '../state/viewState'
import { Greeting } from './Greeting'
import { Icon, type OcticonName } from './Icon'
import { usePopoverPlacement } from './placement'
import { SHORTCUTS } from './shortcuts'
import type { ThemeSetting } from './theme'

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

/**
 * The banner while another day is shown: which day, what it holds, and the way back to today. Its live
 * region is always there, empty on today, so a screen reader announces the banner when it first appears.
 */
export function DayBanner({ day, today, loading, failed = false, onRetry, onBack, className = 'notice day-bar' }: {
  day: string | null; today: string; loading: boolean; failed?: boolean; onRetry?(): void; onBack(): void
  className?: string
}) {
  // Browsing stops at today, so a day shown here is always a past one.
  if (!day || day >= today) return <div role="status" />
  const date = dateOf(day)
  const weekday = WEEKDAYS[date.getDay()]
  const note = loading ? `Loading ${weekday}…` : failed ? `Couldn't load ${weekday}.` : 'In progress shows how things are now.'
  return (
    <div className={className} role="status">
      <Icon name="history" />
      <span className="msg">
        <span className="db-day">Showing {longDate(date)}</span>
        <span className="db-note">{note}</span>
      </span>
      {failed && !loading && onRetry && <button type="button" className="bt" onClick={onRetry}>Try again</button>}
      <button type="button" className="bt" onClick={onBack}>Back to today</button>
    </div>
  )
}


/**
 * The brand, the mark and the word: one drawing in the dropdown (`yd-brand`) and the expanded header (`brand`), so
 * the two read identical (theme.css styles both classes as one).
 */
export function Brand({ className = 'brand', anchor, version }: {
  className?: 'brand' | 'yd-brand'; anchor?: string
  /** The app's version after the name, in the expanded header only: the dropdown keeps to the name. */
  version?: string
}) {
  return (
    <span className={className} data-anchor={anchor}>
      <Icon name="issue-tracks" size={16} />Dayline
      {version && <span className="brand-ver" aria-label={`version ${version}`}>v{version}</span>}
    </span>
  )
}

export function noticeText(notice: ReadyNotice): string {
  switch (notice.kind) {
    case 'offline': return `Offline, showing data from ${clockTime(notice.since)}`
    case 'scope': return "Your token can't read projects. Add the read:project scope."
    case 'auth': return 'GitHub refused the token. Sign in again.'
    case 'rate_limited': return rateLimitText(notice.until)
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
 */
function DayButton({ day, label, browse }: { day: string; label: string; browse: BrowseProps }) {
  const { today } = browse.bounds
  const kind = dayKind(day, today)
  const ahead = kind === 'future'
  return (
    <button
      type="button" className={`day ${kind}`}
      aria-pressed={(browse.day ?? today) === day} aria-label={`Show ${dayName(day)}`}
      disabled={!ahead && !canBrowse(day, browse.bounds)}
      aria-disabled={ahead || undefined} tabIndex={ahead ? -1 : undefined} title={ahead ? 'Nothing to show yet' : undefined}
      onClick={ahead ? undefined : () => browse.onSelect(day === today ? null : day)}
    >
      <i /><span>{label}</span>
    </button>
  )
}

const SHORT_DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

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
  // The browsed day's week; on a Saturday or a Sunday, the week just ended.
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

/** The settings menu's list of keys worth knowing. */
const KEYS = SHORTCUTS.filter((s) => s.menu)

/** The gear: Settings, the keys worth knowing, and Quit. */
function SettingsMenu({ onOpenSettings, onQuit }: { onOpenSettings(): void; onQuit?(): void }) {
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const gear = useRef<HTMLButtonElement>(null)
  const first = useRef<HTMLButtonElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  usePopoverPlacement(menu, open)
  const close = (refocus: boolean) => { setOpen(false); if (refocus) gear.current?.focus() }

  useEffect(() => {
    if (!open) return
    first.current?.focus()
    const onDown = (e: MouseEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false) }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [open])

  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') { e.preventDefault(); close(true) }
  }

  return (
    <div
      className="filter" ref={root}
      // Close only when focus moves to a real element outside. WebKit does not focus a clicked button, so a
      // click on another item blurs to nowhere (null); outside clicks and Esc are handled on their own.
      onBlur={(e) => {
        const to = e.relatedTarget
        if (open && to instanceof Node && !root.current?.contains(to)) setOpen(false)
      }}
    >
      <button
        ref={gear} type="button" className="ib" aria-label="Settings menu" title="Settings and shortcuts"
        aria-expanded={open} onClick={() => setOpen(!open)}
      >
        <Icon name="gear" />
      </button>
      {open && (
        <div className="menu" ref={menu} onKeyDown={onKey}>
          <button ref={first} type="button" className="menu-item" onClick={() => { setOpen(false); onOpenSettings() }}>
            <span className="grow">Settings</span>
          </button>
          <ul className="menu-keys" aria-label="Keyboard shortcuts">
            {KEYS.map((k) => (
              <li key={k.what}>
                <span className="keys">{k.keys.map((key, i) => <span key={key}>{i > 0 && ' '}<kbd>{key}</kbd></span>)}</span>
                <span>{k.what}</span>
              </li>
            ))}
          </ul>
          {onQuit && (
            <button type="button" className="menu-item" onClick={() => { setOpen(false); onQuit() }}>
              <span className="grow">Quit Dayline</span>{' '}<kbd>⌘Q</kbd>
            </button>
          )}
        </div>
      )}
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
  /** The theme setting, not the theme in effect: System shows as its own mode. */
  theme: ThemeSetting
  onCycleTheme(): void
  onOpenSettings(): void
  /** Quit Dayline, offered in the settings menu. */
  onQuit?(): void
  notice: ReadyNotice | null
  onSignIn(): void
  /** "<hello> <name>"; without it the header greets with a hello of its own and no name. */
  greeting?: ReactNode
  /** The command bar, full width under the header row. */
  bar?: ReactNode
  /** Saved view chips, under the bar. */
  chips?: ReactNode
  /** The dropdown's own controls (pin, collapse), after the settings gear. */
  controls?: ReactNode
  /** The day shown and how to choose another; without it the bar shows today and its days do nothing. */
  browse?: BrowseProps
}

const THEME_MODE: Record<ThemeSetting, { name: string; icon: OcticonName }> = {
  system: { name: 'System', icon: 'device-desktop' },
  light: { name: 'Daylight', icon: 'sun' },
  dark: { name: 'Night shift', icon: 'moon' },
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
          <Brand anchor="brand" version={__APP_VERSION__} />
          <span className="brand-rule" aria-hidden="true" />
          <h1 className="h1">{props.greeting ?? <Greeting name={null} />}</h1>
          <span className="hdate" data-anchor="date"><span className="hdate-t">{longDate(today)}</span></span>
          <p className="vh">{about}</p>
          <TimeBar mode={mode} browse={browse} about={about} />
          <div className="wc">
            <button
              type="button" className="ib" onClick={props.onCycleTheme}
              aria-label={`Theme: ${THEME_MODE[props.theme].name}`} title={`Theme: ${THEME_MODE[props.theme].name}`}
            >
              <Icon name={THEME_MODE[props.theme].icon} />
            </button>
            <SettingsMenu onOpenSettings={props.onOpenSettings} onQuit={props.onQuit} />
            {props.controls && <span className="wc-rule" aria-hidden="true" />}
            {props.controls}
          </div>
        </div>
        {props.bar}
        <div className="hd-bar">{props.chips}</div>
      </header>
      <DayBanner
        day={browse.day} today={browse.bounds.today} loading={browse.loading} failed={browse.failed}
        onRetry={browse.onRetry} onBack={() => browse.onSelect(null)}
      />
      {notice && (
        <div className={notice.kind === 'offline' || notice.kind === 'rate_limited' ? 'notice' : 'notice bad'} role="status">
          <Icon name={notice.kind === 'offline' ? 'cloud-offline' : notice.kind === 'rate_limited' ? 'clock' : 'alert'} />
          <span className="msg">{noticeText(notice)}</span>
          {notice.kind === 'auth' && <button type="button" className="bt" onClick={props.onSignIn}>Sign in</button>}
        </div>
      )}
    </>
  )
}
