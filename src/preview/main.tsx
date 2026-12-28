import React, { useCallback, useState } from 'react'
import ReactDOM from 'react-dom/client'
import { BoardView } from '../ui/board/BoardView'
import { Brand, Header } from '../ui/Header'
import { CommandBar } from '../ui/CommandBar'
import { useViewShortcuts } from '../ui/useViewShortcuts'
import { Greeting } from '../ui/Greeting'
import type { OpenColumn, ReviewColumn, Sort } from '../rules/engineering'
import { helloFor, pickHello, type Hello } from '../rules/greeting'
import { preloadScriptFont } from '../ui/fonts'
import {
  filterBoard, hiddenCounts, knownFilters, moveView, suggestName, type SavedView, type ViewTokens,
} from '../rules/filters'
import { Icon } from '../ui/Icon'
import type { UpdatesControl } from '../state/useUpdates'
import { AppFooter, pausedLabel, pausedUntil, refreshLineState, type RefreshControl } from '../ui/Footer'
import { useRefresh } from '../ui/useRefresh'
import { setReadProgress } from '../state/readProgress'
import type { MetricsHistoryState } from '../state/useMetricsHistory'
import type { RefreshOutcome } from '../state/sync'
import { knownSize } from '../rules/cardSize'
import { YourDay } from '../ui/panel/YourDay'
import { SettingsView } from '../ui/settings/SettingsView'
import { MetricsView } from '../ui/MetricsView'
import { TableView } from '../ui/table/TableView'
import { Viewer } from '../ui/viewer'
import { WindowControls } from '../ui/WindowControls'
import { useScrollFade } from '../ui/useScrollFade'
import type { Board, RowKind, TimeMode } from '../domain/types'
import { DEFAULT_SETTINGS, type Settings } from '../state/settings'
import { useEffectiveTheme, type ThemeSetting } from '../ui/theme'
import { useCardChanges } from '../ui/useCardChanges'
import type { ReadyNotice } from '../state/viewState'
import { browseBounds, canBrowse, stepDay } from '../rules/browse'
import { notesFrom } from '../rules/updates'
import type { BrowseProps } from '../ui/Header'
import { splitQuery } from '../rules/query'
import {
  board, boardFor, busyHistory, busyItems, cutHistory, earlierBoard, emptyHistory, filterProjects, laterHistory, metricsItems, previewHistory, projects, refreshedBoard, teamsHistory, today, weekData,
} from './fixtures'
import '../ui/theme.css'

// The dropdown on a stand-in for the desktop: the wall, the menu bar with the icon near its right end, and a
// CSS blur in place of vibrancy. Both sizes sit where the window puts them: 6 points under the menu bar,
// clamped 8 points from the screen's right edge.
const SCENE = `
  html, body { background: #fff; }
  .scene { position: relative; width: 100vw; height: 100vh; overflow: hidden; background: linear-gradient(160deg, #B7C4EE, #E5E9F7 55%, #F1E9F2); }
  [data-theme=dark] .scene { background: linear-gradient(160deg, #10162A, #1D2440 55%, #2A2140); }
  .scene .bar {
    height: 30px; display: flex; justify-content: flex-end; align-items: center; gap: 16px; padding: 0 16px;
    font-size: 13px; font-weight: 500; background: rgba(255,255,255,.5); color: #1B2230;
  }
  [data-theme=dark] .scene .bar { background: rgba(16,20,32,.55); color: #E6E9F0; }
  .scene .tray { display: inline-flex; padding: 3px 7px; border-radius: 6px; background: rgba(127,127,127,.25); position: relative; }
  .scene .tray i { position: absolute; top: 2px; right: 3px; width: 6px; height: 6px; border-radius: 50%; background: #E5484D; }
  .scene .dd { position: absolute; top: 36px; right: 8px; max-height: none; overflow: visible; }
  .scene .yd:not(.yd-host) {
    width: 540px; backdrop-filter: blur(30px) saturate(1.5);
    box-shadow: var(--sh-window), inset 0 0 0 1px var(--yd-line);
  }
  .scene .dd-x { width: 1100px; height: 720px; box-shadow: var(--sh-window); }
`

/** Metrics' history from ?history=loading|failed|empty|cut|busy|teams|stale|nopulls (else the invented one). */
function previewMetricsHistory(asked: string | null): MetricsHistoryState {
  const state = { data: null, loading: false, failed: false, load() {} }
  if (asked === 'loading') {
    setReadProgress({ part: 8 / 12, waiting: ['reviews'] })
    return { ...state, loading: true }
  }
  if (asked === 'failed') return { ...state, failed: true }
  // An earlier history, cut short everywhere, that could not be read again.
  if (asked === 'stale') return { ...state, failed: true, data: { ...busyHistory, truncated: { merged: true, issues: true, requests: true, waiting: true, open: true } } }
  return { ...state, data: asked === 'empty' ? emptyHistory : asked === 'cut' ? cutHistory : asked === 'busy' ? busyHistory : asked === 'teams' ? teamsHistory : asked === 'nopulls' ? { ...busyHistory, openPulls: [] } : previewHistory }
}

// Invented saved views for ?views=1.
const SAMPLE_VIEWS: SavedView[] = [
  { id: 'v1', name: 'Acme App, Needs me', view: 'board', project: 'P_app', filters: ['needsMe'] },
  { id: 'v2', name: 'My reviews', view: 'table', project: null, filters: ['review'] },
  { id: 'v3', name: 'Bugs this week', view: 'board', project: null, filters: ['bugs', 'dueThisWeek'] },
  { id: 'v4', name: 'Design system', view: 'board', project: 'P_ds', filters: [] },
  // A fifth, so on the narrowest window the last chip ends near the right edge and its menu has to flip.
  { id: 'v5', name: 'Due soon', view: 'board', project: null, filters: ['dueThisWeek'] },
]

const goTo = Object.values(board.cells).flatMap((lanes) => Object.values(lanes).flat())
  .map((c) => ({ number: c.item.number, title: c.item.title, url: c.item.url, repo: c.item.repo }))

const SHEET = ['es', 'ja', 'th', 'ko', 'hi', 'ar', 'vi', 'sw']

/** ?sheet=greetings: eight greetings stacked in the real header style. */
function GreetingSheet({ ui }: { ui: string }) {
  return (
    <main className="app sheet">
      {SHEET.map((lang) => (
        <header key={lang} className="hd">
          <div className="hd-row">
            <Brand />
            <span className="brand-rule" aria-hidden="true" />
            <h1 className="h1"><Greeting hello={helloFor(lang)} name="Alex" userLanguage={ui} /></h1>
            <span className="hdate"><span className="hdate-t">Wednesday, 16 December</span></span>
          </div>
        </header>
      ))}
    </main>
  )
}

function ScrollBody({ children }: { children: React.ReactNode }) {
  return <div className="dd-body" ref={useScrollFade<HTMLDivElement>()}>{children}</div>
}

function Scene({ children }: { children: React.ReactNode }) {
  return (
    <div className="scene">
      <style>{SCENE}</style>
      <div className="bar"><span className="tray"><Icon name="issue-tracks" /><i /></span><span>Wed 16 Dec 11:36</span></div>
      <div className="dd">{children}</div>
    </div>
  )
}

// The fixture projects carry no status fields; the settings preview gives them some, all invented.
const settingsProjects = projects.map((p, i) => ({
  ...p,
  statusFields: i === 0
    ? [
      { id: 'F_s', name: 'Status', options: ['Backlog', 'Ready', 'In progress', 'In review', 'Shipped'] },
      { id: 'F_b', name: 'Bug Status', options: ['Triage', 'Fixing', 'Fixed'] },
    ]
    : [{ id: `F_${i}`, name: 'Status', options: ['Todo', 'Doing', 'Done'] }],
}))

const UPDATE_NOTES = notesFrom(`
- New: Sub-issues open in place. Click one on a card to see its details; its number opens it on GitHub.
- New: Unknown project statuses are pointed out. On the opened card and in Settings, where one click keeps the guess.
- Improved: Uses far less of your hourly GitHub limit. Other people's items refresh every 15 minutes, yours every 5.
- Improved: Quieter text is easier to read.
- Improved: More statuses land in the right column. Testing and QA count as in progress; Merged and Released as done.
- Fixed: Moves to the new day after midnight. Left open overnight, it stayed on yesterday until a refresh.
- Fixed: Two quick settings changes are both kept.
- Fixed: Syncing recovers by itself. A request GitHub never answers is given up after 30 seconds.
`)

// A new version, from ?update=: available, downloading, installing, installed or failed offer 0.8.2; latest or failed-check say the last check.
function previewUpdates(): UpdatesControl | undefined {
  const asked = new URLSearchParams(location.search).get('update')
  if (!asked) return undefined
  const offered = ['available', 'downloading', 'installing', 'installed', 'failed'].includes(asked)
  return {
    offer: offered ? { version: '0.8.2', current: __APP_VERSION__, notes: UPDATE_NOTES } : null,
    phase: asked === 'downloading' || asked === 'installing' || asked === 'installed' || asked === 'failed' ? asked : 'idle',
    progress: { done: 4_300_000, total: 10_276_045 },
    last: offered ? 'available' : asked === 'latest' ? 'latest' : 'failed',
    checkNow: () => console.info('check now'), install: () => console.info('install'),
    cancel: () => console.info('cancel'), later: () => console.info('later'),
  }
}

function SettingsPreview() {
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS)
  const [atLogin, setAtLogin] = useState(false)
  return (
    <SettingsView
      settings={settings} projects={settingsProjects} onChange={setSettings} onSignOut={async () => console.info('sign out')}
      onClose={() => console.info('back to board')} onQuit={() => console.info('quit')} updates={previewUpdates()}
      login={{ on: atLogin, failed: false, set: setAtLogin }}
    />
  )
}

// The week rule: ?weekends=1 shows the weekend, ?weekstart=sunday starts the week on Sunday.
const weekParams = new URLSearchParams(location.search)
const mode: TimeMode = {
  ...board.mode,
  week: { start: weekParams.get('weekstart') === 'sunday' ? 'sunday' : 'monday', weekends: weekParams.get('weekends') === '1' },
}
const bounds = browseBounds(mode, today)
const DAY_PARAM: Record<string, string> = { past: '2026-12-15' }

/** The day the preview shows: ?day=past|YYYY-MM-DD, then the week bar, chips and arrows. */
function useBrowse(): BrowseProps {
  const param = new URLSearchParams(location.search).get('day')
  const asked = param ? DAY_PARAM[param] ?? param : null
  // A day out of reach (after today, or too far back) shows today, as the app does.
  const [day, setDay] = useState<string | null>(asked && asked !== bounds.today && canBrowse(asked, bounds) ? asked : null)
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target
      const typing = t instanceof HTMLElement && (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName))
      if (typing || e.metaKey || e.ctrlKey || e.altKey) return
      if (e.key === 'Escape') setDay(null)
      const dir = e.key === 'ArrowLeft' || e.key === '[' ? -1 : e.key === 'ArrowRight' || e.key === ']' ? 1 : 0
      if (dir) setDay((d) => stepDay(d, dir, bounds))
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  return { day, bounds, loading: false, onSelect: setDay }
}

/** Refresh without GitHub: a fetch that takes 1.2s and lands, or fails with ?refresh=fail. Paused while rate-limited. */
function usePreviewRefresh(paused: string | null = null, until: string | null = null): RefreshControl {
  const fail = new URLSearchParams(location.search).get('refresh') === 'fail'
  const fake = useCallback(
    () => new Promise<RefreshOutcome>((resolve) => setTimeout(() => resolve(fail ? 'failed' : 'ok'), 1200)), [fail],
  )
  const { phase, failures, refused, run } = useRefresh(fake, paused !== null)
  return { phase, failures, refused, run, paused, until }
}

/** The preview's stand-in for a description fetch: invented text after a short wait, none for some cards. */
const sampleDescription = (id: string) => new Promise<string>((done) => setTimeout(() => done(
  id.length % 3 === 0 ? ''
    : 'The form controls in the component library still use the old focus ring and miss the error state. Rebuild TextField, '
      + 'Select and Checkbox on the new tokens, add the error and disabled states, and document each in Storybook with its '
      + 'keyboard behaviour. Out of scope: date and time pickers, which get their own issue.',
), 400))

/**
 * The collapsed dropdown with the preview's board (a harness refresh lands in it too), the week's finished work for
 * Done, its notice, and the refresh line: busy while the harness says a fetch runs, or after ⌘R as Refresh would be.
 */
function CollapsedPreview({ board: shown, notice, refresh, fetching, onExpand }: {
  board: Board; notice: ReadyNotice | null; refresh: RefreshControl; fetching: boolean
  onExpand(): void
}) {
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey && e.key.toLowerCase() === 'r') { e.preventDefault(); refresh.run() }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [refresh])
  return (
    <Scene>
      <YourDay
        board={shown} items={weekData.items} projects={projects} now={today} onOpen={(url) => console.info('open', url)}
        onOpenBoard={onExpand} notice={notice} loadDescription={sampleDescription} line={refreshLineState(refresh.phase, fetching)}
      />
    </Scene>
  )
}

// Dev-only preview with invented data: /preview.html, ?view=table|settings|metrics, ?history=loading|failed|empty|cut|busy and ?cycle=map (Metrics), ?theme=light|dark (else System),
// ?notice=offline|scope|auth|rate|failed, ?project=P_app, ?filters=needsMe,bugs, ?views=1&applied=v1&default=v4, ?hello=th (a language), ?ui=es (the user's language), ?sheet=greetings, ?folded=bugs,reviews, ?size=small|medium|large, ?day=past|YYYY-MM-DD, ?done=earlier (work finished before today), ?week=loading. ?dropdown=collapsed|expanded shows the dropdown in its scene;
// expanded combines with ?view=table; ?frame=window draws the expanded window filling the page, as the app's own
// window does, so the page's size is the window's.
function Preview() {
  const params = new URLSearchParams(location.search)
  const asked = params.get('theme')
  const theme: ThemeSetting = asked === 'dark' || asked === 'light' ? asked : 'system'
  // ?standup=cards: Standup opens on one card at a time.
  const [standupView, setStandupView] = useState<'prompter' | 'cards'>(params.get('standup') === 'cards' ? 'cards' : 'prompter')
  // ?cycle=map: Metrics opens on the cycle-time map.
  const [cycleView, setCycleView] = useState<'grid' | 'map'>(params.get('cycle') === 'map' ? 'map' : 'grid')
  const [openSort, setOpenSort] = useState<Sort<OpenColumn> | null>(null)
  const [reviewSort, setReviewSort] = useState<Sort<ReviewColumn> | null>(null)
  const [reviewFilter, setReviewFilter] = useState<string[]>([])
  // ?scope=acme/*,jo-park/recipes counts only those repositories in Metrics.
  const [scope, setScope] = useState<string[]>(() => (params.get('scope') ?? '').split(',').filter(Boolean))
  const [folded, setFolded] = useState<RowKind[]>(() => (params.get('folded')?.split(',') ?? []) as RowKind[])
  const [kind, setKind] = useState(params.get('notice'))
  const [updates] = useState(previewUpdates)
  const [page, setPage] = useState<'board' | 'metrics'>(params.get('view') === 'metrics' ? 'metrics' : 'board')
  const [refreshed, setRefreshed] = useState<'more' | 'top' | 'needs' | 'moved' | null>(null)
  const [updated] = useState(() => new Date(Date.now() - 2 * 60_000).toISOString())
  // ?week=loading: Standup waits for the week's earlier days (bones) until the harness lands them.
  const [weekLoading, setWeekLoading] = useState(params.get('week') === 'loading')
  // ?harness=1: a fetch nobody asked for (the timer, a show), for the refresh line.
  const [fetching, setFetching] = useState(false)
  // The week carries the week rule (?weekends, ?weekstart), as the app's own does: Metrics and Standup read it.
  const week = React.useMemo(() => ({
    data: { ...weekData, board: { ...weekData.board, mode } }, loading: weekLoading, failed: false, load: () => {},
  }), [weekLoading])
  // Metrics reads more open work of yours than the other pages do, and the history ?history= asks for.
  const metricsWeek = React.useMemo(() => ({ ...week, data: { ...week.data, items: params.get('history') === 'busy' ? busyItems : metricsItems } }), [week])
  // ?harness=1: the history as it is read again behind the page.
  const [reread, setReread] = useState<'reading' | 'landed' | 'failed' | null>(null)
  const history = React.useMemo(() => {
    const first = previewMetricsHistory(params.get('history'))
    if (reread === 'reading') return { ...first, loading: true }
    return reread === 'landed' ? { ...first, data: laterHistory } : reread === 'failed' ? { ...first, failed: true } : first
  }, [reread])
  const notice: ReadyNotice | null = kind === 'offline' ? { kind, since: updated }
    : kind === 'scope' ? { kind, missing: ['read:project'] } : kind === 'auth' ? { kind }
      : kind === 'rate' ? { kind: 'rate_limited', until: new Date(Date.now() + 15 * 60_000).toISOString() }
        : kind === 'failed' ? { kind: 'board_failed' } : null
  const refresh = usePreviewRefresh(pausedLabel(notice), pausedUntil(notice))
  // ?harness=1: the layout guard (npm run test:layout) sets the notice and lands a refresh: with new counts
  // ('more'), with a new card first in Next ('top'), with one of each change ('moved'), or with a new failing item first in In progress ('needs').
  React.useEffect(() => {
    if (params.has('harness')) Object.assign(window, {
      harness: {
        notice: setKind, refreshData: (kind: 'more' | 'top' | 'needs' | 'moved' = 'more') => setRefreshed(kind), weekLoading: setWeekLoading,
        fetching: setFetching, reread: (to: 'reading' | 'landed' | 'failed') => {
          setReadProgress(to === 'reading' ? { part: .4, waiting: ['merged', 'issues', 'reviews', 'open'] } : null)
          setReread(to)
        },
      },
    })
  }, [])
  const [tokens, setTokens] = useState<ViewTokens>(() => ({
    view: params.get('view') === 'table' ? 'table' : 'board', project: params.get('project'),
    // Mine, as the app opens; ?filters= with nothing after it shows the bar without it.
    filters: params.has('filters') ? knownFilters(params.get('filters')!.split(',')) : ['mine'], size: knownSize(params.get('size')),
    // ?q= takes GitHub filter text, split into chips as a paste would be.
    query: splitQuery(params.get('q') ?? ''),
  }))
  const { view, project: filter } = tokens
  const cardSize = knownSize(tokens.size)
  const [views, setViews] = useState<SavedView[]>(params.get('views') ? SAMPLE_VIEWS : [])
  const [applied, setApplied] = useState<string | null>(params.get('applied'))
  const [defaultId, setDefaultId] = useState<string | null>(params.get('default'))
  const applyView = (id: string | null) => {
    const v = views.find((x) => x.id === id)
    if (v) setTokens({ view: v.view, project: v.project, filters: [...v.filters], size: knownSize(v.size), query: [...(v.query ?? [])] })
    setApplied(v ? v.id : null)
  }
  useViewShortcuts(views, applyView)

  // The dropdown's view, switchable in place: the collapsed one's "Open the board" opens the expanded one.
  const [dropdown, setDropdown] = useState(params.get('dropdown'))
  const [pinned, setPinned] = useState(false)
  const [hidden, setHidden] = useState<string[]>(['updated'])
  const [slot, setSlot] = useState<HTMLElement | null>(null)
  const browse = useBrowse()
  // The same board until the data or the day changes, as the app's own memo gives.
  const data = React.useMemo(() => (refreshed ? refreshedBoard(refreshed) : params.get('done') === 'earlier' && !browse.day ? earlierBoard() : boardFor(browse.day)), [refreshed, browse.day])
  const fctx = { mode: board.mode, today, projects: filterProjects, viewer: 'jo-park' }
  const refreshId = refreshed ? `${updated}+${refreshed}` : updated
  const marks = useCardChanges({ board: data, id: refreshId, of: '', asked: '' }, page === 'board')
  const shown = { ...filterBoard(data, tokens.filters, fctx, tokens.query), hidden: hiddenCounts(data, tokens.filters, fctx, tokens.query) }
  useEffectiveTheme(theme)
  const ui = params.get('ui') ?? navigator.language
  const forced = params.get('hello')
  const [hello] = useState<Hello>(() => (forced && helloFor(forced)) || pickHello(undefined, Math.random, ui))
  const greeting = <Greeting hello={hello} name="Alex" userLanguage={ui} />
  if (params.get('sheet') === 'greetings') return <GreetingSheet ui={ui} />
  if (dropdown === 'collapsed') {
    return (
      <CollapsedPreview
        board={refreshed ? refreshedBoard(refreshed) : board} notice={notice} refresh={refresh} fetching={fetching}
        onExpand={() => setDropdown('expanded')}
      />
    )
  }
  if (params.get('view') === 'settings') return <SettingsPreview />

  // Metrics over the whole window, from ?view=metrics or the footer's button; Esc or back returns to the board.
  const app = page === 'metrics'
    ? (
      <MetricsView
        week={metricsWeek} history={history} now={today} notice={notice} cycleView={cycleView} onCycleView={setCycleView}
        openSort={openSort} onOpenSort={setOpenSort} reviewSort={reviewSort} onReviewSort={setReviewSort}
        reviewFilter={reviewFilter} onReviewFilter={setReviewFilter} scope={scope} onScope={setScope} onOpen={(url) => console.info('open', url)} onClose={() => setPage('board')}
      />
    )
    : (
    <main className="app">
      <Header
        mode={mode} today={today} projects={projects} filterProjectId={filter}
        doneWindowDays={7}
        onOpenSettings={() => {}} notice={notice} onSignIn={() => {}}
        browse={browse} greeting={greeting}
        bar={(
          <CommandBar
            tokens={tokens} onTokens={setTokens} projects={projects} views={views} appliedViewId={applied}
            onApplyView={applyView} items={goTo} onOpen={(url) => console.info('open', url)}
            onSaveView={(name) => {
              const id = `v-${views.length + 1}`
              setViews([...views, { id, name, ...tokens }])
              setApplied(id)
            }}
            suggestedName={suggestName(tokens, projects)} toolsSlot={setSlot} defaultViewId={defaultId}
            cards={Object.values(shown.cells).flatMap((row) => Object.values(row).flat())}
            queryContext={{ projects: filterProjects, viewer: 'jo-park', today }}
            day={browse.day && browse.day < browse.bounds.today
              ? { day: browse.day, loading: browse.loading, onBack: () => browse.onSelect(null) } : undefined}
            viewActions={{
              onUpdate: (id) => setViews(views.map((v) => (v.id === id ? { ...v, ...tokens } : v))),
              onRename: (id, name) => setViews(views.map((v) => (v.id === id ? { ...v, name } : v))),
              onDelete: (id) => { setViews(views.filter((v) => v.id !== id)); if (id === applied) setApplied(null) },
              onMakeDefault: setDefaultId,
              onMove: (id, dir) => setViews(moveView(views, id, dir)),
            }}
          />
        )}
        controls={dropdown === 'expanded' && (
          <WindowControls
            expanded pinned={pinned} onPin={() => setPinned(!pinned)} onExpand={() => setDropdown('collapsed')} className="ib"
          />
        )}
      />
      <div className="content">
        {view === 'table'
          ? (
            <TableView
              board={shown} hidden={hidden} onHiddenChange={setHidden} menuHost={slot} {...marks}
              cardSize={cardSize} onOpen={(url) => console.info('open', url)}
              loadDescription={async () => 'Inputs, selects, checkboxes and radios for the library, with their focus, error and disabled states. Each ships with tokens from the theme and a story per state.'}
            />
          )
          : (
            <BoardView
              board={shown} onOpen={(url) => console.info('open', url)} foldedGroups={folded} onFoldedGroupsChange={setFolded}
              filtersActive={tokens.filters.length > 0 || (tokens.query ?? []).length > 0} onClearFilters={() => setTokens({ ...tokens, filters: [], query: [] })}
              cardSize={cardSize} layoutKey={`${filter}|${tokens.filters.join(',')}|${applied}`}
              refreshId={refreshId} loadDescription={sampleDescription} {...marks}
            />
          )}
      </div>
      <AppFooter
        refresh={refresh} notice={notice} cardSize={cardSize}
        onCardSize={(size) => setTokens({ ...tokens, size })} week={week} fetching={fetching}
        standupView={standupView} onStandupView={setStandupView} onOpen={(url) => console.info('open', url)}
        onOpenMetrics={() => setPage('metrics')} updates={updates}
      />
    </main>
  )
  if (dropdown !== 'expanded') return app
  if (params.get('frame') === 'window') return <div className="dd-x"><ScrollBody>{app}</ScrollBody></div>
  return (
    <Scene>
      <div className="dd-x">
        <ScrollBody>{app}</ScrollBody>
      </div>
    </Scene>
  )
}

preloadScriptFont()

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    <Viewer value="jo-park"><Preview /></Viewer>
  </React.StrictMode>,
)
