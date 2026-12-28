import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import type { Board, ProjectMeta, WeekRule } from '../domain/types'
import { buildBoard } from '../rules/board'
import type { BoardNews } from '../rules/changed'
import { filterBoard, hiddenCounts, wantsWholeBoard, withKnownProject } from '../rules/filters'
import { firstName } from '../rules/greeting'
import { browseBounds, canBrowse, needsReachBack, stepDay, type BrowseBounds } from '../rules/browse'
import { recapStart, type RecapData } from '../rules/recap'
import { searchSince } from '../rules/time'
import type { Snapshot } from './cache'
import type { Settings } from './settings'
import { Sync, type RefreshOutcome, type UpdateSettings } from './sync'
import { startSyncTimer } from './syncTimer'
import { useToday } from './useToday'
import { deriveViewState, type ViewState } from './viewState'

/** The day the board shows. Held in memory only: every launch opens on today. */
export interface Browse {
  /** YYYY-MM-DD, local; null is today. */
  day: string | null
  /** True while closed work older than the last fetch is on its way. */
  loading: boolean
  /** True when that fetch failed; `retry` tries again. */
  failed: boolean
  retry(): void
  /** Null until the first board is ready. */
  bounds: BrowseBounds | null
  select(day: string | null): void
  step(dir: -1 | 1): void
}
/** The weekly recap's source: the week so far, over every project, unfiltered, as "Your day" sees it. */
export interface Week {
  /** Null before the first fetch. */
  data: RecapData | null
  /** True while the week's earlier days, before what the last fetch covered, are on their way. */
  loading: boolean
  /** True when those days could not be fetched: the note may be short. The next `load` tries again. */
  failed: boolean
  /**
   * Reaches back to the week's Monday when the last fetch did not, through the same fetch as a browsed past day; asked
   * again (each opening of the recap) while it still does not, so a failed reach is retried.
   */
  load(): void
}
/** Something Go to can open: an issue or pull request of mine, a sub-issue, or a review. */
export interface GoToItem { number: number; title: string; url: string; repo: string }

/** Every fetched item once, by URL, newest number first. */
export function goToItems(snap: Pick<Snapshot, 'items' | 'reviews'> | null): GoToItem[] {
  if (!snap) return []
  const all = [...snap.items.flatMap((i) => [i, ...i.subIssues]), ...snap.reviews.map((r) => r.pr)]
  const byUrl = new Map(all.map((i) => [i.url, { number: i.number, title: i.title, url: i.url, repo: i.repo }]))
  return [...byUrl.values()].sort((a, b) => b.number - a.number)
}

/** My work on screen: the boards and days drawn from what `Sync` fetched, and what the user can do with them. */
export function useMyWork(): {
  state: ViewState; refresh(): void; lastUpdated: string | null; settings: Settings; setSettings(s: Settings): void
  /** Changes some settings, on top of what they are now rather than what the last render showed. */
  updateSettings: UpdateSettings
  /** A refresh the user asked for (the button, ⌘R): in full, and how it went. */
  refreshNow(): Promise<RefreshOutcome>
  signOut(): Promise<void>; projects: ProjectMeta[]
  /** The signed-in login: "@me" in GitHub filters. Empty before the first fetch. */
  viewer: string; browse: Browse; goTo: GoToItem[]
  /** The user's week, from the settings: its first day, and whether the week bar shows the weekend. */
  weekRule: WeekRule
  /** The name the greeting uses; null before the first fetch. */
  name: string | null
  /**
   * The collapsed dropdown's board: today over every project, with no quick filters and whatever day the full
   * app browses, so it never leaves work out. Null before the first board.
   */
  yourDay: Board | null
  week: Week
  /** The board before its filters and the fetch it came from, to tell what a refresh changed; null before the first. */
  news: BoardNews | null
  /** A fetch is running, whoever asked for it (a refresh, the timer, a show): the refresh line's streak. */
  fetching: boolean
  /** The stored settings have loaded; before that `settings` holds the defaults. */
  settingsLoaded: boolean
} {
  const [sync] = useState(() => new Sync())
  const { settings, snapshot, lastError, boardError, hasToken, loading, initialised } = useSyncExternalStore(sync.subscribe, sync.getState)
  const { refresh, refreshNow, setSettings, updateSettings } = sync
  const [browsedDay, setBrowsedDay] = useState<string | null>(null)

  useEffect(() => {
    sync.refresh()
    return sync.dispose
  }, [sync])
  useEffect(() => (initialised ? startSyncTimer(sync) : undefined), [initialised, sync])
  useEffect(() => {
    window.addEventListener('focus', sync.opened)
    return () => window.removeEventListener('focus', sync.opened)
  }, [sync])

  const signOut = useCallback(async () => {
    await sync.signOut()
    setBrowsedDay(null)
  }, [sync])

  // A scoped project the fetch no longer has is dropped once the fetch lands, keeping the filters.
  useEffect(() => {
    if (!snapshot) return
    const s = sync.getState().settings
    const tokens = { view: s.view, project: s.filterProjectId, filters: s.filters }
    const known = withKnownProject(tokens, snapshot.projects.map((p) => p.id))
    if (known !== tokens) updateSettings({ filterProjectId: null })
  }, [snapshot, sync, updateSettings])

  // The user's week, for every board: its first day, and whether the week bar shows the weekend.
  const weekRule = useMemo<WeekRule>(
    () => ({ start: settings.weekStart, weekends: settings.showWeekends }), [settings.weekStart, settings.showWeekends],
  )
  // One clock for every board and the week bar, so they agree on today. It moves on with the data, the settings and the
  // day itself: at midnight nothing else changes. Those are why it moves on, not what it reads.
  const today = useToday()
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const now = useMemo(() => new Date(), [today, snapshot, settings])
  const todayBoard = useMemo(() => {
    if (!snapshot) return null
    return buildBoard({
      items: snapshot.items, reviews: snapshot.reviews, projects: snapshot.projects,
      mappings: settings.statusMappings, filterProjectId: settings.filterProjectId,
      doneWindowDays: settings.doneWindowDays, week: weekRule, today: now,
    })
  }, [snapshot, settings, weekRule, now])

  // A day the current board cannot reach (another project's sprint, a new day) falls back to today.
  const bounds = todayBoard ? browseBounds(todayBoard.mode, now) : null
  const day = browsedDay && bounds && canBrowse(browsedDay, bounds) && browsedDay !== bounds.today ? browsedDay : null

  // Every project, as the menu-bar dot and "Your day" see it.
  const allBoard = useCallback((d: string | null) => (snapshot
    ? buildBoard({
      items: snapshot.items, reviews: snapshot.reviews, projects: snapshot.projects,
      mappings: settings.statusMappings, filterProjectId: null, doneWindowDays: settings.doneWindowDays, week: weekRule, today: now, day: d,
    })
    : null), [snapshot, settings, weekRule, now])
  const allToday = useMemo(
    () => (settings.filterProjectId === null ? todayBoard : allBoard(null)), [settings.filterProjectId, todayBoard, allBoard],
  )
  // The menu-bar dot is about today across every project, whatever the filters or the day shown.
  const needsYou = allToday?.needsYou ?? 0
  const yourDay = useMemo(() => (allToday ? { ...allToday, needsYou } : null), [allToday, needsYou])

  // The expanded board before its filters: my work, or without Mine every item of my projects, once fetched.
  const whole = wantsWholeBoard(settings.filters)
  const unfiltered = useCallback((d: string | null) => (snapshot
    ? buildBoard({
      items: whole ? [...snapshot.items, ...(snapshot.board ?? [])] : snapshot.items, reviews: snapshot.reviews,
      projects: snapshot.projects, mappings: settings.statusMappings, filterProjectId: settings.filterProjectId,
      doneWindowDays: settings.doneWindowDays, week: weekRule, today: now, day: d, whole,
    })
    : null), [snapshot, settings, weekRule, whole, now])
  const everyCard = useMemo(() => (whole ? unfiltered(null) : todayBoard), [whole, unfiltered, todayBoard])
  // What a refresh changed is told by today's board with no filter on it, so a filter never makes news.
  const news = useMemo<BoardNews | null>(() => (snapshot && everyCard
    ? {
      board: everyCard, id: `${snapshot.fetchedAt}|${snapshot.boardAt ?? ''}`, of: whole && snapshot.board ? 'whole' : 'mine',
      asked: JSON.stringify([settings.mine, settings.doneWindowDays]),
    }
    : null), [snapshot, everyCard, whole, settings.mine, settings.doneWindowDays])

  const board = useMemo(() => {
    if (!snapshot || !everyCard) return null
    const shown = day ? unfiltered(day)! : everyCard
    const fctx = { mode: shown.mode, today: now, projects: snapshot.projects, viewer: snapshot.viewer }
    const filtered = filterBoard(shown, settings.filters, fctx, settings.query)
    return { ...filtered, needsYou, hidden: hiddenCounts(shown, settings.filters, fctx, settings.query) }
  }, [snapshot, settings, unfiltered, everyCard, day, needsYou, now])

  const covered = snapshot
    ? snapshot.since ?? searchSince(snapshot.projects, new Date(snapshot.fetchedAt), settings.doneWindowDays)
    : null
  const reaching = covered !== null && needsReachBack(day, covered)
  useEffect(() => {
    if (reaching && day && sync.reachBackTo(day)) sync.refresh()
  }, [reaching, day, sync])

  // The recap's week reaches back like a browsed day: the earliest of the two is what every fetch covers.
  const coveredRef = useRef(covered)
  coveredRef.current = covered
  const weekStart = recapStart(now, weekRule.start)
  const loadWeek = useCallback(() => {
    const have = coveredRef.current
    if (have === null || !needsReachBack(weekStart, have)) return
    sync.reachBackTo(weekStart)
    sync.refresh()
  }, [sync, weekStart])
  const weekData = useMemo<RecapData | null>(() => (snapshot && allToday
    ? { items: snapshot.items, reviews: snapshot.reviews, projects: snapshot.projects, board: allToday }
    : null), [snapshot, allToday])
  const weekShort = covered !== null && needsReachBack(weekStart, covered)
  const week: Week = {
    data: weekData, loading: weekShort && loading, failed: weekShort && !loading && lastError !== null, load: loadWeek,
  }

  const select = useCallback((d: string | null) => setBrowsedDay(d), [])
  // Stable, and from the latest state, so quick presses each take a step.
  const boundsRef = useRef(bounds)
  boundsRef.current = bounds
  const step = useCallback((dir: -1 | 1) => setBrowsedDay((prev) => {
    const b = boundsRef.current
    if (!b) return prev
    return stepDay(prev && canBrowse(prev, b) && prev !== b.today ? prev : null, dir, b)
  }), [])
  const browse: Browse = {
    day, loading: reaching && loading, failed: reaching && !loading && lastError !== null, retry: refresh, bounds, select, step,
  }

  const derived = deriveViewState({
    hasToken: hasToken !== false,
    cache: board && snapshot ? { board, fetchedAt: snapshot.fetchedAt } : null,
    lastError,
    loading: loading || hasToken === null,
  })
  // A failed whole board is said only where it shows, and only when nothing worse is.
  const boardFailed = boardError !== null && settings.expanded && wantsWholeBoard(settings.filters)
  const state: ViewState = derived.kind === 'ready' && !derived.notice && boardFailed
    ? { ...derived, notice: { kind: 'board_failed' } } : derived

  const goTo = useMemo(() => goToItems(snapshot), [snapshot])

  return {
    state, refresh, refreshNow, lastUpdated: snapshot?.fetchedAt ?? null, settings, setSettings, updateSettings, signOut,
    projects: snapshot?.projects ?? [], viewer: snapshot?.viewer ?? '', browse, goTo,
    name: snapshot ? firstName(snapshot.viewerName, snapshot.viewer) : null, yourDay, week, news, fetching: loading,
    settingsLoaded: initialised, weekRule,
  }
}
