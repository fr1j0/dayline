import { useEffect, useId, useMemo, useState, type CSSProperties, type ReactNode } from 'react'
import { PARTS, type PartName } from '../data/reads'
import type { OpenPull } from '../domain/types'
import {
  engineeringMetrics, formatDuration, nextSort, OPEN_FIRST, REVIEW_FIRST, reviewStage, sortOpenPulls, sortReviews, type Change, type EngineeringMetrics,
  ME, reviewChoices, reviewsFor, TEAM, toggleIn, type OpenColumn, type OpenPullRow, type ReviewColumn, type ReviewRow, type ReviewStage, type Sort, type SortDir,
} from '../rules/engineering'
import { narrowTo, scopeGroups, scopeName, toggleScope, type Scope, type ScopeGroup } from '../rules/scope'
import { clockTime, dateOf, rateLimitText, weekOf } from '../rules/time'
import { useReadProgress } from '../state/readProgress'
import type { MetricsHistoryState } from '../state/useMetricsHistory'
import type { Week } from '../state/useMyWork'
import type { ReadyNotice } from '../state/viewState'
import { CheckMenu } from './CheckMenu'
import { CYCLE_HEIGHT, CycleChart, CycleLegend, cycleCells, type CycleView } from './CycleViews'
import { AGE_HEIGHT, AgeChart, StripSplit, StripWeeks, WEEKS_HEIGHT, WeeksChart, type StripWeek } from './EngineeringCharts'
import { FlowLoading, FlowWaiting, SmallRing } from './FlowWaiting'
import { Icon } from './Icon'
import { PullLink } from './PullLink'
import { ScrollRows } from './ScrollRows'
import { Segmented } from './Segmented'
import { useEscape } from './escape'
import { Marks, useChanges, useMarks, type Shown } from './useChanges'

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const NONE = '—'
const NO_ROWS: ReviewRow[] = []

/** "Mon 14 – Wed 16 Dec"; a month on each side when the week crosses one; one day alone on the first. */
function shortRange(from: Date, to: Date): string {
  const day = (d: Date) => `${WEEKDAYS[d.getDay()]} ${d.getDate()}`
  const end = `${day(to)} ${MONTHS[to.getMonth()]}`
  if (from.toDateString() === to.toDateString()) return end
  return `${day(from)}${from.getMonth() === to.getMonth() ? '' : ` ${MONTHS[from.getMonth()]}`} – ${end}`
}

/** "Mon 09:40" this week; "9 Dec 09:40" before it, where the weekday alone would mislead. */
function when(iso: string, weekStart: Date): string {
  const d = new Date(iso)
  const day = d >= weekStart ? WEEKDAYS[d.getDay()] : `${d.getDate()} ${MONTHS[d.getMonth()]}`
  return `${day} ${clockTime(iso)}`
}

/** "+40%", "−43%", with a real minus sign. */
const signed = (pct: number) => `${pct > 0 ? '+' : pct < 0 ? '−' : ''}${Math.abs(pct)}%`

/** How a measure compares with usual: green when better, amber when worse, grey when the same or too few to tell. */
function Delta({ change }: { change: Change }) {
  if (change.kind === 'none') return null
  if (change.kind === 'few') return <span className="mt-delta few">too few<span className="mt-roomy"> to compare</span></span>
  const tone = change.kind === 'better' ? 'ok' : change.kind === 'worse' ? 'due' : ''
  return (
    <span className={`mt-delta ${tone}`.trim()}>
      {change.pct === null ? 'more than usual' : signed(change.pct)}
      {change.kind !== 'same' && <span className="vh">, {change.kind} than usual</span>}
    </span>
  )
}

/** How far the read is that a panel waits for; null when its numbers are the latest. */
type Ring = number | null
/** `mt-hit` on what changed by itself just now. */
const hit = (changed: boolean) => (changed ? 'mt-hit' : undefined)

/**
 * One measure of the strip: what it is, its definition, the number and its change, a line of context, and its chart.
 * `week`: which week the number is about: one of another week is new, but not compared with the last.
 */
function Cell({ title, definition, value, week = 0, more, scope, ring, badge, chart, children }: {
  title: string; definition: string; value: string; week?: number; more?: Shown; scope: Scope; ring: Ring; badge: ReactNode; chart: ReactNode; children: ReactNode
}) {
  const id = useId()
  const { ref, was, fading } = useChanges<HTMLDivElement>({ value, week, ...more }, scope.join())
  const before = was.has('week') ? null : was.get('value') ?? null
  return (
    <div ref={ref} className={fading ? 'mt-cell mt-fading' : 'mt-cell'} role="group" aria-labelledby={id}>
      <div className="mt-cell-h"><h2 id={id}>{title}{ring !== null && <SmallRing part={ring} />}</h2><span className="mt-def">{definition}</span></div>
      <div className="mt-big"><span className={was.has('value') ? 'mt-n mt-hit' : 'mt-n'}>{value}</span>{badge}{before !== null && before !== NONE && <span className="mt-was">was {before}</span>}</div>
      <p className="mt-ctx"><Marks value={was}>{children}</Marks></p>
      {chart}
    </div>
  )
}

/** The parts of a context line there is something to say for, separated by dots, then `tail`; `otherwise` when there is none. On one line: the last ones that do not fit are left out, whole. */
function context(parts: (ReactNode | null)[], otherwise: string, tail: ReactNode = null): ReactNode {
  const said = parts.filter((p) => p !== null)
  if (said.length === 0) return otherwise
  return <span className="mt-parts">{said.map((p, i) => <span key={i}>{i > 0 && ' · '}{p}</span>)}{tail}</span>
}
const fig = (text: string | number) => <b className="mt-fig">{text}</b>
/** A figure of a context line that is marked when it changes. */
const Fig = ({ name, n }: { name: string; n: number }) => <b className={useMarks().has(name) ? 'mt-fig mt-hit' : 'mt-fig'}>{n}</b>
const time = (ms: number | null) => (ms === null ? NONE : formatDuration(ms))

/** Which week a figure is about: this one once it has a value, else the last one, else none (-1). */
function shownWeek(has: boolean[]): number {
  const now = has.length - 1
  return has[now] ? now : has[now - 1] ? now - 1 : -1
}
const lastWeek = <span className="mt-when">last week</span>
const duration = (ms: number | null): StripWeek => {
  if (ms === null) return { value: 0, full: '–', short: '–' }
  const full = formatDuration(ms)
  return { value: ms, full, short: full.split(' ')[0] }
}

function Strip({ m, scope, ringOf }: { m: EngineeringMetrics; scope: Scope; ringOf(part: PartName): Ring }) {
  const { throughput, cycle, review, wip } = m
  const { weeks } = throughput
  const now = weeks.length - 1
  const totals = weeks.map((w) => w.pulls + w.issues)
  const finishedIn = shownWeek(totals.map((n) => n > 0))
  const mergedIn = shownWeek(cycle.weeks.map((ms) => ms !== null))
  const reviewedIn = shownWeek(review.weeks.map((ms) => ms !== null))
  /** The change belongs to this week's figure; last week's says only whose it is. */
  const badge = (shown: number, change: Change) => (shown === now ? <Delta change={change} /> : shown >= 0 ? lastWeek : null)
  const usual = (ms: number | null) => (ms === null ? null : <>usual {fig(formatDuration(ms))}</>)
  return (
    <section className="mt-panel mt-strip mt-wide" aria-label="This week at a glance">
      <Cell
        scope={scope} ring={ringOf('finished')} week={finishedIn}
        title="Throughput" definition="items done" value={finishedIn < 0 ? NONE : String(totals[finishedIn])}
        badge={badge(finishedIn, throughput.change)}
        chart={<StripWeeks title="Throughput" weeks={weeks} shown={finishedIn} values={totals.map((n) => ({ value: n, full: String(n), short: String(n) }))} />}
      >
        {finishedIn < 0
          ? 'nothing finished yet'
          : finishedIn < now ? <>{fig(0)} so far this week</> : <>usual {fig(throughput.usual ?? 0)} by {m.asOf}</>}
      </Cell>
      <Cell
        scope={scope} ring={ringOf('finished')} week={mergedIn}
        title="PR cycle time" definition="opened → merged" value={time(cycle.weeks[mergedIn] ?? null)} badge={badge(mergedIn, cycle.change)}
        chart={<StripWeeks title="PR cycle time" weeks={weeks} shown={mergedIn} values={cycle.weeks.map(duration)} />}
      >
        {mergedIn >= 0 && mergedIn < now
          ? <><span className="mt-roomy">median · </span>none merged yet this week</>
          : context([cycle.median === null ? null : 'median', usual(cycle.usual), cycle.p90 === null ? null : <>p90 {fig(formatDuration(cycle.p90))}</>], 'nothing merged yet')}
      </Cell>
      <Cell
        scope={scope} ring={ringOf('reviews')} week={reviewedIn} more={{ reviews: review.reviews, pulls: review.pulls }}
        title="Review time" definition="asked → reviewed" value={time(review.weeks[reviewedIn] ?? null)} badge={badge(reviewedIn, review.change)}
        chart={<StripWeeks title="Review time" weeks={weeks} shown={reviewedIn} values={review.weeks.map(duration)} />}
      >
        {reviewedIn >= 0 && reviewedIn < now
          ? <><span className="mt-roomy">median · </span>none reviewed yet this week</>
          : context([
            review.median === null ? null : 'median', usual(review.usual),
            review.reviews === 0 ? null : <><Fig name="reviews" n={review.reviews} /> {review.reviews === 1 ? 'review' : 'reviews'}</>,
          ], 'nothing reviewed yet', review.reviews > 0 && <span className="mt-roomy"> on <Fig name="pulls" n={review.pulls} /> {review.pulls === 1 ? 'PR' : 'PRs'}</span>)}
      </Cell>
      <Cell
        scope={scope} ring={null}
        title="Work in progress" definition="open, on you" value={String(wip.open)}
        badge={wip.stale > 0 && <span className="mt-delta due">{wip.stale} stale</span>}
        chart={wip.open > 0 && <StripSplit active={wip.open - wip.stale} stale={wip.stale} />}
      >
        {wip.oldestMs === null ? 'nothing open' : <>oldest {fig(formatDuration(wip.oldestMs))}</>}
      </Cell>
    </section>
  )
}

/** `count`: how many rows the panel's list has, beside its title; left out when it has none. `more`: the list was cut short, so there are more than that. `tool`: a control at the title line's end. `held`: the height of the chart it keeps room for, drawn or not. `shows`: what in it is marked when it changes by itself; `of`: what the user chose to see. */
function Panel({ title, aside, count = 0, more = false, wide = false, held = null, tool, shows, of, ring, children }: {
  shows: Shown; of: string; ring: Ring; title: string; aside?: ReactNode; count?: number; more?: boolean; wide?: boolean; held?: number | null; tool?: ReactNode; children: ReactNode
}) {
  const id = useId()
  const { ref, was, fading } = useChanges(shows, of)
  return (
    <section ref={ref} className={`mt-panel ${wide ? 'mt-wide' : 'mt-half'}${held === null ? '' : ' mt-held'}${fading ? ' mt-fading' : ''}`} aria-labelledby={id} style={held === null ? undefined : { '--held': `${held}px` } as CSSProperties}>
      <div className="mt-panel-h"><h2 id={id}>{title}</h2>{count > 0 && <span className="mt-count">{count}{more && '+'}</span>}{ring !== null && <span className="mt-by"><SmallRing part={ring} /></span>}{aside && <span className="mt-aside">{aside}</span>}{tool}</div>
      <Marks value={was}>{children}</Marks>
    </section>
  )
}

function Legend({ items }: { items: [tone: string, label: string][] }) {
  return (
    <ul className="mt-legend" aria-hidden="true">
      {items.map(([tone, label]) => <li key={label}><i className={tone} />{label}</li>)}
    </ul>
  )
}

type Pill = [tone: string, label: string]
const CHECKS: Record<OpenPull['checks'], Pill | null> = { pass: [' ok', 'passing'], fail: [' bad', 'failing'], pending: ['', 'running'], none: null }
const STAGES: Record<ReviewStage, Pill> = {
  approved: [' ok', 'approved'], changes: [' due', 'changes asked'], draft: ['', 'draft'], requested: ['', 'requested'], none: ['', 'none yet'],
}
/** A status; `changed` when it did just now. */
const pill = (says: Pill | null, changed: boolean) => (says ? <span className={`mt-pill${says[0]}${changed ? ' mt-hit' : ''}`}>{says[1]}</span> : NONE)
/** What of each open pull request is marked when it changes: that it is there, its checks and its review. */
const openShown = (rows: OpenPullRow[]): Shown => Object.fromEntries(rows.flatMap((p) => [[p.url, 1], [`${p.url} checks`, p.checks], [`${p.url} review`, reviewStage(p)]]))
const requestKey = (r: ReviewRow) => `${r.url} ${r.requestedAt}`
type Open = (url: string) => void
const PullTitle = ({ pull: { number, title, url }, onOpen }: { pull: { number: number; title: string; url: string }; onOpen: Open }) => (
  <td className="mt-pr"><span className="mt-num"><PullLink number={number} title={title} url={url} onOpen={onOpen} /></span> {title}</td>
)
const CYCLE_VIEWS: { value: CycleView; name: string }[] = [{ value: 'grid', name: 'Grid' }, { value: 'map', name: 'Map' }]
/** How many rows each table shows before it scrolls. */
const OPEN_SHOWN = 3
const REVIEWS_SHOWN = 4

interface Heading<C> { column: C; label: string; className?: string }
interface Sorting<C extends string> { sort: Sort<C> | null; onSort(sort: Sort<C> | null): void }
/** A table's name, with its order unsorted since no arrow says that, and its headers, each a button that sorts by its column; the sorted one's arrow has its place in all, so none ever moves. */
function Headings<C extends string>({ name, unsorted, headings, first, sort, onSort }: Sorting<C> & { name: string; unsorted: string; headings: Heading<C>[]; first: Record<C, SortDir> }) {
  return (
    <>
      <caption className="vh">{name}, {sort ? `sorted by ${headings.find((h) => h.column === sort.column)!.label}` : unsorted}</caption>
      <thead>
        <tr>
          {headings.map(({ column, label, className }) => {
            const dir = sort?.column === column ? sort.dir : null
            return (
              <th key={column} scope="col" className={className} aria-sort={dir === null ? undefined : dir === 'asc' ? 'ascending' : 'descending'}>
                <button type="button" className="mt-sort" onClick={() => onSort(nextSort(first, sort, column))}>
                  <span>{label}</span>
                  <i className="mt-arrow">{dir && <Icon name={dir === 'asc' ? 'triangle-up' : 'triangle-down'} size={12} />}</i>
                </button>
              </th>
            )
          })}
        </tr>
      </thead>
    </>
  )
}
const orderOf = (sort: Sort<string> | null) => (sort ? `${sort.column} ${sort.dir}` : '')

const OPEN_HEADINGS: Heading<OpenColumn>[] = [
  { column: 'number', label: 'Pull request' }, { column: 'repo', label: 'Repository', className: 'c-repo' }, { column: 'age', label: 'Age', className: 'r c-age' },
  { column: 'size', label: 'Size', className: 'r c-size' }, { column: 'checks', label: 'Checks', className: 'c-checks' }, { column: 'review', label: 'Review', className: 'c-review' },
  { column: 'waiting', label: 'Waiting on', className: 'c-who' },
]
const REVIEW_HEADINGS: Heading<ReviewColumn>[] = [
  { column: 'number', label: 'Pull request' }, { column: 'author', label: 'Author', className: 'c-who' }, { column: 'asked', label: 'Asked', className: 'r c-asked' },
  { column: 'waiting', label: 'Waiting', className: 'r c-waited' },
]

/** A list's place in its panel: room for so many rows at the least, whatever of them is chosen to show. */
const Room = ({ rows, children }: { rows: number; children: ReactNode }) => <div className="mt-list" style={{ '--least': rows } as CSSProperties}>{children}</div>

function OpenPulls({ rows, scope, sort, onSort, onOpen }: Sorting<OpenColumn> & { rows: OpenPullRow[]; scope: Scope; onOpen: Open }) {
  const sorted = useMemo(() => sortOpenPulls(rows, sort), [rows, sort])
  const marks = useMarks()
  if (rows.length === 0) return <p className="mt-none">None open</p>
  return (
    <ScrollRows label="Your open pull requests, all rows" className="mt-open" count={rows.length} shown={OPEN_SHOWN} order={`${orderOf(sort)} ${scope.join()}`}>
      <Headings name="Your open pull requests" unsorted="newest opened first" headings={OPEN_HEADINGS} first={OPEN_FIRST} sort={sort} onSort={onSort} />
      <tbody>
        {sorted.map((p) => (
          <tr key={p.url} className={hit(marks.has(p.url))}>
            <PullTitle pull={p} onOpen={onOpen} />
            <td className="mt-repo">{p.repo}</td>
            <td className="r mono">{formatDuration(p.ageMs)}</td>
            <td className="r mono"><span className="mt-add">+{p.additions}</span> <span className="mt-del">−{p.deletions}</span></td>
            <td>{pill(CHECKS[p.checks], !marks.has(p.url) && marks.has(`${p.url} checks`))}</td>
            <td>{pill(STAGES[reviewStage(p)], !marks.has(p.url) && marks.has(`${p.url} review`))}</td>
            <td className="mt-who">{p.waitingOn}</td>
          </tr>
        ))}
      </tbody>
    </ScrollRows>
  )
}

/** What the list says when nobody asked, all being chosen or some. */
function noRequests(chosen: string[], label: string): string {
  if (chosen.length === 0) return 'No open review requests'
  if (chosen.length > 1) return 'No open requests to these'
  return chosen[0] === ME ? 'Nobody is asking you by name' : `No open requests to ${chosen[0] === TEAM ? 'a team' : label}`
}
/** One choice as the menu calls it. */
const labelOf = (rows: ReviewRow[], chosen: string[]) => reviewChoices(rows, chosen).find((c) => c.key === chosen[0])?.label ?? ''

function ReviewFilter({ rows, chosen, onChange }: { rows: ReviewRow[]; chosen: string[]; onChange(chosen: string[]): void }) {
  const choices = reviewChoices(rows, chosen).map((c) => ({ ...c, checked: chosen.includes(c.key) }))
  return (
    <CheckMenu
      label="Review requests to show" all="All requests" count={rows.length}
      face={chosen.length === 0 ? 'All requests' : chosen.length > 1 ? `${chosen.length} selected` : choices.find((c) => c.checked)!.label}
      // Those chosen first, so a long menu opens on them.
      items={[...choices.filter((c) => c.checked), ...choices.filter((c) => !c.checked)]}
      onAll={() => onChange([])} onToggle={(key) => onChange(toggleIn(chosen, key))}
    />
  )
}

/** Which repositories the page counts: owners, each for all of theirs, and under them the repositories one by one. */
function ScopeMenu({ groups, scope, onChange }: { groups: ScopeGroup[]; scope: Scope; onChange(scope: Scope): void }) {
  const ticked = (key: string) => scope.some((k) => k.toLowerCase() === key.toLowerCase())
  return (
    <CheckMenu
      label="Repositories to count" all="All repositories"
      face={scope.length === 0 ? 'All repositories' : scope.length > 1 ? `${scope.length} selected` : scopeName(scope[0])}
      items={groups.map((g) => {
        const inner = g.repos.map((r) => ({ key: r.key, label: r.name, says: `${g.owner}/${r.name}`, count: r.count, checked: ticked(g.key) || ticked(r.key) }))
        return { key: g.key, label: g.owner, count: g.count, checked: ticked(g.key) || (inner.some((r) => r.checked) && 'mixed'), inner }
      })}
      onAll={() => onChange([])} onToggle={(key, shown) => onChange(toggleScope(scope, key, shown.map((g) => ({ key: g.key, repos: g.inner ?? [] }))))}
    />
  )
}

function ReviewRequests({ rows, all, chosen, scope, weekStart, sort, onSort, onOpen }: Sorting<ReviewColumn> & { onOpen: Open; rows: ReviewRow[]; all: ReviewRow[]; chosen: string[]; scope: Scope; weekStart: Date }) {
  const sorted = useMemo(() => sortReviews(rows, sort), [rows, sort])
  const marks = useMarks()
  if (rows.length === 0) return <p className="mt-none">{noRequests(chosen, labelOf(all, chosen))}</p>
  return (
    <ScrollRows label="Review requests to you, all rows" className="mt-reviews" count={rows.length} shown={REVIEWS_SHOWN} fill order={`${orderOf(sort)} ${chosen.join()} ${scope.join()}`}>
      {(height) => (
        <>
          <Headings name="Review requests to you" unsorted="newest asked first" headings={REVIEW_HEADINGS} first={REVIEW_FIRST} sort={sort} onSort={onSort} />
          <tbody>
            {sorted.map((r, i) => (
              <tr key={requestKey(r)} className={hit(marks.has(requestKey(r)))} style={{ height: height(i) }}>
                <PullTitle pull={r} onOpen={onOpen} />
                <td className="mt-who">{r.author}</td>
                <td className="r mono dim">{when(r.requestedAt, weekStart)}</td>
                <td className="r mono">{formatDuration(r.waitedMs)}</td>
              </tr>
            ))}
          </tbody>
        </>
      )}
    </ScrollRows>
  )
}

/**
 * Your week as an engineer reads it: how much moved, how fast, what is stuck, and whether that is usual for you, against
 * your own previous four weeks and nobody else's. It takes the whole expanded window, as Settings does; Esc or the back
 * arrow returns to the board. The history comes from GitHub when the page opens; the open work is the board's own.
 */
export function MetricsView({ week, history, now, notice, cycleView, onCycleView, openSort, onOpenSort, reviewSort, onReviewSort, reviewFilter, onReviewFilter, scope, onScope, onOpen, onClose }: {
  week: Week; history: MetricsHistoryState; now: Date; notice: ReadyNotice | null
  cycleView: CycleView; onCycleView(view: CycleView): void
  openSort: Sort<OpenColumn> | null; onOpenSort(sort: Sort<OpenColumn> | null): void
  reviewSort: Sort<ReviewColumn> | null; onReviewSort(sort: Sort<ReviewColumn> | null): void
  /** Whose review requests are listed: `me` and teams; none for all. */
  reviewFilter: string[]; onReviewFilter(chosen: string[]): void
  /** The repositories the whole page counts; none for all. */
  scope: Scope; onScope(scope: Scope): void
  /** Opens a pull request on GitHub: its number in either table, the only ways out. */
  onOpen(url: string): void
  onClose(): void
}) {
  const { load: loadWeek } = week
  const { load: loadHistory } = history
  useEffect(() => { loadWeek() }, [loadWeek])
  // Again with each change of the board's data, so a page left open never sets today's counts against an old history;
  // a history read in the last 30 minutes is served from memory.
  useEffect(() => { loadHistory() }, [loadHistory, week.data])
  useEscape('page', true, onClose)

  // All of it, and what is chosen of it: narrowed before anything is measured, so no measure can miss it.
  const [m, whole] = useMemo(() => {
    if (!history.data || !week.data) return [null, null]
    const mode = weekOf(week.data.board.mode)
    const whole = engineeringMetrics(history.data, week.data.items, now, mode)
    if (scope.length === 0) return [whole, whole]
    const counted = narrowTo(history.data, week.data.items, scope)
    return [engineeringMetrics(counted.history, counted.items, now, mode), whole]
  }, [history.data, week.data, now, scope])
  // The page is laid out for all of it, so choosing changes no panel's height: only what is empty even then is compact.
  const lacks = whole && [
    whole.cycle.dots.length === 0 && whole.wip.open === 0 && 'mt-no-upper', whole.openPulls.length === 0 && 'mt-no-open',
    whole.review.rows.length === 0 && whole.throughput.weeks.every((w) => w.pulls + w.issues === 0) && 'mt-no-lower',
  ].filter(Boolean)
  const groups = useMemo(
    () => (history.data && week.data ? scopeGroups(history.data, week.data.items, scope) : []),
    [history.data, week.data, scope],
  )
  // Once there, the menu stays: unticking the only thing in it must not take it away under the focus.
  const [hadGroups, setHadGroups] = useState(false)
  if (groups.length > 0 && !hadGroups) setHadGroups(true)
  const requests = m?.review.rows ?? NO_ROWS
  const reviews = useMemo(() => reviewsFor(requests, reviewFilter), [requests, reviewFilter])
  // A history read again keeps the page: a small ring by each panel whose numbers are on their way, which change, marked, as they land.
  const ready = m !== null
  const progress = useReadProgress()
  const ringOf = (part: PartName): Ring => (
    history.loading && (!progress || PARTS[part].some((kind) => progress.waiting.includes(kind))) ? progress?.part ?? 0 : null)
  const of = scope.join()
  const failed = !history.loading && (history.failed || (week.failed && !week.data))
  // Paused by GitHub, trying again would do nothing: it loads by itself once the pause ends.
  const pausedUntil = notice?.kind === 'rate_limited' && !history.loading ? notice.until : null
  const waits = !ready && (failed || pausedUntil !== null)
  const retry = () => { loadWeek(); loadHistory(true) }

  return (
    <main className="metrics">
      <div className="mt-head">
        <button type="button" className="st-back" aria-label="Back to board" aria-keyshortcuts="Escape" onClick={onClose}>
          <Icon name="arrow-left" />
        </button>
        <h1 className="h1" data-anchor="metrics-title">Flow</h1>
        {m && <span className="mt-range">This week, {shortRange(dateOf(m.weekStart), now)} · compared with your previous 4 weeks</span>}
        {m && failed && pausedUntil === null && (
          <div className="mt-failed" role="alert"><span>Couldn't update</span><button type="button" className="mt-retry" onClick={retry}>Try again</button></div>
        )}
        {/* Its place is kept, so nothing moves when it comes and goes. */}
        {m && (
          <span className="mt-busy">
            {history.loading && <span role="progressbar" aria-label="Updating Flow" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round((progress?.part ?? 0) * 100)}><SmallRing part={progress?.part ?? 0} /></span>}
          </span>
        )}
        {m && (groups.length > 0 || hadGroups) && <ScopeMenu groups={groups} scope={scope} onChange={onScope} />}
        <kbd aria-hidden="true">Esc</kbd>
      </div>
      <div className={ready ? 'mt-scroll' : 'mt-scroll fw-host'}>
        {ready
          ? (
            <div className={['mt-grid', ...lacks!].join(' ')}>
              <Strip m={m} scope={scope} ringOf={ringOf} />
              <Panel
                shows={cycleView === 'grid' ? cycleCells(m.cycle.dots, m.throughput.weeks) : {}} of={`${of} ${cycleView}`} ring={ringOf('finished')}
                title="Cycle time per merged PR" held={whole!.cycle.dots.length > 0 ? CYCLE_HEIGHT : null}
                aside={<>last 5 weeks{cycleView === 'map' ? ' · log scale' : <span className="mt-roomy"> · opened → merged</span>}</>}
                tool={m.cycle.dots.length > 0 && <Segmented name="cycle-view" label="Cycle time view" options={CYCLE_VIEWS} value={cycleView} small onChange={onCycleView} />}
              >
                {m.cycle.dots.length > 0 && <CycleLegend view={cycleView} />}
                <CycleChart cycle={m.cycle} weeks={m.throughput.weeks} view={cycleView} />
              </Panel>
              <Panel shows={Object.fromEntries(m.wip.buckets.map((b) => [b.label, b.pulls + b.issues]))} of={of} ring={null} title="Open work by age" held={whole!.wip.open > 0 ? AGE_HEIGHT : null} aside="since last activity">
                {m.wip.open > 0 && <Legend items={[['pr', 'pull requests'], ['issue', 'issues'], ['stale', 'stale, 7d+']]} />}
                <AgeChart buckets={m.wip.buckets} />
              </Panel>
              <Panel shows={openShown(m.openPulls)} of={of} ring={ringOf('open')} title="Your open pull requests" count={m.openPulls.length} more={history.data?.truncated.open} wide>
                <Room rows={Math.min(OPEN_SHOWN, whole!.openPulls.length)}><OpenPulls rows={m.openPulls} scope={scope} sort={openSort} onSort={onOpenSort} onOpen={onOpen} /></Room>
              </Panel>
              <Panel shows={Object.fromEntries(m.throughput.weeks.map((w) => [w.start, w.pulls + w.issues]))} of={of} ring={ringOf('finished')} title="Finished per week" held={whole!.throughput.weeks.some((w) => w.pulls + w.issues > 0) ? WEEKS_HEIGHT : null} aside="a PR that closes an issue counts as the issue">
                {m.throughput.weeks.some((w) => w.pulls + w.issues > 0) && <Legend items={[['pr', 'PRs merged'], ['issue', 'issues closed']]} />}
                <WeeksChart weeks={m.throughput.weeks} />
              </Panel>
              <Panel
                shows={Object.fromEntries(reviews.map((r) => [requestKey(r), 1]))} of={`${of} ${reviewFilter.join()}`} ring={ringOf('reviews')}
                title="Review requests to you" count={reviews.length} more={history.data?.truncated.waiting}
                tool={requests.length > 0 && <ReviewFilter rows={requests} chosen={reviewFilter} onChange={onReviewFilter} />}
              >
                <Room rows={Math.min(REVIEWS_SHOWN, whole!.review.rows.length)}>
                  <ReviewRequests
                    rows={reviews} all={requests} scope={scope} chosen={requests.length > 0 ? reviewFilter : []} weekStart={dateOf(m.weekStart)}
                    sort={reviewSort} onSort={onReviewSort} onOpen={onOpen}
                  />
                </Room>
              </Panel>
            </div>
          )
          : waits
            ? <FlowWaiting until={pausedUntil} onRetry={retry} onClose={onClose} />
            : <FlowLoading board={history.data !== null} />}
      </div>
      {/* Under the page, outside what scrolls: what the numbers mean. */}
      {ready && (
        <footer className="mt-foot">
          {notice?.kind === 'offline' && <span>Offline, open work as of {clockTime(notice.since)}.</span>}
          <span>Medians over merged pull requests and submitted reviews; usual is the median of your previous 4 weeks.</span>
          {m.truncated && <span>{m.truncated}</span>}
          {failed && pausedUntil !== null && <div className="mt-failed" role="alert">{rateLimitText(pausedUntil)}</div>}
        </footer>
      )}
    </main>
  )
}
