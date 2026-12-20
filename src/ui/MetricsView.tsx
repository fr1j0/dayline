import { useEffect, useId, useMemo, type CSSProperties, type ReactNode } from 'react'
import { weekMetrics, type MetricsDay, type WeekMetrics } from '../rules/metrics'
import { clockTime } from '../rules/time'
import type { Week } from '../state/useMyWork'
import type { ReadyNotice } from '../state/viewState'
import { Icon, type OcticonName } from './Icon'
import { MetricsChart } from './MetricsChart'
import { weekRange } from './Standup'

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
const SINCE = new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })
const dateOf = (ymd: string) => { const [y, m, d] = ymd.split('-').map(Number); return new Date(y, m - 1, d) }

type Tone = 'ok' | 'ac' | 'due'

/** A headline number, its title in a tinted badge, what it is made of, and the week drawn small under it. */
function Tile({ title, n, sub, icon, tone, children }: {
  title: string; n: number; sub: string; icon: OcticonName; tone: Tone; children?: ReactNode
}) {
  const id = useId()
  return (
    <section className="mt-tile" role="group" aria-labelledby={id}>
      <h2 id={id} className="mt-t"><span className={`mt-badge ${tone}`}><Icon name={icon} size={14} /></span>{title}</h2>
      <span className="mt-n">{n}</span>
      <span className="mt-sub">{sub}</span>
      {children}
    </section>
  )
}

/** The week's days as small bars, for a tile; the chart below has the numbers. */
function Spark({ days, value }: { days: MetricsDay[]; value: 'finished' | 'reviews' }) {
  const max = Math.max(1, ...days.map((d) => d[value]))
  return (
    <span className="mt-spark" aria-hidden="true">
      {days.map((d) => (
        <i
          key={d.date} className={[d.weekend && 'wknd', d.today && 'today', d.future && 'future'].filter(Boolean).join(' ') || undefined}
          style={{ '--h': `${(d[value] / max) * 100}%` } as CSSProperties}
        />
      ))}
    </span>
  )
}

/** Two parts of a whole, side by side: the first in the accent, or the tone given. */
function Share({ a, b, tone = 'ac' }: { a: number; b: number; tone?: Tone }) {
  return (
    <span className={`mt-share ${tone}`} aria-hidden="true">
      <i style={{ flexGrow: a }} /><i style={{ flexGrow: b }} />
    </span>
  )
}

/** What you finished by kind: one split bar, each kind named under it with its count. */
function Kinds({ m }: { m: WeekMetrics }) {
  const kinds = [
    { name: 'Pull requests merged', n: m.kinds.pulls, tone: 'p1' },
    { name: 'Bugs fixed', n: m.kinds.bugs, tone: 'p0' },
    { name: 'Tasks closed', n: m.kinds.tasks, tone: 'p3' },
  ]
  return (
    <Card title="Kind of work" aside={<span className="mt-aside">{m.finished.total} finished</span>}>
      {m.finished.total === 0
        ? <p className="mt-none">Nothing finished yet</p>
        : (
          <>
            <div className="mt-kbar" aria-hidden="true">
              {kinds.filter((k) => k.n > 0).map((k) => <i key={k.name} className={k.tone} style={{ flexGrow: k.n }} />)}
            </div>
            <ul className="mt-klist">
              {kinds.map((k) => <li key={k.name}><i className={`mt-key ${k.tone}`} aria-hidden="true" />{k.name}<b>{k.n}</b></li>)}
            </ul>
          </>
        )}
    </Card>
  )
}

/** The people whose pull requests you reviewed, most reviews first, each with a meter against the most. */
function ReviewedFor({ m }: { m: WeekMetrics }) {
  const most = m.reviewedFor[0]?.reviews ?? 1
  return (
    <Card
      title="You reviewed for"
      aside={<span className="mt-aside">{count(m.reviews.total, 'review')} · {count(m.teammates, 'person', 'people')}</span>}
    >
      {m.reviewedFor.length === 0
        ? <p className="mt-none">No reviews yet</p>
        : (
          <>
            <ul className="mt-people">
              {m.reviewedFor.map((p) => (
                <li key={p.person.login}>
                  <img className="av" src={p.person.avatarUrl} alt="" width={20} height={20} referrerPolicy="no-referrer" />
                  <span className="mt-who">{p.person.login}</span>
                  <span className="mt-meter" aria-hidden="true"><i style={{ width: `${(p.reviews / most) * 100}%` }} /></span>
                  <b>{p.reviews}</b>
                </li>
              ))}
            </ul>
            {m.otherTeammates > 0 && <p className="mt-more">and {count(m.otherTeammates, 'other person', 'others')}</p>}
          </>
        )}
    </Card>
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

type Part = { label: string; n: number; tone: string }
/** One way of splitting your open pull requests: a bar of its parts, then their counts. Parts with none are left out. */
function Split({ title, parts }: { title: string; parts: Part[] }) {
  const id = useId()
  const some = parts.filter((p) => p.n > 0)
  return (
    <div className="mt-split" role="group" aria-labelledby={id}>
      <span id={id} className="mt-split-t">{title}</span>
      <span className="mt-split-bar" aria-hidden="true">
        {some.map((p) => <i key={p.label} className={p.tone} style={{ flexGrow: p.n }} />)}
      </span>
      <ul className="mt-legend">
        {some.map((p) => <li key={p.label}><i className={p.tone} aria-hidden="true" />{p.n} {p.label}</li>)}
      </ul>
    </div>
  )
}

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
                <Tile title="Finished" icon="check-circle" tone="ok" n={m.finished.total} sub={`${count(m.finished.pulls, 'pull request')} merged · ${count(m.finished.issues, 'issue')} closed`}>
                  <Spark days={m.days} value="finished" />
                </Tile>
                <Tile title="Reviews given" icon="eye" tone="ac" n={m.reviews.total} sub={`on ${count(m.reviews.pulls, 'pull request')}`}>
                  <Spark days={m.days} value="reviews" />
                </Tile>
                <Tile title="Open on you" icon="issue-opened" tone="ac" n={m.open.total} sub={`${count(m.open.pulls, 'pull request')} · ${count(m.open.issues, 'issue')}`}>
                  <Share a={m.open.pulls} b={m.open.issues} />
                </Tile>
                <Tile title="Untouched for a week" icon="alert" tone="due" n={m.untouched} sub={`of ${m.open.total} open, no change in 7+ days`}>
                  <Share a={m.untouched} b={m.open.total - m.untouched} tone="due" />
                </Tile>
              </div>
              <div className="mt-charts">
                <MetricsChart title="Finished per day" days={m.days} value="finished" noun={() => 'finished'} hiddenWeekend={m.hiddenWeekend.finished} />
                <MetricsChart
                  title="Reviews given per day" days={m.days} value="reviews" noun={(n) => (n === 1 ? 'review' : 'reviews')}
                  hiddenWeekend={m.hiddenWeekend.reviews}
                />
              </div>
              <div className="mt-pair">
                <Card title="Where it went" aside={<span className="mt-aside">this week, by repository</span>}>
                  {m.repos.length === 0
                    ? <p className="mt-none">Nothing finished yet</p>
                    : (
                      <table className="mt-table">
                        <thead><tr><th scope="col">Repository</th><th scope="col">PRs merged</th><th scope="col">Issues closed</th><th scope="col">Total</th></tr></thead>
                        <tbody>
                          {m.repos.map((r) => (
                            <tr key={r.name}>
                              <td>{r.name}</td><td>{r.pulls}</td><td>{r.issues}</td>
                              <td>
                                <span className="mt-total">
                                  <span className="mt-meter" aria-hidden="true"><i style={{ width: `${(r.count / m.repos[0].count) * 100}%` }} /></span>
                                  <b>{r.count}</b>
                                </span>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  {m.otherRepos > 0 && <p className="mt-more">{m.otherRepos} in other repositories</p>}
                </Card>
                <Card title="Your open pull requests" aside={<span className="mt-aside">{m.openPulls.total}</span>}>
                  {m.openPulls.total === 0
                    ? <p className="mt-none">None open</p>
                    : (
                      <>
                        <Split
                          title="Checks" parts={[
                            { label: 'failing', n: m.openPulls.failing, tone: 'bad' },
                            { label: 'passing', n: m.openPulls.passing, tone: 'ok' },
                            { label: 'running', n: m.openPulls.running, tone: 'due' },
                          ]}
                        />
                        <Split
                          title="Review" parts={[
                            { label: 'changes requested', n: m.openPulls.changesRequested, tone: 'due' },
                            { label: 'approved', n: m.openPulls.approved, tone: 'ok' },
                            { label: 'waiting', n: m.openPulls.waiting, tone: 'mt' },
                            { label: 'draft', n: m.openPulls.draft, tone: 'fa' },
                          ]}
                        />
                      </>
                    )}
                </Card>
              </div>
              <div className="mt-duo">
                <Kinds m={m} />
                <ReviewedFor m={m} />
              </div>
            </>
          )}
      </div>
      {/* The page's footer, as the board's: where the numbers come from, and Retry when the earlier days failed. */}
      <footer className="mt-foot">
        <span>
          From what Dayline has loaded, since {m ? SINCE.format(dateOf(m.weekStart)) : 'the start of the week'}
          {notice?.kind === 'offline' ? `, as of ${clockTime(notice.since)}` : ''}.
          {week.failed && <> Couldn't load the week's earlier days.</>}
        </span>
        {week.failed && <button type="button" className="mt-retry" onClick={() => load()}>Retry</button>}
      </footer>
    </main>
  )
}
