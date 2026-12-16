import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import type { ProjectMeta, TimeMode } from '../domain/types'
import { browseBounds, browseWeek, canBrowse, dayKind, sprintDays, type BrowseBounds } from '../rules/browse'
import type { ReadyNotice } from '../state/viewState'
import { Icon, type OcticonName } from './Icon'
import type { ThemeSetting } from './theme'

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October',
  'November', 'December']
const pad = (n: number) => String(n).padStart(2, '0')

/** "Wednesday, 16 December" */
export function longDate(d: Date): string {
  return `${WEEKDAYS[d.getDay()]}, ${d.getDate()} ${MONTHS[d.getMonth()]}`
}

/** By local time: morning from 05:00, afternoon from 12:00, evening from 18:00 until 05:00. */
export function greeting(d: Date): string {
  const h = d.getHours()
  if (h >= 5 && h < 12) return 'Good morning'
  if (h >= 12 && h < 18) return 'Good afternoon'
  return 'Good evening'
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
  if (!day) return <div role="status" />
  const past = dayKind(day, today) === 'past'
  const date = dateOf(day)
  const weekday = WEEKDAYS[date.getDay()]
  const note = !past ? null
    : loading ? `Loading ${weekday}…`
      : failed ? `Couldn't load ${weekday}.`
        : 'In progress shows how things are now.'
  return (
    <div className={className} role="status">
      <Icon name={past ? 'history' : 'calendar'} />
      <span className="msg">
        <span className="db-day">Showing {longDate(date)}</span>
        {note && <span className="db-note">{note}</span>}
      </span>
      {past && failed && !loading && onRetry && <button type="button" className="bt" onClick={onRetry}>Try again</button>}
      <button type="button" className="bt" onClick={onBack}>Back to today</button>
    </div>
  )
}

/** 24-hour local time, "10:42". */
export function clockTime(iso: string): string {
  const d = new Date(iso)
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`
}

export function updatedText(iso: string, now: Date): string {
  const minutes = Math.floor((now.getTime() - Date.parse(iso)) / 60_000)
  if (minutes < 1) return 'Updated just now'
  if (minutes < 60) return `Updated ${minutes} min ago`
  return `Updated at ${clockTime(iso)}`
}

export function noticeText(notice: ReadyNotice): string {
  switch (notice.kind) {
    case 'offline': return `Offline, showing data from ${clockTime(notice.since)}`
    case 'scope': return "Your token can't read projects. Add the read:project scope."
    case 'auth': return 'GitHub refused the token. Sign in again.'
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

/** One day of the bar: its bar segment, then its name. Out of reach, it stays but cannot be chosen. */
function DayButton({ day, label, browse }: { day: string; label: string; browse: BrowseProps }) {
  const { today } = browse.bounds
  const kind = dayKind(day, today)
  return (
    <button
      type="button" className={`day ${kind}`}
      aria-pressed={(browse.day ?? today) === day} aria-label={`Show ${dayName(day)}`} disabled={!canBrowse(day, browse.bounds)}
      onClick={() => browse.onSelect(day === today ? null : day)}
    >
      <i /><span>{label}</span>
    </button>
  )
}

const SHORT_DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

/** The week (or sprint) as browsable days; `about` says what Done covers, as its tooltip. */
function TimeBar({ mode, browse, about }: { mode: TimeMode; browse: BrowseProps; about: string }) {
  if (mode.kind === 'sprint') {
    return (
      <div className="sprint">
        <div className="week" role="group" aria-label="Days" title={about}>
          {sprintDays(mode.start, mode.end, browse.bounds.weekends).map((day) => (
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
  // The browsed day's week; on a weekend, today's is behind on Saturday and the coming one on Sunday.
  return (
    <div className="week" role="group" aria-label="Days" title={about}>
      {browseWeek(browse.day, browse.bounds).map((day) => {
        const d = dateOf(day)
        return <DayButton key={day} day={day} label={`${SHORT_DAYS[d.getDay()]} ${d.getDate()}`} browse={browse} />
      })}
    </div>
  )
}

const typing = (t: EventTarget | null) =>
  t instanceof HTMLElement && (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName))

function ProjectFilter({ projects, value, onChange }: {
  projects: { id: string; title: string }[]; value: string | null; onChange(id: string | null): void
}) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const root = useRef<HTMLDivElement>(null)
  const search = useRef<HTMLInputElement>(null)
  const button = useRef<HTMLButtonElement>(null)

  const options = [{ id: null as string | null, title: 'All projects' }, ...projects]
    .filter((o) => o.title.toLowerCase().includes(query.trim().toLowerCase()))
  const label = projects.find((p) => p.id === value)?.title ?? 'All projects'

  const show = () => { setQuery(''); setActive(0); setOpen(true) }
  const close = (refocus: boolean) => { setOpen(false); if (refocus) button.current?.focus() }
  const choose = (id: string | null) => { onChange(id); close(true) }

  // "/" and "P" open the menu from anywhere in the window.
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || typing(e.target)) return
      if (e.key === '/' || e.key === 'p' || e.key === 'P') {
        e.preventDefault()
        show()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [])

  useEffect(() => {
    if (!open) return
    search.current?.focus()
    const onDown = (e: MouseEvent) => { if (!root.current?.contains(e.target as Node)) close(false) }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [open])

  const onSearchKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') { e.preventDefault(); close(true) }
    else if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(a + 1, options.length - 1)) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)) }
    else if (e.key === 'Enter' && options[active]) { e.preventDefault(); choose(options[active].id) }
  }

  return (
    <div className="filter" ref={root}>
      <button
        ref={button} type="button" className="bt" aria-haspopup="listbox" aria-expanded={open}
        onClick={() => (open ? close(false) : show())}
      >
        <Icon name="filter" />{label}<Icon name="chevron-down" />
      </button>
      {open && (
        <div className="menu">
          <div className="menu-search">
            <Icon name="search" />
            <input
              ref={search} value={query} placeholder="Find a project" aria-label="Find a project"
              onChange={(e) => { setQuery(e.target.value); setActive(0) }} onKeyDown={onSearchKey}
            />
          </div>
          <div role="listbox" aria-label="Projects">
            {options.map((o, i) => (
              <button
                key={o.id ?? 'all'} type="button" role="option" aria-selected={o.id === value}
                className={i === active ? 'menu-item active' : 'menu-item'}
                onMouseEnter={() => setActive(i)} onClick={() => choose(o.id)}
              >
                <span className="tick">{o.id === value && <Icon name="check" />}</span>
                <span className="grow">{o.title}</span>
              </button>
            ))}
            {options.length === 0 && <div className="menu-empty">No project matches</div>}
          </div>
        </div>
      )}
    </div>
  )
}

const KEYS: { keys: string[]; what: string }[] = [
  { keys: ['J', 'K'], what: 'Next and previous card' },
  { keys: ['[', ']'], what: 'Another day, or the arrow keys' },
  { keys: ['E'], what: 'Expand or collapse' },
  { keys: ['/'], what: 'Find a project' },
  { keys: ['Esc'], what: 'Back to today, then close' },
]

/** The gear: Settings, the keys worth knowing, and Quit. */
function SettingsMenu({ onOpenSettings, onQuit }: { onOpenSettings(): void; onQuit?(): void }) {
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const gear = useRef<HTMLButtonElement>(null)
  const first = useRef<HTMLButtonElement>(null)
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
        <div className="menu" onKeyDown={onKey}>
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
  filterProjectId: string | null
  onFilter(id: string | null): void
  doneWindowDays: number
  /** The theme setting, not the theme in effect: System shows as its own mode. */
  theme: ThemeSetting
  onCycleTheme(): void
  onOpenSettings(): void
  /** Quit Dayline, offered in the settings menu. */
  onQuit?(): void
  lastUpdated: string | null
  onRefresh(): void
  notice: ReadyNotice | null
  onSignIn(): void
  view: 'board' | 'table'
  onView(view: 'board' | 'table'): void
  /** Receives the element where the active view puts its own tools (the table's Columns menu). */
  toolsSlot?: (el: HTMLElement | null) => void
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

function ViewSwitch({ view, onView }: { view: 'board' | 'table'; onView(view: 'board' | 'table'): void }) {
  return (
    <div className="seg" role="group" aria-label="View">
      <button type="button" aria-pressed={view === 'board'} onClick={() => onView('board')}>
        <Icon name="project" size={12} />Board
      </button>
      <button type="button" aria-pressed={view === 'table'} onClick={() => onView('table')}>
        <Icon name="table" size={12} />Table
      </button>
    </div>
  )
}

export function Header(props: HeaderProps) {
  const { mode, projects, filterProjectId, notice, lastUpdated } = props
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
          <div className="brand"><Icon name="issue-tracks" size={16} />Dayline</div>
          <span className="brand-rule" aria-hidden="true" />
          <h1 className="h1">{greeting(today)}</h1>
          <span className="hdate">{longDate(today)}</span>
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
        <div className="hd-bar">
          <ViewSwitch view={props.view} onView={props.onView} />
          <ProjectFilter projects={projects} value={filterProjectId} onChange={props.onFilter} />
          <span className="slot" ref={props.toolsSlot} />
          {lastUpdated && (
            <button type="button" className="upd" onClick={props.onRefresh} title="Refresh now">
              <Icon name="sync" size={12} />{updatedText(lastUpdated, now)}
            </button>
          )}
        </div>
      </header>
      <DayBanner
        day={browse.day} today={browse.bounds.today} loading={browse.loading} failed={browse.failed}
        onRetry={browse.onRetry} onBack={() => browse.onSelect(null)}
      />
      {notice && (
        <div className={notice.kind === 'offline' ? 'notice' : 'notice bad'} role="status">
          <Icon name={notice.kind === 'offline' ? 'cloud-offline' : 'alert'} />
          <span className="msg">{noticeText(notice)}</span>
          {notice.kind === 'auth' && <button type="button" className="bt" onClick={props.onSignIn}>Sign in</button>}
        </div>
      )}
    </>
  )
}
