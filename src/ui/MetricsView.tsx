import { useEffect, useId, useMemo, type ReactNode } from 'react'
import { weekMetrics, type WeekMetrics } from '../rules/metrics'
import { clockTime } from '../rules/time'
import type { Week } from '../state/useMyWork'
import type { ReadyNotice } from '../state/viewState'
import { Icon, type OcticonName } from './Icon'
import { MetricsChart } from './MetricsChart'
import { weekRange } from './Standup'

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
const SINCE = new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })
const dateOf = (ymd: string) => { const [y, m, d] = ymd.split('-').map(Number); return new Date(y, m - 1, d) }

/** A headline number, its title and what it is made of. */
function Tile({ title, n, sub, icon }: { title: string; n: number; sub: string; icon?: ReactNode }) {
  const id = useId()
  return (
    <section className="mt-tile" role="group" aria-labelledby={id}>
      <h2 id={id} className="mt-t">{icon}{title}</h2>
      <span className="mt-n">{n}</span>
      <span className="mt-sub">{sub}</span>
    </section>
  )
}

function Card({ title, aside, children }: { title: string; aside?: ReactNode; children: ReactNode }) {
  const id = useId()
  return (
    <section className="mt-card" aria-labelledby={id}>
      <div className="mt-card-h"><h3 id={id}>{title}</h3>{aside}</div>
      {children}
    </section>
  )
}

const PULL_ROWS: { key: keyof Omit<WeekMetrics['openPulls'], 'total'>; label: string; icon: OcticonName; tone: string }[] = [
  { key: 'failing', label: 'Checks failing', icon: 'x-circle', tone: 's-bad' },
  { key: 'passing', label: 'Checks passing', icon: 'check-circle', tone: 's-ok' },
  { key: 'running', label: 'Checks running', icon: 'dot-fill', tone: 's-due' },
  { key: 'changesRequested', label: 'Changes requested', icon: 'alert', tone: 's-due' },
  { key: 'waiting', label: 'Waiting for review', icon: 'clock', tone: 's-mt' },
  { key: 'draft', label: 'Draft', icon: 'git-pull-request-draft', tone: 's-mt' },
]

/**
 * Your week, counted: the expanded window's second page, from the footer beside Standup. It takes the whole window,
 * as Settings does; Esc or the back arrow returns to the board. It counts the way Standup does (issues assigned to
 * you, pull requests you opened) from the week Standup reads, and asks GitHub for nothing new.
 */
export function MetricsView({ week, now, notice, onClose }: {
  week: Week; now: Date; notice: ReadyNotice | null; onClose(): void
}) {
  const { load } = week
  useEffect(() => { load() }, [load])
  useEffect(() => {
    // Esc goes back to the board, marked handled, so the app's own Esc (hide the window) skips it.
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return
      e.preventDefault()
      onClose()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])

  const m = useMemo(() => (week.data ? weekMetrics(week.data, now) : null), [week.data, now])
  const ready = m !== null && !week.loading

  return (
    <main className="metrics">
      <div className="mt-head">
        <button type="button" className="st-back" aria-label="Back to board" aria-keyshortcuts="Escape" onClick={onClose}>
          <Icon name="arrow-left" />
        </button>
        <h1 className="h1" data-anchor="metrics-title">This week</h1>
        {m && <span className="mt-range">{weekRange(m.weekStart, m.today)}</span>}
        {ready && m.quiet && <span className="mt-quiet">A quiet week so far</span>}
        <kbd aria-hidden="true">Esc</kbd>
      </div>
      <div className="mt-scroll">
        {!ready
          ? (
            <div className="mt-bones" role="status" aria-label="Loading your week">
              {['tiles', 'charts', 'lists'].map((k) => <i key={k} className={`sk-line mt-bone-${k}`} aria-hidden="true" />)}
            </div>
          )
          : (
            <>
              <div className="mt-tiles">
                <Tile title="Finished" icon={<Icon name="check-circle" size={14} />} n={m.finished.total} sub={`${count(m.finished.pulls, 'pull request')} merged · ${count(m.finished.issues, 'issue')} closed`} />
                <Tile title="Reviews given" icon={<Icon name="eye" size={14} />} n={m.reviews.total} sub={`on ${count(m.reviews.pulls, 'pull request')}`} />
                <Tile title="Open on you" icon={<Icon name="issue-opened" size={14} />} n={m.open.total} sub={`${count(m.open.pulls, 'pull request')} · ${count(m.open.issues, 'issue')}`} />
                <Tile
                  title="Untouched for a week" n={m.untouched} sub="open, no change in 7+ days"
                  icon={<Icon name="alert" size={14} className="s-due" />}
                />
              </div>
              <div className="mt-cards">
                <MetricsChart title="Finished per day" days={m.days} value="finished" noun={() => 'finished'} hiddenWeekend={m.hiddenWeekend.finished} />
                <MetricsChart
                  title="Reviews given per day" days={m.days} value="reviews" noun={(n) => (n === 1 ? 'review' : 'reviews')}
                  hiddenWeekend={m.hiddenWeekend.reviews}
                />
                <Card title="Your open pull requests" aside={<span className="mt-aside">{m.openPulls.total}</span>}>
                  {m.openPulls.total === 0
                    ? <p className="mt-none">None open</p>
                    : (
                      <ul className="mt-rows">
                        {PULL_ROWS.filter((r) => m.openPulls[r.key] > 0).map((r) => (
                          <li key={r.key}>
                            <Icon name={r.icon} size={14} className={r.tone} />
                            <span className="mt-row-l">{r.label}</span>
                            <span className="mt-row-n">{m.openPulls[r.key]}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                </Card>
                <Card title="Where it went" aside={<span className="mt-aside">finished, by repository</span>}>
                  {m.repos.length === 0
                    ? <p className="mt-none">Nothing finished yet</p>
                    : (
                      <ul className="mt-rows">
                        {m.repos.map((r) => (
                          <li key={r.name}>
                            <span className="mt-row-l">{r.name}</span>
                            <span className="mt-meter" aria-hidden="true"><i style={{ width: `${(r.count / m.repos[0].count) * 100}%` }} /></span>
                            <span className="mt-row-n">{r.count}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  {m.otherRepos > 0 && <p className="mt-more">{m.otherRepos} in other repositories</p>}
                </Card>
              </div>
            </>
          )}
        <p className="mt-foot">
          <Icon name="history" size={12} />
          <span>
            From what Dayline has loaded, since {m ? SINCE.format(dateOf(m.weekStart)) : 'the start of the week'}
            {notice?.kind === 'offline' ? `, as of ${clockTime(notice.since)}` : ''}.
            {week.failed && <> Couldn't load the week's earlier days.</>}
          </span>
          {week.failed && <button type="button" className="mt-retry" onClick={() => load()}>Retry</button>}
        </p>
      </div>
    </main>
  )
}
