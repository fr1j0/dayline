import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { openUrl } from '@tauri-apps/plugin-opener'
import { fetchDescription } from '../data/description'
import type { RowKind, WorkItem } from '../domain/types'
import { moveView, suggestName, withKnownProject, type SavedView, type ViewTokens } from '../rules/filters'
import { knownSize, type CardSize } from '../rules/cardSize'
import { clockTime } from '../rules/time'
import { expandedRequest, type WindowSize } from '../rules/windowSize'
import type { Settings } from '../state/settings'
import { useMetricsHistory } from '../state/useMetricsHistory'
import { useMyWork } from '../state/useMyWork'
import { BoardView } from './board/BoardView'
import { CommandBar, inCommandBar, isTyping } from './CommandBar'
import { AppFooter, pausedLabel, pausedUntil, refreshLineState, type RefreshControl } from './Footer'
import { useRefresh } from './useRefresh'
import { escapeLayerOpen, useEscape } from './escape'
import { Greeting, useHello } from './Greeting'
import { useViewShortcuts } from './useViewShortcuts'
import { Brand, Header } from './Header'
import { SettingsView } from './settings/SettingsView'
import { useUpdates } from '../state/useUpdates'
import { useLoginItem } from '../state/useLoginItem'
import { MetricsView } from './MetricsView'
import { Icon } from './Icon'
import { SkeletonColumns, YourDay, YourDayMessage } from './panel/YourDay'
import { SignIn } from './signin/SignIn'
import { SkeletonBoard } from './Skeleton'
import { TableView } from './table/TableView'
import { Viewer } from './viewer'
import { useEffectiveTheme } from './theme'
import { useCardChanges } from './useCardChanges'
import { useScrollFade } from './useScrollFade'
import { useWindowMotion, useCrossfade } from './useWindowMotion'
import { useResizeMemory } from './useResizeMemory'
import { fitHeight } from './fitHeight'
import { WindowControls } from './WindowControls'
import './theme.css'

const SIGN_OUT_FAILED = 'Could not sign out. Try again.'
const NO_ITEMS: WorkItem[] = []

/** Try again after a failed first load; while GitHub rate-limits it waits, and says until when. */
function TryAgain({ retryAt, onRetry, className }: { retryAt?: string; onRetry(): void; className: string }) {
  const paused = retryAt ? `Dayline retries by itself at ${clockTime(retryAt)}, when the GitHub rate limit resets` : undefined
  return (
    <button
      type="button" className={className} title={paused} aria-description={paused} aria-disabled={paused ? true : undefined}
      onClick={paused ? undefined : onRetry}
    >
      Try again
    </button>
  )
}
/** The collapsed dropdown is this wide, room for its three columns; its height follows its content. */
export const COLLAPSED_WIDTH = 540

// Opening a link leaves the dropdown open; it closes on blur, unless pinned.
function open(url: string) {
  openUrl(url).catch(() => console.warn('Could not open the link'))
}
const hide = () => { getCurrentWindow().hide().catch(() => console.warn('Could not close Dayline')) }
const quit = () => { invoke('app_quit').catch(() => console.warn('Could not quit Dayline')) }

/** Inside the table's scroller, or anything else that scrolls sideways: its arrows scroll it. */
function scrollsSideways(t: EventTarget | null): boolean {
  if (!(t instanceof Element)) return false
  if (t.closest('.tw-wrap')) return true
  for (let el: Element | null = t; el; el = el.parentElement) {
    const overflow = getComputedStyle(el).overflowX
    if ((overflow === 'auto' || overflow === 'scroll') && el.scrollWidth > el.clientWidth) return true
  }
  return false
}

/**
 * Asks the window for the size the page needs: expanded, the full app at its remembered size (else the default),
 * resizable by its edges; collapsed, the measured "Your day", not resizable.
 */
function useWindowSize(root: RefObject<HTMLDivElement | null>, expanded: boolean, stored: WindowSize | null) {
  const want = expanded ? expandedRequest(stored) : null
  const width = want?.width
  const height = want?.height
  useEffect(() => {
    const ask = (w: number, h: number, resizable: boolean) => {
      invoke('dropdown_set_size', { width: w, height: h, resizable }).catch(() => console.warn('Could not size Dayline'))
    }
    if (width !== undefined && height !== undefined) {
      ask(width, height, true)
      return
    }
    // The content's own height. On a short screen "Your day" is capped at the window and its list scrolls,
    // so what that list hides is added back: the window asks for the whole, and the screen clamps it.
    const el = root.current
    if (!el) return
    // Asked again only when the height changes: every ask places the window anew.
    let asked = -1
    const fit = () => {
      const h = fitHeight(el)
      if (h === asked) return
      asked = h
      ask(COLLAPSED_WIDTH, h, false)
    }
    fit()
    if (typeof ResizeObserver === 'undefined') return
    // The list and its content are watched too: when the window is short, the panel stays at the window's
    // height and only the list's box (a notice line above it) or its content (a row or section added inside it)
    // changes. Observing an element twice is harmless.
    const observer: ResizeObserver = new ResizeObserver(() => { watch(); fit() })
    const watch = () => {
      for (const s of el.querySelectorAll('[data-fit-scroll], [data-fit-scroll] > *')) observer.observe(s)
    }
    observer.observe(el)
    watch()
    // A notice, a section or a row that appears changes the tree before any box: it is refitted at once, and what
    // it added is watched from then on.
    const mutations = typeof MutationObserver === 'undefined' ? null : new MutationObserver(() => { watch(); fit() })
    mutations?.observe(el, { childList: true, subtree: true })
    return () => {
      observer.disconnect()
      mutations?.disconnect()
    }
    // Keyed on the asked size, not on `expanded` alone: saving a size the user dragged to asks for it again on
    // purpose, so the window and the setting never disagree. Rust ignores a request for the expanded size the
    // window already has (`already_there`), so the re-ask does not move it.
  }, [root, width, height])
}

/** The dropdown: "Your day" collapsed, the full app (board or table, settings) expanded, in the same window. */
export default function App() {
  const {
    state, settings, setSettings, updateSettings: update, refresh, refreshNow, signOut, projects, viewer, browse, goTo, name, yourDay, week, news,
    fetching, settingsLoaded, weekRule,
  } = useMyWork()
  // One hello for both sizes, picked again each time the dropdown shows.
  const hello = useHello()
  const greeting = <Greeting hello={hello} name={name} />
  // The collapsed dropdown covers today across every project, whatever the full app's quick filters and project.
  const dayBoard = state.kind === 'ready' ? yourDay ?? state.board : null
  // Refresh, from the expanded footer or ⌘R: a full refresh.
  const paused = state.kind === 'ready' ? pausedLabel(state.notice) : null
  const until = state.kind === 'ready' ? pausedUntil(state.notice) : null
  const { phase: refreshPhase, failures: refreshFailures, refused: refreshRefused, run: runRefresh } = useRefresh(refreshNow, paused !== null)
  const refreshControl = useMemo<RefreshControl>(
    () => ({ phase: refreshPhase, failures: refreshFailures, refused: refreshRefused, run: runRefresh, paused, until }),
    [refreshPhase, refreshFailures, refreshRefused, runRefresh, paused, until],
  )
  useEffectiveTheme(settings.theme)
  const [view, setView] = useState<'board' | 'settings' | 'metrics'>('board')
  const [toolsSlot, setToolsSlot] = useState<HTMLElement | null>(null)
  const [signOutFailed, setSignOutFailed] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  // Scroll bars are hidden; the edge with more content fades instead. Only the sign-in sheet can still
  // overflow the window; the expanded frame and "Your day" scroll inside themselves.
  const outerFade = useScrollFade<HTMLDivElement>()
  const signedOut = state.kind === 'signed_out'
  // Sign-in fits the collapsed width, whatever size was last used.
  const expanded = settings.expanded && !signedOut
  useWindowSize(root, expanded, settings.expandedSize)
  // The size the user drags the expanded dropdown to is kept for the next time it expands.
  const saveSize = useCallback((expandedSize: WindowSize) => update({ expandedSize }), [update])
  useResizeMemory(expanded, settings.expandedSize, saveSize)
  // It crossfades between Your day and the full app; showing and hiding have no motion.
  useWindowMotion(root, expanded)

  // The collapsed dropdown's Done is the week so far: the fetch reaches back to Monday when it does not already.
  const loadWeek = week.load
  const showingDay = !expanded && dayBoard !== null
  useEffect(() => { if (showingDay) loadWeek() }, [showingDay, loadWeek])

  // The menu-bar icon shows a dot while something needs the user.
  const needsYou = state.kind === 'ready' && state.board.needsYou > 0
  // GitHub filters in the command bar: values to suggest come from the cards shown; fields from the projects.
  const boardCards = useMemo(() => (state.kind === 'ready'
    ? Object.values(state.board.cells).flatMap((row) => Object.values(row).flat()) : []), [state])
  const today = browse.bounds?.today
  // `today` is why its clock moves on, not what it reads.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const queryContext = useMemo(() => ({ projects, viewer, today: new Date() }), [projects, viewer, today])
  useEffect(() => {
    invoke('tray_set_attention', { on: needsYou }).catch(() => console.warn('Could not update the menu-bar icon'))
  }, [needsYou])

  // Only the expanded view pins; the collapsed dropdown always closes on blur. Signed out, it stays open on blur
  // too, so the user can make a token in the browser and come back.
  const keepOpen = (settings.pinned && expanded) || signedOut
  useEffect(() => {
    invoke('dropdown_set_pinned', { pinned: keepOpen }).catch(() => console.warn('Could not pin Dayline'))
  }, [keepOpen])

  // Nothing opens at launch, except sign-in: with no token, the dropdown opens once so a token can be pasted.
  const askedForSignIn = useRef(false)
  useEffect(() => {
    if (!signedOut || askedForSignIn.current) return
    askedForSignIn.current = true
    invoke('dropdown_show').catch(() => console.warn('Could not open Dayline'))
  }, [signedOut])

  // New versions of Dayline: Later keeps the version it dismissed, so the pill stays away until a newer one.
  const skipUpdate = useCallback(
    (skipped: string) => update((now) => ({ updates: { ...now.updates, skipped } })), [update],
  )
  const updates = useUpdates(settingsLoaded ? settings.updates : null, skipUpdate)
  const login = useLoginItem(view === 'settings')
  const toggleExpanded = useCallback(() => {
    if (expanded) setView('board')
    update({ expanded: !expanded })
  }, [expanded, update])
  // A card's description for its preview in the dropdown: one small request when it opens, with the stored token.
  const loadDescription = useCallback(async (id: string) => {
    const token = await invoke<string | null>('token_get')
    return token ? fetchDescription(token, id) : null
  }, [])
  const togglePinned = useCallback(() => update((now) => ({ pinned: !now.pinned })), [update])
  // Settings live in the expanded view only.
  const openSettings = useCallback(() => setView('settings'), [])
  // Metrics' last five weeks: read from GitHub only when the page opens, kept in memory for a while after.
  const history = useMetricsHistory(viewer, weekRule, until !== null)
  const loadHistory = history.load
  // Metrics, like Settings, takes the whole expanded window; Esc there goes back to the board first.
  // Counted as of the latest data: the clock moves on when it opens and whenever the week's data or the history
  // changes (a refresh, the window shown again, a new week), never on a plain re-render, so today and what counts as
  // untouched hold still between.
  const weekNow = week.data
  const historyNow = history.data
  // The three are why it moves on, not what it reads.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const metricsAt = useMemo(() => new Date(), [weekNow, historyNow, view])
  const openMetrics = useCallback(() => setView('metrics'), [])

  // E expands or collapses; Cmd+Q quits. Esc closes the dropdown, pinned or not, once nothing above it is open.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return
      if (e.metaKey && !e.shiftKey && !e.altKey && !e.ctrlKey && e.key.toLowerCase() === 'q') {
        e.preventDefault()
        quit()
      } else if (e.metaKey && !e.shiftKey && !e.altKey && !e.ctrlKey && e.key.toLowerCase() === 'r') {
        // The webview would reload the page otherwise.
        e.preventDefault()
        if (signedOut) return
        runRefresh()
        // Flow's numbers are read apart from the board's.
        if (view === 'metrics') loadHistory(true)
      } else if (e.key.toLowerCase() === 'e' && !e.metaKey && !e.ctrlKey && !e.altKey && !isTyping(e.target)
        // An open Standup keeps the window as it is.
        && !inCommandBar(e.target) && !signedOut && !escapeLayerOpen('standup')) {
        e.preventDefault()
        toggleExpanded()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [signedOut, toggleExpanded, runRefresh, view, loadHistory])
  useEscape('window', true, () => { hide() })

  // What a refresh changed, marked in the board and the table alike: today's, once one of them is on screen.
  const marks = useCardChanges(news, expanded && view === 'board' && state.kind === 'ready' && browse.day === null)
  const shownMarks = browse.day === null ? marks : undefined

  // Browsing days, while the expanded board shows. Esc goes back to today before closing the dropdown. Left and right arrows, or [ and ], step a day; arrows stay with whatever scrolls
  // sideways under them (the table).
  const { day: browsedDay, select: selectDay, step: stepDay } = browse
  const showingDays = !signedOut && expanded && view === 'board'
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (signedOut || e.metaKey || e.ctrlKey || e.altKey) return
      // An open header menu or the footer's Standup keeps its own keys.
      if (document.querySelector('header.hd [aria-expanded="true"], .app-ft [aria-expanded="true"]')) return
      if (!showingDays || isTyping(e.target) || inCommandBar(e.target)) return
      const arrow = e.key === 'ArrowLeft' || e.key === 'ArrowRight'
      const dir = e.key === 'ArrowLeft' || e.key === '[' ? -1 : e.key === 'ArrowRight' || e.key === ']' ? 1 : 0
      if (dir === 0 || (arrow && scrollsSideways(e.target))) return
      e.preventDefault()
      stepDay(dir)
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [signedOut, showingDays, stepDay])
  useEscape('day', showingDays && browsedDay !== null, (e) => {
    // An open list of sub-issues folds first, on its own Esc.
    if (e.target instanceof Element && e.target.closest('.kids')) return false
    selectDay(null)
  })
  // A day change shows the new day at once, with no slide: moving the board read as a glitch (decided 2026-12-19).
  const content = useRef<HTMLDivElement>(null)
  // Board and Table crossfade into each other rather than snap.
  useCrossfade(content, settings.view)
  const browseProps = browse.bounds
    ? {
      day: browse.day, bounds: browse.bounds, loading: browse.loading, failed: browse.failed, onRetry: browse.retry,
      onSelect: selectDay,
    }
    : undefined

  const closeSettings = useCallback(() => setView('board'), [])
  // Signing in again starts by signing out; if the Keychain refuses, the user is told.
  const signInAgain = useCallback(() => {
    setSignOutFailed(false)
    signOut().catch(() => setSignOutFailed(true))
  }, [signOut])
  const onSignedIn = useCallback(() => { setView('board'); refresh() }, [refresh])

  // The command bar's tokens live in settings, so the last-used ones are there at the next launch.
  const tokens: ViewTokens = {
    view: settings.view, project: settings.filterProjectId, filters: settings.filters, size: settings.cardSize,
    // Only tokens with qualifiers carry the key, so a view saved without any stores what it always did.
    ...(settings.query.length > 0 ? { query: settings.query } : {}),
  }
  const onTokens = useCallback((t: ViewTokens) => update({
    view: t.view, filterProjectId: t.project, filters: t.filters, cardSize: knownSize(t.size), query: t.query ?? [],
  }), [update])
  const onCardSize = useCallback((cardSize: CardSize) => update({ cardSize }), [update])
  // Saved views as shown and applied: a project the fetch no longer has is left out (the stored view keeps
  // it, in case it comes back), so applying one scopes nothing to an empty board and is not "edited".
  const projectIds = useMemo(() => projects.map((p) => p.id), [projects])
  const shownViews = useMemo(
    () => settings.savedViews.map((v) => withKnownProject(v, projectIds)), [settings.savedViews, projectIds],
  )
  const onApplyView = useCallback((id: string | null) => {
    const v = shownViews.find((x) => x.id === id)
    update(v
      ? { view: v.view, filterProjectId: v.project, filters: [...v.filters], query: [...(v.query ?? [])], cardSize: knownSize(v.size), appliedViewId: v.id }
      // Taking a view's token off takes off what it narrowed (filters, qualifiers and project); Board/Table and card size stay.
      : { appliedViewId: null, filters: [], query: [], filterProjectId: null })
  }, [shownViews, update])
  // ⌥1 to ⌥9 apply the saved views in order.
  useViewShortcuts(shownViews, onApplyView)
  const onClearFilters = useCallback(() => update({ filters: [], query: [] }), [update])
  const onSaveView = useCallback((name: string) => {
    const id = `v-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
    update((now) => ({ savedViews: [...now.savedViews, { id, name, ...tokens }], appliedViewId: id }))
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings.view, settings.filterProjectId, settings.filters, settings.query, settings.cardSize, update])
  const editView = (id: string, patch: (v: SavedView) => SavedView) =>
    update((now) => ({ savedViews: now.savedViews.map((v) => (v.id === id ? patch(v) : v)) }))
  const viewActions = {
    onApply: (id: string) => onApplyView(id),
    onUpdate: (id: string) => editView(id, (v) => ({ ...v, ...tokens, filters: [...tokens.filters] })),
    onRename: (id: string, name: string) => editView(id, (v) => ({ ...v, name })),
    onDelete: (id: string) => update((now) => ({
      savedViews: now.savedViews.filter((v) => v.id !== id),
      appliedViewId: now.appliedViewId === id ? null : now.appliedViewId,
      defaultViewId: now.defaultViewId === id ? null : now.defaultViewId,
    })),
    onMakeDefault: (id: string | null) => update({ defaultViewId: id }),
    onMove: (id: string, dir: -1 | 1) => update((now) => ({ savedViews: moveView(now.savedViews, id, dir) })),
  }
  const onFoldedGroupsChange = useCallback((groups: RowKind[]) => update({ foldedGroups: groups }), [update])
  const onCycleView = useCallback((cycleView: Settings['cycleView']) => update({ cycleView }), [update])
  const onOpenSort = useCallback((openSort: Settings['openSort']) => update({ openSort }), [update])
  const onReviewSort = useCallback((reviewSort: Settings['reviewSort']) => update({ reviewSort }), [update])
  const onReviewFilter = useCallback((reviewFilter: string[]) => update({ reviewFilter }), [update])
  const onScope = useCallback((metricsScope: string[]) => update({ metricsScope }), [update])
  const onStandupView = useCallback((standupView: Settings['standupView']) => update({ standupView }), [update])
  const onHiddenChange = useCallback((cols: string[]) => update({ tableHiddenColumns: cols }), [update])

  const controls = (className: string) => (
    <WindowControls
      expanded={expanded} pinned={settings.pinned} onExpand={toggleExpanded} onPin={togglePinned} className={className}
    />
  )

  const collapsed = () => {
    const shared = { onOpenBoard: toggleExpanded, line: refreshLineState(refreshPhase, fetching) }
    if (dayBoard) {
      return (
        <YourDay
          board={dayBoard} items={week.data?.items ?? NO_ITEMS} projects={projects} onOpen={open} loadDescription={loadDescription}
          notice={state.kind === 'ready' ? state.notice : null}
          onSignIn={signInAgain} signInError={signOutFailed ? SIGN_OUT_FAILED : null} {...shared}
        />
      )
    }
    if (state.kind === 'error') {
      // A refused token or missing scope needs a new sign-in; anything else may pass on a retry.
      const action = state.canRetry
        ? <TryAgain className="bt" retryAt={state.retryAt} onRetry={refresh} />
        : <button type="button" className="bt" onClick={signInAgain}>Sign in again</button>
      return (
        <YourDayMessage {...shared} action={action}>
          {state.message}
          {signOutFailed && <span className="yd-err" role="alert">{SIGN_OUT_FAILED}</span>}
        </YourDayMessage>
      )
    }
    return <YourDayMessage {...shared} plain><SkeletonColumns /></YourDayMessage>
  }

  const full = () => {
    if (view === 'metrics') {
      return (
        <MetricsView
          week={week} history={history} now={metricsAt} notice={state.kind === 'ready' ? state.notice : null}
          cycleView={settings.cycleView} onCycleView={onCycleView}
          openSort={settings.openSort} onOpenSort={onOpenSort} reviewSort={settings.reviewSort} onReviewSort={onReviewSort}
          reviewFilter={settings.reviewFilter} onReviewFilter={onReviewFilter} scope={settings.metricsScope} onScope={onScope} onOpen={open} onClose={closeSettings}
        />
      )
    }
    if (view === 'settings') {
      return (
        <SettingsView
          settings={settings} projects={projects} onChange={setSettings} onSignOut={signOut} onClose={closeSettings} onQuit={quit} updates={updates} login={login}
        />
      )
    }
    if (state.kind === 'loading') {
      // The frame as it will be, with the board's shape in bones until the first load lands.
      return (
        <main className="app">
          <header className="hd">
            <div className="hd-row">
              <Brand />
              <span className="brand-rule" aria-hidden="true" />
              <h1 className="h1">{greeting}</h1>
              <div className="wc">{controls('ib')}</div>
            </div>
          </header>
          <div className="content"><SkeletonBoard /></div>
        </main>
      )
    }
    if (state.kind === 'error') {
      return (
        <main className="center">
          <div className="panel">
            <h1>Dayline could not load your work</h1>
            <p>{state.message}</p>
            {state.canRetry
              ? <TryAgain className="bt primary wide" retryAt={state.retryAt} onRetry={refresh} />
              : <button type="button" className="bt primary wide" onClick={signInAgain}>Sign in again</button>}
            {signOutFailed && <div className="err" role="alert"><Icon name="alert" />{SIGN_OUT_FAILED}</div>}
          </div>
        </main>
      )
    }
    if (state.kind !== 'ready') return null
    return (
      <main className="app">
        <Header
          mode={state.board.mode} projects={projects} filterProjectId={settings.filterProjectId}
          doneWindowDays={settings.doneWindowDays}
          onOpenSettings={openSettings} notice={state.notice} onSignIn={signInAgain}
          controls={controls('ib')} browse={browseProps} greeting={greeting}
          bar={(
            <CommandBar
              tokens={tokens} onTokens={onTokens} projects={projects} views={shownViews}
              appliedViewId={settings.appliedViewId} onApplyView={onApplyView} items={goTo} onOpen={open}
              onSaveView={onSaveView} suggestedName={suggestName(tokens, projects)} toolsSlot={setToolsSlot}
              defaultViewId={settings.defaultViewId} viewActions={viewActions}
              cards={boardCards} queryContext={queryContext}
              day={browsedDay && browse.bounds && browsedDay < browse.bounds.today ? {
                day: browsedDay, loading: browse.loading, failed: browse.failed, onRetry: browse.retry,
                onBack: () => selectDay(null),
              } : undefined}
            />
          )}
        />
        {signOutFailed && <div className="notice bad" role="alert"><Icon name="alert" /><span className="msg">{SIGN_OUT_FAILED}</span></div>}
        {/* The only part that scrolls: the board's columns each on their own, or the table's rows. */}
        <div className="content" ref={content}>
          {settings.view === 'table'
            ? (
              <TableView
                board={state.board} hidden={settings.tableHiddenColumns} onHiddenChange={onHiddenChange}
                doneWindowDays={settings.doneWindowDays} menuHost={toolsSlot} cardSize={settings.cardSize}
                onOpen={open} loadDescription={loadDescription} {...shownMarks}
              />
            )
            : (
              <BoardView
                board={state.board} onOpen={open} doneWindowDays={settings.doneWindowDays}
                foldedGroups={settings.foldedGroups} onFoldedGroupsChange={onFoldedGroupsChange}
                filtersActive={settings.filters.length > 0 || settings.query.length > 0} onClearFilters={onClearFilters} cardSize={settings.cardSize}
                layoutKey={`${settings.filterProjectId}|${settings.filters.join(',')}|${settings.query.join(' ')}|${settings.appliedViewId}`}
                refreshId={news?.id} artworks={settings.artworks} loadDescription={loadDescription} {...shownMarks}
              />
            )}
        </div>
        <AppFooter
          refresh={refreshControl} notice={state.notice} cardSize={settings.cardSize}
          onCardSize={onCardSize} week={week} fetching={fetching} standupView={settings.standupView}
          onStandupView={onStandupView} onOpen={open} onOpenMetrics={openMetrics}
          updates={updates}
        />
      </main>
    )
  }

  return (
    // The outer box scrolls when the window was shrunk to fit; the inner one is measured.
    <Viewer value={viewer}>
      <div className="dd" ref={outerFade}>
        <div className="dd-root" ref={root}>
          {signedOut
            ? <div className="dd-sheet"><SignIn onSignedIn={onSignedIn} /></div>
            : expanded
              ? (
                <div className="dd-x">
                  <div className="dd-body">{full()}</div>
                </div>
              )
              : collapsed()}
        </div>
      </div>
    </Viewer>
  )
}
