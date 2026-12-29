import type { LoginItemControl } from '../../state/useLoginItem'
import type { UpdatesControl } from '../../state/useUpdates'
import { useEffect, useState } from 'react'
import type { Lane, MineSettings, ProjectMeta, StatusMappings, WeekStart } from '../../domain/types'
import { guessLane, laneUnsure } from '../../rules/statusMap'
import type { NotifyEvery, Settings } from '../../state/settings'
import { Icon, type OcticonName } from '../Icon'
import { Segmented } from '../Segmented'
import { useScrollFade } from '../useScrollFade'
import { useEscape } from '../escape'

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
  { key: 'reviewRequested', label: 'Someone requests my review' },
  { key: 'reviewed', label: 'My pull request is approved or needs changes' },
  { key: 'checksFailed', label: 'Checks fail on my work' },
  { key: 'overdue', label: 'My work becomes overdue' },
]
const NOTIFY_EVERY: { value: NotifyEvery; name: string }[] = [
  { value: 'refresh', name: 'Every refresh' }, { value: 'hour', name: 'Hourly' }, { value: 'fourHours', name: 'Every 4 hours' },
]
/** The week bar, "this week" and Standup follow it; the weekend is Saturday and Sunday either way. */
const WEEK_STARTS: { value: WeekStart; name: string }[] = [{ value: 'monday', name: 'Monday' }, { value: 'sunday', name: 'Sunday' }]
const THEMES: { value: Settings['theme']; name: string; icon: OcticonName }[] = [
  { value: 'system', name: 'System', icon: 'device-desktop' },
  { value: 'light', name: 'Daylight', icon: 'sun' },
  { value: 'dark', name: 'Night shift', icon: 'moon' },
]
const LANE_CLASS: Record<Lane, string> = { next: 'l-next', progress: 'l-doing', done: 'l-done' }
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
    <span className="st-step">
      <button type="button" className="st-sb" aria-label="Fewer days" disabled={value <= MIN_DAYS} onClick={() => onChange(value - 1)}>
        <Icon name="dash" />
      </button>
      <input
        id="done-days" className="st-num" type="number" min={MIN_DAYS} max={MAX_DAYS} step={1} value={draft}
        aria-label="Done covers the last N days"
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => { if (e.key === 'Enter') commit() }}
      />
      <span className="st-unit" aria-hidden="true">days</span>
      <button type="button" className="st-sb" aria-label="More days" disabled={value >= MAX_DAYS} onClick={() => onChange(value + 1)}>
        <Icon name="plus" />
      </button>
    </span>
  )
}

/** An on/off setting: its label, then the app's switch at the row's end. */
function Switch({ label, checked, disabled, sub, onChange }: {
  label: string; checked: boolean; disabled?: boolean; sub?: boolean; onChange(on: boolean): void
}) {
  return (
    <label className={sub ? 'st-row sub' : 'st-row'}>
      <span className="st-l">{label}</span>
      <input type="checkbox" role="switch" className="st-sw" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
    </label>
  )
}

/** The last check's result, in words; nothing before the first or while one runs. */
function checkResult(u: UpdatesControl): string {
  if (u.last === 'latest') return "You're on the latest version"
  if (u.last === 'failed') return "Couldn't check for updates"
  if (u.last === 'available') return u.offer ? `${u.offer.version} is available` : ''
  return ''
}

export interface SettingsViewProps {
  settings: Settings
  projects: ProjectMeta[]
  onChange(s: Settings): void
  onSignOut(): Promise<void>
  onClose(): void
  /** Quit Dayline: Settings' last row, as the gear opens Settings directly. */
  onQuit(): void
  /** New versions of Dayline: the App section, shown when given. */
  updates?: UpdatesControl
  /** Opening Dayline at login: the App section's first row, when given. */
  login?: LoginItemControl
}

export function SettingsView({ settings, projects, onChange, onSignOut, onClose, onQuit, updates, login }: SettingsViewProps) {
  const setNotify = (patch: Partial<Settings['notify']>) => onChange({ ...settings, notify: { ...settings.notify, ...patch } })
  useEscape('page', true, onClose)

  const fade = useScrollFade<HTMLDivElement>()
  const [signOutError, setSignOutError] = useState(false)
  const signOut = () => {
    setSignOutError(false)
    onSignOut().catch(() => setSignOutError(true))
  }

  // Only fields with options to map: a field with none has nothing to choose, and names nothing.
  const mapped = projects
    .map((p) => ({ ...p, statusFields: p.statusFields.filter((f) => f.options.length > 0) }))
    .filter((p) => p.statusFields.length > 0)
  const setMine = (key: keyof MineSettings, on: boolean) => onChange({ ...settings, mine: { ...settings.mine, [key]: on } })

  return (
    <main className="settings">
      {/* The header stays put; only the sections scroll. */}
      <div className="st-head">
        <div className="st-col st-title">
          <button type="button" className="st-back" aria-label="Back to board" aria-keyshortcuts="Escape" onClick={onClose}><Icon name="arrow-left" /></button>
          <h1 className="h1">Settings</h1>
          <kbd aria-hidden="true">Esc</kbd>
        </div>
      </div>
      <div className="st-scroll" ref={fade}>
        <div className="st-col">

          <section className="st-sec" role="group" aria-labelledby="st-mine">
            <h2 id="st-mine">What counts as mine</h2>
            {MINE.map(({ key, label, sub }) => (
              <Switch
                key={key} label={label} sub={sub} checked={settings.mine[key]} disabled={sub && !settings.mine.reviews}
                onChange={(on) => setMine(key, on)}
              />
            ))}
          </section>

          <section className="st-sec" aria-labelledby="st-lanes">
            <h2 id="st-lanes">Lanes</h2>
            <p className="st-hint">Which lane each project status goes to. Dayline guesses until you choose.</p>
            {mapped.length === 0 && <p className="st-hint">No projects yet. They appear after the first refresh.</p>}
            {mapped.map((p, pi) => (
              <div key={p.id} className="st-project" role="group" aria-labelledby={`st-p${pi}`}>
                <h3 className="st-ph" id={`st-p${pi}`}><span className={`pm c${p.colorIndex % 6}`} aria-hidden="true" />{p.title}</h3>
                {p.statusFields.map((f, fi) => (
                  <div key={f.id} className="st-fieldset">
                    {p.statusFields.length > 1 && <div className="st-field">{f.name}</div>}
                    {f.options.map((option, oi) => (
                      <div key={option} className="st-row">
                        <span className="pl st-opt">{option}</span>
                        {laneUnsure(settings.statusMappings, p.id, f.name, option) && (
                          <span className="st-unsure">
                            Not sure
                            <button
                              type="button" className="st-keep" aria-label={`Keep ${LANES[0].name} for ${option}`}
                              onClick={(e) => {
                                // The button goes away: the keyboard goes on from the lane it keeps.
                                e.currentTarget.closest('.st-row')?.querySelector<HTMLInputElement>('input:checked')?.focus()
                                onChange({ ...settings, statusMappings: withLane(settings.statusMappings, p.id, f.name, option, 'next') })
                              }}
                            >
                              Keep Next
                            </button>
                          </span>
                        )}
                        <Segmented
                          name={`lane-${pi}-${fi}-${oi}`} label={`${f.name}: ${option}`}
                          options={LANES.map((l) => ({ ...l, tone: LANE_CLASS[l.value] }))}
                          value={laneOf(settings.statusMappings, p.id, f.name, option)}
                          onChange={(lane) => onChange({ ...settings, statusMappings: withLane(settings.statusMappings, p.id, f.name, option, lane) })}
                        />
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            ))}
          </section>

          <section className="st-sec" aria-labelledby="st-done">
            <h2 id="st-done">Done</h2>
            <div className="st-row">
              <label htmlFor="done-days" className="st-l">Without a sprint, Done covers the last</label>
              <DaysInput value={settings.doneWindowDays} onChange={(n) => onChange({ ...settings, doneWindowDays: n })} />
            </div>
          </section>

          <section className="st-sec" role="group" aria-labelledby="st-notify">
            <h2 id="st-notify">Notifications</h2>
            <Switch label="Send notifications" checked={settings.notify.on} onChange={(on) => setNotify({ on })} />
            {settings.notify.on && (
              <>
                {NOTIFY.map(({ key, label }) => (
                  <Switch
                    key={key} label={label} sub checked={settings.notifications[key]}
                    onChange={(on) => onChange({ ...settings, notifications: { ...settings.notifications, [key]: on } })}
                  />
                ))}
                <div className="st-row">
                  <span className="st-l" aria-hidden="true">How often, at most</span>
                  <Segmented name="notifyEvery" label="How often, at most" options={NOTIFY_EVERY} value={settings.notify.every} onChange={(every) => setNotify({ every })} />
                </div>
                <Switch label="Also while I’m using Dayline" checked={settings.notify.whileOpen} onChange={(whileOpen) => setNotify({ whileOpen })} />
              </>
            )}
          </section>

          <section className="st-sec" aria-labelledby="st-look">
            <h2 id="st-look">Appearance</h2>
            <div className="st-row">
              <span className="st-l" aria-hidden="true">Theme</span>
              <Segmented name="theme" label="Theme" options={THEMES} value={settings.theme} onChange={(theme) => onChange({ ...settings, theme })} />
            </div>
            <div className="st-row">
              <span className="st-l" aria-hidden="true">Week starts on</span>
              <Segmented
                name="weekStart" label="Week starts on" options={WEEK_STARTS} value={settings.weekStart}
                onChange={(weekStart) => onChange({ ...settings, weekStart })}
              />
            </div>
            <Switch label="Show weekends" checked={settings.showWeekends} onChange={(showWeekends) => onChange({ ...settings, showWeekends })} />
            <Switch label="Artwork under folded groups" checked={settings.artworks} onChange={(artworks) => onChange({ ...settings, artworks })} />
          </section>

          {updates && (
            <section className="st-sec" aria-labelledby="st-app">
              <h2 id="st-app">App</h2>
              {login && <Switch label="Open Dayline at login" checked={login.on === true} disabled={login.on === null} onChange={login.set} />}
              {login?.failed && <p className="st-err" role="alert"><Icon name="alert" />Couldn't change this. Try again.</p>}
              <Switch
                label="Check for updates automatically" checked={settings.updates.auto}
                onChange={(auto) => onChange({ ...settings, updates: { ...settings.updates, auto } })}
              />
              <div className="st-row">
                <span className="st-hint" aria-live="polite">{checkResult(updates)}</span>
                <button type="button" className="bt" disabled={updates.last === 'checking'} onClick={updates.checkNow}>Check now</button>
              </div>
            </section>
          )}

          <section className="st-sec" aria-labelledby="st-account">
            <h2 id="st-account">Account</h2>
            <div className="st-row">
              <span className="st-hint">Signing out removes the token from your Mac's Keychain.</span>
              <button type="button" className="bt" onClick={signOut}><Icon name="sign-out" />Sign out</button>
            </div>
            {signOutError && <p className="st-err" role="alert"><Icon name="alert" />Could not sign out. Try again.</p>}
            <div className="st-row">
              <span className="st-hint">Closes Dayline and takes it off the menu bar.</span>
              <button type="button" className="bt" aria-keyshortcuts="Meta+Q" onClick={onQuit}>Quit Dayline <kbd aria-hidden="true">⌘Q</kbd></button>
            </div>
          </section>
        </div>
      </div>
    </main>
  )
}
