import { useEffect, useState } from 'react'
import type { Lane, MineSettings, ProjectMeta, StatusMappings } from '../../domain/types'
import { guessLane } from '../../rules/statusMap'
import type { Settings } from '../../state/settings'
import { Icon } from '../Icon'
import { useScrollFade } from '../useScrollFade'

const LANES: { value: Lane; name: string }[] = [
  { value: 'next', name: 'Next' }, { value: 'progress', name: 'In progress' }, { value: 'done', name: 'Done' },
]
const MINE: { key: keyof MineSettings; label: string; sub?: boolean }[] = [
  { key: 'assigned', label: 'Assigned to me' },
  { key: 'reviews', label: 'Pull requests waiting for my review' },
  { key: 'teamReviews', label: 'Include review requests to my teams', sub: true },
  { key: 'created', label: 'Created by me' },
  { key: 'mentions', label: 'Mentions me' },
]
const NOTIFY: { key: keyof Settings['notifications']; label: string }[] = [
  { key: 'checksFailed', label: 'Checks fail on my work' },
  { key: 'reviewRequested', label: 'Someone requests my review' },
  { key: 'overdue', label: 'My work becomes overdue' },
]
const MIN_DAYS = 1
const MAX_DAYS = 30

function laneOf(m: StatusMappings, projectId: string, field: string, option: string): Lane {
  return m[projectId]?.[field]?.[option] ?? guessLane(option)
}

function withLane(m: StatusMappings, projectId: string, field: string, option: string, lane: Lane): StatusMappings {
  const fields = m[projectId] ?? {}
  return { ...m, [projectId]: { ...fields, [field]: { ...fields[field], [option]: lane } } }
}

/** Keeps what the user is typing; a whole number from 1 to 30 is saved on blur or Enter, anything else reverts. */
function DaysInput({ value, onChange }: { value: number; onChange(days: number): void }) {
  const [draft, setDraft] = useState(String(value))
  useEffect(() => setDraft(String(value)), [value])
  const commit = () => {
    const n = Number(draft)
    if (draft.trim() !== '' && Number.isInteger(n) && n >= MIN_DAYS && n <= MAX_DAYS) {
      if (n !== value) onChange(n)
    } else {
      setDraft(String(value))
    }
  }
  return (
    <input
      id="done-days" className="st-num" type="number" min={MIN_DAYS} max={MAX_DAYS} step={1} value={draft}
      aria-label="Done covers the last N days"
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => { if (e.key === 'Enter') commit() }}
    />
  )
}

export interface SettingsViewProps {
  settings: Settings
  projects: ProjectMeta[]
  onChange(s: Settings): void
  onSignOut(): Promise<void>
  onClose(): void
}

export function SettingsView({ settings, projects, onChange, onSignOut, onClose }: SettingsViewProps) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !e.defaultPrevented) onClose() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])

  const fade = useScrollFade<HTMLDivElement>()
  const [signOutError, setSignOutError] = useState(false)
  const signOut = () => {
    setSignOutError(false)
    onSignOut().catch(() => setSignOutError(true))
  }

  const mapped = projects.filter((p) => p.statusFields.length > 0)
  const setMine = (key: keyof MineSettings, on: boolean) => onChange({ ...settings, mine: { ...settings.mine, [key]: on } })

  return (
    <main className="settings">
      {/* The header stays put; only the sections scroll. */}
      <div className="st-head">
        <div className="st-col">
          <button type="button" className="bt st-back" onClick={onClose}>
            <Icon name="arrow-left" />Back to board<kbd aria-hidden="true">esc</kbd>
          </button>
          <h1 className="h1">Settings</h1>
        </div>
      </div>
      <div className="st-scroll" ref={fade}>
        <div className="st-col">

          <fieldset className="st-sec">
            <legend>What counts as mine</legend>
            {MINE.map(({ key, label, sub }) => (
              <label key={key} className={sub ? 'st-check sub' : 'st-check'}>
                <input
                  type="checkbox" checked={settings.mine[key]} disabled={sub && !settings.mine.reviews}
                  onChange={(e) => setMine(key, e.target.checked)}
                />
                {label}
              </label>
            ))}
          </fieldset>

          <section className="st-sec" aria-labelledby="st-lanes">
            <h2 id="st-lanes">Lanes</h2>
            <p className="st-hint">Which lane each project status goes to. Dayline guesses until you choose.</p>
            {mapped.length === 0 && <p className="st-hint">No projects yet. They appear after the first refresh.</p>}
            {mapped.map((p, pi) => (
              <fieldset key={p.id} className="st-project">
                <legend>{p.title}</legend>
                {p.statusFields.map((f, fi) => f.options.map((option, oi) => {
                  // Option names can hold spaces and symbols; positions make a valid id.
                  const id = `lane-${pi}-${fi}-${oi}`
                  return (
                    <div key={id} className="st-map">
                      <label htmlFor={id}>
                        {p.statusFields.length > 1 && <span className="st-field">{f.name}</span>}
                        {option}
                      </label>
                      <select
                        id={id} className="st-select" aria-label={`${f.name}: ${option}`}
                        value={laneOf(settings.statusMappings, p.id, f.name, option)}
                        onChange={(e) => onChange({
                          ...settings,
                          statusMappings: withLane(settings.statusMappings, p.id, f.name, option, e.target.value as Lane),
                        })}
                      >
                        {LANES.map((l) => <option key={l.value} value={l.value}>{l.name}</option>)}
                      </select>
                    </div>
                  )
                }))}
              </fieldset>
            ))}
          </section>

          <section className="st-sec" aria-labelledby="st-done">
            <h2 id="st-done">Done</h2>
            <div className="st-row">
              <label htmlFor="done-days">Without a sprint, Done covers the last</label>
              <span className="st-days">
                <DaysInput value={settings.doneWindowDays} onChange={(n) => onChange({ ...settings, doneWindowDays: n })} />
                days
              </span>
            </div>
          </section>

          <fieldset className="st-sec">
            <legend>Notifications</legend>
            {NOTIFY.map(({ key, label }) => (
              <label key={key} className="st-check">
                <input
                  type="checkbox" checked={settings.notifications[key]}
                  onChange={(e) => onChange({ ...settings, notifications: { ...settings.notifications, [key]: e.target.checked } })}
                />
                {label}
              </label>
            ))}
          </fieldset>

          <section className="st-sec" aria-labelledby="st-look">
            <h2 id="st-look">Appearance</h2>
            <div className="st-row">
              <label htmlFor="theme">Theme</label>
              <select
                id="theme" className="st-select" value={settings.theme}
                onChange={(e) => onChange({ ...settings, theme: e.target.value as Settings['theme'] })}
              >
                <option value="system">System</option>
                <option value="light">Daylight</option>
                <option value="dark">Night shift</option>
              </select>
            </div>
          </section>

          <section className="st-sec" aria-labelledby="st-account">
            <h2 id="st-account">Account</h2>
            <div className="st-row">
              <span className="st-hint">Signing out removes the token from your Mac's Keychain.</span>
              <button type="button" className="bt" onClick={signOut}><Icon name="sign-out" />Sign out</button>
            </div>
            {signOutError && <p className="st-err" role="alert"><Icon name="alert" />Could not sign out. Try again.</p>}
          </section>
        </div>
      </div>
    </main>
  )
}
